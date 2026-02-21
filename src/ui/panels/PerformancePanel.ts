// ABOUTME: Performance panel displaying real-time simulation and rendering stats.
// ABOUTME: Shows FPS, gate count, evaluations per second, settling iterations.

import { EventBus, SimulationStats } from '../core/EventBus';
import { Netlist } from '../../core/simulation/Netlist';

export interface PerformanceStats {
  fps: number;
  gateCount: number;
  evalsPerSecond: number;
  settlingIterations: number;
  simulationTimeMs: number;
  waveDepth: number;
}

export class PerformancePanel {
  private eventBus: EventBus;
  private netlist: Netlist;

  private statFps: HTMLElement | null;
  private statGates: HTMLElement | null;
  private statEvals: HTMLElement | null;
  private statSettle: HTMLElement | null;
  private statSimTime: HTMLElement | null;
  private statDepth: HTMLElement | null;

  private frameCount: number = 0;
  private lastFpsUpdate: number = 0;
  private fps: number = 0;
  private lastSimStats: SimulationStats | null = null;
  private disposed: boolean = false;

  constructor(eventBus: EventBus, netlist: Netlist) {
    this.eventBus = eventBus;
    this.netlist = netlist;

    this.statFps = document.getElementById('stat-fps');
    this.statGates = document.getElementById('stat-gates');
    this.statEvals = document.getElementById('stat-evals');
    this.statSettle = document.getElementById('stat-settle');
    this.statSimTime = document.getElementById('stat-simtime');
    this.statDepth = document.getElementById('stat-depth');

    this.subscribeToEvents();
    this.initializeStaticStats();
  }

  private subscribeToEvents(): void {
    this.eventBus.on('simulation:cycleComplete', this.handleCycleComplete);
  }

  private initializeStaticStats(): void {
    // Set static values that don't change
    if (this.statGates) {
      this.statGates.textContent = this.netlist.getGateCount().toString();
    }
    if (this.statDepth) {
      this.statDepth.textContent = this.netlist.maxWaveLevel.toString();
    }
  }

  private handleCycleComplete = (data: { cycle: number; stats: SimulationStats }): void => {
    this.lastSimStats = data.stats;
    this.updateSimStats();
  };

  private updateSimStats(): void {
    if (this.disposed || !this.lastSimStats) return;

    const stats = this.lastSimStats;

    if (this.statSettle) {
      const settleEl = this.statSettle.firstChild;
      if (settleEl) {
        settleEl.textContent = stats.settlingIterations.toString();
      } else {
        this.statSettle.textContent = stats.settlingIterations.toString();
      }
    }

    if (this.statSimTime) {
      const timeEl = this.statSimTime.firstChild;
      if (timeEl) {
        timeEl.textContent = stats.simulationTimeMs.toFixed(1);
      } else {
        this.statSimTime.textContent = stats.simulationTimeMs.toFixed(1);
      }
    }

    // Calculate evals/second
    if (this.statEvals && stats.simulationTimeMs > 0) {
      const evalsPerSecond = (stats.gateEvaluations / stats.simulationTimeMs) * 1000;
      this.statEvals.textContent = this.formatNumber(evalsPerSecond);
    }
  }

  /**
   * Called each frame to track FPS.
   */
  tick(): void {
    if (this.disposed) return;

    this.frameCount++;
    const now = performance.now();

    // Update FPS every 500ms
    if (now - this.lastFpsUpdate >= 500) {
      this.fps = (this.frameCount * 1000) / (now - this.lastFpsUpdate);
      this.frameCount = 0;
      this.lastFpsUpdate = now;

      if (this.statFps) {
        this.statFps.textContent = Math.round(this.fps).toString();
      }
    }
  }

  /**
   * Update stats with external data (for integration with RenderManager).
   */
  updateStats(stats: Partial<PerformanceStats>): void {
    if (this.disposed) return;

    if (stats.fps !== undefined && this.statFps) {
      this.statFps.textContent = Math.round(stats.fps).toString();
    }

    if (stats.gateCount !== undefined && this.statGates) {
      this.statGates.textContent = stats.gateCount.toString();
    }

    if (stats.evalsPerSecond !== undefined && this.statEvals) {
      this.statEvals.textContent = this.formatNumber(stats.evalsPerSecond);
    }

    if (stats.settlingIterations !== undefined && this.statSettle) {
      const settleEl = this.statSettle.firstChild;
      if (settleEl) {
        settleEl.textContent = stats.settlingIterations.toString();
      }
    }

    if (stats.simulationTimeMs !== undefined && this.statSimTime) {
      const timeEl = this.statSimTime.firstChild;
      if (timeEl) {
        timeEl.textContent = stats.simulationTimeMs.toFixed(1);
      }
    }

    if (stats.waveDepth !== undefined && this.statDepth) {
      this.statDepth.textContent = stats.waveDepth.toString();
    }
  }

  private formatNumber(value: number): string {
    if (value >= 1_000_000) {
      return (value / 1_000_000).toFixed(1) + 'M';
    } else if (value >= 1_000) {
      return (value / 1_000).toFixed(1) + 'K';
    } else {
      return Math.round(value).toString();
    }
  }

  getFps(): number {
    return this.fps;
  }

  dispose(): void {
    this.disposed = true;
    this.eventBus.off('simulation:cycleComplete', this.handleCycleComplete);
  }
}
