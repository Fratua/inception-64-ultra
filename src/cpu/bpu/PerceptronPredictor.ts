// ABOUTME: Perceptron-based branch predictor using neural network approach.
// ABOUTME: 512 perceptrons with 64 weights each for pattern recognition.

/**
 * Perceptron predictor configuration.
 */
export interface PerceptronConfig {
  /** Number of perceptrons (table entries) */
  numPerceptrons: number;
  /** History length (number of weights per perceptron) */
  historyLength: number;
  /** Weight bit width */
  weightBits: number;
}

/**
 * Default perceptron configuration.
 */
export const DEFAULT_PERCEPTRON_CONFIG: PerceptronConfig = {
  numPerceptrons: 512,
  historyLength: 64,
  weightBits: 8,
};

/**
 * Perceptron prediction result.
 */
export interface PerceptronPrediction {
  /** Predicted taken/not-taken */
  taken: boolean;
  /** Raw perceptron sum (for training threshold) */
  sum: number;
  /** Confidence based on |sum| */
  confidence: number;
  /** Index of perceptron used */
  index: number;
  /** History snapshot for update */
  historySnapshot: bigint;
}

/**
 * Single perceptron.
 */
interface Perceptron {
  /** Bias weight (w0) */
  bias: number;
  /** Correlation weights (w1 to wN) */
  weights: Int8Array;
}

/**
 * Perceptron Branch Predictor.
 *
 * Neural network approach to branch prediction:
 * - Each perceptron has a bias + N weights
 * - Output y = w0 + Σ(wi × hi) where hi ∈ {-1, +1}
 * - Predict taken if y ≥ 0
 * - Train on mispredict or when |y| < threshold
 *
 * Advantages:
 * - Captures long history correlations
 * - Linear complexity O(N) for N history bits
 * - Good for branches with complex patterns
 *
 * Training rule:
 * - If mispredict OR |y| < θ (threshold):
 *   - wi = wi + t × hi  (where t = +1 if taken, -1 if not taken)
 */
export class PerceptronPredictor {
  private readonly config: PerceptronConfig;

  /** Perceptron table */
  private perceptrons: Perceptron[];

  /** Global branch history */
  private globalHistory: bigint = 0n;

  /** History mask */
  private historyMask: bigint;

  /** Training threshold θ = 1.93 × historyLength + 14 (empirical formula) */
  private readonly threshold: number;

  /** Weight saturation bounds */
  private readonly maxWeight: number;
  private readonly minWeight: number;

  // Statistics
  private predictions: number = 0;
  private mispredictions: number = 0;
  private trainings: number = 0;

  constructor(config: PerceptronConfig = DEFAULT_PERCEPTRON_CONFIG) {
    this.config = config;

    // Calculate threshold using empirical formula
    this.threshold = Math.floor(1.93 * config.historyLength + 14);

    // Weight bounds
    this.maxWeight = (1 << (config.weightBits - 1)) - 1;  // e.g., +127 for 8-bit
    this.minWeight = -(1 << (config.weightBits - 1));     // e.g., -128 for 8-bit

    // History mask
    this.historyMask = (1n << BigInt(config.historyLength)) - 1n;

    // Initialize perceptrons
    this.perceptrons = [];
    for (let i = 0; i < config.numPerceptrons; i++) {
      this.perceptrons.push({
        bias: 0,
        weights: new Int8Array(config.historyLength),
      });
    }
  }

  /**
   * Predict branch outcome.
   */
  predict(pc: bigint): PerceptronPrediction {
    this.predictions++;

    // Index into perceptron table
    const index = this.getIndex(pc);
    const perceptron = this.perceptrons[index];

    if (!perceptron) {
      return {
        taken: false,
        sum: 0,
        confidence: 0,
        index,
        historySnapshot: this.globalHistory,
      };
    }

    // Compute perceptron output: y = w0 + Σ(wi × hi)
    let sum = perceptron.bias;

    for (let i = 0; i < this.config.historyLength; i++) {
      // hi = +1 if history bit is 1, -1 if 0
      const histBit = (this.globalHistory >> BigInt(i)) & 1n;
      const hi = histBit === 1n ? 1 : -1;
      sum += perceptron.weights[i]! * hi;
    }

    // Prediction: taken if sum >= 0
    const taken = sum >= 0;

    // Confidence based on |sum| relative to threshold
    const absSum = Math.abs(sum);
    const confidence = Math.min(255, Math.floor((absSum / this.threshold) * 128) + 64);

    return {
      taken,
      sum,
      confidence,
      index,
      historySnapshot: this.globalHistory,
    };
  }

  /**
   * Update predictor on branch resolution.
   */
  update(pc: bigint, prediction: PerceptronPrediction, actualTaken: boolean): void {
    const wasCorrect = prediction.taken === actualTaken;

    if (!wasCorrect) {
      this.mispredictions++;
    }

    // Training condition: mispredict OR |sum| < threshold
    const needsTraining = !wasCorrect || Math.abs(prediction.sum) < this.threshold;

    if (needsTraining) {
      this.trainings++;

      const perceptron = this.perceptrons[prediction.index];
      if (!perceptron) return;

      // t = +1 if taken, -1 if not taken
      const t = actualTaken ? 1 : -1;

      // Update bias
      perceptron.bias = this.saturate(perceptron.bias + t);

      // Update weights: wi = wi + t × hi
      for (let i = 0; i < this.config.historyLength; i++) {
        const histBit = (prediction.historySnapshot >> BigInt(i)) & 1n;
        const hi = histBit === 1n ? 1 : -1;
        perceptron.weights[i] = this.saturate(perceptron.weights[i]! + t * hi);
      }
    }

    // Update global history
    this.updateHistory(actualTaken);
  }

  /**
   * Saturate weight to bounds.
   */
  private saturate(value: number): number {
    return Math.max(this.minWeight, Math.min(this.maxWeight, value));
  }

  /**
   * Get perceptron table index from PC.
   */
  private getIndex(pc: bigint): number {
    // XOR PC bits with folded history for better distribution
    const pcPart = Number(pc >> 2n) & (this.config.numPerceptrons - 1);
    const histPart = this.foldHistory();
    return (pcPart ^ histPart) & (this.config.numPerceptrons - 1);
  }

  /**
   * Fold history to table index width.
   */
  private foldHistory(): number {
    const indexBits = Math.log2(this.config.numPerceptrons);
    const mask = (1 << indexBits) - 1;
    let result = 0;
    let history = this.globalHistory;

    while (history !== 0n) {
      result ^= Number(history & BigInt(mask));
      history >>= BigInt(indexBits);
    }

    return result;
  }

  /**
   * Update global history.
   */
  updateHistory(taken: boolean): void {
    this.globalHistory = ((this.globalHistory << 1n) | (taken ? 1n : 0n)) & this.historyMask;
  }

  /**
   * Restore global history.
   */
  restoreHistory(history: bigint): void {
    this.globalHistory = history & this.historyMask;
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
    trainings: number;
    trainingRate: number;
  } {
    return {
      predictions: this.predictions,
      mispredictions: this.mispredictions,
      accuracy: this.predictions > 0 ? 1 - this.mispredictions / this.predictions : 1,
      trainings: this.trainings,
      trainingRate: this.predictions > 0 ? this.trainings / this.predictions : 0,
    };
  }

  /**
   * Reset statistics.
   */
  resetStats(): void {
    this.predictions = 0;
    this.mispredictions = 0;
    this.trainings = 0;
  }

  /**
   * Reset all predictor state.
   */
  reset(): void {
    for (const perceptron of this.perceptrons) {
      perceptron.bias = 0;
      perceptron.weights.fill(0);
    }
    this.globalHistory = 0n;
    this.resetStats();
  }
}

/**
 * Create a new perceptron predictor.
 */
export function createPerceptronPredictor(
  config: PerceptronConfig = DEFAULT_PERCEPTRON_CONFIG
): PerceptronPredictor {
  return new PerceptronPredictor(config);
}
