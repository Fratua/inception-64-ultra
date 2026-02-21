// ABOUTME: Aggregates simulation metrics for visualization (thermal heatmap, stats display).
// ABOUTME: Tracks switching activity per gate, cache hit rates, IPC, and branch prediction accuracy.

import { SimulationEventBridge, SimulationEvent, getSimulationEventBridge } from '../events/SimulationEventBridge';

/**
 * Time-windowed metric for tracking rolling averages.
 */
interface WindowedMetric {
  /** Raw values within the current window */
  values: number[];
  /** Current sum for quick average calculation */
  sum: number;
  /** Maximum window size (in cycles) */
  windowSize: number;
  /** Write position (circular buffer) */
  writeIndex: number;
  /** Whether buffer has wrapped */
  wrapped: boolean;
}

/**
 * Per-gate activity metrics.
 */
export interface GateActivityMetrics {
  /** Gate ID */
  gateId: number;
  /** Total transitions in current window */
  transitionCount: number;
  /** Activity level (0-1) normalized */
  activityLevel: number;
  /** Last transition cycle */
  lastTransitionCycle: number;
}

/**
 * Cache statistics per level.
 */
export interface CacheStats {
  /** Cache level (1, 2, 3) */
  level: number;
  /** Total hits */
  hits: number;
  /** Total misses */
  misses: number;
  /** Hit rate (0-1) */
  hitRate: number;
  /** Average hit latency in cycles */
  avgHitLatency: number;
  /** Average miss latency in cycles */
  avgMissLatency: number;
  /** Evictions count */
  evictions: number;
  /** Prefetch count */
  prefetches: number;
}

/**
 * Branch prediction statistics.
 */
export interface BranchStats {
  /** Total branches */
  total: number;
  /** Correct predictions */
  correct: number;
  /** Mispredictions */
  mispredicts: number;
  /** Prediction accuracy (0-1) */
  accuracy: number;
  /** Total instructions flushed due to mispredicts */
  totalFlushed: number;
  /** Average flush cost per mispredict */
  avgFlushCost: number;
}

/**
 * Pipeline statistics.
 */
export interface PipelineStats {
  /** Instructions retired */
  instructionsRetired: number;
  /** Total cycles */
  totalCycles: number;
  /** Instructions per cycle (IPC) */
  ipc: number;
  /** Stall cycles */
  stallCycles: number;
  /** Stall rate (0-1) */
  stallRate: number;
  /** Flush count */
  flushes: number;
}

/**
 * Vector execution statistics.
 */
export interface VectorStats {
  /** Total vector operations */
  totalOps: number;
  /** Average lanes utilized (0-4 for 256-bit) */
  avgLanesActive: number;
  /** Lane utilization (0-1) */
  laneUtilization: number;
  /** Chaining events */
  chainingEvents: number;
}

/**
 * SMT thread statistics.
 */
export interface SMTStats {
  /** Stats per thread */
  threads: Map<number, {
    instructionsRetired: number;
    cycles: number;
    ipc: number;
  }>;
  /** Thread switches */
  threadSwitches: number;
  /** Overall SMT efficiency */
  efficiency: number;
}

/**
 * Subsystem activity for thermal heatmap.
 */
export interface SubsystemActivity {
  /** Subsystem name */
  name: string;
  /** Gate IDs in this subsystem */
  gateIds: number[];
  /** Current activity level (0-1) */
  activityLevel: number;
  /** Peak activity (for scaling) */
  peakActivity: number;
  /** Temperature estimate (arbitrary units) */
  temperature: number;
}

/**
 * Complete metrics snapshot.
 */
export interface MetricsSnapshot {
  /** Current cycle */
  cycle: number;
  /** Timestamp */
  timestamp: number;
  /** Per-gate activity */
  gateActivity: Map<number, GateActivityMetrics>;
  /** Cache stats per level */
  cacheStats: Map<number, CacheStats>;
  /** Branch prediction stats */
  branchStats: BranchStats;
  /** Pipeline stats */
  pipelineStats: PipelineStats;
  /** Vector stats */
  vectorStats: VectorStats;
  /** SMT stats */
  smtStats: SMTStats;
  /** Subsystem activity for thermal map */
  subsystemActivity: Map<string, SubsystemActivity>;
}

/**
 * Configuration for the metrics aggregator.
 */
export interface MetricsAggregatorConfig {
  /** Window size for rolling averages (cycles) */
  windowSize?: number;
  /** Update interval for subscribers (cycles) */
  updateInterval?: number;
  /** Enable per-gate activity tracking (can be memory intensive for 5M gates) */
  enableGateActivity?: boolean;
  /** Maximum gates to track individually (for large designs) */
  maxTrackedGates?: number;
}

const DEFAULT_CONFIG: Required<MetricsAggregatorConfig> = {
  windowSize: 1000,
  updateInterval: 10,
  enableGateActivity: false,
  maxTrackedGates: 10000,
};

/**
 * Callback for metrics updates.
 */
export type MetricsUpdateCallback = (snapshot: MetricsSnapshot) => void;

/**
 * Aggregates simulation metrics for visualization and analysis.
 * Tracks switching activity, cache performance, branch prediction, and more.
 */
export class MetricsAggregator {
  private config: Required<MetricsAggregatorConfig>;
  private eventBridge: SimulationEventBridge;

  // Metrics storage
  private gateActivity: Map<number, GateActivityMetrics> = new Map();
  private cacheStats: Map<number, CacheStats> = new Map();
  private branchStats: BranchStats;
  private pipelineStats: PipelineStats;
  private vectorStats: VectorStats;
  private smtStats: SMTStats;
  private subsystemActivity: Map<string, SubsystemActivity> = new Map();

  // Windowed metrics for rolling averages
  private ipcWindow: WindowedMetric;
  private hitRateWindows: Map<number, WindowedMetric> = new Map();

  // Update management
  private currentCycle: number = 0;
  private lastUpdateCycle: number = 0;
  private subscribers: Set<MetricsUpdateCallback> = new Set();

  // Event subscriptions for cleanup
  private unsubscribeFunctions: Array<() => void> = [];

  constructor(config: MetricsAggregatorConfig = {}, eventBridge?: SimulationEventBridge) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.eventBridge = eventBridge ?? getSimulationEventBridge();

    // Initialize stats objects
    this.branchStats = this.createEmptyBranchStats();
    this.pipelineStats = this.createEmptyPipelineStats();
    this.vectorStats = this.createEmptyVectorStats();
    this.smtStats = this.createEmptySMTStats();

    // Initialize windowed metrics
    this.ipcWindow = this.createWindowedMetric(this.config.windowSize);

    // Initialize cache stats for L1, L2, L3
    for (const level of [1, 2, 3]) {
      this.cacheStats.set(level, this.createEmptyCacheStats(level));
      this.hitRateWindows.set(level, this.createWindowedMetric(this.config.windowSize));
    }

    // Subscribe to simulation events
    this.setupEventSubscriptions();
  }

  /**
   * Subscribe to metrics updates.
   */
  subscribe(callback: MetricsUpdateCallback): () => void {
    this.subscribers.add(callback);
    return () => this.subscribers.delete(callback);
  }

  /**
   * Get the current metrics snapshot.
   */
  getSnapshot(): MetricsSnapshot {
    return {
      cycle: this.currentCycle,
      timestamp: performance.now(),
      gateActivity: new Map(this.gateActivity),
      cacheStats: new Map(this.cacheStats),
      branchStats: { ...this.branchStats },
      pipelineStats: { ...this.pipelineStats },
      vectorStats: { ...this.vectorStats },
      smtStats: {
        threads: new Map(this.smtStats.threads),
        threadSwitches: this.smtStats.threadSwitches,
        efficiency: this.smtStats.efficiency,
      },
      subsystemActivity: new Map(this.subsystemActivity),
    };
  }

  /**
   * Get cache stats for a specific level.
   */
  getCacheStats(level: number): CacheStats | undefined {
    return this.cacheStats.get(level);
  }

  /**
   * Get branch prediction stats.
   */
  getBranchStats(): BranchStats {
    return { ...this.branchStats };
  }

  /**
   * Get pipeline stats.
   */
  getPipelineStats(): PipelineStats {
    return { ...this.pipelineStats };
  }

  /**
   * Get IPC (instructions per cycle).
   */
  getIPC(): number {
    return this.pipelineStats.ipc;
  }

  /**
   * Get gate activity for a specific gate.
   */
  getGateActivity(gateId: number): GateActivityMetrics | undefined {
    return this.gateActivity.get(gateId);
  }

  /**
   * Get subsystem activity for thermal visualization.
   */
  getSubsystemActivity(subsystemName: string): SubsystemActivity | undefined {
    return this.subsystemActivity.get(subsystemName);
  }

  /**
   * Get all subsystem activities.
   */
  getAllSubsystemActivity(): Map<string, SubsystemActivity> {
    return new Map(this.subsystemActivity);
  }

  /**
   * Register a subsystem for thermal tracking.
   * @param name Subsystem name (e.g., "ALU", "FPU", "L1_Cache")
   * @param gateIds Array of gate IDs that belong to this subsystem
   */
  registerSubsystem(name: string, gateIds: number[]): void {
    this.subsystemActivity.set(name, {
      name,
      gateIds,
      activityLevel: 0,
      peakActivity: 0,
      temperature: 0,
    });
  }

  /**
   * Record a gate transition (for thermal/activity tracking).
   */
  recordGateTransition(gateId: number): void {
    if (!this.config.enableGateActivity) return;
    if (this.gateActivity.size >= this.config.maxTrackedGates && !this.gateActivity.has(gateId)) {
      return;
    }

    let metrics = this.gateActivity.get(gateId);
    if (!metrics) {
      metrics = {
        gateId,
        transitionCount: 0,
        activityLevel: 0,
        lastTransitionCycle: this.currentCycle,
      };
      this.gateActivity.set(gateId, metrics);
    }

    metrics.transitionCount++;
    metrics.lastTransitionCycle = this.currentCycle;
    metrics.activityLevel = Math.min(1, metrics.transitionCount / this.config.windowSize);
  }

  /**
   * Record multiple gate transitions (from simulation step).
   */
  recordGateTransitions(gateIds: number[]): void {
    for (const gateId of gateIds) {
      this.recordGateTransition(gateId);
    }
  }

  /**
   * Update cycle count and potentially notify subscribers.
   */
  tick(cycle: number): void {
    this.currentCycle = cycle;

    // Update rolling IPC
    const retired = this.pipelineStats.instructionsRetired;
    const previousRetired = this.ipcWindow.values[this.ipcWindow.writeIndex] ?? 0;
    this.addToWindow(this.ipcWindow, retired - previousRetired);

    // Calculate IPC from window
    if (this.ipcWindow.wrapped || this.ipcWindow.writeIndex > 0) {
      const windowRetired = this.ipcWindow.sum;
      const windowCycles = this.ipcWindow.wrapped ? this.ipcWindow.windowSize : this.ipcWindow.writeIndex;
      this.pipelineStats.ipc = windowCycles > 0 ? windowRetired / windowCycles : 0;
    }

    // Update subsystem temperatures (decay + activity)
    this.updateSubsystemTemperatures();

    // Notify subscribers if update interval reached
    if (cycle - this.lastUpdateCycle >= this.config.updateInterval) {
      this.notifySubscribers();
      this.lastUpdateCycle = cycle;
    }
  }

  /**
   * Reset all metrics.
   */
  reset(): void {
    this.gateActivity.clear();
    this.branchStats = this.createEmptyBranchStats();
    this.pipelineStats = this.createEmptyPipelineStats();
    this.vectorStats = this.createEmptyVectorStats();
    this.smtStats = this.createEmptySMTStats();

    for (const level of [1, 2, 3]) {
      this.cacheStats.set(level, this.createEmptyCacheStats(level));
      this.hitRateWindows.set(level, this.createWindowedMetric(this.config.windowSize));
    }

    this.ipcWindow = this.createWindowedMetric(this.config.windowSize);
    this.currentCycle = 0;
    this.lastUpdateCycle = 0;

    // Reset subsystem activity but keep registrations
    for (const subsystem of this.subsystemActivity.values()) {
      subsystem.activityLevel = 0;
      subsystem.peakActivity = 0;
      subsystem.temperature = 0;
    }
  }

  /**
   * Clean up subscriptions.
   */
  dispose(): void {
    for (const unsubscribe of this.unsubscribeFunctions) {
      unsubscribe();
    }
    this.unsubscribeFunctions = [];
    this.subscribers.clear();
  }

  // ==================== Private Methods ====================

  private setupEventSubscriptions(): void {
    // Cache events
    const cacheUnsub = this.eventBridge.subscribe(
      ['cache_hit', 'cache_miss', 'cache_evict', 'cache_prefetch'],
      (event) => this.handleCacheEvent(event),
      { debounceMs: 0 }
    );
    this.unsubscribeFunctions.push(cacheUnsub);

    // Branch events
    const branchUnsub = this.eventBridge.subscribe(
      ['branch_mispredict', 'branch_correct'],
      (event) => this.handleBranchEvent(event),
      { debounceMs: 0 }
    );
    this.unsubscribeFunctions.push(branchUnsub);

    // Pipeline events
    const pipelineUnsub = this.eventBridge.subscribe(
      ['instruction_retire', 'pipeline_stall', 'pipeline_flush'],
      (event) => this.handlePipelineEvent(event),
      { debounceMs: 0 }
    );
    this.unsubscribeFunctions.push(pipelineUnsub);

    // Vector events
    const vectorUnsub = this.eventBridge.subscribe(
      ['vector_lane_active', 'vector_chaining'],
      (event) => this.handleVectorEvent(event),
      { debounceMs: 0 }
    );
    this.unsubscribeFunctions.push(vectorUnsub);

    // SMT events
    const smtUnsub = this.eventBridge.subscribe(
      ['smt_thread_switch'],
      (event) => this.handleSMTEvent(event),
      { debounceMs: 0 }
    );
    this.unsubscribeFunctions.push(smtUnsub);
  }

  private handleCacheEvent(event: SimulationEvent): void {
    if (event.type !== 'cache_hit' && event.type !== 'cache_miss' &&
        event.type !== 'cache_evict' && event.type !== 'cache_prefetch') {
      return;
    }

    const cacheEvent = event as { type: string; level: number; latencyCycles?: number };
    const level = cacheEvent.level;
    let stats = this.cacheStats.get(level);
    if (!stats) {
      stats = this.createEmptyCacheStats(level);
      this.cacheStats.set(level, stats);
    }

    switch (event.type) {
      case 'cache_hit':
        stats.hits++;
        if (cacheEvent.latencyCycles) {
          stats.avgHitLatency = (stats.avgHitLatency * (stats.hits - 1) + cacheEvent.latencyCycles) / stats.hits;
        }
        break;
      case 'cache_miss':
        stats.misses++;
        if (cacheEvent.latencyCycles) {
          stats.avgMissLatency = (stats.avgMissLatency * (stats.misses - 1) + cacheEvent.latencyCycles) / stats.misses;
        }
        break;
      case 'cache_evict':
        stats.evictions++;
        break;
      case 'cache_prefetch':
        stats.prefetches++;
        break;
    }

    // Update hit rate
    const total = stats.hits + stats.misses;
    stats.hitRate = total > 0 ? stats.hits / total : 0;
  }

  private handleBranchEvent(event: SimulationEvent): void {
    if (event.type === 'branch_mispredict') {
      const branchEvent = event as { flushedCount?: number };
      this.branchStats.total++;
      this.branchStats.mispredicts++;
      if (branchEvent.flushedCount) {
        this.branchStats.totalFlushed += branchEvent.flushedCount;
      }
    } else if (event.type === 'branch_correct') {
      this.branchStats.total++;
      this.branchStats.correct++;
    }

    // Update accuracy
    this.branchStats.accuracy = this.branchStats.total > 0
      ? this.branchStats.correct / this.branchStats.total
      : 0;

    // Update average flush cost
    this.branchStats.avgFlushCost = this.branchStats.mispredicts > 0
      ? this.branchStats.totalFlushed / this.branchStats.mispredicts
      : 0;
  }

  private handlePipelineEvent(event: SimulationEvent): void {
    switch (event.type) {
      case 'instruction_retire': {
        const instrEvent = event as { threadId?: number };
        this.pipelineStats.instructionsRetired++;

        // Update SMT per-thread stats
        if (instrEvent.threadId !== undefined) {
          let threadStats = this.smtStats.threads.get(instrEvent.threadId);
          if (!threadStats) {
            threadStats = { instructionsRetired: 0, cycles: 0, ipc: 0 };
            this.smtStats.threads.set(instrEvent.threadId, threadStats);
          }
          threadStats.instructionsRetired++;
        }
        break;
      }
      case 'pipeline_stall':
        this.pipelineStats.stallCycles++;
        break;
      case 'pipeline_flush':
        this.pipelineStats.flushes++;
        break;
    }

    // Update total cycles
    this.pipelineStats.totalCycles = this.currentCycle;
    this.pipelineStats.stallRate = this.pipelineStats.totalCycles > 0
      ? this.pipelineStats.stallCycles / this.pipelineStats.totalCycles
      : 0;
  }

  private handleVectorEvent(event: SimulationEvent): void {
    if (event.type === 'vector_lane_active') {
      const vecEvent = event as { activeLanes?: number };
      this.vectorStats.totalOps++;
      if (vecEvent.activeLanes !== undefined) {
        const lanes = this.countBits(vecEvent.activeLanes);
        const maxLanes = 4; // 256-bit / 64-bit = 4 lanes
        const newAvg = (this.vectorStats.avgLanesActive * (this.vectorStats.totalOps - 1) + lanes) / this.vectorStats.totalOps;
        this.vectorStats.avgLanesActive = newAvg;
        this.vectorStats.laneUtilization = newAvg / maxLanes;
      }
    } else if (event.type === 'vector_chaining') {
      this.vectorStats.chainingEvents++;
    }
  }

  private handleSMTEvent(event: SimulationEvent): void {
    if (event.type === 'smt_thread_switch') {
      this.smtStats.threadSwitches++;

      // Update per-thread cycle counts
      for (const [, threadStats] of this.smtStats.threads) {
        threadStats.cycles = this.currentCycle;
        threadStats.ipc = threadStats.cycles > 0 ? threadStats.instructionsRetired / threadStats.cycles : 0;
      }

      // Calculate SMT efficiency (combined IPC vs single thread)
      let totalIPC = 0;
      for (const [, threadStats] of this.smtStats.threads) {
        totalIPC += threadStats.ipc;
      }
      const threadCount = this.smtStats.threads.size;
      this.smtStats.efficiency = threadCount > 1 ? totalIPC / threadCount : 1;
    }
  }

  private updateSubsystemTemperatures(): void {
    const decayFactor = 0.99; // Temperature decay per cycle
    const heatFactor = 0.1;   // Heat generation from activity

    for (const subsystem of this.subsystemActivity.values()) {
      // Decay existing temperature
      subsystem.temperature *= decayFactor;

      // Add heat from activity
      subsystem.temperature += subsystem.activityLevel * heatFactor;

      // Clamp temperature
      subsystem.temperature = Math.min(1, subsystem.temperature);

      // Update peak
      if (subsystem.activityLevel > subsystem.peakActivity) {
        subsystem.peakActivity = subsystem.activityLevel;
      }

      // Decay activity level for next window
      subsystem.activityLevel *= 0.95;
    }
  }

  private notifySubscribers(): void {
    const snapshot = this.getSnapshot();
    for (const callback of this.subscribers) {
      try {
        callback(snapshot);
      } catch (error) {
        console.error('MetricsAggregator: Error in subscriber callback:', error);
      }
    }
  }

  private createWindowedMetric(windowSize: number): WindowedMetric {
    return {
      values: new Array(windowSize).fill(0),
      sum: 0,
      windowSize,
      writeIndex: 0,
      wrapped: false,
    };
  }

  private addToWindow(window: WindowedMetric, value: number): void {
    // Subtract old value from sum
    window.sum -= window.values[window.writeIndex] ?? 0;
    // Add new value
    window.values[window.writeIndex] = value;
    window.sum += value;
    // Advance write position
    window.writeIndex++;
    if (window.writeIndex >= window.windowSize) {
      window.writeIndex = 0;
      window.wrapped = true;
    }
  }

  private createEmptyBranchStats(): BranchStats {
    return {
      total: 0,
      correct: 0,
      mispredicts: 0,
      accuracy: 0,
      totalFlushed: 0,
      avgFlushCost: 0,
    };
  }

  private createEmptyCacheStats(level: number): CacheStats {
    return {
      level,
      hits: 0,
      misses: 0,
      hitRate: 0,
      avgHitLatency: 0,
      avgMissLatency: 0,
      evictions: 0,
      prefetches: 0,
    };
  }

  private createEmptyPipelineStats(): PipelineStats {
    return {
      instructionsRetired: 0,
      totalCycles: 0,
      ipc: 0,
      stallCycles: 0,
      stallRate: 0,
      flushes: 0,
    };
  }

  private createEmptyVectorStats(): VectorStats {
    return {
      totalOps: 0,
      avgLanesActive: 0,
      laneUtilization: 0,
      chainingEvents: 0,
    };
  }

  private createEmptySMTStats(): SMTStats {
    return {
      threads: new Map(),
      threadSwitches: 0,
      efficiency: 1,
    };
  }

  private countBits(n: number): number {
    let count = 0;
    while (n) {
      count += n & 1;
      n >>= 1;
    }
    return count;
  }
}

/**
 * Singleton instance for global metrics aggregator.
 */
let globalMetricsAggregator: MetricsAggregator | null = null;

/**
 * Get the global metrics aggregator instance.
 */
export function getMetricsAggregator(): MetricsAggregator {
  if (!globalMetricsAggregator) {
    globalMetricsAggregator = new MetricsAggregator();
  }
  return globalMetricsAggregator;
}

/**
 * Reset the global metrics aggregator.
 */
export function resetMetricsAggregator(): void {
  if (globalMetricsAggregator) {
    globalMetricsAggregator.dispose();
    globalMetricsAggregator = null;
  }
}
