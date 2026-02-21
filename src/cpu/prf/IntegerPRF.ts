// ABOUTME: Integer Physical Register File with 384 registers × 64-bit.
// ABOUTME: Supports 20 read ports and 10 write ports per spec Section 3.2.2.

import { RegisterFile, PHYSICAL_REGISTER_COUNTS } from '@/microarch/types/uop';
import { PhysicalRegisterFile, PRFConfig } from './PhysicalRegisterFile';

/**
 * Integer PRF configuration per spec.
 */
export const INTEGER_PRF_CONFIG: PRFConfig = {
  registerCount: PHYSICAL_REGISTER_COUNTS[RegisterFile.INTEGER], // 384
  readPorts: 20,
  writePorts: 10,
  regFileType: RegisterFile.INTEGER,
  registerWidth: 64,
};

/**
 * Integer Physical Register File.
 *
 * 384 × 64-bit registers with:
 * - 20 read ports (3 sources × 6+ execution units plus bypass)
 * - 10 write ports (matching issue width)
 *
 * Register x0 (physical register 0) is hardwired to zero and
 * should never be written with a non-zero value.
 */
export class IntegerPRF extends PhysicalRegisterFile {
  constructor() {
    super(INTEGER_PRF_CONFIG);

    // Initialize architectural registers (0-31) as valid
    // Physical reg 0 always returns 0 (x0 hardwired zero)
    for (let i = 0; i < 32; i++) {
      this.valid[i] = true;
    }
    this.registers[0] = 0n; // x0 is always 0
  }

  /**
   * Override read to handle x0 (always returns 0).
   * Physical register 0 corresponds to architectural x0.
   */
  override read(physReg: number): { value: bigint; success: boolean } {
    // If reading what's mapped from x0, always return 0
    // Note: In practice, x0 is handled during rename by not reading at all
    // and marking the source as "ready with value 0"
    const result = super.read(physReg);

    // If this is physical register 0, override to return 0
    if (physReg === 0) {
      return { value: 0n, success: result.success };
    }

    return result;
  }

  /**
   * Override write to prevent writing to physical register 0 (x0).
   */
  override write(physReg: number, value: bigint): boolean {
    // Prevent writes to x0's physical register
    // In practice, x0 shouldn't be renamed to a new physical register anyway
    if (physReg === 0) {
      // Still consume a write port but don't actually write
      if (!this.hasWritePort()) {
        this.stats.writePortConflicts++;
        return false;
      }
      this.currentCycleWrites++;
      return true;
    }

    return super.write(physReg, value);
  }

  /**
   * Sign-extend a value from a given bit width to 64 bits.
   */
  signExtend(value: bigint, fromWidth: number): bigint {
    const signBit = 1n << BigInt(fromWidth - 1);
    const mask = (1n << BigInt(fromWidth)) - 1n;
    const truncated = value & mask;

    if (truncated & signBit) {
      // Negative - sign extend with 1s
      return truncated | (~mask & 0xFFFFFFFFFFFFFFFFn);
    }
    return truncated;
  }

  /**
   * Read and sign-extend from 32 bits to 64 bits.
   * Used for W-suffix instructions (ADDW, etc.)
   */
  readSignExtended32(physReg: number): { value: bigint; success: boolean } {
    const result = this.read(physReg);
    if (result.success) {
      // Sign-extend from 32-bit to 64-bit
      result.value = this.signExtend(result.value, 32);
    }
    return result;
  }

  /**
   * Reset the integer PRF to initial state.
   */
  override reset(): void {
    super.reset();

    // Re-initialize architectural registers as valid
    for (let i = 0; i < 32; i++) {
      this.valid[i] = true;
    }
    this.registers[0] = 0n; // x0 is always 0
  }
}

/**
 * Create a new Integer PRF instance.
 */
export function createIntegerPRF(): IntegerPRF {
  return new IntegerPRF();
}
