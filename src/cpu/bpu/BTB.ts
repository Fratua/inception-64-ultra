// ABOUTME: Branch Target Buffer for storing branch target addresses.
// ABOUTME: 8K entries, 4-way set associative with LRU replacement.

/**
 * Branch type classification.
 */
export enum BranchType {
  /** Conditional branch (BEQ, BNE, etc.) */
  CONDITIONAL = 0,
  /** Direct jump (JAL) */
  DIRECT_JUMP = 1,
  /** Indirect jump (JALR not to ra) */
  INDIRECT_JUMP = 2,
  /** Call (JAL/JALR with rd=ra) */
  CALL = 3,
  /** Return (JALR from ra) */
  RETURN = 4,
}

/**
 * BTB entry.
 */
export interface BTBEntry {
  /** Entry is valid */
  valid: boolean;
  /** Tag bits from PC */
  tag: bigint;
  /** Predicted target address */
  target: bigint;
  /** Branch type */
  branchType: BranchType;
  /** LRU counter for replacement */
  lru: number;
}

/**
 * BTB lookup result.
 */
export interface BTBLookupResult {
  /** Entry was found */
  hit: boolean;
  /** Predicted target (0 if miss) */
  target: bigint;
  /** Branch type (CONDITIONAL if miss) */
  branchType: BranchType;
  /** Set index (for update) */
  setIndex: number;
  /** Way index (for update, -1 if miss) */
  wayIndex: number;
}

/**
 * BTB configuration.
 */
export interface BTBConfig {
  /** Number of sets (power of 2) */
  numSets: number;
  /** Number of ways (associativity) */
  numWays: number;
}

/**
 * Default BTB configuration: 8K entries, 4-way = 2048 sets.
 */
export const DEFAULT_BTB_CONFIG: BTBConfig = {
  numSets: 2048,
  numWays: 4,
};

/**
 * Branch Target Buffer.
 *
 * Features:
 * - 8K entries total (2048 sets × 4 ways)
 * - PC-indexed, tag-matched
 * - Stores target address and branch type
 * - LRU replacement within each set
 *
 * Used to predict:
 * - Target address for taken branches
 * - Whether instruction at PC is a branch
 * - Type of branch (for RAS interaction)
 */
export class BTB {
  private readonly config: BTBConfig;
  private readonly entries: BTBEntry[][];
  private readonly setMask: bigint;
  private readonly tagShift: number;

  // Statistics
  private lookups: number = 0;
  private hits: number = 0;
  private misses: number = 0;
  private updates: number = 0;

  constructor(config: BTBConfig = DEFAULT_BTB_CONFIG) {
    this.config = config;

    // Calculate index bits: log2(numSets)
    const indexBits = Math.log2(config.numSets);
    this.setMask = BigInt((1 << indexBits) - 1);
    this.tagShift = indexBits + 2; // +2 for instruction alignment (4-byte)

    // Initialize entries
    this.entries = [];
    for (let set = 0; set < config.numSets; set++) {
      const ways: BTBEntry[] = [];
      for (let way = 0; way < config.numWays; way++) {
        ways.push({
          valid: false,
          tag: 0n,
          target: 0n,
          branchType: BranchType.CONDITIONAL,
          lru: way,
        });
      }
      this.entries.push(ways);
    }
  }

  /**
   * Look up a PC in the BTB.
   */
  lookup(pc: bigint): BTBLookupResult {
    this.lookups++;

    const setIndex = Number((pc >> 2n) & this.setMask);
    const tag = pc >> BigInt(this.tagShift);
    const set = this.entries[setIndex];

    if (!set) {
      this.misses++;
      return {
        hit: false,
        target: 0n,
        branchType: BranchType.CONDITIONAL,
        setIndex,
        wayIndex: -1,
      };
    }

    // Search all ways for matching tag
    for (let way = 0; way < this.config.numWays; way++) {
      const entry = set[way];
      if (entry && entry.valid && entry.tag === tag) {
        this.hits++;

        // Update LRU (make this way most recently used)
        this.updateLRU(set, way);

        return {
          hit: true,
          target: entry.target,
          branchType: entry.branchType,
          setIndex,
          wayIndex: way,
        };
      }
    }

    this.misses++;
    return {
      hit: false,
      target: 0n,
      branchType: BranchType.CONDITIONAL,
      setIndex,
      wayIndex: -1,
    };
  }

  /**
   * Update BTB on branch resolution.
   */
  update(pc: bigint, target: bigint, branchType: BranchType): void {
    this.updates++;

    const setIndex = Number((pc >> 2n) & this.setMask);
    const tag = pc >> BigInt(this.tagShift);
    const set = this.entries[setIndex];

    if (!set) {
      return;
    }

    // Check if entry already exists
    for (let way = 0; way < this.config.numWays; way++) {
      const entry = set[way];
      if (entry && entry.valid && entry.tag === tag) {
        // Update existing entry
        entry.target = target;
        entry.branchType = branchType;
        this.updateLRU(set, way);
        return;
      }
    }

    // Allocate new entry in LRU way
    const lruWay = this.findLRUWay(set);
    const entry = set[lruWay];
    if (entry) {
      entry.valid = true;
      entry.tag = tag;
      entry.target = target;
      entry.branchType = branchType;
      this.updateLRU(set, lruWay);
    }
  }

  /**
   * Invalidate a BTB entry (e.g., on self-modifying code).
   */
  invalidate(pc: bigint): void {
    const setIndex = Number((pc >> 2n) & this.setMask);
    const tag = pc >> BigInt(this.tagShift);
    const set = this.entries[setIndex];

    if (!set) {
      return;
    }

    for (let way = 0; way < this.config.numWays; way++) {
      const entry = set[way];
      if (entry && entry.valid && entry.tag === tag) {
        entry.valid = false;
        return;
      }
    }
  }

  /**
   * Update LRU counters (tree-PLRU approximation for simplicity).
   */
  private updateLRU(set: BTBEntry[], accessedWay: number): void {
    // Simple LRU: accessed way gets highest counter, others decrement
    for (let way = 0; way < set.length; way++) {
      const entry = set[way];
      if (entry) {
        if (way === accessedWay) {
          entry.lru = this.config.numWays - 1;
        } else if (entry.lru > 0) {
          entry.lru--;
        }
      }
    }
  }

  /**
   * Find the LRU way for replacement.
   */
  private findLRUWay(set: BTBEntry[]): number {
    let minLRU = this.config.numWays;
    let lruWay = 0;

    // First, look for invalid entries
    for (let way = 0; way < set.length; way++) {
      const entry = set[way];
      if (entry && !entry.valid) {
        return way;
      }
    }

    // Find way with lowest LRU counter
    for (let way = 0; way < set.length; way++) {
      const entry = set[way];
      if (entry && entry.lru < minLRU) {
        minLRU = entry.lru;
        lruWay = way;
      }
    }

    return lruWay;
  }

  /**
   * Get BTB statistics.
   */
  getStats(): {
    lookups: number;
    hits: number;
    misses: number;
    hitRate: number;
    updates: number;
  } {
    return {
      lookups: this.lookups,
      hits: this.hits,
      misses: this.misses,
      hitRate: this.lookups > 0 ? this.hits / this.lookups : 0,
      updates: this.updates,
    };
  }

  /**
   * Reset statistics.
   */
  resetStats(): void {
    this.lookups = 0;
    this.hits = 0;
    this.misses = 0;
    this.updates = 0;
  }

  /**
   * Reset all BTB state.
   */
  reset(): void {
    for (const set of this.entries) {
      for (const entry of set) {
        entry.valid = false;
        entry.tag = 0n;
        entry.target = 0n;
        entry.branchType = BranchType.CONDITIONAL;
      }
    }
    this.resetStats();
  }
}

/**
 * Create a new BTB.
 */
export function createBTB(config: BTBConfig = DEFAULT_BTB_CONFIG): BTB {
  return new BTB(config);
}
