// ABOUTME: Pipeline flush controller for branch mispredictions and exceptions.
// ABOUTME: Handles squashing speculative state and restoring checkpointed state.

import {
  type PipelineFlush,
  FlushReason,
  createPipelineFlush,
} from '@/microarch/types/pipeline';
import {
  type ThreadCheckpoint,
  type ThreadMicroarchState,
  type ReturnAddressStack,
  createRAS,
} from '@/microarch/types/smt';
import type { RATState } from '@/microarch/types/ooo';

/**
 * Flush controller result.
 */
export interface FlushResult {
  /** Flush was initiated */
  flushInitiated: boolean;
  /** ROB entries to squash (indices) */
  robSquash: number[];
  /** IQ entries to squash (indices) */
  iqSquash: number[];
  /** LQ entries to squash (indices) */
  lqSquash: number[];
  /** SQ entries to squash (indices) */
  sqSquash: number[];
  /** Physical registers to return to free list */
  physRegsToFree: number[];
  /** New fetch PC */
  restartPc: bigint;
  /** Thread being flushed */
  threadId: number;
}

/**
 * Create an empty flush result.
 */
export function createFlushResult(): FlushResult {
  return {
    flushInitiated: false,
    robSquash: [],
    iqSquash: [],
    lqSquash: [],
    sqSquash: [],
    physRegsToFree: [],
    restartPc: 0n,
    threadId: 0,
  };
}

/**
 * ROB entry for flush determination.
 */
export interface ROBEntryForFlush {
  valid: boolean;
  robIndex: number;
  threadId: number;
  pc: bigint;
  completed: boolean;
  exception: boolean;
  branchMispredict: boolean;
  correctTarget: bigint;
  /** Physical register allocated (to free on squash) */
  physReg: number;
  /** Previous physical register (to restore on squash) */
  prevPhysReg: number;
  /** IQ index if still in issue queue */
  iqIndex: number;
  /** LQ index for loads */
  lqIndex: number;
  /** SQ index for stores */
  sqIndex: number;
}

/**
 * Pipeline Flush Controller.
 *
 * Handles:
 * - Branch misprediction recovery
 * - Exception handling
 * - Memory order violation recovery
 * - FENCE.I pipeline drain
 *
 * Recovery process:
 * 1. Identify flush point (ROB index causing flush)
 * 2. Squash all younger entries (ROB, IQ, LQ, SQ)
 * 3. Restore checkpointed state (RAT, RAS, branch history)
 * 4. Redirect fetch to correct PC
 */
export class FlushController {
  /** Current pending flush */
  private pendingFlush: PipelineFlush = createPipelineFlush();

  /** Checkpoint storage for speculative recovery */
  private checkpoints: Map<number, ThreadCheckpoint> = new Map();

  /** Maximum checkpoints per thread */
  private readonly maxCheckpoints: number;

  constructor(maxCheckpoints: number = 32) {
    this.maxCheckpoints = maxCheckpoints;
  }

  /**
   * Check if a flush is pending.
   */
  hasPendingFlush(): boolean {
    return this.pendingFlush.active;
  }

  /**
   * Get the pending flush.
   */
  getPendingFlush(): PipelineFlush {
    return this.pendingFlush;
  }

  /**
   * Initiate a branch misprediction flush.
   */
  initiateBranchFlush(
    threadId: number,
    robIndex: number,
    correctTarget: bigint,
    cycle: number
  ): void {
    // Only initiate if no higher-priority flush is pending
    if (this.pendingFlush.active) {
      // Exception takes priority over branch mispredict
      if (this.pendingFlush.reason === FlushReason.EXCEPTION) {
        return;
      }
      // Earlier ROB index takes priority (older instruction)
      if (this.pendingFlush.robIndex >= 0 && this.pendingFlush.robIndex < robIndex) {
        return;
      }
    }

    this.pendingFlush = {
      active: true,
      threadId,
      reason: FlushReason.BRANCH_MISPREDICT,
      restartPc: correctTarget,
      robIndex,
      flushCycle: cycle,
    };
  }

  /**
   * Initiate an exception flush.
   */
  initiateExceptionFlush(
    threadId: number,
    robIndex: number,
    handlerPc: bigint,
    cycle: number
  ): void {
    // Exception always takes priority
    if (this.pendingFlush.active && this.pendingFlush.reason === FlushReason.EXCEPTION) {
      // Earlier exception takes priority
      if (this.pendingFlush.robIndex >= 0 && this.pendingFlush.robIndex < robIndex) {
        return;
      }
    }

    this.pendingFlush = {
      active: true,
      threadId,
      reason: FlushReason.EXCEPTION,
      restartPc: handlerPc,
      robIndex,
      flushCycle: cycle,
    };
  }

  /**
   * Initiate a memory order violation flush.
   */
  initiateMemoryOrderFlush(
    threadId: number,
    robIndex: number,
    restartPc: bigint,
    cycle: number
  ): void {
    if (this.pendingFlush.active) {
      if (this.pendingFlush.reason === FlushReason.EXCEPTION) {
        return;
      }
      if (this.pendingFlush.robIndex >= 0 && this.pendingFlush.robIndex < robIndex) {
        return;
      }
    }

    this.pendingFlush = {
      active: true,
      threadId,
      reason: FlushReason.MEMORY_ORDER,
      restartPc,
      robIndex,
      flushCycle: cycle,
    };
  }

  /**
   * Initiate a FENCE.I flush (full pipeline drain).
   */
  initiateFenceFlush(
    threadId: number,
    nextPc: bigint,
    cycle: number
  ): void {
    // FENCE.I waits for all older instructions to commit
    this.pendingFlush = {
      active: true,
      threadId,
      reason: FlushReason.FENCE_I,
      restartPc: nextPc,
      robIndex: -1, // Drain all
      flushCycle: cycle,
    };
  }

  /**
   * Execute the pending flush.
   * Returns entries to squash and registers to free.
   */
  executeFlush(
    robEntries: ROBEntryForFlush[],
    robHead: number,
    robTail: number,
    robSize: number
  ): FlushResult {
    const result = createFlushResult();

    if (!this.pendingFlush.active) {
      return result;
    }

    result.flushInitiated = true;
    result.threadId = this.pendingFlush.threadId;
    result.restartPc = this.pendingFlush.restartPc;

    const flushRobIndex = this.pendingFlush.robIndex;

    // Determine which ROB entries to squash
    // For branch mispredict: squash entries AFTER the mispredicting branch
    // For exception: squash entries AFTER the excepting instruction
    // For FENCE.I: squash all speculative entries (robIndex = -1)

    if (flushRobIndex === -1) {
      // Squash everything between head and tail
      let idx = robHead;
      while (idx !== robTail) {
        const entry = robEntries[idx];
        if (entry && entry.valid && entry.threadId === this.pendingFlush.threadId) {
          this.addEntryToSquash(entry, result);
        }
        idx = (idx + 1) % robSize;
      }
    } else {
      // Squash entries younger than flushRobIndex
      // Start from the entry AFTER the flush point
      let idx = (flushRobIndex + 1) % robSize;
      while (idx !== robTail) {
        const entry = robEntries[idx];
        if (entry && entry.valid && entry.threadId === this.pendingFlush.threadId) {
          this.addEntryToSquash(entry, result);
        }
        idx = (idx + 1) % robSize;
      }
    }

    return result;
  }

  /**
   * Add a ROB entry to the squash list.
   */
  private addEntryToSquash(entry: ROBEntryForFlush, result: FlushResult): void {
    result.robSquash.push(entry.robIndex);

    if (entry.iqIndex >= 0) {
      result.iqSquash.push(entry.iqIndex);
    }
    if (entry.lqIndex >= 0) {
      result.lqSquash.push(entry.lqIndex);
    }
    if (entry.sqIndex >= 0) {
      result.sqSquash.push(entry.sqIndex);
    }

    // Return the allocated physical register to free list
    // (unless it's an architectural register like x0)
    if (entry.physReg > 0) {
      result.physRegsToFree.push(entry.physReg);
    }
  }

  /**
   * Save a checkpoint for branch recovery.
   */
  saveCheckpoint(checkpoint: ThreadCheckpoint): void {
    // Use ROB index as checkpoint key
    const key = (checkpoint.threadId << 16) | checkpoint.robIndex;

    // Limit checkpoint count
    if (this.checkpoints.size >= this.maxCheckpoints * 2) {
      // Remove oldest checkpoints
      const keys = Array.from(this.checkpoints.keys());
      for (let i = 0; i < this.maxCheckpoints / 2; i++) {
        const oldKey = keys[i];
        if (oldKey !== undefined) {
          this.checkpoints.delete(oldKey);
        }
      }
    }

    this.checkpoints.set(key, checkpoint);
  }

  /**
   * Restore state from checkpoint on mispredict.
   */
  restoreCheckpoint(
    threadId: number,
    robIndex: number,
    threadState: ThreadMicroarchState
  ): boolean {
    const key = (threadId << 16) | robIndex;
    const checkpoint = this.checkpoints.get(key);

    if (!checkpoint) {
      return false;
    }

    // Restore branch history
    threadState.branchHistory = checkpoint.branchHistory;

    // Restore RAS
    threadState.ras.stack = [...checkpoint.rasSnapshot.stack];
    threadState.ras.sp = checkpoint.rasSnapshot.sp;
    threadState.ras.count = checkpoint.rasSnapshot.count;

    // Restore RAT mappings
    this.restoreRAT(threadState.intRat, checkpoint.intRatSnapshot);
    this.restoreRAT(threadState.fpRat, checkpoint.fpRatSnapshot);
    this.restoreRAT(threadState.vecRat, checkpoint.vecRatSnapshot);

    // Remove checkpoint and all younger checkpoints
    this.removeCheckpointsAfter(threadId, robIndex);

    return true;
  }

  /**
   * Restore RAT from checkpoint snapshot.
   */
  private restoreRAT(rat: RATState, snapshot: Map<number, number>): void {
    for (const [archReg, physReg] of snapshot) {
      const entry = rat.speculative[archReg];
      if (entry) {
        entry.physReg = physReg;
      }
    }
  }

  /**
   * Remove checkpoints for entries younger than the flush point.
   */
  private removeCheckpointsAfter(threadId: number, robIndex: number): void {
    const keysToRemove: number[] = [];

    for (const [key] of this.checkpoints) {
      const checkpointThread = key >> 16;
      const checkpointRob = key & 0xFFFF;

      if (checkpointThread === threadId && checkpointRob > robIndex) {
        keysToRemove.push(key);
      }
    }

    for (const key of keysToRemove) {
      this.checkpoints.delete(key);
    }
  }

  /**
   * Clear the pending flush after it has been processed.
   */
  clearPendingFlush(): void {
    this.pendingFlush = createPipelineFlush();
  }

  /**
   * Reset the flush controller.
   */
  reset(): void {
    this.pendingFlush = createPipelineFlush();
    this.checkpoints.clear();
  }

  /**
   * Get flush statistics.
   */
  getCheckpointCount(): number {
    return this.checkpoints.size;
  }
}

/**
 * Create a new flush controller.
 */
export function createFlushController(maxCheckpoints: number = 32): FlushController {
  return new FlushController(maxCheckpoints);
}
