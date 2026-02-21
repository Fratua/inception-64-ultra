// ABOUTME: L1 Data Cache controller with 64KB, 8-way, 4-cycle hit latency.
// ABOUTME: Handles load/store requests, MSHR allocation, and write buffer management.

import {
  type L1DCacheState,
  type CacheRequest,
  type CacheResponse,
  type CacheLine,
  type MSHREntry,
  CacheLineState,
  CacheRequestType,
  MSHRState,
  L1D_CONFIG,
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
 * L1D cache access result.
 */
export interface L1DCacheResult {
  /** Access completed this cycle (hit or MSHR already tracking) */
  completed: boolean;
  /** Cache hit */
  hit: boolean;
  /** Loaded data (for loads) */
  data: bigint;
  /** MSHR allocated (for misses) */
  mshrAllocated: boolean;
  /** MSHR index (-1 if none) */
  mshrIndex: number;
  /** Cycles until data available (0 if hit) */
  latency: number;
  /** Blocked (no MSHR available, write buffer full, etc.) */
  blocked: boolean;
  /** Block reason */
  blockReason: string;
}

/**
 * Pending load request waiting for MSHR.
 */
export interface PendingLoad {
  /** LQ index */
  lqIndex: number;
  /** Thread ID */
  threadId: number;
  /** Byte offset within cache line */
  offset: number;
  /** Load size in bytes */
  size: number;
  /** Sign extend */
  signExtend: boolean;
  /** Destination physical register */
  destReg: number;
}

/**
 * L1 Data Cache Controller.
 *
 * Features:
 * - 64KB, 8-way set associative
 * - 4-cycle hit latency
 * - MESI coherence protocol
 * - 16 MSHRs for outstanding misses
 * - 8-entry write buffer for store coalescing
 * - 2 load ports, 1 store port
 */
export class L1DCacheController {
  private currentCycle: number = 0;

  /** Pending loads waiting on MSHRs */
  private pendingLoads: Map<number, PendingLoad[]> = new Map();

  /** Statistics */
  private stats = {
    hits: 0n,
    misses: 0n,
    writebacks: 0n,
    mshrHits: 0n,
  };

  /**
   * Process a load request.
   */
  load(
    cache: L1DCacheState,
    address: bigint,
    size: number,
    threadId: number,
    lqIndex: number,
    cycle: number
  ): L1DCacheResult {
    this.currentCycle = cycle;

    const setIndex = getSetIndex(address, L1D_CONFIG.SET_BITS);
    const tag = getTag(address, L1D_CONFIG.SET_BITS);
    const offset = getLineOffset(address);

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

        const data = this.extractData(line, offset, size);

        return {
          completed: true,
          hit: true,
          data,
          mshrAllocated: false,
          mshrIndex: -1,
          latency: L1D_CONFIG.HIT_LATENCY,
          blocked: false,
          blockReason: '',
        };
      }
    }

    // Cache miss - check MSHRs
    this.stats.misses++;

    // Check if MSHR already tracking this address
    const lineAddress = address & ~BigInt(CACHE_LINE_SIZE - 1);
    const existingMshr = this.findMSHR(cache, lineAddress);

    if (existingMshr !== null) {
      // MSHR hit - add this load to waiters
      this.stats.mshrHits++;
      const mshrEntry = cache.mshr.entries[existingMshr];
      if (mshrEntry) {
        mshrEntry.waiters.push(lqIndex);
      }

      return {
        completed: false,
        hit: false,
        data: 0n,
        mshrAllocated: false,
        mshrIndex: existingMshr,
        latency: 0,
        blocked: false,
        blockReason: '',
      };
    }

    // Need to allocate new MSHR
    const mshrIndex = this.allocateMSHR(cache, lineAddress, setIndex, threadId, 0);

    if (mshrIndex === -1) {
      return this.createBlockedResult('No MSHR available');
    }

    // Store pending load info
    const pending: PendingLoad = {
      lqIndex,
      threadId,
      offset,
      size,
      signExtend: false,
      destReg: -1,
    };

    const existing = this.pendingLoads.get(mshrIndex) ?? [];
    existing.push(pending);
    this.pendingLoads.set(mshrIndex, existing);

    return {
      completed: false,
      hit: false,
      data: 0n,
      mshrAllocated: true,
      mshrIndex,
      latency: 0,
      blocked: false,
      blockReason: '',
    };
  }

  /**
   * Process a store request.
   */
  store(
    cache: L1DCacheState,
    address: bigint,
    data: bigint,
    size: number,
    byteMask: number,
    threadId: number,
    sqIndex: number,
    cycle: number
  ): L1DCacheResult {
    this.currentCycle = cycle;

    const setIndex = getSetIndex(address, L1D_CONFIG.SET_BITS);
    const tag = getTag(address, L1D_CONFIG.SET_BITS);
    const offset = getLineOffset(address);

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
        // Cache hit - write data
        this.stats.hits++;
        updateLRU(lruState, way);

        this.writeData(line, offset, data, size);
        line.state = CacheLineState.MODIFIED;

        return {
          completed: true,
          hit: true,
          data: 0n,
          mshrAllocated: false,
          mshrIndex: -1,
          latency: L1D_CONFIG.HIT_LATENCY,
          blocked: false,
          blockReason: '',
        };
      }
    }

    // Cache miss - try write buffer first
    this.stats.misses++;

    // Check write buffer for coalescing
    const lineAddress = address & ~BigInt(CACHE_LINE_SIZE - 1);
    const wbEntry = this.findWriteBufferEntry(cache, lineAddress);

    if (wbEntry !== -1) {
      // Coalesce into existing write buffer entry
      const entry = cache.writeBuffer.entries[wbEntry];
      if (entry) {
        this.mergeWriteBufferData(entry, offset, data, size);
        return {
          completed: true,
          hit: false,
          data: 0n,
          mshrAllocated: false,
          mshrIndex: -1,
          latency: 1,
          blocked: false,
          blockReason: '',
        };
      }
    }

    // Allocate new write buffer entry
    if (cache.writeBuffer.count >= cache.writeBuffer.maxEntries) {
      return this.createBlockedResult('Write buffer full');
    }

    // Allocate MSHR for write allocate
    const mshrIndex = this.allocateMSHR(cache, lineAddress, setIndex, threadId, 1);

    if (mshrIndex === -1) {
      // Try to allocate write buffer entry without MSHR
      const allocResult = this.allocateWriteBufferEntry(cache, lineAddress, threadId, cycle);
      if (!allocResult.success) {
        return this.createBlockedResult('No MSHR or write buffer available');
      }

      const newEntry = cache.writeBuffer.entries[allocResult.index];
      if (newEntry) {
        this.mergeWriteBufferData(newEntry, offset, data, size);
      }

      return {
        completed: true,
        hit: false,
        data: 0n,
        mshrAllocated: false,
        mshrIndex: -1,
        latency: 1,
        blocked: false,
        blockReason: '',
      };
    }

    return {
      completed: false,
      hit: false,
      data: 0n,
      mshrAllocated: true,
      mshrIndex,
      latency: 0,
      blocked: false,
      blockReason: '',
    };
  }

  /**
   * Handle MSHR fill (data returned from L2).
   */
  handleFill(
    cache: L1DCacheState,
    mshrIndex: number,
    data: bigint[],
    cycle: number
  ): { lqIndices: number[]; sqIndices: number[] } {
    this.currentCycle = cycle;

    const mshr = cache.mshr.entries[mshrIndex];
    if (!mshr || mshr.state === MSHRState.INVALID) {
      return { lqIndices: [], sqIndices: [] };
    }

    const setIndex = mshr.setIndex;
    const set = cache.sets[setIndex];
    const lruState = cache.lruState[setIndex];

    if (!set || !lruState) {
      return { lqIndices: [], sqIndices: [] };
    }

    // Find way to fill (use LRU victim if no invalid way)
    let targetWay = -1;
    for (let way = 0; way < set.wayCount; way++) {
      const line = set.ways[way];
      if (line && line.state === CacheLineState.INVALID) {
        targetWay = way;
        break;
      }
    }

    if (targetWay === -1) {
      // Need to evict LRU victim
      targetWay = findLRUVictim(lruState);
      const victim = set.ways[targetWay];
      if (victim && victim.state === CacheLineState.MODIFIED) {
        // Writeback needed (handled by lower level)
        this.stats.writebacks++;
      }
    }

    // Fill the cache line
    const line = set.ways[targetWay];
    if (line) {
      const tag = mshr.address >> BigInt(CACHE_LINE_BITS + L1D_CONFIG.SET_BITS);
      line.tag = tag;
      line.state = CacheLineState.EXCLUSIVE;
      line.data.words = [...data];
      updateLRU(lruState, targetWay);
    }

    // Get waiters
    const lqIndices = [...mshr.waiters];
    const sqIndices: number[] = [];

    // Free MSHR
    this.freeMSHR(cache, mshrIndex);

    // Clear pending loads
    this.pendingLoads.delete(mshrIndex);

    return { lqIndices, sqIndices };
  }

  /**
   * Probe cache for a load (check if hit, don't modify state).
   */
  probe(
    cache: L1DCacheState,
    address: bigint
  ): { hit: boolean; data: bigint } {
    const setIndex = getSetIndex(address, L1D_CONFIG.SET_BITS);
    const tag = getTag(address, L1D_CONFIG.SET_BITS);
    const offset = getLineOffset(address);

    const set = cache.sets[setIndex];
    if (!set) {
      return { hit: false, data: 0n };
    }

    for (let way = 0; way < set.wayCount; way++) {
      const line = set.ways[way];
      if (!line) continue;

      if (line.state !== CacheLineState.INVALID && line.tag === tag) {
        return {
          hit: true,
          data: this.extractData(line, offset, 8),
        };
      }
    }

    return { hit: false, data: 0n };
  }

  /**
   * Drain write buffer entries to cache (called each cycle).
   */
  drainWriteBuffer(cache: L1DCacheState, maxDrain: number, cycle: number): number {
    this.currentCycle = cycle;
    let drained = 0;

    while (drained < maxDrain && cache.writeBuffer.count > 0) {
      const head = cache.writeBuffer.head;
      const entry = cache.writeBuffer.entries[head];

      if (!entry || !entry.valid || !entry.ready) {
        break;
      }

      // Try to write to cache
      const setIndex = getSetIndex(entry.address, L1D_CONFIG.SET_BITS);
      const tag = getTag(entry.address, L1D_CONFIG.SET_BITS);
      const set = cache.sets[setIndex];
      const lruState = cache.lruState[setIndex];

      if (!set || !lruState) {
        break;
      }

      // Find matching line
      let way = -1;
      for (let w = 0; w < set.wayCount; w++) {
        const line = set.ways[w];
        if (line && line.state !== CacheLineState.INVALID && line.tag === tag) {
          way = w;
          break;
        }
      }

      if (way === -1) {
        // Line not in cache, need to fetch first
        break;
      }

      // Merge write buffer data into cache line
      const line = set.ways[way];
      if (line) {
        for (let i = 0; i < 8; i++) {
          const entryWord = entry.data.words[i];
          if (entryWord !== undefined && entryWord !== 0n) {
            line.data.words[i] = entryWord;
          }
        }
        line.state = CacheLineState.MODIFIED;
        updateLRU(lruState, way);
      }

      // Free write buffer entry
      entry.valid = false;
      cache.writeBuffer.head = (head + 1) % cache.writeBuffer.maxEntries;
      cache.writeBuffer.count--;
      drained++;
    }

    return drained;
  }

  /**
   * Get cache statistics.
   */
  getStats(): { hits: bigint; misses: bigint; writebacks: bigint; mshrHits: bigint } {
    return { ...this.stats };
  }

  /**
   * Reset statistics.
   */
  resetStats(): void {
    this.stats = {
      hits: 0n,
      misses: 0n,
      writebacks: 0n,
      mshrHits: 0n,
    };
  }

  // ========== Private helpers ==========

  private createBlockedResult(reason: string): L1DCacheResult {
    return {
      completed: false,
      hit: false,
      data: 0n,
      mshrAllocated: false,
      mshrIndex: -1,
      latency: 0,
      blocked: true,
      blockReason: reason,
    };
  }

  private findMSHR(cache: L1DCacheState, address: bigint): number | null {
    for (let i = 0; i < cache.mshr.entries.length; i++) {
      const entry = cache.mshr.entries[i];
      if (entry && entry.state !== MSHRState.INVALID && entry.address === address) {
        return i;
      }
    }
    return null;
  }

  private allocateMSHR(
    cache: L1DCacheState,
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

  private freeMSHR(cache: L1DCacheState, index: number): void {
    const entry = cache.mshr.entries[index];
    if (!entry) return;

    entry.state = MSHRState.INVALID;
    entry.waiters = [];
    cache.mshr.freeList.push(index);
    cache.mshr.activeCount--;
  }

  private findWriteBufferEntry(cache: L1DCacheState, address: bigint): number {
    for (let i = 0; i < cache.writeBuffer.maxEntries; i++) {
      const entry = cache.writeBuffer.entries[i];
      if (entry && entry.valid && entry.address === address) {
        return i;
      }
    }
    return -1;
  }

  private allocateWriteBufferEntry(
    cache: L1DCacheState,
    address: bigint,
    threadId: number,
    cycle: number
  ): { success: boolean; index: number } {
    if (cache.writeBuffer.count >= cache.writeBuffer.maxEntries) {
      return { success: false, index: -1 };
    }

    const tail = cache.writeBuffer.tail;
    const entry = cache.writeBuffer.entries[tail];
    if (!entry) {
      return { success: false, index: -1 };
    }

    entry.valid = true;
    entry.address = address;
    entry.data = createCacheLineData();
    entry.byteMask = 0n;
    entry.threadId = threadId;
    entry.allocCycle = cycle;
    entry.ready = false;

    cache.writeBuffer.tail = (tail + 1) % cache.writeBuffer.maxEntries;
    cache.writeBuffer.count++;

    return { success: true, index: tail };
  }

  private mergeWriteBufferData(
    entry: { data: { words: bigint[] }; byteMask: bigint },
    offset: number,
    data: bigint,
    size: number
  ): void {
    const wordIndex = Math.floor(offset / 8);
    const wordOffset = offset % 8;

    if (wordIndex < 8) {
      const existingWord = entry.data.words[wordIndex] ?? 0n;
      const mask = ((1n << BigInt(size * 8)) - 1n) << BigInt(wordOffset * 8);
      const shiftedData = (data & ((1n << BigInt(size * 8)) - 1n)) << BigInt(wordOffset * 8);
      entry.data.words[wordIndex] = (existingWord & ~mask) | shiftedData;
      entry.byteMask |= mask >> BigInt(wordIndex * 8);
    }
  }

  private extractData(line: CacheLine, offset: number, size: number): bigint {
    const wordIndex = Math.floor(offset / 8);
    const wordOffset = offset % 8;

    if (wordIndex >= 8) {
      return 0n;
    }

    const word = line.data.words[wordIndex] ?? 0n;
    const shifted = word >> BigInt(wordOffset * 8);
    const mask = (1n << BigInt(size * 8)) - 1n;

    return shifted & mask;
  }

  private writeData(line: CacheLine, offset: number, data: bigint, size: number): void {
    const wordIndex = Math.floor(offset / 8);
    const wordOffset = offset % 8;

    if (wordIndex >= 8) {
      return;
    }

    const word = line.data.words[wordIndex] ?? 0n;
    const mask = ((1n << BigInt(size * 8)) - 1n) << BigInt(wordOffset * 8);
    const shiftedData = (data & ((1n << BigInt(size * 8)) - 1n)) << BigInt(wordOffset * 8);
    line.data.words[wordIndex] = (word & ~mask) | shiftedData;
  }
}

/**
 * Create a new L1D cache controller.
 */
export function createL1DCacheController(): L1DCacheController {
  return new L1DCacheController();
}
