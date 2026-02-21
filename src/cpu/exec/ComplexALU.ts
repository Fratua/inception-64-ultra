// ABOUTME: Complex ALU execution unit for multiply, divide, and remainder.
// ABOUTME: Handles M extension operations with 3-4 cycle latency.

import { InternalOpcode } from '../decode/InstructionDecoder';
import {
  type ExecutionResult,
  type ExecutionContext,
  type InFlightOp,
  createExecutionResult,
  createPendingResult,
} from './ExecutionUnit';

/**
 * 64-bit mask for truncating results.
 */
const MASK_64 = (1n << 64n) - 1n;

/**
 * 32-bit mask for W-suffix operations.
 */
const MASK_32 = (1n << 32n) - 1n;

/**
 * Sign bit for 64-bit values.
 */
const SIGN_BIT_64 = 1n << 63n;

/**
 * Sign bit for 32-bit values.
 */
const SIGN_BIT_32 = 1n << 31n;

/**
 * Sign-extend a 32-bit value to 64 bits.
 */
function signExtend32(value: bigint): bigint {
  const truncated = value & MASK_32;
  if (truncated & SIGN_BIT_32) {
    return truncated | ~MASK_32;
  }
  return truncated;
}

/**
 * Convert unsigned to signed 64-bit.
 */
function toSigned64(value: bigint): bigint {
  const truncated = value & MASK_64;
  if (truncated & SIGN_BIT_64) {
    return truncated - (1n << 64n);
  }
  return truncated;
}

/**
 * Convert signed to unsigned 64-bit.
 */
function toUnsigned64(value: bigint): bigint {
  if (value < 0n) {
    return value + (1n << 64n);
  }
  return value & MASK_64;
}

/**
 * Latency constants for complex ALU operations.
 */
const MUL_LATENCY = 3;
const DIV_LATENCY = 4; // Simplified; real div is 20+ cycles

/**
 * Complex ALU execution unit.
 *
 * Handles multi-cycle integer operations:
 * - Multiply: MUL, MULH, MULHSU, MULHU, MULW
 * - Divide: DIV, DIVU, DIVW, DIVUW
 * - Remainder: REM, REMU, REMW, REMUW
 *
 * This unit is pipelined - can accept new operations each cycle
 * even while previous operations are completing.
 */
export class ComplexALU {
  /** In-flight operations in the pipeline */
  private pipeline: InFlightOp[] = [];

  /** Maximum pipeline depth */
  private readonly maxPipelineDepth = 8;

  /**
   * Start execution of a complex ALU operation.
   * Returns pending result if latency > 0, otherwise computes immediately.
   */
  execute(opcode: number, ctx: ExecutionContext): ExecutionResult {
    const latency = this.getLatency(opcode);

    if (latency > 1) {
      // Multi-cycle operation - return pending
      return createPendingResult(latency - 1);
    }

    // Single-cycle (shouldn't happen for complex ALU, but handle anyway)
    return this.computeResult(opcode, ctx);
  }

  /**
   * Compute the final result for an operation.
   * Called when the operation completes after its latency.
   */
  computeResult(opcode: number, ctx: ExecutionContext): ExecutionResult {
    let result: bigint;

    switch (opcode) {
      // 64-bit multiply
      case InternalOpcode.MUL: {
        // Lower 64 bits of signed × signed
        const product = toSigned64(ctx.rs1Value) * toSigned64(ctx.rs2Value);
        result = toUnsigned64(product) & MASK_64;
        break;
      }

      case InternalOpcode.MULH: {
        // Upper 64 bits of signed × signed
        const a = toSigned64(ctx.rs1Value);
        const b = toSigned64(ctx.rs2Value);
        const product = a * b;
        result = toUnsigned64(product >> 64n) & MASK_64;
        break;
      }

      case InternalOpcode.MULHSU: {
        // Upper 64 bits of signed × unsigned
        const a = toSigned64(ctx.rs1Value);
        const b = ctx.rs2Value & MASK_64;
        const product = a * BigInt.asIntN(128, b);
        result = toUnsigned64(product >> 64n) & MASK_64;
        break;
      }

      case InternalOpcode.MULHU: {
        // Upper 64 bits of unsigned × unsigned
        const a = ctx.rs1Value & MASK_64;
        const b = ctx.rs2Value & MASK_64;
        const product = a * b;
        result = (product >> 64n) & MASK_64;
        break;
      }

      // 64-bit divide
      case InternalOpcode.DIV: {
        const dividend = toSigned64(ctx.rs1Value);
        const divisor = toSigned64(ctx.rs2Value);

        if (divisor === 0n) {
          // Division by zero: result is -1
          result = MASK_64;
        } else if (dividend === toSigned64(SIGN_BIT_64) && divisor === -1n) {
          // Overflow: most negative / -1
          result = SIGN_BIT_64;
        } else {
          result = toUnsigned64(dividend / divisor) & MASK_64;
        }
        break;
      }

      case InternalOpcode.DIVU: {
        const dividend = ctx.rs1Value & MASK_64;
        const divisor = ctx.rs2Value & MASK_64;

        if (divisor === 0n) {
          // Division by zero: result is 2^64 - 1
          result = MASK_64;
        } else {
          result = (dividend / divisor) & MASK_64;
        }
        break;
      }

      // 64-bit remainder
      case InternalOpcode.REM: {
        const dividend = toSigned64(ctx.rs1Value);
        const divisor = toSigned64(ctx.rs2Value);

        if (divisor === 0n) {
          // Division by zero: remainder is dividend
          result = toUnsigned64(dividend) & MASK_64;
        } else if (dividend === toSigned64(SIGN_BIT_64) && divisor === -1n) {
          // Overflow: remainder is 0
          result = 0n;
        } else {
          result = toUnsigned64(dividend % divisor) & MASK_64;
        }
        break;
      }

      case InternalOpcode.REMU: {
        const dividend = ctx.rs1Value & MASK_64;
        const divisor = ctx.rs2Value & MASK_64;

        if (divisor === 0n) {
          // Division by zero: remainder is dividend
          result = dividend;
        } else {
          result = (dividend % divisor) & MASK_64;
        }
        break;
      }

      // 32-bit multiply (W-suffix)
      case InternalOpcode.MULW: {
        const a = signExtend32(ctx.rs1Value);
        const b = signExtend32(ctx.rs2Value);
        const product = a * b;
        result = signExtend32(product & MASK_32);
        break;
      }

      // 32-bit divide (W-suffix)
      case InternalOpcode.DIVW: {
        let dividend = signExtend32(ctx.rs1Value);
        let divisor = signExtend32(ctx.rs2Value);

        // Convert to actual signed values
        if (dividend & SIGN_BIT_64) {
          dividend = dividend - (1n << 64n);
        }
        if (divisor & SIGN_BIT_64) {
          divisor = divisor - (1n << 64n);
        }

        if (divisor === 0n) {
          result = MASK_64; // -1
        } else if (dividend === BigInt.asIntN(32, -2147483648n) && divisor === -1n) {
          // Overflow
          result = signExtend32(SIGN_BIT_32);
        } else {
          const quotient = dividend / divisor;
          result = signExtend32(toUnsigned64(quotient) & MASK_32);
        }
        break;
      }

      case InternalOpcode.DIVUW: {
        const dividend = ctx.rs1Value & MASK_32;
        const divisor = ctx.rs2Value & MASK_32;

        if (divisor === 0n) {
          result = MASK_64; // -1 sign-extended
        } else {
          result = signExtend32(dividend / divisor);
        }
        break;
      }

      // 32-bit remainder (W-suffix)
      case InternalOpcode.REMW: {
        let dividend = signExtend32(ctx.rs1Value);
        let divisor = signExtend32(ctx.rs2Value);

        if (dividend & SIGN_BIT_64) {
          dividend = dividend - (1n << 64n);
        }
        if (divisor & SIGN_BIT_64) {
          divisor = divisor - (1n << 64n);
        }

        if (divisor === 0n) {
          result = signExtend32(ctx.rs1Value & MASK_32);
        } else if (dividend === BigInt.asIntN(32, -2147483648n) && divisor === -1n) {
          result = 0n;
        } else {
          const remainder = dividend % divisor;
          result = signExtend32(toUnsigned64(remainder) & MASK_32);
        }
        break;
      }

      case InternalOpcode.REMUW: {
        const dividend = ctx.rs1Value & MASK_32;
        const divisor = ctx.rs2Value & MASK_32;

        if (divisor === 0n) {
          result = signExtend32(dividend);
        } else {
          result = signExtend32(dividend % divisor);
        }
        break;
      }

      default:
        result = 0n;
    }

    return createExecutionResult(result);
  }

  /**
   * Get the latency for an opcode.
   */
  getLatency(opcode?: number): number {
    if (opcode === undefined) {
      return MUL_LATENCY; // Default
    }

    switch (opcode) {
      case InternalOpcode.MUL:
      case InternalOpcode.MULH:
      case InternalOpcode.MULHSU:
      case InternalOpcode.MULHU:
      case InternalOpcode.MULW:
        return MUL_LATENCY;

      case InternalOpcode.DIV:
      case InternalOpcode.DIVU:
      case InternalOpcode.REM:
      case InternalOpcode.REMU:
      case InternalOpcode.DIVW:
      case InternalOpcode.DIVUW:
      case InternalOpcode.REMW:
      case InternalOpcode.REMUW:
        return DIV_LATENCY;

      default:
        return 1;
    }
  }

  /**
   * Check if this unit can handle the given opcode.
   */
  canHandle(opcode: number): boolean {
    return (
      opcode === InternalOpcode.MUL ||
      opcode === InternalOpcode.MULH ||
      opcode === InternalOpcode.MULHSU ||
      opcode === InternalOpcode.MULHU ||
      opcode === InternalOpcode.MULW ||
      opcode === InternalOpcode.DIV ||
      opcode === InternalOpcode.DIVU ||
      opcode === InternalOpcode.REM ||
      opcode === InternalOpcode.REMU ||
      opcode === InternalOpcode.DIVW ||
      opcode === InternalOpcode.DIVUW ||
      opcode === InternalOpcode.REMW ||
      opcode === InternalOpcode.REMUW
    );
  }

  /**
   * Check if the pipeline is full.
   */
  isFull(): boolean {
    return this.pipeline.length >= this.maxPipelineDepth;
  }

  /**
   * Get the number of operations in flight.
   */
  getOccupancy(): number {
    return this.pipeline.length;
  }

  /**
   * Reset the pipeline.
   */
  reset(): void {
    this.pipeline = [];
  }
}

/**
 * Create a new ComplexALU instance.
 */
export function createComplexALU(): ComplexALU {
  return new ComplexALU();
}
