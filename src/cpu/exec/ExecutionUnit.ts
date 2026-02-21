// ABOUTME: Base execution unit interface and types.
// ABOUTME: Defines common execution result format used by all execution units.

import type { MicroOp } from '@/microarch/types/uop';

/**
 * Result of executing a micro-op.
 */
export interface ExecutionResult {
  /** Execution completed this cycle */
  completed: boolean;
  /** Result value to write to destination */
  value: bigint;
  /** For branches: whether branch was taken */
  branchTaken?: boolean;
  /** For branches: target address */
  branchTarget?: bigint;
  /** For branches: misprediction detected */
  branchMispredict?: boolean;
  /** Exception occurred */
  exception: boolean;
  /** Exception cause code */
  exceptionCause: number;
  /** Exception value (e.g., faulting address) */
  exceptionValue: bigint;
  /** For loads/stores: computed address */
  memAddress?: bigint;
  /** Cycles remaining for multi-cycle ops */
  cyclesRemaining: number;
}

/**
 * Create a default execution result (completed, value 0).
 */
export function createExecutionResult(value: bigint = 0n): ExecutionResult {
  return {
    completed: true,
    value,
    exception: false,
    exceptionCause: 0,
    exceptionValue: 0n,
    cyclesRemaining: 0,
  };
}

/**
 * Create an exception result.
 */
export function createExceptionResult(
  cause: number,
  value: bigint = 0n
): ExecutionResult {
  return {
    completed: true,
    value: 0n,
    exception: true,
    exceptionCause: cause,
    exceptionValue: value,
    cyclesRemaining: 0,
  };
}

/**
 * Create a branch result.
 */
export function createBranchResult(
  linkValue: bigint,
  taken: boolean,
  target: bigint,
  predicted: boolean,
  predictedTaken: boolean,
  predictedTarget: bigint
): ExecutionResult {
  const mispredict = taken !== predictedTaken ||
    (taken && target !== predictedTarget);

  return {
    completed: true,
    value: linkValue,
    branchTaken: taken,
    branchTarget: target,
    branchMispredict: mispredict,
    exception: false,
    exceptionCause: 0,
    exceptionValue: 0n,
    cyclesRemaining: 0,
  };
}

/**
 * Create a memory address result (for AGU).
 */
export function createAddressResult(address: bigint): ExecutionResult {
  return {
    completed: true,
    value: 0n,
    memAddress: address,
    exception: false,
    exceptionCause: 0,
    exceptionValue: 0n,
    cyclesRemaining: 0,
  };
}

/**
 * Create a pending (multi-cycle) result.
 */
export function createPendingResult(cyclesRemaining: number): ExecutionResult {
  return {
    completed: false,
    value: 0n,
    exception: false,
    exceptionCause: 0,
    exceptionValue: 0n,
    cyclesRemaining,
  };
}

/**
 * Execution context passed to execution units.
 */
export interface ExecutionContext {
  /** Source operand 1 value */
  rs1Value: bigint;
  /** Source operand 2 value */
  rs2Value: bigint;
  /** Source operand 3 value (for FMA) */
  rs3Value: bigint;
  /** Immediate value */
  immediate: bigint;
  /** Program counter */
  pc: bigint;
  /** Memory size for loads/stores */
  memSize: number;
  /** Sign extend for loads */
  memSigned: boolean;
  /** Branch prediction (if applicable) */
  predicted: boolean;
  /** Predicted taken */
  predictedTaken: boolean;
  /** Predicted target */
  predictedTarget: bigint;
}

/**
 * In-flight operation in a pipelined execution unit.
 */
export interface InFlightOp {
  /** ROB index */
  robIndex: number;
  /** IQ index */
  iqIndex: number;
  /** Destination physical register */
  destPhysReg: number;
  /** Cycles remaining */
  cyclesRemaining: number;
  /** Result value (computed when completed) */
  result: ExecutionResult | null;
  /** Micro-op opcode */
  opcode: number;
  /** Execution context */
  context: ExecutionContext;
}
