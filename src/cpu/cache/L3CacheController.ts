// ABOUTME: L3 Unified Cache controller with 4MB, 16-way, 36-cycle hit latency.
// ABOUTME: Handles requests from L2, MSHR allocation, DRAM interface, and inclusion tracking.

import {
  type L3CacheState,
  type CacheLine,
  type CacheRequest,
  CacheLineState,
  CacheRequestType,
  MSHRState,
  L3_CONFIG,
  CACHE_LINE_SIZE,
  CACHE_LINE_BITS,
  getSetIndex,
  getTag,
  getLineOffset,
  findLRUVictim,
  updateLRU,
} from '@/memory/types/cache';

/**
 * L3 cache access result.
 */
export interface L3CacheResult {
  /** Access completed this cycle */
  completed: boolean;
  /** Cache hit */
  hit: boolean;
  /** Loaded data (cache line) */
  data: bigint[];
  /** Line is exclusive (no other copies) */
  exclusive: boolean;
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
  /** Writeback required to DRAM */
  writebackRequired: boolean;
  /** Writeback address */
  writebackAddress: bigint;
  /** Writeback data */
  writebackData: bigint[];
  /** Back-invalidation required */
  backInvalidateRequired: boolean;
  /** Address to back-invalidate */
  backInvalidateAddress: bigint;
}

/**
 * L3 cache statistics.
 */
export interface L3Stats {
  /** Total accesses */
  accesses: bigint;
  /** Hits */
  hits: bigint;
  /** Misses */
  misses: bigint;
  /** MSHR hits (miss already pending) */
  mshrHits: bigint;
  /** Writebacks to DRAM */
  writebacks: bigint;
  /** Back-invalidations sent */
  backInvalidations: bigint;
}

/**
 * L3 Cache Controller.
 *
 * Features:
 * - 4MB, 16-way set associative
 * - 36-cycle hit latency
 * - MESI coherence protocol
 * - 64 MSHRs for outstanding misses
 * - Inclusive of L1+L2 (back-invalidation on eviction)
 * - Inclusion directory for tracking L1/L2 copies
 */
export class L3CacheController {
  private currentCycle: number = 0;

  /** Statistics */
  private stats: L3Stats = {
    accesses: 0n,
    hits: 0n,
    misses: 0n,
    mshrHits: 0n,
    writebacks: 0n,
    backInvalidations: 0n,
  };

  /**
   * Process a request from L2 cache.
   */
  access(
    cache: L3CacheState,
    request: CacheRequest,
    sourceCache: number,  // 0 = L2 unified, could be per-core in multi-core
    cycle: number
  ): L3CacheResult {
    this.currentCycle = cycle;
    this.stats.accesses++;

    const setIndex = getSetIndex(request.address, L3_CONFIG.SET_BITS);
    const tag = getTag(request.address, L3_CONFIG.SET_BITS);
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

        // Update inclusion directory
        const lineAddress = request.address & ~BigInt(CACHE_LINE_SIZE - 1);
        this.updateInclusionDirectory(cache, lineAddress, sourceCache);

        if (request.type === CacheRequestType.STORE) {
          this.writeLine(line, offset, request.data, request.size);
          line.state = CacheLineState.MODIFIED;
        }

        // Determine if line can be exclusive
        const copies = cache.inclusionDirectory.get(lineAddress);
        const exclusive = !copies || copies.length <= 1;

        return {
          completed: true,
          hit: true,
          data: [...line.data.words],
          exclusive,
          mshrAllocated: false,
          mshrIndex: -1,
          latency: L3_CONFIG.HIT_LATENCY,
          blocked: false,
          blockReason: '',
          writebackRequired: false,
          writebackAddress: 0n,
          writebackData: [],
          backInvalidateRequired: false,
          backInvalidateAddress: 0n,
        };
      }
    }

    // Cache miss
    this.stats.misses++;

    // Check if MSHR already tracking this address
    const lineAddress = request.address & ~BigInt(CACHE_LINE_SIZE - 1);
    const existingMshr = this.findMSHR(cache, lineAddress);

    if (existingMshr !== null) {
      // MSHR hit
      this.stats.mshrHits++;
      const mshrEntry = cache.mshr.entries[existingMshr];
      if (mshrEntry) {
        mshrEntry.waiters.push(request.requestorId);
      }

      return {
        completed: false,
        hit: false,
        data: [],
        exclusive: false,
        mshrAllocated: false,
        mshrIndex: existingMshr,
        latency: 0,
        blocked: false,
        blockReason: '',
        writebackRequired: false,
        writebackAddress: 0n,
        writebackData: [],
        backInvalidateRequired: false,
        backInvalidateAddress: 0n,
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

    // Check if we need to evict and handle inclusion
    let needsWriteback = false;
    let writebackAddress = 0n;
    let writebackData: bigint[] = [];
    let needsBackInvalidate = false;
    let backInvalidateAddress = 0n;

    const victimWay = findLRUVictim(lruState);
    const victim = set.ways[victimWay];
    if (victim && victim.state !== CacheLineState.INVALID) {
      const victimAddress = (victim.tag << BigInt(CACHE_LINE_BITS + L3_CONFIG.SET_BITS)) |
                           (BigInt(setIndex) << BigInt(CACHE_LINE_BITS));

      if (victim.state === CacheLineState.MODIFIED) {
        needsWriteback = true;
        writebackAddress = victimAddress;
        writebackData = [...victim.data.words];
        this.stats.writebacks++;
      }

      // Inclusive cache - must back-invalidate L1/L2
      if (L3_CONFIG.INCLUSIVE) {
        const copies = cache.inclusionDirectory.get(victimAddress);
        if (copies && copies.length > 0) {
          needsBackInvalidate = true;
          backInvalidateAddress = victimAddress;
          this.stats.backInvalidations++;
        }
        cache.inclusionDirectory.delete(victimAddress);
      }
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
      exclusive: false,
      mshrAllocated: true,
      mshrIndex,
      latency: 0,
      blocked: false,
      blockReason: '',
      writebackRequired: needsWriteback,
      writebackAddress,
      writebackData,
      backInvalidateRequired: needsBackInvalidate,
      backInvalidateAddress,
    };
  }

  /**
   * Handle fill from DRAM.
   */
  handleFill(
    cache: L3CacheState,
    mshrIndex: number,
    data: bigint[],
    sourceCache: number,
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
      const tag = mshr.address >> BigInt(CACHE_LINE_BITS + L3_CONFIG.SET_BITS);
      line.tag = tag;
      line.state = CacheLineState.EXCLUSIVE;
      line.data.words = [...data];
      updateLRU(lruState, way);
    }

    // Update inclusion directory
    this.updateInclusionDirectory(cache, mshr.address, sourceCache);

    // Get waiters
    const waiters = [...mshr.waiters];

    // Free MSHR
    this.freeMSHR(cache, mshrIndex);

    return { completed: true, waiters };
  }

  /**
   * Handle writeback from L2 (dirty eviction).
   */
  handleWriteback(
    cache: L3CacheState,
    address: bigint,
    data: bigint[],
    sourceCache: number,
    cycle: number
  ): boolean {
    this.currentCycle = cycle;

    const setIndex = getSetIndex(address, L3_CONFIG.SET_BITS);
    const tag = getTag(address, L3_CONFIG.SET_BITS);
    const set = cache.sets[setIndex];
    const lruState = cache.lruState[setIndex];

    if (!set || !lruState) {
      return false;
    }

    // Find the line
    for (let way = 0; way < set.wayCount; way++) {
      const line = set.ways[way];
      if (!line) continue;

      if (line.state !== CacheLineState.INVALID && line.tag === tag) {
        // Update with dirty data
        line.data.words = [...data];
        line.state = CacheLineState.MODIFIED;
        updateLRU(lruState, way);

        // Remove from inclusion directory (L2 no longer has copy)
        const lineAddress = address & ~BigInt(CACHE_LINE_SIZE - 1);
        this.removeFromInclusionDirectory(cache, lineAddress, sourceCache);

        return true;
      }
    }

    // Line not found - this shouldn't happen with inclusive cache
    return false;
  }

  /**
   * Snoop for coherence (not fully implemented).
   */
  snoop(
    cache: L3CacheState,
    address: bigint
  ): { hit: boolean; state: CacheLineState; data: bigint[] } {
    const setIndex = getSetIndex(address, L3_CONFIG.SET_BITS);
    const tag = getTag(address, L3_CONFIG.SET_BITS);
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
   * Get inclusion directory entries for an address.
   */
  getInclusionCopies(cache: L3CacheState, address: bigint): number[] {
    const lineAddress = address & ~BigInt(CACHE_LINE_SIZE - 1);
    return cache.inclusionDirectory.get(lineAddress) ?? [];
  }

  /**
   * Get statistics.
   */
  getStats(): L3Stats {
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
      backInvalidations: 0n,
    };
  }

  // ========== Private helpers ==========

  private createBlockedResult(reason: string): L3CacheResult {
    return {
      completed: false,
      hit: false,
      data: [],
      exclusive: false,
      mshrAllocated: false,
      mshrIndex: -1,
      latency: 0,
      blocked: true,
      blockReason: reason,
      writebackRequired: false,
      writebackAddress: 0n,
      writebackData: [],
      backInvalidateRequired: false,
      backInvalidateAddress: 0n,
    };
  }

  private findMSHR(cache: L3CacheState, address: bigint): number | null {
    for (let i = 0; i < cache.mshr.entries.length; i++) {
      const entry = cache.mshr.entries[i];
      if (entry && entry.state !== MSHRState.INVALID && entry.address === address) {
        return i;
      }
    }
    return null;
  }

  private allocateMSHR(
    cache: L3CacheState,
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

  private freeMSHR(cache: L3CacheState, index: number): void {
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

  private updateInclusionDirectory(
    cache: L3CacheState,
    address: bigint,
    sourceCache: number
  ): void {
    const copies = cache.inclusionDirectory.get(address) ?? [];
    if (!copies.includes(sourceCache)) {
      copies.push(sourceCache);
      cache.inclusionDirectory.set(address, copies);
    }
  }

  private removeFromInclusionDirectory(
    cache: L3CacheState,
    address: bigint,
    sourceCache: number
  ): void {
    const copies = cache.inclusionDirectory.get(address);
    if (copies) {
      const index = copies.indexOf(sourceCache);
      if (index !== -1) {
        copies.splice(index, 1);
        if (copies.length === 0) {
          cache.inclusionDirectory.delete(address);
        }
      }
    }
  }
}

/**
 * Create a new L3 cache controller.
 */
export function createL3CacheController(): L3CacheController {
  return new L3CacheController();
}
