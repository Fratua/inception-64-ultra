// ABOUTME: Vector Physical Register File with 128 registers × 256-bit (VLEN=256).
// ABOUTME: Supports 8 read ports and 4 write ports per spec Section 3.2.2.

import { RegisterFile, PHYSICAL_REGISTER_COUNTS } from '@/microarch/types/uop';
import { PhysicalRegisterFile, PRFConfig, ReadPortResult } from './PhysicalRegisterFile';

/**
 * Vector register configuration.
 */
export const VECTOR_CONFIG = {
  /** Vector Length in bits */
  VLEN: 256,
  /** Maximum element width in bits */
  ELEN: 64,
  /** Number of 64-bit lanes */
  LANES: 4,
} as const;

/**
 * Vector PRF configuration per spec.
 */
export const VECTOR_PRF_CONFIG: PRFConfig = {
  registerCount: PHYSICAL_REGISTER_COUNTS[RegisterFile.VECTOR], // 128
  readPorts: 8,
  writePorts: 4,
  regFileType: RegisterFile.VECTOR,
  registerWidth: VECTOR_CONFIG.VLEN, // 256 bits
};

/**
 * Vector register value - 256 bits as 4 × 64-bit lanes.
 */
export interface VectorValue {
  /** Four 64-bit lanes */
  lanes: [bigint, bigint, bigint, bigint];
}

/**
 * Create a zero vector value.
 */
export function createZeroVector(): VectorValue {
  return { lanes: [0n, 0n, 0n, 0n] };
}

/**
 * Convert vector value to/from single bigint (for storage).
 */
export function vectorToBigint(vec: VectorValue): bigint {
  return vec.lanes[0] |
    (vec.lanes[1] << 64n) |
    (vec.lanes[2] << 128n) |
    (vec.lanes[3] << 192n);
}

export function bigintToVector(value: bigint): VectorValue {
  const mask64 = (1n << 64n) - 1n;
  return {
    lanes: [
      value & mask64,
      (value >> 64n) & mask64,
      (value >> 128n) & mask64,
      (value >> 192n) & mask64,
    ],
  };
}

/**
 * Vector Physical Register File.
 *
 * 128 × 256-bit registers with:
 * - 8 read ports
 * - 4 write ports
 * - VLEN = 256 bits (4 lanes × 64-bit)
 *
 * Supports different element widths (SEW): 8, 16, 32, 64 bits.
 */
export class VectorPRF extends PhysicalRegisterFile {
  constructor() {
    super(VECTOR_PRF_CONFIG);

    // Initialize architectural registers (v0-v31) as valid with zeros
    for (let i = 0; i < 32; i++) {
      this.valid[i] = true;
      this.registers[i] = 0n;
    }
  }

  /**
   * Read a vector register as VectorValue.
   */
  readVector(physReg: number): { value: VectorValue; success: boolean } {
    const result = this.read(physReg);
    return {
      value: bigintToVector(result.value),
      success: result.success,
    };
  }

  /**
   * Write a vector register from VectorValue.
   */
  writeVector(physReg: number, value: VectorValue): boolean {
    return this.write(physReg, vectorToBigint(value));
  }

  /**
   * Read a specific lane from a vector register.
   */
  readLane(physReg: number, lane: number): { value: bigint; success: boolean } {
    if (lane < 0 || lane >= VECTOR_CONFIG.LANES) {
      return { value: 0n, success: false };
    }

    const result = this.readVector(physReg);
    const laneValue = result.value.lanes[lane as 0 | 1 | 2 | 3];
    return {
      value: laneValue ?? 0n,
      success: result.success,
    };
  }

  /**
   * Write a specific lane in a vector register.
   * Other lanes are preserved.
   */
  writeLane(physReg: number, lane: number, value: bigint): boolean {
    if (lane < 0 || lane >= VECTOR_CONFIG.LANES) {
      return false;
    }

    // Read current value (bypassing port tracking for internal use)
    const current = bigintToVector(this.peek(physReg));

    // Update the specific lane
    const mask64 = (1n << 64n) - 1n;
    current.lanes[lane] = value & mask64;

    // Write back
    return this.writeVector(physReg, current);
  }

  /**
   * Read elements from a vector register with specified element width.
   * Returns array of elements.
   *
   * @param physReg Physical register number
   * @param sew Selected Element Width in bits (8, 16, 32, 64)
   * @param vl Vector length (number of elements to read)
   */
  readElements(physReg: number, sew: number, vl: number): { elements: bigint[]; success: boolean } {
    const result = this.read(physReg);
    if (!result.success) {
      return { elements: [], success: false };
    }

    const elementsPerReg = VECTOR_CONFIG.VLEN / sew;
    const count = Math.min(vl, elementsPerReg);
    const elements: bigint[] = [];
    const mask = (1n << BigInt(sew)) - 1n;

    for (let i = 0; i < count; i++) {
      const bitOffset = BigInt(i * sew);
      elements.push((result.value >> bitOffset) & mask);
    }

    return { elements, success: true };
  }

  /**
   * Write elements to a vector register with specified element width.
   *
   * @param physReg Physical register number
   * @param sew Selected Element Width in bits (8, 16, 32, 64)
   * @param elements Array of element values to write
   * @param mask Bit mask indicating which elements to write (optional)
   */
  writeElements(
    physReg: number,
    sew: number,
    elements: bigint[],
    mask?: bigint
  ): boolean {
    const elementsPerReg = VECTOR_CONFIG.VLEN / sew;
    const elemMask = (1n << BigInt(sew)) - 1n;

    let value = 0n;

    // If mask provided, read current value for unmasked elements
    let current = 0n;
    if (mask !== undefined) {
      current = this.peek(physReg);
    }

    for (let i = 0; i < elementsPerReg; i++) {
      const bitOffset = BigInt(i * sew);

      if (mask !== undefined && !((mask >> BigInt(i)) & 1n)) {
        // Masked off - preserve current value
        value |= ((current >> bitOffset) & elemMask) << bitOffset;
      } else if (i < elements.length) {
        // Write new value
        value |= (elements[i]! & elemMask) << bitOffset;
      }
      // Elements beyond array length are written as 0
    }

    return this.write(physReg, value);
  }

  /**
   * Get the mask register (v0) for predicated operations.
   * Returns a bigint where each bit corresponds to one element.
   */
  getMask(sew: number): bigint {
    // v0 is always at physical register 0 (or whatever maps to arch v0)
    // For simplicity, assume physical reg 0 = v0 initially
    return this.peek(0);
  }

  /**
   * Reset the vector PRF to initial state.
   */
  override reset(): void {
    super.reset();

    // Re-initialize architectural registers with zeros
    for (let i = 0; i < 32; i++) {
      this.valid[i] = true;
      this.registers[i] = 0n;
    }
  }
}

/**
 * Create a new Vector PRF instance.
 */
export function createVectorPRF(): VectorPRF {
  return new VectorPRF();
}
