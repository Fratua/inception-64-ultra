// ABOUTME: Writeback stage that broadcasts results and writes to PRF.
// ABOUTME: Generates wakeup signals for dependent instructions in the IQ.

import { RegisterFile } from '@/microarch/types/uop';
import {
  type ROBState,
  type ROBEntry,
  type WakeupBroadcast,
  ROBEntryState,
  createWakeupBroadcast,
} from '@/microarch/types/ooo';
import { PIPELINE_WIDTHS } from '@/microarch/types/pipeline';
import type { IntegerPRF, FPPRF, VectorPRF } from '../prf';
import type { ExecutionResult } from '../exec';

/**
 * Result from a single writeback port.
 */
export interface WritebackResult {
  /** Writeback was performed */
  valid: boolean;
  /** ROB index that was written back */
  robIndex: number;
  /** Physical register written */
  physReg: number;
  /** Register file written to */
  regFile: RegisterFile;
  /** Value written */
  value: bigint;
  /** Wakeup broadcast generated */
  wakeup: WakeupBroadcast;
  /** Exception occurred */
  exception: boolean;
  /** Branch misprediction detected */
  branchMispredict: boolean;
}

/**
 * Pending writeback entry from execution.
 */
export interface PendingWriteback {
  /** ROB index */
  robIndex: number;
  /** IQ index (for freeing) */
  iqIndex: number;
  /** Destination physical register */
  destPhysReg: number;
  /** Destination register file */
  destRegFile: RegisterFile;
  /** Result value */
  value: bigint;
  /** Execution result with all fields */
  execResult: ExecutionResult;
  /** Thread ID */
  threadId: number;
}

/**
 * Writeback Stage implementation.
 *
 * Responsibilities:
 * - Write execution results to physical register files
 * - Broadcast wakeup signals to issue queue
 * - Mark ROB entries as completed
 * - Detect and flag branch mispredictions
 * - Handle exceptions
 *
 * Width: Up to 10 writebacks per cycle (matching issue width)
 */
export class WritebackStage {
  /** Current cycle */
  private currentCycle: number = 0;

  /** Maximum writebacks per cycle */
  private readonly maxWritebacks = PIPELINE_WIDTHS.WRITEBACK_WIDTH;

  /**
   * Process writebacks for completed execution results.
   * Returns wakeup broadcasts for the issue stage.
   */
  writeback(
    pending: PendingWriteback[],
    rob: ROBState,
    intPRF: IntegerPRF,
    fpPRF: FPPRF,
    vecPRF: VectorPRF,
    cycle: number
  ): WritebackResult[] {
    this.currentCycle = cycle;
    const results: WritebackResult[] = [];

    // Process up to maxWritebacks per cycle
    const toProcess = pending.slice(0, this.maxWritebacks);

    for (const wb of toProcess) {
      const result = this.processWriteback(wb, rob, intPRF, fpPRF, vecPRF);
      results.push(result);
    }

    return results;
  }

  /**
   * Process a single writeback.
   */
  private processWriteback(
    wb: PendingWriteback,
    rob: ROBState,
    intPRF: IntegerPRF,
    fpPRF: FPPRF,
    vecPRF: VectorPRF
  ): WritebackResult {
    const execResult = wb.execResult;

    // Write to physical register file if there's a destination
    let writeSuccess = true;
    if (wb.destPhysReg >= 0 && wb.destRegFile !== RegisterFile.NONE) {
      writeSuccess = this.writeToPRF(
        wb.destRegFile,
        wb.destPhysReg,
        wb.value,
        intPRF,
        fpPRF,
        vecPRF
      );
    }

    // Generate wakeup broadcast
    const wakeup = this.createWakeup(wb.destRegFile, wb.destPhysReg);

    // Update ROB entry
    const robEntry = rob.entries[wb.robIndex];
    if (robEntry) {
      this.updateROBEntry(robEntry, execResult, wb.value);
    }

    return {
      valid: true,
      robIndex: wb.robIndex,
      physReg: wb.destPhysReg,
      regFile: wb.destRegFile,
      value: wb.value,
      wakeup,
      exception: execResult.exception,
      branchMispredict: execResult.branchMispredict ?? false,
    };
  }

  /**
   * Write a value to the appropriate physical register file.
   */
  private writeToPRF(
    regFile: RegisterFile,
    physReg: number,
    value: bigint,
    intPRF: IntegerPRF,
    fpPRF: FPPRF,
    vecPRF: VectorPRF
  ): boolean {
    switch (regFile) {
      case RegisterFile.INTEGER:
        return intPRF.write(physReg, value);

      case RegisterFile.FP:
        return fpPRF.write(physReg, value);

      case RegisterFile.VECTOR:
        // Vector writes are more complex (element-wise)
        // For simple scalar, write to lane 0
        return vecPRF.write(physReg, value);

      default:
        return false;
    }
  }

  /**
   * Create a wakeup broadcast for dependent instructions.
   */
  private createWakeup(regFile: RegisterFile, physReg: number): WakeupBroadcast {
    if (regFile === RegisterFile.NONE || physReg < 0) {
      return createWakeupBroadcast();
    }

    return {
      physReg,
      regFile,
      valid: true,
      cycle: this.currentCycle,
    };
  }

  /**
   * Update ROB entry with execution results.
   */
  private updateROBEntry(
    entry: ROBEntry,
    execResult: ExecutionResult,
    value: bigint
  ): void {
    // Mark as completed or exception
    if (execResult.exception) {
      entry.state = ROBEntryState.EXCEPTION;
      entry.exception = true;
      entry.exceptionCause = execResult.exceptionCause;
      entry.exceptionValue = execResult.exceptionValue;
    } else {
      entry.state = ROBEntryState.COMPLETED;
    }

    // Store result value
    entry.resultValue = value;
    entry.completeCycle = this.currentCycle;

    // Handle branch results
    if (execResult.branchTaken !== undefined) {
      entry.branchActual = execResult.branchTaken;
      entry.branchActualTarget = execResult.branchTarget ?? 0n;
      entry.branchMispredict = execResult.branchMispredict ?? false;
    }
  }

  /**
   * Extract wakeup broadcasts from writeback results.
   * Used by issue stage for dependent instruction wakeup.
   */
  extractWakeups(results: WritebackResult[]): WakeupBroadcast[] {
    return results
      .filter(r => r.valid && r.wakeup.valid)
      .map(r => r.wakeup);
  }

  /**
   * Check if any writeback has a branch misprediction.
   */
  hasMisprediction(results: WritebackResult[]): boolean {
    return results.some(r => r.valid && r.branchMispredict);
  }

  /**
   * Get the first mispredicted branch ROB index.
   */
  getMispredictedROBIndex(results: WritebackResult[]): number {
    const mispredicted = results.find(r => r.valid && r.branchMispredict);
    return mispredicted ? mispredicted.robIndex : -1;
  }

  /**
   * Check if any writeback has an exception.
   */
  hasException(results: WritebackResult[]): boolean {
    return results.some(r => r.valid && r.exception);
  }

  /**
   * Get the first exception ROB index.
   */
  getExceptionROBIndex(results: WritebackResult[]): number {
    const excepted = results.find(r => r.valid && r.exception);
    return excepted ? excepted.robIndex : -1;
  }

  /**
   * Get current cycle.
   */
  getCurrentCycle(): number {
    return this.currentCycle;
  }

  /**
   * Get statistics.
   */
  getStats(): { writebacksThisCycle: number } {
    return {
      writebacksThisCycle: 0, // Updated during writeback
    };
  }
}

/**
 * Create a new writeback stage.
 */
export function createWritebackStage(): WritebackStage {
  return new WritebackStage();
}
