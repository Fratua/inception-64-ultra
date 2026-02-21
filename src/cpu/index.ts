// ABOUTME: CPU execution module exports.
// ABOUTME: Provides high-level API for running RISC-V programs on gate-level simulation.

// Legacy simulation interfaces
export { MemorySimulator, DramCommandType } from './MemorySimulator';
export type { MemoryRegion, MemorySimulatorConfig } from './MemorySimulator';

export { MemoryInterface } from './MemoryInterface';
export type { DramRequest, DramResponse } from './MemoryInterface';

export { ProgramLoader, MEMORY_LAYOUT, TEST_PROGRAMS } from './ProgramLoader';
export type { LoadedProgram, LoadOptions } from './ProgramLoader';

export { CPUSimulationLoop, createCPULoop } from './CPUSimulationLoop';
export type { CPUState, RunOptions } from './CPUSimulationLoop';

export {
  RegisterProbe,
  PipelineProbe,
  REGISTER_NAMES,
  FP_REGISTER_NAMES,
} from './RegisterProbe';
export type { RegisterSnapshot, PipelineState } from './RegisterProbe';

export { CPUExecutor, createCPUExecutor, executeProgram } from './CPUExecutor';
export type { CPUExecutorConfig, ExecutionResult as LegacyExecutionResult } from './CPUExecutor';

// ============================================================================
// New OoO Superscalar Pipeline Implementation
// ============================================================================

// Main CPU Core
export { CPUCore, createCPUCore } from './CPUCore';
export type { CPUPerformanceCounters } from './CPUCore';

// Physical Register Files
export {
  PhysicalRegisterFile,
  IntegerPRF,
  FPPRF,
  VectorPRF,
  createIntegerPRF,
  createFPPRF,
  createVectorPRF,
} from './prf';
export type { PRFConfig, ReadPortResult } from './prf';

// Instruction Decoder
export {
  InstructionDecoder,
  createInstructionDecoder,
  extractFields,
  InternalOpcode,
} from './decode';
export type { DecodedFields, DecodeResult } from './decode';

// Rename Stage
export { RenameStage, createRenameStage } from './rename';
export type { RenameResult } from './rename';

// Dispatch Stage
export { DispatchStage, createDispatchStage } from './dispatch';
export type { DispatchResult, ResourceCheck } from './dispatch';

// Issue Stage
export { IssueStage, createIssueStage } from './issue';
export type { IssueResult, WakeupEvent } from './issue';

// Execution Units
export {
  createExecutionResult,
  createExceptionResult,
  createBranchResult,
  createAddressResult,
  createPendingResult,
  SimpleALU,
  createSimpleALU,
  ComplexALU,
  createComplexALU,
  BranchUnit,
  createBranchUnit,
  LoadAGU,
  createLoadAGU,
  StoreAGU,
  createStoreAGU,
  FPUFMAC,
  createFPUFMAC,
  FPUDIV,
  createFPUDIV,
} from './exec';
export type { ExecutionResult, ExecutionContext, InFlightOp } from './exec';

// Writeback Stage
export { WritebackStage, createWritebackStage } from './writeback';
export type { WritebackResult, PendingWriteback } from './writeback';

// Commit Stage
export { CommitStage, createCommitStage } from './commit';
export type { CommitResult, CommitStats } from './commit';

// ============================================================================
// Sprint 2: Memory & Extensions
// ============================================================================

// C Extension Decoder
export {
  CExtensionDecoder,
  createCExtensionDecoder,
} from './decode';
export type { CExpansionResult } from './decode';

// Cache Controllers
export {
  L1DCacheController,
  createL1DCacheController,
  L1ICacheController,
  createL1ICacheController,
} from './cache';
export type { L1DCacheResult, PendingLoad, L1IFetchResult } from './cache';

// Load-Store Unit
export {
  StoreForwarding,
  createStoreForwarding,
} from './lsu';
export type { ForwardingResult } from './lsu';

// DRAM Controller
export {
  DRAMController,
  createDRAMController,
  DEFAULT_DRAM_CONFIG,
} from './memory';
export type { DRAMControllerConfig } from './memory';

// ============================================================================
// Sprint 3: OoO & Branch Prediction
// ============================================================================

// Flush Controller
export {
  FlushController,
  createFlushController,
  createFlushResult,
} from './flush';
export type { FlushResult, ROBEntryForFlush } from './flush';

// Branch Prediction Unit
export {
  BTB,
  createBTB,
  BranchType,
  DEFAULT_BTB_CONFIG,
  RAS,
  createRAS as createBPURAS,
  DEFAULT_RAS_CONFIG,
  TAGEPredictor,
  createTAGEPredictor,
  DEFAULT_TAGE_CONFIG,
  PerceptronPredictor,
  createPerceptronPredictor,
  DEFAULT_PERCEPTRON_CONFIG,
  HybridPredictor,
  createHybridPredictor,
  DEFAULT_HYBRID_CONFIG,
} from './bpu';
export type {
  BTBConfig,
  BTBEntry,
  BTBLookupResult,
  RASConfig,
  RASSnapshot,
  RASPrediction,
  TAGEConfig,
  TAGEPrediction,
  PerceptronConfig,
  PerceptronPrediction,
  HybridPredictorConfig,
  HybridPrediction,
} from './bpu';
