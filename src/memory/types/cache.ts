// ABOUTME: Cache line, set, way definitions per spec Section 5.
// ABOUTME: Defines L1/L2/L3 cache structures, MESI coherence, MSHRs, write buffers.

/**
 * MESI cache line states for coherence protocol.
 */
export enum CacheLineState {
  /** Invalid - cache line is not valid */
  INVALID = 0,
  /** Shared - clean copy, may exist in other caches */
  SHARED = 1,
  /** Exclusive - clean copy, only copy in system */
  EXCLUSIVE = 2,
  /** Modified - dirty copy, only copy in system */
  MODIFIED = 3,
}

/**
 * Get human-readable cache state name.
 */
export function getCacheStateName(state: CacheLineState): string {
  const names: Record<CacheLineState, string> = {
    [CacheLineState.INVALID]: 'Invalid',
    [CacheLineState.SHARED]: 'Shared',
    [CacheLineState.EXCLUSIVE]: 'Exclusive',
    [CacheLineState.MODIFIED]: 'Modified',
  };
  return names[state];
}

/**
 * Cache line size constants per spec Section 5.
 */
export const CACHE_LINE_SIZE = 64;  // 64 bytes per line
export const CACHE_LINE_BITS = 6;   // log2(64)

/**
 * L1 Instruction Cache configuration per spec Section 5.1.
 */
export const L1I_CONFIG = {
  /** Total size in bytes */
  SIZE: 64 * 1024,  // 64 KB
  /** Associativity (ways) */
  WAYS: 8,
  /** Number of sets */
  SETS: 128,  // 64KB / (8 ways * 64 byte line)
  /** Hit latency in cycles */
  HIT_LATENCY: 3,
  /** Fetch bandwidth (bytes per cycle) */
  FETCH_BANDWIDTH: 32,
  /** Number of MSHRs */
  MSHR_ENTRIES: 8,
  /** Tag bits (64-bit address: 64 - 6 (line) - 7 (set) = 51) */
  TAG_BITS: 51,
  /** Set index bits */
  SET_BITS: 7,
} as const;

/**
 * L1 Data Cache configuration per spec Section 5.2.
 */
export const L1D_CONFIG = {
  /** Total size in bytes */
  SIZE: 64 * 1024,  // 64 KB
  /** Associativity (ways) */
  WAYS: 8,
  /** Number of sets */
  SETS: 128,  // 64KB / (8 ways * 64 byte line)
  /** Hit latency in cycles */
  HIT_LATENCY: 4,
  /** Number of load ports */
  LOAD_PORTS: 2,
  /** Number of store ports */
  STORE_PORTS: 1,
  /** Number of MSHRs */
  MSHR_ENTRIES: 16,
  /** Write buffer entries */
  WRITE_BUFFER_ENTRIES: 8,
  /** Tag bits */
  TAG_BITS: 51,
  /** Set index bits */
  SET_BITS: 7,
} as const;

/**
 * L2 Unified Cache configuration per spec Section 5.3.
 */
export const L2_CONFIG = {
  /** Total size in bytes */
  SIZE: 512 * 1024,  // 512 KB
  /** Associativity (ways) */
  WAYS: 16,
  /** Number of sets */
  SETS: 512,  // 512KB / (16 ways * 64 byte line)
  /** Hit latency in cycles */
  HIT_LATENCY: 12,
  /** Number of MSHRs */
  MSHR_ENTRIES: 32,
  /** Tag bits (64 - 6 - 9 = 49) */
  TAG_BITS: 49,
  /** Set index bits */
  SET_BITS: 9,
} as const;

/**
 * L3 Unified Cache configuration per spec Section 5.3.
 */
export const L3_CONFIG = {
  /** Total size in bytes */
  SIZE: 4 * 1024 * 1024,  // 4 MB
  /** Associativity (ways) */
  WAYS: 16,
  /** Number of sets */
  SETS: 4096,  // 4MB / (16 ways * 64 byte line)
  /** Hit latency in cycles */
  HIT_LATENCY: 36,
  /** Number of MSHRs */
  MSHR_ENTRIES: 64,
  /** Tag bits (64 - 6 - 12 = 46) */
  TAG_BITS: 46,
  /** Set index bits */
  SET_BITS: 12,
  /** Inclusive of L1+L2 */
  INCLUSIVE: true,
} as const;

/**
 * Cache line data storage.
 * 64 bytes = 512 bits stored as 8 x 64-bit words.
 */
export interface CacheLineData {
  /** 8 x 64-bit words */
  words: bigint[];
}

/**
 * Create empty cache line data.
 */
export function createCacheLineData(): CacheLineData {
  return {
    words: [0n, 0n, 0n, 0n, 0n, 0n, 0n, 0n],
  };
}

/**
 * Cache line entry.
 */
export interface CacheLine {
  /** Tag bits */
  tag: bigint;
  /** Line data (64 bytes) */
  data: CacheLineData;
  /** MESI state */
  state: CacheLineState;
  /** LRU counter for replacement */
  lruCounter: number;
}

/**
 * Create an invalid cache line.
 */
export function createCacheLine(): CacheLine {
  return {
    tag: 0n,
    data: createCacheLineData(),
    state: CacheLineState.INVALID,
    lruCounter: 0,
  };
}

/**
 * Cache set containing multiple ways.
 */
export interface CacheSet {
  /** Cache lines for each way */
  ways: CacheLine[];
  /** Number of ways */
  wayCount: number;
}

/**
 * Create a cache set with specified number of ways.
 */
export function createCacheSet(wayCount: number): CacheSet {
  const ways: CacheLine[] = [];
  for (let i = 0; i < wayCount; i++) {
    ways.push(createCacheLine());
  }
  return {
    ways,
    wayCount,
  };
}

/**
 * Cache configuration interface.
 */
export interface CacheConfig {
  /** Total size in bytes */
  size: number;
  /** Associativity (ways) */
  ways: number;
  /** Number of sets */
  sets: number;
  /** Cache line size */
  lineSize: number;
  /** Hit latency in cycles */
  hitLatency: number;
  /** Number of ports (read or write ports) */
  ports: number;
  /** Number of MSHRs */
  mshrEntries: number;
  /** Tag bits */
  tagBits: number;
  /** Set index bits */
  setBits: number;
}

/**
 * MSHR (Miss Status Handling Register) entry state.
 */
export enum MSHRState {
  /** Entry is free/invalid */
  INVALID = 0,
  /** Waiting for lower level response */
  PENDING = 1,
  /** Data received, filling cache */
  FILLING = 2,
  /** Waiting for writeback to complete */
  WRITEBACK = 3,
}

/**
 * MSHR entry for tracking outstanding cache misses.
 */
export interface MSHREntry {
  /** Entry index */
  index: number;
  /** Entry state */
  state: MSHRState;
  /** Physical address (aligned to cache line) */
  address: bigint;
  /** Target set index */
  setIndex: number;
  /** Target way (selected after allocation) */
  way: number;
  /** Subblock valid bits (for critical-word-first) */
  subblockValid: number;
  /** Requestor thread ID */
  threadId: number;
  /** Request type (load=0, store=1, prefetch=2) */
  requestType: number;
  /** Waiters - indices of requests blocked on this MSHR */
  waiters: number[];
  /** Cycle when request was initiated */
  requestCycle: number;
}

/**
 * Create an invalid MSHR entry.
 */
export function createMSHREntry(index: number): MSHREntry {
  return {
    index,
    state: MSHRState.INVALID,
    address: 0n,
    setIndex: 0,
    way: 0,
    subblockValid: 0,
    threadId: 0,
    requestType: 0,
    waiters: [],
    requestCycle: -1,
  };
}

/**
 * MSHR array state.
 */
export interface MSHRState2 {
  /** All MSHR entries */
  entries: MSHREntry[];
  /** Number of active entries */
  activeCount: number;
  /** Free list of available entry indices */
  freeList: number[];
}

/**
 * Create initial MSHR state.
 */
export function createMSHRState(entryCount: number): MSHRState2 {
  const entries: MSHREntry[] = [];
  const freeList: number[] = [];
  for (let i = 0; i < entryCount; i++) {
    entries.push(createMSHREntry(i));
    freeList.push(i);
  }
  return {
    entries,
    activeCount: 0,
    freeList,
  };
}

/**
 * Write buffer entry for coalescing stores.
 */
export interface WriteBufferEntry {
  /** Entry is valid */
  valid: boolean;
  /** Physical address (cache line aligned) */
  address: bigint;
  /** Data to write */
  data: CacheLineData;
  /** Byte enable mask (64 bits, one per byte) */
  byteMask: bigint;
  /** Thread ID */
  threadId: number;
  /** Cycle when entry was allocated */
  allocCycle: number;
  /** Entry is ready to commit */
  ready: boolean;
}

/**
 * Create an invalid write buffer entry.
 */
export function createWriteBufferEntry(): WriteBufferEntry {
  return {
    valid: false,
    address: 0n,
    data: createCacheLineData(),
    byteMask: 0n,
    threadId: 0,
    allocCycle: -1,
    ready: false,
  };
}

/**
 * Write buffer state.
 */
export interface WriteBufferState {
  /** All write buffer entries */
  entries: WriteBufferEntry[];
  /** Head pointer (oldest entry) */
  head: number;
  /** Tail pointer (next to allocate) */
  tail: number;
  /** Number of valid entries */
  count: number;
  /** Maximum entries */
  maxEntries: number;
}

/**
 * Create initial write buffer state.
 */
export function createWriteBufferState(maxEntries: number): WriteBufferState {
  const entries: WriteBufferEntry[] = [];
  for (let i = 0; i < maxEntries; i++) {
    entries.push(createWriteBufferEntry());
  }
  return {
    entries,
    head: 0,
    tail: 0,
    count: 0,
    maxEntries,
  };
}

/**
 * LRU replacement state for a cache set.
 */
export interface LRUState {
  /** Per-way age counters (higher = more recently used) */
  ages: number[];
  /** Number of ways */
  wayCount: number;
}

/**
 * Create initial LRU state.
 */
export function createLRUState(wayCount: number): LRUState {
  const ages: number[] = [];
  for (let i = 0; i < wayCount; i++) {
    ages.push(i);  // Initial ages 0, 1, 2, ...
  }
  return {
    ages,
    wayCount,
  };
}

/**
 * Find LRU victim (way with lowest age).
 */
export function findLRUVictim(state: LRUState): number {
  let minAge = state.ages[0];
  let minWay = 0;
  if (minAge === undefined) {
    return 0;
  }
  for (let i = 1; i < state.wayCount; i++) {
    const age = state.ages[i];
    if (age !== undefined && age < minAge) {
      minAge = age;
      minWay = i;
    }
  }
  return minWay;
}

/**
 * Update LRU state on access to specified way.
 */
export function updateLRU(state: LRUState, accessedWay: number): void {
  const accessedAge = state.ages[accessedWay];
  if (accessedAge === undefined) {
    return;
  }
  for (let i = 0; i < state.wayCount; i++) {
    const age = state.ages[i];
    if (age !== undefined && age > accessedAge) {
      state.ages[i] = age - 1;
    }
  }
  state.ages[accessedWay] = state.wayCount - 1;
}

/**
 * Cache request type.
 */
export enum CacheRequestType {
  /** Load request */
  LOAD = 0,
  /** Store request */
  STORE = 1,
  /** Instruction fetch */
  IFETCH = 2,
  /** Prefetch request */
  PREFETCH = 3,
  /** Writeback (eviction) */
  WRITEBACK = 4,
  /** Invalidate request */
  INVALIDATE = 5,
}

/**
 * Cache request from upper level.
 */
export interface CacheRequest {
  /** Request is valid */
  valid: boolean;
  /** Request type */
  type: CacheRequestType;
  /** Physical address */
  address: bigint;
  /** Data for stores */
  data: bigint;
  /** Byte mask for stores */
  byteMask: number;
  /** Size in bytes (1, 2, 4, 8) */
  size: number;
  /** Thread ID */
  threadId: number;
  /** Requestor ID (LQ/SQ index, etc.) */
  requestorId: number;
}

/**
 * Create an invalid cache request.
 */
export function createCacheRequest(): CacheRequest {
  return {
    valid: false,
    type: CacheRequestType.LOAD,
    address: 0n,
    data: 0n,
    byteMask: 0,
    size: 0,
    threadId: 0,
    requestorId: 0,
  };
}

/**
 * Cache response to upper level.
 */
export interface CacheResponse {
  /** Response is valid */
  valid: boolean;
  /** Hit in cache */
  hit: boolean;
  /** Loaded data */
  data: bigint;
  /** Request that generated this response */
  requestorId: number;
  /** Thread ID */
  threadId: number;
  /** Exception occurred (e.g., access fault) */
  exception: boolean;
  /** Exception cause */
  exceptionCause: number;
}

/**
 * Create an invalid cache response.
 */
export function createCacheResponse(): CacheResponse {
  return {
    valid: false,
    hit: false,
    data: 0n,
    requestorId: 0,
    threadId: 0,
    exception: false,
    exceptionCause: 0,
  };
}

/**
 * Extract set index from address.
 */
export function getSetIndex(address: bigint, setBits: number): number {
  const mask = (1n << BigInt(setBits)) - 1n;
  return Number((address >> BigInt(CACHE_LINE_BITS)) & mask);
}

/**
 * Extract tag from address.
 */
export function getTag(address: bigint, setBits: number): bigint {
  return address >> BigInt(CACHE_LINE_BITS + setBits);
}

/**
 * Extract cache line offset from address.
 */
export function getLineOffset(address: bigint): number {
  return Number(address & BigInt(CACHE_LINE_SIZE - 1));
}

/**
 * Reconstruct address from tag and set index.
 */
export function reconstructAddress(tag: bigint, setIndex: number, setBits: number): bigint {
  return (tag << BigInt(CACHE_LINE_BITS + setBits)) |
         (BigInt(setIndex) << BigInt(CACHE_LINE_BITS));
}

/**
 * Complete L1 instruction cache state.
 */
export interface L1ICacheState {
  /** Cache sets */
  sets: CacheSet[];
  /** LRU state per set */
  lruState: LRUState[];
  /** MSHRs */
  mshr: MSHRState2;
  /** Configuration */
  config: typeof L1I_CONFIG;
}

/**
 * Create initial L1I cache state.
 */
export function createL1ICacheState(): L1ICacheState {
  const sets: CacheSet[] = [];
  const lruState: LRUState[] = [];
  for (let i = 0; i < L1I_CONFIG.SETS; i++) {
    sets.push(createCacheSet(L1I_CONFIG.WAYS));
    lruState.push(createLRUState(L1I_CONFIG.WAYS));
  }
  return {
    sets,
    lruState,
    mshr: createMSHRState(L1I_CONFIG.MSHR_ENTRIES),
    config: L1I_CONFIG,
  };
}

/**
 * Complete L1 data cache state.
 */
export interface L1DCacheState {
  /** Cache sets */
  sets: CacheSet[];
  /** LRU state per set */
  lruState: LRUState[];
  /** MSHRs */
  mshr: MSHRState2;
  /** Write buffer */
  writeBuffer: WriteBufferState;
  /** Configuration */
  config: typeof L1D_CONFIG;
}

/**
 * Create initial L1D cache state.
 */
export function createL1DCacheState(): L1DCacheState {
  const sets: CacheSet[] = [];
  const lruState: LRUState[] = [];
  for (let i = 0; i < L1D_CONFIG.SETS; i++) {
    sets.push(createCacheSet(L1D_CONFIG.WAYS));
    lruState.push(createLRUState(L1D_CONFIG.WAYS));
  }
  return {
    sets,
    lruState,
    mshr: createMSHRState(L1D_CONFIG.MSHR_ENTRIES),
    writeBuffer: createWriteBufferState(L1D_CONFIG.WRITE_BUFFER_ENTRIES),
    config: L1D_CONFIG,
  };
}

/**
 * Complete L2 cache state.
 */
export interface L2CacheState {
  /** Cache sets */
  sets: CacheSet[];
  /** LRU state per set */
  lruState: LRUState[];
  /** MSHRs */
  mshr: MSHRState2;
  /** Configuration */
  config: typeof L2_CONFIG;
}

/**
 * Create initial L2 cache state.
 */
export function createL2CacheState(): L2CacheState {
  const sets: CacheSet[] = [];
  const lruState: LRUState[] = [];
  for (let i = 0; i < L2_CONFIG.SETS; i++) {
    sets.push(createCacheSet(L2_CONFIG.WAYS));
    lruState.push(createLRUState(L2_CONFIG.WAYS));
  }
  return {
    sets,
    lruState,
    mshr: createMSHRState(L2_CONFIG.MSHR_ENTRIES),
    config: L2_CONFIG,
  };
}

/**
 * Complete L3 cache state.
 */
export interface L3CacheState {
  /** Cache sets */
  sets: CacheSet[];
  /** LRU state per set */
  lruState: LRUState[];
  /** MSHRs */
  mshr: MSHRState2;
  /** Inclusion tracking for back-invalidation */
  inclusionDirectory: Map<bigint, number[]>;  // address -> [L1/L2 cache IDs]
  /** Configuration */
  config: typeof L3_CONFIG;
}

/**
 * Create initial L3 cache state.
 */
export function createL3CacheState(): L3CacheState {
  const sets: CacheSet[] = [];
  const lruState: LRUState[] = [];
  for (let i = 0; i < L3_CONFIG.SETS; i++) {
    sets.push(createCacheSet(L3_CONFIG.WAYS));
    lruState.push(createLRUState(L3_CONFIG.WAYS));
  }
  return {
    sets,
    lruState,
    mshr: createMSHRState(L3_CONFIG.MSHR_ENTRIES),
    inclusionDirectory: new Map(),
    config: L3_CONFIG,
  };
}

/**
 * Combined cache hierarchy state.
 */
export interface CacheHierarchyState {
  /** L1 Instruction Cache */
  l1i: L1ICacheState;
  /** L1 Data Cache */
  l1d: L1DCacheState;
  /** L2 Unified Cache */
  l2: L2CacheState;
  /** L3 Unified Cache */
  l3: L3CacheState;
}

/**
 * Create initial cache hierarchy state.
 */
export function createCacheHierarchyState(): CacheHierarchyState {
  return {
    l1i: createL1ICacheState(),
    l1d: createL1DCacheState(),
    l2: createL2CacheState(),
    l3: createL3CacheState(),
  };
}
