// ABOUTME: Object pool for instruction tokens to minimize allocations.
// ABOUTME: Provides fast allocation/deallocation for 256+ active tokens.

import * as THREE from 'three/webgpu';

/**
 * Instruction type categories for visualization.
 */
export enum InstructionType {
  ALU = 'alu',           // Integer ALU operations
  FP = 'fp',             // Floating point operations
  MEMORY = 'memory',     // Load/store operations
  BRANCH = 'branch',     // Branch/jump operations
  VECTOR = 'vector',     // Vector/SIMD operations
  SYSTEM = 'system',     // System/CSR operations
  NOP = 'nop',           // No operation
}

/**
 * Token visual state.
 */
export enum TokenState {
  FLOWING = 'flowing',     // Normal movement through pipeline
  STALLED = 'stalled',     // Waiting for dependency/resource
  FLUSHED = 'flushed',     // Being flushed due to mispredict
  RETIRING = 'retiring',   // About to retire
  SPECULATIVE = 'speculative', // Speculative execution
}

/**
 * Instruction token data.
 */
export interface InstructionToken {
  /** Unique token ID */
  id: number;
  /** Instruction ID (ROB entry) */
  instructionId: number;
  /** Program counter */
  pc: bigint;
  /** Instruction type */
  type: InstructionType;
  /** Current state */
  state: TokenState;
  /** Thread ID (0 or 1 for SMT) */
  threadId: number;
  /** Current pipeline stage */
  currentStage: string;
  /** Target pipeline stage */
  targetStage: string;
  /** Progress between stages (0-1) */
  stageProgress: number;
  /** Current 3D position */
  position: THREE.Vector3;
  /** Target 3D position */
  targetPosition: THREE.Vector3;
  /** Current color */
  color: THREE.Color;
  /** Current scale */
  scale: number;
  /** Current opacity */
  opacity: number;
  /** Is this token active (in use) */
  active: boolean;
  /** Time since entering current state (ms) */
  stateTime: number;
  /** Whether this instruction is speculative */
  isSpeculative: boolean;
  /** Opcode for display */
  opcode?: number;
  /** Mnemonic for display */
  mnemonic?: string;
}

/**
 * Colors for different instruction types.
 */
export const INSTRUCTION_TYPE_COLORS: Record<InstructionType, number> = {
  [InstructionType.ALU]: 0x44ff44,      // Green
  [InstructionType.FP]: 0xff8844,       // Orange
  [InstructionType.MEMORY]: 0x4488ff,   // Blue
  [InstructionType.BRANCH]: 0xaa44ff,   // Purple
  [InstructionType.VECTOR]: 0x44ffff,   // Cyan
  [InstructionType.SYSTEM]: 0xff44ff,   // Magenta
  [InstructionType.NOP]: 0x888888,      // Gray
};

/**
 * Configuration for the token pool.
 */
export interface TokenPoolConfig {
  /** Initial pool size */
  initialSize?: number;
  /** Maximum pool size */
  maxSize?: number;
  /** Growth factor when pool is exhausted */
  growthFactor?: number;
}

const DEFAULT_CONFIG: Required<TokenPoolConfig> = {
  initialSize: 256,
  maxSize: 1024,
  growthFactor: 2,
};

/**
 * Statistics about pool usage.
 */
export interface TokenPoolStats {
  /** Total tokens in pool */
  totalSize: number;
  /** Currently active tokens */
  activeCount: number;
  /** Available tokens */
  availableCount: number;
  /** Peak active tokens */
  peakActive: number;
  /** Total allocations */
  totalAllocations: number;
  /** Total deallocations */
  totalDeallocations: number;
}

/**
 * Object pool for instruction tokens.
 * Minimizes memory allocations during animation.
 */
export class TokenPool {
  private config: Required<TokenPoolConfig>;
  private tokens: InstructionToken[] = [];
  private freeIndices: number[] = [];
  private nextId: number = 0;

  // O(1) lookup map from token reference to pool index
  private tokenToIndex: WeakMap<InstructionToken, number> = new WeakMap();

  // Statistics
  private stats: TokenPoolStats = {
    totalSize: 0,
    activeCount: 0,
    availableCount: 0,
    peakActive: 0,
    totalAllocations: 0,
    totalDeallocations: 0,
  };

  constructor(config: TokenPoolConfig = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.initializePool(this.config.initialSize);
  }

  /**
   * Initialize the pool with a given size.
   */
  private initializePool(size: number): void {
    for (let i = 0; i < size; i++) {
      const token = this.createEmptyToken(i);
      this.tokens.push(token);
      this.freeIndices.push(i);
      // Register token in lookup map for O(1) deallocation
      this.tokenToIndex.set(token, i);
    }
    this.stats.totalSize = size;
    this.stats.availableCount = size;
  }

  /**
   * Create an empty/inactive token.
   */
  private createEmptyToken(index: number): InstructionToken {
    return {
      id: -1,
      instructionId: -1,
      pc: BigInt(0),
      type: InstructionType.NOP,
      state: TokenState.FLOWING,
      threadId: 0,
      currentStage: '',
      targetStage: '',
      stageProgress: 0,
      position: new THREE.Vector3(),
      targetPosition: new THREE.Vector3(),
      color: new THREE.Color(0x888888),
      scale: 1,
      opacity: 1,
      active: false,
      stateTime: 0,
      isSpeculative: false,
    };
  }

  /**
   * Allocate a token from the pool.
   */
  allocate(data: {
    instructionId: number;
    pc: bigint;
    type: InstructionType;
    threadId?: number;
    stage: string;
    position: THREE.Vector3;
    isSpeculative?: boolean;
    opcode?: number;
    mnemonic?: string;
  }): InstructionToken | null {
    // Check if we need to grow the pool
    if (this.freeIndices.length === 0) {
      if (!this.grow()) {
        console.warn('TokenPool: Max size reached, cannot allocate new token');
        return null;
      }
    }

    // Get a free token
    const index = this.freeIndices.pop()!;
    const token = this.tokens[index]!;

    // Initialize token
    token.id = this.nextId++;
    token.instructionId = data.instructionId;
    token.pc = data.pc;
    token.type = data.type;
    token.state = TokenState.FLOWING;
    token.threadId = data.threadId ?? 0;
    token.currentStage = data.stage;
    token.targetStage = data.stage;
    token.stageProgress = 0;
    token.position.copy(data.position);
    token.targetPosition.copy(data.position);
    token.color.setHex(INSTRUCTION_TYPE_COLORS[data.type]);
    token.scale = 1;
    token.opacity = 1;
    token.active = true;
    token.stateTime = 0;
    token.isSpeculative = data.isSpeculative ?? false;
    token.opcode = data.opcode;
    token.mnemonic = data.mnemonic;

    // Update stats
    this.stats.activeCount++;
    this.stats.availableCount--;
    this.stats.totalAllocations++;
    if (this.stats.activeCount > this.stats.peakActive) {
      this.stats.peakActive = this.stats.activeCount;
    }

    return token;
  }

  /**
   * Deallocate a token back to the pool.
   * Uses O(1) lookup via WeakMap.
   */
  deallocate(token: InstructionToken): void {
    if (!token.active) {
      return;
    }

    // O(1) lookup of token's index in the pool
    const index = this.tokenToIndex.get(token);
    if (index === undefined) {
      console.warn('TokenPool: Attempted to deallocate token not in pool');
      return;
    }

    // Reset token state
    token.active = false;
    token.id = -1;
    token.instructionId = -1;

    // Return to free list
    this.freeIndices.push(index);

    // Update stats
    this.stats.activeCount--;
    this.stats.availableCount++;
    this.stats.totalDeallocations++;
  }

  /**
   * Deallocate a token by ID.
   */
  deallocateById(id: number): boolean {
    const token = this.getById(id);
    if (token) {
      this.deallocate(token);
      return true;
    }
    return false;
  }

  /**
   * Grow the pool by the growth factor.
   */
  private grow(): boolean {
    const currentSize = this.tokens.length;
    const newSize = Math.min(
      Math.floor(currentSize * this.config.growthFactor),
      this.config.maxSize
    );

    if (newSize <= currentSize) {
      return false;
    }

    const growth = newSize - currentSize;
    for (let i = 0; i < growth; i++) {
      const index = currentSize + i;
      const token = this.createEmptyToken(index);
      this.tokens.push(token);
      this.freeIndices.push(index);
      // Register token in lookup map for O(1) deallocation
      this.tokenToIndex.set(token, index);
    }

    this.stats.totalSize = newSize;
    this.stats.availableCount += growth;

    console.log(`TokenPool: Grew from ${currentSize} to ${newSize} tokens`);
    return true;
  }

  /**
   * Get a token by ID.
   */
  getById(id: number): InstructionToken | null {
    for (const token of this.tokens) {
      if (token.active && token.id === id) {
        return token;
      }
    }
    return null;
  }

  /**
   * Get a token by instruction ID.
   */
  getByInstructionId(instructionId: number): InstructionToken | null {
    for (const token of this.tokens) {
      if (token.active && token.instructionId === instructionId) {
        return token;
      }
    }
    return null;
  }

  /**
   * Get all active tokens.
   */
  getActiveTokens(): InstructionToken[] {
    return this.tokens.filter(token => token.active);
  }

  /**
   * Get all active tokens for a specific thread.
   */
  getTokensByThread(threadId: number): InstructionToken[] {
    return this.tokens.filter(token => token.active && token.threadId === threadId);
  }

  /**
   * Get all active tokens in a specific stage.
   */
  getTokensByStage(stage: string): InstructionToken[] {
    return this.tokens.filter(token => token.active && token.currentStage === stage);
  }

  /**
   * Get all speculative tokens.
   */
  getSpeculativeTokens(): InstructionToken[] {
    return this.tokens.filter(token => token.active && token.isSpeculative);
  }

  /**
   * Deallocate all speculative tokens (for branch flush).
   */
  flushSpeculative(): InstructionToken[] {
    const flushed: InstructionToken[] = [];
    for (const token of this.tokens) {
      if (token.active && token.isSpeculative) {
        flushed.push(token);
        // Don't deallocate yet - let the animation system handle it
      }
    }
    return flushed;
  }

  /**
   * Update all active tokens.
   * @param deltaTime Time since last update in seconds
   * @param updateFn Function to update each token
   */
  updateAll(deltaTime: number, updateFn: (token: InstructionToken, deltaTime: number) => void): void {
    for (const token of this.tokens) {
      if (token.active) {
        token.stateTime += deltaTime * 1000;
        updateFn(token, deltaTime);
      }
    }
  }

  /**
   * Iterate over all active tokens.
   */
  forEach(fn: (token: InstructionToken) => void): void {
    for (const token of this.tokens) {
      if (token.active) {
        fn(token);
      }
    }
  }

  /**
   * Get pool statistics.
   */
  getStats(): TokenPoolStats {
    return { ...this.stats };
  }

  /**
   * Get the number of active tokens.
   */
  getActiveCount(): number {
    return this.stats.activeCount;
  }

  /**
   * Check if the pool has available tokens.
   */
  hasAvailable(): boolean {
    return this.stats.availableCount > 0 || this.stats.totalSize < this.config.maxSize;
  }

  /**
   * Clear all active tokens.
   */
  clear(): void {
    for (let i = 0; i < this.tokens.length; i++) {
      const token = this.tokens[i]!;
      if (token.active) {
        token.active = false;
        token.id = -1;
        token.instructionId = -1;
        this.freeIndices.push(i);
      }
    }
    this.stats.activeCount = 0;
    this.stats.availableCount = this.stats.totalSize;
  }

  /**
   * Reset the pool to initial state.
   */
  reset(): void {
    this.tokens = [];
    this.freeIndices = [];
    this.nextId = 0;
    this.tokenToIndex = new WeakMap();
    this.stats = {
      totalSize: 0,
      activeCount: 0,
      availableCount: 0,
      peakActive: 0,
      totalAllocations: 0,
      totalDeallocations: 0,
    };
    this.initializePool(this.config.initialSize);
  }
}

/**
 * Singleton instance for global token pool.
 */
let globalTokenPool: TokenPool | null = null;

/**
 * Get the global token pool instance.
 */
export function getTokenPool(): TokenPool {
  if (!globalTokenPool) {
    globalTokenPool = new TokenPool();
  }
  return globalTokenPool;
}

/**
 * Reset the global token pool.
 */
export function resetTokenPool(): void {
  if (globalTokenPool) {
    globalTokenPool.reset();
    globalTokenPool = null;
  }
}
