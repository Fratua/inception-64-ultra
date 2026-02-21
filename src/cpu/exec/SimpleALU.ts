// ABOUTME: Simple integer ALU execution unit for basic arithmetic and logic ops.
// ABOUTME: Handles ADD, SUB, AND, OR, XOR, shifts, compares in 1 cycle.

import { InternalOpcode } from '../decode/InstructionDecoder';
import {
  type ExecutionResult,
  type ExecutionContext,
  createExecutionResult,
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
 * Convert bigint to signed for comparison.
 */
function toSigned64(value: bigint): bigint {
  const truncated = value & MASK_64;
  if (truncated & SIGN_BIT_64) {
    return truncated - (1n << 64n);
  }
  return truncated;
}

/**
 * Simple ALU execution unit.
 *
 * Handles single-cycle integer operations:
 * - Arithmetic: ADD, SUB, LUI, AUIPC
 * - Logic: AND, OR, XOR
 * - Shifts: SLL, SRL, SRA
 * - Comparisons: SLT, SLTU
 * - 32-bit variants: ADDW, SUBW, SLLW, SRLW, SRAW
 */
export class SimpleALU {
  /**
   * Execute a simple ALU operation.
   * All operations complete in 1 cycle.
   */
  execute(opcode: number, ctx: ExecutionContext): ExecutionResult {
    let result: bigint;

    switch (opcode) {
      // 64-bit arithmetic
      case InternalOpcode.ADD:
        result = (ctx.rs1Value + ctx.rs2Value + ctx.immediate) & MASK_64;
        break;

      case InternalOpcode.SUB:
        result = (ctx.rs1Value - ctx.rs2Value) & MASK_64;
        break;

      // Logic operations
      case InternalOpcode.AND:
        result = ctx.rs2Value !== 0n
          ? ctx.rs1Value & ctx.rs2Value
          : ctx.rs1Value & ctx.immediate;
        result &= MASK_64;
        break;

      case InternalOpcode.OR:
        result = ctx.rs2Value !== 0n
          ? ctx.rs1Value | ctx.rs2Value
          : ctx.rs1Value | ctx.immediate;
        result &= MASK_64;
        break;

      case InternalOpcode.XOR:
        result = ctx.rs2Value !== 0n
          ? ctx.rs1Value ^ ctx.rs2Value
          : ctx.rs1Value ^ ctx.immediate;
        result &= MASK_64;
        break;

      // Shift operations (64-bit)
      case InternalOpcode.SLL: {
        const shamt = ctx.rs2Value !== 0n
          ? Number(ctx.rs2Value & 0x3Fn)
          : Number(ctx.immediate & 0x3Fn);
        result = (ctx.rs1Value << BigInt(shamt)) & MASK_64;
        break;
      }

      case InternalOpcode.SRL: {
        const shamt = ctx.rs2Value !== 0n
          ? Number(ctx.rs2Value & 0x3Fn)
          : Number(ctx.immediate & 0x3Fn);
        result = (ctx.rs1Value & MASK_64) >> BigInt(shamt);
        break;
      }

      case InternalOpcode.SRA: {
        const shamt = ctx.rs2Value !== 0n
          ? Number(ctx.rs2Value & 0x3Fn)
          : Number(ctx.immediate & 0x3Fn);
        // Arithmetic shift preserves sign
        const signed = toSigned64(ctx.rs1Value);
        result = (signed >> BigInt(shamt)) & MASK_64;
        break;
      }

      // Comparisons
      case InternalOpcode.SLT: {
        const a = toSigned64(ctx.rs1Value);
        const b = ctx.rs2Value !== 0n
          ? toSigned64(ctx.rs2Value)
          : toSigned64(ctx.immediate);
        result = a < b ? 1n : 0n;
        break;
      }

      case InternalOpcode.SLTU: {
        const a = ctx.rs1Value & MASK_64;
        const b = ctx.rs2Value !== 0n
          ? ctx.rs2Value & MASK_64
          : ctx.immediate & MASK_64;
        result = a < b ? 1n : 0n;
        break;
      }

      // Upper immediates
      case InternalOpcode.LUI:
        result = ctx.immediate & MASK_64;
        break;

      case InternalOpcode.AUIPC:
        result = (ctx.pc + ctx.immediate) & MASK_64;
        break;

      // 32-bit arithmetic (W-suffix)
      case InternalOpcode.ADDW: {
        const sum = (ctx.rs1Value + ctx.rs2Value + ctx.immediate) & MASK_32;
        result = signExtend32(sum);
        break;
      }

      case InternalOpcode.SUBW: {
        const diff = (ctx.rs1Value - ctx.rs2Value) & MASK_32;
        result = signExtend32(diff);
        break;
      }

      // 32-bit shifts (W-suffix)
      case InternalOpcode.SLLW: {
        const shamt = ctx.rs2Value !== 0n
          ? Number(ctx.rs2Value & 0x1Fn)
          : Number(ctx.immediate & 0x1Fn);
        const shifted = ((ctx.rs1Value & MASK_32) << BigInt(shamt)) & MASK_32;
        result = signExtend32(shifted);
        break;
      }

      case InternalOpcode.SRLW: {
        const shamt = ctx.rs2Value !== 0n
          ? Number(ctx.rs2Value & 0x1Fn)
          : Number(ctx.immediate & 0x1Fn);
        const shifted = (ctx.rs1Value & MASK_32) >> BigInt(shamt);
        result = signExtend32(shifted);
        break;
      }

      case InternalOpcode.SRAW: {
        const shamt = ctx.rs2Value !== 0n
          ? Number(ctx.rs2Value & 0x1Fn)
          : Number(ctx.immediate & 0x1Fn);
        // Sign-extend to 32 bits first, then arithmetic shift
        let value = ctx.rs1Value & MASK_32;
        if (value & SIGN_BIT_32) {
          value = value - (1n << 32n);
        }
        const shifted = value >> BigInt(shamt);
        result = signExtend32(shifted & MASK_32);
        break;
      }

      default:
        // Unknown opcode - return 0
        return createExecutionResult(0n);
    }

    return createExecutionResult(result);
  }

  /**
   * Get the latency for this unit (always 1 cycle).
   */
  getLatency(): number {
    return 1;
  }

  /**
   * Check if this unit can handle the given opcode.
   */
  canHandle(opcode: number): boolean {
    return (
      opcode === InternalOpcode.ADD ||
      opcode === InternalOpcode.SUB ||
      opcode === InternalOpcode.AND ||
      opcode === InternalOpcode.OR ||
      opcode === InternalOpcode.XOR ||
      opcode === InternalOpcode.SLL ||
      opcode === InternalOpcode.SRL ||
      opcode === InternalOpcode.SRA ||
      opcode === InternalOpcode.SLT ||
      opcode === InternalOpcode.SLTU ||
      opcode === InternalOpcode.ADDW ||
      opcode === InternalOpcode.SUBW ||
      opcode === InternalOpcode.SLLW ||
      opcode === InternalOpcode.SRLW ||
      opcode === InternalOpcode.SRAW ||
      opcode === InternalOpcode.LUI ||
      opcode === InternalOpcode.AUIPC
    );
  }
}

/**
 * Create a new SimpleALU instance.
 */
export function createSimpleALU(): SimpleALU {
  return new SimpleALU();
}
