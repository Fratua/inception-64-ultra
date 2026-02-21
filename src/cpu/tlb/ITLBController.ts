// ABOUTME: Instruction TLB controller for virtual-to-physical address translation.
// ABOUTME: Handles I-TLB L1 lookups, refills from STLB, and page table walk requests.

import {
  type ITLBL1State,
  type TLBEntry,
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
  createTLBPermissions,
} from '@/memory/types/tlb';

/**
 * I-TLB lookup result with additional metadata.
 */
export interface ITLBResult {
  /** Hit in I-TLB L1 */
  hit: boolean;
  /** Physical address (if hit) */
  physAddr: bigint;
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
 * I-TLB controller statistics.
 */
export interface ITLBStats {
  /** Total lookups */
  lookups: bigint;
  /** L1 hits */
  l1Hits: bigint;
  /** L1 misses */
  l1Misses: bigint;
  /** Faults */
  faults: bigint;
}

/**
 * I-TLB Controller.
 *
 * Features:
 * - 64-entry fully associative L1 I-TLB per thread
 * - 0-cycle hit latency (parallel with tag lookup)
 * - LRU replacement policy
 * - ASID support for address space isolation
 * - Huge page support (2MB, 1GB, 512GB)
 */
export class ITLBController {
  private currentCycle: number = 0;
  private globalLRU: number = 0;

  /** Statistics per thread */
  private stats: [ITLBStats, ITLBStats] = [
    { lookups: 0n, l1Hits: 0n, l1Misses: 0n, faults: 0n },
    { lookups: 0n, l1Hits: 0n, l1Misses: 0n, faults: 0n },
  ];

  /**
   * Lookup a virtual address in the I-TLB.
   */
  lookup(
    tlb: ITLBL1State,
    vaddr: bigint,
    asid: number,
    supervisorMode: boolean,
    threadId: number,
    cycle: number
  ): ITLBResult {
    this.currentCycle = cycle;
    const threadStats = this.stats[threadId] ?? this.stats[0]!;
    threadStats.lookups++;

    const fullVPN = getFullVPN(vaddr);

    // Search all entries (fully associative)
    for (let i = 0; i < tlb.entries.length; i++) {
      const entry = tlb.entries[i];
      if (!entry || !entry.valid) continue;

      // Check ASID match (global pages match any ASID)
      if (!entry.permissions.global && entry.asid !== asid) continue;

      // Check VPN match (accounting for page size)
      if (this.vpnMatches(entry, fullVPN)) {
        // Found a match - check permissions
        const permResult = this.checkPermissions(entry, supervisorMode);
        if (permResult.fault) {
          threadStats.faults++;
          return {
            hit: false,
            physAddr: 0n,
            miss: false,
            fault: true,
            faultType: permResult.faultType,
            latency: TLB_CONFIG.ITLB_L1_LATENCY,
          };
        }

        // TLB hit
        threadStats.l1Hits++;
        entry.lruCounter = this.globalLRU++;

        const physAddr = this.translateAddress(entry, vaddr);
        return {
          hit: true,
          physAddr,
          miss: false,
          fault: false,
          faultType: TLBFaultType.NONE,
          latency: TLB_CONFIG.ITLB_L1_LATENCY,
        };
      }
    }

    // TLB miss
    threadStats.l1Misses++;
    return {
      hit: false,
      physAddr: 0n,
      miss: true,
      fault: false,
      faultType: TLBFaultType.NONE,
      latency: TLB_CONFIG.ITLB_L1_LATENCY,
    };
  }

  /**
   * Insert a new entry into the I-TLB.
   */
  insert(
    tlb: ITLBL1State,
    vaddr: bigint,
    ppn: bigint,
    asid: number,
    pageSize: PageSize,
    permissions: TLBPermissions
  ): void {
    const fullVPN = getFullVPN(vaddr);

    // Find invalid entry or LRU victim
    let targetIndex = -1;
    let minLRU = Number.MAX_SAFE_INTEGER;

    for (let i = 0; i < tlb.entries.length; i++) {
      const entry = tlb.entries[i];
      if (!entry) continue;

      if (!entry.valid) {
        targetIndex = i;
        break;
      }

      if (entry.lruCounter < minLRU) {
        minLRU = entry.lruCounter;
        targetIndex = i;
      }
    }

    if (targetIndex === -1) {
      targetIndex = 0; // Fallback
    }

    const entry = tlb.entries[targetIndex];
    if (!entry) return;

    // Check if replacing valid entry
    if (!entry.valid) {
      tlb.validCount++;
    }

    entry.valid = true;
    entry.vpn = this.maskVPNForPageSize(fullVPN, pageSize);
    entry.ppn = ppn;
    entry.asid = asid;
    entry.pageSize = pageSize;
    entry.permissions = { ...permissions };
    entry.lruCounter = this.globalLRU++;
  }

  /**
   * Flush TLB entries based on flush request.
   */
  flush(tlb: ITLBL1State, request: TLBFlushRequest): number {
    let flushed = 0;

    for (let i = 0; i < tlb.entries.length; i++) {
      const entry = tlb.entries[i];
      if (!entry || !entry.valid) continue;

      let shouldFlush = false;

      switch (request.type) {
        case TLBFlushType.FLUSH_ALL:
          shouldFlush = true;
          break;

        case TLBFlushType.FLUSH_ASID:
          shouldFlush = !entry.permissions.global && entry.asid === request.asid;
          break;

        case TLBFlushType.FLUSH_VADDR: {
          const fullVPN = getFullVPN(request.vaddr);
          shouldFlush = this.vpnMatches(entry, fullVPN);
          break;
        }

        case TLBFlushType.FLUSH_ASID_VADDR: {
          const fullVPN = getFullVPN(request.vaddr);
          shouldFlush =
            (!entry.permissions.global && entry.asid === request.asid) &&
            this.vpnMatches(entry, fullVPN);
          break;
        }
      }

      if (shouldFlush) {
        entry.valid = false;
        tlb.validCount--;
        flushed++;
      }
    }

    return flushed;
  }

  /**
   * Invalidate all entries.
   */
  invalidateAll(tlb: ITLBL1State): void {
    for (const entry of tlb.entries) {
      if (entry) {
        entry.valid = false;
      }
    }
    tlb.validCount = 0;
  }

  /**
   * Get statistics for a thread.
   */
  getStats(threadId: number): ITLBStats {
    return { ...(this.stats[threadId] ?? this.stats[0]!) };
  }

  /**
   * Reset statistics.
   */
  resetStats(): void {
    this.stats = [
      { lookups: 0n, l1Hits: 0n, l1Misses: 0n, faults: 0n },
      { lookups: 0n, l1Hits: 0n, l1Misses: 0n, faults: 0n },
    ];
  }

  // ========== Private helpers ==========

  /**
   * Check if VPN matches entry (accounting for page size).
   */
  private vpnMatches(entry: TLBEntry, fullVPN: bigint): boolean {
    const maskedEntryVPN = this.maskVPNForPageSize(entry.vpn, entry.pageSize);
    const maskedVPN = this.maskVPNForPageSize(fullVPN, entry.pageSize);
    return maskedEntryVPN === maskedVPN;
  }

  /**
   * Mask VPN bits based on page size (larger pages use fewer VPN bits).
   */
  private maskVPNForPageSize(vpn: bigint, pageSize: PageSize): bigint {
    switch (pageSize) {
      case PageSize.PAGE_4K:
        return vpn; // All 36 bits
      case PageSize.PAGE_2M:
        return vpn >> 9n; // Ignore lowest 9 bits (VPN[0])
      case PageSize.PAGE_1G:
        return vpn >> 18n; // Ignore lowest 18 bits (VPN[0:1])
      case PageSize.PAGE_512G:
        return vpn >> 27n; // Ignore lowest 27 bits (VPN[0:2])
      default:
        return vpn;
    }
  }

  /**
   * Check permissions for instruction fetch.
   */
  private checkPermissions(
    entry: TLBEntry,
    supervisorMode: boolean
  ): { fault: boolean; faultType: TLBFaultType } {
    // Must have execute permission
    if (!entry.permissions.execute) {
      return { fault: true, faultType: TLBFaultType.EXEC_FAULT };
    }

    // Check user/supervisor mode
    if (supervisorMode) {
      // Supervisor cannot execute user pages (unless SUM bit set, not modeled)
      if (entry.permissions.user) {
        return { fault: true, faultType: TLBFaultType.PRIVILEGE_FAULT };
      }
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
 * Create a new I-TLB controller.
 */
export function createITLBController(): ITLBController {
  return new ITLBController();
}
