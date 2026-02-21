// ABOUTME: Execution unit module exports.
// ABOUTME: Provides all functional units for ALU, branch, memory, and FP operations.

export {
  type ExecutionResult,
  type ExecutionContext,
  type InFlightOp,
  createExecutionResult,
  createExceptionResult,
  createBranchResult,
  createAddressResult,
  createPendingResult,
} from './ExecutionUnit';

export {
  SimpleALU,
  createSimpleALU,
} from './SimpleALU';

export {
  ComplexALU,
  createComplexALU,
} from './ComplexALU';

export {
  BranchUnit,
  createBranchUnit,
} from './BranchUnit';

export {
  LoadAGU,
  createLoadAGU,
} from './LoadAGU';

export {
  StoreAGU,
  createStoreAGU,
} from './StoreAGU';

export {
  FPUFMAC,
  createFPUFMAC,
} from './FPUFMAC';

export {
  FPUDIV,
  createFPUDIV,
} from './FPUDIV';

export {
  AtomicUnit,
  createAtomicUnit,
  type AtomicResult,
  type AtomicUnitConfig,
} from './AtomicUnit';

// Vector extension exports
export {
  VECTOR_CONFIG,
  SEW,
  LMUL,
  VTA,
  VMA,
  type VType,
  type VectorState,
  type VectorRegister,
  createVType,
  createVectorState,
  createVectorRegister,
  decodeVType,
  encodeVType,
  calculateVLMAX,
  calculateVL,
  executeVSETVLI,
  executeVSETIVLI,
  executeVSETVL,
  getElementsPerLane,
  getBytesPerElement,
  readVectorElement,
  writeVectorElement,
  isElementActive,
} from './VectorConfig';

export {
  VectorALU,
  createVectorALU,
  type VectorALUResult,
  type VectorALUContext,
} from './VectorALU';

export {
  VectorFMA,
  createVectorFMA,
  type VectorFMAResult,
  type VectorFMAContext,
} from './VectorFMA';

export {
  VectorLoadStore,
  createVectorLoadStore,
  type VectorLSResult,
  type VectorLSContext,
  type VectorLoadResult,
  packVectorStoreData,
  unpackVectorLoadData,
} from './VectorLoadStore';
