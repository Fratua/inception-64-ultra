// ABOUTME: Atomic operations execution unit for RISC-V A extension.
// ABOUTME: Handles LR/SC (load-reserved/store-conditional) and AMO (atomic memory operations).

import { InternalOpcode } from '../decode/InstructionDecoder';
import {
  type ExecutionResult,
  type ExecutionContext,
  createExecutionResult,
  createExceptionResult,
} from './ExecutionUnit';

/**
 * Reservation set entry for LR/SC operations.
 */
interface ReservationEntry {
  /** Address of reserved location */
  address: bigint;
  /** Size of reservation (4 or 8 bytes) */
  size: number;
  /** Thread ID that made the reservation */
  threadId: number;
  /** Cycle when reservation was made */
  cycle: number;
  /** Valid reservation */
  valid: boolean;
}

/**
 * Atomic Unit result with additional memory operation info.
 */
export interface AtomicResult extends ExecutionResult {
  /** Memory address for the atomic operation */
  memAddress: bigint;
  /** Memory size (4 or 8 bytes) */
  memSize: number;
  /** Value to write to memory (for SC and AMO) */
  writeValue: bigint;
  /** Is this a store operation (SC or AMO)? */
  isStore: boolean;
  /** For SC: did the store succeed? */
  scSuccess?: boolean;
  /** For AMO: read value from memory (to return to rd) */
  readValue?: bigint;
}

/**
 * Configuration for AtomicUnit.
 */
export interface AtomicUnitConfig {
  /** Maximum number of reservation entries per thread */
  maxReservations: number;
  /** Reservation timeout in cycles (0 = no timeout) */
  reservationTimeout: number;
  /** Number of threads supported */
  numThreads: number;
}

/**
 * Default configuration.
 */
const DEFAULT_CONFIG: AtomicUnitConfig = {
  maxReservations: 1,
  reservationTimeout: 0,
  numThreads: 2,
};

/**
 * RISC-V exception causes.
 */
const EXCEPTION = {
  LOAD_ADDRESS_MISALIGNED: 4,
  STORE_ADDRESS_MISALIGNED: 6,
  LOAD_ACCESS_FAULT: 5,
  STORE_ACCESS_FAULT: 7,
};

/**
 * Atomic Unit - handles A extension operations.
 *
 * Operations:
 * - LR.W/LR.D: Load-Reserved (creates reservation)
 * - SC.W/SC.D: Store-Conditional (succeeds if reservation valid)
 * - AMO*: Atomic read-modify-write operations
 *
 * The unit maintains a reservation set per thread for LR/SC.
 * AMO operations are implemented as atomic read-modify-write.
 */
export class AtomicUnit {
  private config: AtomicUnitConfig;

  /** Reservation sets per thread */
  private reservations: ReservationEntry[][];

  /** Current cycle for timeout tracking */
  private currentCycle: number = 0;

  constructor(config: Partial<AtomicUnitConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };

    // Initialize reservation sets
    this.reservations = [];
    for (let t = 0; t < this.config.numThreads; t++) {
      const threadReservations: ReservationEntry[] = [];
      for (let i = 0; i < this.config.maxReservations; i++) {
        threadReservations.push({
          address: 0n,
          size: 0,
          threadId: t,
          cycle: 0,
          valid: false,
        });
      }
      this.reservations.push(threadReservations);
    }
  }

  /**
   * Check if this unit can handle the given opcode.
   */
  canHandle(opcode: number): boolean {
    return (
      opcode >= InternalOpcode.LR_W &&
      opcode <= InternalOpcode.AMOMAXU_D
    );
  }

  /**
   * Get the latency for an atomic operation.
   * All atomic ops require memory access, so latency depends on cache.
   * Base latency is 1 cycle for address generation.
   */
  getLatency(_opcode: number): number {
    return 1; // Address generation only; memory latency added elsewhere
  }

  /**
   * Execute an atomic operation.
   * Returns address generation result; actual memory operation handled separately.
   */
  execute(
    opcode: number,
    ctx: ExecutionContext,
    threadId: number = 0,
    memoryValue: bigint = 0n
  ): AtomicResult {
    // Compute address (rs1)
    const address = ctx.rs1Value;
    const size = this.getOperationSize(opcode);

    // Check alignment
    if (!this.checkAlignment(address, size)) {
      const isLoad = this.isLoadReserved(opcode);
      const cause = isLoad
        ? EXCEPTION.LOAD_ADDRESS_MISALIGNED
        : EXCEPTION.STORE_ADDRESS_MISALIGNED;

      return {
        ...createExceptionResult(cause, address),
        memAddress: address,
        memSize: size,
        writeValue: 0n,
        isStore: false,
      };
    }

    // Handle based on operation type
    if (this.isLoadReserved(opcode)) {
      return this.executeLR(opcode, address, size, threadId, memoryValue);
    } else if (this.isStoreConditional(opcode)) {
      return this.executeSC(opcode, ctx, address, size, threadId);
    } else {
      return this.executeAMO(opcode, ctx, address, size, memoryValue);
    }
  }

  /**
   * Execute Load-Reserved operation.
   */
  private executeLR(
    _opcode: number,
    address: bigint,
    size: number,
    threadId: number,
    memoryValue: bigint
  ): AtomicResult {
    // Create reservation
    this.createReservation(address, size, threadId);

    // Sign-extend value if needed (LR.W returns sign-extended 32-bit)
    let value = memoryValue;
    if (size === 4) {
      // Sign-extend 32-bit to 64-bit
      if (value & 0x80000000n) {
        value = value | 0xFFFFFFFF00000000n;
      }
    }

    return {
      ...createExecutionResult(value),
      memAddress: address,
      memSize: size,
      writeValue: 0n,
      isStore: false,
      readValue: value,
    };
  }

  /**
   * Execute Store-Conditional operation.
   */
  private executeSC(
    _opcode: number,
    ctx: ExecutionContext,
    address: bigint,
    size: number,
    threadId: number
  ): AtomicResult {
    // Check if reservation is valid
    const hasReservation = this.checkReservation(address, size, threadId);

    if (hasReservation) {
      // Clear reservation on success
      this.clearReservation(threadId);

      // Value to store (truncated to size)
      let writeValue = ctx.rs2Value;
      if (size === 4) {
        writeValue = writeValue & 0xFFFFFFFFn;
      }

      return {
        ...createExecutionResult(0n), // rd = 0 on success
        memAddress: address,
        memSize: size,
        writeValue,
        isStore: true,
        scSuccess: true,
      };
    } else {
      // Reservation invalid - SC fails
      return {
        ...createExecutionResult(1n), // rd = 1 on failure
        memAddress: address,
        memSize: size,
        writeValue: 0n,
        isStore: false,
        scSuccess: false,
      };
    }
  }

  /**
   * Execute AMO (Atomic Memory Operation).
   */
  private executeAMO(
    opcode: number,
    ctx: ExecutionContext,
    address: bigint,
    size: number,
    memoryValue: bigint
  ): AtomicResult {
    // Read value from memory (sign-extended for 32-bit)
    let readValue = memoryValue;
    if (size === 4) {
      if (readValue & 0x80000000n) {
        readValue = readValue | 0xFFFFFFFF00000000n;
      }
    }

    // Compute new value based on operation
    const operand = size === 4
      ? (ctx.rs2Value & 0xFFFFFFFFn)
      : ctx.rs2Value;

    let writeValue = this.computeAMOResult(opcode, readValue, operand, size);

    // Truncate to size for write
    if (size === 4) {
      writeValue = writeValue & 0xFFFFFFFFn;
    }

    // Result to rd is the original memory value
    return {
      ...createExecutionResult(readValue),
      memAddress: address,
      memSize: size,
      writeValue,
      isStore: true,
      readValue,
    };
  }

  /**
   * Compute the result of an AMO operation.
   */
  private computeAMOResult(
    opcode: number,
    memValue: bigint,
    operand: bigint,
    size: number
  ): bigint {
    // Handle sign extension for comparisons
    const signBit = size === 4 ? 31 : 63;
    const signMask = 1n << BigInt(signBit);
    const valueMask = size === 4 ? 0xFFFFFFFFn : 0xFFFFFFFFFFFFFFFFn;

    // Sign-extended values for signed comparisons
    const memSigned = this.signExtend(memValue & valueMask, size);
    const opSigned = this.signExtend(operand & valueMask, size);

    switch (opcode) {
      case InternalOpcode.AMOSWAP_W:
      case InternalOpcode.AMOSWAP_D:
        return operand;

      case InternalOpcode.AMOADD_W:
      case InternalOpcode.AMOADD_D:
        return (memValue + operand) & valueMask;

      case InternalOpcode.AMOXOR_W:
      case InternalOpcode.AMOXOR_D:
        return (memValue ^ operand) & valueMask;

      case InternalOpcode.AMOAND_W:
      case InternalOpcode.AMOAND_D:
        return (memValue & operand) & valueMask;

      case InternalOpcode.AMOOR_W:
      case InternalOpcode.AMOOR_D:
        return (memValue | operand) & valueMask;

      case InternalOpcode.AMOMIN_W:
      case InternalOpcode.AMOMIN_D:
        return memSigned < opSigned ? memValue : operand;

      case InternalOpcode.AMOMAX_W:
      case InternalOpcode.AMOMAX_D:
        return memSigned > opSigned ? memValue : operand;

      case InternalOpcode.AMOMINU_W:
      case InternalOpcode.AMOMINU_D:
        return (memValue & valueMask) < (operand & valueMask) ? memValue : operand;

      case InternalOpcode.AMOMAXU_W:
      case InternalOpcode.AMOMAXU_D:
        return (memValue & valueMask) > (operand & valueMask) ? memValue : operand;

      default:
        return memValue;
    }
  }

  /**
   * Sign-extend a value.
   */
  private signExtend(value: bigint, size: number): bigint {
    const signBit = size === 4 ? 31 : 63;
    const signMask = 1n << BigInt(signBit);
    const valueMask = size === 4 ? 0xFFFFFFFFn : 0xFFFFFFFFFFFFFFFFn;

    if (value & signMask) {
      // Negative - extend sign
      if (size === 4) {
        return value | 0xFFFFFFFF00000000n;
      }
    }
    return value & valueMask;
  }

  /**
   * Create a reservation for LR.
   */
  private createReservation(address: bigint, size: number, threadId: number): void {
    const threadReservations = this.reservations[threadId];
    if (!threadReservations) return;

    // Find free slot or reuse oldest
    let slot = threadReservations.find(r => !r.valid);
    if (!slot) {
      // All slots used - invalidate oldest
      slot = threadReservations.reduce((oldest, current) =>
        current.cycle < oldest.cycle ? current : oldest
      );
    }

    if (slot) {
      slot.address = address;
      slot.size = size;
      slot.threadId = threadId;
      slot.cycle = this.currentCycle;
      slot.valid = true;
    }
  }

  /**
   * Check if a reservation exists for SC.
   */
  private checkReservation(address: bigint, size: number, threadId: number): boolean {
    const threadReservations = this.reservations[threadId];
    if (!threadReservations) return false;

    for (const res of threadReservations) {
      if (!res.valid) continue;

      // Check timeout
      if (this.config.reservationTimeout > 0) {
        if (this.currentCycle - res.cycle > this.config.reservationTimeout) {
          res.valid = false;
          continue;
        }
      }

      // Check address and size match
      if (res.address === address && res.size === size) {
        return true;
      }
    }

    return false;
  }

  /**
   * Clear all reservations for a thread.
   */
  private clearReservation(threadId: number): void {
    const threadReservations = this.reservations[threadId];
    if (!threadReservations) return;

    for (const res of threadReservations) {
      res.valid = false;
    }
  }

  /**
   * Invalidate reservations to an address (called by external stores).
   */
  invalidateReservation(address: bigint, size: number): void {
    for (const threadReservations of this.reservations) {
      for (const res of threadReservations) {
        if (!res.valid) continue;

        // Check for overlap
        const resEnd = res.address + BigInt(res.size);
        const storeEnd = address + BigInt(size);

        if (address < resEnd && storeEnd > res.address) {
          res.valid = false;
        }
      }
    }
  }

  /**
   * Get operation size (4 for .W, 8 for .D).
   */
  private getOperationSize(opcode: number): number {
    switch (opcode) {
      case InternalOpcode.LR_W:
      case InternalOpcode.SC_W:
      case InternalOpcode.AMOSWAP_W:
      case InternalOpcode.AMOADD_W:
      case InternalOpcode.AMOXOR_W:
      case InternalOpcode.AMOAND_W:
      case InternalOpcode.AMOOR_W:
      case InternalOpcode.AMOMIN_W:
      case InternalOpcode.AMOMAX_W:
      case InternalOpcode.AMOMINU_W:
      case InternalOpcode.AMOMAXU_W:
        return 4;

      case InternalOpcode.LR_D:
      case InternalOpcode.SC_D:
      case InternalOpcode.AMOSWAP_D:
      case InternalOpcode.AMOADD_D:
      case InternalOpcode.AMOXOR_D:
      case InternalOpcode.AMOAND_D:
      case InternalOpcode.AMOOR_D:
      case InternalOpcode.AMOMIN_D:
      case InternalOpcode.AMOMAX_D:
      case InternalOpcode.AMOMINU_D:
      case InternalOpcode.AMOMAXU_D:
        return 8;

      default:
        return 4;
    }
  }

  /**
   * Check if opcode is Load-Reserved.
   */
  private isLoadReserved(opcode: number): boolean {
    return opcode === InternalOpcode.LR_W || opcode === InternalOpcode.LR_D;
  }

  /**
   * Check if opcode is Store-Conditional.
   */
  private isStoreConditional(opcode: number): boolean {
    return opcode === InternalOpcode.SC_W || opcode === InternalOpcode.SC_D;
  }

  /**
   * Check address alignment.
   */
  private checkAlignment(address: bigint, size: number): boolean {
    return (address & BigInt(size - 1)) === 0n;
  }

  /**
   * Update cycle counter (call each cycle).
   */
  tick(): void {
    this.currentCycle++;
  }

  /**
   * Reset the unit.
   */
  reset(): void {
    this.currentCycle = 0;
    for (const threadReservations of this.reservations) {
      for (const res of threadReservations) {
        res.valid = false;
      }
    }
  }

  /**
   * Get current reservations (for debugging).
   */
  getReservations(): ReservationEntry[][] {
    return this.reservations.map(tr => tr.map(r => ({ ...r })));
  }
}

/**
 * Create a new AtomicUnit.
 */
export function createAtomicUnit(config?: Partial<AtomicUnitConfig>): AtomicUnit {
  return new AtomicUnit(config);
}
