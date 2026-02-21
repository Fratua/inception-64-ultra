// ABOUTME: Store-to-load forwarding logic for memory disambiguation.
// ABOUTME: Checks Store Queue for matching addresses to forward data to loads.

import {
  type SQState,
  type SQEntry,
  SQEntryState,
} from '@/microarch/types/ooo';

/**
 * Store forwarding result.
 */
export interface ForwardingResult {
  /** Full forwarding available */
  canForward: boolean;
  /** Partial forwarding (some bytes from SQ, some from cache) */
  partialForward: boolean;
  /** Forwarded data (valid if canForward) */
  data: bigint;
  /** SQ index that provided the data (-1 if none) */
  sqIndex: number;
  /** Byte coverage mask (which bytes are forwarded) */
  byteMask: number;
  /** Load must wait (address unknown in older store) */
  mustWait: boolean;
  /** Conflicting store index that caused wait (-1 if none) */
  conflictIndex: number;
}

/**
 * Store Forwarding Unit.
 *
 * Implements store-to-load forwarding for memory disambiguation:
 * - Searches Store Queue for matching addresses
 * - Handles full and partial forwarding
 * - Detects when load must wait for store address computation
 *
 * Memory ordering rules:
 * - Loads can forward from older stores at same address
 * - Loads must wait if older store address is unknown
 * - Multiple partial stores can be combined
 */
export class StoreForwarding {
  /**
   * Check for store forwarding opportunities.
   *
   * @param sq Store Queue state
   * @param loadAddr Load address
   * @param loadSize Load size in bytes (1, 2, 4, 8)
   * @param loadSqTail SQ tail at time load was dispatched (stores after this are younger)
   * @param threadId Thread ID
   */
  checkForwarding(
    sq: SQState,
    loadAddr: bigint,
    loadSize: number,
    loadSqTail: number,
    threadId: number
  ): ForwardingResult {
    const head = threadId === 0 ? sq.head0 : sq.head1;
    let current = head;
    const sqSize = sq.entries.length;

    let forwardData = 0n;
    let forwardMask = 0;
    let forwardIndex = -1;
    let mustWait = false;
    let conflictIndex = -1;

    // Calculate required byte mask for load
    const requiredMask = (1 << loadSize) - 1;

    // Scan from head (oldest) to loadSqTail (youngest relevant store)
    // Note: stores at or after loadSqTail are younger than the load
    while (current !== loadSqTail) {
      const entry = sq.entries[current];

      if (entry && entry.threadId === threadId && entry.state !== SQEntryState.INVALID) {
        // Check if store overlaps with load
        const overlapResult = this.checkOverlap(
          entry,
          loadAddr,
          loadSize
        );

        if (overlapResult.overlaps) {
          if (!entry.addressValid) {
            // Store address not computed yet - must wait
            mustWait = true;
            conflictIndex = current;
            break;
          }

          if (entry.dataValid) {
            // Can forward from this store
            const { data, mask } = this.extractForwardData(
              entry,
              loadAddr,
              loadSize
            );

            // Merge with existing forwarded data (newer stores take precedence)
            forwardData = this.mergeForwardData(forwardData, forwardMask, data, mask);
            forwardMask |= mask;
            forwardIndex = current;
          } else {
            // Store data not ready - must wait
            mustWait = true;
            conflictIndex = current;
            break;
          }
        }
      }

      current = (current + 1) % sqSize;
    }

    // Check if we have full coverage
    const canForward = !mustWait && (forwardMask & requiredMask) === requiredMask;
    const partialForward = !mustWait && forwardMask !== 0 && !canForward;

    return {
      canForward,
      partialForward,
      data: canForward ? forwardData : 0n,
      sqIndex: forwardIndex,
      byteMask: forwardMask,
      mustWait,
      conflictIndex,
    };
  }

  /**
   * Forward data from a specific SQ entry.
   */
  forwardFromEntry(
    entry: SQEntry,
    loadAddr: bigint,
    loadSize: number
  ): { data: bigint; complete: boolean } {
    if (!entry.addressValid || !entry.dataValid) {
      return { data: 0n, complete: false };
    }

    const { data, mask } = this.extractForwardData(entry, loadAddr, loadSize);
    const requiredMask = (1 << loadSize) - 1;
    const complete = (mask & requiredMask) === requiredMask;

    return { data, complete };
  }

  /**
   * Check if there are any unresolved store addresses that might conflict.
   */
  hasUnresolvedStores(
    sq: SQState,
    loadAddr: bigint,
    loadSize: number,
    loadSqTail: number,
    threadId: number
  ): boolean {
    const head = threadId === 0 ? sq.head0 : sq.head1;
    let current = head;
    const sqSize = sq.entries.length;

    while (current !== loadSqTail) {
      const entry = sq.entries[current];

      if (entry && entry.threadId === threadId && entry.state !== SQEntryState.INVALID) {
        if (!entry.addressValid) {
          // Unknown store address - might conflict
          return true;
        }
      }

      current = (current + 1) % sqSize;
    }

    return false;
  }

  /**
   * Mark a store address as resolved and check for waiting loads.
   * Returns indices of loads that can now proceed.
   */
  resolveStoreAddress(
    sq: SQState,
    sqIndex: number,
    address: bigint,
    size: number
  ): void {
    const entry = sq.entries[sqIndex];
    if (!entry) return;

    entry.address = address;
    entry.addressValid = true;
    entry.size = size;
  }

  /**
   * Mark store data as ready.
   */
  resolveStoreData(
    sq: SQState,
    sqIndex: number,
    data: bigint
  ): void {
    const entry = sq.entries[sqIndex];
    if (!entry) return;

    entry.data = data;
    entry.dataValid = true;
  }

  // ========== Private helpers ==========

  /**
   * Check if store entry overlaps with load address range.
   */
  private checkOverlap(
    entry: SQEntry,
    loadAddr: bigint,
    loadSize: number
  ): { overlaps: boolean } {
    if (!entry.addressValid) {
      // Unknown address - assume potential overlap
      return { overlaps: true };
    }

    const storeStart = entry.address;
    const storeEnd = storeStart + BigInt(entry.size);
    const loadStart = loadAddr;
    const loadEnd = loadStart + BigInt(loadSize);

    // Check for any overlap
    const overlaps = storeStart < loadEnd && loadStart < storeEnd;

    return { overlaps };
  }

  /**
   * Extract forwarded data from a store entry.
   */
  private extractForwardData(
    entry: SQEntry,
    loadAddr: bigint,
    loadSize: number
  ): { data: bigint; mask: number } {
    const storeAddr = entry.address;
    const storeData = entry.data;
    const storeSize = entry.size;

    let data = 0n;
    let mask = 0;

    // Calculate byte-by-byte forwarding
    for (let i = 0; i < loadSize; i++) {
      const loadByteAddr = loadAddr + BigInt(i);

      if (loadByteAddr >= storeAddr && loadByteAddr < storeAddr + BigInt(storeSize)) {
        // This byte is covered by the store
        const storeByteOffset = Number(loadByteAddr - storeAddr);
        const storeByte = (storeData >> BigInt(storeByteOffset * 8)) & 0xFFn;

        data |= storeByte << BigInt(i * 8);
        mask |= 1 << i;
      }
    }

    return { data, mask };
  }

  /**
   * Merge two forwarded data values with their masks.
   * New data takes precedence where masks overlap.
   */
  private mergeForwardData(
    existingData: bigint,
    existingMask: number,
    newData: bigint,
    newMask: number
  ): bigint {
    let result = existingData;

    // For each byte in new data
    for (let i = 0; i < 8; i++) {
      if (newMask & (1 << i)) {
        // Clear existing byte and insert new byte
        const byteMask = 0xFFn << BigInt(i * 8);
        result = (result & ~byteMask) | (newData & byteMask);
      }
    }

    return result;
  }
}

/**
 * Create a new store forwarding unit.
 */
export function createStoreForwarding(): StoreForwarding {
  return new StoreForwarding();
}
