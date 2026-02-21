// ABOUTME: Branch prediction unit module exports.
// ABOUTME: Provides TAGE, Perceptron, BTB, RAS, and Hybrid predictor components.

export {
  BTB,
  createBTB,
  BranchType,
  DEFAULT_BTB_CONFIG,
  type BTBConfig,
  type BTBEntry,
  type BTBLookupResult,
} from './BTB';

export {
  RAS,
  createRAS,
  DEFAULT_RAS_CONFIG,
  type RASConfig,
  type RASSnapshot,
  type RASPrediction,
} from './RAS';

export {
  TAGEPredictor,
  createTAGEPredictor,
  DEFAULT_TAGE_CONFIG,
  type TAGEConfig,
  type TAGEPrediction,
} from './TAGEPredictor';

export {
  PerceptronPredictor,
  createPerceptronPredictor,
  DEFAULT_PERCEPTRON_CONFIG,
  type PerceptronConfig,
  type PerceptronPrediction,
} from './PerceptronPredictor';

export {
  HybridPredictor,
  createHybridPredictor,
  DEFAULT_HYBRID_CONFIG,
  type HybridPredictorConfig,
  type HybridPrediction,
} from './HybridPredictor';
