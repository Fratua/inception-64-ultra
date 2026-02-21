// ABOUTME: Page table walker for Sv48 4-level translation.
// ABOUTME: Handles TLB miss refills with PTE caching and concurrent walks.

import {
  type PTWUnitState,
  type PTWContext,
  type PTWRequest,
  type PTECacheEntry,
  type TLBLookupResult,
  type TLBPermissions,
  type PageTableEntry,
  PTWState,
  TLBFaultType,
  PageSize,
  TLB_CONFIG,
  getVPN,
  getPTEAddr,
  parsePTE,
  pteIsLeaf,
  pteIsPointer,
  createTLBMissResult,
  createTLBPermissions,
  createPTWRequest,
} from '@/memory/types/tlb';

/**
 * Page table walk result.
 */
export interface PTWResult {
  /** Walk ID */
  walkId: number;
  /** Walk completed */
  complete: boolean;
  /** Walk successful */
  success: boolean;
  /** Virtual address that was translated */
  vaddr: bigint;
  /** Physical page number */
  ppn: bigint;
  /** Page size */
  pageSize: PageSize;
  /** Permissions */
  permissions: TLBPermissions;
  /** Fault occurred */
  fault: boolean;
  /** Fault type */
  faultType: TLBFaultType;
  /** Thread ID */
  threadId: number;
  /** Requestor ID */
  requestorId: number;
  /** ASID */
  asid: number;
}

/**
 * Memory request from page table walker.
 */
export interface PTWMemoryRequest {
  /** Request valid */
  valid: boolean;
  /** Walker ID */
  walkId: number;
  /** Physical address to fetch */
  address: bigint;
  /** Size (always 8 bytes for PTE) */
  size: number;
}

/**
 * Page Table Walker.
 *
 * Features:
 * - Sv48 4-level page table walk
 * - 4 concurrent walks (2 per thread)
 * - 32-entry PTE cache for intermediate levels
 * - Huge page support (detects leaf PTEs at any level)
 */
export class PageTableWalker {
  private currentCycle: number = 0;
  private globalLRU: number = 0;

  /** Statistics */
  private stats = {
    walks: 0n,
    walksCompleted: 0n,
    faults: 0n,
    pteCacheHits: 0n,
    pteCacheMisses: 0n,
  };

  /**
   * Start a new page table walk.
   * Returns walk ID if accepted, -1 if no walker available.
   */
  startWalk(
    state: PTWUnitState,
    vaddr: bigint,
    accessType: number,
    threadId: number,
    requestorId: number,
    asid: number,
    supervisorMode: boolean,
    cycle: number
  ): number {
    this.currentCycle = cycle;

    // Find idle walker
    for (const ctx of state.contexts) {
      if (ctx.state === PTWState.IDLE) {
        // Initialize walk
        ctx.state = PTWState.LEVEL3;
        ctx.request = {
          valid: true,
          vaddr,
          accessType,
          threadId,
          requestorId,
          asid,
          supervisorMode,
        };
        ctx.currentLevel = 3;
        ctx.rootBase = state.rootBase;
        ctx.pteAddr = getPTEAddr(state.rootBase, vaddr, 3);
        ctx.accumulatedPPN = 0n;
        ctx.result = createTLBMissResult();
        ctx.startCycle = cycle;

        this.stats.walks++;

        // Check PTE cache for higher levels
        const cacheResult = this.checkPTECache(state, vaddr, asid);
        if (cacheResult.hit) {
          this.stats.pteCacheHits++;
          // Skip to the level after cache hit
          ctx.currentLevel = cacheResult.level - 1;
          ctx.pteAddr = getPTEAddr(cacheResult.ppn << 12n, vaddr, ctx.currentLevel);
          ctx.state = this.levelToState(ctx.currentLevel);
        } else {
          this.stats.pteCacheMisses++;
        }

        return ctx.id;
      }
    }

    // No walker available - queue request
    const request = createPTWRequest();
    request.valid = true;
    request.vaddr = vaddr;
    request.accessType = accessType;
    request.threadId = threadId;
    request.requestorId = requestorId;
    request.asid = asid;
    request.supervisorMode = supervisorMode;
    state.pendingRequests.push(request);

    return -1;
  }

  /**
   * Get pending memory requests from active walks.
   */
  getMemoryRequests(state: PTWUnitState): PTWMemoryRequest[] {
    const requests: PTWMemoryRequest[] = [];

    for (const ctx of state.contexts) {
      if (
        ctx.state === PTWState.LEVEL3 ||
        ctx.state === PTWState.LEVEL2 ||
        ctx.state === PTWState.LEVEL1 ||
        ctx.state === PTWState.LEVEL0
      ) {
        requests.push({
          valid: true,
          walkId: ctx.id,
          address: ctx.pteAddr,
          size: 8, // PTE is 8 bytes
        });
      }
    }

    return requests;
  }

  /**
   * Deliver memory response (PTE value) to a walk.
   */
  deliverResponse(
    state: PTWUnitState,
    walkId: number,
    pteValue: bigint,
    cycle: number
  ): PTWResult | null {
    this.currentCycle = cycle;

    const ctx = state.contexts[walkId];
    if (!ctx || ctx.state === PTWState.IDLE) {
      return null;
    }

    const pte = parsePTE(pteValue);

    // Check PTE validity
    if (!pte.valid) {
      return this.completeWithFault(ctx, TLBFaultType.PAGE_FAULT);
    }

    // Check reserved bits (W=1 && R=0 is invalid)
    if (pte.write && !pte.read) {
      return this.completeWithFault(ctx, TLBFaultType.PAGE_FAULT);
    }

    // Is this a leaf PTE?
    if (pteIsLeaf(pte)) {
      return this.handleLeafPTE(state, ctx, pte);
    }

    // Pointer PTE - continue walk
    if (!pteIsPointer(pte)) {
      return this.completeWithFault(ctx, TLBFaultType.PAGE_FAULT);
    }

    // Cache this intermediate PTE
    this.insertPTECache(state, ctx.request.vaddr, ctx.currentLevel, ctx.request.asid, pte.ppn);

    // Move to next level
    ctx.currentLevel--;
    if (ctx.currentLevel < 0) {
      // Shouldn't happen - pointer at level 0
      return this.completeWithFault(ctx, TLBFaultType.PAGE_FAULT);
    }

    ctx.pteAddr = getPTEAddr(pte.ppn << 12n, ctx.request.vaddr, ctx.currentLevel);
    ctx.state = this.levelToState(ctx.currentLevel);

    return null;
  }

  /**
   * Get completed walk results and process pending requests.
   */
  tick(state: PTWUnitState, cycle: number): PTWResult[] {
    this.currentCycle = cycle;
    const results: PTWResult[] = [];

    // Collect completed walks
    for (const ctx of state.contexts) {
      if (ctx.state === PTWState.COMPLETE || ctx.state === PTWState.FAULT) {
        results.push(this.createResult(ctx));
        ctx.state = PTWState.IDLE;
        ctx.request.valid = false;
        this.stats.walksCompleted++;
      }
    }

    // Start pending requests
    while (state.pendingRequests.length > 0) {
      // Find idle walker
      let idleWalker: PTWContext | null = null;
      for (const ctx of state.contexts) {
        if (ctx.state === PTWState.IDLE) {
          idleWalker = ctx;
          break;
        }
      }

      if (!idleWalker) break;

      const request = state.pendingRequests.shift()!;
      this.startWalk(
        state,
        request.vaddr,
        request.accessType,
        request.threadId,
        request.requestorId,
        request.asid,
        request.supervisorMode,
        cycle
      );
    }

    return results;
  }

  /**
   * Update SATP (page table root) for address space switch.
   */
  updateSATP(state: PTWUnitState, rootBase: bigint, asid: number): void {
    state.rootBase = rootBase;
    state.currentASID = asid;

    // Invalidate PTE cache entries for old ASID
    // (In practice, might keep global entries)
    for (const entry of state.pteCache) {
      if (entry.valid && entry.asid !== asid) {
        entry.valid = false;
      }
    }
  }

  /**
   * Flush PTE cache.
   */
  flushPTECache(state: PTWUnitState): void {
    for (const entry of state.pteCache) {
      entry.valid = false;
    }
  }

  /**
   * Get statistics.
   */
  getStats(): typeof this.stats {
    return { ...this.stats };
  }

  /**
   * Reset statistics.
   */
  resetStats(): void {
    this.stats = {
      walks: 0n,
      walksCompleted: 0n,
      faults: 0n,
      pteCacheHits: 0n,
      pteCacheMisses: 0n,
    };
  }

  // ========== Private helpers ==========

  /**
   * Handle leaf PTE (final translation).
   */
  private handleLeafPTE(
    state: PTWUnitState,
    ctx: PTWContext,
    pte: PageTableEntry
  ): PTWResult | null {
    const accessType = ctx.request.accessType;
    const supervisorMode = ctx.request.supervisorMode;

    // Check permissions
    if (accessType === 0) {
      // Load
      if (!pte.read) {
        return this.completeWithFault(ctx, TLBFaultType.READ_FAULT);
      }
    } else if (accessType === 1) {
      // Store
      if (!pte.write) {
        return this.completeWithFault(ctx, TLBFaultType.WRITE_FAULT);
      }
    } else {
      // Fetch
      if (!pte.execute) {
        return this.completeWithFault(ctx, TLBFaultType.EXEC_FAULT);
      }
    }

    // Check user/supervisor
    if (supervisorMode) {
      // Supervisor accessing user page - check SUM (not modeled, allow)
    } else {
      if (!pte.user) {
        return this.completeWithFault(ctx, TLBFaultType.PRIVILEGE_FAULT);
      }
    }

    // Check A/D bits
    if (!pte.accessed) {
      // Would need to set A bit - for simulation, treat as fault
      // In real HW, either raise fault or HW updates A bit
      return this.completeWithFault(ctx, TLBFaultType.PAGE_FAULT);
    }
    if (accessType === 1 && !pte.dirty) {
      // Store to non-dirty page
      return this.completeWithFault(ctx, TLBFaultType.PAGE_FAULT);
    }

    // Determine page size from level where leaf was found
    const pageSize = this.levelToPageSize(ctx.currentLevel);

    // Check superpage alignment
    if (pageSize !== PageSize.PAGE_4K) {
      // For superpages, lower PPN bits must be zero
      const ppnMask = this.getSuperpagePPNMask(ctx.currentLevel);
      if ((pte.ppn & ppnMask) !== 0n) {
        return this.completeWithFault(ctx, TLBFaultType.PAGE_FAULT);
      }
    }

    // Build permissions
    const permissions: TLBPermissions = {
      read: pte.read,
      write: pte.write,
      execute: pte.execute,
      user: pte.user,
      global: pte.global,
    };

    // Build result
    ctx.result = {
      hit: true,
      ppn: pte.ppn,
      pageSize,
      permissions,
      fault: false,
      faultType: TLBFaultType.NONE,
      hitWay: -1,
    };
    ctx.state = PTWState.COMPLETE;

    return this.createResult(ctx);
  }

  /**
   * Complete walk with fault.
   */
  private completeWithFault(ctx: PTWContext, faultType: TLBFaultType): PTWResult {
    this.stats.faults++;

    ctx.result = createTLBMissResult();
    ctx.result.fault = true;
    ctx.result.faultType = faultType;
    ctx.state = PTWState.FAULT;

    return this.createResult(ctx);
  }

  /**
   * Create result from context.
   */
  private createResult(ctx: PTWContext): PTWResult {
    return {
      walkId: ctx.id,
      complete: true,
      success: !ctx.result.fault,
      vaddr: ctx.request.vaddr,
      ppn: ctx.result.ppn,
      pageSize: ctx.result.pageSize,
      permissions: ctx.result.permissions,
      fault: ctx.result.fault,
      faultType: ctx.result.faultType,
      threadId: ctx.request.threadId,
      requestorId: ctx.request.requestorId,
      asid: ctx.request.asid,
    };
  }

  /**
   * Check PTE cache for intermediate translations.
   */
  private checkPTECache(
    state: PTWUnitState,
    vaddr: bigint,
    asid: number
  ): { hit: boolean; level: number; ppn: bigint } {
    // Look for highest-level match
    for (let level = 3; level >= 1; level--) {
      const vaddrBits = this.getVaddrBitsForLevel(vaddr, level);

      for (const entry of state.pteCache) {
        if (!entry.valid) continue;
        if (entry.asid !== asid) continue;
        if (entry.level !== level) continue;
        if (entry.vaddrBits === vaddrBits) {
          entry.lruCounter = this.globalLRU++;
          return { hit: true, level, ppn: entry.ppn };
        }
      }
    }

    return { hit: false, level: 0, ppn: 0n };
  }

  /**
   * Insert entry into PTE cache.
   */
  private insertPTECache(
    state: PTWUnitState,
    vaddr: bigint,
    level: number,
    asid: number,
    ppn: bigint
  ): void {
    const vaddrBits = this.getVaddrBitsForLevel(vaddr, level);

    // Find invalid entry or LRU victim
    let targetIndex = -1;
    let minLRU = Number.MAX_SAFE_INTEGER;

    for (let i = 0; i < state.pteCache.length; i++) {
      const entry = state.pteCache[i];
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
      targetIndex = 0;
    }

    const entry = state.pteCache[targetIndex];
    if (!entry) return;

    entry.valid = true;
    entry.vaddrBits = vaddrBits;
    entry.level = level;
    entry.asid = asid;
    entry.ppn = ppn;
    entry.lruCounter = this.globalLRU++;
  }

  /**
   * Get virtual address bits used for PTE cache lookup at a level.
   */
  private getVaddrBitsForLevel(vaddr: bigint, level: number): bigint {
    // Extract VPN bits for levels >= current level
    const shift = 12 + level * 9;
    return vaddr >> BigInt(shift);
  }

  /**
   * Convert level to PTWState.
   */
  private levelToState(level: number): PTWState {
    switch (level) {
      case 3: return PTWState.LEVEL3;
      case 2: return PTWState.LEVEL2;
      case 1: return PTWState.LEVEL1;
      case 0: return PTWState.LEVEL0;
      default: return PTWState.FAULT;
    }
  }

  /**
   * Convert level to page size.
   */
  private levelToPageSize(level: number): PageSize {
    switch (level) {
      case 3: return PageSize.PAGE_512G;
      case 2: return PageSize.PAGE_1G;
      case 1: return PageSize.PAGE_2M;
      case 0: return PageSize.PAGE_4K;
      default: return PageSize.PAGE_4K;
    }
  }

  /**
   * Get PPN mask for superpage alignment check.
   */
  private getSuperpagePPNMask(level: number): bigint {
    switch (level) {
      case 3: return (1n << 27n) - 1n; // 512G: 27 bits
      case 2: return (1n << 18n) - 1n; // 1G: 18 bits
      case 1: return (1n << 9n) - 1n;  // 2M: 9 bits
      default: return 0n;
    }
  }
}

/**
 * Create a new page table walker.
 */
export function createPageTableWalker(): PageTableWalker {
  return new PageTableWalker();
}
