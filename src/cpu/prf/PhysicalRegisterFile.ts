// ABOUTME: Base Physical Register File class for OoO execution.
// ABOUTME: Provides read/write ports with contention tracking for Integer, FP, and Vector PRFs.

import { RegisterFile, PHYSICAL_REGISTER_COUNTS } from '@/microarch/types/uop';

/**
 * Read port result.
 */
export interface ReadPortResult {
  /** Value read from the register */
  value: bigint;
  /** Whether the read was successful (port available) */
  success: boolean;
}

/**
 * Write port request.
 */
export interface WritePortRequest {
  /** Physical register to write */
  physReg: number;
  /** Value to write */
  value: bigint;
}

/**
 * PRF configuration.
 */
export interface PRFConfig {
  /** Total number of physical registers */
  registerCount: number;
  /** Number of read ports */
  readPorts: number;
  /** Number of write ports */
  writePorts: number;
  /** Register file type */
  regFileType: RegisterFile;
  /** Width of each register in bits */
  registerWidth: number;
}

/**
 * Port usage tracking for a single cycle.
 */
export interface PortUsage {
  /** Read ports used this cycle */
  readsUsed: number;
  /** Write ports used this cycle */
  writesUsed: number;
  /** Read port requests that were denied */
  readsDenied: number;
  /** Write port requests that were denied */
  writesDenied: number;
}

/**
 * Base Physical Register File implementation.
 *
 * Provides:
 * - Register storage with configurable width
 * - Multi-port read/write with contention tracking
 * - Valid/ready bits per register
 * - Statistics for port utilization
 */
export abstract class PhysicalRegisterFile {
  protected readonly config: PRFConfig;
  protected readonly registers: bigint[];
  protected readonly valid: boolean[];

  // Port tracking for current cycle
  protected currentCycleReads: number = 0;
  protected currentCycleWrites: number = 0;

  // Statistics
  protected stats = {
    totalReads: 0,
    totalWrites: 0,
    readPortConflicts: 0,
    writePortConflicts: 0,
  };

  constructor(config: PRFConfig) {
    this.config = config;
    this.registers = new Array(config.registerCount).fill(0n);
    this.valid = new Array(config.registerCount).fill(false);
  }

  /**
   * Reset port usage for a new cycle.
   * Call at the start of each simulation cycle.
   */
  resetCyclePorts(): void {
    this.currentCycleReads = 0;
    this.currentCycleWrites = 0;
  }

  /**
   * Check if a read port is available.
   */
  hasReadPort(): boolean {
    return this.currentCycleReads < this.config.readPorts;
  }

  /**
   * Check if a write port is available.
   */
  hasWritePort(): boolean {
    return this.currentCycleWrites < this.config.writePorts;
  }

  /**
   * Read a register value.
   * Returns the value and whether the read succeeded (port available).
   */
  read(physReg: number): ReadPortResult {
    if (physReg < 0 || physReg >= this.config.registerCount) {
      return { value: 0n, success: false };
    }

    if (!this.hasReadPort()) {
      this.stats.readPortConflicts++;
      return { value: 0n, success: false };
    }

    this.currentCycleReads++;
    this.stats.totalReads++;

    return {
      value: this.registers[physReg]!,
      success: true,
    };
  }

  /**
   * Read multiple registers using available ports.
   * Returns array of results, one per requested register.
   */
  readMultiple(physRegs: number[]): ReadPortResult[] {
    return physRegs.map(reg => this.read(reg));
  }

  /**
   * Write a register value.
   * Returns whether the write succeeded (port available).
   */
  write(physReg: number, value: bigint): boolean {
    if (physReg < 0 || physReg >= this.config.registerCount) {
      return false;
    }

    if (!this.hasWritePort()) {
      this.stats.writePortConflicts++;
      return false;
    }

    this.currentCycleWrites++;
    this.stats.totalWrites++;

    // Apply mask for register width
    const mask = (1n << BigInt(this.config.registerWidth)) - 1n;
    this.registers[physReg] = value & mask;
    this.valid[physReg] = true;

    return true;
  }

  /**
   * Write multiple registers using available ports.
   * Returns array of success flags, one per request.
   */
  writeMultiple(requests: WritePortRequest[]): boolean[] {
    return requests.map(req => this.write(req.physReg, req.value));
  }

  /**
   * Check if a register contains valid data.
   */
  isValid(physReg: number): boolean {
    if (physReg < 0 || physReg >= this.config.registerCount) {
      return false;
    }
    return this.valid[physReg]!;
  }

  /**
   * Invalidate a register (mark as not containing valid data).
   * Used when a register is allocated but not yet written.
   */
  invalidate(physReg: number): void {
    if (physReg >= 0 && physReg < this.config.registerCount) {
      this.valid[physReg] = false;
    }
  }

  /**
   * Get register value directly (bypasses port tracking).
   * Use only for debugging/inspection.
   */
  peek(physReg: number): bigint {
    if (physReg < 0 || physReg >= this.config.registerCount) {
      return 0n;
    }
    return this.registers[physReg]!;
  }

  /**
   * Set register value directly (bypasses port tracking).
   * Use only for initialization/testing.
   */
  poke(physReg: number, value: bigint): void {
    if (physReg >= 0 && physReg < this.config.registerCount) {
      const mask = (1n << BigInt(this.config.registerWidth)) - 1n;
      this.registers[physReg] = value & mask;
      this.valid[physReg] = true;
    }
  }

  /**
   * Get current port usage for this cycle.
   */
  getPortUsage(): PortUsage {
    return {
      readsUsed: this.currentCycleReads,
      writesUsed: this.currentCycleWrites,
      readsDenied: this.stats.readPortConflicts,
      writesDenied: this.stats.writePortConflicts,
    };
  }

  /**
   * Get configuration.
   */
  getConfig(): PRFConfig {
    return { ...this.config };
  }

  /**
   * Get statistics.
   */
  getStats() {
    return { ...this.stats };
  }

  /**
   * Reset all registers and statistics.
   */
  reset(): void {
    this.registers.fill(0n);
    this.valid.fill(false);
    this.currentCycleReads = 0;
    this.currentCycleWrites = 0;
    this.stats = {
      totalReads: 0,
      totalWrites: 0,
      readPortConflicts: 0,
      writePortConflicts: 0,
    };
  }
}
