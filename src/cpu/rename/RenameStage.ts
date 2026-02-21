// ABOUTME: Register rename stage for out-of-order execution.
// ABOUTME: 8-wide rename using RAT lookup, physical register allocation, and dependency tracking.

import {
  type MicroOp,
  RegisterFile,
} from '@/microarch/types/uop';
import {
  type RATState,
  type FreeListState,
  freeListAllocate,
  freeListHasRegs,
} from '@/microarch/types/ooo';
import { PIPELINE_WIDTHS, StallReason } from '@/microarch/types/pipeline';

/**
 * Rename result for a single micro-op.
 */
export interface RenameResult {
  /** Rename was successful */
  success: boolean;
  /** Renamed micro-op (with physical registers assigned) */
  uop: MicroOp;
  /** Stall reason if unsuccessful */
  stallReason?: StallReason;
}

/**
 * Rename state for tracking mappings during rename.
 */
export interface RenameStateSnapshot {
  /** Integer RAT state */
  intRat: RATState;
  /** FP RAT state */
  fpRat: RATState;
  /** Vector RAT state */
  vecRat: RATState;
  /** Integer free list state */
  intFreeList: FreeListState;
  /** FP free list state */
  fpFreeList: FreeListState;
  /** Vector free list state */
  vecFreeList: FreeListState;
}

/**
 * Rename Stage implementation.
 *
 * Performs:
 * - RAT lookup for source operands (rs1, rs2, rs3)
 * - Physical register allocation for destinations (rd)
 * - Previous mapping recording for commit-time freeing
 * - Handles x0 specially (no allocation, always ready with value 0)
 */
export class RenameStage {
  private currentCycle: number = 0;

  /**
   * Get the RAT state for a given register file and thread.
   */
  private getRATForRegFile(
    regFile: RegisterFile,
    threadId: number,
    intRat: [RATState, RATState],
    fpRat: [RATState, RATState],
    vecRat: [RATState, RATState]
  ): RATState | null {
    const rats: [RATState, RATState] | null =
      regFile === RegisterFile.INTEGER ? intRat :
      regFile === RegisterFile.FP ? fpRat :
      regFile === RegisterFile.VECTOR ? vecRat :
      null;

    if (rats === null) return null;
    return threadId === 0 ? rats[0] : rats[1];
  }

  /**
   * Get the free list for a given register file.
   */
  private getFreeListForRegFile(
    regFile: RegisterFile,
    intFreeList: FreeListState,
    fpFreeList: FreeListState,
    vecFreeList: FreeListState
  ): FreeListState | null {
    switch (regFile) {
      case RegisterFile.INTEGER:
        return intFreeList;
      case RegisterFile.FP:
        return fpFreeList;
      case RegisterFile.VECTOR:
        return vecFreeList;
      default:
        return null;
    }
  }

  /**
   * Rename source operands by looking up in the RAT.
   */
  private renameSource(
    source: MicroOp['rs1'],
    threadId: number,
    intRat: [RATState, RATState],
    fpRat: [RATState, RATState],
    vecRat: [RATState, RATState]
  ): void {
    // Skip if no register (immediate-only)
    if (source.regFile === RegisterFile.NONE) {
      source.ready = true;
      return;
    }

    // Handle x0 specially - always ready with value 0
    if (source.regFile === RegisterFile.INTEGER && source.archReg === 0) {
      source.physReg = 0;
      source.ready = true;
      return;
    }

    const rat = this.getRATForRegFile(source.regFile, threadId, intRat, fpRat, vecRat);
    if (!rat) {
      source.ready = true;
      return;
    }

    const mapping = rat.speculative[source.archReg];
    if (mapping && mapping.valid) {
      source.physReg = mapping.physReg;
      // Ready status will be set by dispatch/issue based on PRF valid bits
      source.ready = false; // Will be checked against PRF
    } else {
      // No mapping - use architectural mapping (phys = arch for initial state)
      source.physReg = source.archReg;
      source.ready = true;
    }
  }

  /**
   * Rename destination operand by allocating a new physical register.
   * Returns the previous physical register mapping (for freeing on commit).
   */
  private renameDest(
    dest: MicroOp['rd'],
    threadId: number,
    intRat: [RATState, RATState],
    fpRat: [RATState, RATState],
    vecRat: [RATState, RATState],
    intFreeList: FreeListState,
    fpFreeList: FreeListState,
    vecFreeList: FreeListState
  ): { success: boolean; stallReason?: StallReason } {
    // Skip if no destination
    if (dest.regFile === RegisterFile.NONE) {
      return { success: true };
    }

    // Handle x0 specially - writes to x0 are discarded, no allocation needed
    if (dest.regFile === RegisterFile.INTEGER && dest.archReg === 0) {
      dest.physReg = 0;
      dest.prevPhysReg = 0;
      return { success: true };
    }

    const rat = this.getRATForRegFile(dest.regFile, threadId, intRat, fpRat, vecRat);
    const freeList = this.getFreeListForRegFile(dest.regFile, intFreeList, fpFreeList, vecFreeList);

    if (!rat || !freeList) {
      return { success: true };
    }

    // Check if we have a free physical register
    if (!freeListHasRegs(freeList, 1)) {
      return {
        success: false,
        stallReason: StallReason.NO_FREE_REGS,
      };
    }

    // Record previous mapping (for freeing on commit)
    const prevMapping = rat.speculative[dest.archReg];
    dest.prevPhysReg = prevMapping && prevMapping.valid ? prevMapping.physReg : dest.archReg;

    // Allocate new physical register
    dest.physReg = freeListAllocate(freeList);

    // Update speculative RAT
    rat.speculative[dest.archReg] = {
      physReg: dest.physReg,
      valid: true,
    };

    return { success: true };
  }

  /**
   * Rename a single micro-op.
   */
  rename(
    uop: MicroOp,
    intRat: [RATState, RATState],
    fpRat: [RATState, RATState],
    vecRat: [RATState, RATState],
    intFreeList: FreeListState,
    fpFreeList: FreeListState,
    vecFreeList: FreeListState,
    cycle: number
  ): RenameResult {
    const threadId = uop.threadId;

    // Rename source operands (lookup in RAT)
    this.renameSource(uop.rs1, threadId, intRat, fpRat, vecRat);
    this.renameSource(uop.rs2, threadId, intRat, fpRat, vecRat);
    this.renameSource(uop.rs3, threadId, intRat, fpRat, vecRat);

    // Rename destination operand (allocate physical register)
    const destResult = this.renameDest(
      uop.rd,
      threadId,
      intRat,
      fpRat,
      vecRat,
      intFreeList,
      fpFreeList,
      vecFreeList
    );

    if (!destResult.success) {
      return {
        success: false,
        uop,
        stallReason: destResult.stallReason,
      };
    }

    // Record rename cycle
    uop.renameCycle = cycle;

    return {
      success: true,
      uop,
    };
  }

  /**
   * Rename a bundle of micro-ops (up to 8-wide).
   * Stops at first stall and returns partially renamed bundle.
   */
  renameBatch(
    uops: MicroOp[],
    intRat: [RATState, RATState],
    fpRat: [RATState, RATState],
    vecRat: [RATState, RATState],
    intFreeList: FreeListState,
    fpFreeList: FreeListState,
    vecFreeList: FreeListState,
    cycle: number
  ): {
    results: RenameResult[];
    stallReason: StallReason;
    successCount: number;
  } {
    const results: RenameResult[] = [];
    let stallReason = StallReason.NONE;
    let successCount = 0;

    const maxWidth = Math.min(uops.length, PIPELINE_WIDTHS.RENAME_WIDTH);

    // Check if we have enough free registers for the entire batch
    // Count destinations by register file
    let intDestsNeeded = 0;
    let fpDestsNeeded = 0;
    let vecDestsNeeded = 0;

    for (let i = 0; i < maxWidth; i++) {
      const uop = uops[i];
      if (!uop) break;

      const dest = uop.rd;
      if (dest.regFile === RegisterFile.INTEGER && dest.archReg !== 0) {
        intDestsNeeded++;
      } else if (dest.regFile === RegisterFile.FP) {
        fpDestsNeeded++;
      } else if (dest.regFile === RegisterFile.VECTOR) {
        vecDestsNeeded++;
      }
    }

    // Check free list capacity
    if (!freeListHasRegs(intFreeList, intDestsNeeded)) {
      return {
        results: [],
        stallReason: StallReason.NO_FREE_REGS,
        successCount: 0,
      };
    }
    if (!freeListHasRegs(fpFreeList, fpDestsNeeded)) {
      return {
        results: [],
        stallReason: StallReason.NO_FREE_REGS,
        successCount: 0,
      };
    }
    if (!freeListHasRegs(vecFreeList, vecDestsNeeded)) {
      return {
        results: [],
        stallReason: StallReason.NO_FREE_REGS,
        successCount: 0,
      };
    }

    // Rename each micro-op
    for (let i = 0; i < maxWidth; i++) {
      const uop = uops[i];
      if (!uop) break;

      const result = this.rename(
        uop,
        intRat,
        fpRat,
        vecRat,
        intFreeList,
        fpFreeList,
        vecFreeList,
        cycle
      );

      results.push(result);

      if (!result.success) {
        stallReason = result.stallReason ?? StallReason.NO_FREE_REGS;
        break;
      }

      successCount++;
    }

    this.currentCycle = cycle;

    return {
      results,
      stallReason,
      successCount,
    };
  }

  /**
   * Handle intra-bundle dependencies.
   * When one uop in a bundle writes a register that a later uop reads,
   * the later uop should get the newly allocated physical register.
   *
   * This is handled automatically by updating the RAT speculatively
   * during rename, so later uops in the same batch will see the updated mapping.
   */

  /**
   * Restore RAT state from a checkpoint (for misprediction recovery).
   */
  restoreRAT(
    intRat: [RATState, RATState],
    fpRat: [RATState, RATState],
    vecRat: [RATState, RATState],
    checkpoint: {
      intRat: [RATState, RATState];
      fpRat: [RATState, RATState];
      vecRat: [RATState, RATState];
    }
  ): void {
    // Restore speculative mappings from checkpoint
    for (let t = 0; t < 2; t++) {
      const ti = t as 0 | 1;

      // Integer RAT
      for (let i = 0; i < intRat[ti].speculative.length; i++) {
        const cp = checkpoint.intRat[ti].speculative[i];
        if (cp) {
          intRat[ti].speculative[i] = { ...cp };
        }
      }

      // FP RAT
      for (let i = 0; i < fpRat[ti].speculative.length; i++) {
        const cp = checkpoint.fpRat[ti].speculative[i];
        if (cp) {
          fpRat[ti].speculative[i] = { ...cp };
        }
      }

      // Vector RAT
      for (let i = 0; i < vecRat[ti].speculative.length; i++) {
        const cp = checkpoint.vecRat[ti].speculative[i];
        if (cp) {
          vecRat[ti].speculative[i] = { ...cp };
        }
      }
    }
  }

  /**
   * Create a checkpoint of current RAT state (for branch speculation).
   */
  checkpointRAT(
    intRat: [RATState, RATState],
    fpRat: [RATState, RATState],
    vecRat: [RATState, RATState]
  ): {
    intRat: [RATState, RATState];
    fpRat: [RATState, RATState];
    vecRat: [RATState, RATState];
  } {
    const deepCopyRAT = (rat: RATState): RATState => ({
      speculative: rat.speculative.map(m => m ? { ...m } : { physReg: 0, valid: false }),
      committed: rat.committed.map(m => m ? { ...m } : { physReg: 0, valid: false }),
      regFile: rat.regFile,
    });

    return {
      intRat: [deepCopyRAT(intRat[0]), deepCopyRAT(intRat[1])],
      fpRat: [deepCopyRAT(fpRat[0]), deepCopyRAT(fpRat[1])],
      vecRat: [deepCopyRAT(vecRat[0]), deepCopyRAT(vecRat[1])],
    };
  }

  /**
   * Update committed RAT from speculative (on commit).
   */
  commitMapping(
    rat: RATState,
    archReg: number,
    physReg: number
  ): void {
    if (archReg >= 0 && archReg < rat.committed.length) {
      rat.committed[archReg] = {
        physReg,
        valid: true,
      };
    }
  }

  /**
   * Get current cycle.
   */
  getCurrentCycle(): number {
    return this.currentCycle;
  }
}

/**
 * Create a new rename stage.
 */
export function createRenameStage(): RenameStage {
  return new RenameStage();
}
