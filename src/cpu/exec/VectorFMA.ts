// ABOUTME: Vector FMA execution unit for RVV floating-point operations.
// ABOUTME: Handles VFADD, VFSUB, VFMUL, VFDIV, VFMA*, and FP reductions.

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
  SEW as SEWEnum,
  VECTOR_CONFIG,
  readVectorElement,
  writeVectorElement,
  createVectorRegister,
  isElementActive,
} from './VectorConfig';

/**
 * Vector FMA execution result.
 */
export interface VectorFMAResult extends ExecutionResult {
  /** Result vector register */
  vdData: VectorRegister;
  /** Elements processed */
  elementsProcessed: number;
  /** FP exception flags */
  fflags: number;
}

/**
 * Vector FMA context with vector operands.
 */
export interface VectorFMAContext extends ExecutionContext {
  /** Source vector register 1 data */
  vs1Data: VectorRegister;
  /** Source vector register 2 data */
  vs2Data: VectorRegister;
  /** Destination vector register data (for FMA accumulate) */
  vdData: VectorRegister;
  /** Mask register (v0) */
  v0Data: VectorRegister;
  /** Scalar FP value (for VF forms) */
  scalarFP: number;
  /** Vector state (vl, vtype, etc.) */
  vstate: VectorState;
  /** Mask disabled (vm=1) */
  vm: boolean;
  /** Rounding mode */
  rm: number;
}

/**
 * FP exception flags.
 */
const FFLAGS = {
  NX: 1 << 0,  // Inexact
  UF: 1 << 1,  // Underflow
  OF: 1 << 2,  // Overflow
  DZ: 1 << 3,  // Divide by zero
  NV: 1 << 4,  // Invalid
};

/**
 * Vector FMA Unit.
 *
 * Features:
 * - 4-lane SIMD execution (256-bit VLEN)
 * - Support for SEW 32 (single) and SEW 64 (double)
 * - Arithmetic: add, sub, mul, div, sqrt
 * - FMA: fmacc, fnmacc, fmsac, fnmsac, fmadd, fnmadd, fmsub, fnmsub
 * - Min/max, sign injection
 * - FP reductions
 */
export class VectorFMA {
  /** Base latency in cycles */
  private baseLatency: number = 6;

  /**
   * Check if this unit can handle the given opcode.
   */
  canHandle(opcode: number): boolean {
    return (
      // FP arithmetic
      (opcode >= InternalOpcode.VFADD_VV && opcode <= InternalOpcode.VFSGNJX_VF) ||
      // FP FMA
      (opcode >= InternalOpcode.VFMACC_VV && opcode <= InternalOpcode.VFNMSUB_VF) ||
      // FP reductions
      (opcode >= InternalOpcode.VFREDOSUM_VS && opcode <= InternalOpcode.VFREDMIN_VS)
    );
  }

  /**
   * Get latency for the given opcode.
   */
  getLatency(opcode: number): number {
    // Division and sqrt take longer
    if (
      opcode === InternalOpcode.VFDIV_VV ||
      opcode === InternalOpcode.VFDIV_VF ||
      opcode === InternalOpcode.VFRDIV_VF ||
      opcode === InternalOpcode.VFSQRT_V
    ) {
      return 20;
    }
    return this.baseLatency;
  }

  /**
   * Execute vector FP operation.
   */
  execute(opcode: number, ctx: VectorFMAContext): VectorFMAResult {
    const vdData = createVectorRegister();
    const sew = ctx.vstate.vtype.sew;
    const vl = ctx.vstate.vl;
    let elementsProcessed = 0;
    let fflags = 0;

    // Only SEW=32 or SEW=64 supported for FP
    if (sew !== SEWEnum.SEW32 && sew !== SEWEnum.SEW64) {
      return {
        ...createExecutionResult(0n),
        vdData,
        elementsProcessed: 0,
        fflags: FFLAGS.NV,
      };
    }

    // Check if this is a reduction operation
    if (opcode >= InternalOpcode.VFREDOSUM_VS && opcode <= InternalOpcode.VFREDMIN_VS) {
      return this.executeReduction(opcode, ctx, sew);
    }

    // Process each active element
    for (let i = 0; i < vl; i++) {
      if (!isElementActive(ctx.v0Data, i, ctx.vm)) {
        const oldVal = readVectorElement(ctx.vdData, i, sew);
        writeVectorElement(vdData, i, sew, oldVal);
        continue;
      }

      const { result, flags } = this.executeElement(opcode, ctx, i, sew);
      writeVectorElement(vdData, i, sew, result);
      fflags |= flags;
      elementsProcessed++;
    }

    // Handle tail elements
    const vlmax = Math.floor((VECTOR_CONFIG.VLEN / sew) *
      (ctx.vstate.vtype.lmul >= 0 ? (1 << ctx.vstate.vtype.lmul) : 1 / (1 << (-ctx.vstate.vtype.lmul))));

    for (let i = vl; i < vlmax; i++) {
      writeVectorElement(vdData, i, sew, 0n);
    }

    return {
      ...createExecutionResult(0n),
      vdData,
      elementsProcessed,
      fflags,
    };
  }

  /**
   * Execute FP operation on a single element.
   */
  private executeElement(
    opcode: number,
    ctx: VectorFMAContext,
    elementIndex: number,
    sew: SEW
  ): { result: bigint; flags: number } {
    const vs1 = readVectorElement(ctx.vs1Data, elementIndex, sew);
    const vs2 = readVectorElement(ctx.vs2Data, elementIndex, sew);
    const vd = readVectorElement(ctx.vdData, elementIndex, sew);

    const isSingle = sew === SEWEnum.SEW32;
    let flags = 0;
    let result: number;

    // Convert to JS floats
    const f1 = isSingle ? this.bitsToFloat32(vs1) : this.bitsToFloat64(vs2);
    const f2 = isSingle ? this.bitsToFloat32(vs2) : this.bitsToFloat64(vs2);
    const fd = isSingle ? this.bitsToFloat32(vd) : this.bitsToFloat64(vd);
    const fScalar = ctx.scalarFP;

    switch (opcode) {
      // Addition
      case InternalOpcode.VFADD_VV:
        result = f2 + f1;
        break;
      case InternalOpcode.VFADD_VF:
        result = f2 + fScalar;
        break;

      // Subtraction
      case InternalOpcode.VFSUB_VV:
        result = f2 - f1;
        break;
      case InternalOpcode.VFSUB_VF:
        result = f2 - fScalar;
        break;
      case InternalOpcode.VFRSUB_VF:
        result = fScalar - f2;
        break;

      // Multiplication
      case InternalOpcode.VFMUL_VV:
        result = f2 * f1;
        break;
      case InternalOpcode.VFMUL_VF:
        result = f2 * fScalar;
        break;

      // Division
      case InternalOpcode.VFDIV_VV:
        if (f1 === 0) flags |= FFLAGS.DZ;
        result = f2 / f1;
        break;
      case InternalOpcode.VFDIV_VF:
        if (fScalar === 0) flags |= FFLAGS.DZ;
        result = f2 / fScalar;
        break;
      case InternalOpcode.VFRDIV_VF:
        if (f2 === 0) flags |= FFLAGS.DZ;
        result = fScalar / f2;
        break;

      // Square root
      case InternalOpcode.VFSQRT_V:
        if (f2 < 0) flags |= FFLAGS.NV;
        result = Math.sqrt(f2);
        break;

      // Min/max
      case InternalOpcode.VFMIN_VV:
        result = Math.min(f2, f1);
        break;
      case InternalOpcode.VFMIN_VF:
        result = Math.min(f2, fScalar);
        break;
      case InternalOpcode.VFMAX_VV:
        result = Math.max(f2, f1);
        break;
      case InternalOpcode.VFMAX_VF:
        result = Math.max(f2, fScalar);
        break;

      // Sign injection
      case InternalOpcode.VFSGNJ_VV:
        result = Math.abs(f2) * Math.sign(f1 || 1);
        break;
      case InternalOpcode.VFSGNJ_VF:
        result = Math.abs(f2) * Math.sign(fScalar || 1);
        break;
      case InternalOpcode.VFSGNJN_VV:
        result = Math.abs(f2) * -Math.sign(f1 || 1);
        break;
      case InternalOpcode.VFSGNJN_VF:
        result = Math.abs(f2) * -Math.sign(fScalar || 1);
        break;
      case InternalOpcode.VFSGNJX_VV:
        result = f2 * (Math.sign(f1 || 1) * Math.sign(f2 || 1) || 1);
        break;
      case InternalOpcode.VFSGNJX_VF:
        result = f2 * (Math.sign(fScalar || 1) * Math.sign(f2 || 1) || 1);
        break;

      // FMA: vd = +(vs1 * vs2) + vd
      case InternalOpcode.VFMACC_VV:
        result = (f1 * f2) + fd;
        break;
      case InternalOpcode.VFMACC_VF:
        result = (fScalar * f2) + fd;
        break;

      // FMA: vd = -(vs1 * vs2) - vd
      case InternalOpcode.VFNMACC_VV:
        result = -(f1 * f2) - fd;
        break;
      case InternalOpcode.VFNMACC_VF:
        result = -(fScalar * f2) - fd;
        break;

      // FMA: vd = +(vs1 * vs2) - vd
      case InternalOpcode.VFMSAC_VV:
        result = (f1 * f2) - fd;
        break;
      case InternalOpcode.VFMSAC_VF:
        result = (fScalar * f2) - fd;
        break;

      // FMA: vd = -(vs1 * vs2) + vd
      case InternalOpcode.VFNMSAC_VV:
        result = -(f1 * f2) + fd;
        break;
      case InternalOpcode.VFNMSAC_VF:
        result = -(fScalar * f2) + fd;
        break;

      // FMA: vd = +(vs1 * vd) + vs2
      case InternalOpcode.VFMADD_VV:
        result = (f1 * fd) + f2;
        break;
      case InternalOpcode.VFMADD_VF:
        result = (fScalar * fd) + f2;
        break;

      // FMA: vd = -(vs1 * vd) - vs2
      case InternalOpcode.VFNMADD_VV:
        result = -(f1 * fd) - f2;
        break;
      case InternalOpcode.VFNMADD_VF:
        result = -(fScalar * fd) - f2;
        break;

      // FMA: vd = +(vs1 * vd) - vs2
      case InternalOpcode.VFMSUB_VV:
        result = (f1 * fd) - f2;
        break;
      case InternalOpcode.VFMSUB_VF:
        result = (fScalar * fd) - f2;
        break;

      // FMA: vd = -(vs1 * vd) + vs2
      case InternalOpcode.VFNMSUB_VV:
        result = -(f1 * fd) + f2;
        break;
      case InternalOpcode.VFNMSUB_VF:
        result = -(fScalar * fd) + f2;
        break;

      default:
        result = 0;
    }

    // Check for NaN results
    if (Number.isNaN(result)) {
      flags |= FFLAGS.NV;
    }

    // Convert back to bits
    const resultBits = isSingle ? this.float32ToBits(result) : this.float64ToBits(result);

    return { result: resultBits, flags };
  }

  /**
   * Execute reduction operation.
   */
  private executeReduction(
    opcode: number,
    ctx: VectorFMAContext,
    sew: SEW
  ): VectorFMAResult {
    const vdData = createVectorRegister();
    const vl = ctx.vstate.vl;
    const isSingle = sew === SEWEnum.SEW32;
    let fflags = 0;

    // Get initial scalar value from vs1[0]
    const vs1_0 = readVectorElement(ctx.vs1Data, 0, sew);
    let acc = isSingle ? this.bitsToFloat32(vs1_0) : this.bitsToFloat64(vs1_0);

    // Reduce over vs2
    for (let i = 0; i < vl; i++) {
      if (!isElementActive(ctx.v0Data, i, ctx.vm)) {
        continue;
      }

      const vs2 = readVectorElement(ctx.vs2Data, i, sew);
      const f2 = isSingle ? this.bitsToFloat32(vs2) : this.bitsToFloat64(vs2);

      switch (opcode) {
        case InternalOpcode.VFREDOSUM_VS:
        case InternalOpcode.VFREDUSUM_VS:
          acc += f2;
          break;
        case InternalOpcode.VFREDMAX_VS:
          acc = Math.max(acc, f2);
          break;
        case InternalOpcode.VFREDMIN_VS:
          acc = Math.min(acc, f2);
          break;
      }
    }

    // Write result to vd[0]
    const resultBits = isSingle ? this.float32ToBits(acc) : this.float64ToBits(acc);
    writeVectorElement(vdData, 0, sew, resultBits);

    return {
      ...createExecutionResult(0n),
      vdData,
      elementsProcessed: vl,
      fflags,
    };
  }

  // ========== Float conversion helpers ==========

  private bitsToFloat32(bits: bigint): number {
    const buffer = new ArrayBuffer(4);
    const view = new DataView(buffer);
    view.setUint32(0, Number(bits & 0xFFFFFFFFn), true);
    return view.getFloat32(0, true);
  }

  private float32ToBits(value: number): bigint {
    const buffer = new ArrayBuffer(4);
    const view = new DataView(buffer);
    view.setFloat32(0, value, true);
    return BigInt(view.getUint32(0, true));
  }

  private bitsToFloat64(bits: bigint): number {
    const buffer = new ArrayBuffer(8);
    const view = new DataView(buffer);
    view.setBigUint64(0, bits, true);
    return view.getFloat64(0, true);
  }

  private float64ToBits(value: number): bigint {
    const buffer = new ArrayBuffer(8);
    const view = new DataView(buffer);
    view.setFloat64(0, value, true);
    return view.getBigUint64(0, true);
  }
}

/**
 * Create a new Vector FMA unit.
 */
export function createVectorFMA(): VectorFMA {
  return new VectorFMA();
}
