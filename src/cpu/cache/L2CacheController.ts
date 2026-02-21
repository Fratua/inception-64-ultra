// ABOUTME: L2 Unified Cache controller with 512KB, 16-way, 12-cycle hit latency.
// ABOUTME: Handles requests from L1I and L1D caches, MSHR allocation, and L3 interface.

import {
  type L2CacheState,
  type CacheLine,
  type CacheRequest,
  type CacheResponse,
  type MSHREntry,
  CacheLineState,
  CacheRequestType,
  MSHRState,
  L2_CONFIG,
  CACHE_LINE_SIZE,
  CACHE_LINE_BITS,
  getSetIndex,
  getTag,
  getLineOffset,
  findLRUVictim,
  updateLRU,
  createCacheResponse,
  createCacheLineData,
} from '@/memory/types/cache';

/**
 * L2 cache access result.
 */
export interface L2CacheResult {
  /** Access completed this cycle */
  completed: boolean;
  /** Cache hit */
  hit: boolean;
  /** Loaded data (cache line) */
  data: bigint[];
  /** MSHR allocated (for misses) */
  mshrAllocated: boolean;
  /** MSHR index (-1 if none) */
  mshrIndex: number;
  /** Cycles until data available */
  latency: number;
  /** Blocked (no MSHR available) */
  blocked: boolean;
  /** Block reason */
  blockReason: string;
  /** Writeback required */
  writebackRequired: boolean;
  /** Writeback address */
  writebackAddress: bigint;
  /** Writeback data */
  writebackData: bigint[];
}

/**
 * L2 cache statistics.
 */
export interface L2Stats {
  /** Total accesses */
  accesses: bigint;
  /** Hits */
  hits: bigint;
  /** Misses */
  misses: bigint;
  /** MSHR hits (miss already pending) */
  mshrHits: bigint;
  /** Writebacks to L3 */
  writebacks: bigint;
}

/**
 * L2 Cache Controller.
 *
 * Features:
 * - 512KB, 16-way set associative
 * - 12-cycle hit latency
 * - MESI coherence protocol
 * - 32 MSHRs for outstanding misses
 * - Arbitration between L1I and L1D requests
 */
export class L2CacheController {
  private currentCycle: number = 0;

  /** Statistics */
  private stats: L2Stats = {
    accesses: 0n,
    hits: 0n,
    misses: 0n,
    mshrHits: 0n,
    writebacks: 0n,
  };

  /**
   * Process a request from L1 cache.
   */
  access(
    cache: L2CacheState,
    request: CacheRequest,
    cycle: number
  ): L2CacheResult {
    this.currentCycle = cycle;
    this.stats.accesses++;

    const setIndex = getSetIndex(request.address, L2_CONFIG.SET_BITS);
    const tag = getTag(request.address, L2_CONFIG.SET_BITS);
    const offset = getLineOffset(request.address);

    const set = cache.sets[setIndex];
    const lruState = cache.lruState[setIndex];

    if (!set || !lruState) {
      return this.createBlockedResult('Invalid set index');
    }

    // Check for hit
    for (let way = 0; way < set.wayCount; way++) {
      const line = set.ways[way];
      if (!line) continue;

      if (line.state !== CacheLineState.INVALID && line.tag === tag) {
        // Cache hit
        this.stats.hits++;
        updateLRU(lruState, way);

        if (request.type === CacheRequestType.STORE) {
          // Update data for stores
          this.writeLine(line, offset, request.data, request.size);
          line.state = CacheLineState.MODIFIED;
        }

        return {
          completed: true,
          hit: true,
          data: [...line.data.words],
          mshrAllocated: false,
          mshrIndex: -1,
          latency: L2_CONFIG.HIT_LATENCY,
          blocked: false,
          blockReason: '',
          writebackRequired: false,
          writebackAddress: 0n,
          writebackData: [],
        };
      }
    }

    // Cache miss
    this.stats.misses++;

    // Check if MSHR already tracking this address
    const lineAddress = request.address & ~BigInt(CACHE_LINE_SIZE - 1);
    const existingMshr = this.findMSHR(cache, lineAddress);

    if (existingMshr !== null) {
      // MSHR hit - add this request to waiters
      this.stats.mshrHits++;
      const mshrEntry = cache.mshr.entries[existingMshr];
      if (mshrEntry) {
        mshrEntry.waiters.push(request.requestorId);
      }

      return {
        completed: false,
        hit: false,
        data: [],
        mshrAllocated: false,
        mshrIndex: existingMshr,
        latency: 0,
        blocked: false,
        blockReason: '',
        writebackRequired: false,
        writebackAddress: 0n,
        writebackData: [],
      };
    }

    // Need to allocate new MSHR
    const mshrIndex = this.allocateMSHR(
      cache,
      lineAddress,
      setIndex,
      request.threadId,
      request.type === CacheRequestType.STORE ? 1 : 0
    );

    if (mshrIndex === -1) {
      return this.createBlockedResult('No MSHR available');
    }

    // Check if we need to evict (all ways valid)
    let needsWriteback = false;
    let writebackAddress = 0n;
    let writebackData: bigint[] = [];

    const victimWay = findLRUVictim(lruState);
    const victim = set.ways[victimWay];
    if (victim && victim.state === CacheLineState.MODIFIED) {
      needsWriteback = true;
      writebackAddress = (victim.tag << BigInt(CACHE_LINE_BITS + L2_CONFIG.SET_BITS)) |
                        (BigInt(setIndex) << BigInt(CACHE_LINE_BITS));
      writebackData = [...victim.data.words];
      this.stats.writebacks++;
    }

    // Record target way in MSHR
    const mshr = cache.mshr.entries[mshrIndex];
    if (mshr) {
      mshr.way = victimWay;
    }

    return {
      completed: false,
      hit: false,
      data: [],
      mshrAllocated: true,
      mshrIndex,
      latency: 0,
      blocked: false,
      blockReason: '',
      writebackRequired: needsWriteback,
      writebackAddress,
      writebackData,
    };
  }

  /**
   * Handle fill from L3 cache.
   */
  handleFill(
    cache: L2CacheState,
    mshrIndex: number,
    data: bigint[],
    exclusive: boolean,
    cycle: number
  ): { completed: boolean; waiters: number[] } {
    this.currentCycle = cycle;

    const mshr = cache.mshr.entries[mshrIndex];
    if (!mshr || mshr.state === MSHRState.INVALID) {
      return { completed: false, waiters: [] };
    }

    const setIndex = mshr.setIndex;
    const way = mshr.way;
    const set = cache.sets[setIndex];
    const lruState = cache.lruState[setIndex];

    if (!set || !lruState || way < 0 || way >= set.wayCount) {
      return { completed: false, waiters: [] };
    }

    // Fill the cache line
    const line = set.ways[way];
    if (line) {
      const tag = mshr.address >> BigInt(CACHE_LINE_BITS + L2_CONFIG.SET_BITS);
      line.tag = tag;
      line.state = exclusive ? CacheLineState.EXCLUSIVE : CacheLineState.SHARED;
      line.data.words = [...data];
      updateLRU(lruState, way);
    }

    // Get waiters
    const waiters = [...mshr.waiters];

    // Free MSHR
    this.freeMSHR(cache, mshrIndex);

    return { completed: true, waiters };
  }

  /**
   * Handle invalidation request from L3 (back-invalidation).
   */
  invalidate(
    cache: L2CacheState,
    address: bigint,
    cycle: number
  ): { found: boolean; dirty: boolean; data: bigint[] } {
    this.currentCycle = cycle;

    const setIndex = getSetIndex(address, L2_CONFIG.SET_BITS);
    const tag = getTag(address, L2_CONFIG.SET_BITS);
    const set = cache.sets[setIndex];

    if (!set) {
      return { found: false, dirty: false, data: [] };
    }

    for (let way = 0; way < set.wayCount; way++) {
      const line = set.ways[way];
      if (!line) continue;

      if (line.state !== CacheLineState.INVALID && line.tag === tag) {
        const dirty = line.state === CacheLineState.MODIFIED;
        const data = dirty ? [...line.data.words] : [];

        line.state = CacheLineState.INVALID;

        return { found: true, dirty, data };
      }
    }

    return { found: false, dirty: false, data: [] };
  }

  /**
   * Probe cache for a line (check if present, don't modify).
   */
  probe(
    cache: L2CacheState,
    address: bigint
  ): { hit: boolean; state: CacheLineState; data: bigint[] } {
    const setIndex = getSetIndex(address, L2_CONFIG.SET_BITS);
    const tag = getTag(address, L2_CONFIG.SET_BITS);
    const set = cache.sets[setIndex];

    if (!set) {
      return { hit: false, state: CacheLineState.INVALID, data: [] };
    }

    for (let way = 0; way < set.wayCount; way++) {
      const line = set.ways[way];
      if (!line) continue;

      if (line.state !== CacheLineState.INVALID && line.tag === tag) {
        return {
          hit: true,
          state: line.state,
          data: [...line.data.words],
        };
      }
    }

    return { hit: false, state: CacheLineState.INVALID, data: [] };
  }

  /**
   * Get statistics.
   */
  getStats(): L2Stats {
    return { ...this.stats };
  }

  /**
   * Reset statistics.
   */
  resetStats(): void {
    this.stats = {
      accesses: 0n,
      hits: 0n,
      misses: 0n,
      mshrHits: 0n,
      writebacks: 0n,
    };
  }

  // ========== Private helpers ==========

  private createBlockedResult(reason: string): L2CacheResult {
    return {
      completed: false,
      hit: false,
      data: [],
      mshrAllocated: false,
      mshrIndex: -1,
      latency: 0,
      blocked: true,
      blockReason: reason,
      writebackRequired: false,
      writebackAddress: 0n,
      writebackData: [],
    };
  }

  private findMSHR(cache: L2CacheState, address: bigint): number | null {
    for (let i = 0; i < cache.mshr.entries.length; i++) {
      const entry = cache.mshr.entries[i];
      if (entry && entry.state !== MSHRState.INVALID && entry.address === address) {
        return i;
      }
    }
    return null;
  }

  private allocateMSHR(
    cache: L2CacheState,
    address: bigint,
    setIndex: number,
    threadId: number,
    requestType: number
  ): number {
    if (cache.mshr.freeList.length === 0) {
      return -1;
    }

    const index = cache.mshr.freeList.pop()!;
    const entry = cache.mshr.entries[index];
    if (!entry) {
      return -1;
    }

    entry.state = MSHRState.PENDING;
    entry.address = address;
    entry.setIndex = setIndex;
    entry.way = -1;
    entry.subblockValid = 0;
    entry.threadId = threadId;
    entry.requestType = requestType;
    entry.waiters = [];
    entry.requestCycle = this.currentCycle;

    cache.mshr.activeCount++;

    return index;
  }

  private freeMSHR(cache: L2CacheState, index: number): void {
    const entry = cache.mshr.entries[index];
    if (!entry) return;

    entry.state = MSHRState.INVALID;
    entry.waiters = [];
    cache.mshr.freeList.push(index);
    cache.mshr.activeCount--;
  }

  private writeLine(line: CacheLine, offset: number, data: bigint, size: number): void {
    const wordIndex = Math.floor(offset / 8);
    const wordOffset = offset % 8;

    if (wordIndex >= 8) return;

    const word = line.data.words[wordIndex] ?? 0n;
    const mask = ((1n << BigInt(size * 8)) - 1n) << BigInt(wordOffset * 8);
    const shiftedData = (data & ((1n << BigInt(size * 8)) - 1n)) << BigInt(wordOffset * 8);
    line.data.words[wordIndex] = (word & ~mask) | shiftedData;
  }
}

/**
 * Create a new L2 cache controller.
 */
export function createL2CacheController(): L2CacheController {
  return new L2CacheController();
}
