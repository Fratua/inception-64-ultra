// ABOUTME: 2-way SMT (Simultaneous Multithreading) types per spec Section 4.2.
// ABOUTME: Defines thread state, scheduling policies, and resource partitioning.

import type { ArchitecturalState } from '@/riscv/isa/registers';
import type { RATState, FreeListState } from './ooo';
import { RegisterFile } from './uop';
import { StallReason } from './pipeline';

/**
 * Number of hardware threads (2-way SMT per spec).
 */
export const SMT_THREAD_COUNT = 2;

/**
 * Thread ID type (0 or 1).
 */
export type ThreadId = 0 | 1;

/**
 * Thread execution state.
 */
export enum ThreadState {
  /** Thread is running normally */
  RUNNING = 0,
  /** Thread is stalled (waiting for resource) */
  STALLED = 1,
  /** Thread is recovering from branch mispredict */
  RECOVERING = 2,
  /** Thread is handling exception */
  EXCEPTION = 3,
  /** Thread is halted (WFI or terminated) */
  HALTED = 4,
  /** Thread is disabled (single-thread mode) */
  DISABLED = 5,
}

/**
 * Get thread state name for display.
 */
export function getThreadStateName(state: ThreadState): string {
  const names: Record<ThreadState, string> = {
    [ThreadState.RUNNING]: 'Running',
    [ThreadState.STALLED]: 'Stalled',
    [ThreadState.RECOVERING]: 'Recovering',
    [ThreadState.EXCEPTION]: 'Exception',
    [ThreadState.HALTED]: 'Halted',
    [ThreadState.DISABLED]: 'Disabled',
  };
  return names[state];
}

/**
 * Thread scheduling policy per spec Section 4.2.2.
 */
export enum SchedulingPolicy {
  /** ICOUNT - Prioritize thread with fewer in-flight instructions */
  ICOUNT = 0,
  /** Stall-based - Deprioritize stalled threads (cache miss) */
  STALL_BASED = 1,
  /** Flush recovery - Give recovering thread priority */
  FLUSH_RECOVERY = 2,
  /** Fair share - Long-term balance between threads */
  FAIR_SHARE = 3,
  /** Round-robin - Alternate each cycle */
  ROUND_ROBIN = 4,
}

/**
 * Resource partitioning mode per spec Section 4.2.1.
 */
export enum PartitionMode {
  /** Static - Fixed allocation per thread */
  STATIC = 0,
  /** Dynamic - Flexible allocation with minimum guarantees */
  DYNAMIC = 1,
  /** Competitive - Fully shared, first-come-first-served */
  COMPETITIVE = 2,
}

/**
 * Per-resource partitioning configuration.
 */
export interface ResourcePartition {
  /** Total resource count */
  total: number;
  /** Partitioning mode */
  mode: PartitionMode;
  /** Per-thread allocation (for static) or minimum (for dynamic) */
  perThread: number;
}

/**
 * Resource partitioning configuration per spec Section 4.2.1.
 */
export const RESOURCE_PARTITIONS: Record<string, ResourcePartition> = {
  ROB: { total: 256, mode: PartitionMode.STATIC, perThread: 128 },
  LOAD_QUEUE: { total: 72, mode: PartitionMode.DYNAMIC, perThread: 36 },
  STORE_QUEUE: { total: 56, mode: PartitionMode.DYNAMIC, perThread: 28 },
  ISSUE_QUEUE: { total: 80, mode: PartitionMode.COMPETITIVE, perThread: 0 },
  INT_PHYS_REGS: { total: 384, mode: PartitionMode.COMPETITIVE, perThread: 0 },
  FP_PHYS_REGS: { total: 256, mode: PartitionMode.COMPETITIVE, perThread: 0 },
  VEC_PHYS_REGS: { total: 128, mode: PartitionMode.COMPETITIVE, perThread: 0 },
} as const;

/**
 * Per-thread architectural state.
 */
export interface ThreadArchState {
  /** Thread ID */
  threadId: ThreadId;

  /** Full architectural state (registers, PC, CSRs) */
  archState: ArchitecturalState;

  /** Thread privilege level (0=U, 1=S, 3=M) */
  privilegeLevel: number;

  /** Thread is in virtual memory mode */
  virtualMemory: boolean;

  /** SATP register (page table base) */
  satp: bigint;
}

/**
 * Thread microarchitectural state.
 */
export interface ThreadMicroarchState {
  /** Thread ID */
  threadId: ThreadId;

  /** Current thread state */
  state: ThreadState;

  /** Current stall reason */
  stallReason: StallReason;

  /** Cycles spent in current stall */
  stallCycles: number;

  /** Total stall cycles (for statistics) */
  totalStallCycles: number;

  /** Integer RAT for this thread */
  intRat: RATState;

  /** FP RAT for this thread */
  fpRat: RATState;

  /** Vector RAT for this thread */
  vecRat: RATState;

  /** Number of in-flight micro-ops */
  inFlightCount: number;

  /** Number of ROB entries used */
  robCount: number;

  /** Number of Load Queue entries used */
  lqCount: number;

  /** Number of Store Queue entries used */
  sqCount: number;

  /** Return Address Stack (48 entries per spec) */
  ras: ReturnAddressStack;

  /** Global branch history register (64 bits) */
  branchHistory: bigint;

  /** Fetch PC */
  fetchPc: bigint;

  /** Fetch is active */
  fetchActive: boolean;

  /** Branch prediction confidence for this thread */
  branchConfidence: number;
}

/**
 * Return Address Stack per thread (48 entries per spec).
 */
export interface ReturnAddressStack {
  /** Stack entries (return addresses) */
  stack: bigint[];

  /** Stack pointer (top of stack) */
  sp: number;

  /** Number of valid entries */
  count: number;
}

/**
 * RAS size per thread per spec Section 4.3.1.
 */
export const RAS_ENTRIES = 48;

/**
 * Create initial RAS state.
 */
export function createRAS(): ReturnAddressStack {
  return {
    stack: new Array(RAS_ENTRIES).fill(0n),
    sp: 0,
    count: 0,
  };
}

/**
 * Push return address onto RAS.
 */
export function rasPush(ras: ReturnAddressStack, addr: bigint): void {
  ras.stack[ras.sp] = addr;
  ras.sp = (ras.sp + 1) % RAS_ENTRIES;
  if (ras.count < RAS_ENTRIES) {
    ras.count++;
  }
}

/**
 * Pop return address from RAS.
 */
export function rasPop(ras: ReturnAddressStack): bigint {
  if (ras.count === 0) {
    return 0n;
  }
  ras.sp = (ras.sp - 1 + RAS_ENTRIES) % RAS_ENTRIES;
  ras.count--;
  return ras.stack[ras.sp] ?? 0n;
}

/**
 * Peek top of RAS without popping.
 */
export function rasPeek(ras: ReturnAddressStack): bigint {
  if (ras.count === 0) {
    return 0n;
  }
  const idx = (ras.sp - 1 + RAS_ENTRIES) % RAS_ENTRIES;
  return ras.stack[idx] ?? 0n;
}

/**
 * Thread scheduler state.
 */
export interface ThreadSchedulerState {
  /** Current scheduling policy */
  policy: SchedulingPolicy;

  /** Thread priority (higher = more priority) */
  priority: [number, number];

  /** Thread selected for fetch this cycle */
  fetchThread: ThreadId;

  /** Thread selected for decode this cycle */
  decodeThread: ThreadId;

  /** Long-term instruction count for fairness */
  instructionCount: [bigint, bigint];

  /** Recent instruction count (rolling window) */
  recentInstructions: [number, number];

  /** Cycles since last thread switch */
  cyclesSinceSwitch: number;

  /** Thread 0 fetch slot mask (4 bits, 1 = can fetch) */
  fetchSlots0: number;

  /** Thread 1 fetch slot mask */
  fetchSlots1: number;
}

/**
 * Create initial scheduler state.
 */
export function createSchedulerState(): ThreadSchedulerState {
  return {
    policy: SchedulingPolicy.ICOUNT,
    priority: [0, 0],
    fetchThread: 0,
    decodeThread: 0,
    instructionCount: [0n, 0n],
    recentInstructions: [0, 0],
    cyclesSinceSwitch: 0,
    fetchSlots0: 0b1111,  // 4 fetch slots
    fetchSlots1: 0b1111,
  };
}

/**
 * Thread performance counters.
 */
export interface ThreadPerfCounters {
  /** Thread ID */
  threadId: ThreadId;

  /** Total cycles this thread has been active */
  cycles: bigint;

  /** Instructions retired */
  instructionsRetired: bigint;

  /** Micro-ops retired */
  uopsRetired: bigint;

  /** Branch instructions */
  branches: bigint;

  /** Branch mispredictions */
  branchMispredicts: bigint;

  /** Load instructions */
  loads: bigint;

  /** Store instructions */
  stores: bigint;

  /** L1I cache accesses */
  l1iAccesses: bigint;

  /** L1I cache misses */
  l1iMisses: bigint;

  /** L1D cache accesses */
  l1dAccesses: bigint;

  /** L1D cache misses */
  l1dMisses: bigint;

  /** Cycles stalled on ROB full */
  robFullStalls: bigint;

  /** Cycles stalled on IQ full */
  iqFullStalls: bigint;

  /** Cycles stalled on LQ full */
  lqFullStalls: bigint;

  /** Cycles stalled on SQ full */
  sqFullStalls: bigint;

  /** Cycles stalled on free register shortage */
  regStalls: bigint;
}

/**
 * Create initial performance counters.
 */
export function createPerfCounters(threadId: ThreadId): ThreadPerfCounters {
  return {
    threadId,
    cycles: 0n,
    instructionsRetired: 0n,
    uopsRetired: 0n,
    branches: 0n,
    branchMispredicts: 0n,
    loads: 0n,
    stores: 0n,
    l1iAccesses: 0n,
    l1iMisses: 0n,
    l1dAccesses: 0n,
    l1dMisses: 0n,
    robFullStalls: 0n,
    iqFullStalls: 0n,
    lqFullStalls: 0n,
    sqFullStalls: 0n,
    regStalls: 0n,
  };
}

/**
 * Calculate IPC (instructions per cycle) for a thread.
 */
export function calculateIPC(counters: ThreadPerfCounters): number {
  if (counters.cycles === 0n) {
    return 0;
  }
  return Number(counters.instructionsRetired) / Number(counters.cycles);
}

/**
 * Calculate branch misprediction rate.
 */
export function calculateBranchMPKI(counters: ThreadPerfCounters): number {
  if (counters.instructionsRetired === 0n) {
    return 0;
  }
  return (Number(counters.branchMispredicts) * 1000) / Number(counters.instructionsRetired);
}

/**
 * Calculate L1D cache miss rate.
 */
export function calculateL1DMissRate(counters: ThreadPerfCounters): number {
  if (counters.l1dAccesses === 0n) {
    return 0;
  }
  return Number(counters.l1dMisses) / Number(counters.l1dAccesses);
}

/**
 * Complete SMT state.
 */
export interface SMTState {
  /** Architectural state per thread */
  archState: [ThreadArchState, ThreadArchState];

  /** Microarchitectural state per thread */
  microarchState: [ThreadMicroarchState, ThreadMicroarchState];

  /** Thread scheduler */
  scheduler: ThreadSchedulerState;

  /** Performance counters per thread */
  perfCounters: [ThreadPerfCounters, ThreadPerfCounters];

  /** SMT is enabled (false = single thread mode) */
  enabled: boolean;

  /** Current cycle */
  cycle: bigint;
}

/**
 * Create initial thread architectural state.
 */
export function createThreadArchState(
  threadId: ThreadId,
  archState: ArchitecturalState
): ThreadArchState {
  return {
    threadId,
    archState,
    privilegeLevel: 3,  // Start in machine mode
    virtualMemory: false,
    satp: 0n,
  };
}

/**
 * Create initial thread microarchitectural state.
 */
export function createThreadMicroarchState(
  threadId: ThreadId,
  intRat: RATState,
  fpRat: RATState,
  vecRat: RATState
): ThreadMicroarchState {
  return {
    threadId,
    state: ThreadState.RUNNING,
    stallReason: StallReason.NONE,
    stallCycles: 0,
    totalStallCycles: 0,
    intRat,
    fpRat,
    vecRat,
    inFlightCount: 0,
    robCount: 0,
    lqCount: 0,
    sqCount: 0,
    ras: createRAS(),
    branchHistory: 0n,
    fetchPc: 0n,
    fetchActive: true,
    branchConfidence: 0,
  };
}

/**
 * Select thread for fetch using ICOUNT policy.
 * Returns thread with fewer in-flight instructions.
 */
export function selectFetchThreadICOUNT(
  state0: ThreadMicroarchState,
  state1: ThreadMicroarchState
): ThreadId {
  // Skip disabled or halted threads
  if (state0.state === ThreadState.DISABLED || state0.state === ThreadState.HALTED) {
    return 1;
  }
  if (state1.state === ThreadState.DISABLED || state1.state === ThreadState.HALTED) {
    return 0;
  }

  // Give recovering thread priority
  if (state0.state === ThreadState.RECOVERING && state1.state !== ThreadState.RECOVERING) {
    return 0;
  }
  if (state1.state === ThreadState.RECOVERING && state0.state !== ThreadState.RECOVERING) {
    return 1;
  }

  // ICOUNT: fewer in-flight = higher priority
  if (state0.inFlightCount < state1.inFlightCount) {
    return 0;
  }
  if (state1.inFlightCount < state0.inFlightCount) {
    return 1;
  }

  // Tie-breaker: alternate
  return 0;  // Could use a counter to alternate
}

/**
 * Check if thread can allocate resources.
 */
export function threadCanAllocate(
  state: ThreadMicroarchState,
  robNeeded: number,
  lqNeeded: number,
  sqNeeded: number,
  robMax: number,
  lqMax: number,
  sqMax: number
): boolean {
  // Check static/dynamic limits
  if (state.robCount + robNeeded > robMax) return false;
  if (state.lqCount + lqNeeded > lqMax) return false;
  if (state.sqCount + sqNeeded > sqMax) return false;
  return true;
}

/**
 * Thread context for checkpoint/restore on mispredict.
 */
export interface ThreadCheckpoint {
  /** Thread ID */
  threadId: ThreadId;

  /** ROB index at checkpoint */
  robIndex: number;

  /** Branch history at checkpoint */
  branchHistory: bigint;

  /** RAS state at checkpoint */
  rasSnapshot: ReturnAddressStack;

  /** Integer RAT snapshot */
  intRatSnapshot: Map<number, number>;

  /** FP RAT snapshot */
  fpRatSnapshot: Map<number, number>;

  /** Vector RAT snapshot */
  vecRatSnapshot: Map<number, number>;

  /** Cycle when checkpoint was taken */
  cycle: bigint;
}

/**
 * Create a checkpoint of thread state (for branch recovery).
 */
export function createThreadCheckpoint(
  threadId: ThreadId,
  robIndex: number,
  state: ThreadMicroarchState,
  cycle: bigint
): ThreadCheckpoint {
  // Deep copy RAS
  const rasSnapshot: ReturnAddressStack = {
    stack: [...state.ras.stack],
    sp: state.ras.sp,
    count: state.ras.count,
  };

  // Snapshot RAT mappings
  const intRatSnapshot = new Map<number, number>();
  for (let i = 0; i < state.intRat.speculative.length; i++) {
    const entry = state.intRat.speculative[i];
    if (entry) {
      intRatSnapshot.set(i, entry.physReg);
    }
  }

  const fpRatSnapshot = new Map<number, number>();
  for (let i = 0; i < state.fpRat.speculative.length; i++) {
    const entry = state.fpRat.speculative[i];
    if (entry) {
      fpRatSnapshot.set(i, entry.physReg);
    }
  }

  const vecRatSnapshot = new Map<number, number>();
  for (let i = 0; i < state.vecRat.speculative.length; i++) {
    const entry = state.vecRat.speculative[i];
    if (entry) {
      vecRatSnapshot.set(i, entry.physReg);
    }
  }

  return {
    threadId,
    robIndex,
    branchHistory: state.branchHistory,
    rasSnapshot,
    intRatSnapshot,
    fpRatSnapshot,
    vecRatSnapshot,
    cycle,
  };
}
