// ABOUTME: Vector ALU execution unit for RVV integer operations.
// ABOUTME: Handles VADD, VSUB, VAND, VOR, VXOR, shifts, min/max, compare, multiply.

import { InternalOpcode } from '../decode/InstructionDecoder';
import {
  type ExecutionResult,
  type ExecutionContext,
  createExecutionResult,
} from './ExecutionUnit';
import {
  type VectorRegister,
  type VectorState,
  type SEW,
  VECTOR_CONFIG,
  readVectorElement,
  writeVectorElement,
  createVectorRegister,
  isElementActive,
} from './VectorConfig';

/**
 * Vector ALU execution result.
 */
export interface VectorALUResult extends ExecutionResult {
  /** Result vector register */
  vdData: VectorRegister;
  /** Mask result (for compare operations) */
  maskResult?: VectorRegister;
  /** Elements processed */
  elementsProcessed: number;
}

/**
 * Vector ALU context with vector operands.
 */
export interface VectorALUContext extends ExecutionContext {
  /** Source vector register 1 data */
  vs1Data: VectorRegister;
  /** Source vector register 2 data */
  vs2Data: VectorRegister;
  /** Destination vector register data (for accumulate ops) */
  vdData: VectorRegister;
  /** Mask register (v0) */
  v0Data: VectorRegister;
  /** Scalar value (for VX/VI forms) */
  scalarValue: bigint;
  /** Vector state (vl, vtype, etc.) */
  vstate: VectorState;
  /** Mask disabled (vm=1) */
  vm: boolean;
}

/**
 * Vector ALU Unit.
 *
 * Features:
 * - 4-lane SIMD execution (256-bit VLEN)
 * - Support for SEW 8/16/32/64
 * - Integer arithmetic: add, sub, and, or, xor
 * - Shifts: sll, srl, sra
 * - Min/max: signed and unsigned
 * - Multiply: mul, mulh, mulhu, mulhsu
 * - Compare: eq, ne, lt, le, gt, ge (signed/unsigned)
 */
export class VectorALU {
  /** Latency in cycles */
  private latency: number = 4;

  /**
   * Check if this unit can handle the given opcode.
   */
  canHandle(opcode: number): boolean {
    return (
      // Integer arithmetic
      (opcode >= InternalOpcode.VADD_VV && opcode <= InternalOpcode.VRSUB_VI) ||
      // Logical
      (opcode >= InternalOpcode.VAND_VV && opcode <= InternalOpcode.VXOR_VI) ||
      // Shifts
      (opcode >= InternalOpcode.VSLL_VV && opcode <= InternalOpcode.VSRA_VI) ||
      // Min/max
      (opcode >= InternalOpcode.VMINU_VV && opcode <= InternalOpcode.VMAX_VX) ||
      // Multiply
      (opcode >= InternalOpcode.VMUL_VV && opcode <= InternalOpcode.VMULHSU_VX) ||
      // Compare
      (opcode >= InternalOpcode.VMSEQ_VV && opcode <= InternalOpcode.VMSGT_VI) ||
      // Mask operations
      (opcode >= InternalOpcode.VMAND_MM && opcode <= InternalOpcode.VMSOF_M)
    );
  }

  /**
   * Get latency for the given opcode.
   */
  getLatency(opcode: number): number {
    // Multiply operations take longer
    if (opcode >= InternalOpcode.VMUL_VV && opcode <= InternalOpcode.VMULHSU_VX) {
      return 6;
    }
    return this.latency;
  }

  /**
   * Execute vector ALU operation.
   */
  execute(opcode: number, ctx: VectorALUContext): VectorALUResult {
    const vdData = createVectorRegister();
    const sew = ctx.vstate.vtype.sew;
    const vl = ctx.vstate.vl;
    let elementsProcessed = 0;

    // Process each active element
    for (let i = 0; i < vl; i++) {
      if (!isElementActive(ctx.v0Data, i, ctx.vm)) {
        // Masked off - copy old value or set to agnostic pattern
        const oldVal = readVectorElement(ctx.vdData, i, sew);
        writeVectorElement(vdData, i, sew, oldVal);
        continue;
      }

      const result = this.executeElement(opcode, ctx, i, sew);
      writeVectorElement(vdData, i, sew, result);
      elementsProcessed++;
    }

    // Handle tail elements (beyond vl)
    const vlmax = Math.floor((VECTOR_CONFIG.VLEN / sew) *
      (ctx.vstate.vtype.lmul >= 0 ? (1 << ctx.vstate.vtype.lmul) : 1 / (1 << (-ctx.vstate.vtype.lmul))));

    for (let i = vl; i < vlmax; i++) {
      // Tail agnostic - can be any value, we leave as 0
      writeVectorElement(vdData, i, sew, 0n);
    }

    return {
      ...createExecutionResult(0n),  // rd not used for vector ops
      vdData,
      elementsProcessed,
    };
  }

  /**
   * Execute operation on a single element.
   */
  private executeElement(
    opcode: number,
    ctx: VectorALUContext,
    elementIndex: number,
    sew: SEW
  ): bigint {
    const vs1 = readVectorElement(ctx.vs1Data, elementIndex, sew);
    const vs2 = readVectorElement(ctx.vs2Data, elementIndex, sew);
    const scalar = ctx.scalarValue & ((1n << BigInt(sew)) - 1n);
    const mask = (1n << BigInt(sew)) - 1n;

    switch (opcode) {
      // Addition
      case InternalOpcode.VADD_VV:
        return (vs2 + vs1) & mask;
      case InternalOpcode.VADD_VX:
      case InternalOpcode.VADD_VI:
        return (vs2 + scalar) & mask;

      // Subtraction
      case InternalOpcode.VSUB_VV:
        return (vs2 - vs1) & mask;
      case InternalOpcode.VSUB_VX:
        return (vs2 - scalar) & mask;
      case InternalOpcode.VRSUB_VX:
      case InternalOpcode.VRSUB_VI:
        return (scalar - vs2) & mask;

      // Logical AND
      case InternalOpcode.VAND_VV:
        return vs2 & vs1;
      case InternalOpcode.VAND_VX:
      case InternalOpcode.VAND_VI:
        return vs2 & scalar;

      // Logical OR
      case InternalOpcode.VOR_VV:
        return vs2 | vs1;
      case InternalOpcode.VOR_VX:
      case InternalOpcode.VOR_VI:
        return vs2 | scalar;

      // Logical XOR
      case InternalOpcode.VXOR_VV:
        return vs2 ^ vs1;
      case InternalOpcode.VXOR_VX:
      case InternalOpcode.VXOR_VI:
        return vs2 ^ scalar;

      // Shift left
      case InternalOpcode.VSLL_VV:
        return (vs2 << (vs1 & BigInt(sew - 1))) & mask;
      case InternalOpcode.VSLL_VX:
      case InternalOpcode.VSLL_VI:
        return (vs2 << (scalar & BigInt(sew - 1))) & mask;

      // Shift right logical
      case InternalOpcode.VSRL_VV:
        return vs2 >> (vs1 & BigInt(sew - 1));
      case InternalOpcode.VSRL_VX:
      case InternalOpcode.VSRL_VI:
        return vs2 >> (scalar & BigInt(sew - 1));

      // Shift right arithmetic
      case InternalOpcode.VSRA_VV:
        return this.signedShiftRight(vs2, vs1 & BigInt(sew - 1), sew);
      case InternalOpcode.VSRA_VX:
      case InternalOpcode.VSRA_VI:
        return this.signedShiftRight(vs2, scalar & BigInt(sew - 1), sew);

      // Unsigned minimum
      case InternalOpcode.VMINU_VV:
        return vs2 < vs1 ? vs2 : vs1;
      case InternalOpcode.VMINU_VX:
        return vs2 < scalar ? vs2 : scalar;

      // Signed minimum
      case InternalOpcode.VMIN_VV:
        return this.signedLessThan(vs2, vs1, sew) ? vs2 : vs1;
      case InternalOpcode.VMIN_VX:
        return this.signedLessThan(vs2, scalar, sew) ? vs2 : scalar;

      // Unsigned maximum
      case InternalOpcode.VMAXU_VV:
        return vs2 > vs1 ? vs2 : vs1;
      case InternalOpcode.VMAXU_VX:
        return vs2 > scalar ? vs2 : scalar;

      // Signed maximum
      case InternalOpcode.VMAX_VV:
        return this.signedLessThan(vs1, vs2, sew) ? vs2 : vs1;
      case InternalOpcode.VMAX_VX:
        return this.signedLessThan(scalar, vs2, sew) ? vs2 : scalar;

      // Multiply low
      case InternalOpcode.VMUL_VV:
        return (vs2 * vs1) & mask;
      case InternalOpcode.VMUL_VX:
        return (vs2 * scalar) & mask;

      // Multiply high signed
      case InternalOpcode.VMULH_VV:
        return this.multiplyHigh(vs2, vs1, sew, true, true);
      case InternalOpcode.VMULH_VX:
        return this.multiplyHigh(vs2, scalar, sew, true, true);

      // Multiply high unsigned
      case InternalOpcode.VMULHU_VV:
        return this.multiplyHigh(vs2, vs1, sew, false, false);
      case InternalOpcode.VMULHU_VX:
        return this.multiplyHigh(vs2, scalar, sew, false, false);

      // Multiply high signed-unsigned
      case InternalOpcode.VMULHSU_VV:
        return this.multiplyHigh(vs2, vs1, sew, true, false);
      case InternalOpcode.VMULHSU_VX:
        return this.multiplyHigh(vs2, scalar, sew, true, false);

      // Compare equal
      case InternalOpcode.VMSEQ_VV:
        return vs2 === vs1 ? 1n : 0n;
      case InternalOpcode.VMSEQ_VX:
      case InternalOpcode.VMSEQ_VI:
        return vs2 === scalar ? 1n : 0n;

      // Compare not equal
      case InternalOpcode.VMSNE_VV:
        return vs2 !== vs1 ? 1n : 0n;
      case InternalOpcode.VMSNE_VX:
      case InternalOpcode.VMSNE_VI:
        return vs2 !== scalar ? 1n : 0n;

      // Compare less than unsigned
      case InternalOpcode.VMSLTU_VV:
        return vs2 < vs1 ? 1n : 0n;
      case InternalOpcode.VMSLTU_VX:
        return vs2 < scalar ? 1n : 0n;

      // Compare less than signed
      case InternalOpcode.VMSLT_VV:
        return this.signedLessThan(vs2, vs1, sew) ? 1n : 0n;
      case InternalOpcode.VMSLT_VX:
        return this.signedLessThan(vs2, scalar, sew) ? 1n : 0n;

      // Compare less than or equal unsigned
      case InternalOpcode.VMSLEU_VV:
        return vs2 <= vs1 ? 1n : 0n;
      case InternalOpcode.VMSLEU_VX:
      case InternalOpcode.VMSLEU_VI:
        return vs2 <= scalar ? 1n : 0n;

      // Compare less than or equal signed
      case InternalOpcode.VMSLE_VV:
        return this.signedLessThanOrEqual(vs2, vs1, sew) ? 1n : 0n;
      case InternalOpcode.VMSLE_VX:
      case InternalOpcode.VMSLE_VI:
        return this.signedLessThanOrEqual(vs2, scalar, sew) ? 1n : 0n;

      // Compare greater than unsigned
      case InternalOpcode.VMSGTU_VX:
      case InternalOpcode.VMSGTU_VI:
        return vs2 > scalar ? 1n : 0n;

      // Compare greater than signed
      case InternalOpcode.VMSGT_VX:
      case InternalOpcode.VMSGT_VI:
        return this.signedLessThan(scalar, vs2, sew) ? 1n : 0n;

      // Mask operations (operate on full registers as bit vectors)
      case InternalOpcode.VMAND_MM:
        return vs2 & vs1;
      case InternalOpcode.VMNAND_MM:
        return ~(vs2 & vs1) & mask;
      case InternalOpcode.VMANDN_MM:
        return vs2 & (~vs1 & mask);
      case InternalOpcode.VMXOR_MM:
        return vs2 ^ vs1;
      case InternalOpcode.VMOR_MM:
        return vs2 | vs1;
      case InternalOpcode.VMNOR_MM:
        return ~(vs2 | vs1) & mask;
      case InternalOpcode.VMORN_MM:
        return vs2 | (~vs1 & mask);
      case InternalOpcode.VMXNOR_MM:
        return ~(vs2 ^ vs1) & mask;

      default:
        return 0n;
    }
  }

  /**
   * Signed arithmetic right shift.
   */
  private signedShiftRight(value: bigint, shamt: bigint, sew: number): bigint {
    const signBit = 1n << BigInt(sew - 1);
    const mask = (1n << BigInt(sew)) - 1n;
    const isNegative = (value & signBit) !== 0n;

    if (isNegative) {
      // Sign extend during shift
      const shifted = value >> shamt;
      const signExtension = ~((1n << (BigInt(sew) - shamt)) - 1n) & mask;
      return (shifted | signExtension) & mask;
    }
    return value >> shamt;
  }

  /**
   * Signed less than comparison.
   */
  private signedLessThan(a: bigint, b: bigint, sew: number): boolean {
    const signBit = 1n << BigInt(sew - 1);
    const aSign = (a & signBit) !== 0n;
    const bSign = (b & signBit) !== 0n;

    if (aSign !== bSign) {
      return aSign;  // Negative < Positive
    }
    return a < b;
  }

  /**
   * Signed less than or equal comparison.
   */
  private signedLessThanOrEqual(a: bigint, b: bigint, sew: number): boolean {
    return a === b || this.signedLessThan(a, b, sew);
  }

  /**
   * Multiply high (return upper half of product).
   */
  private multiplyHigh(
    a: bigint,
    b: bigint,
    sew: number,
    aSigned: boolean,
    bSigned: boolean
  ): bigint {
    const signBit = 1n << BigInt(sew - 1);
    const mask = (1n << BigInt(sew)) - 1n;

    let aExt = a;
    let bExt = b;

    // Sign extend if needed
    if (aSigned && (a & signBit) !== 0n) {
      aExt = a - (1n << BigInt(sew));
    }
    if (bSigned && (b & signBit) !== 0n) {
      bExt = b - (1n << BigInt(sew));
    }

    const product = aExt * bExt;
    const high = (product >> BigInt(sew)) & mask;

    return high;
  }
}

/**
 * Create a new Vector ALU unit.
 */
export function createVectorALU(): VectorALU {
  return new VectorALU();
}
