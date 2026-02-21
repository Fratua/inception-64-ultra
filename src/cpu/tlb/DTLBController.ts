// ABOUTME: Data TLB controller for virtual-to-physical address translation.
// ABOUTME: Handles D-TLB L1/L2 lookups, refills from STLB, and page table walk requests.

import {
  type DTLBL1State,
  type DTLBL2State,
  type TLBEntry,
  type TLBSet,
  type TLBLookupResult,
  type TLBPermissions,
  type TLBFlushRequest,
  TLBFlushType,
  TLBFaultType,
  PageSize,
  TLB_CONFIG,
  getFullVPN,
  getPageOffsetBits,
  createTLBMissResult,
  createTLBEntry,
} from '@/memory/types/tlb';

/**
 * D-TLB access type.
 */
export enum DTLBAccessType {
  LOAD = 0,
  STORE = 1,
}

/**
 * D-TLB lookup result with additional metadata.
 */
export interface DTLBResult {
  /** Hit in D-TLB (L1 or L2) */
  hit: boolean;
  /** Physical address (if hit) */
  physAddr: bigint;
  /** Hit level (1 or 2, 0 if miss) */
  hitLevel: number;
  /** TLB miss - need page table walk */
  miss: boolean;
  /** Fault occurred */
  fault: boolean;
  /** Fault type */
  faultType: TLBFaultType;
  /** Latency in cycles */
  latency: number;
}

/**
 * D-TLB controller statistics.
 */
export interface DTLBStats {
  /** Total lookups */
  lookups: bigint;
  /** L1 hits */
  l1Hits: bigint;
  /** L2 hits */
  l2Hits: bigint;
  /** Total misses */
  misses: bigint;
  /** Faults */
  faults: bigint;
}

/**
 * D-TLB Controller.
 *
 * Features:
 * - 64-entry fully associative L1 D-TLB per thread
 * - 512-entry 4-way set-associative L2 D-TLB (shared)
 * - L1: 0-cycle hit latency, L2: 2-cycle hit latency
 * - LRU replacement policy
 * - ASID support for address space isolation
 * - Huge page support (2MB, 1GB, 512GB)
 */
export class DTLBController {
  private currentCycle: number = 0;
  private globalLRU: number = 0;

  /** Statistics per thread */
  private stats: [DTLBStats, DTLBStats] = [
    { lookups: 0n, l1Hits: 0n, l2Hits: 0n, misses: 0n, faults: 0n },
    { lookups: 0n, l1Hits: 0n, l2Hits: 0n, misses: 0n, faults: 0n },
  ];

  /**
   * Lookup a virtual address in the D-TLB hierarchy.
   */
  lookup(
    l1: DTLBL1State,
    l2: DTLBL2State,
    vaddr: bigint,
    accessType: DTLBAccessType,
    asid: number,
    supervisorMode: boolean,
    threadId: number,
    cycle: number
  ): DTLBResult {
    this.currentCycle = cycle;
    const threadStats = this.stats[threadId] ?? this.stats[0]!;
    threadStats.lookups++;

    const fullVPN = getFullVPN(vaddr);

    // Check L1 first (fully associative)
    const l1Result = this.lookupL1(l1, fullVPN, accessType, asid, supervisorMode);
    if (l1Result.hit) {
      threadStats.l1Hits++;
      l1Result.entry.lruCounter = this.globalLRU++;
      const physAddr = this.translateAddress(l1Result.entry, vaddr);
      return {
        hit: true,
        physAddr,
        hitLevel: 1,
        miss: false,
        fault: false,
        faultType: TLBFaultType.NONE,
        latency: TLB_CONFIG.DTLB_L1_LATENCY,
      };
    }
    if (l1Result.fault) {
      threadStats.faults++;
      return {
        hit: false,
        physAddr: 0n,
        hitLevel: 0,
        miss: false,
        fault: true,
        faultType: l1Result.faultType,
        latency: TLB_CONFIG.DTLB_L1_LATENCY,
      };
    }

    // Check L2 (set-associative)
    const l2Result = this.lookupL2(l2, fullVPN, accessType, asid, supervisorMode);
    if (l2Result.hit) {
      threadStats.l2Hits++;
      l2Result.entry.lruCounter = this.globalLRU++;

      // Promote to L1
      this.insertL1(l1, l2Result.entry);

      const physAddr = this.translateAddress(l2Result.entry, vaddr);
      return {
        hit: true,
        physAddr,
        hitLevel: 2,
        miss: false,
        fault: false,
        faultType: TLBFaultType.NONE,
        latency: TLB_CONFIG.DTLB_L2_LATENCY,
      };
    }
    if (l2Result.fault) {
      threadStats.faults++;
      return {
        hit: false,
        physAddr: 0n,
        hitLevel: 0,
        miss: false,
        fault: true,
        faultType: l2Result.faultType,
        latency: TLB_CONFIG.DTLB_L2_LATENCY,
      };
    }

    // TLB miss
    threadStats.misses++;
    return {
      hit: false,
      physAddr: 0n,
      hitLevel: 0,
      miss: true,
      fault: false,
      faultType: TLBFaultType.NONE,
      latency: TLB_CONFIG.DTLB_L2_LATENCY,
    };
  }

  /**
   * Insert a new entry into the D-TLB hierarchy.
   * Inserts into both L1 (per-thread) and L2 (shared).
   */
  insert(
    l1: DTLBL1State,
    l2: DTLBL2State,
    vaddr: bigint,
    ppn: bigint,
    asid: number,
    pageSize: PageSize,
    permissions: TLBPermissions
  ): void {
    const fullVPN = getFullVPN(vaddr);
    const maskedVPN = this.maskVPNForPageSize(fullVPN, pageSize);

    // Create entry
    const entry: TLBEntry = {
      valid: true,
      vpn: maskedVPN,
      ppn,
      asid,
      pageSize,
      permissions: { ...permissions },
      lruCounter: this.globalLRU++,
    };

    // Insert into L1
    this.insertL1(l1, entry);

    // Insert into L2
    this.insertL2(l2, entry, fullVPN);
  }

  /**
   * Flush TLB entries based on flush request.
   */
  flush(l1: DTLBL1State, l2: DTLBL2State, request: TLBFlushRequest): number {
    let flushed = 0;
    flushed += this.flushL1(l1, request);
    flushed += this.flushL2(l2, request);
    return flushed;
  }

  /**
   * Invalidate all entries in both L1 and L2.
   */
  invalidateAll(l1: DTLBL1State, l2: DTLBL2State): void {
    // Invalidate L1
    for (const entry of l1.entries) {
      if (entry) {
        entry.valid = false;
      }
    }
    l1.validCount = 0;

    // Invalidate L2
    for (const set of l2.sets) {
      for (const entry of set.entries) {
        if (entry) {
          entry.valid = false;
        }
      }
    }
  }

  /**
   * Get statistics for a thread.
   */
  getStats(threadId: number): DTLBStats {
    return { ...(this.stats[threadId] ?? this.stats[0]!) };
  }

  /**
   * Reset statistics.
   */
  resetStats(): void {
    this.stats = [
      { lookups: 0n, l1Hits: 0n, l2Hits: 0n, misses: 0n, faults: 0n },
      { lookups: 0n, l1Hits: 0n, l2Hits: 0n, misses: 0n, faults: 0n },
    ];
  }

  // ========== Private helpers ==========

  /**
   * Lookup in L1 D-TLB (fully associative).
   */
  private lookupL1(
    l1: DTLBL1State,
    fullVPN: bigint,
    accessType: DTLBAccessType,
    asid: number,
    supervisorMode: boolean
  ): { hit: boolean; fault: boolean; faultType: TLBFaultType; entry: TLBEntry } {
    for (const entry of l1.entries) {
      if (!entry || !entry.valid) continue;

      // Check ASID match
      if (!entry.permissions.global && entry.asid !== asid) continue;

      // Check VPN match
      if (this.vpnMatches(entry, fullVPN)) {
        // Check permissions
        const permResult = this.checkPermissions(entry, accessType, supervisorMode);
        if (permResult.fault) {
          return { hit: false, fault: true, faultType: permResult.faultType, entry };
        }
        return { hit: true, fault: false, faultType: TLBFaultType.NONE, entry };
      }
    }

    return { hit: false, fault: false, faultType: TLBFaultType.NONE, entry: createTLBEntry() };
  }

  /**
   * Lookup in L2 D-TLB (set-associative).
   */
  private lookupL2(
    l2: DTLBL2State,
    fullVPN: bigint,
    accessType: DTLBAccessType,
    asid: number,
    supervisorMode: boolean
  ): { hit: boolean; fault: boolean; faultType: TLBFaultType; entry: TLBEntry } {
    const setIndex = Number(fullVPN & BigInt(l2.setCount - 1));
    const set = l2.sets[setIndex];
    if (!set) {
      return { hit: false, fault: false, faultType: TLBFaultType.NONE, entry: createTLBEntry() };
    }

    for (const entry of set.entries) {
      if (!entry || !entry.valid) continue;

      // Check ASID match
      if (!entry.permissions.global && entry.asid !== asid) continue;

      // Check VPN match
      if (this.vpnMatches(entry, fullVPN)) {
        // Check permissions
        const permResult = this.checkPermissions(entry, accessType, supervisorMode);
        if (permResult.fault) {
          return { hit: false, fault: true, faultType: permResult.faultType, entry };
        }
        return { hit: true, fault: false, faultType: TLBFaultType.NONE, entry };
      }
    }

    return { hit: false, fault: false, faultType: TLBFaultType.NONE, entry: createTLBEntry() };
  }

  /**
   * Insert entry into L1 D-TLB.
   */
  private insertL1(l1: DTLBL1State, entry: TLBEntry): void {
    // Find invalid entry or LRU victim
    let targetIndex = -1;
    let minLRU = Number.MAX_SAFE_INTEGER;

    for (let i = 0; i < l1.entries.length; i++) {
      const e = l1.entries[i];
      if (!e) continue;

      // Check for existing entry with same VPN (update)
      if (e.valid && this.vpnMatches(e, entry.vpn)) {
        targetIndex = i;
        break;
      }

      if (!e.valid) {
        targetIndex = i;
        break;
      }

      if (e.lruCounter < minLRU) {
        minLRU = e.lruCounter;
        targetIndex = i;
      }
    }

    if (targetIndex === -1) {
      targetIndex = 0;
    }

    const target = l1.entries[targetIndex];
    if (!target) return;

    if (!target.valid) {
      l1.validCount++;
    }

    target.valid = true;
    target.vpn = entry.vpn;
    target.ppn = entry.ppn;
    target.asid = entry.asid;
    target.pageSize = entry.pageSize;
    target.permissions = { ...entry.permissions };
    target.lruCounter = this.globalLRU++;
  }

  /**
   * Insert entry into L2 D-TLB.
   */
  private insertL2(l2: DTLBL2State, entry: TLBEntry, fullVPN: bigint): void {
    const setIndex = Number(fullVPN & BigInt(l2.setCount - 1));
    const set = l2.sets[setIndex];
    if (!set) return;

    // Find invalid entry or LRU victim in set
    let targetIndex = -1;
    let minLRU = Number.MAX_SAFE_INTEGER;

    for (let i = 0; i < set.entries.length; i++) {
      const e = set.entries[i];
      if (!e) continue;

      // Check for existing entry with same VPN (update)
      if (e.valid && this.vpnMatches(e, entry.vpn)) {
        targetIndex = i;
        break;
      }

      if (!e.valid) {
        targetIndex = i;
        break;
      }

      if (e.lruCounter < minLRU) {
        minLRU = e.lruCounter;
        targetIndex = i;
      }
    }

    if (targetIndex === -1) {
      targetIndex = 0;
    }

    const target = set.entries[targetIndex];
    if (!target) return;

    target.valid = true;
    target.vpn = entry.vpn;
    target.ppn = entry.ppn;
    target.asid = entry.asid;
    target.pageSize = entry.pageSize;
    target.permissions = { ...entry.permissions };
    target.lruCounter = this.globalLRU++;
  }

  /**
   * Flush L1 D-TLB entries.
   */
  private flushL1(l1: DTLBL1State, request: TLBFlushRequest): number {
    let flushed = 0;

    for (const entry of l1.entries) {
      if (!entry || !entry.valid) continue;

      if (this.shouldFlush(entry, request)) {
        entry.valid = false;
        l1.validCount--;
        flushed++;
      }
    }

    return flushed;
  }

  /**
   * Flush L2 D-TLB entries.
   */
  private flushL2(l2: DTLBL2State, request: TLBFlushRequest): number {
    let flushed = 0;

    for (const set of l2.sets) {
      for (const entry of set.entries) {
        if (!entry || !entry.valid) continue;

        if (this.shouldFlush(entry, request)) {
          entry.valid = false;
          flushed++;
        }
      }
    }

    return flushed;
  }

  /**
   * Check if entry should be flushed based on request.
   */
  private shouldFlush(entry: TLBEntry, request: TLBFlushRequest): boolean {
    switch (request.type) {
      case TLBFlushType.FLUSH_ALL:
        return true;

      case TLBFlushType.FLUSH_ASID:
        return !entry.permissions.global && entry.asid === request.asid;

      case TLBFlushType.FLUSH_VADDR: {
        const fullVPN = getFullVPN(request.vaddr);
        return this.vpnMatches(entry, fullVPN);
      }

      case TLBFlushType.FLUSH_ASID_VADDR: {
        const fullVPN = getFullVPN(request.vaddr);
        return (
          (!entry.permissions.global && entry.asid === request.asid) &&
          this.vpnMatches(entry, fullVPN)
        );
      }

      default:
        return false;
    }
  }

  /**
   * Check if VPN matches entry (accounting for page size).
   */
  private vpnMatches(entry: TLBEntry, fullVPN: bigint): boolean {
    const maskedEntryVPN = this.maskVPNForPageSize(entry.vpn, entry.pageSize);
    const maskedVPN = this.maskVPNForPageSize(fullVPN, entry.pageSize);
    return maskedEntryVPN === maskedVPN;
  }

  /**
   * Mask VPN bits based on page size.
   */
  private maskVPNForPageSize(vpn: bigint, pageSize: PageSize): bigint {
    switch (pageSize) {
      case PageSize.PAGE_4K:
        return vpn;
      case PageSize.PAGE_2M:
        return vpn >> 9n;
      case PageSize.PAGE_1G:
        return vpn >> 18n;
      case PageSize.PAGE_512G:
        return vpn >> 27n;
      default:
        return vpn;
    }
  }

  /**
   * Check permissions for data access.
   */
  private checkPermissions(
    entry: TLBEntry,
    accessType: DTLBAccessType,
    supervisorMode: boolean
  ): { fault: boolean; faultType: TLBFaultType } {
    // Check read/write permission
    if (accessType === DTLBAccessType.LOAD) {
      if (!entry.permissions.read) {
        return { fault: true, faultType: TLBFaultType.READ_FAULT };
      }
    } else {
      if (!entry.permissions.write) {
        return { fault: true, faultType: TLBFaultType.WRITE_FAULT };
      }
    }

    // Check user/supervisor mode
    if (supervisorMode) {
      // Supervisor accessing user page requires SUM bit (not modeled - allow)
    } else {
      // User mode - must have user permission
      if (!entry.permissions.user) {
        return { fault: true, faultType: TLBFaultType.PRIVILEGE_FAULT };
      }
    }

    return { fault: false, faultType: TLBFaultType.NONE };
  }

  /**
   * Translate virtual address to physical using TLB entry.
   */
  private translateAddress(entry: TLBEntry, vaddr: bigint): bigint {
    const offsetBits = getPageOffsetBits(entry.pageSize);
    const offsetMask = (1n << BigInt(offsetBits)) - 1n;
    const offset = vaddr & offsetMask;

    return (entry.ppn << 12n) | offset;
  }
}

/**
 * Create a new D-TLB controller.
 */
export function createDTLBController(): DTLBController {
  return new DTLBController();
}
