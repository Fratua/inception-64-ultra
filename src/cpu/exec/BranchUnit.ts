// ABOUTME: Branch execution unit for conditional branches and jumps.
// ABOUTME: Resolves branch conditions and detects mispredictions in 1 cycle.

import { InternalOpcode } from '../decode/InstructionDecoder';
import {
  type ExecutionResult,
  type ExecutionContext,
  createBranchResult,
  createExecutionResult,
} from './ExecutionUnit';

/**
 * 64-bit mask for truncating results.
 */
const MASK_64 = (1n << 64n) - 1n;

/**
 * Sign bit for 64-bit values.
 */
const SIGN_BIT_64 = 1n << 63n;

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
 * Branch Unit execution unit.
 *
 * Handles single-cycle branch operations:
 * - Conditional branches: BEQ, BNE, BLT, BGE, BLTU, BGEU
 * - Unconditional jumps: JAL, JALR
 *
 * Computes:
 * - Whether branch is taken
 * - Branch target address
 * - Misprediction detection (comparing against prediction)
 * - Link address for JAL/JALR
 */
export class BranchUnit {
  /**
   * Execute a branch operation.
   * All operations complete in 1 cycle.
   */
  execute(opcode: number, ctx: ExecutionContext): ExecutionResult {
    switch (opcode) {
      case InternalOpcode.BEQ:
        return this.executeConditionalBranch(
          ctx,
          ctx.rs1Value === ctx.rs2Value
        );

      case InternalOpcode.BNE:
        return this.executeConditionalBranch(
          ctx,
          ctx.rs1Value !== ctx.rs2Value
        );

      case InternalOpcode.BLT: {
        const a = toSigned64(ctx.rs1Value);
        const b = toSigned64(ctx.rs2Value);
        return this.executeConditionalBranch(ctx, a < b);
      }

      case InternalOpcode.BGE: {
        const a = toSigned64(ctx.rs1Value);
        const b = toSigned64(ctx.rs2Value);
        return this.executeConditionalBranch(ctx, a >= b);
      }

      case InternalOpcode.BLTU: {
        const a = ctx.rs1Value & MASK_64;
        const b = ctx.rs2Value & MASK_64;
        return this.executeConditionalBranch(ctx, a < b);
      }

      case InternalOpcode.BGEU: {
        const a = ctx.rs1Value & MASK_64;
        const b = ctx.rs2Value & MASK_64;
        return this.executeConditionalBranch(ctx, a >= b);
      }

      case InternalOpcode.JAL:
        return this.executeJAL(ctx);

      case InternalOpcode.JALR:
        return this.executeJALR(ctx);

      default:
        // Unknown opcode
        return createExecutionResult(0n);
    }
  }

  /**
   * Execute a conditional branch.
   */
  private executeConditionalBranch(
    ctx: ExecutionContext,
    taken: boolean
  ): ExecutionResult {
    // Compute target address (PC + immediate)
    const target = (ctx.pc + ctx.immediate) & MASK_64;

    // Link value is 0 for conditional branches (no link)
    const linkValue = 0n;

    return createBranchResult(
      linkValue,
      taken,
      target,
      ctx.predicted,
      ctx.predictedTaken,
      ctx.predictedTarget
    );
  }

  /**
   * Execute JAL (Jump And Link).
   * Always taken, target = PC + immediate.
   */
  private executeJAL(ctx: ExecutionContext): ExecutionResult {
    // Compute target address
    const target = (ctx.pc + ctx.immediate) & MASK_64;

    // Link value = PC + 4 (return address)
    const linkValue = (ctx.pc + 4n) & MASK_64;

    // JAL is always taken
    return createBranchResult(
      linkValue,
      true,
      target,
      ctx.predicted,
      ctx.predictedTaken,
      ctx.predictedTarget
    );
  }

  /**
   * Execute JALR (Jump And Link Register).
   * Always taken, target = (rs1 + immediate) & ~1.
   */
  private executeJALR(ctx: ExecutionContext): ExecutionResult {
    // Compute target address (rs1 + imm, LSB cleared)
    const rawTarget = ctx.rs1Value + ctx.immediate;
    const target = (rawTarget & ~1n) & MASK_64;

    // Link value = PC + 4 (return address)
    const linkValue = (ctx.pc + 4n) & MASK_64;

    // JALR is always taken
    return createBranchResult(
      linkValue,
      true,
      target,
      ctx.predicted,
      ctx.predictedTaken,
      ctx.predictedTarget
    );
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
      opcode === InternalOpcode.BEQ ||
      opcode === InternalOpcode.BNE ||
      opcode === InternalOpcode.BLT ||
      opcode === InternalOpcode.BGE ||
      opcode === InternalOpcode.BLTU ||
      opcode === InternalOpcode.BGEU ||
      opcode === InternalOpcode.JAL ||
      opcode === InternalOpcode.JALR
    );
  }
}

/**
 * Create a new BranchUnit instance.
 */
export function createBranchUnit(): BranchUnit {
  return new BranchUnit();
}
