// ABOUTME: DDR4-3200 DRAM controller with FR-FCFS scheduling.
// ABOUTME: Handles memory requests with proper timing constraints and bank management.

import {
  type MemoryControllerState,
  type MemoryRequest,
  type MemoryResponse,
  type BankStateEntry,
  type DRAMAddress,
  type RequestQueueEntry,
  DRAMCommand,
  BankState,
  DRAM_TIMING,
  MEMORY_ORG,
  mapPhysicalToDRAM,
  getAbsoluteBankIndex,
  canIssueCommand,
  calculateReadyCycle,
  calculateSchedulingPriority,
  createMemoryResponse,
} from '@/memory/types/memory';

/**
 * DRAM controller configuration.
 */
export interface DRAMControllerConfig {
  /** Read queue size */
  readQueueSize: number;
  /** Write queue size */
  writeQueueSize: number;
  /** High watermark for write drain mode */
  writeHighWatermark: number;
  /** Low watermark to exit write drain mode */
  writeLowWatermark: number;
}

/**
 * Default DRAM controller configuration.
 */
export const DEFAULT_DRAM_CONFIG: DRAMControllerConfig = {
  readQueueSize: 64,
  writeQueueSize: 64,
  writeHighWatermark: 48,
  writeLowWatermark: 16,
};

/**
 * DRAM Controller.
 *
 * Features:
 * - DDR4-3200 timing (tRCD=14, tCAS=14, tRP=14)
 * - FR-FCFS (First Ready - First Come First Serve) scheduling
 * - Row buffer management with open-page policy
 * - Read/write turnaround handling
 * - Refresh management
 * - 2 ranks, 16 banks per rank
 */
export class DRAMController {
  private config: DRAMControllerConfig;
  private nextRequestId: number = 0;

  constructor(config: DRAMControllerConfig = DEFAULT_DRAM_CONFIG) {
    this.config = config;
  }

  /**
   * Submit a memory request.
   */
  submitRequest(
    state: MemoryControllerState,
    address: bigint,
    isWrite: boolean,
    data: bigint[],
    sourceLevel: number,
    threadId: number,
    cycle: number
  ): { accepted: boolean; requestId: number } {
    const queue = isWrite ? state.writeQueue : state.readQueue;

    // Find free slot in queue
    let freeSlot = -1;
    for (let i = 0; i < queue.length; i++) {
      const entry = queue[i];
      if (entry && !entry.valid) {
        freeSlot = i;
        break;
      }
    }

    if (freeSlot === -1) {
      return { accepted: false, requestId: -1 };
    }

    const entry = queue[freeSlot];
    if (!entry) {
      return { accepted: false, requestId: -1 };
    }

    const requestId = this.nextRequestId++;
    const dramAddr = mapPhysicalToDRAM(address);

    entry.valid = true;
    entry.request = {
      valid: true,
      address,
      data,
      isWrite,
      sourceLevel,
      requestId,
      threadId,
      arrivalCycle: cycle,
      priority: 0,
    };
    entry.dramAddr = dramAddr;
    entry.ready = false;
    entry.rowHit = false;
    entry.age = 0;

    // Check for row buffer hit
    const bankIndex = getAbsoluteBankIndex(dramAddr);
    const bank = state.bankStates[bankIndex];
    if (bank && bank.state === BankState.ACTIVE && bank.openRow === dramAddr.row) {
      entry.rowHit = true;
    }

    // Check write drain mode
    const writeCount = this.countValidEntries(state.writeQueue);
    if (writeCount >= this.config.writeHighWatermark) {
      state.writeDrainMode = true;
    }

    return { accepted: true, requestId };
  }

  /**
   * Process one cycle of the DRAM controller.
   * Returns completed responses.
   */
  cycle(state: MemoryControllerState, cycle: number): MemoryResponse[] {
    state.currentCycle = cycle;
    const responses: MemoryResponse[] = [];

    // Update ages
    this.updateAges(state);

    // Handle refresh if needed
    if (this.needsRefresh(state, cycle)) {
      this.handleRefresh(state, cycle);
    }

    // Update turnaround cooldown
    if (state.turnaroundCooldown > 0) {
      state.turnaroundCooldown--;
    }

    // Check for completed responses
    const completedResponses = state.responseQueue.filter(
      r => r.valid && r.readyCycle <= cycle
    );
    for (const response of completedResponses) {
      responses.push(response);
    }
    state.responseQueue = state.responseQueue.filter(
      r => !r.valid || r.readyCycle > cycle
    );

    // Select and issue command
    const selectedEntry = this.selectRequest(state, cycle);
    if (selectedEntry) {
      this.issueRequest(state, selectedEntry, cycle);
    }

    // Check write drain mode exit
    if (state.writeDrainMode) {
      const writeCount = this.countValidEntries(state.writeQueue);
      if (writeCount <= this.config.writeLowWatermark) {
        state.writeDrainMode = false;
      }
    }

    return responses;
  }

  /**
   * Check if a request is pending for an address.
   */
  hasPendingRequest(state: MemoryControllerState, address: bigint): boolean {
    const lineAddress = address & ~0x3Fn; // 64-byte aligned

    for (const entry of state.readQueue) {
      if (entry && entry.valid && (entry.request.address & ~0x3Fn) === lineAddress) {
        return true;
      }
    }

    for (const entry of state.writeQueue) {
      if (entry && entry.valid && (entry.request.address & ~0x3Fn) === lineAddress) {
        return true;
      }
    }

    return false;
  }

  /**
   * Get queue occupancy statistics.
   */
  getQueueStats(state: MemoryControllerState): {
    readQueueUsed: number;
    writeQueueUsed: number;
    writeDrainMode: boolean;
  } {
    return {
      readQueueUsed: this.countValidEntries(state.readQueue),
      writeQueueUsed: this.countValidEntries(state.writeQueue),
      writeDrainMode: state.writeDrainMode,
    };
  }

  // ========== Private helpers ==========

  /**
   * Update entry ages.
   */
  private updateAges(state: MemoryControllerState): void {
    for (const entry of state.readQueue) {
      if (entry && entry.valid) {
        entry.age++;
      }
    }
    for (const entry of state.writeQueue) {
      if (entry && entry.valid) {
        entry.age++;
      }
    }
  }

  /**
   * Check if refresh is needed.
   */
  private needsRefresh(state: MemoryControllerState, cycle: number): boolean {
    state.refreshCounter++;
    return state.refreshCounter >= DRAM_TIMING.tREFI;
  }

  /**
   * Handle refresh operation.
   */
  private handleRefresh(state: MemoryControllerState, cycle: number): void {
    const bankIndex = state.refreshBank;
    const bank = state.bankStates[bankIndex];

    if (!bank) return;

    // Can only refresh idle banks
    if (bank.state === BankState.IDLE && canIssueCommand(bank, DRAMCommand.REFRESH, cycle)) {
      bank.state = BankState.REFRESHING;
      bank.readyCycle = calculateReadyCycle(DRAMCommand.REFRESH, cycle);
      bank.lastCommand = DRAMCommand.REFRESH;
      bank.lastCommandCycle = cycle;

      // Move to next bank
      state.refreshBank = (bankIndex + 1) % (MEMORY_ORG.RANKS * MEMORY_ORG.BANKS_PER_RANK);
      state.refreshCounter = 0;
    }

    // Update bank state after refresh
    for (const b of state.bankStates) {
      if (b && b.state === BankState.REFRESHING && b.readyCycle <= cycle) {
        b.state = BankState.IDLE;
        b.openRow = -1;
      }
    }
  }

  /**
   * Select the best request to issue using FR-FCFS.
   */
  private selectRequest(
    state: MemoryControllerState,
    cycle: number
  ): { entry: typeof state.readQueue[0]; isWrite: boolean } | null {
    // In write drain mode, prioritize writes
    const queues = state.writeDrainMode
      ? [{ queue: state.writeQueue, isWrite: true }, { queue: state.readQueue, isWrite: false }]
      : [{ queue: state.readQueue, isWrite: false }, { queue: state.writeQueue, isWrite: true }];

    // Handle read/write turnaround
    if (state.turnaroundCooldown > 0) {
      // Can only issue same type as last
      const allowedQueues = queues.filter(q => q.isWrite === state.lastWasWrite);
      queues.length = 0;
      queues.push(...allowedQueues);
    }

    let bestEntry: typeof state.readQueue[0] | null = null;
    let bestPriority = Infinity;
    let bestIsWrite = false;

    for (const { queue, isWrite } of queues) {
      for (const entry of queue) {
        if (!entry || !entry.valid) continue;

        // Check if this request can be issued
        const bankIndex = getAbsoluteBankIndex(entry.dramAddr);
        const bank = state.bankStates[bankIndex];
        if (!bank) continue;

        // Update row hit status
        entry.rowHit = bank.state === BankState.ACTIVE && bank.openRow === entry.dramAddr.row;

        // Check if request is ready
        if (!this.isRequestReady(state, entry, bank, cycle)) {
          continue;
        }

        const priority = calculateSchedulingPriority(entry, cycle);
        if (priority < bestPriority) {
          bestPriority = priority;
          bestEntry = entry;
          bestIsWrite = isWrite;
        }
      }
    }

    if (bestEntry) {
      return { entry: bestEntry, isWrite: bestIsWrite };
    }

    return null;
  }

  /**
   * Check if a request is ready to be issued.
   */
  private isRequestReady(
    state: MemoryControllerState,
    entry: NonNullable<typeof state.readQueue[0]>,
    bank: BankStateEntry,
    cycle: number
  ): boolean {
    if (cycle < bank.readyCycle) {
      return false;
    }

    const needsActivate = bank.state === BankState.IDLE ||
      (bank.state === BankState.ACTIVE && bank.openRow !== entry.dramAddr.row);

    if (needsActivate) {
      if (bank.state === BankState.ACTIVE) {
        // Need precharge first
        return canIssueCommand(bank, DRAMCommand.PRECHARGE, cycle);
      }
      // Check tFAW constraint
      return this.checkFAW(state, entry.dramAddr.rank, cycle) &&
        canIssueCommand(bank, DRAMCommand.ACTIVATE, cycle);
    }

    // Row is open - check if can issue read/write
    const cmd = entry.request.isWrite ? DRAMCommand.WRITE : DRAMCommand.READ;
    return canIssueCommand(bank, cmd, cycle);
  }

  /**
   * Check Four Activate Window constraint.
   */
  private checkFAW(state: MemoryControllerState, rank: number, cycle: number): boolean {
    const activates = state.lastActivateCycles[rank];
    if (!activates) return true;

    // Count activates in last tFAW cycles
    let count = 0;
    for (const ac of activates) {
      if (cycle - ac < DRAM_TIMING.tFAW) {
        count++;
      }
    }

    return count < 4;
  }

  /**
   * Record an activate command for tFAW tracking.
   */
  private recordActivate(state: MemoryControllerState, rank: number, cycle: number): void {
    const activates = state.lastActivateCycles[rank];
    if (!activates) return;

    // Shift and add new activate
    activates.shift();
    activates.push(cycle);
  }

  /**
   * Issue a memory request.
   */
  private issueRequest(
    state: MemoryControllerState,
    selected: { entry: NonNullable<typeof state.readQueue[0]>; isWrite: boolean },
    cycle: number
  ): void {
    const { entry, isWrite } = selected;
    const bankIndex = getAbsoluteBankIndex(entry.dramAddr);
    const bank = state.bankStates[bankIndex];

    if (!bank) return;

    // Determine what command to issue
    if (bank.state === BankState.ACTIVE && bank.openRow !== entry.dramAddr.row) {
      // Need to precharge first
      bank.state = BankState.PRECHARGING;
      bank.readyCycle = calculateReadyCycle(DRAMCommand.PRECHARGE, cycle);
      bank.lastCommand = DRAMCommand.PRECHARGE;
      bank.lastCommandCycle = cycle;
      return;
    }

    if (bank.state === BankState.IDLE || bank.state === BankState.PRECHARGING) {
      // Wait for precharge to complete if needed
      if (bank.state === BankState.PRECHARGING && bank.readyCycle > cycle) {
        return;
      }

      // Issue activate
      bank.state = BankState.ACTIVATING;
      bank.openRow = entry.dramAddr.row;
      bank.readyCycle = calculateReadyCycle(DRAMCommand.ACTIVATE, cycle);
      bank.lastCommand = DRAMCommand.ACTIVATE;
      bank.lastCommandCycle = cycle;
      this.recordActivate(state, entry.dramAddr.rank, cycle);
      return;
    }

    if (bank.state === BankState.ACTIVATING && bank.readyCycle > cycle) {
      return;
    }

    // Update bank state if activation complete
    if (bank.state === BankState.ACTIVATING && bank.readyCycle <= cycle) {
      bank.state = BankState.ACTIVE;
    }

    // Row is open - issue read or write
    if (bank.state === BankState.ACTIVE && bank.openRow === entry.dramAddr.row) {
      const cmd = isWrite ? DRAMCommand.WRITE : DRAMCommand.READ;

      // Handle turnaround
      if (isWrite !== state.lastWasWrite && state.turnaroundCooldown === 0) {
        state.turnaroundCooldown = isWrite ? DRAM_TIMING.tRTW : DRAM_TIMING.tWTR_L;
        state.lastWasWrite = isWrite;
        return;
      }

      bank.readyCycle = calculateReadyCycle(cmd, cycle);
      bank.lastCommand = cmd;
      bank.lastCommandCycle = cycle;

      // Calculate response timing
      const responseDelay = isWrite
        ? DRAM_TIMING.tCWL + DRAM_TIMING.BURST_LENGTH
        : DRAM_TIMING.tCAS + DRAM_TIMING.BURST_LENGTH;

      // Create response
      const response = createMemoryResponse();
      response.valid = true;
      response.data = isWrite ? entry.request.data : this.simulateRead(entry.request.address);
      response.requestId = entry.request.requestId;
      response.destLevel = entry.request.sourceLevel;
      response.threadId = entry.request.threadId;
      response.readyCycle = cycle + responseDelay;

      state.responseQueue.push(response);

      // Free the queue entry
      entry.valid = false;

      state.lastWasWrite = isWrite;
    }
  }

  /**
   * Simulate reading data from DRAM.
   * In a real implementation, this would access actual memory storage.
   */
  private simulateRead(address: bigint): bigint[] {
    // Return zeros (actual data would come from memory model)
    return [0n, 0n, 0n, 0n, 0n, 0n, 0n, 0n];
  }

  /**
   * Count valid entries in a queue.
   */
  private countValidEntries(queue: RequestQueueEntry[]): number {
    let count = 0;
    for (const entry of queue) {
      if (entry && entry.valid) {
        count++;
      }
    }
    return count;
  }
}

/**
 * Create a new DRAM controller.
 */
export function createDRAMController(
  config: DRAMControllerConfig = DEFAULT_DRAM_CONFIG
): DRAMController {
  return new DRAMController(config);
}
