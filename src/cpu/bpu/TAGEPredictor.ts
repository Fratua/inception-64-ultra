// ABOUTME: TAGE (TAgged GEometric) branch predictor with multiple history lengths.
// ABOUTME: Base bimodal + 6 tagged tables with geometric history progression.

/**
 * TAGE predictor configuration.
 */
export interface TAGEConfig {
  /** Base bimodal table entries (log2) */
  bimodalLogSize: number;
  /** Tagged table entries (log2) */
  taggedLogSize: number;
  /** Number of tagged tables */
  numTaggedTables: number;
  /** Minimum history length */
  minHistLen: number;
  /** Maximum history length */
  maxHistLen: number;
  /** Tag width in bits */
  tagWidth: number;
  /** Counter width in bits */
  counterWidth: number;
  /** Useful counter width in bits */
  usefulWidth: number;
}

/**
 * Default TAGE configuration per spec.
 */
export const DEFAULT_TAGE_CONFIG: TAGEConfig = {
  bimodalLogSize: 13,    // 8K entries
  taggedLogSize: 10,     // 1K entries per table
  numTaggedTables: 6,
  minHistLen: 4,         // Minimum history 4 bits
  maxHistLen: 128,       // Maximum history 128 bits
  tagWidth: 10,          // 10-bit tags
  counterWidth: 3,       // 3-bit saturating counters
  usefulWidth: 2,        // 2-bit useful counters
};

/**
 * Bimodal table entry.
 */
interface BimodalEntry {
  counter: number;  // 2-bit saturating counter
}

/**
 * Tagged table entry.
 */
interface TaggedEntry {
  valid: boolean;
  tag: number;
  counter: number;   // 3-bit signed counter (-4 to +3)
  useful: number;    // 2-bit useful counter
}

/**
 * TAGE prediction result.
 */
export interface TAGEPrediction {
  /** Predicted taken/not-taken */
  taken: boolean;
  /** Prediction confidence (0-255) */
  confidence: number;
  /** Provider table index (-1 for bimodal) */
  providerTable: number;
  /** Provider entry index */
  providerIndex: number;
  /** Alternate prediction (from second-best table) */
  altTaken: boolean;
  /** Alternate provider table */
  altTable: number;
  /** Global history at prediction time (for update) */
  historySnapshot: bigint;
}

/**
 * TAGE Branch Predictor.
 *
 * Architecture:
 * - Base bimodal predictor (8K × 2-bit)
 * - 6 tagged tables with geometric history lengths (4, 8, 16, 32, 64, 128)
 * - Tagged entries: tag + 3-bit counter + 2-bit useful
 * - Provider/alternate selection for high accuracy
 *
 * Prediction:
 * 1. Index all tables with PC and history
 * 2. Find longest-matching tagged entry (provider)
 * 3. Use provider prediction, fallback to shorter history
 *
 * Training:
 * - Update provider counter on resolution
 * - Allocate new entry on mispredict (useful = 0)
 * - Decay useful counters periodically
 */
export class TAGEPredictor {
  private readonly config: TAGEConfig;

  /** Bimodal base predictor */
  private bimodal: BimodalEntry[];

  /** Tagged tables */
  private tagged: TaggedEntry[][];

  /** History lengths for each tagged table (geometric) */
  private historyLengths: number[];

  /** Global branch history register */
  private globalHistory: bigint = 0n;

  /** Mask for global history */
  private historyMask: bigint;

  /** Update counter for useful decay */
  private updateCounter: number = 0;

  // Statistics
  private predictions: number = 0;
  private mispredictions: number = 0;
  private providerHits: number[] = [];
  private allocations: number = 0;

  constructor(config: TAGEConfig = DEFAULT_TAGE_CONFIG) {
    this.config = config;

    // Initialize history lengths (geometric progression)
    this.historyLengths = this.computeHistoryLengths();

    // Initialize history mask
    this.historyMask = (1n << BigInt(config.maxHistLen)) - 1n;

    // Initialize bimodal table
    const bimodalSize = 1 << config.bimodalLogSize;
    this.bimodal = [];
    for (let i = 0; i < bimodalSize; i++) {
      this.bimodal.push({ counter: 2 }); // Weakly taken
    }

    // Initialize tagged tables
    const taggedSize = 1 << config.taggedLogSize;
    this.tagged = [];
    this.providerHits = [];

    for (let t = 0; t < config.numTaggedTables; t++) {
      const table: TaggedEntry[] = [];
      for (let i = 0; i < taggedSize; i++) {
        table.push({
          valid: false,
          tag: 0,
          counter: 0,
          useful: 0,
        });
      }
      this.tagged.push(table);
      this.providerHits.push(0);
    }
  }

  /**
   * Compute geometric history lengths.
   */
  private computeHistoryLengths(): number[] {
    const lengths: number[] = [];
    const ratio = Math.pow(
      this.config.maxHistLen / this.config.minHistLen,
      1 / (this.config.numTaggedTables - 1)
    );

    let len = this.config.minHistLen;
    for (let t = 0; t < this.config.numTaggedTables; t++) {
      lengths.push(Math.round(len));
      len *= ratio;
    }

    return lengths;
  }

  /**
   * Predict branch outcome.
   */
  predict(pc: bigint): TAGEPrediction {
    this.predictions++;

    // Index into bimodal
    const bimodalIndex = this.getBimodalIndex(pc);
    const bimodalEntry = this.bimodal[bimodalIndex];
    const bimodalPred = bimodalEntry ? bimodalEntry.counter >= 2 : false;

    // Search tagged tables from longest history to shortest
    let providerTable = -1;
    let providerIndex = 0;
    let providerPred = bimodalPred;
    let altTable = -1;
    let altPred = bimodalPred;

    for (let t = this.config.numTaggedTables - 1; t >= 0; t--) {
      const histLen = this.historyLengths[t] ?? 0;
      const index = this.getTaggedIndex(pc, histLen);
      const tag = this.computeTag(pc, histLen);
      const table = this.tagged[t];
      const entry = table?.[index];

      if (entry && entry.valid && entry.tag === tag) {
        if (providerTable === -1) {
          // First (longest) match is provider
          providerTable = t;
          providerIndex = index;
          providerPred = entry.counter >= 0;
          const currentHits = this.providerHits[t];
          if (currentHits !== undefined) {
            this.providerHits[t] = currentHits + 1;
          }
        } else {
          // Second match is alternate
          altTable = t;
          altPred = entry.counter >= 0;
          break;
        }
      }
    }

    // Use bimodal as alternate if no tagged match
    if (providerTable === -1) {
      providerTable = -1;
      providerIndex = bimodalIndex;
      providerPred = bimodalPred;
    }
    if (altTable === -1 && providerTable >= 0) {
      altPred = bimodalPred;
    }

    // Calculate confidence based on counter strength
    let confidence = 128; // Medium confidence
    if (providerTable >= 0) {
      const table = this.tagged[providerTable];
      const entry = table?.[providerIndex];
      if (entry) {
        // Higher confidence for stronger counters
        confidence = 128 + Math.abs(entry.counter) * 32;
      }
    } else {
      const entry = this.bimodal[providerIndex];
      if (entry) {
        confidence = 64 + Math.abs(entry.counter - 2) * 32;
      }
    }

    return {
      taken: providerPred,
      confidence: Math.min(255, confidence),
      providerTable,
      providerIndex,
      altTaken: altPred,
      altTable,
      historySnapshot: this.globalHistory,
    };
  }

  /**
   * Update predictor on branch resolution.
   */
  update(pc: bigint, prediction: TAGEPrediction, actualTaken: boolean): void {
    const wasCorrect = prediction.taken === actualTaken;

    if (!wasCorrect) {
      this.mispredictions++;
    }

    // Update provider entry
    if (prediction.providerTable >= 0) {
      // Tagged table provider
      const table = this.tagged[prediction.providerTable];
      const entry = table?.[prediction.providerIndex];
      if (entry) {
        // Update counter
        if (actualTaken) {
          entry.counter = Math.min(3, entry.counter + 1);
        } else {
          entry.counter = Math.max(-4, entry.counter - 1);
        }

        // Update useful counter
        if (wasCorrect && prediction.altTaken !== actualTaken) {
          // Provider was correct, alternate was wrong
          entry.useful = Math.min(3, entry.useful + 1);
        }
      }
    } else {
      // Bimodal provider
      const entry = this.bimodal[prediction.providerIndex];
      if (entry) {
        if (actualTaken) {
          entry.counter = Math.min(3, entry.counter + 1);
        } else {
          entry.counter = Math.max(0, entry.counter - 1);
        }
      }
    }

    // Allocate new entry on misprediction
    if (!wasCorrect) {
      this.allocateEntry(pc, prediction, actualTaken);
    }

    // Periodically decay useful counters
    this.updateCounter++;
    if ((this.updateCounter & 0x3FFFF) === 0) {  // Every ~256K updates
      this.decayUsefulCounters();
    }

    // Update global history
    this.updateHistory(actualTaken);
  }

  /**
   * Allocate a new tagged entry on misprediction.
   */
  private allocateEntry(
    pc: bigint,
    prediction: TAGEPrediction,
    actualTaken: boolean
  ): void {
    // Try to allocate in a table with longer history than provider
    const startTable = prediction.providerTable + 1;

    for (let t = startTable; t < this.config.numTaggedTables; t++) {
      const histLen = this.historyLengths[t] ?? 0;
      const index = this.getTaggedIndex(pc, histLen);
      const tag = this.computeTag(pc, histLen);
      const table = this.tagged[t];
      const entry = table?.[index];

      if (entry) {
        // Check if entry can be replaced (useful = 0)
        if (!entry.valid || entry.useful === 0) {
          entry.valid = true;
          entry.tag = tag;
          entry.counter = actualTaken ? 0 : -1;  // Weak prediction
          entry.useful = 0;
          this.allocations++;
          return;
        }

        // Decrement useful counter of blocking entry
        entry.useful--;
      }
    }
  }

  /**
   * Decay all useful counters (aging).
   */
  private decayUsefulCounters(): void {
    for (const table of this.tagged) {
      for (const entry of table) {
        if (entry.useful > 0) {
          entry.useful--;
        }
      }
    }
  }

  /**
   * Update global history register.
   */
  updateHistory(taken: boolean): void {
    this.globalHistory = ((this.globalHistory << 1n) | (taken ? 1n : 0n)) & this.historyMask;
  }

  /**
   * Restore global history (on mispredict recovery).
   */
  restoreHistory(history: bigint): void {
    this.globalHistory = history & this.historyMask;
  }

  /**
   * Get bimodal table index.
   */
  private getBimodalIndex(pc: bigint): number {
    const mask = (1 << this.config.bimodalLogSize) - 1;
    return Number((pc >> 2n) & BigInt(mask));
  }

  /**
   * Get tagged table index (PC XOR compressed history).
   */
  private getTaggedIndex(pc: bigint, histLen: number): number {
    const mask = (1 << this.config.taggedLogSize) - 1;
    const pcPart = Number((pc >> 2n) & BigInt(mask));
    const histPart = this.foldHistory(histLen, this.config.taggedLogSize);
    return (pcPart ^ histPart) & mask;
  }

  /**
   * Compute tag for tagged table entry.
   */
  private computeTag(pc: bigint, histLen: number): number {
    const mask = (1 << this.config.tagWidth) - 1;
    const pcPart = Number((pc >> 2n) & BigInt(mask));
    const histPart = this.foldHistory(histLen, this.config.tagWidth);
    // XOR different PC bits for better distribution
    const pcPart2 = Number((pc >> BigInt(2 + this.config.tagWidth)) & BigInt(mask));
    return (pcPart ^ histPart ^ pcPart2) & mask;
  }

  /**
   * Fold global history to target width.
   */
  private foldHistory(histLen: number, targetWidth: number): number {
    let result = 0;
    let history = this.globalHistory;
    const mask = (1 << targetWidth) - 1;

    // Use only histLen bits of history
    const histMask = (1n << BigInt(histLen)) - 1n;
    history = history & histMask;

    // Fold history by XORing chunks
    while (history !== 0n) {
      result ^= Number(history & BigInt(mask));
      history >>= BigInt(targetWidth);
    }

    return result;
  }

  /**
   * Get current global history.
   */
  getGlobalHistory(): bigint {
    return this.globalHistory;
  }

  /**
   * Get predictor statistics.
   */
  getStats(): {
    predictions: number;
    mispredictions: number;
    accuracy: number;
    allocations: number;
    providerHits: number[];
  } {
    return {
      predictions: this.predictions,
      mispredictions: this.mispredictions,
      accuracy: this.predictions > 0 ? 1 - this.mispredictions / this.predictions : 1,
      allocations: this.allocations,
      providerHits: [...this.providerHits],
    };
  }

  /**
   * Reset statistics.
   */
  resetStats(): void {
    this.predictions = 0;
    this.mispredictions = 0;
    this.allocations = 0;
    this.providerHits.fill(0);
  }

  /**
   * Reset all predictor state.
   */
  reset(): void {
    // Reset bimodal
    for (const entry of this.bimodal) {
      entry.counter = 2;
    }

    // Reset tagged tables
    for (const table of this.tagged) {
      for (const entry of table) {
        entry.valid = false;
        entry.tag = 0;
        entry.counter = 0;
        entry.useful = 0;
      }
    }

    this.globalHistory = 0n;
    this.updateCounter = 0;
    this.resetStats();
  }
}

/**
 * Create a new TAGE predictor.
 */
export function createTAGEPredictor(config: TAGEConfig = DEFAULT_TAGE_CONFIG): TAGEPredictor {
  return new TAGEPredictor(config);
}
