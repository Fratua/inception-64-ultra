// ABOUTME: TLB entry and page table types per spec Section 5.4.
// ABOUTME: Defines TLB hierarchy (I-TLB, D-TLB L1/L2, STLB), Sv48 page walk.

/**
 * Page sizes supported by RISC-V Sv48.
 */
export enum PageSize {
  /** 4 KB page (12-bit offset) */
  PAGE_4K = 0,
  /** 2 MB mega-page (21-bit offset) */
  PAGE_2M = 1,
  /** 1 GB giga-page (30-bit offset) */
  PAGE_1G = 2,
  /** 512 GB tera-page (39-bit offset) - Sv48 only */
  PAGE_512G = 3,
}

/**
 * Get page size in bytes.
 */
export function getPageSizeBytes(size: PageSize): bigint {
  switch (size) {
    case PageSize.PAGE_4K: return 4096n;
    case PageSize.PAGE_2M: return 2n * 1024n * 1024n;
    case PageSize.PAGE_1G: return 1n * 1024n * 1024n * 1024n;
    case PageSize.PAGE_512G: return 512n * 1024n * 1024n * 1024n;
    default: return 4096n;
  }
}

/**
 * Get page offset bits for a page size.
 */
export function getPageOffsetBits(size: PageSize): number {
  switch (size) {
    case PageSize.PAGE_4K: return 12;
    case PageSize.PAGE_2M: return 21;
    case PageSize.PAGE_1G: return 30;
    case PageSize.PAGE_512G: return 39;
    default: return 12;
  }
}

/**
 * TLB configuration constants per spec Section 5.4.
 */
export const TLB_CONFIG = {
  /** I-TLB L1 entries */
  ITLB_L1_ENTRIES: 64,
  /** I-TLB L1 associativity */
  ITLB_L1_ASSOC: 64,  // Fully associative
  /** I-TLB L1 latency */
  ITLB_L1_LATENCY: 0,  // Parallel with tag lookup

  /** D-TLB L1 entries */
  DTLB_L1_ENTRIES: 64,
  /** D-TLB L1 associativity */
  DTLB_L1_ASSOC: 64,  // Fully associative
  /** D-TLB L1 latency */
  DTLB_L1_LATENCY: 0,  // Parallel with tag lookup

  /** D-TLB L2 entries */
  DTLB_L2_ENTRIES: 512,
  /** D-TLB L2 associativity */
  DTLB_L2_ASSOC: 4,
  /** D-TLB L2 latency */
  DTLB_L2_LATENCY: 2,

  /** Shared TLB entries */
  STLB_ENTRIES: 2048,
  /** Shared TLB associativity */
  STLB_ASSOC: 8,
  /** Shared TLB latency */
  STLB_LATENCY: 4,

  /** Page table walker concurrent walks */
  PTW_CONCURRENT: 4,  // 2 per thread
  /** PTE cache entries */
  PTE_CACHE_ENTRIES: 32,
} as const;

/**
 * Page table entry flags (RISC-V).
 */
export enum PTEFlags {
  /** Valid */
  V = 1 << 0,
  /** Readable */
  R = 1 << 1,
  /** Writable */
  W = 1 << 2,
  /** Executable */
  X = 1 << 3,
  /** User mode accessible */
  U = 1 << 4,
  /** Global (not flushed on ASID change) */
  G = 1 << 5,
  /** Accessed */
  A = 1 << 6,
  /** Dirty */
  D = 1 << 7,
}

/**
 * TLB entry permission flags.
 */
export interface TLBPermissions {
  /** Readable */
  read: boolean;
  /** Writable */
  write: boolean;
  /** Executable */
  execute: boolean;
  /** User mode accessible */
  user: boolean;
  /** Global (not flushed on ASID change) */
  global: boolean;
}

/**
 * Create default (no permission) TLB permissions.
 */
export function createTLBPermissions(): TLBPermissions {
  return {
    read: false,
    write: false,
    execute: false,
    user: false,
    global: false,
  };
}

/**
 * TLB entry per spec Section 5.4.
 */
export interface TLBEntry {
  /** Entry is valid */
  valid: boolean;
  /** Virtual page number (VPN) */
  vpn: bigint;
  /** Physical page number (PPN) */
  ppn: bigint;
  /** Address space identifier */
  asid: number;
  /** Page size */
  pageSize: PageSize;
  /** Permissions */
  permissions: TLBPermissions;
  /** LRU counter for replacement */
  lruCounter: number;
}

/**
 * Create an invalid TLB entry.
 */
export function createTLBEntry(): TLBEntry {
  return {
    valid: false,
    vpn: 0n,
    ppn: 0n,
    asid: 0,
    pageSize: PageSize.PAGE_4K,
    permissions: createTLBPermissions(),
    lruCounter: 0,
  };
}

/**
 * TLB configuration interface.
 */
export interface TLBConfig {
  /** Number of entries */
  entries: number;
  /** Associativity (entries = ways for fully associative) */
  associativity: number;
  /** Number of sets */
  sets: number;
  /** Access latency in cycles */
  latency: number;
  /** Supports huge pages */
  supportsHugePages: boolean;
}

/**
 * TLB set containing multiple entries (ways).
 */
export interface TLBSet {
  /** TLB entries for each way */
  entries: TLBEntry[];
  /** Number of ways */
  wayCount: number;
}

/**
 * Create a TLB set with specified number of ways.
 */
export function createTLBSet(wayCount: number): TLBSet {
  const entries: TLBEntry[] = [];
  for (let i = 0; i < wayCount; i++) {
    entries.push(createTLBEntry());
  }
  return {
    entries,
    wayCount,
  };
}

/**
 * TLB lookup result.
 */
export interface TLBLookupResult {
  /** Hit in TLB */
  hit: boolean;
  /** Physical page number */
  ppn: bigint;
  /** Page size */
  pageSize: PageSize;
  /** Permissions */
  permissions: TLBPermissions;
  /** Permission fault occurred */
  fault: boolean;
  /** Fault type */
  faultType: TLBFaultType;
  /** Hit way (for update) */
  hitWay: number;
}

/**
 * TLB fault types.
 */
export enum TLBFaultType {
  /** No fault */
  NONE = 0,
  /** Page not present */
  PAGE_FAULT = 1,
  /** Permission violation - read */
  READ_FAULT = 2,
  /** Permission violation - write */
  WRITE_FAULT = 3,
  /** Permission violation - execute */
  EXEC_FAULT = 4,
  /** User/supervisor mismatch */
  PRIVILEGE_FAULT = 5,
}

/**
 * Create a miss lookup result.
 */
export function createTLBMissResult(): TLBLookupResult {
  return {
    hit: false,
    ppn: 0n,
    pageSize: PageSize.PAGE_4K,
    permissions: createTLBPermissions(),
    fault: false,
    faultType: TLBFaultType.NONE,
    hitWay: -1,
  };
}

/**
 * Page Table Entry (PTE) for Sv48.
 */
export interface PageTableEntry {
  /** Physical page number */
  ppn: bigint;
  /** RSW (reserved for software) */
  rsw: number;
  /** Dirty bit */
  dirty: boolean;
  /** Accessed bit */
  accessed: boolean;
  /** Global bit */
  global: boolean;
  /** User bit */
  user: boolean;
  /** Execute bit */
  execute: boolean;
  /** Write bit */
  write: boolean;
  /** Read bit */
  read: boolean;
  /** Valid bit */
  valid: boolean;
}

/**
 * Create an invalid PTE.
 */
export function createPTE(): PageTableEntry {
  return {
    ppn: 0n,
    rsw: 0,
    dirty: false,
    accessed: false,
    global: false,
    user: false,
    execute: false,
    write: false,
    read: false,
    valid: false,
  };
}

/**
 * Parse a 64-bit PTE value into a PageTableEntry.
 */
export function parsePTE(value: bigint): PageTableEntry {
  return {
    ppn: (value >> 10n) & ((1n << 44n) - 1n),
    rsw: Number((value >> 8n) & 0x3n),
    dirty: Boolean((value >> 7n) & 1n),
    accessed: Boolean((value >> 6n) & 1n),
    global: Boolean((value >> 5n) & 1n),
    user: Boolean((value >> 4n) & 1n),
    execute: Boolean((value >> 3n) & 1n),
    write: Boolean((value >> 2n) & 1n),
    read: Boolean((value >> 1n) & 1n),
    valid: Boolean(value & 1n),
  };
}

/**
 * Check if PTE is a leaf (has R, W, or X set).
 */
export function pteIsLeaf(pte: PageTableEntry): boolean {
  return pte.read || pte.write || pte.execute;
}

/**
 * Check if PTE is a valid pointer to next level.
 */
export function pteIsPointer(pte: PageTableEntry): boolean {
  return pte.valid && !pteIsLeaf(pte);
}

/**
 * Page table walker state.
 */
export enum PTWState {
  /** Walker is idle */
  IDLE = 0,
  /** Fetching PTE at level 3 (root) */
  LEVEL3 = 1,
  /** Fetching PTE at level 2 */
  LEVEL2 = 2,
  /** Fetching PTE at level 1 */
  LEVEL1 = 3,
  /** Fetching PTE at level 0 (leaf) */
  LEVEL0 = 4,
  /** Walk complete, delivering result */
  COMPLETE = 5,
  /** Walk failed with fault */
  FAULT = 6,
}

/**
 * Page table walk request.
 */
export interface PTWRequest {
  /** Request is valid */
  valid: boolean;
  /** Virtual address to translate */
  vaddr: bigint;
  /** Access type (0=load, 1=store, 2=fetch) */
  accessType: number;
  /** Thread ID */
  threadId: number;
  /** Requestor ID (for response routing) */
  requestorId: number;
  /** ASID for translation */
  asid: number;
  /** Supervisor mode access */
  supervisorMode: boolean;
}

/**
 * Create an invalid PTW request.
 */
export function createPTWRequest(): PTWRequest {
  return {
    valid: false,
    vaddr: 0n,
    accessType: 0,
    threadId: 0,
    requestorId: 0,
    asid: 0,
    supervisorMode: false,
  };
}

/**
 * Page table walker context for one concurrent walk.
 */
export interface PTWContext {
  /** Walker ID (0-3) */
  id: number;
  /** Current state */
  state: PTWState;
  /** Original request */
  request: PTWRequest;
  /** Current level being accessed (3=root, 0=leaf) */
  currentLevel: number;
  /** Current PTE physical address */
  pteAddr: bigint;
  /** Root page table base (satp.ppn << 12) */
  rootBase: bigint;
  /** Accumulated PPN from walk */
  accumulatedPPN: bigint;
  /** Walk result (valid when state=COMPLETE or FAULT) */
  result: TLBLookupResult;
  /** Cycle when walk started */
  startCycle: number;
}

/**
 * Create an idle PTW context.
 */
export function createPTWContext(id: number): PTWContext {
  return {
    id,
    state: PTWState.IDLE,
    request: createPTWRequest(),
    currentLevel: 3,
    pteAddr: 0n,
    rootBase: 0n,
    accumulatedPPN: 0n,
    result: createTLBMissResult(),
    startCycle: -1,
  };
}

/**
 * PTE cache entry for caching intermediate page table entries.
 */
export interface PTECacheEntry {
  /** Entry is valid */
  valid: boolean;
  /** Virtual address bits used for this entry */
  vaddrBits: bigint;
  /** Level of this PTE (3=root, 0=leaf) */
  level: number;
  /** ASID */
  asid: number;
  /** Cached PPN (pointer to next level or final translation) */
  ppn: bigint;
  /** LRU counter */
  lruCounter: number;
}

/**
 * Create an invalid PTE cache entry.
 */
export function createPTECacheEntry(): PTECacheEntry {
  return {
    valid: false,
    vaddrBits: 0n,
    level: 0,
    asid: 0,
    ppn: 0n,
    lruCounter: 0,
  };
}

/**
 * I-TLB L1 state (64 entries, fully associative).
 */
export interface ITLBL1State {
  /** TLB entries */
  entries: TLBEntry[];
  /** Number of valid entries */
  validCount: number;
}

/**
 * Create initial I-TLB L1 state.
 */
export function createITLBL1State(): ITLBL1State {
  const entries: TLBEntry[] = [];
  for (let i = 0; i < TLB_CONFIG.ITLB_L1_ENTRIES; i++) {
    entries.push(createTLBEntry());
  }
  return {
    entries,
    validCount: 0,
  };
}

/**
 * D-TLB L1 state (64 entries, fully associative).
 */
export interface DTLBL1State {
  /** TLB entries */
  entries: TLBEntry[];
  /** Number of valid entries */
  validCount: number;
}

/**
 * Create initial D-TLB L1 state.
 */
export function createDTLBL1State(): DTLBL1State {
  const entries: TLBEntry[] = [];
  for (let i = 0; i < TLB_CONFIG.DTLB_L1_ENTRIES; i++) {
    entries.push(createTLBEntry());
  }
  return {
    entries,
    validCount: 0,
  };
}

/**
 * D-TLB L2 state (512 entries, 4-way set-associative).
 */
export interface DTLBL2State {
  /** TLB sets */
  sets: TLBSet[];
  /** Number of sets */
  setCount: number;
}

/**
 * Create initial D-TLB L2 state.
 */
export function createDTLBL2State(): DTLBL2State {
  const setCount = TLB_CONFIG.DTLB_L2_ENTRIES / TLB_CONFIG.DTLB_L2_ASSOC;
  const sets: TLBSet[] = [];
  for (let i = 0; i < setCount; i++) {
    sets.push(createTLBSet(TLB_CONFIG.DTLB_L2_ASSOC));
  }
  return {
    sets,
    setCount,
  };
}

/**
 * Shared TLB state (2048 entries, 8-way set-associative).
 */
export interface STLBState {
  /** TLB sets */
  sets: TLBSet[];
  /** Number of sets */
  setCount: number;
}

/**
 * Create initial Shared TLB state.
 */
export function createSTLBState(): STLBState {
  const setCount = TLB_CONFIG.STLB_ENTRIES / TLB_CONFIG.STLB_ASSOC;
  const sets: TLBSet[] = [];
  for (let i = 0; i < setCount; i++) {
    sets.push(createTLBSet(TLB_CONFIG.STLB_ASSOC));
  }
  return {
    sets,
    setCount,
  };
}

/**
 * Page table walker unit state.
 */
export interface PTWUnitState {
  /** Concurrent walk contexts */
  contexts: PTWContext[];
  /** PTE cache */
  pteCache: PTECacheEntry[];
  /** Root page table base address (from satp CSR) */
  rootBase: bigint;
  /** Current ASID (from satp CSR) */
  currentASID: number;
  /** Pending requests */
  pendingRequests: PTWRequest[];
}

/**
 * Create initial PTW unit state.
 */
export function createPTWUnitState(): PTWUnitState {
  const contexts: PTWContext[] = [];
  for (let i = 0; i < TLB_CONFIG.PTW_CONCURRENT; i++) {
    contexts.push(createPTWContext(i));
  }
  const pteCache: PTECacheEntry[] = [];
  for (let i = 0; i < TLB_CONFIG.PTE_CACHE_ENTRIES; i++) {
    pteCache.push(createPTECacheEntry());
  }
  return {
    contexts,
    pteCache,
    rootBase: 0n,
    currentASID: 0,
    pendingRequests: [],
  };
}

/**
 * Complete TLB hierarchy state.
 */
export interface TLBHierarchyState {
  /** I-TLB L1 (per thread) */
  itlbL1: [ITLBL1State, ITLBL1State];
  /** D-TLB L1 (per thread) */
  dtlbL1: [DTLBL1State, DTLBL1State];
  /** D-TLB L2 (shared) */
  dtlbL2: DTLBL2State;
  /** Shared TLB (L3) */
  stlb: STLBState;
  /** Page table walker */
  ptw: PTWUnitState;
}

/**
 * Create initial TLB hierarchy state.
 */
export function createTLBHierarchyState(): TLBHierarchyState {
  return {
    itlbL1: [createITLBL1State(), createITLBL1State()],
    dtlbL1: [createDTLBL1State(), createDTLBL1State()],
    dtlbL2: createDTLBL2State(),
    stlb: createSTLBState(),
    ptw: createPTWUnitState(),
  };
}

/**
 * Extract VPN from virtual address for Sv48.
 * Sv48: 4 levels, 9 bits per level, 12-bit offset.
 * VPN[3] = bits 47:39, VPN[2] = bits 38:30, VPN[1] = bits 29:21, VPN[0] = bits 20:12
 */
export function getVPN(vaddr: bigint, level: number): bigint {
  const shift = 12 + level * 9;
  return (vaddr >> BigInt(shift)) & 0x1FFn;
}

/**
 * Extract full VPN from virtual address for Sv48.
 */
export function getFullVPN(vaddr: bigint): bigint {
  return (vaddr >> 12n) & ((1n << 36n) - 1n);
}

/**
 * Calculate PTE address for a given level.
 */
export function getPTEAddr(baseAddr: bigint, vaddr: bigint, level: number): bigint {
  const vpn = getVPN(vaddr, level);
  return baseAddr + (vpn << 3n);  // 8 bytes per PTE
}

/**
 * TLB flush types for SFENCE.VMA instruction.
 */
export enum TLBFlushType {
  /** Flush all entries */
  FLUSH_ALL = 0,
  /** Flush by ASID only */
  FLUSH_ASID = 1,
  /** Flush by virtual address only */
  FLUSH_VADDR = 2,
  /** Flush by ASID and virtual address */
  FLUSH_ASID_VADDR = 3,
}

/**
 * TLB flush request.
 */
export interface TLBFlushRequest {
  /** Flush type */
  type: TLBFlushType;
  /** ASID to flush (if applicable) */
  asid: number;
  /** Virtual address to flush (if applicable) */
  vaddr: bigint;
}

/**
 * Create a flush-all request.
 */
export function createTLBFlushAll(): TLBFlushRequest {
  return {
    type: TLBFlushType.FLUSH_ALL,
    asid: 0,
    vaddr: 0n,
  };
}
