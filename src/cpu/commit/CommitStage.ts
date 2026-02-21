// ABOUTME: Commit stage for in-order retirement of completed instructions.
// ABOUTME: Handles 8-wide commit, RAT updates, register freeing, and exception handling.

import { RegisterFile } from '@/microarch/types/uop';
import {
  type ROBState,
  type ROBEntry,
  type RATState,
  type FreeListState,
  type LQState,
  type SQState,
  type LQEntry,
  type SQEntry,
  ROBEntryState,
  LQEntryState,
  SQEntryState,
  OOO_STRUCTURE_SIZES,
  freeListFree,
} from '@/microarch/types/ooo';
import { PIPELINE_WIDTHS } from '@/microarch/types/pipeline';

/**
 * Result of committing a single instruction.
 */
export interface CommitResult {
  /** Commit was successful */
  committed: boolean;
  /** ROB index that was committed */
  robIndex: number;
  /** PC of committed instruction */
  pc: bigint;
  /** Thread ID */
  threadId: number;
  /** Physical register freed (-1 if none) */
  freedPhysReg: number;
  /** Register file of freed register */
  freedRegFile: RegisterFile;
  /** Exception occurred (stops further commits) */
  exception: boolean;
  /** Exception cause code */
  exceptionCause: number;
  /** Exception value */
  exceptionValue: bigint;
  /** Store was committed to cache */
  storeCommitted: boolean;
  /** LQ entry freed (-1 if none) */
  freedLQEntry: number;
  /** SQ entry freed (-1 if none) */
  freedSQEntry: number;
}

/**
 * Commit stage statistics.
 */
export interface CommitStats {
  /** Total instructions committed */
  totalCommitted: bigint;
  /** Total exceptions */
  totalExceptions: bigint;
  /** Total branch mispredictions */
  totalMispredictions: bigint;
  /** Instructions committed per thread */
  committedPerThread: [bigint, bigint];
}

/**
 * Commit Stage implementation.
 *
 * Responsibilities:
 * - In-order retirement from ROB head (8-wide per spec)
 * - Update committed RAT mappings
 * - Free old physical registers to free list
 * - Commit stores to memory (mark SQ entries as committed)
 * - Free LQ/SQ entries
 * - Handle exceptions (flush pipeline)
 * - Handle branch mispredictions
 *
 * Per spec Section 4:
 * - 8-wide commit
 * - Static ROB partitioning (128 entries per thread)
 */
export class CommitStage {
  /** Current cycle */
  private currentCycle: number = 0;

  /** Maximum commits per cycle */
  private readonly maxCommits = PIPELINE_WIDTHS.COMMIT_WIDTH;

  /** Commit statistics */
  private stats: CommitStats = {
    totalCommitted: 0n,
    totalExceptions: 0n,
    totalMispredictions: 0n,
    committedPerThread: [0n, 0n],
  };

  /**
   * Attempt to commit completed instructions from ROB.
   * Commits in-order from head up to maxCommits.
   */
  commit(
    rob: ROBState,
    intRat: [RATState, RATState],
    fpRat: [RATState, RATState],
    vecRat: [RATState, RATState],
    intFreeList: FreeListState,
    fpFreeList: FreeListState,
    vecFreeList: FreeListState,
    lq: LQState,
    sq: SQState,
    cycle: number
  ): CommitResult[] {
    this.currentCycle = cycle;
    const results: CommitResult[] = [];

    // Process both threads in round-robin (2 instructions per thread, 4 iterations)
    let thread0Committed = 0;
    let thread1Committed = 0;
    const maxPerThread = this.maxCommits / 2;

    for (let i = 0; i < this.maxCommits; i++) {
      // Alternate threads for fairness
      const threadId = i % 2;
      const threadCommitted = threadId === 0 ? thread0Committed : thread1Committed;

      if (threadCommitted >= maxPerThread) {
        continue;
      }

      const intRatForThread = intRat[threadId];
      const fpRatForThread = fpRat[threadId];
      const vecRatForThread = vecRat[threadId];

      if (!intRatForThread || !fpRatForThread || !vecRatForThread) {
        continue;
      }

      const result = this.commitOneFromThread(
        rob,
        threadId,
        intRatForThread,
        fpRatForThread,
        vecRatForThread,
        intFreeList,
        fpFreeList,
        vecFreeList,
        lq,
        sq
      );

      if (result) {
        results.push(result);

        if (threadId === 0) {
          thread0Committed++;
        } else {
          thread1Committed++;
        }

        // Stop on exception or misprediction
        if (result.exception) {
          break;
        }
      }
    }

    return results;
  }

  /**
   * Commit one instruction from a specific thread.
   */
  private commitOneFromThread(
    rob: ROBState,
    threadId: number,
    intRat: RATState,
    fpRat: RATState,
    vecRat: RATState,
    intFreeList: FreeListState,
    fpFreeList: FreeListState,
    vecFreeList: FreeListState,
    lq: LQState,
    sq: SQState
  ): CommitResult | null {
    // Get head entry for this thread
    const head = threadId === 0 ? rob.head0 : rob.head1;
    const count = threadId === 0 ? rob.count0 : rob.count1;

    if (count === 0) {
      return null; // No entries to commit
    }

    const entry = rob.entries[head];
    if (!entry) {
      return null;
    }

    // Can only commit COMPLETED or EXCEPTION entries
    if (entry.state !== ROBEntryState.COMPLETED &&
        entry.state !== ROBEntryState.EXCEPTION) {
      return null; // Head not ready
    }

    // Commit the entry
    const result = this.commitEntry(
      entry,
      intRat,
      fpRat,
      vecRat,
      intFreeList,
      fpFreeList,
      vecFreeList,
      lq,
      sq
    );

    // Update ROB pointers
    this.advanceROBHead(rob, threadId);

    // Update stats
    this.stats.totalCommitted++;
    if (threadId === 0 || threadId === 1) {
      this.stats.committedPerThread[threadId]++;
    }

    if (result.exception) {
      this.stats.totalExceptions++;
    }

    if (entry.branchMispredict) {
      this.stats.totalMispredictions++;
    }

    return result;
  }

  /**
   * Commit a single ROB entry.
   */
  private commitEntry(
    entry: ROBEntry,
    intRat: RATState,
    fpRat: RATState,
    vecRat: RATState,
    intFreeList: FreeListState,
    fpFreeList: FreeListState,
    vecFreeList: FreeListState,
    lq: LQState,
    sq: SQState
  ): CommitResult {
    let freedPhysReg = -1;
    let freedRegFile = RegisterFile.NONE;
    let freedLQEntry = -1;
    let freedSQEntry = -1;
    let storeCommitted = false;

    // Update committed RAT and free old physical register
    if (entry.destRegFile !== RegisterFile.NONE && entry.destArchReg !== 0) {
      const rat = this.getRATForRegFile(entry.destRegFile, intRat, fpRat, vecRat);
      const freeList = this.getFreeListForRegFile(
        entry.destRegFile,
        intFreeList,
        fpFreeList,
        vecFreeList
      );

      if (rat && freeList) {
        // Update committed RAT
        const committed = rat.committed[entry.destArchReg];
        if (committed) {
          // Free the old physical register
          freedPhysReg = committed.physReg;
          freedRegFile = entry.destRegFile;

          // Don't free the initial architectural registers (0-31)
          if (freedPhysReg >= 32) {
            freeListFree(freeList, freedPhysReg);
          }

          // Update committed mapping
          committed.physReg = entry.destPhysReg;
        }
      }
    }

    // Special case: x0 never changes
    if (entry.destRegFile === RegisterFile.INTEGER && entry.destArchReg === 0) {
      freedPhysReg = -1;
      freedRegFile = RegisterFile.NONE;
    }

    // Free LQ entry if this was a load
    if (entry.lqIndex >= 0) {
      freedLQEntry = this.freeLQEntry(lq, entry.lqIndex, entry.threadId);
    }

    // Commit store if this was a store
    if (entry.sqIndex >= 0) {
      storeCommitted = this.commitStore(sq, entry.sqIndex, entry.threadId);
      freedSQEntry = entry.sqIndex;
    }

    // Mark ROB entry as invalid (freed)
    entry.state = ROBEntryState.INVALID;

    return {
      committed: true,
      robIndex: entry.index,
      pc: entry.pc,
      threadId: entry.threadId,
      freedPhysReg,
      freedRegFile,
      exception: entry.exception,
      exceptionCause: entry.exceptionCause,
      exceptionValue: entry.exceptionValue,
      storeCommitted,
      freedLQEntry,
      freedSQEntry,
    };
  }

  /**
   * Get the RAT for a register file.
   */
  private getRATForRegFile(
    regFile: RegisterFile,
    intRat: RATState,
    fpRat: RATState,
    vecRat: RATState
  ): RATState | null {
    switch (regFile) {
      case RegisterFile.INTEGER:
        return intRat;
      case RegisterFile.FP:
        return fpRat;
      case RegisterFile.VECTOR:
        return vecRat;
      default:
        return null;
    }
  }

  /**
   * Get the free list for a register file.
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
   * Advance ROB head pointer for a thread.
   */
  private advanceROBHead(rob: ROBState, threadId: number): void {
    if (threadId === 0) {
      rob.head0 = (rob.head0 + 1) % OOO_STRUCTURE_SIZES.ROB_PER_THREAD;
      rob.count0--;
    } else {
      const baseOffset = OOO_STRUCTURE_SIZES.ROB_PER_THREAD;
      rob.head1 = baseOffset + ((rob.head1 - baseOffset + 1) % OOO_STRUCTURE_SIZES.ROB_PER_THREAD);
      rob.count1--;
    }
  }

  /**
   * Free a Load Queue entry.
   */
  private freeLQEntry(lq: LQState, index: number, threadId: number): number {
    const entry = lq.entries[index];
    if (!entry || entry.state === LQEntryState.INVALID) {
      return -1;
    }

    entry.state = LQEntryState.INVALID;

    // Advance LQ head
    if (threadId === 0) {
      lq.head0 = (lq.head0 + 1) % OOO_STRUCTURE_SIZES.LQ_ENTRIES;
      lq.count0--;
    } else {
      lq.head1 = (lq.head1 + 1) % OOO_STRUCTURE_SIZES.LQ_ENTRIES;
      lq.count1--;
    }

    return index;
  }

  /**
   * Commit a store (mark as committed in SQ).
   */
  private commitStore(sq: SQState, index: number, threadId: number): boolean {
    const entry = sq.entries[index];
    if (!entry || entry.state === SQEntryState.INVALID) {
      return false;
    }

    // Mark store as committed (will be drained to cache later)
    entry.state = SQEntryState.COMMITTED;
    entry.commitCycle = this.currentCycle;

    return true;
  }

  /**
   * Drain committed stores from Store Queue.
   * Called separately after commit to send stores to cache.
   * Returns number of stores drained.
   */
  drainCommittedStores(
    sq: SQState,
    maxDrain: number
  ): SQEntry[] {
    const drained: SQEntry[] = [];

    for (let threadId = 0; threadId < 2; threadId++) {
      const commitHead = threadId === 0 ? sq.commitHead0 : sq.commitHead1;
      const head = threadId === 0 ? sq.head0 : sq.head1;

      // Drain from commit head up to regular head
      let current = commitHead;
      while (current !== head && drained.length < maxDrain) {
        const entry = sq.entries[current];
        if (entry && entry.state === SQEntryState.COMMITTED) {
          drained.push(entry);

          // Mark as invalid (drained)
          entry.state = SQEntryState.INVALID;

          // Update counters
          if (threadId === 0) {
            sq.commitHead0 = (sq.commitHead0 + 1) % OOO_STRUCTURE_SIZES.SQ_ENTRIES;
            sq.count0--;
          } else {
            sq.commitHead1 = (sq.commitHead1 + 1) % OOO_STRUCTURE_SIZES.SQ_ENTRIES;
            sq.count1--;
          }
        }

        current = (current + 1) % OOO_STRUCTURE_SIZES.SQ_ENTRIES;
      }
    }

    return drained;
  }

  /**
   * Check if any result has an exception.
   */
  hasException(results: CommitResult[]): boolean {
    return results.some(r => r.committed && r.exception);
  }

  /**
   * Get the first exception.
   */
  getFirstException(results: CommitResult[]): CommitResult | null {
    return results.find(r => r.committed && r.exception) ?? null;
  }

  /**
   * Get commit statistics.
   */
  getStats(): CommitStats {
    return { ...this.stats };
  }

  /**
   * Reset statistics.
   */
  resetStats(): void {
    this.stats = {
      totalCommitted: 0n,
      totalExceptions: 0n,
      totalMispredictions: 0n,
      committedPerThread: [0n, 0n],
    };
  }

  /**
   * Get current cycle.
   */
  getCurrentCycle(): number {
    return this.currentCycle;
  }
}

/**
 * Create a new commit stage.
 */
export function createCommitStage(): CommitStage {
  return new CommitStage();
}
