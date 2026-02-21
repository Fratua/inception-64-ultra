// ABOUTME: Hybrid branch predictor combining TAGE, Perceptron, BTB, and RAS.
// ABOUTME: Selector chooses between predictors based on confidence and branch type.

import { TAGEPredictor, createTAGEPredictor, type TAGEPrediction } from './TAGEPredictor';
import { PerceptronPredictor, createPerceptronPredictor, type PerceptronPrediction } from './PerceptronPredictor';
import { BTB, createBTB, BranchType, type BTBLookupResult } from './BTB';
import { RAS, createRAS, type RASPrediction, type RASSnapshot } from './RAS';
import { BranchPredictorType, type BranchPrediction } from '@/microarch/types/uop';

/**
 * Hybrid predictor configuration.
 */
export interface HybridPredictorConfig {
  /** Enable TAGE predictor */
  enableTAGE: boolean;
  /** Enable perceptron predictor */
  enablePerceptron: boolean;
  /** Enable loop predictor */
  enableLoop: boolean;
  /** Confidence threshold for TAGE/Perceptron selection */
  confidenceThreshold: number;
}

/**
 * Default hybrid predictor configuration.
 */
export const DEFAULT_HYBRID_CONFIG: HybridPredictorConfig = {
  enableTAGE: true,
  enablePerceptron: true,
  enableLoop: true,
  confidenceThreshold: 128,
};

/**
 * Loop predictor entry.
 */
interface LoopEntry {
  valid: boolean;
  tag: bigint;
  /** Current iteration count */
  currentCount: number;
  /** Learned trip count */
  tripCount: number;
  /** Confidence in trip count */
  confidence: number;
  /** Age for replacement */
  age: number;
}

/**
 * Loop predictor configuration.
 */
const LOOP_ENTRIES = 128;
const LOOP_CONFIDENCE_MAX = 7;

/**
 * Full prediction result from hybrid predictor.
 */
export interface HybridPrediction {
  /** Predicted taken/not-taken */
  taken: boolean;
  /** Predicted target address */
  target: bigint;
  /** Overall confidence (0-255) */
  confidence: number;
  /** Which predictor was used */
  predictor: BranchPredictorType;
  /** Branch type */
  branchType: BranchType;

  // Component predictions for training
  tagePrediction: TAGEPrediction | null;
  perceptronPrediction: PerceptronPrediction | null;
  btbResult: BTBLookupResult | null;
  rasSnapshot: RASSnapshot | null;

  /** Global history snapshot for recovery */
  globalHistory: bigint;
}

/**
 * Hybrid Branch Predictor.
 *
 * Combines multiple prediction mechanisms:
 * - TAGE: Primary direction predictor
 * - Perceptron: Secondary direction predictor for hard-to-predict branches
 * - BTB: Target address prediction
 * - RAS: Return address prediction
 * - Loop Predictor: Special handling for loop branches
 *
 * Selection logic:
 * 1. Check BTB for branch presence and type
 * 2. For returns: use RAS
 * 3. For calls: use BTB + push RAS
 * 4. For conditionals: TAGE or Perceptron based on confidence
 * 5. For loops: override if confident
 */
export class HybridPredictor {
  private readonly config: HybridPredictorConfig;

  /** TAGE predictor */
  private tage: TAGEPredictor;

  /** Perceptron predictor */
  private perceptron: PerceptronPredictor;

  /** Branch Target Buffer */
  private btb: BTB;

  /** Return Address Stack (per thread) */
  private ras: RAS[];

  /** Loop predictor table */
  private loopTable: LoopEntry[];

  /** TAGE vs Perceptron selector (2-bit counter per PC) */
  private selectorTable: Int8Array;

  // Statistics
  private predictions: number = 0;
  private mispredictions: number = 0;
  private tageWins: number = 0;
  private perceptronWins: number = 0;
  private loopOverrides: number = 0;

  constructor(config: HybridPredictorConfig = DEFAULT_HYBRID_CONFIG) {
    this.config = config;

    // Initialize component predictors
    this.tage = createTAGEPredictor();
    this.perceptron = createPerceptronPredictor();
    this.btb = createBTB();

    // Create RAS for each thread (2-way SMT)
    this.ras = [createRAS(), createRAS()];

    // Initialize loop predictor
    this.loopTable = [];
    for (let i = 0; i < LOOP_ENTRIES; i++) {
      this.loopTable.push({
        valid: false,
        tag: 0n,
        currentCount: 0,
        tripCount: 0,
        confidence: 0,
        age: 0,
      });
    }

    // Initialize selector table (4K entries × 2-bit)
    this.selectorTable = new Int8Array(4096);
    // Initialize to prefer TAGE (counter = 2)
    this.selectorTable.fill(2);
  }

  /**
   * Predict branch at given PC.
   */
  predict(pc: bigint, threadId: number = 0): HybridPrediction {
    this.predictions++;

    // Step 1: BTB lookup
    const btbResult = this.btb.lookup(pc);

    // Step 2: Check branch type and predict accordingly
    if (btbResult.hit) {
      switch (btbResult.branchType) {
        case BranchType.RETURN:
          return this.predictReturn(pc, threadId, btbResult);

        case BranchType.CALL:
          return this.predictCall(pc, threadId, btbResult);

        case BranchType.DIRECT_JUMP:
        case BranchType.INDIRECT_JUMP:
          return this.predictJump(pc, threadId, btbResult);

        case BranchType.CONDITIONAL:
        default:
          return this.predictConditional(pc, threadId, btbResult);
      }
    }

    // BTB miss - predict as conditional with fall-through target
    return this.predictConditional(pc, threadId, btbResult);
  }

  /**
   * Predict return instruction using RAS.
   */
  private predictReturn(
    pc: bigint,
    threadId: number,
    btbResult: BTBLookupResult
  ): HybridPrediction {
    const ras = this.ras[threadId] ?? this.ras[0]!;
    const rasPrediction = ras.pop();

    return {
      taken: true,
      target: rasPrediction.valid ? rasPrediction.target : btbResult.target,
      confidence: rasPrediction.valid ? 240 : 64,
      predictor: BranchPredictorType.RAS,
      branchType: BranchType.RETURN,
      tagePrediction: null,
      perceptronPrediction: null,
      btbResult,
      rasSnapshot: rasPrediction.snapshot,
      globalHistory: this.tage.getGlobalHistory(),
    };
  }

  /**
   * Predict call instruction (always taken, push RAS).
   */
  private predictCall(
    pc: bigint,
    threadId: number,
    btbResult: BTBLookupResult
  ): HybridPrediction {
    const ras = this.ras[threadId] ?? this.ras[0]!;
    const snapshot = ras.takeSnapshot();

    // Push return address (instruction after call)
    const returnAddr = pc + 4n;  // Assuming 4-byte instruction
    ras.push(returnAddr);

    return {
      taken: true,
      target: btbResult.target,
      confidence: btbResult.hit ? 255 : 64,
      predictor: BranchPredictorType.BIMODAL,  // Calls are always taken
      branchType: BranchType.CALL,
      tagePrediction: null,
      perceptronPrediction: null,
      btbResult,
      rasSnapshot: snapshot,
      globalHistory: this.tage.getGlobalHistory(),
    };
  }

  /**
   * Predict unconditional jump (always taken).
   */
  private predictJump(
    pc: bigint,
    threadId: number,
    btbResult: BTBLookupResult
  ): HybridPrediction {
    return {
      taken: true,
      target: btbResult.target,
      confidence: btbResult.hit ? 255 : 64,
      predictor: BranchPredictorType.BIMODAL,
      branchType: btbResult.branchType,
      tagePrediction: null,
      perceptronPrediction: null,
      btbResult,
      rasSnapshot: null,
      globalHistory: this.tage.getGlobalHistory(),
    };
  }

  /**
   * Predict conditional branch using TAGE/Perceptron.
   */
  private predictConditional(
    pc: bigint,
    threadId: number,
    btbResult: BTBLookupResult
  ): HybridPrediction {
    // Get predictions from both TAGE and Perceptron
    const tagePred = this.config.enableTAGE ? this.tage.predict(pc) : null;
    const perceptronPred = this.config.enablePerceptron
      ? this.perceptron.predict(pc)
      : null;

    // Check loop predictor
    let loopOverride: { taken: boolean; confidence: number } | null = null;
    if (this.config.enableLoop) {
      loopOverride = this.checkLoopPredictor(pc);
    }

    // Select between predictors
    let taken: boolean;
    let confidence: number;
    let predictor: BranchPredictorType;

    if (loopOverride && loopOverride.confidence > this.config.confidenceThreshold) {
      // Loop predictor override
      taken = loopOverride.taken;
      confidence = loopOverride.confidence;
      predictor = BranchPredictorType.LOOP;
      this.loopOverrides++;
    } else if (tagePred && perceptronPred) {
      // Choose based on selector and confidence
      const selectorIdx = Number((pc >> 2n) & 0xFFFn);
      const preferTAGE = this.selectorTable[selectorIdx]! >= 2;

      if (preferTAGE || tagePred.confidence > perceptronPred.confidence) {
        taken = tagePred.taken;
        confidence = tagePred.confidence;
        predictor = tagePred.providerTable >= 0 ? BranchPredictorType.TAGE : BranchPredictorType.BIMODAL;
        this.tageWins++;
      } else {
        taken = perceptronPred.taken;
        confidence = perceptronPred.confidence;
        predictor = BranchPredictorType.PERCEPTRON;
        this.perceptronWins++;
      }
    } else if (tagePred) {
      taken = tagePred.taken;
      confidence = tagePred.confidence;
      predictor = tagePred.providerTable >= 0 ? BranchPredictorType.TAGE : BranchPredictorType.BIMODAL;
    } else if (perceptronPred) {
      taken = perceptronPred.taken;
      confidence = perceptronPred.confidence;
      predictor = BranchPredictorType.PERCEPTRON;
    } else {
      // No predictors enabled - default to not taken
      taken = false;
      confidence = 64;
      predictor = BranchPredictorType.BIMODAL;
    }

    // Determine target
    const target = taken && btbResult.hit ? btbResult.target : pc + 4n;

    return {
      taken,
      target,
      confidence,
      predictor,
      branchType: BranchType.CONDITIONAL,
      tagePrediction: tagePred,
      perceptronPrediction: perceptronPred,
      btbResult,
      rasSnapshot: null,
      globalHistory: this.tage.getGlobalHistory(),
    };
  }

  /**
   * Check loop predictor for override.
   */
  private checkLoopPredictor(pc: bigint): { taken: boolean; confidence: number } | null {
    const idx = Number((pc >> 2n) & BigInt(LOOP_ENTRIES - 1));
    const entry = this.loopTable[idx];

    if (!entry || !entry.valid || entry.tag !== pc) {
      return null;
    }

    if (entry.confidence < 3) {
      return null;
    }

    // Predict based on trip count
    const shouldExit = entry.currentCount >= entry.tripCount;
    const confidence = Math.min(255, entry.confidence * 32 + 64);

    return {
      taken: !shouldExit,  // taken = continue loop, not taken = exit
      confidence,
    };
  }

  /**
   * Update predictor on branch resolution.
   */
  update(
    pc: bigint,
    prediction: HybridPrediction,
    actualTaken: boolean,
    actualTarget: bigint,
    threadId: number = 0
  ): void {
    const wasCorrect = prediction.taken === actualTaken;

    if (!wasCorrect) {
      this.mispredictions++;
    }

    // Update BTB
    if (actualTaken) {
      this.btb.update(pc, actualTarget, prediction.branchType);
    }

    // Update RAS if needed
    if (prediction.branchType === BranchType.RETURN && !wasCorrect) {
      const ras = this.ras[threadId] ?? this.ras[0]!;
      if (prediction.rasSnapshot) {
        ras.restoreSnapshot(prediction.rasSnapshot);
      }
      ras.recordMispredict();
    }

    // Update direction predictors for conditionals
    if (prediction.branchType === BranchType.CONDITIONAL) {
      // Update TAGE
      if (prediction.tagePrediction) {
        this.tage.update(pc, prediction.tagePrediction, actualTaken);
      }

      // Update Perceptron
      if (prediction.perceptronPrediction) {
        this.perceptron.update(pc, prediction.perceptronPrediction, actualTaken);
      }

      // Update selector
      this.updateSelector(pc, prediction, actualTaken);

      // Update loop predictor
      if (this.config.enableLoop) {
        this.updateLoopPredictor(pc, actualTaken);
      }
    }

    // Update global history in both predictors
    if (prediction.branchType === BranchType.CONDITIONAL) {
      this.tage.updateHistory(actualTaken);
      this.perceptron.updateHistory(actualTaken);
    }
  }

  /**
   * Update TAGE vs Perceptron selector.
   */
  private updateSelector(
    pc: bigint,
    prediction: HybridPrediction,
    actualTaken: boolean
  ): void {
    if (!prediction.tagePrediction || !prediction.perceptronPrediction) {
      return;
    }

    const tageCorrect = prediction.tagePrediction.taken === actualTaken;
    const perceptronCorrect = prediction.perceptronPrediction.taken === actualTaken;

    // Only update when they disagree
    if (tageCorrect !== perceptronCorrect) {
      const selectorIdx = Number((pc >> 2n) & 0xFFFn);
      const current = this.selectorTable[selectorIdx]!;

      if (tageCorrect && current < 3) {
        this.selectorTable[selectorIdx] = current + 1;
      } else if (perceptronCorrect && current > 0) {
        this.selectorTable[selectorIdx] = current - 1;
      }
    }
  }

  /**
   * Update loop predictor.
   */
  private updateLoopPredictor(pc: bigint, actualTaken: boolean): void {
    const idx = Number((pc >> 2n) & BigInt(LOOP_ENTRIES - 1));
    const entry = this.loopTable[idx];

    if (!entry) return;

    if (entry.valid && entry.tag === pc) {
      // Update existing entry
      if (actualTaken) {
        // Loop continues
        entry.currentCount++;
      } else {
        // Loop exits
        if (entry.currentCount === entry.tripCount && entry.confidence < LOOP_CONFIDENCE_MAX) {
          // Correct trip count, increase confidence
          entry.confidence++;
        } else if (entry.currentCount !== entry.tripCount) {
          // Wrong trip count, learn new one
          entry.tripCount = entry.currentCount;
          entry.confidence = 1;
        }
        entry.currentCount = 0;
      }
    } else if (!actualTaken) {
      // Allocate new entry on loop exit
      entry.valid = true;
      entry.tag = pc;
      entry.currentCount = 0;
      entry.tripCount = 0;
      entry.confidence = 0;
      entry.age = 0;
    }
  }

  /**
   * Restore global history on mispredict.
   */
  restoreHistory(history: bigint): void {
    this.tage.restoreHistory(history);
    this.perceptron.restoreHistory(history);
  }

  /**
   * Get current global history.
   */
  getGlobalHistory(): bigint {
    return this.tage.getGlobalHistory();
  }

  /**
   * Create BranchPrediction object for MicroOp.
   */
  createBranchPrediction(prediction: HybridPrediction): BranchPrediction {
    return {
      taken: prediction.taken,
      target: prediction.target,
      confidence: prediction.confidence,
      predictor: prediction.predictor,
      globalHistory: prediction.globalHistory,
      perceptronSum: prediction.perceptronPrediction?.sum ?? 0,
      tageProvider: prediction.tagePrediction?.providerTable ?? -1,
      tageAlt: prediction.tagePrediction?.altTaken ?? false,
    };
  }

  /**
   * Get component statistics.
   */
  getStats(): {
    predictions: number;
    mispredictions: number;
    accuracy: number;
    tageWins: number;
    perceptronWins: number;
    loopOverrides: number;
    tageStats: ReturnType<TAGEPredictor['getStats']>;
    perceptronStats: ReturnType<PerceptronPredictor['getStats']>;
    btbStats: ReturnType<BTB['getStats']>;
    rasStats: ReturnType<RAS['getStats']>[];
  } {
    return {
      predictions: this.predictions,
      mispredictions: this.mispredictions,
      accuracy: this.predictions > 0 ? 1 - this.mispredictions / this.predictions : 1,
      tageWins: this.tageWins,
      perceptronWins: this.perceptronWins,
      loopOverrides: this.loopOverrides,
      tageStats: this.tage.getStats(),
      perceptronStats: this.perceptron.getStats(),
      btbStats: this.btb.getStats(),
      rasStats: this.ras.map(r => r.getStats()),
    };
  }

  /**
   * Reset all statistics.
   */
  resetStats(): void {
    this.predictions = 0;
    this.mispredictions = 0;
    this.tageWins = 0;
    this.perceptronWins = 0;
    this.loopOverrides = 0;
    this.tage.resetStats();
    this.perceptron.resetStats();
    this.btb.resetStats();
    for (const ras of this.ras) {
      ras.resetStats();
    }
  }

  /**
   * Reset all predictor state.
   */
  reset(): void {
    this.tage.reset();
    this.perceptron.reset();
    this.btb.reset();
    for (const ras of this.ras) {
      ras.reset();
    }

    // Reset loop predictor
    for (const entry of this.loopTable) {
      entry.valid = false;
      entry.tag = 0n;
      entry.currentCount = 0;
      entry.tripCount = 0;
      entry.confidence = 0;
      entry.age = 0;
    }

    // Reset selector
    this.selectorTable.fill(2);

    this.resetStats();
  }
}

/**
 * Create a new hybrid predictor.
 */
export function createHybridPredictor(
  config: HybridPredictorConfig = DEFAULT_HYBRID_CONFIG
): HybridPredictor {
  return new HybridPredictor(config);
}
