// ABOUTME: Micro-op (uop) format definition for the out-of-order pipeline per spec Section 4.
// ABOUTME: Defines decoded micro-operations with source/dest registers, immediates, and execution metadata.

import type { InstructionCategory } from '@/riscv/isa/instructions';

/**
 * Execution unit types in the backend per spec Section 4.4.
 */
export enum ExecutionUnit {
  /** Simple ALU - add, sub, logic, shift, compare (1 cycle) */
  SIMPLE_ALU = 0,
  /** Complex ALU - multiply, clz, popc (3-4 cycles) */
  COMPLEX_ALU = 1,
  /** Crypto ALU - AES, SHA, SM3/SM4 (3-6 cycles) */
  CRYPTO_ALU = 2,
  /** FPU FMAC - FP add, mul, fma (4 cycles) */
  FPU_FMAC = 3,
  /** FPU DIV - FP div, sqrt, convert (12-24 cycles) */
  FPU_DIV = 4,
  /** Load AGU - address generation, TLB lookup (1 cycle) */
  LOAD_AGU = 5,
  /** Store AGU - address generation, TLB lookup (1 cycle) */
  STORE_AGU = 6,
  /** Branch unit - branch resolution, redirect (1 cycle) */
  BRANCH = 7,
  /** Vector ALU - vector int arithmetic (4 cycles) */
  VECTOR_ALU = 8,
  /** Vector FMA - vector FP, reductions (6 cycles) */
  VECTOR_FMA = 9,
  /** No execution unit needed (e.g., NOP, fence) */
  NONE = 10,
}

/**
 * Number of execution units per type (per spec Section 4.4).
 */
export const EXECUTION_UNIT_COUNTS: Record<ExecutionUnit, number> = {
  [ExecutionUnit.SIMPLE_ALU]: 3,
  [ExecutionUnit.COMPLEX_ALU]: 2,
  [ExecutionUnit.CRYPTO_ALU]: 1,
  [ExecutionUnit.FPU_FMAC]: 1,
  [ExecutionUnit.FPU_DIV]: 1,
  [ExecutionUnit.LOAD_AGU]: 2,
  [ExecutionUnit.STORE_AGU]: 1,
  [ExecutionUnit.BRANCH]: 2,
  [ExecutionUnit.VECTOR_ALU]: 1,
  [ExecutionUnit.VECTOR_FMA]: 1,
  [ExecutionUnit.NONE]: 0,
};

/**
 * Execution latencies per unit type (in cycles).
 */
export const EXECUTION_LATENCIES: Record<ExecutionUnit, number> = {
  [ExecutionUnit.SIMPLE_ALU]: 1,
  [ExecutionUnit.COMPLEX_ALU]: 3,  // 3-4 cycles
  [ExecutionUnit.CRYPTO_ALU]: 4,   // 3-6 cycles (average)
  [ExecutionUnit.FPU_FMAC]: 4,
  [ExecutionUnit.FPU_DIV]: 18,     // 12-24 cycles (average)
  [ExecutionUnit.LOAD_AGU]: 1,     // Plus cache latency
  [ExecutionUnit.STORE_AGU]: 1,
  [ExecutionUnit.BRANCH]: 1,
  [ExecutionUnit.VECTOR_ALU]: 4,
  [ExecutionUnit.VECTOR_FMA]: 6,
  [ExecutionUnit.NONE]: 0,
};

/**
 * Register file type for source/destination operands.
 */
export enum RegisterFile {
  /** Integer register file (x0-x31 arch, 384 physical) */
  INTEGER = 0,
  /** Floating-point register file (f0-f31 arch, 256 physical) */
  FP = 1,
  /** Vector register file (v0-v31 arch, 128 physical) */
  VECTOR = 2,
  /** No register (immediate-only or no operand) */
  NONE = 3,
}

/**
 * Physical register file sizes per spec Section 3.2.2.
 */
export const PHYSICAL_REGISTER_COUNTS: Record<RegisterFile, number> = {
  [RegisterFile.INTEGER]: 384,
  [RegisterFile.FP]: 256,
  [RegisterFile.VECTOR]: 128,
  [RegisterFile.NONE]: 0,
};

/**
 * Bits needed to address each physical register file.
 */
export const PHYSICAL_REGISTER_BITS: Record<RegisterFile, number> = {
  [RegisterFile.INTEGER]: 9,   // ceil(log2(384))
  [RegisterFile.FP]: 8,        // ceil(log2(256))
  [RegisterFile.VECTOR]: 7,    // ceil(log2(128))
  [RegisterFile.NONE]: 0,
};

/**
 * Micro-op flags for special handling.
 */
export enum UopFlags {
  NONE = 0,
  /** Micro-op is a memory operation */
  MEMORY = 1 << 0,
  /** Micro-op is a load */
  LOAD = 1 << 1,
  /** Micro-op is a store */
  STORE = 1 << 2,
  /** Micro-op is a branch */
  BRANCH = 1 << 3,
  /** Micro-op is a conditional branch */
  CONDITIONAL = 1 << 4,
  /** Micro-op is an indirect branch (jalr) */
  INDIRECT = 1 << 5,
  /** Micro-op is a call (jal/jalr to ra) */
  CALL = 1 << 6,
  /** Micro-op is a return (jalr from ra) */
  RETURN = 1 << 7,
  /** Micro-op uses floating-point */
  FP_OP = 1 << 8,
  /** Micro-op is a vector operation */
  VECTOR_OP = 1 << 9,
  /** Micro-op is a CSR access */
  CSR = 1 << 10,
  /** Micro-op is an atomic operation */
  ATOMIC = 1 << 11,
  /** Micro-op is a fence */
  FENCE = 1 << 12,
  /** Micro-op causes serialization */
  SERIALIZE = 1 << 13,
  /** Micro-op reads from rs3 (FMA operations) */
  USES_RS3 = 1 << 14,
  /** Micro-op is speculative (not yet committed) */
  SPECULATIVE = 1 << 15,
}

/**
 * Micro-op opcode categories for dispatch routing.
 */
export enum UopCategory {
  /** Integer ALU operations */
  INT_ALU = 0,
  /** Integer multiply/divide */
  INT_MULDIV = 1,
  /** Memory load */
  LOAD = 2,
  /** Memory store */
  STORE = 3,
  /** Branch */
  BRANCH = 4,
  /** Floating-point arithmetic */
  FP_ALU = 5,
  /** Floating-point multiply-add */
  FP_FMA = 6,
  /** Floating-point divide/sqrt */
  FP_DIV = 7,
  /** Vector integer */
  VECTOR_INT = 8,
  /** Vector floating-point */
  VECTOR_FP = 9,
  /** Vector memory */
  VECTOR_MEM = 10,
  /** System/CSR */
  SYSTEM = 11,
  /** Crypto operations */
  CRYPTO = 12,
}

/**
 * Source operand specification in a micro-op.
 */
export interface UopSource {
  /** Register file this operand comes from */
  regFile: RegisterFile;
  /** Architectural register number (0-31) */
  archReg: number;
  /** Physical register number (assigned during rename) */
  physReg: number;
  /** True if this operand is ready (value available) */
  ready: boolean;
}

/**
 * Destination operand specification in a micro-op.
 */
export interface UopDest {
  /** Register file this operand writes to */
  regFile: RegisterFile;
  /** Architectural register number (0-31) */
  archReg: number;
  /** Physical register number (assigned during rename) */
  physReg: number;
  /** Previous physical register mapping (for freeing on commit) */
  prevPhysReg: number;
}

/**
 * Complete micro-op definition for the out-of-order pipeline.
 *
 * A micro-op represents a single operation that flows through the
 * backend pipeline. Complex instructions may decode into multiple
 * micro-ops.
 */
export interface MicroOp {
  /** Unique identifier for this micro-op within the pipeline */
  id: number;

  /** Original instruction PC */
  pc: bigint;

  /** Decoded opcode (internal encoding for execution unit) */
  opcode: number;

  /** Original instruction category (for stats/debugging) */
  category: InstructionCategory;

  /** Micro-op category for dispatch routing */
  uopCategory: UopCategory;

  /** Target execution unit */
  execUnit: ExecutionUnit;

  /** Execution latency in cycles */
  latency: number;

  /** Source operand 1 (rs1) */
  rs1: UopSource;

  /** Source operand 2 (rs2) */
  rs2: UopSource;

  /** Source operand 3 (rs3, for FMA operations) */
  rs3: UopSource;

  /** Destination operand (rd) */
  rd: UopDest;

  /** Immediate value (sign-extended to 64 bits) */
  immediate: bigint;

  /** Micro-op flags for special handling */
  flags: UopFlags;

  /** Reorder Buffer index (assigned during dispatch) */
  robIndex: number;

  /** Issue Queue index (assigned during dispatch) */
  iqIndex: number;

  /** Load Queue index (for loads only) */
  lqIndex: number;

  /** Store Queue index (for stores only) */
  sqIndex: number;

  /** Hardware thread ID (0 or 1 for 2-way SMT) */
  threadId: number;

  /** Branch prediction (for branches only) */
  branchPrediction: BranchPrediction | null;

  /** Memory access size in bytes (for loads/stores) */
  memSize: number;

  /** Memory access is signed (sign-extend result) */
  memSigned: boolean;

  /** Cycle when this micro-op was fetched */
  fetchCycle: number;

  /** Cycle when this micro-op was decoded */
  decodeCycle: number;

  /** Cycle when this micro-op was renamed */
  renameCycle: number;

  /** Cycle when this micro-op was dispatched */
  dispatchCycle: number;

  /** Cycle when this micro-op was issued */
  issueCycle: number;

  /** Cycle when this micro-op completed execution */
  completeCycle: number;

  /** Cycle when this micro-op was committed */
  commitCycle: number;
}

/**
 * Branch prediction information attached to branch micro-ops.
 */
export interface BranchPrediction {
  /** Predicted taken/not-taken */
  taken: boolean;

  /** Predicted target address */
  target: bigint;

  /** Prediction confidence (0-255) */
  confidence: number;

  /** Which predictor component made the prediction */
  predictor: BranchPredictorType;

  /** Global history at prediction time (for recovery) */
  globalHistory: bigint;

  /** Perceptron sum (for perceptron predictor) */
  perceptronSum: number;

  /** TAGE provider component index */
  tageProvider: number;

  /** TAGE alternate prediction */
  tageAlt: boolean;
}

/**
 * Branch predictor component types.
 */
export enum BranchPredictorType {
  /** Bimodal base predictor */
  BIMODAL = 0,
  /** TAGE tagged table hit */
  TAGE = 1,
  /** Perceptron predictor */
  PERCEPTRON = 2,
  /** Loop predictor */
  LOOP = 3,
  /** Statistical corrector */
  CORRECTOR = 4,
  /** Indirect branch predictor (ITTAGE) */
  INDIRECT = 5,
  /** Return address stack */
  RAS = 6,
}

/**
 * Micro-op in the issue queue waiting for operands.
 */
export interface IssueQueueUop extends MicroOp {
  /** True if rs1 operand is ready */
  rs1Ready: boolean;
  /** True if rs2 operand is ready */
  rs2Ready: boolean;
  /** True if rs3 operand is ready */
  rs3Ready: boolean;
  /** Age for priority selection (lower = older = higher priority) */
  age: number;
}

/**
 * Create an empty source operand (no register).
 */
export function createEmptySource(): UopSource {
  return {
    regFile: RegisterFile.NONE,
    archReg: 0,
    physReg: 0,
    ready: true,
  };
}

/**
 * Create a source operand referencing an integer register.
 */
export function createIntegerSource(archReg: number): UopSource {
  return {
    regFile: RegisterFile.INTEGER,
    archReg,
    physReg: 0,  // Assigned during rename
    ready: false,
  };
}

/**
 * Create a source operand referencing an FP register.
 */
export function createFPSource(archReg: number): UopSource {
  return {
    regFile: RegisterFile.FP,
    archReg,
    physReg: 0,
    ready: false,
  };
}

/**
 * Create a source operand referencing a vector register.
 */
export function createVectorSource(archReg: number): UopSource {
  return {
    regFile: RegisterFile.VECTOR,
    archReg,
    physReg: 0,
    ready: false,
  };
}

/**
 * Create an empty destination (no writeback).
 */
export function createEmptyDest(): UopDest {
  return {
    regFile: RegisterFile.NONE,
    archReg: 0,
    physReg: 0,
    prevPhysReg: 0,
  };
}

/**
 * Create a destination referencing an integer register.
 */
export function createIntegerDest(archReg: number): UopDest {
  return {
    regFile: RegisterFile.INTEGER,
    archReg,
    physReg: 0,      // Assigned during rename
    prevPhysReg: 0,  // Previous mapping recorded during rename
  };
}

/**
 * Create a destination referencing an FP register.
 */
export function createFPDest(archReg: number): UopDest {
  return {
    regFile: RegisterFile.FP,
    archReg,
    physReg: 0,
    prevPhysReg: 0,
  };
}

/**
 * Create a destination referencing a vector register.
 */
export function createVectorDest(archReg: number): UopDest {
  return {
    regFile: RegisterFile.VECTOR,
    archReg,
    physReg: 0,
    prevPhysReg: 0,
  };
}

/**
 * Create an empty/default micro-op.
 */
export function createMicroOp(): MicroOp {
  return {
    id: 0,
    pc: 0n,
    opcode: 0,
    category: 'RV64I',
    uopCategory: UopCategory.INT_ALU,
    execUnit: ExecutionUnit.SIMPLE_ALU,
    latency: 1,
    rs1: createEmptySource(),
    rs2: createEmptySource(),
    rs3: createEmptySource(),
    rd: createEmptyDest(),
    immediate: 0n,
    flags: UopFlags.NONE,
    robIndex: -1,
    iqIndex: -1,
    lqIndex: -1,
    sqIndex: -1,
    threadId: 0,
    branchPrediction: null,
    memSize: 0,
    memSigned: false,
    fetchCycle: -1,
    decodeCycle: -1,
    renameCycle: -1,
    dispatchCycle: -1,
    issueCycle: -1,
    completeCycle: -1,
    commitCycle: -1,
  };
}

/**
 * Check if a micro-op is a memory operation.
 */
export function isMemoryOp(uop: MicroOp): boolean {
  return (uop.flags & UopFlags.MEMORY) !== 0;
}

/**
 * Check if a micro-op is a load.
 */
export function isLoad(uop: MicroOp): boolean {
  return (uop.flags & UopFlags.LOAD) !== 0;
}

/**
 * Check if a micro-op is a store.
 */
export function isStore(uop: MicroOp): boolean {
  return (uop.flags & UopFlags.STORE) !== 0;
}

/**
 * Check if a micro-op is a branch.
 */
export function isBranch(uop: MicroOp): boolean {
  return (uop.flags & UopFlags.BRANCH) !== 0;
}

/**
 * Check if a micro-op uses rs3 (FMA operations).
 */
export function usesRs3(uop: MicroOp): boolean {
  return (uop.flags & UopFlags.USES_RS3) !== 0;
}

/**
 * Get execution unit name for display.
 */
export function getExecutionUnitName(unit: ExecutionUnit): string {
  const names: Record<ExecutionUnit, string> = {
    [ExecutionUnit.SIMPLE_ALU]: 'Simple ALU',
    [ExecutionUnit.COMPLEX_ALU]: 'Complex ALU',
    [ExecutionUnit.CRYPTO_ALU]: 'Crypto ALU',
    [ExecutionUnit.FPU_FMAC]: 'FPU FMAC',
    [ExecutionUnit.FPU_DIV]: 'FPU DIV',
    [ExecutionUnit.LOAD_AGU]: 'Load AGU',
    [ExecutionUnit.STORE_AGU]: 'Store AGU',
    [ExecutionUnit.BRANCH]: 'Branch',
    [ExecutionUnit.VECTOR_ALU]: 'Vector ALU',
    [ExecutionUnit.VECTOR_FMA]: 'Vector FMA',
    [ExecutionUnit.NONE]: 'None',
  };
  return names[unit];
}

/**
 * Get micro-op category name for display.
 */
export function getUopCategoryName(category: UopCategory): string {
  const names: Record<UopCategory, string> = {
    [UopCategory.INT_ALU]: 'Integer ALU',
    [UopCategory.INT_MULDIV]: 'Integer Mul/Div',
    [UopCategory.LOAD]: 'Load',
    [UopCategory.STORE]: 'Store',
    [UopCategory.BRANCH]: 'Branch',
    [UopCategory.FP_ALU]: 'FP ALU',
    [UopCategory.FP_FMA]: 'FP FMA',
    [UopCategory.FP_DIV]: 'FP Div',
    [UopCategory.VECTOR_INT]: 'Vector Int',
    [UopCategory.VECTOR_FP]: 'Vector FP',
    [UopCategory.VECTOR_MEM]: 'Vector Memory',
    [UopCategory.SYSTEM]: 'System',
    [UopCategory.CRYPTO]: 'Crypto',
  };
  return names[category];
}
