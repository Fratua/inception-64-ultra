// ABOUTME: Floating-point divide and square root unit with 12-24 cycle latency.
// ABOUTME: Handles FDIV and FSQRT for F and D extensions.

import { InternalOpcode } from '../decode/InstructionDecoder';
import {
  type ExecutionResult,
  type ExecutionContext,
  createExecutionResult,
  createPendingResult,
} from './ExecutionUnit';

/**
 * Divide latency in cycles (iterative algorithm).
 */
const DIV_S_LATENCY = 12;
const DIV_D_LATENCY = 17;
const SQRT_S_LATENCY = 15;
const SQRT_D_LATENCY = 24;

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
  // NaN-box the single-precision value
  return 0xFFFFFFFF00000000n | bits;
}

/**
 * Extract single-precision value (with NaN-boxing check).
 */
function extractSingle(bits: bigint): number {
  const upper = bits >> 32n;
  if ((upper & 0xFFFFFFFFn) !== 0xFFFFFFFFn) {
    return NaN;
  }
  return bigintToFloat32(bits & 0xFFFFFFFFn);
}

/**
 * FPU Divide and Square Root Unit.
 *
 * Handles:
 * - FDIV.S: Single-precision divide (12 cycles)
 * - FDIV.D: Double-precision divide (17 cycles)
 * - FSQRT.S: Single-precision square root (15 cycles)
 * - FSQRT.D: Double-precision square root (24 cycles)
 *
 * This unit is not pipelined - only one operation at a time.
 */
export class FPUDIV {
  /** Unit is busy */
  private busy: boolean = false;

  /** Cycles remaining on current operation */
  private cyclesRemaining: number = 0;

  /**
   * Start execution of a divide or sqrt operation.
   */
  execute(opcode: number, ctx: ExecutionContext): ExecutionResult {
    const latency = this.getLatency(opcode);

    if (latency > 1) {
      this.busy = true;
      this.cyclesRemaining = latency - 1;
      return createPendingResult(latency - 1);
    }

    return this.computeResult(opcode, ctx);
  }

  /**
   * Compute the final result.
   */
  computeResult(opcode: number, ctx: ExecutionContext): ExecutionResult {
    this.busy = false;
    this.cyclesRemaining = 0;

    let result: bigint;

    switch (opcode) {
      case InternalOpcode.FDIV_S: {
        const a = extractSingle(ctx.rs1Value);
        const b = extractSingle(ctx.rs2Value);
        result = float32ToBigint(a / b);
        break;
      }

      case InternalOpcode.FSQRT_S: {
        const a = extractSingle(ctx.rs1Value);
        result = float32ToBigint(Math.sqrt(a));
        break;
      }

      case InternalOpcode.FDIV_D: {
        const a = bigintToFloat64(ctx.rs1Value);
        const b = bigintToFloat64(ctx.rs2Value);
        result = float64ToBigint(a / b);
        break;
      }

      case InternalOpcode.FSQRT_D: {
        const a = bigintToFloat64(ctx.rs1Value);
        result = float64ToBigint(Math.sqrt(a));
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
    switch (opcode) {
      case InternalOpcode.FDIV_S:
        return DIV_S_LATENCY;
      case InternalOpcode.FDIV_D:
        return DIV_D_LATENCY;
      case InternalOpcode.FSQRT_S:
        return SQRT_S_LATENCY;
      case InternalOpcode.FSQRT_D:
        return SQRT_D_LATENCY;
      default:
        return 1;
    }
  }

  /**
   * Check if this unit handles the opcode.
   */
  canHandle(opcode: number): boolean {
    return (
      opcode === InternalOpcode.FDIV_S ||
      opcode === InternalOpcode.FDIV_D ||
      opcode === InternalOpcode.FSQRT_S ||
      opcode === InternalOpcode.FSQRT_D
    );
  }

  /**
   * Check if unit is busy.
   */
  isBusy(): boolean {
    return this.busy;
  }

  /**
   * Tick one cycle (for tracking).
   */
  tick(): void {
    if (this.busy && this.cyclesRemaining > 0) {
      this.cyclesRemaining--;
      if (this.cyclesRemaining === 0) {
        this.busy = false;
      }
    }
  }

  /**
   * Reset the unit.
   */
  reset(): void {
    this.busy = false;
    this.cyclesRemaining = 0;
  }
}

/**
 * Create a new FPU divide unit.
 */
export function createFPUDIV(): FPUDIV {
  return new FPUDIV();
}
