// ABOUTME: Dispatch stage for allocating OoO resources.
// ABOUTME: 10-wide dispatch to ROB, IQ, LQ, and SQ with resource checking.

import {
  type MicroOp,
  UopFlags,
  isLoad,
  isStore,
} from '@/microarch/types/uop';
import {
  type ROBState,
  type ROBEntry,
  type IQState,
  type IQEntry,
  type LQState,
  type LQEntry,
  type SQState,
  type SQEntry,
  ROBEntryState,
  IQEntryState,
  LQEntryState,
  SQEntryState,
  robHasSpace,
  iqHasSpace,
  lqHasSpace,
  sqHasSpace,
  createROBEntry,
  createIQEntry,
  createLQEntry,
  createSQEntry,
  OOO_STRUCTURE_SIZES,
} from '@/microarch/types/ooo';
import { PIPELINE_WIDTHS, StallReason } from '@/microarch/types/pipeline';

/**
 * Dispatch result for a single micro-op.
 */
export interface DispatchResult {
  /** Dispatch was successful */
  success: boolean;
  /** Updated micro-op with indices assigned */
  uop: MicroOp;
  /** Stall reason if unsuccessful */
  stallReason?: StallReason;
  /** Allocated ROB index */
  robIndex: number;
  /** Allocated IQ index (-1 if not applicable) */
  iqIndex: number;
  /** Allocated LQ index (-1 if not applicable) */
  lqIndex: number;
  /** Allocated SQ index (-1 if not applicable) */
  sqIndex: number;
}

/**
 * Resource availability check result.
 */
export interface ResourceCheck {
  /** All resources available */
  available: boolean;
  /** Which resource caused the stall */
  stallReason: StallReason;
  /** Number of ROB entries needed */
  robNeeded: number;
  /** Number of IQ entries needed */
  iqNeeded: number;
  /** Number of LQ entries needed */
  lqNeeded: number;
  /** Number of SQ entries needed */
  sqNeeded: number;
}

/**
 * Dispatch Stage implementation.
 *
 * Performs:
 * - 10-wide dispatch to OoO structures
 * - ROB entry allocation for all micro-ops
 * - IQ entry allocation for non-serializing micro-ops
 * - LQ entry allocation for loads
 * - SQ entry allocation for stores
 * - Resource availability checking and stall generation
 */
export class DispatchStage {
  private currentCycle: number = 0;
  private globalAge: number = 0;

  /**
   * Check resource availability for a batch of micro-ops.
   */
  checkResources(
    uops: MicroOp[],
    rob: ROBState,
    iq: IQState,
    lq: LQState,
    sq: SQState
  ): ResourceCheck {
    let robNeeded = 0;
    let iqNeeded = 0;
    let lqNeeded = 0;
    let sqNeeded = 0;

    // Count per-thread requirements
    const robPerThread: [number, number] = [0, 0];
    const lqPerThread: [number, number] = [0, 0];
    const sqPerThread: [number, number] = [0, 0];

    for (const uop of uops) {
      robNeeded++;
      const tid = uop.threadId as 0 | 1;
      robPerThread[tid]++;

      // Most instructions need an IQ entry (except serializing ones)
      if ((uop.flags & UopFlags.SERIALIZE) === 0) {
        iqNeeded++;
      }

      if (isLoad(uop)) {
        lqNeeded++;
        lqPerThread[tid]++;
      }

      if (isStore(uop)) {
        sqNeeded++;
        sqPerThread[tid]++;
      }
    }

    // Check ROB (statically partitioned per thread)
    for (let t = 0; t < 2; t++) {
      if (!robHasSpace(rob, t, robPerThread[t]!)) {
        return {
          available: false,
          stallReason: StallReason.ROB_FULL,
          robNeeded,
          iqNeeded,
          lqNeeded,
          sqNeeded,
        };
      }
    }

    // Check IQ (shared)
    if (!iqHasSpace(iq, iqNeeded)) {
      return {
        available: false,
        stallReason: StallReason.IQ_FULL,
        robNeeded,
        iqNeeded,
        lqNeeded,
        sqNeeded,
      };
    }

    // Check LQ (dynamically partitioned)
    for (let t = 0; t < 2; t++) {
      if (!lqHasSpace(lq, t, lqPerThread[t]!)) {
        return {
          available: false,
          stallReason: StallReason.LQ_FULL,
          robNeeded,
          iqNeeded,
          lqNeeded,
          sqNeeded,
        };
      }
    }

    // Check SQ (dynamically partitioned)
    for (let t = 0; t < 2; t++) {
      if (!sqHasSpace(sq, t, sqPerThread[t]!)) {
        return {
          available: false,
          stallReason: StallReason.SQ_FULL,
          robNeeded,
          iqNeeded,
          lqNeeded,
          sqNeeded,
        };
      }
    }

    return {
      available: true,
      stallReason: StallReason.NONE,
      robNeeded,
      iqNeeded,
      lqNeeded,
      sqNeeded,
    };
  }

  /**
   * Allocate a ROB entry for a micro-op.
   */
  private allocateROBEntry(
    uop: MicroOp,
    rob: ROBState,
    cycle: number
  ): number {
    const threadId = uop.threadId;

    // Get tail pointer for this thread
    const tail = threadId === 0 ? rob.tail0 : rob.tail1;
    const baseIndex = threadId === 0 ? 0 : OOO_STRUCTURE_SIZES.ROB_PER_THREAD;
    const maxIndex = baseIndex + OOO_STRUCTURE_SIZES.ROB_PER_THREAD;

    // Find the entry
    const entry = rob.entries[tail];
    if (!entry) {
      throw new Error(`Invalid ROB index: ${tail}`);
    }

    // Initialize the entry
    entry.state = ROBEntryState.DISPATCHED;
    entry.pc = uop.pc;
    entry.opcode = uop.opcode;
    entry.category = uop.uopCategory;
    entry.destRegFile = uop.rd.regFile;
    entry.destArchReg = uop.rd.archReg;
    entry.destPhysReg = uop.rd.physReg;
    entry.prevPhysReg = uop.rd.prevPhysReg;
    entry.threadId = threadId;
    entry.lqIndex = -1;
    entry.sqIndex = -1;
    entry.branchPredicted = uop.branchPrediction !== null;
    entry.branchPrediction = uop.branchPrediction?.taken ?? false;
    entry.branchTarget = uop.branchPrediction?.target ?? 0n;
    entry.branchActual = false;
    entry.branchActualTarget = 0n;
    entry.branchMispredict = false;
    entry.exception = false;
    entry.exceptionCause = 0;
    entry.exceptionValue = 0n;
    entry.resultValue = 0n;
    entry.dispatchCycle = cycle;
    entry.completeCycle = -1;

    // Update tail pointer
    const newTail = ((tail - baseIndex + 1) % OOO_STRUCTURE_SIZES.ROB_PER_THREAD) + baseIndex;
    if (threadId === 0) {
      rob.tail0 = newTail;
      rob.count0++;
    } else {
      rob.tail1 = newTail;
      rob.count1++;
    }

    return tail;
  }

  /**
   * Allocate an IQ entry for a micro-op.
   */
  private allocateIQEntry(
    uop: MicroOp,
    robIndex: number,
    iq: IQState,
    cycle: number
  ): number {
    // Get a free entry
    if (iq.freeList.length === 0) {
      throw new Error('IQ free list empty');
    }

    const iqIndex = iq.freeList.pop()!;
    const entry = iq.entries[iqIndex];
    if (!entry) {
      throw new Error(`Invalid IQ index: ${iqIndex}`);
    }

    // Initialize the entry
    entry.state = IQEntryState.WAITING;
    entry.robIndex = robIndex;
    entry.threadId = uop.threadId;
    entry.execUnit = uop.execUnit;
    entry.category = uop.uopCategory;
    entry.rs1PhysReg = uop.rs1.physReg;
    entry.rs1Ready = uop.rs1.ready;
    entry.rs2PhysReg = uop.rs2.physReg;
    entry.rs2Ready = uop.rs2.ready;
    entry.rs3PhysReg = uop.rs3.physReg;
    entry.rs3Ready = uop.rs3.ready;
    entry.destPhysReg = uop.rd.physReg;
    entry.immediate = uop.immediate;
    entry.age = this.globalAge++;
    entry.pc = uop.pc;
    entry.opcode = uop.opcode;
    entry.insertCycle = cycle;

    iq.count++;

    return iqIndex;
  }

  /**
   * Allocate a LQ entry for a load.
   */
  private allocateLQEntry(
    uop: MicroOp,
    robIndex: number,
    lq: LQState,
    sq: SQState,
    cycle: number
  ): number {
    const threadId = uop.threadId;

    // Get tail pointer for this thread
    const tail = threadId === 0 ? lq.tail0 : lq.tail1;

    // Find the entry
    const entry = lq.entries[tail];
    if (!entry) {
      throw new Error(`Invalid LQ index: ${tail}`);
    }

    // Initialize the entry
    entry.state = LQEntryState.WAITING_ADDR;
    entry.robIndex = robIndex;
    entry.threadId = threadId;
    entry.address = 0n;
    entry.addressValid = false;
    entry.size = uop.memSize;
    entry.signExtend = uop.memSigned;
    // Record SQ tail for memory ordering checks
    entry.sqTail = threadId === 0 ? sq.tail0 : sq.tail1;
    entry.forwarded = false;
    entry.forwardSqIndex = -1;
    entry.data = 0n;
    entry.destPhysReg = uop.rd.physReg;
    entry.addrCycle = -1;
    entry.dataCycle = -1;

    // Update tail pointer
    const lqSize = OOO_STRUCTURE_SIZES.LQ_ENTRIES;
    const newTail = (tail + 1) % lqSize;
    if (threadId === 0) {
      lq.tail0 = newTail;
      lq.count0++;
    } else {
      lq.tail1 = newTail;
      lq.count1++;
    }

    return tail;
  }

  /**
   * Allocate a SQ entry for a store.
   */
  private allocateSQEntry(
    uop: MicroOp,
    robIndex: number,
    sq: SQState,
    cycle: number
  ): number {
    const threadId = uop.threadId;

    // Get tail pointer for this thread
    const tail = threadId === 0 ? sq.tail0 : sq.tail1;

    // Find the entry
    const entry = sq.entries[tail];
    if (!entry) {
      throw new Error(`Invalid SQ index: ${tail}`);
    }

    // Initialize the entry
    entry.state = SQEntryState.WAITING_ADDR;
    entry.robIndex = robIndex;
    entry.threadId = threadId;
    entry.address = 0n;
    entry.addressValid = false;
    entry.data = 0n;
    entry.dataValid = false;
    entry.size = uop.memSize;
    entry.byteMask = (1 << uop.memSize) - 1;
    entry.srcPhysReg = uop.rs2.physReg;
    entry.addrCycle = -1;
    entry.dataCycle = -1;
    entry.commitCycle = -1;

    // Update tail pointer
    const sqSize = OOO_STRUCTURE_SIZES.SQ_ENTRIES;
    const newTail = (tail + 1) % sqSize;
    if (threadId === 0) {
      sq.tail0 = newTail;
      sq.count0++;
    } else {
      sq.tail1 = newTail;
      sq.count1++;
    }

    return tail;
  }

  /**
   * Dispatch a single micro-op.
   */
  dispatch(
    uop: MicroOp,
    rob: ROBState,
    iq: IQState,
    lq: LQState,
    sq: SQState,
    cycle: number
  ): DispatchResult {
    // Allocate ROB entry (always needed)
    const robIndex = this.allocateROBEntry(uop, rob, cycle);
    uop.robIndex = robIndex;

    // Allocate IQ entry (unless serializing)
    let iqIndex = -1;
    if ((uop.flags & UopFlags.SERIALIZE) === 0) {
      iqIndex = this.allocateIQEntry(uop, robIndex, iq, cycle);
      uop.iqIndex = iqIndex;
    }

    // Allocate LQ entry for loads
    let lqIndex = -1;
    if (isLoad(uop)) {
      lqIndex = this.allocateLQEntry(uop, robIndex, lq, sq, cycle);
      uop.lqIndex = lqIndex;
      rob.entries[robIndex]!.lqIndex = lqIndex;
    }

    // Allocate SQ entry for stores
    let sqIndex = -1;
    if (isStore(uop)) {
      sqIndex = this.allocateSQEntry(uop, robIndex, sq, cycle);
      uop.sqIndex = sqIndex;
      rob.entries[robIndex]!.sqIndex = sqIndex;
    }

    // Record dispatch cycle
    uop.dispatchCycle = cycle;

    return {
      success: true,
      uop,
      robIndex,
      iqIndex,
      lqIndex,
      sqIndex,
    };
  }

  /**
   * Dispatch a batch of micro-ops (up to 10-wide).
   */
  dispatchBatch(
    uops: MicroOp[],
    rob: ROBState,
    iq: IQState,
    lq: LQState,
    sq: SQState,
    cycle: number
  ): {
    results: DispatchResult[];
    stallReason: StallReason;
    successCount: number;
  } {
    const maxWidth = Math.min(uops.length, PIPELINE_WIDTHS.DISPATCH_WIDTH);

    // Check resources first
    const resourceCheck = this.checkResources(
      uops.slice(0, maxWidth),
      rob,
      iq,
      lq,
      sq
    );

    if (!resourceCheck.available) {
      return {
        results: [],
        stallReason: resourceCheck.stallReason,
        successCount: 0,
      };
    }

    // Dispatch each micro-op
    const results: DispatchResult[] = [];
    for (let i = 0; i < maxWidth; i++) {
      const uop = uops[i];
      if (!uop) break;

      const result = this.dispatch(uop, rob, iq, lq, sq, cycle);
      results.push(result);
    }

    this.currentCycle = cycle;

    return {
      results,
      stallReason: StallReason.NONE,
      successCount: results.length,
    };
  }

  /**
   * Free a ROB entry (on commit or flush).
   */
  freeROBEntry(rob: ROBState, robIndex: number): void {
    const entry = rob.entries[robIndex];
    if (!entry) return;

    const threadId = entry.threadId;
    entry.state = ROBEntryState.INVALID;

    // Update head pointer on commit
    if (threadId === 0) {
      rob.head0 = (rob.head0 + 1) % OOO_STRUCTURE_SIZES.ROB_PER_THREAD;
      rob.count0--;
    } else {
      const base = OOO_STRUCTURE_SIZES.ROB_PER_THREAD;
      rob.head1 = ((rob.head1 - base + 1) % OOO_STRUCTURE_SIZES.ROB_PER_THREAD) + base;
      rob.count1--;
    }
  }

  /**
   * Free an IQ entry (on issue).
   */
  freeIQEntry(iq: IQState, iqIndex: number): void {
    const entry = iq.entries[iqIndex];
    if (!entry) return;

    entry.state = IQEntryState.INVALID;
    iq.freeList.push(iqIndex);
    iq.count--;
  }

  /**
   * Free a LQ entry (on commit).
   */
  freeLQEntry(lq: LQState, lqIndex: number): void {
    const entry = lq.entries[lqIndex];
    if (!entry) return;

    const threadId = entry.threadId;
    entry.state = LQEntryState.INVALID;

    // Update head pointer
    if (threadId === 0) {
      lq.head0 = (lq.head0 + 1) % OOO_STRUCTURE_SIZES.LQ_ENTRIES;
      lq.count0--;
    } else {
      lq.head1 = (lq.head1 + 1) % OOO_STRUCTURE_SIZES.LQ_ENTRIES;
      lq.count1--;
    }
  }

  /**
   * Free a SQ entry (on store commit/drain).
   */
  freeSQEntry(sq: SQState, sqIndex: number): void {
    const entry = sq.entries[sqIndex];
    if (!entry) return;

    const threadId = entry.threadId;
    entry.state = SQEntryState.INVALID;

    // Update head pointer
    if (threadId === 0) {
      sq.head0 = (sq.head0 + 1) % OOO_STRUCTURE_SIZES.SQ_ENTRIES;
      sq.count0--;
    } else {
      sq.head1 = (sq.head1 + 1) % OOO_STRUCTURE_SIZES.SQ_ENTRIES;
      sq.count1--;
    }
  }

  /**
   * Get current cycle.
   */
  getCurrentCycle(): number {
    return this.currentCycle;
  }

  /**
   * Reset dispatch state.
   */
  reset(): void {
    this.currentCycle = 0;
    this.globalAge = 0;
  }
}

/**
 * Create a new dispatch stage.
 */
export function createDispatchStage(): DispatchStage {
  return new DispatchStage();
}
