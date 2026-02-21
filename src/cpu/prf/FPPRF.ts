// ABOUTME: Floating-Point Physical Register File with 256 registers × 64-bit.
// ABOUTME: Supports 12 read ports and 6 write ports per spec Section 3.2.2.

import { RegisterFile, PHYSICAL_REGISTER_COUNTS } from '@/microarch/types/uop';
import { PhysicalRegisterFile, PRFConfig } from './PhysicalRegisterFile';

/**
 * FP PRF configuration per spec.
 */
export const FP_PRF_CONFIG: PRFConfig = {
  registerCount: PHYSICAL_REGISTER_COUNTS[RegisterFile.FP], // 256
  readPorts: 12, // 3 sources × 4 FP execution ports
  writePorts: 6,
  regFileType: RegisterFile.FP,
  registerWidth: 64,
};

/**
 * IEEE 754 special value constants.
 */
export const FP_SPECIAL_VALUES = {
  /** Positive infinity (double) */
  POS_INF: 0x7FF0000000000000n,
  /** Negative infinity (double) */
  NEG_INF: 0xFFF0000000000000n,
  /** Canonical quiet NaN (double) */
  QNAN: 0x7FF8000000000000n,
  /** Signaling NaN (double) */
  SNAN: 0x7FF0000000000001n,
  /** Positive zero (double) */
  POS_ZERO: 0x0000000000000000n,
  /** Negative zero (double) */
  NEG_ZERO: 0x8000000000000000n,

  /** Positive infinity (single, NaN-boxed) */
  POS_INF_S: 0xFFFFFFFF7F800000n,
  /** Canonical quiet NaN (single, NaN-boxed) */
  QNAN_S: 0xFFFFFFFF7FC00000n,
} as const;

/**
 * Floating-Point Physical Register File.
 *
 * 256 × 64-bit registers with:
 * - 12 read ports (3 sources for FMA × 4 FP units)
 * - 6 write ports
 *
 * Stores both single and double precision values.
 * Single-precision values are NaN-boxed (upper 32 bits all 1s).
 */
export class FPPRF extends PhysicalRegisterFile {
  constructor() {
    super(FP_PRF_CONFIG);

    // Initialize architectural registers (f0-f31) as valid with NaN
    // Per RISC-V spec, uninitialized FP registers contain NaN
    for (let i = 0; i < 32; i++) {
      this.valid[i] = true;
      this.registers[i] = FP_SPECIAL_VALUES.QNAN;
    }
  }

  /**
   * Read a double-precision (64-bit) value.
   */
  readDouble(physReg: number): { value: bigint; success: boolean } {
    return this.read(physReg);
  }

  /**
   * Read a single-precision (32-bit) value.
   * Checks for proper NaN-boxing and returns canonical NaN if not boxed.
   */
  readSingle(physReg: number): { value: bigint; success: boolean } {
    const result = this.read(physReg);
    if (result.success) {
      // Check NaN-boxing: upper 32 bits must be all 1s
      const upper32 = result.value >> 32n;
      if (upper32 !== 0xFFFFFFFFn) {
        // Not properly NaN-boxed, return canonical NaN
        result.value = FP_SPECIAL_VALUES.QNAN_S;
      }
    }
    return result;
  }

  /**
   * Write a double-precision (64-bit) value.
   */
  writeDouble(physReg: number, value: bigint): boolean {
    return this.write(physReg, value);
  }

  /**
   * Write a single-precision (32-bit) value with NaN-boxing.
   * The upper 32 bits are set to all 1s per RISC-V spec.
   */
  writeSingle(physReg: number, value: bigint): boolean {
    // NaN-box: set upper 32 bits to all 1s
    const nanBoxed = (value & 0xFFFFFFFFn) | 0xFFFFFFFF00000000n;
    return this.write(physReg, nanBoxed);
  }

  /**
   * Check if a value is NaN (either single or double).
   */
  static isNaN(value: bigint, isSingle: boolean): boolean {
    if (isSingle) {
      // Single precision: exponent all 1s, mantissa non-zero
      const exp = (value >> 23n) & 0xFFn;
      const mantissa = value & 0x7FFFFFn;
      return exp === 0xFFn && mantissa !== 0n;
    } else {
      // Double precision: exponent all 1s, mantissa non-zero
      const exp = (value >> 52n) & 0x7FFn;
      const mantissa = value & 0xFFFFFFFFFFFFFn;
      return exp === 0x7FFn && mantissa !== 0n;
    }
  }

  /**
   * Check if a value is infinity (either single or double).
   */
  static isInfinity(value: bigint, isSingle: boolean): boolean {
    if (isSingle) {
      const exp = (value >> 23n) & 0xFFn;
      const mantissa = value & 0x7FFFFFn;
      return exp === 0xFFn && mantissa === 0n;
    } else {
      const exp = (value >> 52n) & 0x7FFn;
      const mantissa = value & 0xFFFFFFFFFFFFFn;
      return exp === 0x7FFn && mantissa === 0n;
    }
  }

  /**
   * Check if a value is zero (positive or negative).
   */
  static isZero(value: bigint, isSingle: boolean): boolean {
    if (isSingle) {
      return (value & 0x7FFFFFFFn) === 0n;
    } else {
      return (value & 0x7FFFFFFFFFFFFFFFn) === 0n;
    }
  }

  /**
   * Reset the FP PRF to initial state.
   */
  override reset(): void {
    super.reset();

    // Re-initialize architectural registers with canonical NaN
    for (let i = 0; i < 32; i++) {
      this.valid[i] = true;
      this.registers[i] = FP_SPECIAL_VALUES.QNAN;
    }
  }
}

/**
 * Create a new FP PRF instance.
 */
export function createFPPRF(): FPPRF {
  return new FPPRF();
}
