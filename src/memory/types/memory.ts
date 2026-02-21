// ABOUTME: Memory controller types per spec Section 5.5.
// ABOUTME: Defines DDR4-3200 timing, bank state, scheduling, DRAM interface.

/**
 * DRAM command types.
 */
export enum DRAMCommand {
  /** No operation */
  NOP = 0,
  /** Activate row (open row buffer) */
  ACTIVATE = 1,
  /** Read from open row */
  READ = 2,
  /** Write to open row */
  WRITE = 3,
  /** Precharge bank (close row buffer) */
  PRECHARGE = 4,
  /** Precharge all banks */
  PRECHARGE_ALL = 5,
  /** Refresh */
  REFRESH = 6,
  /** Self-refresh enter */
  SELF_REFRESH_ENTER = 7,
  /** Self-refresh exit */
  SELF_REFRESH_EXIT = 8,
  /** Power down enter */
  POWER_DOWN_ENTER = 9,
  /** Power down exit */
  POWER_DOWN_EXIT = 10,
}

/**
 * DDR4-3200 timing parameters per spec Section 5.5.
 * All values in memory controller cycles (1600 MHz).
 */
export const DRAM_TIMING = {
  /** RAS to CAS delay (row activate to read/write) */
  tRCD: 14,
  /** CAS latency (read command to data) */
  tCAS: 14,
  /** CAS write latency */
  tCWL: 12,
  /** Row precharge time */
  tRP: 14,
  /** Row active time (minimum) */
  tRAS: 32,
  /** Row cycle time (tRAS + tRP) */
  tRC: 46,
  /** Refresh cycle time */
  tRFC: 350,
  /** Four activate window */
  tFAW: 16,
  /** Activate to activate (same bank) */
  tRRD_S: 4,  // Different bank group
  tRRD_L: 6,  // Same bank group
  /** Write to read turnaround */
  tWTR_S: 4,
  tWTR_L: 8,
  /** Read to write turnaround */
  tRTW: 8,
  /** Write recovery time */
  tWR: 15,
  /** Refresh interval (7.8us at 1600MHz) */
  tREFI: 12480,
  /** Burst length */
  BURST_LENGTH: 8,
  /** Data bus width (bits) */
  BUS_WIDTH: 64,
} as const;

/**
 * Memory organization per spec.
 */
export const MEMORY_ORG = {
  /** Number of channels */
  CHANNELS: 1,
  /** Number of ranks per channel */
  RANKS: 2,
  /** Number of bank groups per rank */
  BANK_GROUPS: 4,
  /** Number of banks per bank group */
  BANKS_PER_GROUP: 4,
  /** Total banks per rank */
  BANKS_PER_RANK: 16,
  /** Row buffer size (bytes) */
  ROW_BUFFER_SIZE: 8192,
  /** Number of rows per bank */
  ROWS_PER_BANK: 65536,
  /** Number of columns per row */
  COLUMNS_PER_ROW: 1024,
} as const;

/**
 * Bank state.
 */
export enum BankState {
  /** Bank is idle (precharged) */
  IDLE = 0,
  /** Bank is activating */
  ACTIVATING = 1,
  /** Row buffer is open */
  ACTIVE = 2,
  /** Bank is precharging */
  PRECHARGING = 3,
  /** Bank is refreshing */
  REFRESHING = 4,
}

/**
 * Per-bank state tracking.
 */
export interface BankStateEntry {
  /** Current bank state */
  state: BankState;
  /** Currently open row (-1 if none) */
  openRow: number;
  /** Cycle when last command was issued */
  lastCommandCycle: number;
  /** Last command type */
  lastCommand: DRAMCommand;
  /** Cycle when bank will be ready for next command */
  readyCycle: number;
}

/**
 * Create initial bank state.
 */
export function createBankState(): BankStateEntry {
  return {
    state: BankState.IDLE,
    openRow: -1,
    lastCommandCycle: -1000,
    lastCommand: DRAMCommand.NOP,
    readyCycle: 0,
  };
}

/**
 * Memory request from cache hierarchy.
 */
export interface MemoryRequest {
  /** Request is valid */
  valid: boolean;
  /** Physical address */
  address: bigint;
  /** Data for writes (64 bytes = cache line) */
  data: bigint[];
  /** Request type (read/write) */
  isWrite: boolean;
  /** Source cache level (1=L1, 2=L2, 3=L3) */
  sourceLevel: number;
  /** Request ID for response matching */
  requestId: number;
  /** Thread ID */
  threadId: number;
  /** Arrival cycle */
  arrivalCycle: number;
  /** Priority (lower = higher priority) */
  priority: number;
}

/**
 * Create an invalid memory request.
 */
export function createMemoryRequest(): MemoryRequest {
  return {
    valid: false,
    address: 0n,
    data: [0n, 0n, 0n, 0n, 0n, 0n, 0n, 0n],
    isWrite: false,
    sourceLevel: 3,
    requestId: 0,
    threadId: 0,
    arrivalCycle: -1,
    priority: 0,
  };
}

/**
 * Memory response to cache hierarchy.
 */
export interface MemoryResponse {
  /** Response is valid */
  valid: boolean;
  /** Response data (64 bytes) */
  data: bigint[];
  /** Request ID for matching */
  requestId: number;
  /** Destination cache level */
  destLevel: number;
  /** Thread ID */
  threadId: number;
  /** Cycle when response is ready */
  readyCycle: number;
}

/**
 * Create an invalid memory response.
 */
export function createMemoryResponse(): MemoryResponse {
  return {
    valid: false,
    data: [0n, 0n, 0n, 0n, 0n, 0n, 0n, 0n],
    requestId: 0,
    destLevel: 0,
    threadId: 0,
    readyCycle: -1,
  };
}

/**
 * Address mapping from physical address to DRAM location.
 */
export interface DRAMAddress {
  /** Channel (0 for single channel) */
  channel: number;
  /** Rank (0-1) */
  rank: number;
  /** Bank group (0-3) */
  bankGroup: number;
  /** Bank within group (0-3) */
  bank: number;
  /** Row address */
  row: number;
  /** Column address */
  column: number;
}

/**
 * Map physical address to DRAM address.
 * Address mapping: [row | rank | bank group | bank | column | offset]
 */
export function mapPhysicalToDRAM(paddr: bigint): DRAMAddress {
  // Assuming 64-byte cache lines (6-bit offset)
  // Column: bits 12:6 (7 bits for 128 columns per cache line)
  // Bank: bits 14:13 (2 bits)
  // Bank Group: bits 16:15 (2 bits)
  // Rank: bit 17 (1 bit)
  // Row: bits 33:18 (16 bits)

  const offset = Number(paddr & 0x3Fn);  // bits 5:0
  const column = Number((paddr >> 6n) & 0x7Fn);  // bits 12:6
  const bank = Number((paddr >> 13n) & 0x3n);  // bits 14:13
  const bankGroup = Number((paddr >> 15n) & 0x3n);  // bits 16:15
  const rank = Number((paddr >> 17n) & 0x1n);  // bit 17
  const row = Number((paddr >> 18n) & 0xFFFFn);  // bits 33:18

  return {
    channel: 0,
    rank,
    bankGroup,
    bank,
    row,
    column,
  };
}

/**
 * Get absolute bank index from DRAM address.
 */
export function getAbsoluteBankIndex(addr: DRAMAddress): number {
  return addr.rank * MEMORY_ORG.BANKS_PER_RANK +
         addr.bankGroup * MEMORY_ORG.BANKS_PER_GROUP +
         addr.bank;
}

/**
 * Request queue entry.
 */
export interface RequestQueueEntry {
  /** Entry is valid */
  valid: boolean;
  /** Memory request */
  request: MemoryRequest;
  /** DRAM address (decoded) */
  dramAddr: DRAMAddress;
  /** Request is ready to issue (timing satisfied) */
  ready: boolean;
  /** Row buffer hit */
  rowHit: boolean;
  /** Age (cycles in queue) */
  age: number;
}

/**
 * Create an invalid request queue entry.
 */
export function createRequestQueueEntry(): RequestQueueEntry {
  return {
    valid: false,
    request: createMemoryRequest(),
    dramAddr: {
      channel: 0,
      rank: 0,
      bankGroup: 0,
      bank: 0,
      row: 0,
      column: 0,
    },
    ready: false,
    rowHit: false,
    age: 0,
  };
}

/**
 * Memory controller state.
 */
export interface MemoryControllerState {
  /** Per-bank state (ranks × banks per rank) */
  bankStates: BankStateEntry[];
  /** Read request queue */
  readQueue: RequestQueueEntry[];
  /** Write request queue */
  writeQueue: RequestQueueEntry[];
  /** Response queue (data returning to cache) */
  responseQueue: MemoryResponse[];
  /** Current cycle */
  currentCycle: number;
  /** Refresh counter */
  refreshCounter: number;
  /** Next bank to refresh */
  refreshBank: number;
  /** Write drain mode (prioritize writes when write queue is full) */
  writeDrainMode: boolean;
  /** Last command cycle per rank (for tFAW tracking) */
  lastActivateCycles: number[][];  // [rank][last 4 activates]
  /** Read/write turnaround state */
  lastWasWrite: boolean;
  /** Turnaround cooldown cycles remaining */
  turnaroundCooldown: number;
}

/**
 * Create initial memory controller state.
 */
export function createMemoryControllerState(): MemoryControllerState {
  const bankCount = MEMORY_ORG.RANKS * MEMORY_ORG.BANKS_PER_RANK;
  const bankStates: BankStateEntry[] = [];
  for (let i = 0; i < bankCount; i++) {
    bankStates.push(createBankState());
  }

  const readQueue: RequestQueueEntry[] = [];
  const writeQueue: RequestQueueEntry[] = [];
  for (let i = 0; i < 64; i++) {  // 64-entry queues
    readQueue.push(createRequestQueueEntry());
    writeQueue.push(createRequestQueueEntry());
  }

  const lastActivateCycles: number[][] = [];
  for (let r = 0; r < MEMORY_ORG.RANKS; r++) {
    lastActivateCycles.push([-1000, -1000, -1000, -1000]);
  }

  return {
    bankStates,
    readQueue,
    writeQueue,
    responseQueue: [],
    currentCycle: 0,
    refreshCounter: 0,
    refreshBank: 0,
    writeDrainMode: false,
    lastActivateCycles,
    lastWasWrite: false,
    turnaroundCooldown: 0,
  };
}

/**
 * FR-FCFS (First Ready - First Come First Serve) scheduling priority.
 * Returns comparison value (lower = higher priority).
 */
export function calculateSchedulingPriority(
  entry: RequestQueueEntry,
  currentCycle: number
): number {
  let priority = 0;

  // Row buffer hits have highest priority (subtract large value)
  if (entry.rowHit) {
    priority -= 10000;
  }

  // Then by age (older requests first)
  priority -= entry.age;

  // Then by original priority
  priority += entry.request.priority * 100;

  return priority;
}

/**
 * Check if a command can be issued to a bank.
 */
export function canIssueCommand(
  bank: BankStateEntry,
  command: DRAMCommand,
  currentCycle: number
): boolean {
  // Bank must be ready
  if (currentCycle < bank.readyCycle) {
    return false;
  }

  // Check state-specific constraints
  switch (command) {
    case DRAMCommand.ACTIVATE:
      return bank.state === BankState.IDLE;
    case DRAMCommand.READ:
    case DRAMCommand.WRITE:
      return bank.state === BankState.ACTIVE;
    case DRAMCommand.PRECHARGE:
      return bank.state === BankState.ACTIVE;
    case DRAMCommand.REFRESH:
      return bank.state === BankState.IDLE;
    default:
      return true;
  }
}

/**
 * Calculate when bank will be ready after issuing command.
 */
export function calculateReadyCycle(
  command: DRAMCommand,
  currentCycle: number
): number {
  switch (command) {
    case DRAMCommand.ACTIVATE:
      return currentCycle + DRAM_TIMING.tRCD;
    case DRAMCommand.READ:
      return currentCycle + DRAM_TIMING.tCAS + DRAM_TIMING.BURST_LENGTH;
    case DRAMCommand.WRITE:
      return currentCycle + DRAM_TIMING.tCWL + DRAM_TIMING.BURST_LENGTH + DRAM_TIMING.tWR;
    case DRAMCommand.PRECHARGE:
      return currentCycle + DRAM_TIMING.tRP;
    case DRAMCommand.REFRESH:
      return currentCycle + DRAM_TIMING.tRFC;
    default:
      return currentCycle;
  }
}

/**
 * Memory bandwidth statistics.
 */
export interface MemoryStats {
  /** Total read requests */
  totalReads: number;
  /** Total write requests */
  totalWrites: number;
  /** Row buffer hits */
  rowHits: number;
  /** Row buffer misses */
  rowMisses: number;
  /** Row buffer conflicts (different row open) */
  rowConflicts: number;
  /** Total cycles with data on bus */
  busUtilizationCycles: number;
  /** Total refresh cycles */
  refreshCycles: number;
  /** Average read latency (cycles) */
  averageReadLatency: number;
  /** Average write latency (cycles) */
  averageWriteLatency: number;
  /** Total latency accumulator for averaging */
  totalReadLatency: number;
  totalWriteLatency: number;
}

/**
 * Create initial memory stats.
 */
export function createMemoryStats(): MemoryStats {
  return {
    totalReads: 0,
    totalWrites: 0,
    rowHits: 0,
    rowMisses: 0,
    rowConflicts: 0,
    busUtilizationCycles: 0,
    refreshCycles: 0,
    averageReadLatency: 0,
    averageWriteLatency: 0,
    totalReadLatency: 0,
    totalWriteLatency: 0,
  };
}

/**
 * Calculate row buffer hit rate.
 */
export function getRowBufferHitRate(stats: MemoryStats): number {
  const total = stats.rowHits + stats.rowMisses + stats.rowConflicts;
  if (total === 0) return 0;
  return stats.rowHits / total;
}

/**
 * Calculate bus utilization.
 */
export function getBusUtilization(stats: MemoryStats, totalCycles: number): number {
  if (totalCycles === 0) return 0;
  return stats.busUtilizationCycles / totalCycles;
}

/**
 * Combined memory subsystem state.
 */
export interface MemorySubsystemState {
  /** Memory controller */
  controller: MemoryControllerState;
  /** Statistics */
  stats: MemoryStats;
}

/**
 * Create initial memory subsystem state.
 */
export function createMemorySubsystemState(): MemorySubsystemState {
  return {
    controller: createMemoryControllerState(),
    stats: createMemoryStats(),
  };
}
