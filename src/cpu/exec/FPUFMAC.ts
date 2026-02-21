// ABOUTME: Floating-point FMA/multiply/add unit with 4-cycle latency.
// ABOUTME: Handles F and D extension arithmetic operations.

import { InternalOpcode } from '../decode/InstructionDecoder';
import {
  type ExecutionResult,
  type ExecutionContext,
  createExecutionResult,
  createPendingResult,
} from './ExecutionUnit';

/**
 * IEEE 754 special values.
 */
const F32_EXP_MASK = 0xFF;
const F32_MANT_MASK = 0x7FFFFF;
const F32_SIGN_MASK = 0x80000000;
const F64_EXP_MASK = 0x7FF;
const F64_MANT_MASK = 0xFFFFFFFFFFFFFn;
const F64_SIGN_MASK = 0x8000000000000000n;

/**
 * FMA unit latency in cycles.
 */
const FMA_LATENCY = 4;

/**
 * Convert bigint to Float64 (double precision).
 */
function bigintToFloat64(bits: bigint): number {
  const buffer = new ArrayBuffer(8);
  const view = new DataView(buffer);
  view.setBigUint64(0, bits & 0xFFFFFFFFFFFFFFFFn, true);
  return view.getFloat64(0, true);
}

/**
 * Convert Float64 to bigint.
 */
function float64ToBigint(value: number): bigint {
  const buffer = new ArrayBuffer(8);
  const view = new DataView(buffer);
  view.setFloat64(0, value, true);
  return view.getBigUint64(0, true);
}

/**
 * Convert bigint to Float32 (single precision).
 */
function bigintToFloat32(bits: bigint): number {
  const buffer = new ArrayBuffer(4);
  const view = new DataView(buffer);
  view.setUint32(0, Number(bits & 0xFFFFFFFFn), true);
  return view.getFloat32(0, true);
}

/**
 * Convert Float32 to bigint (NaN-boxed for RISC-V).
 */
function float32ToBigint(value: number): bigint {
  const buffer = new ArrayBuffer(4);
  const view = new DataView(buffer);
  view.setFloat32(0, value, true);
  const bits = BigInt(view.getUint32(0, true));
  // NaN-box the single-precision value (upper 32 bits = all 1s)
  return 0xFFFFFFFF00000000n | bits;
}

/**
 * Extract single-precision value (with NaN-boxing check).
 */
function extractSingle(bits: bigint): number {
  // Check NaN-boxing: upper 32 bits must be all 1s
  const upper = bits >> 32n;
  if ((upper & 0xFFFFFFFFn) !== 0xFFFFFFFFn) {
    // Not properly NaN-boxed, return canonical NaN
    return NaN;
  }
  return bigintToFloat32(bits & 0xFFFFFFFFn);
}

/**
 * FPU FMA unit.
 *
 * Handles:
 * - Add/Sub: FADD, FSUB (4 cycles)
 * - Multiply: FMUL (4 cycles)
 * - Fused multiply-add: FMADD, FMSUB, FNMADD, FNMSUB (4 cycles)
 * - Sign manipulation: FSGNJ, FSGNJN, FSGNJX (1 cycle)
 * - Min/Max: FMIN, FMAX (1 cycle)
 * - Comparison: FEQ, FLT, FLE (1 cycle)
 * - Classification: FCLASS (1 cycle)
 * - Conversion: Various FCVT operations (4 cycles)
 *
 * Supports both single (S) and double (D) precision.
 */
export class FPUFMAC {
  /**
   * Start execution of an FP operation.
   */
  execute(opcode: number, ctx: ExecutionContext): ExecutionResult {
    const latency = this.getLatency(opcode);

    if (latency > 1) {
      return createPendingResult(latency - 1);
    }

    return this.computeResult(opcode, ctx);
  }

  /**
   * Compute the final result.
   */
  computeResult(opcode: number, ctx: ExecutionContext): ExecutionResult {
    let result: bigint;

    switch (opcode) {
      // Single-precision arithmetic
      case InternalOpcode.FADD_S: {
        const a = extractSingle(ctx.rs1Value);
        const b = extractSingle(ctx.rs2Value);
        result = float32ToBigint(a + b);
        break;
      }

      case InternalOpcode.FSUB_S: {
        const a = extractSingle(ctx.rs1Value);
        const b = extractSingle(ctx.rs2Value);
        result = float32ToBigint(a - b);
        break;
      }

      case InternalOpcode.FMUL_S: {
        const a = extractSingle(ctx.rs1Value);
        const b = extractSingle(ctx.rs2Value);
        result = float32ToBigint(a * b);
        break;
      }

      case InternalOpcode.FMADD_S: {
        const a = extractSingle(ctx.rs1Value);
        const b = extractSingle(ctx.rs2Value);
        const c = extractSingle(ctx.rs3Value);
        result = float32ToBigint(a * b + c);
        break;
      }

      case InternalOpcode.FMSUB_S: {
        const a = extractSingle(ctx.rs1Value);
        const b = extractSingle(ctx.rs2Value);
        const c = extractSingle(ctx.rs3Value);
        result = float32ToBigint(a * b - c);
        break;
      }

      case InternalOpcode.FNMADD_S: {
        const a = extractSingle(ctx.rs1Value);
        const b = extractSingle(ctx.rs2Value);
        const c = extractSingle(ctx.rs3Value);
        result = float32ToBigint(-(a * b) - c);
        break;
      }

      case InternalOpcode.FNMSUB_S: {
        const a = extractSingle(ctx.rs1Value);
        const b = extractSingle(ctx.rs2Value);
        const c = extractSingle(ctx.rs3Value);
        result = float32ToBigint(-(a * b) + c);
        break;
      }

      // Single-precision sign manipulation
      case InternalOpcode.FSGNJ_S: {
        const aSign = ctx.rs2Value & 0x80000000n;
        const aMag = ctx.rs1Value & 0x7FFFFFFFn;
        result = 0xFFFFFFFF00000000n | aSign | aMag;
        break;
      }

      case InternalOpcode.FSGNJN_S: {
        const aSign = (ctx.rs2Value ^ 0x80000000n) & 0x80000000n;
        const aMag = ctx.rs1Value & 0x7FFFFFFFn;
        result = 0xFFFFFFFF00000000n | aSign | aMag;
        break;
      }

      case InternalOpcode.FSGNJX_S: {
        const sign1 = ctx.rs1Value & 0x80000000n;
        const sign2 = ctx.rs2Value & 0x80000000n;
        const xorSign = sign1 ^ sign2;
        const aMag = ctx.rs1Value & 0x7FFFFFFFn;
        result = 0xFFFFFFFF00000000n | xorSign | aMag;
        break;
      }

      // Single-precision min/max
      case InternalOpcode.FMIN_S: {
        const a = extractSingle(ctx.rs1Value);
        const b = extractSingle(ctx.rs2Value);
        if (Number.isNaN(a) && Number.isNaN(b)) {
          result = float32ToBigint(NaN);
        } else if (Number.isNaN(a)) {
          result = float32ToBigint(b);
        } else if (Number.isNaN(b)) {
          result = float32ToBigint(a);
        } else {
          result = float32ToBigint(Math.min(a, b));
        }
        break;
      }

      case InternalOpcode.FMAX_S: {
        const a = extractSingle(ctx.rs1Value);
        const b = extractSingle(ctx.rs2Value);
        if (Number.isNaN(a) && Number.isNaN(b)) {
          result = float32ToBigint(NaN);
        } else if (Number.isNaN(a)) {
          result = float32ToBigint(b);
        } else if (Number.isNaN(b)) {
          result = float32ToBigint(a);
        } else {
          result = float32ToBigint(Math.max(a, b));
        }
        break;
      }

      // Single-precision comparison (result is integer)
      case InternalOpcode.FEQ_S: {
        const a = extractSingle(ctx.rs1Value);
        const b = extractSingle(ctx.rs2Value);
        result = (a === b && !Number.isNaN(a) && !Number.isNaN(b)) ? 1n : 0n;
        break;
      }

      case InternalOpcode.FLT_S: {
        const a = extractSingle(ctx.rs1Value);
        const b = extractSingle(ctx.rs2Value);
        result = (a < b) ? 1n : 0n;
        break;
      }

      case InternalOpcode.FLE_S: {
        const a = extractSingle(ctx.rs1Value);
        const b = extractSingle(ctx.rs2Value);
        result = (a <= b) ? 1n : 0n;
        break;
      }

      // Single-precision classification
      case InternalOpcode.FCLASS_S: {
        result = this.classifySingle(ctx.rs1Value);
        break;
      }

      // Single-precision conversions
      case InternalOpcode.FCVT_W_S: {
        const f = extractSingle(ctx.rs1Value);
        const clamped = Math.max(-2147483648, Math.min(2147483647, Math.trunc(f)));
        result = BigInt(clamped) & 0xFFFFFFFFFFFFFFFFn;
        break;
      }

      case InternalOpcode.FCVT_WU_S: {
        const f = extractSingle(ctx.rs1Value);
        const clamped = Math.max(0, Math.min(4294967295, Math.trunc(f)));
        result = BigInt(clamped);
        break;
      }

      case InternalOpcode.FCVT_L_S: {
        const f = extractSingle(ctx.rs1Value);
        result = BigInt(Math.trunc(f)) & 0xFFFFFFFFFFFFFFFFn;
        break;
      }

      case InternalOpcode.FCVT_LU_S: {
        const f = extractSingle(ctx.rs1Value);
        const v = Math.max(0, Math.trunc(f));
        result = BigInt(v) & 0xFFFFFFFFFFFFFFFFn;
        break;
      }

      case InternalOpcode.FCVT_S_W: {
        const signedVal = Number(BigInt.asIntN(32, ctx.rs1Value));
        result = float32ToBigint(signedVal);
        break;
      }

      case InternalOpcode.FCVT_S_WU: {
        const unsignedVal = Number(ctx.rs1Value & 0xFFFFFFFFn);
        result = float32ToBigint(unsignedVal);
        break;
      }

      case InternalOpcode.FCVT_S_L: {
        const signedVal = Number(BigInt.asIntN(64, ctx.rs1Value));
        result = float32ToBigint(signedVal);
        break;
      }

      case InternalOpcode.FCVT_S_LU: {
        const unsignedVal = Number(ctx.rs1Value & 0xFFFFFFFFFFFFFFFFn);
        result = float32ToBigint(unsignedVal);
        break;
      }

      case InternalOpcode.FMV_X_W: {
        // Sign-extend the 32-bit value
        const val = ctx.rs1Value & 0xFFFFFFFFn;
        if (val & 0x80000000n) {
          result = val | 0xFFFFFFFF00000000n;
        } else {
          result = val;
        }
        break;
      }

      case InternalOpcode.FMV_W_X: {
        result = 0xFFFFFFFF00000000n | (ctx.rs1Value & 0xFFFFFFFFn);
        break;
      }

      // Double-precision arithmetic
      case InternalOpcode.FADD_D: {
        const a = bigintToFloat64(ctx.rs1Value);
        const b = bigintToFloat64(ctx.rs2Value);
        result = float64ToBigint(a + b);
        break;
      }

      case InternalOpcode.FSUB_D: {
        const a = bigintToFloat64(ctx.rs1Value);
        const b = bigintToFloat64(ctx.rs2Value);
        result = float64ToBigint(a - b);
        break;
      }

      case InternalOpcode.FMUL_D: {
        const a = bigintToFloat64(ctx.rs1Value);
        const b = bigintToFloat64(ctx.rs2Value);
        result = float64ToBigint(a * b);
        break;
      }

      case InternalOpcode.FMADD_D: {
        const a = bigintToFloat64(ctx.rs1Value);
        const b = bigintToFloat64(ctx.rs2Value);
        const c = bigintToFloat64(ctx.rs3Value);
        result = float64ToBigint(a * b + c);
        break;
      }

      case InternalOpcode.FMSUB_D: {
        const a = bigintToFloat64(ctx.rs1Value);
        const b = bigintToFloat64(ctx.rs2Value);
        const c = bigintToFloat64(ctx.rs3Value);
        result = float64ToBigint(a * b - c);
        break;
      }

      case InternalOpcode.FNMADD_D: {
        const a = bigintToFloat64(ctx.rs1Value);
        const b = bigintToFloat64(ctx.rs2Value);
        const c = bigintToFloat64(ctx.rs3Value);
        result = float64ToBigint(-(a * b) - c);
        break;
      }

      case InternalOpcode.FNMSUB_D: {
        const a = bigintToFloat64(ctx.rs1Value);
        const b = bigintToFloat64(ctx.rs2Value);
        const c = bigintToFloat64(ctx.rs3Value);
        result = float64ToBigint(-(a * b) + c);
        break;
      }

      // Double-precision sign manipulation
      case InternalOpcode.FSGNJ_D: {
        const aSign = ctx.rs2Value & F64_SIGN_MASK;
        const aMag = ctx.rs1Value & ~F64_SIGN_MASK;
        result = aSign | aMag;
        break;
      }

      case InternalOpcode.FSGNJN_D: {
        const aSign = (ctx.rs2Value ^ F64_SIGN_MASK) & F64_SIGN_MASK;
        const aMag = ctx.rs1Value & ~F64_SIGN_MASK;
        result = aSign | aMag;
        break;
      }

      case InternalOpcode.FSGNJX_D: {
        const sign1 = ctx.rs1Value & F64_SIGN_MASK;
        const sign2 = ctx.rs2Value & F64_SIGN_MASK;
        const xorSign = sign1 ^ sign2;
        const aMag = ctx.rs1Value & ~F64_SIGN_MASK;
        result = xorSign | aMag;
        break;
      }

      // Double-precision min/max
      case InternalOpcode.FMIN_D: {
        const a = bigintToFloat64(ctx.rs1Value);
        const b = bigintToFloat64(ctx.rs2Value);
        if (Number.isNaN(a) && Number.isNaN(b)) {
          result = float64ToBigint(NaN);
        } else if (Number.isNaN(a)) {
          result = float64ToBigint(b);
        } else if (Number.isNaN(b)) {
          result = float64ToBigint(a);
        } else {
          result = float64ToBigint(Math.min(a, b));
        }
        break;
      }

      case InternalOpcode.FMAX_D: {
        const a = bigintToFloat64(ctx.rs1Value);
        const b = bigintToFloat64(ctx.rs2Value);
        if (Number.isNaN(a) && Number.isNaN(b)) {
          result = float64ToBigint(NaN);
        } else if (Number.isNaN(a)) {
          result = float64ToBigint(b);
        } else if (Number.isNaN(b)) {
          result = float64ToBigint(a);
        } else {
          result = float64ToBigint(Math.max(a, b));
        }
        break;
      }

      // Double-precision comparison
      case InternalOpcode.FEQ_D: {
        const a = bigintToFloat64(ctx.rs1Value);
        const b = bigintToFloat64(ctx.rs2Value);
        result = (a === b && !Number.isNaN(a) && !Number.isNaN(b)) ? 1n : 0n;
        break;
      }

      case InternalOpcode.FLT_D: {
        const a = bigintToFloat64(ctx.rs1Value);
        const b = bigintToFloat64(ctx.rs2Value);
        result = (a < b) ? 1n : 0n;
        break;
      }

      case InternalOpcode.FLE_D: {
        const a = bigintToFloat64(ctx.rs1Value);
        const b = bigintToFloat64(ctx.rs2Value);
        result = (a <= b) ? 1n : 0n;
        break;
      }

      // Double-precision classification
      case InternalOpcode.FCLASS_D: {
        result = this.classifyDouble(ctx.rs1Value);
        break;
      }

      // Double-precision conversions
      case InternalOpcode.FCVT_W_D: {
        const f = bigintToFloat64(ctx.rs1Value);
        const clamped = Math.max(-2147483648, Math.min(2147483647, Math.trunc(f)));
        const signedResult = BigInt(clamped);
        result = signedResult & 0xFFFFFFFFFFFFFFFFn;
        break;
      }

      case InternalOpcode.FCVT_WU_D: {
        const f = bigintToFloat64(ctx.rs1Value);
        const clamped = Math.max(0, Math.min(4294967295, Math.trunc(f)));
        result = BigInt(clamped);
        break;
      }

      case InternalOpcode.FCVT_L_D: {
        const f = bigintToFloat64(ctx.rs1Value);
        result = BigInt(Math.trunc(f)) & 0xFFFFFFFFFFFFFFFFn;
        break;
      }

      case InternalOpcode.FCVT_LU_D: {
        const f = bigintToFloat64(ctx.rs1Value);
        const v = Math.max(0, Math.trunc(f));
        result = BigInt(v) & 0xFFFFFFFFFFFFFFFFn;
        break;
      }

      case InternalOpcode.FCVT_D_W: {
        const signedVal = Number(BigInt.asIntN(32, ctx.rs1Value));
        result = float64ToBigint(signedVal);
        break;
      }

      case InternalOpcode.FCVT_D_WU: {
        const unsignedVal = Number(ctx.rs1Value & 0xFFFFFFFFn);
        result = float64ToBigint(unsignedVal);
        break;
      }

      case InternalOpcode.FCVT_D_L: {
        const signedVal = Number(BigInt.asIntN(64, ctx.rs1Value));
        result = float64ToBigint(signedVal);
        break;
      }

      case InternalOpcode.FCVT_D_LU: {
        const unsignedVal = Number(ctx.rs1Value & 0xFFFFFFFFFFFFFFFFn);
        result = float64ToBigint(unsignedVal);
        break;
      }

      case InternalOpcode.FMV_X_D: {
        result = ctx.rs1Value & 0xFFFFFFFFFFFFFFFFn;
        break;
      }

      case InternalOpcode.FMV_D_X: {
        result = ctx.rs1Value & 0xFFFFFFFFFFFFFFFFn;
        break;
      }

      // Precision conversions
      case InternalOpcode.FCVT_S_D: {
        const d = bigintToFloat64(ctx.rs1Value);
        result = float32ToBigint(d);
        break;
      }

      case InternalOpcode.FCVT_D_S: {
        const s = extractSingle(ctx.rs1Value);
        result = float64ToBigint(s);
        break;
      }

      default:
        result = 0n;
    }

    return createExecutionResult(result);
  }

  /**
   * Get operation latency.
   */
  getLatency(opcode: number): number {
    // Sign manipulation, comparison, and moves are fast
    switch (opcode) {
      case InternalOpcode.FSGNJ_S:
      case InternalOpcode.FSGNJN_S:
      case InternalOpcode.FSGNJX_S:
      case InternalOpcode.FSGNJ_D:
      case InternalOpcode.FSGNJN_D:
      case InternalOpcode.FSGNJX_D:
      case InternalOpcode.FEQ_S:
      case InternalOpcode.FLT_S:
      case InternalOpcode.FLE_S:
      case InternalOpcode.FEQ_D:
      case InternalOpcode.FLT_D:
      case InternalOpcode.FLE_D:
      case InternalOpcode.FMIN_S:
      case InternalOpcode.FMAX_S:
      case InternalOpcode.FMIN_D:
      case InternalOpcode.FMAX_D:
      case InternalOpcode.FCLASS_S:
      case InternalOpcode.FCLASS_D:
      case InternalOpcode.FMV_X_W:
      case InternalOpcode.FMV_W_X:
      case InternalOpcode.FMV_X_D:
      case InternalOpcode.FMV_D_X:
        return 1;

      default:
        return FMA_LATENCY;
    }
  }

  /**
   * Check if this unit handles the opcode.
   */
  canHandle(opcode: number): boolean {
    return (
      // Single-precision
      (opcode >= InternalOpcode.FADD_S && opcode <= InternalOpcode.FNMADD_S) ||
      // Double-precision
      (opcode >= InternalOpcode.FADD_D && opcode <= InternalOpcode.FNMADD_D)
    );
  }

  /**
   * Classify a single-precision value (FCLASS.S).
   */
  private classifySingle(bits: bigint): bigint {
    const val = extractSingle(bits);
    const rawBits = Number(bits & 0xFFFFFFFFn);
    const sign = (rawBits >> 31) & 1;
    const exp = (rawBits >> 23) & 0xFF;
    const mant = rawBits & 0x7FFFFF;

    if (exp === 0xFF) {
      if (mant !== 0) {
        // NaN
        return (mant & 0x400000) ? 0x200n : 0x100n; // qNaN or sNaN
      }
      // Infinity
      return sign ? 0x1n : 0x80n;
    }

    if (exp === 0) {
      if (mant === 0) {
        // Zero
        return sign ? 0x8n : 0x10n;
      }
      // Subnormal
      return sign ? 0x4n : 0x20n;
    }

    // Normal
    return sign ? 0x2n : 0x40n;
  }

  /**
   * Classify a double-precision value (FCLASS.D).
   */
  private classifyDouble(bits: bigint): bigint {
    const sign = Number((bits >> 63n) & 1n);
    const exp = Number((bits >> 52n) & 0x7FFn);
    const mant = bits & 0xFFFFFFFFFFFFFn;

    if (exp === 0x7FF) {
      if (mant !== 0n) {
        // NaN
        return (mant & 0x8000000000000n) ? 0x200n : 0x100n;
      }
      // Infinity
      return sign ? 0x1n : 0x80n;
    }

    if (exp === 0) {
      if (mant === 0n) {
        // Zero
        return sign ? 0x8n : 0x10n;
      }
      // Subnormal
      return sign ? 0x4n : 0x20n;
    }

    // Normal
    return sign ? 0x2n : 0x40n;
  }
}

/**
 * Create a new FPU FMA unit.
 */
export function createFPUFMAC(): FPUFMAC {
  return new FPUFMAC();
}
