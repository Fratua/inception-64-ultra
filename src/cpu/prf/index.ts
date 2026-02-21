// ABOUTME: Physical Register File module exports.
// ABOUTME: Provides Integer, FP, and Vector PRF implementations.

export {
  PhysicalRegisterFile,
  type PRFConfig,
  type ReadPortResult,
  type WritePortRequest,
  type PortUsage,
} from './PhysicalRegisterFile';

export {
  IntegerPRF,
  INTEGER_PRF_CONFIG,
  createIntegerPRF,
} from './IntegerPRF';

export {
  FPPRF,
  FP_PRF_CONFIG,
  FP_SPECIAL_VALUES,
  createFPPRF,
} from './FPPRF';

export {
  VectorPRF,
  VECTOR_PRF_CONFIG,
  VECTOR_CONFIG,
  type VectorValue,
  createZeroVector,
  vectorToBigint,
  bigintToVector,
  createVectorPRF,
} from './VectorPRF';
