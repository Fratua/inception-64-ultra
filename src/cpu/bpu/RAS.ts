// ABOUTME: Return Address Stack for call/return prediction.
// ABOUTME: 48 entries per thread with speculative and committed state.

/**
 * RAS configuration.
 */
export interface RASConfig {
  /** Number of entries per thread */
  entries: number;
}

/**
 * Default RAS configuration: 48 entries per spec.
 */
export const DEFAULT_RAS_CONFIG: RASConfig = {
  entries: 48,
};

/**
 * RAS state snapshot for checkpoint/restore.
 */
export interface RASSnapshot {
  /** Stack contents */
  stack: bigint[];
  /** Stack pointer */
  sp: number;
  /** Count of valid entries */
  count: number;
}

/**
 * RAS prediction result.
 */
export interface RASPrediction {
  /** Prediction is valid */
  valid: boolean;
  /** Predicted return address */
  target: bigint;
  /** Snapshot for recovery on mispredict */
  snapshot: RASSnapshot;
}

/**
 * Return Address Stack.
 *
 * Features:
 * - 48 entries per thread (per spec Section 4.3.1)
 * - Push on CALL (JAL/JALR with rd=ra)
 * - Pop on RET (JALR to ra from rs1)
 * - Speculative updates with checkpoint/restore
 * - Circular buffer implementation
 *
 * Call/Return patterns detected:
 * - CALL: JAL rd=x1, or JALR rd=x1
 * - RET:  JALR rd=x0, rs1=x1
 * - Push-pop matching for nested calls
 */
export class RAS {
  private readonly config: RASConfig;

  /** Speculative stack (used during prediction) */
  private specStack: bigint[];
  private specSp: number = 0;
  private specCount: number = 0;

  /** Committed stack (restored on mispredict) */
  private commitStack: bigint[];
  private commitSp: number = 0;
  private commitCount: number = 0;

  // Statistics
  private pushes: number = 0;
  private pops: number = 0;
  private overflows: number = 0;
  private underflows: number = 0;
  private mispredicts: number = 0;
  private restores: number = 0;

  constructor(config: RASConfig = DEFAULT_RAS_CONFIG) {
    this.config = config;
    this.specStack = new Array(config.entries).fill(0n);
    this.commitStack = new Array(config.entries).fill(0n);
  }

  /**
   * Push return address on CALL.
   * @param returnAddr The address following the call instruction
   */
  push(returnAddr: bigint): void {
    this.pushes++;

    // Push to speculative stack
    this.specStack[this.specSp] = returnAddr;
    this.specSp = (this.specSp + 1) % this.config.entries;

    if (this.specCount < this.config.entries) {
      this.specCount++;
    } else {
      this.overflows++;
    }
  }

  /**
   * Pop and predict return address on RET.
   */
  pop(): RASPrediction {
    this.pops++;

    // Take snapshot before pop for potential recovery
    const snapshot = this.takeSnapshot();

    if (this.specCount === 0) {
      this.underflows++;
      return {
        valid: false,
        target: 0n,
        snapshot,
      };
    }

    // Pop from speculative stack
    this.specSp = (this.specSp - 1 + this.config.entries) % this.config.entries;
    this.specCount--;

    const target = this.specStack[this.specSp] ?? 0n;

    return {
      valid: true,
      target,
      snapshot,
    };
  }

  /**
   * Peek at top of stack without popping.
   */
  peek(): bigint {
    if (this.specCount === 0) {
      return 0n;
    }

    const idx = (this.specSp - 1 + this.config.entries) % this.config.entries;
    return this.specStack[idx] ?? 0n;
  }

  /**
   * Take a snapshot of current speculative state.
   */
  takeSnapshot(): RASSnapshot {
    return {
      stack: [...this.specStack],
      sp: this.specSp,
      count: this.specCount,
    };
  }

  /**
   * Restore speculative state from snapshot (on mispredict).
   */
  restoreSnapshot(snapshot: RASSnapshot): void {
    this.restores++;
    this.specStack = [...snapshot.stack];
    this.specSp = snapshot.sp;
    this.specCount = snapshot.count;
  }

  /**
   * Commit a CALL (update committed state).
   */
  commitPush(returnAddr: bigint): void {
    this.commitStack[this.commitSp] = returnAddr;
    this.commitSp = (this.commitSp + 1) % this.config.entries;

    if (this.commitCount < this.config.entries) {
      this.commitCount++;
    }
  }

  /**
   * Commit a RET (update committed state).
   */
  commitPop(): void {
    if (this.commitCount > 0) {
      this.commitSp = (this.commitSp - 1 + this.config.entries) % this.config.entries;
      this.commitCount--;
    }
  }

  /**
   * Restore speculative state to committed state (full recovery).
   */
  restoreToCommitted(): void {
    this.restores++;
    this.specStack = [...this.commitStack];
    this.specSp = this.commitSp;
    this.specCount = this.commitCount;
  }

  /**
   * Record a misprediction.
   */
  recordMispredict(): void {
    this.mispredicts++;
  }

  /**
   * Check if stack is empty.
   */
  isEmpty(): boolean {
    return this.specCount === 0;
  }

  /**
   * Get current stack depth.
   */
  getDepth(): number {
    return this.specCount;
  }

  /**
   * Get RAS statistics.
   */
  getStats(): {
    pushes: number;
    pops: number;
    overflows: number;
    underflows: number;
    mispredicts: number;
    restores: number;
    accuracy: number;
  } {
    const totalPredictions = this.pops - this.underflows;
    const correctPredictions = totalPredictions - this.mispredicts;
    return {
      pushes: this.pushes,
      pops: this.pops,
      overflows: this.overflows,
      underflows: this.underflows,
      mispredicts: this.mispredicts,
      restores: this.restores,
      accuracy: totalPredictions > 0 ? correctPredictions / totalPredictions : 1,
    };
  }

  /**
   * Reset statistics.
   */
  resetStats(): void {
    this.pushes = 0;
    this.pops = 0;
    this.overflows = 0;
    this.underflows = 0;
    this.mispredicts = 0;
    this.restores = 0;
  }

  /**
   * Reset all RAS state.
   */
  reset(): void {
    this.specStack.fill(0n);
    this.specSp = 0;
    this.specCount = 0;
    this.commitStack.fill(0n);
    this.commitSp = 0;
    this.commitCount = 0;
    this.resetStats();
  }
}

/**
 * Create a new RAS.
 */
export function createRAS(config: RASConfig = DEFAULT_RAS_CONFIG): RAS {
  return new RAS(config);
}
