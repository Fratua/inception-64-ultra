// ABOUTME: Canvas-based waveform renderer for digital signal visualization.
// ABOUTME: Renders signal waveforms with DPI-aware scaling and grid lines.

import { SignalState } from '../core/simulation/GateTypes';
import { SignalHistory } from './SignalHistory';
import {
  WaveformDisplayConfig,
  WatchedSignal,
  WAVEFORM_COLORS,
  getSignalColor,
  isDashedState,
} from './WaveformTypes';

/**
 * Canvas-based waveform renderer for digital signals.
 * Supports DPI-aware rendering for crisp display on high-resolution screens.
 */
export class WaveformRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private dpr: number;

  private signalHistory: SignalHistory;
  private config: WaveformDisplayConfig;

  constructor(
    canvas: HTMLCanvasElement,
    signalHistory: SignalHistory,
    config: WaveformDisplayConfig
  ) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Failed to get 2D canvas context');
    }
    this.ctx = ctx;
    this.signalHistory = signalHistory;
    this.config = config;

    // Get device pixel ratio for DPI-aware rendering
    this.dpr = window.devicePixelRatio || 1;

    this.setupCanvas();
  }

  /**
   * Set up canvas for DPI-aware rendering.
   */
  private setupCanvas(): void {
    const rect = this.canvas.getBoundingClientRect();
    this.canvas.width = rect.width * this.dpr;
    this.canvas.height = rect.height * this.dpr;
    this.ctx.scale(this.dpr, this.dpr);
  }

  /**
   * Handle canvas resize.
   */
  resize(): void {
    this.dpr = window.devicePixelRatio || 1;
    this.setupCanvas();
    this.render();
  }

  /**
   * Update the display configuration.
   */
  updateConfig(config: Partial<WaveformDisplayConfig>): void {
    this.config = { ...this.config, ...config };
    this.render();
  }

  /**
   * Get the current display configuration.
   */
  getConfig(): WaveformDisplayConfig {
    return { ...this.config };
  }

  /**
   * Main render function - draws the complete waveform view.
   */
  render(): void {
    const width = this.canvas.width / this.dpr;
    const height = this.canvas.height / this.dpr;

    // Clear canvas
    this.ctx.fillStyle = WAVEFORM_COLORS.BACKGROUND;
    this.ctx.fillRect(0, 0, width, height);

    const signals = this.signalHistory.getSignals();

    if (signals.length === 0) {
      this.renderEmptyState(width, height);
      return;
    }

    // Draw components in order
    this.drawGrid(width, height, signals.length);
    this.drawSignalLabels(signals);
    this.drawSignalWaveforms(signals, width);
    this.drawTimeAxis(width, height);

    if (this.config.cursorCycle !== null) {
      this.drawCursor(width, height, signals.length);
    }
  }

  /**
   * Render empty state message when no signals are tracked.
   */
  private renderEmptyState(width: number, height: number): void {
    this.ctx.fillStyle = WAVEFORM_COLORS.LABEL_TEXT;
    this.ctx.font = '14px "Cascadia Code", "Fira Code", monospace';
    this.ctx.textAlign = 'center';
    this.ctx.textBaseline = 'middle';
    this.ctx.fillText(
      'Right-click a gate and select "Add to Watchlist"',
      width / 2,
      height / 2
    );
  }

  /**
   * Draw background grid lines.
   */
  private drawGrid(width: number, height: number, signalCount: number): void {
    const { pixelsPerCycle, viewStartCycle, viewEndCycle, labelWidth, signalHeight, signalMargin } = this.config;
    const waveformWidth = width - labelWidth;

    this.ctx.strokeStyle = WAVEFORM_COLORS.GRID;
    this.ctx.lineWidth = 1;

    // Calculate grid interval based on zoom level
    const gridInterval = this.calculateGridInterval(pixelsPerCycle);

    // Draw vertical grid lines
    this.ctx.beginPath();
    const startCycle = Math.floor(viewStartCycle / gridInterval) * gridInterval;
    for (let cycle = startCycle; cycle <= viewEndCycle; cycle += gridInterval) {
      const x = labelWidth + (cycle - viewStartCycle) * pixelsPerCycle;
      if (x >= labelWidth && x <= width) {
        this.ctx.moveTo(x, 0);
        this.ctx.lineTo(x, height - 20); // Leave space for time axis
      }
    }
    this.ctx.stroke();

    // Draw horizontal signal separators
    this.ctx.beginPath();
    for (let i = 0; i <= signalCount; i++) {
      const y = i * (signalHeight + signalMargin);
      this.ctx.moveTo(labelWidth, y);
      this.ctx.lineTo(width, y);
    }
    this.ctx.stroke();
  }

  /**
   * Calculate appropriate grid interval based on zoom level.
   */
  private calculateGridInterval(pixelsPerCycle: number): number {
    if (pixelsPerCycle >= 50) return 1;
    if (pixelsPerCycle >= 20) return 5;
    if (pixelsPerCycle >= 10) return 10;
    if (pixelsPerCycle >= 5) return 20;
    if (pixelsPerCycle >= 2) return 50;
    return 100;
  }

  /**
   * Draw signal name labels in the left column.
   */
  private drawSignalLabels(signals: WatchedSignal[]): void {
    const { labelWidth, signalHeight, signalMargin } = this.config;

    this.ctx.fillStyle = WAVEFORM_COLORS.LABEL_TEXT;
    this.ctx.font = '12px "Cascadia Code", "Fira Code", monospace';
    this.ctx.textAlign = 'right';
    this.ctx.textBaseline = 'middle';

    for (let i = 0; i < signals.length; i++) {
      const signal = signals[i];
      if (!signal) continue;
      const y = i * (signalHeight + signalMargin) + signalHeight / 2;
      const displayName = this.truncateLabel(signal.displayName, labelWidth - 10);
      this.ctx.fillText(displayName, labelWidth - 8, y);
    }
  }

  /**
   * Truncate label to fit within the label column.
   */
  private truncateLabel(label: string, maxWidth: number): string {
    const metrics = this.ctx.measureText(label);
    if (metrics.width <= maxWidth) return label;

    // Truncate from the start, showing the end
    let truncated = label;
    while (this.ctx.measureText('...' + truncated).width > maxWidth && truncated.length > 0) {
      truncated = truncated.slice(1);
    }
    return '...' + truncated;
  }

  /**
   * Draw waveforms for all signals.
   */
  private drawSignalWaveforms(signals: WatchedSignal[], width: number): void {
    const { pixelsPerCycle, viewStartCycle, viewEndCycle, labelWidth, signalHeight, signalMargin } = this.config;

    for (let i = 0; i < signals.length; i++) {
      const signal = signals[i];
      if (!signal) continue;

      const baseY = i * (signalHeight + signalMargin);
      const topY = baseY + 4; // HIGH level
      const bottomY = baseY + signalHeight - 4; // LOW level
      const middleY = baseY + signalHeight / 2; // Z/X level

      // Get transitions in visible range
      const transitions = this.signalHistory.getTransitionsInRange(
        signal.gateId,
        viewStartCycle,
        viewEndCycle
      );

      // Get state before visible range for initial state
      let currentState = this.signalHistory.getStateBeforeCycle(
        signal.gateId,
        viewStartCycle
      );

      // If no history before range, use first transition or UNKNOWN
      const firstTransition = transitions[0];
      if (currentState === SignalState.UNKNOWN && firstTransition) {
        currentState = firstTransition.state;
      }

      this.ctx.lineWidth = 2;

      // Draw from start of visible range
      let currentCycle = viewStartCycle;
      let transitionIndex = 0;

      // Skip transitions before viewStartCycle
      while (transitionIndex < transitions.length) {
        const t = transitions[transitionIndex];
        if (!t || t.cycle >= viewStartCycle) break;
        currentState = t.state;
        transitionIndex++;
      }

      while (currentCycle <= viewEndCycle) {
        // Find next transition
        const nextTransition = transitionIndex < transitions.length
          ? transitions[transitionIndex]
          : null;

        const nextCycle = nextTransition
          ? Math.min(nextTransition.cycle, viewEndCycle + 1)
          : viewEndCycle + 1;

        // Draw horizontal line for current state
        const startX = labelWidth + (currentCycle - viewStartCycle) * pixelsPerCycle;
        const endX = labelWidth + (nextCycle - viewStartCycle) * pixelsPerCycle;

        this.drawSignalSegment(
          currentState,
          startX,
          endX,
          topY,
          middleY,
          bottomY
        );

        // Draw transition edge if there's a next transition
        if (nextTransition && nextTransition.cycle <= viewEndCycle) {
          const transitionX = labelWidth + (nextTransition.cycle - viewStartCycle) * pixelsPerCycle;
          this.drawTransitionEdge(
            currentState,
            nextTransition.state,
            transitionX,
            topY,
            middleY,
            bottomY
          );

          currentState = nextTransition.state;
          transitionIndex++;
        }

        currentCycle = nextCycle;
      }
    }
  }

  /**
   * Draw a horizontal signal segment.
   */
  private drawSignalSegment(
    state: SignalState,
    startX: number,
    endX: number,
    topY: number,
    middleY: number,
    bottomY: number
  ): void {
    this.ctx.strokeStyle = getSignalColor(state);
    this.ctx.beginPath();

    const y = state === SignalState.HIGH ? topY :
              state === SignalState.LOW ? bottomY :
              middleY;

    if (isDashedState(state)) {
      this.ctx.setLineDash([4, 4]);
    } else {
      this.ctx.setLineDash([]);
    }

    this.ctx.moveTo(startX, y);
    this.ctx.lineTo(endX, y);
    this.ctx.stroke();
    this.ctx.setLineDash([]);
  }

  /**
   * Draw a vertical transition edge between states.
   */
  private drawTransitionEdge(
    fromState: SignalState,
    toState: SignalState,
    x: number,
    topY: number,
    middleY: number,
    bottomY: number
  ): void {
    const fromY = fromState === SignalState.HIGH ? topY :
                  fromState === SignalState.LOW ? bottomY :
                  middleY;
    const toY = toState === SignalState.HIGH ? topY :
                toState === SignalState.LOW ? bottomY :
                middleY;

    // Use the color of the new state for the transition
    this.ctx.strokeStyle = getSignalColor(toState);
    this.ctx.setLineDash([]);
    this.ctx.beginPath();
    this.ctx.moveTo(x, fromY);
    this.ctx.lineTo(x, toY);
    this.ctx.stroke();
  }

  /**
   * Draw time axis with tick marks and labels.
   */
  private drawTimeAxis(width: number, height: number): void {
    const { pixelsPerCycle, viewStartCycle, viewEndCycle, labelWidth } = this.config;
    const axisY = height - 20;

    // Draw axis line
    this.ctx.strokeStyle = WAVEFORM_COLORS.GRID;
    this.ctx.lineWidth = 1;
    this.ctx.beginPath();
    this.ctx.moveTo(labelWidth, axisY);
    this.ctx.lineTo(width, axisY);
    this.ctx.stroke();

    // Calculate tick interval
    const gridInterval = this.calculateGridInterval(pixelsPerCycle);
    const tickInterval = gridInterval;

    // Draw tick marks and labels
    this.ctx.fillStyle = WAVEFORM_COLORS.AXIS_TEXT;
    this.ctx.font = '10px "Cascadia Code", "Fira Code", monospace';
    this.ctx.textAlign = 'center';
    this.ctx.textBaseline = 'top';

    const startCycle = Math.floor(viewStartCycle / tickInterval) * tickInterval;
    for (let cycle = startCycle; cycle <= viewEndCycle; cycle += tickInterval) {
      const x = labelWidth + (cycle - viewStartCycle) * pixelsPerCycle;
      if (x >= labelWidth && x <= width) {
        // Draw tick
        this.ctx.beginPath();
        this.ctx.moveTo(x, axisY);
        this.ctx.lineTo(x, axisY + 4);
        this.ctx.stroke();

        // Draw label
        this.ctx.fillText(cycle.toString(), x, axisY + 6);
      }
    }
  }

  /**
   * Draw cursor line and cycle label.
   */
  private drawCursor(width: number, height: number, signalCount: number): void {
    const { cursorCycle, pixelsPerCycle, viewStartCycle, labelWidth, signalHeight, signalMargin } = this.config;

    if (cursorCycle === null) return;

    const x = labelWidth + (cursorCycle - viewStartCycle) * pixelsPerCycle;

    // Only draw if visible
    if (x < labelWidth || x > width) return;

    const waveformHeight = signalCount * (signalHeight + signalMargin);

    // Draw cursor line
    this.ctx.strokeStyle = WAVEFORM_COLORS.CURSOR;
    this.ctx.lineWidth = 1;
    this.ctx.setLineDash([2, 2]);
    this.ctx.beginPath();
    this.ctx.moveTo(x, 0);
    this.ctx.lineTo(x, waveformHeight);
    this.ctx.stroke();
    this.ctx.setLineDash([]);

    // Draw cursor label
    this.ctx.fillStyle = WAVEFORM_COLORS.CURSOR_LABEL;
    this.ctx.font = 'bold 11px "Cascadia Code", "Fira Code", monospace';
    this.ctx.textAlign = 'center';
    this.ctx.textBaseline = 'bottom';
    this.ctx.fillText(`Cycle ${cursorCycle}`, x, waveformHeight + 14);
  }

  /**
   * Convert canvas X coordinate to cycle number.
   */
  xToCycle(x: number): number {
    const { pixelsPerCycle, viewStartCycle, labelWidth } = this.config;
    return Math.round((x - labelWidth) / pixelsPerCycle + viewStartCycle);
  }

  /**
   * Convert cycle number to canvas X coordinate.
   */
  cycleToX(cycle: number): number {
    const { pixelsPerCycle, viewStartCycle, labelWidth } = this.config;
    return labelWidth + (cycle - viewStartCycle) * pixelsPerCycle;
  }

  /**
   * Check if an X coordinate is in the waveform area (not label area).
   */
  isInWaveformArea(x: number): boolean {
    return x >= this.config.labelWidth;
  }

  /**
   * Get the canvas element.
   */
  getCanvas(): HTMLCanvasElement {
    return this.canvas;
  }

  /**
   * Dispose of resources.
   */
  dispose(): void {
    // No resources to dispose for canvas
  }
}
