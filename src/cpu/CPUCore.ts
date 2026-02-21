// ABOUTME: Main CPU core orchestrator that ties all pipeline stages together.
// ABOUTME: Implements the 8-wide superscalar out-of-order RISC-V processor simulation.

import {
  type OoOState,
  type ROBState,
  type IQState,
  type LQState,
  type SQState,
  type RATState,
  type FreeListState,
  type WakeupBroadcast,
  createOoOState,
  ROBEntryState,
  IQEntryState,
} from '@/microarch/types/ooo';
import {
  type PipelineState,
  type FetchBundle,
  type PipelineFlush,
  type ThreadPipelineState,
  FlushReason,
  StallReason,
  PIPELINE_WIDTHS,
  createPipelineState,
  createFetchBundle,
  createPipelineFlush,
} from '@/microarch/types/pipeline';
import type { MicroOp } from '@/microarch/types/uop';

import { IntegerPRF, FPPRF, VectorPRF, createIntegerPRF, createFPPRF, createVectorPRF } from './prf';
import { InstructionDecoder, createInstructionDecoder, type DecodeResult } from './decode';
import { RenameStage, createRenameStage, type RenameResult } from './rename';
import { DispatchStage, createDispatchStage, type DispatchResult } from './dispatch';
import { IssueStage, createIssueStage, type IssueResult, type WakeupEvent } from './issue';
import {
  type ExecutionResult,
  type ExecutionContext,
  SimpleALU,
  ComplexALU,
  BranchUnit,
  LoadAGU,
  StoreAGU,
  createSimpleALU,
  createComplexALU,
  createBranchUnit,
  createLoadAGU,
  createStoreAGU,
} from './exec';
import { WritebackStage, createWritebackStage, type PendingWriteback, type WritebackResult } from './writeback';
import { CommitStage, createCommitStage, type CommitResult, type CommitStats } from './commit';

/**
 * CPU performance counters.
 */
export interface CPUPerformanceCounters {
  /** Total cycles */
  cycles: bigint;
  /** Total instructions committed */
  instructions: bigint;
  /** Instructions per cycle (× 100 for precision) */
  ipcTimes100: number;
  /** Branch predictions */
  branchPredictions: bigint;
  /** Branch mispredictions */
  branchMispredictions: bigint;
  /** Branch accuracy (× 100) */
  branchAccuracyTimes100: number;
  /** I-Cache hits */
  iCacheHits: bigint;
  /** I-Cache misses */
  iCacheMisses: bigint;
  /** D-Cache hits */
  dCacheHits: bigint;
  /** D-Cache misses */
  dCacheMisses: bigint;
  /** Stall cycles */
  stallCycles: bigint;
  /** ROB full cycles */
  robFullCycles: bigint;
  /** IQ full cycles */
  iqFullCycles: bigint;
  /** LQ full cycles */
  lqFullCycles: bigint;
  /** SQ full cycles */
  sqFullCycles: bigint;
  /** Free list empty cycles */
  freeListEmptyCycles: bigint;
}

/**
 * In-flight execution entry.
 */
interface InFlightExec {
  /** ROB index */
  robIndex: number;
  /** IQ index */
  iqIndex: number;
  /** Destination physical register */
  destPhysReg: number;
  /** Destination register file */
  destRegFile: number;
  /** Opcode */
  opcode: number;
  /** Execution context */
  context: ExecutionContext;
  /** Cycles remaining */
  cyclesRemaining: number;
  /** Thread ID */
  threadId: number;
}

/**
 * CPU Core - main processor simulation.
 *
 * Implements an 8-wide superscalar out-of-order RISC-V processor:
 * - 18-stage pipeline (F1-F9 frontend, B1-B5 backend, C1-C3 commit)
 * - 2-way SMT with static ROB partitioning
 * - 256-entry ROB, 80-entry IQ, 72-entry LQ, 56-entry SQ
 * - 384 integer, 256 FP, 128 vector physical registers
 */
export class CPUCore {
  // ========== State ==========
  /** Out-of-order structures (ROB, IQ, LQ, SQ, RAT, free lists) */
  private oooState: OoOState;

  /** Pipeline state */
  private pipelineState: PipelineState;

  /** Physical register files */
  private intPRF: IntegerPRF;
  private fpPRF: FPPRF;
  private vecPRF: VectorPRF;

  // ========== Pipeline Stages ==========
  private decoder: InstructionDecoder;
  private renameStage: RenameStage;
  private dispatchStage: DispatchStage;
  private issueStage: IssueStage;
  private writebackStage: WritebackStage;
  private commitStage: CommitStage;

  // ========== Execution Units ==========
  private simpleALUs: SimpleALU[] = [];
  private complexALUs: ComplexALU[] = [];
  private branchUnits: BranchUnit[] = [];
  private loadAGUs: LoadAGU[] = [];
  private storeAGUs: StoreAGU[] = [];

  // ========== In-Flight Operations ==========
  private inFlightExec: InFlightExec[] = [];
  private pendingWritebacks: PendingWriteback[] = [];

  // ========== Memory Interface (stub) ==========
  private memory: Map<bigint, number> = new Map();

  // ========== Performance Counters ==========
  private counters: CPUPerformanceCounters;

  // ========== Fetch State ==========
  private fetchPc: [bigint, bigint] = [0n, 0n];
  private fetchActive: [boolean, boolean] = [true, true];
  private pendingDecodes: [DecodeResult[], DecodeResult[]] = [[], []];
  private pendingRenames: [MicroOp[], MicroOp[]] = [[], []];

  constructor() {
    // Initialize state
    this.oooState = createOoOState();
    this.pipelineState = createPipelineState();

    // Initialize PRFs
    this.intPRF = createIntegerPRF();
    this.fpPRF = createFPPRF();
    this.vecPRF = createVectorPRF();

    // Initialize pipeline stages
    this.decoder = createInstructionDecoder();
    this.renameStage = createRenameStage();
    this.dispatchStage = createDispatchStage();
    this.issueStage = createIssueStage();
    this.writebackStage = createWritebackStage();
    this.commitStage = createCommitStage();

    // Initialize execution units (per spec Section 4.2)
    // 6 simple ALUs
    for (let i = 0; i < 6; i++) {
      this.simpleALUs.push(createSimpleALU());
    }
    // 2 complex ALUs
    for (let i = 0; i < 2; i++) {
      this.complexALUs.push(createComplexALU());
    }
    // 2 branch units
    for (let i = 0; i < 2; i++) {
      this.branchUnits.push(createBranchUnit());
    }
    // 3 load AGUs
    for (let i = 0; i < 3; i++) {
      this.loadAGUs.push(createLoadAGU());
    }
    // 2 store AGUs
    for (let i = 0; i < 2; i++) {
      this.storeAGUs.push(createStoreAGU());
    }

    // Initialize counters
    this.counters = this.createCounters();
  }

  /**
   * Execute one clock cycle.
   */
  cycle(): void {
    const cycle = Number(this.counters.cycles);

    // Process stages in reverse order (commit to fetch) for correct pipelining
    this.stageCommit(cycle);
    this.stageWriteback(cycle);
    this.stageExecute(cycle);
    this.stageIssue(cycle);
    this.stageDispatch(cycle);
    this.stageRename(cycle);
    this.stageDecode(cycle);
    this.stageFetch(cycle);

    // Handle any pending flushes
    this.handleFlushes(cycle);

    // Update cycle counter
    this.counters.cycles++;
    this.pipelineState.cycle = Number(this.counters.cycles);

    // Update IPC
    this.updateIPC();
  }

  /**
   * Stage C1-C3: Commit
   */
  private stageCommit(cycle: number): void {
    const results = this.commitStage.commit(
      this.oooState.rob,
      this.oooState.intRat,
      this.oooState.fpRat,
      this.oooState.vecRat,
      this.oooState.intFreeList,
      this.oooState.fpFreeList,
      this.oooState.vecFreeList,
      this.oooState.lq,
      this.oooState.sq,
      cycle
    );

    // Update instruction count
    for (const result of results) {
      if (result.committed) {
        this.counters.instructions++;
      }

      // Handle exception
      if (result.exception) {
        this.initiateFlush(result.threadId, FlushReason.EXCEPTION, 0n, result.robIndex);
      }
    }

    // Drain committed stores
    this.commitStage.drainCommittedStores(this.oooState.sq, 2);
  }

  /**
   * Stage B5: Writeback
   */
  private stageWriteback(cycle: number): void {
    if (this.pendingWritebacks.length === 0) {
      return;
    }

    const results = this.writebackStage.writeback(
      this.pendingWritebacks,
      this.oooState.rob,
      this.intPRF,
      this.fpPRF,
      this.vecPRF,
      cycle
    );

    // Extract wakeup broadcasts for issue stage
    const wakeups = this.writebackStage.extractWakeups(results);
    this.processWakeups(wakeups);

    // Check for mispredictions
    if (this.writebackStage.hasMisprediction(results)) {
      const robIdx = this.writebackStage.getMispredictedROBIndex(results);
      const entry = this.oooState.rob.entries[robIdx];
      if (entry) {
        this.initiateFlush(
          entry.threadId,
          FlushReason.BRANCH_MISPREDICT,
          entry.branchActualTarget,
          robIdx
        );
        this.counters.branchMispredictions++;
      }
    }

    // Clear processed writebacks
    this.pendingWritebacks = this.pendingWritebacks.slice(results.length);
  }

  /**
   * Stage B3-B4: Execute
   */
  private stageExecute(cycle: number): void {
    // Process in-flight multi-cycle operations
    const completed: InFlightExec[] = [];
    const stillInFlight: InFlightExec[] = [];

    for (const exec of this.inFlightExec) {
      exec.cyclesRemaining--;
      if (exec.cyclesRemaining <= 0) {
        completed.push(exec);
      } else {
        stillInFlight.push(exec);
      }
    }

    this.inFlightExec = stillInFlight;

    // Complete operations and queue writebacks
    for (const exec of completed) {
      const result = this.computeExecutionResult(exec);
      this.pendingWritebacks.push({
        robIndex: exec.robIndex,
        iqIndex: exec.iqIndex,
        destPhysReg: exec.destPhysReg,
        destRegFile: exec.destRegFile,
        value: result.value,
        execResult: result,
        threadId: exec.threadId,
      });
    }
  }

  /**
   * Stage B1-B2: Issue
   */
  private stageIssue(cycle: number): void {
    const issueResults = this.issueStage.selectAndIssue(this.oooState.iq, cycle);

    for (const result of issueResults) {
      if (!result.issued || !result.entry) {
        continue;
      }

      const entry = result.entry;

      // Read operands from PRF
      const rs1Value = entry.rs1PhysReg >= 0
        ? this.intPRF.read(entry.rs1PhysReg).value
        : 0n;
      const rs2Value = entry.rs2PhysReg >= 0
        ? this.intPRF.read(entry.rs2PhysReg).value
        : 0n;
      const rs3Value = entry.rs3PhysReg >= 0
        ? this.intPRF.read(entry.rs3PhysReg).value
        : 0n;

      // Get ROB entry for branch prediction info
      const robEntry = this.oooState.rob.entries[entry.robIndex];

      // Build execution context
      const context: ExecutionContext = {
        rs1Value,
        rs2Value,
        rs3Value,
        immediate: entry.immediate,
        pc: entry.pc,
        memSize: 0, // Set by memory ops
        memSigned: false,
        predicted: robEntry?.branchPredicted ?? false,
        predictedTaken: robEntry?.branchPrediction ?? false,
        predictedTarget: robEntry?.branchTarget ?? 0n,
      };

      // Get latency and start execution
      const latency = this.getExecutionLatency(entry.opcode);

      if (latency === 1) {
        // Single-cycle: compute immediately
        const result = this.executeOp(entry.opcode, context);
        this.pendingWritebacks.push({
          robIndex: entry.robIndex,
          iqIndex: entry.index,
          destPhysReg: entry.destPhysReg,
          destRegFile: 1, // INTEGER for now
          value: result.value,
          execResult: result,
          threadId: entry.threadId,
        });
      } else {
        // Multi-cycle: add to in-flight
        this.inFlightExec.push({
          robIndex: entry.robIndex,
          iqIndex: entry.index,
          destPhysReg: entry.destPhysReg,
          destRegFile: 1,
          opcode: entry.opcode,
          context,
          cyclesRemaining: latency,
          threadId: entry.threadId,
        });
      }

      // Mark ROB entry as executing
      if (robEntry) {
        robEntry.state = ROBEntryState.EXECUTING;
      }
    }
  }

  /**
   * Stage F9: Dispatch
   */
  private stageDispatch(cycle: number): void {
    for (let threadId = 0; threadId < 2; threadId++) {
      const pending = this.pendingRenames[threadId];
      if (!pending || pending.length === 0) {
        continue;
      }

      const dispatchResults = this.dispatchStage.dispatchBatch(
        pending,
        this.oooState.rob,
        this.oooState.iq,
        this.oooState.lq,
        this.oooState.sq,
        cycle
      );

      // Track stalls
      if (dispatchResults.stallReason !== StallReason.NONE) {
        this.counters.stallCycles++;
        switch (dispatchResults.stallReason) {
          case StallReason.ROB_FULL:
            this.counters.robFullCycles++;
            break;
          case StallReason.IQ_FULL:
            this.counters.iqFullCycles++;
            break;
          case StallReason.LQ_FULL:
            this.counters.lqFullCycles++;
            break;
          case StallReason.SQ_FULL:
            this.counters.sqFullCycles++;
            break;
        }
      }

      // Remove successfully dispatched micro-ops
      this.pendingRenames[threadId] = pending.slice(dispatchResults.successCount);
    }
  }

  /**
   * Stage F8: Rename
   */
  private stageRename(cycle: number): void {
    for (let threadId = 0; threadId < 2; threadId++) {
      const pending = this.pendingDecodes[threadId];
      if (!pending || pending.length === 0) {
        continue;
      }

      // Filter valid decodes
      const validDecodes = pending.filter(d => d.valid);
      const uops = validDecodes.map(d => d.uop);

      const renameResults = this.renameStage.renameBatch(
        uops,
        this.oooState.intRat,
        this.oooState.fpRat,
        this.oooState.vecRat,
        this.oooState.intFreeList,
        this.oooState.fpFreeList,
        this.oooState.vecFreeList,
        cycle
      );

      // Track stalls
      if (renameResults.stallReason === StallReason.NO_FREE_REGS) {
        this.counters.stallCycles++;
        this.counters.freeListEmptyCycles++;
      }

      // Queue renamed uops for dispatch
      const pendingRenames = this.pendingRenames[threadId];
      if (pendingRenames) {
        for (let i = 0; i < renameResults.successCount; i++) {
          const result = renameResults.results[i];
          if (result && result.success) {
            pendingRenames.push(result.uop);
          }
        }
      }

      // Remove processed decodes
      this.pendingDecodes[threadId] = pending.slice(renameResults.successCount);
    }
  }

  /**
   * Stage F6-F7: Decode
   */
  private stageDecode(cycle: number): void {
    // For now, decode is handled inline with fetch
    // In a real implementation, this would be a separate stage
  }

  /**
   * Stage F1-F5: Fetch
   */
  private stageFetch(cycle: number): void {
    for (let threadId = 0; threadId < 2; threadId++) {
      const active = this.fetchActive[threadId];
      if (!active) {
        continue;
      }

      // Skip if decode queue is full
      const pendingDecodes = this.pendingDecodes[threadId];
      if (!pendingDecodes || pendingDecodes.length >= PIPELINE_WIDTHS.FETCH_WIDTH) {
        continue;
      }

      const pc = this.fetchPc[threadId];
      if (pc === undefined) {
        continue;
      }

      // Fetch up to FETCH_WIDTH instructions
      const instructions = new Uint32Array(PIPELINE_WIDTHS.FETCH_WIDTH);
      let fetchCount = 0;

      for (let i = 0; i < PIPELINE_WIDTHS.FETCH_WIDTH; i++) {
        const addr = pc + BigInt(i * 4);
        const instr = this.readInstruction(addr);
        if (instr !== null) {
          instructions[i] = instr;
          fetchCount++;
        } else {
          break; // Memory not available
        }
      }

      if (fetchCount === 0) {
        continue;
      }

      // Decode fetched instructions
      const decodeResults = this.decoder.decodeBatch(
        instructions,
        pc,
        threadId,
        fetchCount
      );

      // Queue for rename
      pendingDecodes.push(...decodeResults);

      // Update fetch PC
      this.fetchPc[threadId] = pc + BigInt(fetchCount * 4);

      // Track branch predictions
      for (const result of decodeResults) {
        if (result.valid && (result.uop.flags & 0x1)) { // BRANCH flag
          this.counters.branchPredictions++;
        }
      }
    }
  }

  /**
   * Process wakeup broadcasts from writeback.
   */
  private processWakeups(wakeups: WakeupBroadcast[]): void {
    const events: WakeupEvent[] = wakeups
      .filter(w => w.valid)
      .map(w => ({
        physReg: w.physReg,
        regFile: w.regFile,
        cycle: w.cycle,
      }));

    this.issueStage.wakeup(this.oooState.iq, events);
  }

  /**
   * Execute an operation (single-cycle).
   */
  private executeOp(opcode: number, ctx: ExecutionContext): ExecutionResult {
    // Route to appropriate execution unit
    const simpleALU = this.simpleALUs[0];
    const complexALU = this.complexALUs[0];
    const branchUnit = this.branchUnits[0];
    const loadAGU = this.loadAGUs[0];
    const storeAGU = this.storeAGUs[0];

    if (simpleALU && simpleALU.canHandle(opcode)) {
      return simpleALU.execute(opcode, ctx);
    }
    if (complexALU && complexALU.canHandle(opcode)) {
      return complexALU.computeResult(opcode, ctx);
    }
    if (branchUnit && branchUnit.canHandle(opcode)) {
      return branchUnit.execute(opcode, ctx);
    }
    if (loadAGU && loadAGU.canHandle(opcode)) {
      return loadAGU.execute(opcode, ctx);
    }
    if (storeAGU && storeAGU.canHandle(opcode)) {
      return storeAGU.execute(opcode, ctx);
    }

    // Unknown opcode - return default
    return {
      completed: true,
      value: 0n,
      exception: false,
      exceptionCause: 0,
      exceptionValue: 0n,
      cyclesRemaining: 0,
    };
  }

  /**
   * Compute result for a completed multi-cycle operation.
   */
  private computeExecutionResult(exec: InFlightExec): ExecutionResult {
    return this.executeOp(exec.opcode, exec.context);
  }

  /**
   * Get execution latency for an opcode.
   */
  private getExecutionLatency(opcode: number): number {
    const simpleALU = this.simpleALUs[0];
    const complexALU = this.complexALUs[0];
    const branchUnit = this.branchUnits[0];
    const loadAGU = this.loadAGUs[0];
    const storeAGU = this.storeAGUs[0];

    if (simpleALU && simpleALU.canHandle(opcode)) {
      return 1;
    }
    if (complexALU && complexALU.canHandle(opcode)) {
      return complexALU.getLatency(opcode);
    }
    if (branchUnit && branchUnit.canHandle(opcode)) {
      return 1;
    }
    if (loadAGU && loadAGU.canHandle(opcode)) {
      return 1; // AGU only, cache latency added elsewhere
    }
    if (storeAGU && storeAGU.canHandle(opcode)) {
      return 1;
    }
    return 1;
  }

  /**
   * Initiate a pipeline flush.
   */
  private initiateFlush(
    threadId: number,
    reason: FlushReason,
    restartPc: bigint,
    robIndex: number
  ): void {
    const threadState = this.pipelineState.threads[threadId];
    if (!threadState) return;

    threadState.pendingFlush = {
      active: true,
      threadId,
      reason,
      restartPc,
      robIndex,
      flushCycle: this.pipelineState.cycle,
    };
  }

  /**
   * Handle pending flushes.
   */
  private handleFlushes(cycle: number): void {
    for (let threadId = 0; threadId < 2; threadId++) {
      const threadState = this.pipelineState.threads[threadId];
      if (!threadState) continue;

      const flush = threadState.pendingFlush;
      if (!flush.active) {
        continue;
      }

      // Flush IQ entries for this thread
      this.issueStage.flushThread(this.oooState.iq, threadId);

      // Restore speculative RAT from committed RAT
      this.restoreRAT(threadId);

      // Clear pending work
      this.pendingDecodes[threadId] = [];
      this.pendingRenames[threadId] = [];

      // Clear in-flight executions for this thread
      this.inFlightExec = this.inFlightExec.filter(e => e.threadId !== threadId);
      this.pendingWritebacks = this.pendingWritebacks.filter(w => w.threadId !== threadId);

      // Redirect fetch
      this.fetchPc[threadId] = flush.restartPc;
      this.fetchActive[threadId] = true;

      // Clear flush
      threadState.pendingFlush = createPipelineFlush();
    }
  }

  /**
   * Restore speculative RAT from committed RAT.
   */
  private restoreRAT(threadId: number): void {
    const intRat = this.oooState.intRat[threadId];
    const fpRat = this.oooState.fpRat[threadId];
    const vecRat = this.oooState.vecRat[threadId];

    if (!intRat || !fpRat || !vecRat) return;

    // Copy committed to speculative
    for (let i = 0; i < intRat.speculative.length; i++) {
      const spec = intRat.speculative[i];
      const comm = intRat.committed[i];
      if (spec && comm) {
        spec.physReg = comm.physReg;
        spec.valid = comm.valid;
      }
    }
    for (let i = 0; i < fpRat.speculative.length; i++) {
      const spec = fpRat.speculative[i];
      const comm = fpRat.committed[i];
      if (spec && comm) {
        spec.physReg = comm.physReg;
        spec.valid = comm.valid;
      }
    }
    for (let i = 0; i < vecRat.speculative.length; i++) {
      const spec = vecRat.speculative[i];
      const comm = vecRat.committed[i];
      if (spec && comm) {
        spec.physReg = comm.physReg;
        spec.valid = comm.valid;
      }
    }
  }

  /**
   * Read an instruction from memory.
   */
  private readInstruction(addr: bigint): number | null {
    // Simple memory model - read 4 bytes
    let instr = 0;
    for (let i = 0; i < 4; i++) {
      const byte = this.memory.get(addr + BigInt(i));
      if (byte === undefined) {
        return null;
      }
      instr |= byte << (i * 8);
    }
    return instr >>> 0;
  }

  /**
   * Update IPC calculation.
   */
  private updateIPC(): void {
    if (this.counters.cycles > 0n) {
      this.counters.ipcTimes100 = Number(
        (this.counters.instructions * 100n) / this.counters.cycles
      );
    }

    // Update branch accuracy
    if (this.counters.branchPredictions > 0n) {
      const correct = this.counters.branchPredictions - this.counters.branchMispredictions;
      this.counters.branchAccuracyTimes100 = Number(
        (correct * 100n) / this.counters.branchPredictions
      );
    }
  }

  /**
   * Create initial performance counters.
   */
  private createCounters(): CPUPerformanceCounters {
    return {
      cycles: 0n,
      instructions: 0n,
      ipcTimes100: 0,
      branchPredictions: 0n,
      branchMispredictions: 0n,
      branchAccuracyTimes100: 100,
      iCacheHits: 0n,
      iCacheMisses: 0n,
      dCacheHits: 0n,
      dCacheMisses: 0n,
      stallCycles: 0n,
      robFullCycles: 0n,
      iqFullCycles: 0n,
      lqFullCycles: 0n,
      sqFullCycles: 0n,
      freeListEmptyCycles: 0n,
    };
  }

  // ========== Public API ==========

  /**
   * Load a program into memory.
   */
  loadProgram(startAddr: bigint, bytes: Uint8Array): void {
    for (let i = 0; i < bytes.length; i++) {
      const byte = bytes[i];
      if (byte !== undefined) {
        this.memory.set(startAddr + BigInt(i), byte);
      }
    }
  }

  /**
   * Set the fetch PC for a thread.
   */
  setFetchPC(threadId: number, pc: bigint): void {
    if (threadId === 0 || threadId === 1) {
      this.fetchPc[threadId] = pc;
    }
  }

  /**
   * Get the fetch PC for a thread.
   */
  getFetchPC(threadId: number): bigint {
    return this.fetchPc[threadId] ?? 0n;
  }

  /**
   * Read a register value (architectural).
   */
  readRegister(threadId: number, reg: number): bigint {
    const rat = this.oooState.intRat[threadId];
    if (!rat || reg >= rat.committed.length) {
      return 0n;
    }
    const mapping = rat.committed[reg];
    if (!mapping) {
      return 0n;
    }
    return this.intPRF.read(mapping.physReg).value;
  }

  /**
   * Write a register value (architectural).
   */
  writeRegister(threadId: number, reg: number, value: bigint): void {
    if (reg === 0) {
      return; // x0 is always 0
    }
    const rat = this.oooState.intRat[threadId];
    if (!rat || reg >= rat.committed.length) {
      return;
    }
    const mapping = rat.committed[reg];
    if (!mapping) {
      return;
    }
    const physReg = mapping.physReg;
    this.intPRF.write(physReg, value);
  }

  /**
   * Read memory.
   */
  readMemory(addr: bigint, size: number): bigint {
    let value = 0n;
    for (let i = 0; i < size; i++) {
      const byte = this.memory.get(addr + BigInt(i)) ?? 0;
      value |= BigInt(byte) << BigInt(i * 8);
    }
    return value;
  }

  /**
   * Write memory.
   */
  writeMemory(addr: bigint, size: number, value: bigint): void {
    for (let i = 0; i < size; i++) {
      const byte = Number((value >> BigInt(i * 8)) & 0xFFn);
      this.memory.set(addr + BigInt(i), byte);
    }
  }

  /**
   * Get performance counters.
   */
  getCounters(): CPUPerformanceCounters {
    return { ...this.counters };
  }

  /**
   * Get commit statistics.
   */
  getCommitStats(): CommitStats {
    return this.commitStage.getStats();
  }

  /**
   * Get pipeline state for visualization.
   */
  getPipelineState(): PipelineState {
    return this.pipelineState;
  }

  /**
   * Get OoO state for visualization.
   */
  getOoOState(): OoOState {
    return this.oooState;
  }

  /**
   * Reset the CPU.
   */
  reset(): void {
    this.oooState = createOoOState();
    this.pipelineState = createPipelineState();
    this.counters = this.createCounters();
    this.fetchPc = [0n, 0n];
    this.fetchActive = [true, true];
    this.pendingDecodes = [[], []];
    this.pendingRenames = [[], []];
    this.inFlightExec = [];
    this.pendingWritebacks = [];
    this.decoder.reset();
    this.commitStage.resetStats();

    // Reset PRFs
    this.intPRF = createIntegerPRF();
    this.fpPRF = createFPPRF();
    this.vecPRF = createVectorPRF();
  }
}

/**
 * Create a new CPU core instance.
 */
export function createCPUCore(): CPUCore {
  return new CPUCore();
}
