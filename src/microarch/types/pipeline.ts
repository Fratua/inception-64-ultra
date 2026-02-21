// ABOUTME: 18-stage out-of-order pipeline definitions per spec Section 4.1.
// ABOUTME: Defines pipeline stages F1-F9 (frontend), B1-B5 (backend), C1-C3 (commit).

import type { MicroOp } from './uop';

/**
 * Pipeline stage enumeration (18 stages per spec Section 4.1).
 *
 * Frontend (In-Order): F1-F9
 * Backend (Out-of-Order): B1-B5
 * Commit (In-Order): C1-C3
 */
export enum PipelineStage {
  // Frontend stages (in-order)
  /** F1: Branch Predict (TAGE) */
  F1_BRANCH_PREDICT = 0,
  /** F2: I-Cache Tag Lookup */
  F2_ICACHE_TAG = 1,
  /** F3: I-Cache Data Access */
  F3_ICACHE_DATA = 2,
  /** F4: Instruction Buffer Fill */
  F4_INSTR_BUFFER = 3,
  /** F5: Pre-Decode + Steer */
  F5_PREDECODE = 4,
  /** F6: Decode Stage 1 (4-wide) */
  F6_DECODE1 = 5,
  /** F7: Decode Stage 2 (4-wide) */
  F7_DECODE2 = 6,
  /** F8: Rename (8-wide) */
  F8_RENAME = 7,
  /** F9: Dispatch (10-wide) */
  F9_DISPATCH = 8,

  // Backend stages (out-of-order)
  /** B1: Issue - Wakeup + Select */
  B1_ISSUE = 9,
  /** B2: RF Read - PRF Access + Bypass */
  B2_RF_READ = 10,
  /** B3: Execute Stage 1 */
  B3_EXECUTE1 = 11,
  /** B4: Execute Stage 2 (multi-cycle) */
  B4_EXECUTE2 = 12,
  /** B5: Writeback - Result Broadcast */
  B5_WRITEBACK = 13,

  // Commit stages (in-order)
  /** C1: Retire Head (8-wide) */
  C1_RETIRE = 14,
  /** C2: Arch State Update - RAT Commit, Free PRF */
  C2_ARCH_UPDATE = 15,
  /** C3: Store Buffer Drain - Commit stores to cache */
  C3_STORE_DRAIN = 16,
}

/**
 * Stage count constant.
 */
export const PIPELINE_STAGE_COUNT = 17;

/**
 * Get human-readable name for a pipeline stage.
 */
export function getPipelineStageName(stage: PipelineStage): string {
  const names: Record<PipelineStage, string> = {
    [PipelineStage.F1_BRANCH_PREDICT]: 'F1: Branch Predict',
    [PipelineStage.F2_ICACHE_TAG]: 'F2: I$ Tag',
    [PipelineStage.F3_ICACHE_DATA]: 'F3: I$ Data',
    [PipelineStage.F4_INSTR_BUFFER]: 'F4: Instr Buffer',
    [PipelineStage.F5_PREDECODE]: 'F5: Pre-Decode',
    [PipelineStage.F6_DECODE1]: 'F6: Decode 1',
    [PipelineStage.F7_DECODE2]: 'F7: Decode 2',
    [PipelineStage.F8_RENAME]: 'F8: Rename',
    [PipelineStage.F9_DISPATCH]: 'F9: Dispatch',
    [PipelineStage.B1_ISSUE]: 'B1: Issue',
    [PipelineStage.B2_RF_READ]: 'B2: RF Read',
    [PipelineStage.B3_EXECUTE1]: 'B3: Execute 1',
    [PipelineStage.B4_EXECUTE2]: 'B4: Execute 2',
    [PipelineStage.B5_WRITEBACK]: 'B5: Writeback',
    [PipelineStage.C1_RETIRE]: 'C1: Retire',
    [PipelineStage.C2_ARCH_UPDATE]: 'C2: Arch Update',
    [PipelineStage.C3_STORE_DRAIN]: 'C3: Store Drain',
  };
  return names[stage];
}

/**
 * Get short name for a pipeline stage (for compact display).
 */
export function getPipelineStageShortName(stage: PipelineStage): string {
  const names: Record<PipelineStage, string> = {
    [PipelineStage.F1_BRANCH_PREDICT]: 'BP',
    [PipelineStage.F2_ICACHE_TAG]: 'IT',
    [PipelineStage.F3_ICACHE_DATA]: 'ID',
    [PipelineStage.F4_INSTR_BUFFER]: 'IB',
    [PipelineStage.F5_PREDECODE]: 'PD',
    [PipelineStage.F6_DECODE1]: 'D1',
    [PipelineStage.F7_DECODE2]: 'D2',
    [PipelineStage.F8_RENAME]: 'RN',
    [PipelineStage.F9_DISPATCH]: 'DS',
    [PipelineStage.B1_ISSUE]: 'IS',
    [PipelineStage.B2_RF_READ]: 'RR',
    [PipelineStage.B3_EXECUTE1]: 'E1',
    [PipelineStage.B4_EXECUTE2]: 'E2',
    [PipelineStage.B5_WRITEBACK]: 'WB',
    [PipelineStage.C1_RETIRE]: 'RT',
    [PipelineStage.C2_ARCH_UPDATE]: 'AU',
    [PipelineStage.C3_STORE_DRAIN]: 'SD',
  };
  return names[stage];
}

/**
 * Check if a stage is in the frontend (in-order).
 */
export function isFrontendStage(stage: PipelineStage): boolean {
  return stage >= PipelineStage.F1_BRANCH_PREDICT && stage <= PipelineStage.F9_DISPATCH;
}

/**
 * Check if a stage is in the backend (out-of-order).
 */
export function isBackendStage(stage: PipelineStage): boolean {
  return stage >= PipelineStage.B1_ISSUE && stage <= PipelineStage.B5_WRITEBACK;
}

/**
 * Check if a stage is in the commit path (in-order).
 */
export function isCommitStage(stage: PipelineStage): boolean {
  return stage >= PipelineStage.C1_RETIRE && stage <= PipelineStage.C3_STORE_DRAIN;
}

/**
 * Pipeline widths per spec Section 4.1.
 */
export const PIPELINE_WIDTHS = {
  /** Fetch width (instructions per cycle) */
  FETCH_WIDTH: 8,
  /** Decode width (instructions per cycle, 2 decoders × 4 each) */
  DECODE_WIDTH: 8,
  /** Rename width (micro-ops per cycle) */
  RENAME_WIDTH: 8,
  /** Dispatch width (micro-ops per cycle) */
  DISPATCH_WIDTH: 10,
  /** Issue width (micro-ops per cycle) */
  ISSUE_WIDTH: 10,
  /** Writeback width (results per cycle, matches issue width) */
  WRITEBACK_WIDTH: 10,
  /** Commit width (instructions per cycle) */
  COMMIT_WIDTH: 8,
} as const;

/**
 * Pipeline stall reasons.
 */
export enum StallReason {
  /** No stall */
  NONE = 0,
  /** I-Cache miss */
  ICACHE_MISS = 1,
  /** D-Cache miss */
  DCACHE_MISS = 2,
  /** Branch misprediction recovery */
  BRANCH_MISPREDICT = 3,
  /** ROB full */
  ROB_FULL = 4,
  /** Issue queue full */
  IQ_FULL = 5,
  /** Load queue full */
  LQ_FULL = 6,
  /** Store queue full */
  SQ_FULL = 7,
  /** No free physical registers */
  NO_FREE_REGS = 8,
  /** Structural hazard (execution unit busy) */
  STRUCTURAL_HAZARD = 9,
  /** Data dependency (waiting for operand) */
  DATA_DEPENDENCY = 10,
  /** Memory order violation recovery */
  MEMORY_ORDER_VIOLATION = 11,
  /** Serializing instruction */
  SERIALIZE = 12,
  /** TLB miss */
  TLB_MISS = 13,
  /** Exception handling */
  EXCEPTION = 14,
  /** Interrupt */
  INTERRUPT = 15,
}

/**
 * Get stall reason name for display.
 */
export function getStallReasonName(reason: StallReason): string {
  const names: Record<StallReason, string> = {
    [StallReason.NONE]: 'None',
    [StallReason.ICACHE_MISS]: 'I$ Miss',
    [StallReason.DCACHE_MISS]: 'D$ Miss',
    [StallReason.BRANCH_MISPREDICT]: 'Branch Mispredict',
    [StallReason.ROB_FULL]: 'ROB Full',
    [StallReason.IQ_FULL]: 'IQ Full',
    [StallReason.LQ_FULL]: 'LQ Full',
    [StallReason.SQ_FULL]: 'SQ Full',
    [StallReason.NO_FREE_REGS]: 'No Free Regs',
    [StallReason.STRUCTURAL_HAZARD]: 'Structural Hazard',
    [StallReason.DATA_DEPENDENCY]: 'Data Dependency',
    [StallReason.MEMORY_ORDER_VIOLATION]: 'Memory Order Violation',
    [StallReason.SERIALIZE]: 'Serialize',
    [StallReason.TLB_MISS]: 'TLB Miss',
    [StallReason.EXCEPTION]: 'Exception',
    [StallReason.INTERRUPT]: 'Interrupt',
  };
  return names[reason];
}

/**
 * Pipeline register interface between stages.
 * Implements valid/ready handshaking.
 */
export interface PipelineRegister<T> {
  /** Data payload */
  data: T;
  /** Valid signal - upstream has valid data */
  valid: boolean;
  /** Ready signal - downstream can accept data */
  ready: boolean;
  /** Stall reason if not ready */
  stallReason: StallReason;
  /** Thread ID for SMT */
  threadId: number;
}

/**
 * Create an empty pipeline register.
 */
export function createPipelineRegister<T>(data: T): PipelineRegister<T> {
  return {
    data,
    valid: false,
    ready: true,
    stallReason: StallReason.NONE,
    threadId: 0,
  };
}

/**
 * Fetch bundle - group of instructions fetched together.
 */
export interface FetchBundle {
  /** Starting PC of the bundle */
  pc: bigint;
  /** Raw instruction bytes (up to 8 × 4 = 32 bytes) */
  instructions: Uint32Array;
  /** Number of valid instructions */
  count: number;
  /** Thread ID */
  threadId: number;
  /** Branch prediction for this bundle */
  predictionValid: boolean;
  predictionTaken: boolean;
  predictionTarget: bigint;
  /** Cycle when fetched */
  fetchCycle: number;
}

/**
 * Create an empty fetch bundle.
 */
export function createFetchBundle(): FetchBundle {
  return {
    pc: 0n,
    instructions: new Uint32Array(8),
    count: 0,
    threadId: 0,
    predictionValid: false,
    predictionTaken: false,
    predictionTarget: 0n,
    fetchCycle: -1,
  };
}

/**
 * Decode bundle - group of decoded micro-ops.
 */
export interface DecodeBundle {
  /** Decoded micro-ops (up to 8) */
  uops: MicroOp[];
  /** Number of valid micro-ops */
  count: number;
  /** Thread ID */
  threadId: number;
}

/**
 * Create an empty decode bundle.
 */
export function createDecodeBundle(): DecodeBundle {
  return {
    uops: [],
    count: 0,
    threadId: 0,
  };
}

/**
 * Rename bundle - group of renamed micro-ops ready for dispatch.
 */
export interface RenameBundle {
  /** Renamed micro-ops (up to 8) */
  uops: MicroOp[];
  /** Number of valid micro-ops */
  count: number;
  /** Thread ID */
  threadId: number;
}

/**
 * Create an empty rename bundle.
 */
export function createRenameBundle(): RenameBundle {
  return {
    uops: [],
    count: 0,
    threadId: 0,
  };
}

/**
 * Dispatch bundle - micro-ops being dispatched to issue queue.
 */
export interface DispatchBundle {
  /** Micro-ops to dispatch (up to 10) */
  uops: MicroOp[];
  /** Number of valid micro-ops */
  count: number;
  /** Thread ID */
  threadId: number;
}

/**
 * Create an empty dispatch bundle.
 */
export function createDispatchBundle(): DispatchBundle {
  return {
    uops: [],
    count: 0,
    threadId: 0,
  };
}

/**
 * Issue bundle - micro-ops selected for execution.
 */
export interface IssueBundle {
  /** Micro-ops to issue (up to 10) */
  uops: MicroOp[];
  /** Target execution units */
  execUnits: number[];
  /** Number of valid micro-ops */
  count: number;
}

/**
 * Create an empty issue bundle.
 */
export function createIssueBundle(): IssueBundle {
  return {
    uops: [],
    execUnits: [],
    count: 0,
  };
}

/**
 * Writeback result - result from execution unit.
 */
export interface WritebackResult {
  /** Physical register to write */
  physReg: number;
  /** Result value */
  value: bigint;
  /** ROB index to mark complete */
  robIndex: number;
  /** True if this was a mispredicted branch */
  branchMispredict: boolean;
  /** Correct branch target (if mispredict) */
  correctTarget: bigint;
  /** Exception occurred */
  exception: boolean;
  /** Exception cause */
  exceptionCause: number;
  /** Thread ID */
  threadId: number;
}

/**
 * Create an empty writeback result.
 */
export function createWritebackResult(): WritebackResult {
  return {
    physReg: 0,
    value: 0n,
    robIndex: -1,
    branchMispredict: false,
    correctTarget: 0n,
    exception: false,
    exceptionCause: 0,
    threadId: 0,
  };
}

/**
 * Commit result - instructions being retired.
 */
export interface CommitBundle {
  /** Micro-ops being committed (up to 8) */
  uops: MicroOp[];
  /** Number of committed micro-ops */
  count: number;
  /** Thread ID */
  threadId: number;
  /** Physical registers to free */
  freeRegs: number[];
}

/**
 * Create an empty commit bundle.
 */
export function createCommitBundle(): CommitBundle {
  return {
    uops: [],
    count: 0,
    threadId: 0,
    freeRegs: [],
  };
}

/**
 * Pipeline flush request.
 */
export interface PipelineFlush {
  /** Flush is active */
  active: boolean;
  /** Thread to flush */
  threadId: number;
  /** Flush reason */
  reason: FlushReason;
  /** PC to restart from */
  restartPc: bigint;
  /** ROB index causing flush (-1 if N/A) */
  robIndex: number;
  /** Cycle when flush was initiated */
  flushCycle: number;
}

/**
 * Pipeline flush reasons.
 */
export enum FlushReason {
  /** No flush */
  NONE = 0,
  /** Branch misprediction */
  BRANCH_MISPREDICT = 1,
  /** Memory order violation */
  MEMORY_ORDER = 2,
  /** Exception */
  EXCEPTION = 3,
  /** Interrupt */
  INTERRUPT = 4,
  /** FENCE.I instruction */
  FENCE_I = 5,
  /** CSR write requiring pipeline flush */
  CSR_WRITE = 6,
}

/**
 * Get flush reason name for display.
 */
export function getFlushReasonName(reason: FlushReason): string {
  const names: Record<FlushReason, string> = {
    [FlushReason.NONE]: 'None',
    [FlushReason.BRANCH_MISPREDICT]: 'Branch Mispredict',
    [FlushReason.MEMORY_ORDER]: 'Memory Order',
    [FlushReason.EXCEPTION]: 'Exception',
    [FlushReason.INTERRUPT]: 'Interrupt',
    [FlushReason.FENCE_I]: 'FENCE.I',
    [FlushReason.CSR_WRITE]: 'CSR Write',
  };
  return names[reason];
}

/**
 * Create an inactive flush request.
 */
export function createPipelineFlush(): PipelineFlush {
  return {
    active: false,
    threadId: 0,
    reason: FlushReason.NONE,
    restartPc: 0n,
    robIndex: -1,
    flushCycle: -1,
  };
}

/**
 * Pipeline state for a single thread.
 */
export interface ThreadPipelineState {
  /** Thread ID */
  threadId: number;
  /** Current fetch PC */
  fetchPc: bigint;
  /** Fetch is active (not stalled) */
  fetchActive: boolean;
  /** Current stall reason */
  stallReason: StallReason;
  /** Number of in-flight micro-ops */
  inFlightCount: number;
  /** Pending flush */
  pendingFlush: PipelineFlush;
}

/**
 * Create initial thread pipeline state.
 */
export function createThreadPipelineState(threadId: number, startPc: bigint): ThreadPipelineState {
  return {
    threadId,
    fetchPc: startPc,
    fetchActive: true,
    stallReason: StallReason.NONE,
    inFlightCount: 0,
    pendingFlush: createPipelineFlush(),
  };
}

/**
 * Complete pipeline state for visualization.
 */
export interface PipelineState {
  /** Current cycle */
  cycle: number;
  /** Per-thread state */
  threads: [ThreadPipelineState, ThreadPipelineState];
  /** Contents of each pipeline stage (for visualization) */
  stageContents: Map<PipelineStage, MicroOp[]>;
  /** Global stall */
  globalStall: boolean;
  /** Global stall reason */
  globalStallReason: StallReason;
}

/**
 * Create initial pipeline state.
 */
export function createPipelineState(): PipelineState {
  return {
    cycle: 0,
    threads: [
      createThreadPipelineState(0, 0n),
      createThreadPipelineState(1, 0n),
    ],
    stageContents: new Map(),
    globalStall: false,
    globalStallReason: StallReason.NONE,
  };
}
