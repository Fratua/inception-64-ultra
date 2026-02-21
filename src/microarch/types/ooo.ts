// ABOUTME: Out-of-order execution structure types per spec Section 4.
// ABOUTME: Defines ROB (256 entries), Issue Queue (80 entries), Load Queue (72), Store Queue (56).

import { type MicroOp, RegisterFile, type UopCategory, ExecutionUnit } from './uop';

/**
 * Out-of-order structure sizes per spec Section 4.1.
 */
export const OOO_STRUCTURE_SIZES = {
  /** Reorder Buffer entries */
  ROB_ENTRIES: 256,
  /** Issue Queue entries */
  IQ_ENTRIES: 80,
  /** Load Queue entries */
  LQ_ENTRIES: 72,
  /** Store Queue entries */
  SQ_ENTRIES: 56,
  /** ROB entries per thread (static partitioning for SMT) */
  ROB_PER_THREAD: 128,
  /** Min LQ entries per thread (dynamic partitioning) */
  LQ_MIN_PER_THREAD: 36,
  /** Min SQ entries per thread (dynamic partitioning) */
  SQ_MIN_PER_THREAD: 28,
} as const;

/**
 * ROB index bits needed.
 */
export const ROB_INDEX_BITS = 8;  // ceil(log2(256))

/**
 * Issue Queue index bits needed.
 */
export const IQ_INDEX_BITS = 7;  // ceil(log2(80))

/**
 * Load Queue index bits needed.
 */
export const LQ_INDEX_BITS = 7;  // ceil(log2(72))

/**
 * Store Queue index bits needed.
 */
export const SQ_INDEX_BITS = 6;  // ceil(log2(56))

// ============================================================================
// Reorder Buffer (ROB)
// ============================================================================

/**
 * ROB entry state.
 */
export enum ROBEntryState {
  /** Entry is free/invalid */
  INVALID = 0,
  /** Entry is dispatched, waiting for execution */
  DISPATCHED = 1,
  /** Entry is executing */
  EXECUTING = 2,
  /** Entry completed execution, waiting for commit */
  COMPLETED = 3,
  /** Entry caused an exception */
  EXCEPTION = 4,
}

/**
 * Reorder Buffer entry per spec Section 4.
 * The ROB tracks all in-flight instructions for in-order commit.
 */
export interface ROBEntry {
  /** Entry index (0-255) */
  index: number;

  /** Entry state */
  state: ROBEntryState;

  /** Original instruction PC */
  pc: bigint;

  /** Micro-op opcode for debugging */
  opcode: number;

  /** Instruction category */
  category: UopCategory;

  /** Destination register file */
  destRegFile: RegisterFile;

  /** Destination architectural register */
  destArchReg: number;

  /** Destination physical register */
  destPhysReg: number;

  /** Previous physical register mapping (to free on commit) */
  prevPhysReg: number;

  /** Thread ID */
  threadId: number;

  /** Load Queue index (-1 if not a load) */
  lqIndex: number;

  /** Store Queue index (-1 if not a store) */
  sqIndex: number;

  /** Branch prediction was made */
  branchPredicted: boolean;

  /** Branch prediction (taken/not taken) */
  branchPrediction: boolean;

  /** Branch target prediction */
  branchTarget: bigint;

  /** Actual branch outcome (set after execution) */
  branchActual: boolean;

  /** Actual branch target */
  branchActualTarget: bigint;

  /** Branch was mispredicted */
  branchMispredict: boolean;

  /** Exception occurred */
  exception: boolean;

  /** Exception cause code */
  exceptionCause: number;

  /** Exception value (e.g., faulting address) */
  exceptionValue: bigint;

  /** Result value (for debugging/visualization) */
  resultValue: bigint;

  /** Cycle when dispatched */
  dispatchCycle: number;

  /** Cycle when completed */
  completeCycle: number;
}

/**
 * Create an invalid/empty ROB entry.
 */
export function createROBEntry(index: number): ROBEntry {
  return {
    index,
    state: ROBEntryState.INVALID,
    pc: 0n,
    opcode: 0,
    category: 0 as UopCategory,
    destRegFile: RegisterFile.NONE,
    destArchReg: 0,
    destPhysReg: 0,
    prevPhysReg: 0,
    threadId: 0,
    lqIndex: -1,
    sqIndex: -1,
    branchPredicted: false,
    branchPrediction: false,
    branchTarget: 0n,
    branchActual: false,
    branchActualTarget: 0n,
    branchMispredict: false,
    exception: false,
    exceptionCause: 0,
    exceptionValue: 0n,
    resultValue: 0n,
    dispatchCycle: -1,
    completeCycle: -1,
  };
}

/**
 * Reorder Buffer state.
 */
export interface ROBState {
  /** All ROB entries */
  entries: ROBEntry[];

  /** Head pointer (next to commit) for thread 0 */
  head0: number;

  /** Tail pointer (next to allocate) for thread 0 */
  tail0: number;

  /** Head pointer for thread 1 */
  head1: number;

  /** Tail pointer for thread 1 */
  tail1: number;

  /** Number of entries used by thread 0 */
  count0: number;

  /** Number of entries used by thread 1 */
  count1: number;
}

/**
 * Create initial ROB state.
 * Thread 0 uses entries 0-127, Thread 1 uses entries 128-255.
 */
export function createROBState(): ROBState {
  const entries: ROBEntry[] = [];
  for (let i = 0; i < OOO_STRUCTURE_SIZES.ROB_ENTRIES; i++) {
    entries.push(createROBEntry(i));
  }
  return {
    entries,
    head0: 0,
    tail0: 0,
    head1: 128,
    tail1: 128,
    count0: 0,
    count1: 0,
  };
}

/**
 * Check if ROB has space for thread.
 */
export function robHasSpace(state: ROBState, threadId: number, count: number): boolean {
  const maxPerThread = OOO_STRUCTURE_SIZES.ROB_PER_THREAD;
  const used = threadId === 0 ? state.count0 : state.count1;
  return used + count <= maxPerThread;
}

/**
 * Check if ROB is full for thread.
 */
export function robIsFull(state: ROBState, threadId: number): boolean {
  return !robHasSpace(state, threadId, 1);
}

// ============================================================================
// Issue Queue
// ============================================================================

/**
 * Issue Queue entry state.
 */
export enum IQEntryState {
  /** Entry is free/invalid */
  INVALID = 0,
  /** Entry is waiting for operands */
  WAITING = 1,
  /** Entry is ready to issue */
  READY = 2,
  /** Entry has been issued */
  ISSUED = 3,
}

/**
 * Issue Queue entry per spec Section 4.
 * Holds micro-ops waiting for operands before issue.
 */
export interface IQEntry {
  /** Entry index (0-79) */
  index: number;

  /** Entry state */
  state: IQEntryState;

  /** ROB index of this micro-op */
  robIndex: number;

  /** Thread ID */
  threadId: number;

  /** Target execution unit */
  execUnit: ExecutionUnit;

  /** Micro-op category for scheduling */
  category: UopCategory;

  /** Source 1 physical register */
  rs1PhysReg: number;

  /** Source 1 ready */
  rs1Ready: boolean;

  /** Source 2 physical register */
  rs2PhysReg: number;

  /** Source 2 ready */
  rs2Ready: boolean;

  /** Source 3 physical register (for FMA) */
  rs3PhysReg: number;

  /** Source 3 ready */
  rs3Ready: boolean;

  /** Destination physical register */
  destPhysReg: number;

  /** Immediate value */
  immediate: bigint;

  /** Age for priority selection (lower = older = higher priority) */
  age: number;

  /** PC for debugging */
  pc: bigint;

  /** Opcode for execution */
  opcode: number;

  /** Cycle when inserted */
  insertCycle: number;
}

/**
 * Create an invalid/empty IQ entry.
 */
export function createIQEntry(index: number): IQEntry {
  return {
    index,
    state: IQEntryState.INVALID,
    robIndex: -1,
    threadId: 0,
    execUnit: ExecutionUnit.NONE,
    category: 0 as UopCategory,
    rs1PhysReg: 0,
    rs1Ready: true,
    rs2PhysReg: 0,
    rs2Ready: true,
    rs3PhysReg: 0,
    rs3Ready: true,
    destPhysReg: 0,
    immediate: 0n,
    age: 0,
    pc: 0n,
    opcode: 0,
    insertCycle: -1,
  };
}

/**
 * Check if an IQ entry is ready to issue.
 */
export function iqEntryIsReady(entry: IQEntry): boolean {
  return entry.state === IQEntryState.WAITING &&
         entry.rs1Ready && entry.rs2Ready && entry.rs3Ready;
}

/**
 * Issue Queue state.
 */
export interface IQState {
  /** All IQ entries */
  entries: IQEntry[];

  /** Number of valid entries */
  count: number;

  /** Age counter for priority ordering */
  ageCounter: number;

  /** Free list of available entry indices */
  freeList: number[];
}

/**
 * Create initial IQ state.
 */
export function createIQState(): IQState {
  const entries: IQEntry[] = [];
  const freeList: number[] = [];
  for (let i = 0; i < OOO_STRUCTURE_SIZES.IQ_ENTRIES; i++) {
    entries.push(createIQEntry(i));
    freeList.push(i);
  }
  return {
    entries,
    count: 0,
    ageCounter: 0,
    freeList,
  };
}

/**
 * Check if IQ has space.
 */
export function iqHasSpace(state: IQState, count: number): boolean {
  return state.freeList.length >= count;
}

// ============================================================================
// Load Queue
// ============================================================================

/**
 * Load Queue entry state.
 */
export enum LQEntryState {
  /** Entry is free/invalid */
  INVALID = 0,
  /** Address not yet computed */
  WAITING_ADDR = 1,
  /** Address computed, waiting for cache access */
  WAITING_DATA = 2,
  /** Data received, waiting for commit */
  COMPLETED = 3,
  /** Memory order violation detected */
  VIOLATION = 4,
}

/**
 * Load Queue entry per spec Section 5.4.
 * Tracks in-flight loads for memory ordering.
 */
export interface LQEntry {
  /** Entry index (0-71) */
  index: number;

  /** Entry state */
  state: LQEntryState;

  /** ROB index */
  robIndex: number;

  /** Thread ID */
  threadId: number;

  /** Physical address (valid when state >= WAITING_DATA) */
  address: bigint;

  /** Address is valid */
  addressValid: boolean;

  /** Data size in bytes (1, 2, 4, 8) */
  size: number;

  /** Sign extend result */
  signExtend: boolean;

  /** Store Queue tail at dispatch (for ordering checks) */
  sqTail: number;

  /** Load forwarded from store buffer */
  forwarded: boolean;

  /** Store queue index that forwarded data (-1 if not forwarded) */
  forwardSqIndex: number;

  /** Loaded data value */
  data: bigint;

  /** Destination physical register */
  destPhysReg: number;

  /** Cycle when address was computed */
  addrCycle: number;

  /** Cycle when data was received */
  dataCycle: number;
}

/**
 * Create an invalid/empty LQ entry.
 */
export function createLQEntry(index: number): LQEntry {
  return {
    index,
    state: LQEntryState.INVALID,
    robIndex: -1,
    threadId: 0,
    address: 0n,
    addressValid: false,
    size: 0,
    signExtend: false,
    sqTail: -1,
    forwarded: false,
    forwardSqIndex: -1,
    data: 0n,
    destPhysReg: 0,
    addrCycle: -1,
    dataCycle: -1,
  };
}

/**
 * Load Queue state.
 */
export interface LQState {
  /** All LQ entries */
  entries: LQEntry[];

  /** Head pointer (oldest load) for thread 0 */
  head0: number;

  /** Tail pointer (next to allocate) for thread 0 */
  tail0: number;

  /** Head pointer for thread 1 */
  head1: number;

  /** Tail pointer for thread 1 */
  tail1: number;

  /** Count for thread 0 */
  count0: number;

  /** Count for thread 1 */
  count1: number;
}

/**
 * Create initial LQ state.
 */
export function createLQState(): LQState {
  const entries: LQEntry[] = [];
  for (let i = 0; i < OOO_STRUCTURE_SIZES.LQ_ENTRIES; i++) {
    entries.push(createLQEntry(i));
  }
  return {
    entries,
    head0: 0,
    tail0: 0,
    head1: 36,  // Dynamic partitioning starts at half
    tail1: 36,
    count0: 0,
    count1: 0,
  };
}

/**
 * Check if LQ has space for thread.
 */
export function lqHasSpace(state: LQState, threadId: number, count: number): boolean {
  // Dynamic partitioning: each thread gets minimum allocation,
  // remaining entries are shared competitively
  const minPerThread = OOO_STRUCTURE_SIZES.LQ_MIN_PER_THREAD;
  const totalUsed = state.count0 + state.count1;
  const myUsed = threadId === 0 ? state.count0 : state.count1;
  const otherUsed = threadId === 0 ? state.count1 : state.count0;

  // Can allocate if: our count stays within limit AND total doesn't exceed max
  if (totalUsed + count > OOO_STRUCTURE_SIZES.LQ_ENTRIES) {
    return false;
  }

  // Ensure other thread keeps minimum
  const availableForMe = OOO_STRUCTURE_SIZES.LQ_ENTRIES - Math.max(otherUsed, minPerThread);
  return myUsed + count <= availableForMe;
}

// ============================================================================
// Store Queue
// ============================================================================

/**
 * Store Queue entry state.
 */
export enum SQEntryState {
  /** Entry is free/invalid */
  INVALID = 0,
  /** Address not yet computed */
  WAITING_ADDR = 1,
  /** Address computed, waiting for data */
  WAITING_DATA = 2,
  /** Ready to commit (has address and data) */
  READY = 3,
  /** Committed to cache */
  COMMITTED = 4,
}

/**
 * Store Queue entry per spec Section 5.4.
 * Tracks in-flight stores for memory ordering and forwarding.
 */
export interface SQEntry {
  /** Entry index (0-55) */
  index: number;

  /** Entry state */
  state: SQEntryState;

  /** ROB index */
  robIndex: number;

  /** Thread ID */
  threadId: number;

  /** Physical address */
  address: bigint;

  /** Address is valid */
  addressValid: boolean;

  /** Data to store */
  data: bigint;

  /** Data is valid */
  dataValid: boolean;

  /** Data size in bytes (1, 2, 4, 8) */
  size: number;

  /** Byte enable mask */
  byteMask: number;

  /** Source physical register for data */
  srcPhysReg: number;

  /** Cycle when address was computed */
  addrCycle: number;

  /** Cycle when data was written */
  dataCycle: number;

  /** Cycle when committed to cache */
  commitCycle: number;
}

/**
 * Create an invalid/empty SQ entry.
 */
export function createSQEntry(index: number): SQEntry {
  return {
    index,
    state: SQEntryState.INVALID,
    robIndex: -1,
    threadId: 0,
    address: 0n,
    addressValid: false,
    data: 0n,
    dataValid: false,
    size: 0,
    byteMask: 0,
    srcPhysReg: 0,
    addrCycle: -1,
    dataCycle: -1,
    commitCycle: -1,
  };
}

/**
 * Store Queue state.
 */
export interface SQState {
  /** All SQ entries */
  entries: SQEntry[];

  /** Head pointer (oldest store) for thread 0 */
  head0: number;

  /** Tail pointer (next to allocate) for thread 0 */
  tail0: number;

  /** Head pointer for thread 1 */
  head1: number;

  /** Tail pointer for thread 1 */
  tail1: number;

  /** Count for thread 0 */
  count0: number;

  /** Count for thread 1 */
  count1: number;

  /** Commit head for thread 0 (stores committed but not yet drained) */
  commitHead0: number;

  /** Commit head for thread 1 */
  commitHead1: number;
}

/**
 * Create initial SQ state.
 */
export function createSQState(): SQState {
  const entries: SQEntry[] = [];
  for (let i = 0; i < OOO_STRUCTURE_SIZES.SQ_ENTRIES; i++) {
    entries.push(createSQEntry(i));
  }
  return {
    entries,
    head0: 0,
    tail0: 0,
    head1: 28,  // Dynamic partitioning starts at half
    tail1: 28,
    count0: 0,
    count1: 0,
    commitHead0: 0,
    commitHead1: 28,
  };
}

/**
 * Check if SQ has space for thread.
 */
export function sqHasSpace(state: SQState, threadId: number, count: number): boolean {
  const minPerThread = OOO_STRUCTURE_SIZES.SQ_MIN_PER_THREAD;
  const totalUsed = state.count0 + state.count1;
  const myUsed = threadId === 0 ? state.count0 : state.count1;
  const otherUsed = threadId === 0 ? state.count1 : state.count0;

  if (totalUsed + count > OOO_STRUCTURE_SIZES.SQ_ENTRIES) {
    return false;
  }

  const availableForMe = OOO_STRUCTURE_SIZES.SQ_ENTRIES - Math.max(otherUsed, minPerThread);
  return myUsed + count <= availableForMe;
}

// ============================================================================
// Register Alias Table (RAT)
// ============================================================================

/**
 * RAT mapping entry.
 */
export interface RATMapping {
  /** Physical register number */
  physReg: number;
  /** Valid mapping exists */
  valid: boolean;
}

/**
 * Register Alias Table state per register file.
 */
export interface RATState {
  /** Speculative mappings (arch reg -> phys reg) */
  speculative: RATMapping[];

  /** Committed mappings (arch reg -> phys reg) */
  committed: RATMapping[];

  /** Register file this RAT is for */
  regFile: RegisterFile;
}

/**
 * Create initial RAT state for a register file.
 */
export function createRATState(regFile: RegisterFile, archRegCount: number): RATState {
  const speculative: RATMapping[] = [];
  const committed: RATMapping[] = [];

  for (let i = 0; i < archRegCount; i++) {
    // Initially, arch reg i maps to phys reg i
    speculative.push({ physReg: i, valid: true });
    committed.push({ physReg: i, valid: true });
  }

  return {
    speculative,
    committed,
    regFile,
  };
}

// ============================================================================
// Physical Register Free List
// ============================================================================

/**
 * Free list state for a register file.
 */
export interface FreeListState {
  /** Circular buffer of free physical register indices */
  buffer: number[];

  /** Head pointer (next to allocate) */
  head: number;

  /** Tail pointer (next free spot) */
  tail: number;

  /** Number of free registers */
  count: number;

  /** Register file this free list is for */
  regFile: RegisterFile;

  /** Total physical registers */
  totalRegs: number;
}

/**
 * Create initial free list state.
 * Initially, registers 0 to archRegCount-1 are allocated (for initial RAT),
 * remaining registers are free.
 */
export function createFreeListState(
  regFile: RegisterFile,
  totalPhysRegs: number,
  archRegCount: number
): FreeListState {
  const buffer: number[] = [];

  // Add free registers (those not initially mapped)
  for (let i = archRegCount; i < totalPhysRegs; i++) {
    buffer.push(i);
  }

  return {
    buffer,
    head: 0,
    tail: buffer.length,
    count: buffer.length,
    regFile,
    totalRegs: totalPhysRegs,
  };
}

/**
 * Check if free list has available registers.
 */
export function freeListHasRegs(state: FreeListState, count: number): boolean {
  return state.count >= count;
}

/**
 * Allocate a register from free list.
 */
export function freeListAllocate(state: FreeListState): number {
  if (state.count === 0) {
    throw new Error('Free list is empty');
  }
  const reg = state.buffer[state.head];
  if (reg === undefined) {
    throw new Error('Invalid free list state');
  }
  state.head = (state.head + 1) % state.buffer.length;
  state.count--;
  return reg;
}

/**
 * Free a register back to the free list.
 */
export function freeListFree(state: FreeListState, reg: number): void {
  state.buffer[state.tail] = reg;
  state.tail = (state.tail + 1) % state.buffer.length;
  state.count++;
}

// ============================================================================
// Wakeup Network
// ============================================================================

/**
 * Wakeup broadcast from writeback stage.
 */
export interface WakeupBroadcast {
  /** Physical register being written */
  physReg: number;

  /** Register file */
  regFile: RegisterFile;

  /** Valid broadcast */
  valid: boolean;

  /** Cycle of broadcast */
  cycle: number;
}

/**
 * Create an invalid wakeup broadcast.
 */
export function createWakeupBroadcast(): WakeupBroadcast {
  return {
    physReg: 0,
    regFile: RegisterFile.NONE,
    valid: false,
    cycle: -1,
  };
}

// ============================================================================
// Combined OoO State
// ============================================================================

/**
 * Complete out-of-order execution state.
 */
export interface OoOState {
  /** Reorder Buffer */
  rob: ROBState;

  /** Issue Queue */
  iq: IQState;

  /** Load Queue */
  lq: LQState;

  /** Store Queue */
  sq: SQState;

  /** Integer RAT (per thread) */
  intRat: [RATState, RATState];

  /** FP RAT (per thread) */
  fpRat: [RATState, RATState];

  /** Vector RAT (per thread) */
  vecRat: [RATState, RATState];

  /** Integer free list (shared between threads) */
  intFreeList: FreeListState;

  /** FP free list (shared) */
  fpFreeList: FreeListState;

  /** Vector free list (shared) */
  vecFreeList: FreeListState;
}

/**
 * Create initial OoO state.
 */
export function createOoOState(): OoOState {
  return {
    rob: createROBState(),
    iq: createIQState(),
    lq: createLQState(),
    sq: createSQState(),
    intRat: [
      createRATState(RegisterFile.INTEGER, 32),
      createRATState(RegisterFile.INTEGER, 32),
    ],
    fpRat: [
      createRATState(RegisterFile.FP, 32),
      createRATState(RegisterFile.FP, 32),
    ],
    vecRat: [
      createRATState(RegisterFile.VECTOR, 32),
      createRATState(RegisterFile.VECTOR, 32),
    ],
    intFreeList: createFreeListState(RegisterFile.INTEGER, 384, 32),
    fpFreeList: createFreeListState(RegisterFile.FP, 256, 32),
    vecFreeList: createFreeListState(RegisterFile.VECTOR, 128, 32),
  };
}
