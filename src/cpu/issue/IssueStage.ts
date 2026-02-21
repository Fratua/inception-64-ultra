// ABOUTME: Issue stage for wakeup and select logic.
// ABOUTME: Monitors writeback broadcasts to mark sources ready and selects oldest ready entries.

import {
  type MicroOp,
  ExecutionUnit,
  EXECUTION_UNIT_COUNTS,
  RegisterFile,
} from '@/microarch/types/uop';
import {
  type IQState,
  type IQEntry,
  type WakeupBroadcast,
  IQEntryState,
  iqEntryIsReady,
} from '@/microarch/types/ooo';
import { PIPELINE_WIDTHS } from '@/microarch/types/pipeline';
import type { IntegerPRF, FPPRF, VectorPRF } from '../prf';

/**
 * Issue result for a single execution unit.
 */
export interface IssueResult {
  /** Entry was issued */
  issued: boolean;
  /** IQ entry that was issued */
  entry: IQEntry | null;
  /** IQ index that was issued */
  iqIndex: number;
  /** Execution unit instance */
  unitInstance: number;
}

/**
 * Wakeup event from writeback.
 */
export interface WakeupEvent {
  /** Physical register being written */
  physReg: number;
  /** Register file */
  regFile: RegisterFile;
  /** Cycle of the wakeup */
  cycle: number;
}

/**
 * Issue Stage implementation.
 *
 * Performs:
 * - Wakeup: Monitor writeback broadcasts and mark IQ entry sources as ready
 * - Select: Pick oldest ready entry for each execution unit
 * - Issue: Mark entries as issued and return for execution
 */
export class IssueStage {
  private currentCycle: number = 0;

  /**
   * Process wakeup broadcasts to mark IQ entry sources ready.
   *
   * When a writeback broadcasts a physical register tag, all IQ entries
   * waiting on that register can mark their source as ready.
   */
  wakeup(
    iq: IQState,
    broadcasts: WakeupEvent[]
  ): number {
    let wokenUp = 0;

    for (const broadcast of broadcasts) {
      for (const entry of iq.entries) {
        if (entry.state !== IQEntryState.WAITING) {
          continue;
        }

        // Check each source operand
        if (!entry.rs1Ready && entry.rs1PhysReg === broadcast.physReg) {
          // Need to also check register file matches
          entry.rs1Ready = true;
          wokenUp++;
        }

        if (!entry.rs2Ready && entry.rs2PhysReg === broadcast.physReg) {
          entry.rs2Ready = true;
          wokenUp++;
        }

        if (!entry.rs3Ready && entry.rs3PhysReg === broadcast.physReg) {
          entry.rs3Ready = true;
          wokenUp++;
        }

        // If all sources are now ready, entry can be issued
        if (iqEntryIsReady(entry)) {
          entry.state = IQEntryState.READY;
        }
      }
    }

    return wokenUp;
  }

  /**
   * Check initial readiness of IQ entries against PRF valid bits.
   * Called after dispatch to set initial ready status.
   */
  checkInitialReadiness(
    iq: IQState,
    intPRF: IntegerPRF,
    fpPRF: FPPRF,
    vecPRF: VectorPRF
  ): void {
    for (const entry of iq.entries) {
      if (entry.state !== IQEntryState.WAITING) {
        continue;
      }

      // Check rs1
      if (!entry.rs1Ready) {
        // Determine register file from the micro-op (simplified: assume integer for now)
        // In practice, this would be stored in the IQ entry
        if (intPRF.isValid(entry.rs1PhysReg)) {
          entry.rs1Ready = true;
        }
      }

      // Check rs2
      if (!entry.rs2Ready) {
        if (intPRF.isValid(entry.rs2PhysReg)) {
          entry.rs2Ready = true;
        }
      }

      // Check rs3
      if (!entry.rs3Ready) {
        if (intPRF.isValid(entry.rs3PhysReg) || fpPRF.isValid(entry.rs3PhysReg)) {
          entry.rs3Ready = true;
        }
      }

      // Update state if all ready
      if (iqEntryIsReady(entry)) {
        entry.state = IQEntryState.READY;
      }
    }
  }

  /**
   * Select the oldest ready entry for a specific execution unit.
   */
  private selectForUnit(
    iq: IQState,
    execUnit: ExecutionUnit,
    alreadySelected: Set<number>
  ): IQEntry | null {
    let oldest: IQEntry | null = null;
    let oldestAge = Infinity;

    for (const entry of iq.entries) {
      // Skip if not ready or already selected
      if (entry.state !== IQEntryState.READY) {
        continue;
      }

      if (alreadySelected.has(entry.index)) {
        continue;
      }

      // Check execution unit matches
      if (entry.execUnit !== execUnit) {
        continue;
      }

      // Select oldest (lowest age)
      if (entry.age < oldestAge) {
        oldest = entry;
        oldestAge = entry.age;
      }
    }

    return oldest;
  }

  /**
   * Select entries to issue for all execution units.
   * Returns up to ISSUE_WIDTH entries (10 per spec).
   */
  select(iq: IQState, cycle: number): IssueResult[] {
    const results: IssueResult[] = [];
    const alreadySelected = new Set<number>();

    // Process each execution unit type
    const unitTypes: ExecutionUnit[] = [
      ExecutionUnit.SIMPLE_ALU,
      ExecutionUnit.COMPLEX_ALU,
      ExecutionUnit.CRYPTO_ALU,
      ExecutionUnit.FPU_FMAC,
      ExecutionUnit.FPU_DIV,
      ExecutionUnit.LOAD_AGU,
      ExecutionUnit.STORE_AGU,
      ExecutionUnit.BRANCH,
      ExecutionUnit.VECTOR_ALU,
      ExecutionUnit.VECTOR_FMA,
    ];

    for (const unitType of unitTypes) {
      const unitCount = EXECUTION_UNIT_COUNTS[unitType];

      for (let instance = 0; instance < unitCount; instance++) {
        // Check issue width limit
        if (results.length >= PIPELINE_WIDTHS.ISSUE_WIDTH) {
          break;
        }

        const entry = this.selectForUnit(iq, unitType, alreadySelected);

        if (entry) {
          alreadySelected.add(entry.index);
          results.push({
            issued: true,
            entry,
            iqIndex: entry.index,
            unitInstance: instance,
          });
        } else {
          results.push({
            issued: false,
            entry: null,
            iqIndex: -1,
            unitInstance: instance,
          });
        }
      }

      if (results.length >= PIPELINE_WIDTHS.ISSUE_WIDTH) {
        break;
      }
    }

    this.currentCycle = cycle;
    return results;
  }

  /**
   * Mark selected entries as issued (removes them from consideration).
   */
  issue(iq: IQState, results: IssueResult[]): void {
    for (const result of results) {
      if (result.issued && result.entry) {
        result.entry.state = IQEntryState.ISSUED;
      }
    }
  }

  /**
   * Combined select and issue for convenience.
   */
  selectAndIssue(iq: IQState, cycle: number): IssueResult[] {
    const results = this.select(iq, cycle);
    this.issue(iq, results);
    return results;
  }

  /**
   * Get all ready entries (for debugging/visualization).
   */
  getReadyEntries(iq: IQState): IQEntry[] {
    return iq.entries.filter(e => e.state === IQEntryState.READY);
  }

  /**
   * Get entries waiting on a specific physical register.
   */
  getWaitersForReg(iq: IQState, physReg: number): IQEntry[] {
    return iq.entries.filter(e => {
      if (e.state !== IQEntryState.WAITING) {
        return false;
      }
      return (!e.rs1Ready && e.rs1PhysReg === physReg) ||
             (!e.rs2Ready && e.rs2PhysReg === physReg) ||
             (!e.rs3Ready && e.rs3PhysReg === physReg);
    });
  }

  /**
   * Get number of ready entries per execution unit type.
   */
  getReadyCountByUnit(iq: IQState): Map<ExecutionUnit, number> {
    const counts = new Map<ExecutionUnit, number>();

    for (const entry of iq.entries) {
      if (entry.state === IQEntryState.READY) {
        const current = counts.get(entry.execUnit) ?? 0;
        counts.set(entry.execUnit, current + 1);
      }
    }

    return counts;
  }

  /**
   * Cancel an IQ entry (on flush).
   */
  cancelEntry(iq: IQState, iqIndex: number): void {
    const entry = iq.entries[iqIndex];
    if (entry && entry.state !== IQEntryState.INVALID) {
      entry.state = IQEntryState.INVALID;
      iq.freeList.push(iqIndex);
      iq.count--;
    }
  }

  /**
   * Flush all entries for a thread (on misprediction).
   */
  flushThread(iq: IQState, threadId: number): number {
    let flushed = 0;

    for (const entry of iq.entries) {
      if (entry.state !== IQEntryState.INVALID && entry.threadId === threadId) {
        entry.state = IQEntryState.INVALID;
        iq.freeList.push(entry.index);
        iq.count--;
        flushed++;
      }
    }

    return flushed;
  }

  /**
   * Flush entries younger than a given ROB index for a thread.
   */
  flushYoungerThan(
    iq: IQState,
    threadId: number,
    robIndex: number,
    age: number
  ): number {
    let flushed = 0;

    for (const entry of iq.entries) {
      if (entry.state !== IQEntryState.INVALID &&
          entry.threadId === threadId &&
          entry.age > age) {
        entry.state = IQEntryState.INVALID;
        iq.freeList.push(entry.index);
        iq.count--;
        flushed++;
      }
    }

    return flushed;
  }

  /**
   * Get current cycle.
   */
  getCurrentCycle(): number {
    return this.currentCycle;
  }
}

/**
 * Create a new issue stage.
 */
export function createIssueStage(): IssueStage {
  return new IssueStage();
}
