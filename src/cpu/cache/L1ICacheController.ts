// ABOUTME: L1 Instruction Cache controller with 64KB, 8-way, 3-cycle hit latency.
// ABOUTME: Handles instruction fetch requests with 32-byte per cycle bandwidth.

import {
  type L1ICacheState,
  type CacheLine,
  CacheLineState,
  MSHRState,
  L1I_CONFIG,
  CACHE_LINE_SIZE,
  CACHE_LINE_BITS,
  getSetIndex,
  getTag,
  getLineOffset,
  findLRUVictim,
  updateLRU,
} from '@/memory/types/cache';

/**
 * L1I cache fetch result.
 */
export interface L1IFetchResult {
  /** Fetch completed (hit) */
  hit: boolean;
  /** Fetched instruction bytes (up to 32 bytes) */
  bytes: Uint8Array;
  /** Number of valid bytes */
  validBytes: number;
  /** MSHR allocated for miss */
  mshrAllocated: boolean;
  /** MSHR index (-1 if none) */
  mshrIndex: number;
  /** Fetch blocked */
  blocked: boolean;
  /** Block reason */
  blockReason: string;
}

/**
 * L1 Instruction Cache Controller.
 *
 * Features:
 * - 64KB, 8-way set associative
 * - 3-cycle hit latency
 * - 32 bytes per cycle fetch bandwidth
 * - 8 MSHRs for outstanding misses
 * - Read-only (no writes, no coherence traffic)
 */
export class L1ICacheController {
  private currentCycle: number = 0;

  /** Statistics */
  private stats = {
    hits: 0n,
    misses: 0n,
    mshrHits: 0n,
  };

  /**
   * Fetch instructions from cache.
   *
   * @param cache Cache state
   * @param pc Program counter (fetch address)
   * @param maxBytes Maximum bytes to fetch (up to 32)
   * @param threadId Thread ID
   * @param cycle Current cycle
   */
  fetch(
    cache: L1ICacheState,
    pc: bigint,
    maxBytes: number,
    threadId: number,
    cycle: number
  ): L1IFetchResult {
    this.currentCycle = cycle;

    const fetchBytes = Math.min(maxBytes, L1I_CONFIG.FETCH_BANDWIDTH);
    const setIndex = getSetIndex(pc, L1I_CONFIG.SET_BITS);
    const tag = getTag(pc, L1I_CONFIG.SET_BITS);
    const offset = getLineOffset(pc);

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

        const bytes = this.extractBytes(line, offset, fetchBytes);
        const validBytes = Math.min(fetchBytes, CACHE_LINE_SIZE - offset);

        return {
          hit: true,
          bytes,
          validBytes,
          mshrAllocated: false,
          mshrIndex: -1,
          blocked: false,
          blockReason: '',
        };
      }
    }

    // Cache miss
    this.stats.misses++;

    // Check if MSHR already tracking this address
    const lineAddress = pc & ~BigInt(CACHE_LINE_SIZE - 1);
    const existingMshr = this.findMSHR(cache, lineAddress);

    if (existingMshr !== null) {
      // MSHR hit
      this.stats.mshrHits++;
      return {
        hit: false,
        bytes: new Uint8Array(0),
        validBytes: 0,
        mshrAllocated: false,
        mshrIndex: existingMshr,
        blocked: false,
        blockReason: '',
      };
    }

    // Allocate new MSHR
    const mshrIndex = this.allocateMSHR(cache, lineAddress, setIndex, threadId);

    if (mshrIndex === -1) {
      return this.createBlockedResult('No MSHR available');
    }

    return {
      hit: false,
      bytes: new Uint8Array(0),
      validBytes: 0,
      mshrAllocated: true,
      mshrIndex,
      blocked: false,
      blockReason: '',
    };
  }

  /**
   * Handle MSHR fill (data returned from L2).
   */
  handleFill(
    cache: L1ICacheState,
    mshrIndex: number,
    data: bigint[],
    cycle: number
  ): void {
    this.currentCycle = cycle;

    const mshr = cache.mshr.entries[mshrIndex];
    if (!mshr || mshr.state === MSHRState.INVALID) {
      return;
    }

    const setIndex = mshr.setIndex;
    const set = cache.sets[setIndex];
    const lruState = cache.lruState[setIndex];

    if (!set || !lruState) {
      return;
    }

    // Find way to fill
    let targetWay = -1;
    for (let way = 0; way < set.wayCount; way++) {
      const line = set.ways[way];
      if (line && line.state === CacheLineState.INVALID) {
        targetWay = way;
        break;
      }
    }

    if (targetWay === -1) {
      // Evict LRU victim (I-cache is read-only, so no writeback needed)
      targetWay = findLRUVictim(lruState);
    }

    // Fill the cache line
    const line = set.ways[targetWay];
    if (line) {
      const tag = mshr.address >> BigInt(CACHE_LINE_BITS + L1I_CONFIG.SET_BITS);
      line.tag = tag;
      line.state = CacheLineState.SHARED; // I-cache lines are always shared
      line.data.words = [...data];
      updateLRU(lruState, targetWay);
    }

    // Free MSHR
    this.freeMSHR(cache, mshrIndex);
  }

  /**
   * Invalidate a cache line (for coherence or self-modifying code).
   */
  invalidate(cache: L1ICacheState, address: bigint): boolean {
    const setIndex = getSetIndex(address, L1I_CONFIG.SET_BITS);
    const tag = getTag(address, L1I_CONFIG.SET_BITS);

    const set = cache.sets[setIndex];
    if (!set) {
      return false;
    }

    for (let way = 0; way < set.wayCount; way++) {
      const line = set.ways[way];
      if (line && line.state !== CacheLineState.INVALID && line.tag === tag) {
        line.state = CacheLineState.INVALID;
        return true;
      }
    }

    return false;
  }

  /**
   * Probe cache (check if address is cached).
   */
  probe(cache: L1ICacheState, address: bigint): boolean {
    const setIndex = getSetIndex(address, L1I_CONFIG.SET_BITS);
    const tag = getTag(address, L1I_CONFIG.SET_BITS);

    const set = cache.sets[setIndex];
    if (!set) {
      return false;
    }

    for (let way = 0; way < set.wayCount; way++) {
      const line = set.ways[way];
      if (line && line.state !== CacheLineState.INVALID && line.tag === tag) {
        return true;
      }
    }

    return false;
  }

  /**
   * Check if there are pending misses for address.
   */
  hasPendingMiss(cache: L1ICacheState, address: bigint): boolean {
    const lineAddress = address & ~BigInt(CACHE_LINE_SIZE - 1);
    return this.findMSHR(cache, lineAddress) !== null;
  }

  /**
   * Get cache statistics.
   */
  getStats(): { hits: bigint; misses: bigint; mshrHits: bigint } {
    return { ...this.stats };
  }

  /**
   * Reset statistics.
   */
  resetStats(): void {
    this.stats = {
      hits: 0n,
      misses: 0n,
      mshrHits: 0n,
    };
  }

  // ========== Private helpers ==========

  private createBlockedResult(reason: string): L1IFetchResult {
    return {
      hit: false,
      bytes: new Uint8Array(0),
      validBytes: 0,
      mshrAllocated: false,
      mshrIndex: -1,
      blocked: true,
      blockReason: reason,
    };
  }

  private findMSHR(cache: L1ICacheState, address: bigint): number | null {
    for (let i = 0; i < cache.mshr.entries.length; i++) {
      const entry = cache.mshr.entries[i];
      if (entry && entry.state !== MSHRState.INVALID && entry.address === address) {
        return i;
      }
    }
    return null;
  }

  private allocateMSHR(
    cache: L1ICacheState,
    address: bigint,
    setIndex: number,
    threadId: number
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
    entry.requestType = 2; // IFETCH
    entry.waiters = [];
    entry.requestCycle = this.currentCycle;

    cache.mshr.activeCount++;

    return index;
  }

  private freeMSHR(cache: L1ICacheState, index: number): void {
    const entry = cache.mshr.entries[index];
    if (!entry) return;

    entry.state = MSHRState.INVALID;
    entry.waiters = [];
    cache.mshr.freeList.push(index);
    cache.mshr.activeCount--;
  }

  private extractBytes(line: CacheLine, offset: number, count: number): Uint8Array {
    const result = new Uint8Array(count);
    const maxBytes = Math.min(count, CACHE_LINE_SIZE - offset);

    for (let i = 0; i < maxBytes; i++) {
      const byteOffset = offset + i;
      const wordIndex = Math.floor(byteOffset / 8);
      const wordOffset = byteOffset % 8;

      if (wordIndex < 8) {
        const word = line.data.words[wordIndex] ?? 0n;
        result[i] = Number((word >> BigInt(wordOffset * 8)) & 0xFFn);
      }
    }

    return result;
  }
}

/**
 * Create a new L1I cache controller.
 */
export function createL1ICacheController(): L1ICacheController {
  return new L1ICacheController();
}
