// ABOUTME: Store Address Generation Unit for computing store effective addresses.
// ABOUTME: Handles all integer and FP store address calculations in 1 cycle.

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
const STORE_ADDRESS_MISALIGNED = 6;
const STORE_ACCESS_FAULT = 7;

/**
 * Store Address Generation Unit.
 *
 * Computes effective addresses for store operations:
 * - Integer stores: SB, SH, SW, SD
 * - FP stores: FSW, FSD
 * - Atomic stores: SC.W, SC.D
 * - AMO operations (address part)
 *
 * Also performs alignment checks and generates exceptions
 * for misaligned addresses when required.
 */
export class StoreAGU {
  /** Whether to enforce strict alignment */
  private strictAlignment: boolean;

  constructor(strictAlignment: boolean = true) {
    this.strictAlignment = strictAlignment;
  }

  /**
   * Execute address generation for a store operation.
   * Completes in 1 cycle.
   */
  execute(opcode: number, ctx: ExecutionContext): ExecutionResult {
    // Compute effective address: rs1 + immediate
    const address = (ctx.rs1Value + ctx.immediate) & MASK_64;

    // Check alignment based on memory size
    if (this.strictAlignment) {
      const alignmentError = this.checkAlignment(address, ctx.memSize);
      if (alignmentError) {
        return createExceptionResult(STORE_ADDRESS_MISALIGNED, address);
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
   * Get the memory size for a store opcode.
   */
  getMemorySize(opcode: number): number {
    switch (opcode) {
      case InternalOpcode.SB:
        return 1;
      case InternalOpcode.SH:
        return 2;
      case InternalOpcode.SW:
      case InternalOpcode.FSW:
      case InternalOpcode.SC_W:
      case InternalOpcode.AMOSWAP_W:
      case InternalOpcode.AMOADD_W:
      case InternalOpcode.AMOXOR_W:
      case InternalOpcode.AMOAND_W:
      case InternalOpcode.AMOOR_W:
      case InternalOpcode.AMOMIN_W:
      case InternalOpcode.AMOMAX_W:
      case InternalOpcode.AMOMINU_W:
      case InternalOpcode.AMOMAXU_W:
        return 4;
      case InternalOpcode.SD:
      case InternalOpcode.FSD:
      case InternalOpcode.SC_D:
      case InternalOpcode.AMOSWAP_D:
      case InternalOpcode.AMOADD_D:
      case InternalOpcode.AMOXOR_D:
      case InternalOpcode.AMOAND_D:
      case InternalOpcode.AMOOR_D:
      case InternalOpcode.AMOMIN_D:
      case InternalOpcode.AMOMAX_D:
      case InternalOpcode.AMOMINU_D:
      case InternalOpcode.AMOMAXU_D:
        return 8;
      default:
        return 0;
    }
  }

  /**
   * Extract the store data from rs2Value, masked to the appropriate size.
   */
  extractStoreData(opcode: number, rs2Value: bigint): bigint {
    const size = this.getMemorySize(opcode);
    switch (size) {
      case 1:
        return rs2Value & 0xFFn;
      case 2:
        return rs2Value & 0xFFFFn;
      case 4:
        return rs2Value & 0xFFFFFFFFn;
      case 8:
        return rs2Value & MASK_64;
      default:
        return rs2Value;
    }
  }

  /**
   * Get the latency for this unit (always 1 cycle for AGU).
   * Note: Total store latency depends on store buffer and cache.
   */
  getLatency(): number {
    return 1;
  }

  /**
   * Check if this unit can handle the given opcode.
   */
  canHandle(opcode: number): boolean {
    return (
      opcode === InternalOpcode.SB ||
      opcode === InternalOpcode.SH ||
      opcode === InternalOpcode.SW ||
      opcode === InternalOpcode.SD ||
      opcode === InternalOpcode.FSW ||
      opcode === InternalOpcode.FSD ||
      opcode === InternalOpcode.SC_W ||
      opcode === InternalOpcode.SC_D ||
      opcode === InternalOpcode.AMOSWAP_W ||
      opcode === InternalOpcode.AMOADD_W ||
      opcode === InternalOpcode.AMOXOR_W ||
      opcode === InternalOpcode.AMOAND_W ||
      opcode === InternalOpcode.AMOOR_W ||
      opcode === InternalOpcode.AMOMIN_W ||
      opcode === InternalOpcode.AMOMAX_W ||
      opcode === InternalOpcode.AMOMINU_W ||
      opcode === InternalOpcode.AMOMAXU_W ||
      opcode === InternalOpcode.AMOSWAP_D ||
      opcode === InternalOpcode.AMOADD_D ||
      opcode === InternalOpcode.AMOXOR_D ||
      opcode === InternalOpcode.AMOAND_D ||
      opcode === InternalOpcode.AMOOR_D ||
      opcode === InternalOpcode.AMOMIN_D ||
      opcode === InternalOpcode.AMOMAX_D ||
      opcode === InternalOpcode.AMOMINU_D ||
      opcode === InternalOpcode.AMOMAXU_D
    );
  }

  /**
   * Check if this is an atomic operation (requires special handling).
   */
  isAtomic(opcode: number): boolean {
    return (
      opcode === InternalOpcode.SC_W ||
      opcode === InternalOpcode.SC_D ||
      opcode >= InternalOpcode.AMOSWAP_W &&
      opcode <= InternalOpcode.AMOMAXU_D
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
 * Create a new StoreAGU instance.
 */
export function createStoreAGU(strictAlignment: boolean = true): StoreAGU {
  return new StoreAGU(strictAlignment);
}
