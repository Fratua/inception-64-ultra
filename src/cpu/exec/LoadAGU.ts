// ABOUTME: Load Address Generation Unit for computing load effective addresses.
// ABOUTME: Handles all integer and FP load address calculations in 1 cycle.

import { InternalOpcode } from '../decode/InstructionDecoder';
import {
  type ExecutionResult,
  type ExecutionContext,
  createAddressResult,
  createExceptionResult,
} from './ExecutionUnit';

/**
 * 64-bit mask for truncating addresses.
 */
const MASK_64 = (1n << 64n) - 1n;

/**
 * Exception cause codes.
 */
const LOAD_ADDRESS_MISALIGNED = 4;
const LOAD_ACCESS_FAULT = 5;

/**
 * Load Address Generation Unit.
 *
 * Computes effective addresses for load operations:
 * - Integer loads: LB, LH, LW, LD, LBU, LHU, LWU
 * - FP loads: FLW, FLD
 * - Atomic loads: LR.W, LR.D
 *
 * Also performs alignment checks and generates exceptions
 * for misaligned addresses when required.
 */
export class LoadAGU {
  /** Whether to enforce strict alignment (some implementations allow misaligned) */
  private strictAlignment: boolean;

  constructor(strictAlignment: boolean = true) {
    this.strictAlignment = strictAlignment;
  }

  /**
   * Execute address generation for a load operation.
   * Completes in 1 cycle.
   */
  execute(opcode: number, ctx: ExecutionContext): ExecutionResult {
    // Compute effective address: rs1 + immediate
    const address = (ctx.rs1Value + ctx.immediate) & MASK_64;

    // Check alignment based on memory size
    if (this.strictAlignment) {
      const alignmentError = this.checkAlignment(address, ctx.memSize);
      if (alignmentError) {
        return createExceptionResult(LOAD_ADDRESS_MISALIGNED, address);
      }
    }

    // Return the computed address
    return createAddressResult(address);
  }

  /**
   * Check if address is properly aligned for the given access size.
   * Returns true if misaligned, false if aligned.
   */
  private checkAlignment(address: bigint, size: number): boolean {
    switch (size) {
      case 1:
        // Byte access - always aligned
        return false;
      case 2:
        // Halfword - must be 2-byte aligned
        return (address & 1n) !== 0n;
      case 4:
        // Word - must be 4-byte aligned
        return (address & 3n) !== 0n;
      case 8:
        // Doubleword - must be 8-byte aligned
        return (address & 7n) !== 0n;
      default:
        // Unknown size - assume aligned
        return false;
    }
  }

  /**
   * Get the memory size for a load opcode.
   */
  getMemorySize(opcode: number): number {
    switch (opcode) {
      case InternalOpcode.LB:
      case InternalOpcode.LBU:
        return 1;
      case InternalOpcode.LH:
      case InternalOpcode.LHU:
        return 2;
      case InternalOpcode.LW:
      case InternalOpcode.LWU:
      case InternalOpcode.FLW:
      case InternalOpcode.LR_W:
        return 4;
      case InternalOpcode.LD:
      case InternalOpcode.FLD:
      case InternalOpcode.LR_D:
        return 8;
      default:
        return 0;
    }
  }

  /**
   * Check if the load is signed (needs sign extension).
   */
  isSignedLoad(opcode: number): boolean {
    switch (opcode) {
      case InternalOpcode.LB:
      case InternalOpcode.LH:
      case InternalOpcode.LW:
        return true;
      case InternalOpcode.LBU:
      case InternalOpcode.LHU:
      case InternalOpcode.LWU:
      case InternalOpcode.LD:
      case InternalOpcode.FLW:
      case InternalOpcode.FLD:
      case InternalOpcode.LR_W:
      case InternalOpcode.LR_D:
        return false;
      default:
        return false;
    }
  }

  /**
   * Get the latency for this unit (always 1 cycle for AGU).
   * Note: Total load latency includes cache access time.
   */
  getLatency(): number {
    return 1;
  }

  /**
   * Check if this unit can handle the given opcode.
   */
  canHandle(opcode: number): boolean {
    return (
      opcode === InternalOpcode.LB ||
      opcode === InternalOpcode.LH ||
      opcode === InternalOpcode.LW ||
      opcode === InternalOpcode.LD ||
      opcode === InternalOpcode.LBU ||
      opcode === InternalOpcode.LHU ||
      opcode === InternalOpcode.LWU ||
      opcode === InternalOpcode.FLW ||
      opcode === InternalOpcode.FLD ||
      opcode === InternalOpcode.LR_W ||
      opcode === InternalOpcode.LR_D
    );
  }

  /**
   * Enable or disable strict alignment checking.
   */
  setStrictAlignment(strict: boolean): void {
    this.strictAlignment = strict;
  }

  /**
   * Check if strict alignment is enabled.
   */
  isStrictAlignment(): boolean {
    return this.strictAlignment;
  }
}

/**
 * Create a new LoadAGU instance.
 */
export function createLoadAGU(strictAlignment: boolean = true): LoadAGU {
  return new LoadAGU(strictAlignment);
}
