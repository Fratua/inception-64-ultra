// ABOUTME: Headless simulator optimized for maximum execution speed.
// ABOUTME: No rendering overhead, callbacks on completion, batch execution.

import { CPUCore, createCPUCore, type CPUPerformanceCounters } from '@/cpu/CPUCore';
import type { CommitStats } from '@/cpu/commit';

/**
 * Execution result from a headless run
 */
export interface HeadlessExecutionResult {
  /** Whether execution completed successfully */
  success: boolean;
  /** Reason for stopping (halt, breakpoint, error, limit) */
  stopReason: 'halt' | 'breakpoint' | 'error' | 'cycle_limit' | 'instruction_limit';
  /** Error message if applicable */
  error?: string;
  /** Final cycle count */
  cycles: bigint;
  /** Final instruction count */
  instructions: bigint;
  /** Execution time in milliseconds */
  executionTimeMs: number;
  /** Cycles per second achieved */
  cyclesPerSecond: number;
  /** Instructions per second achieved */
  instructionsPerSecond: number;
  /** Final IPC */
  ipc: number;
  /** Performance counters */
  counters: CPUPerformanceCounters;
  /** Commit statistics */
  commitStats: CommitStats;
}

/**
 * Run options for headless execution
 */
export interface HeadlessRunOptions {
  /** Maximum cycles to execute (0 = unlimited) */
  maxCycles?: bigint;
  /** Maximum instructions to commit (0 = unlimited) */
  maxInstructions?: bigint;
  /** Halt address - stop when PC reaches this value */
  haltAddress?: bigint;
  /** Progress callback interval in cycles (0 = no callbacks) */
  progressInterval?: number;
  /** Progress callback */
  onProgress?: (cycles: bigint, instructions: bigint) => void;
  /** Batch size for yield to event loop (0 = no yielding) */
  batchSize?: number;
}

/**
 * Register snapshot
 */
export interface RegisterSnapshot {
  /** Integer registers x0-x31 */
  integer: bigint[];
  /** Program counter per thread */
  pc: [bigint, bigint];
  /** Cycle count */
  cycle: bigint;
  /** Instruction count */
  instructions: bigint;
}

/**
 * Headless Simulator - Maximum speed execution without visualization
 *
 * Optimized for:
 * - Batch execution of programs
 * - Compliance testing
 * - Benchmarking
 * - CI/CD integration
 *
 * Features:
 * - No rendering overhead
 * - Async execution with progress callbacks
 * - Configurable cycle/instruction limits
 * - Memory and register snapshots
 */
export class HeadlessSimulator {
  private cpu: CPUCore;
  private halted: boolean = false;
  private haltAddress: bigint | null = null;

  constructor() {
    this.cpu = createCPUCore();
  }

  /**
   * Load a binary program
   */
  loadBinary(bytes: Uint8Array, startAddress: bigint = 0x80000000n): void {
    this.cpu.loadProgram(startAddress, bytes);
    this.cpu.setFetchPC(0, startAddress);
    this.cpu.setFetchPC(1, startAddress);
    this.halted = false;
  }

  /**
   * Load instructions from a Uint32Array
   */
  loadInstructions(instructions: Uint32Array, startAddress: bigint = 0x80000000n): void {
    const bytes = new Uint8Array(instructions.length * 4);
    for (let i = 0; i < instructions.length; i++) {
      const instr = instructions[i] ?? 0;
      bytes[i * 4] = instr & 0xFF;
      bytes[i * 4 + 1] = (instr >> 8) & 0xFF;
      bytes[i * 4 + 2] = (instr >> 16) & 0xFF;
      bytes[i * 4 + 3] = (instr >> 24) & 0xFF;
    }
    this.loadBinary(bytes, startAddress);
  }

  /**
   * Reset the simulator
   */
  reset(): void {
    this.cpu.reset();
    this.halted = false;
    this.haltAddress = null;
  }

  /**
   * Set initial register value
   */
  setRegister(threadId: number, reg: number, value: bigint): void {
    this.cpu.writeRegister(threadId, reg, value);
  }

  /**
   * Get register value
   */
  getRegister(threadId: number, reg: number): bigint {
    return this.cpu.readRegister(threadId, reg);
  }

  /**
   * Set program counter
   */
  setPC(threadId: number, pc: bigint): void {
    this.cpu.setFetchPC(threadId, pc);
  }

  /**
   * Get program counter
   */
  getPC(threadId: number): bigint {
    return this.cpu.getFetchPC(threadId);
  }

  /**
   * Write memory
   */
  writeMemory(address: bigint, data: Uint8Array): void {
    for (let i = 0; i < data.length; i++) {
      this.cpu.writeMemory(address + BigInt(i), 1, BigInt(data[i] ?? 0));
    }
  }

  /**
   * Read memory
   */
  readMemory(address: bigint, length: number): Uint8Array {
    const bytes = new Uint8Array(length);
    for (let i = 0; i < length; i++) {
      bytes[i] = Number(this.cpu.readMemory(address + BigInt(i), 1));
    }
    return bytes;
  }

  /**
   * Read 32-bit word
   */
  readWord(address: bigint): number {
    return Number(this.cpu.readMemory(address, 4) & 0xFFFFFFFFn);
  }

  /**
   * Read 64-bit doubleword
   */
  readDoubleword(address: bigint): bigint {
    return this.cpu.readMemory(address, 8);
  }

  /**
   * Write 32-bit word
   */
  writeWord(address: bigint, value: number): void {
    this.cpu.writeMemory(address, 4, BigInt(value >>> 0));
  }

  /**
   * Write 64-bit doubleword
   */
  writeDoubleword(address: bigint, value: bigint): void {
    this.cpu.writeMemory(address, 8, value);
  }

  /**
   * Get a snapshot of all registers
   */
  getRegisterSnapshot(threadId: number = 0): RegisterSnapshot {
    const integer: bigint[] = [];
    for (let i = 0; i < 32; i++) {
      integer.push(this.getRegister(threadId, i));
    }

    const counters = this.cpu.getCounters();

    return {
      integer,
      pc: [this.getPC(0), this.getPC(1)],
      cycle: counters.cycles,
      instructions: counters.instructions,
    };
  }

  /**
   * Execute synchronously for a fixed number of cycles
   * Use for small batch execution where async overhead isn't worth it
   */
  runSync(cycles: number): number {
    let executed = 0;
    for (let i = 0; i < cycles && !this.halted; i++) {
      try {
        this.cpu.cycle();
        executed++;

        // Check halt address
        if (this.haltAddress !== null) {
          const pc0 = this.getPC(0);
          const pc1 = this.getPC(1);
          if (pc0 === this.haltAddress || pc1 === this.haltAddress) {
            this.halted = true;
            break;
          }
        }
      } catch (e) {
        this.halted = true;
        break;
      }
    }
    return executed;
  }

  /**
   * Execute asynchronously with options
   * Returns a promise that resolves when execution completes
   */
  async run(options: HeadlessRunOptions = {}): Promise<HeadlessExecutionResult> {
    const {
      maxCycles = 0n,
      maxInstructions = 0n,
      haltAddress,
      progressInterval = 0,
      onProgress,
      batchSize = 10000,
    } = options;

    this.haltAddress = haltAddress ?? null;
    this.halted = false;

    const startTime = performance.now();
    let lastProgressCycle = 0n;
    // Use object to allow mutation from nested function
    const state = {
      stopReason: 'halt' as HeadlessExecutionResult['stopReason'],
      error: undefined as string | undefined,
    };

    const executeStep = (): boolean => {
      try {
        this.cpu.cycle();

        const counters = this.cpu.getCounters();

        // Check cycle limit
        if (maxCycles > 0n && counters.cycles >= maxCycles) {
          state.stopReason = 'cycle_limit';
          return false;
        }

        // Check instruction limit
        if (maxInstructions > 0n && counters.instructions >= maxInstructions) {
          state.stopReason = 'instruction_limit';
          return false;
        }

        // Check halt address
        if (this.haltAddress !== null) {
          const pc0 = this.getPC(0);
          const pc1 = this.getPC(1);
          if (pc0 === this.haltAddress || pc1 === this.haltAddress) {
            state.stopReason = 'halt';
            return false;
          }
        }

        // Progress callback
        if (progressInterval > 0 && onProgress) {
          if (counters.cycles - lastProgressCycle >= BigInt(progressInterval)) {
            onProgress(counters.cycles, counters.instructions);
            lastProgressCycle = counters.cycles;
          }
        }

        return true;
      } catch (e) {
        state.stopReason = 'error';
        state.error = String(e);
        return false;
      }
    };

    // Execute in batches, yielding to event loop between batches
    if (batchSize > 0) {
      await new Promise<void>((resolve) => {
        const runBatch = (): void => {
          for (let i = 0; i < batchSize; i++) {
            if (!executeStep()) {
              resolve();
              return;
            }
          }
          // Yield to event loop
          setTimeout(runBatch, 0);
        };
        runBatch();
      });
    } else {
      // Run without yielding (blocks event loop)
      while (executeStep()) {
        // Continue until stop condition
      }
    }

    const endTime = performance.now();
    const executionTimeMs = endTime - startTime;
    const counters = this.cpu.getCounters();
    const commitStats = this.cpu.getCommitStats();

    const cycles = counters.cycles;
    const instructions = counters.instructions;
    const cyclesPerSecond = executionTimeMs > 0 ? Number(cycles) / (executionTimeMs / 1000) : 0;
    const instructionsPerSecond = executionTimeMs > 0 ? Number(instructions) / (executionTimeMs / 1000) : 0;
    const ipc = cycles > 0n ? Number(instructions) / Number(cycles) : 0;

    return {
      success: state.stopReason !== 'error',
      stopReason: state.stopReason,
      error: state.error,
      cycles,
      instructions,
      executionTimeMs,
      cyclesPerSecond,
      instructionsPerSecond,
      ipc,
      counters,
      commitStats,
    };
  }

  /**
   * Run until a specific address is reached
   */
  async runUntil(address: bigint, maxCycles: bigint = 10000000n): Promise<HeadlessExecutionResult> {
    return this.run({
      haltAddress: address,
      maxCycles,
    });
  }

  /**
   * Run for a specific number of instructions
   */
  async runInstructions(count: bigint): Promise<HeadlessExecutionResult> {
    const startInstructions = this.cpu.getCounters().instructions;
    return this.run({
      maxInstructions: startInstructions + count,
    });
  }

  /**
   * Get performance counters
   */
  getCounters(): CPUPerformanceCounters {
    return this.cpu.getCounters();
  }

  /**
   * Get commit statistics
   */
  getCommitStats(): CommitStats {
    return this.cpu.getCommitStats();
  }

  /**
   * Check if halted
   */
  isHalted(): boolean {
    return this.halted;
  }
}

/**
 * Create a new HeadlessSimulator instance
 */
export function createHeadlessSimulator(): HeadlessSimulator {
  return new HeadlessSimulator();
}

/**
 * Convenience function to run a program and get results
 */
export async function executeProgram(
  program: Uint8Array | Uint32Array,
  options: HeadlessRunOptions & {
    startAddress?: bigint;
    initialRegisters?: Map<number, bigint>;
    initialMemory?: Map<bigint, Uint8Array>;
  } = {}
): Promise<HeadlessExecutionResult> {
  const sim = createHeadlessSimulator();
  const startAddress = options.startAddress ?? 0x80000000n;

  // Load program
  if (program instanceof Uint32Array) {
    sim.loadInstructions(program, startAddress);
  } else {
    sim.loadBinary(program, startAddress);
  }

  // Set initial registers
  if (options.initialRegisters) {
    for (const [reg, value] of options.initialRegisters) {
      sim.setRegister(0, reg, value);
    }
  }

  // Set initial memory
  if (options.initialMemory) {
    for (const [address, data] of options.initialMemory) {
      sim.writeMemory(address, data);
    }
  }

  return sim.run(options);
}
