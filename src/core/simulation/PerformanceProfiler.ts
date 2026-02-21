// ABOUTME: Performance profiler for tracking simulation and rendering metrics.
// ABOUTME: Collects timing data for parse, elaborate, flatten, and simulation steps.

import { LoadingMetrics } from '../circuit/CircuitLoader';

/**
 * Simulation performance metrics.
 */
export interface SimulationMetrics {
  cycleCount: number;
  gateEvaluations: number;
  settlingIterations: number;
  simulationTimeMs: number;
  gatesPerSecond: number;
  evalsPerSecond: number;
}

/**
 * Rendering performance metrics.
 */
export interface RenderMetrics {
  fps: number;
  frameTimeMs: number;
  drawCalls: number;
  triangles: number;
  visibleGates: number;
  lodLevel: number;
}

/**
 * Combined performance snapshot.
 */
export interface PerformanceSnapshot {
  timestamp: number;
  loading?: LoadingMetrics;
  simulation: SimulationMetrics;
  render: RenderMetrics;
}

/**
 * Profiler events for subscribers.
 */
export type ProfilerEvent =
  | { type: 'loading'; metrics: LoadingMetrics }
  | { type: 'simulation'; metrics: SimulationMetrics }
  | { type: 'render'; metrics: RenderMetrics }
  | { type: 'snapshot'; snapshot: PerformanceSnapshot };

export type ProfilerListener = (event: ProfilerEvent) => void;

/**
 * Performance profiler for tracking all performance metrics.
 */
export class PerformanceProfiler {
  private loadingMetrics: LoadingMetrics | null = null;
  private simulationMetrics: SimulationMetrics = {
    cycleCount: 0,
    gateEvaluations: 0,
    settlingIterations: 0,
    simulationTimeMs: 0,
    gatesPerSecond: 0,
    evalsPerSecond: 0,
  };
  private renderMetrics: RenderMetrics = {
    fps: 0,
    frameTimeMs: 0,
    drawCalls: 0,
    triangles: 0,
    visibleGates: 0,
    lodLevel: 0,
  };

  private listeners: ProfilerListener[] = [];
  private history: PerformanceSnapshot[] = [];
  private maxHistory: number = 1000;

  private frameTimeBuffer: number[] = [];
  private frameTimeIndex: number = 0;
  private frameTimeSize: number = 60;

  private lastSimulationTime: number = 0;
  private simulationTimeBuffer: number[] = [];
  private simulationTimeIndex: number = 0;

  constructor() {
    this.frameTimeBuffer = new Array(this.frameTimeSize).fill(16.67);
    this.simulationTimeBuffer = new Array(60).fill(0);
  }

  /**
   * Record loading metrics from circuit loader.
   */
  recordLoading(metrics: LoadingMetrics): void {
    this.loadingMetrics = metrics;
    this.emit({ type: 'loading', metrics });

    console.log(`[Profiler] Loading: parse=${metrics.parseTimeMs.toFixed(1)}ms, elaborate=${metrics.elaborateTimeMs.toFixed(1)}ms, flatten=${metrics.flattenTimeMs.toFixed(1)}ms, total=${metrics.totalTimeMs.toFixed(1)}ms`);
  }

  /**
   * Record simulation step metrics.
   */
  recordSimulationStep(
    cycle: number,
    gateEvaluations: number,
    settlingIterations: number,
    simulationTimeMs: number,
    gateCount: number
  ): void {
    this.simulationMetrics.cycleCount = cycle;
    this.simulationMetrics.gateEvaluations = gateEvaluations;
    this.simulationMetrics.settlingIterations = settlingIterations;
    this.simulationMetrics.simulationTimeMs = simulationTimeMs;

    // Calculate rates
    if (simulationTimeMs > 0) {
      this.simulationMetrics.gatesPerSecond = (gateCount * 1000) / simulationTimeMs;
      this.simulationMetrics.evalsPerSecond = (gateEvaluations * 1000) / simulationTimeMs;
    }

    // Track moving average
    this.simulationTimeBuffer[this.simulationTimeIndex] = simulationTimeMs;
    this.simulationTimeIndex = (this.simulationTimeIndex + 1) % this.simulationTimeBuffer.length;

    this.emit({ type: 'simulation', metrics: { ...this.simulationMetrics } });
  }

  /**
   * Record render frame metrics.
   */
  recordFrame(frameTimeMs: number, drawCalls?: number, triangles?: number): void {
    this.frameTimeBuffer[this.frameTimeIndex] = frameTimeMs;
    this.frameTimeIndex = (this.frameTimeIndex + 1) % this.frameTimeSize;

    // Calculate average FPS from buffer
    const avgFrameTime = this.frameTimeBuffer.reduce((a, b) => a + b, 0) / this.frameTimeSize;
    this.renderMetrics.fps = 1000 / avgFrameTime;
    this.renderMetrics.frameTimeMs = avgFrameTime;

    if (drawCalls !== undefined) this.renderMetrics.drawCalls = drawCalls;
    if (triangles !== undefined) this.renderMetrics.triangles = triangles;

    this.emit({ type: 'render', metrics: { ...this.renderMetrics } });
  }

  /**
   * Update LOD and visibility metrics.
   */
  updateVisibility(visibleGates: number, lodLevel: number): void {
    this.renderMetrics.visibleGates = visibleGates;
    this.renderMetrics.lodLevel = lodLevel;
  }

  /**
   * Take a snapshot of all current metrics.
   */
  takeSnapshot(): PerformanceSnapshot {
    const snapshot: PerformanceSnapshot = {
      timestamp: performance.now(),
      loading: this.loadingMetrics ?? undefined,
      simulation: { ...this.simulationMetrics },
      render: { ...this.renderMetrics },
    };

    this.history.push(snapshot);
    if (this.history.length > this.maxHistory) {
      this.history.shift();
    }

    this.emit({ type: 'snapshot', snapshot });
    return snapshot;
  }

  /**
   * Get current loading metrics.
   */
  getLoadingMetrics(): LoadingMetrics | null {
    return this.loadingMetrics;
  }

  /**
   * Get current simulation metrics.
   */
  getSimulationMetrics(): SimulationMetrics {
    return { ...this.simulationMetrics };
  }

  /**
   * Get current render metrics.
   */
  getRenderMetrics(): RenderMetrics {
    return { ...this.renderMetrics };
  }

  /**
   * Get snapshot history.
   */
  getHistory(): PerformanceSnapshot[] {
    return [...this.history];
  }

  /**
   * Clear history.
   */
  clearHistory(): void {
    this.history = [];
  }

  /**
   * Get average simulation time over recent samples.
   */
  getAverageSimulationTime(): number {
    const sum = this.simulationTimeBuffer.reduce((a, b) => a + b, 0);
    return sum / this.simulationTimeBuffer.length;
  }

  /**
   * Get average frame time over recent samples.
   */
  getAverageFrameTime(): number {
    const sum = this.frameTimeBuffer.reduce((a, b) => a + b, 0);
    return sum / this.frameTimeSize;
  }

  /**
   * Subscribe to profiler events.
   */
  subscribe(listener: ProfilerListener): () => void {
    this.listeners.push(listener);
    return () => {
      const index = this.listeners.indexOf(listener);
      if (index >= 0) {
        this.listeners.splice(index, 1);
      }
    };
  }

  private emit(event: ProfilerEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch (error) {
        console.error('[Profiler] Listener error:', error);
      }
    }
  }

  /**
   * Generate a summary report.
   */
  generateReport(): string {
    const lines: string[] = ['=== Performance Report ==='];

    if (this.loadingMetrics) {
      lines.push('\nLoading:');
      lines.push(`  Fetch: ${this.loadingMetrics.fetchTimeMs.toFixed(2)}ms`);
      lines.push(`  Parse: ${this.loadingMetrics.parseTimeMs.toFixed(2)}ms`);
      lines.push(`  Elaborate: ${this.loadingMetrics.elaborateTimeMs.toFixed(2)}ms`);
      lines.push(`  Flatten: ${this.loadingMetrics.flattenTimeMs.toFixed(2)}ms`);
      lines.push(`  Total: ${this.loadingMetrics.totalTimeMs.toFixed(2)}ms`);
      lines.push(`  Gates: ${this.loadingMetrics.gateCount.toLocaleString()}`);
    }

    lines.push('\nSimulation:');
    lines.push(`  Cycle: ${this.simulationMetrics.cycleCount}`);
    lines.push(`  Evals/step: ${this.simulationMetrics.gateEvaluations.toLocaleString()}`);
    lines.push(`  Settling: ${this.simulationMetrics.settlingIterations} iterations`);
    lines.push(`  Time/step: ${this.simulationMetrics.simulationTimeMs.toFixed(2)}ms`);
    lines.push(`  Gates/sec: ${(this.simulationMetrics.gatesPerSecond / 1e6).toFixed(2)}M`);

    lines.push('\nRendering:');
    lines.push(`  FPS: ${this.renderMetrics.fps.toFixed(1)}`);
    lines.push(`  Frame time: ${this.renderMetrics.frameTimeMs.toFixed(2)}ms`);
    lines.push(`  Visible gates: ${this.renderMetrics.visibleGates.toLocaleString()}`);
    lines.push(`  LOD level: ${this.renderMetrics.lodLevel}`);

    return lines.join('\n');
  }
}

// Singleton instance
let profilerInstance: PerformanceProfiler | null = null;

export function getPerformanceProfiler(): PerformanceProfiler {
  if (!profilerInstance) {
    profilerInstance = new PerformanceProfiler();
  }
  return profilerInstance;
}
