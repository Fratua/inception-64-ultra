// ABOUTME: Waveform panel orchestration for signal history visualization.
// ABOUTME: Coordinates toolbar, canvas, signal history, and renderer components.

import { EventBus } from '../core/EventBus';
import { Netlist } from '../../core/simulation/Netlist';
import { SignalHistory } from '../../waveform/SignalHistory';
import { WaveformRenderer } from '../../waveform/WaveformRenderer';
import {
  WaveformDisplayConfig,
  DEFAULT_WAVEFORM_CONFIG,
  WAVEFORM_LIMITS,
} from '../../waveform/WaveformTypes';

export class WaveformPanel {
  private eventBus: EventBus;
  private netlist: Netlist;

  private container: HTMLElement | null;
  private canvas: HTMLCanvasElement | null = null;
  private toolbar: HTMLElement | null = null;

  private signalHistory: SignalHistory;
  private renderer: WaveformRenderer | null = null;
  private config: WaveformDisplayConfig;

  private disposed: boolean = false;
  private isRunning: boolean = false;
  private autoScroll: boolean = true;
  private isDragging: boolean = false;
  private dragStartX: number = 0;
  private dragStartCycle: number = 0;

  private resizeObserver: ResizeObserver | null = null;
  private animationFrameId: number | null = null;

  constructor(eventBus: EventBus, netlist: Netlist) {
    this.eventBus = eventBus;
    this.netlist = netlist;
    this.signalHistory = new SignalHistory();
    this.config = { ...DEFAULT_WAVEFORM_CONFIG };
    this.container = document.getElementById('bottom-panel');

    this.buildUI();
    this.subscribeToEvents();
    this.setupInteractions();
  }

  private buildUI(): void {
    if (!this.container) return;

    // Clear existing content
    this.container.innerHTML = '';
    this.container.classList.add('waveform-panel');

    // Create panel header
    const header = document.createElement('div');
    header.className = 'panel-header';
    header.innerHTML = `
      <span class="collapse-btn">▼</span>
      Waveform Viewer
    `;
    this.container.appendChild(header);

    // Set up collapse toggle
    header.addEventListener('click', () => {
      this.container?.classList.toggle('collapsed');
      const btn = header.querySelector('.collapse-btn');
      if (btn) {
        btn.classList.toggle('collapsed');
        btn.textContent = this.container?.classList.contains('collapsed') ? '▶' : '▼';
      }
    });

    // Create toolbar
    this.toolbar = document.createElement('div');
    this.toolbar.className = 'waveform-toolbar';
    this.toolbar.innerHTML = `
      <div class="btn-group">
        <button class="btn btn-icon" id="waveform-zoom-in" title="Zoom In (+)">
          <svg viewBox="0 0 16 16">
            <path d="M8 4v8M4 8h8"/>
          </svg>
        </button>
        <button class="btn btn-icon" id="waveform-zoom-out" title="Zoom Out (-)">
          <svg viewBox="0 0 16 16">
            <path d="M4 8h8"/>
          </svg>
        </button>
        <button class="btn btn-icon" id="waveform-fit" title="Fit All">
          <svg viewBox="0 0 16 16">
            <path d="M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4"/>
          </svg>
        </button>
      </div>
      <div class="divider"></div>
      <span class="label">Zoom:</span>
      <span class="zoom-display" id="waveform-zoom-value">20 px/cyc</span>
      <div class="divider"></div>
      <button class="btn" id="waveform-clear" title="Clear All Signals">Clear</button>
      <div class="spacer"></div>
      <span class="signal-count" id="waveform-signal-count">0 signals</span>
    `;
    this.container.appendChild(this.toolbar);

    // Create canvas container
    const canvasContainer = document.createElement('div');
    canvasContainer.className = 'waveform-view';
    this.container.appendChild(canvasContainer);

    // Create canvas
    this.canvas = document.createElement('canvas');
    canvasContainer.appendChild(this.canvas);

    // Initialize renderer
    this.renderer = new WaveformRenderer(
      this.canvas,
      this.signalHistory,
      this.config
    );

    // Set up resize observer
    this.resizeObserver = new ResizeObserver(() => {
      this.handleResize();
    });
    this.resizeObserver.observe(canvasContainer);

    // Set up toolbar buttons
    this.setupToolbarButtons();
  }

  private setupToolbarButtons(): void {
    const zoomIn = document.getElementById('waveform-zoom-in');
    const zoomOut = document.getElementById('waveform-zoom-out');
    const fit = document.getElementById('waveform-fit');
    const clear = document.getElementById('waveform-clear');

    zoomIn?.addEventListener('click', () => this.zoom(1.5));
    zoomOut?.addEventListener('click', () => this.zoom(1 / 1.5));
    fit?.addEventListener('click', () => this.fitAll());
    clear?.addEventListener('click', () => this.clearAllSignals());
  }

  private subscribeToEvents(): void {
    this.eventBus.on('selection:watchlistAdd', this.handleWatchlistAdd);
    this.eventBus.on('selection:watchlistRemove', this.handleWatchlistRemove);
    this.eventBus.on('simulation:stateUpdate', this.handleStateUpdate);
    this.eventBus.on('simulation:cycleComplete', this.handleCycleComplete);
    this.eventBus.on('simulation:reset', this.handleSimulationReset);
    this.eventBus.on('simulation:modeChange', this.handleModeChange);
  }

  private currentCycle: number = 0;

  private handleWatchlistAdd = (data: { gateId: number }): void => {
    const gate = this.netlist.getGateById(data.gateId);
    if (!gate) return;

    // Create display name from gate name (show last part of path)
    const displayName = gate.name.includes('.')
      ? gate.name.split('.').slice(-2).join('.')
      : gate.name;

    this.signalHistory.addSignal(gate.id, gate.name, displayName);
    this.updateSignalCount();
    this.render();
  };

  private handleWatchlistRemove = (data: { gateId: number }): void => {
    this.signalHistory.removeSignal(data.gateId);
    this.updateSignalCount();
    this.render();
  };

  private handleStateUpdate = (data: { states: Uint32Array; cycle?: number }): void => {
    // Use cycle from event data, or fall back to tracked cycle
    const cycle = data.cycle ?? this.currentCycle;

    // Record state for all watched signals
    this.signalHistory.recordCycle(cycle, data.states);
    this.scheduleRender();
  };

  private handleCycleComplete = (data: { cycle: number }): void => {
    // Track the current cycle for state recording
    this.currentCycle = data.cycle;

    // Auto-scroll if enabled and running
    if (this.autoScroll && this.isRunning) {
      this.scrollToEnd();
    }

    this.scheduleRender();
  };

  private handleSimulationReset = (): void => {
    this.signalHistory.clear();
    this.currentCycle = 0;
    this.config.viewStartCycle = 0;
    this.config.cursorCycle = null;
    this.render();
  };

  private handleModeChange = (data: { mode: string }): void => {
    this.isRunning = data.mode === 'running';
    if (this.isRunning) {
      this.autoScroll = true;
    }
  };

  private setupInteractions(): void {
    if (!this.canvas) return;

    // Mouse events for pan and cursor
    this.canvas.addEventListener('mousedown', this.handleMouseDown);
    this.canvas.addEventListener('mousemove', this.handleMouseMove);
    this.canvas.addEventListener('mouseup', this.handleMouseUp);
    this.canvas.addEventListener('mouseleave', this.handleMouseLeave);

    // Wheel event for scroll and zoom
    this.canvas.addEventListener('wheel', this.handleWheel, { passive: false });

    // Keyboard shortcuts
    document.addEventListener('keydown', this.handleKeyDown);
  }

  private handleMouseDown = (event: MouseEvent): void => {
    if (!this.renderer) return;

    const rect = this.canvas!.getBoundingClientRect();
    const x = event.clientX - rect.left;

    if (event.button === 0) { // Left click
      if (this.renderer.isInWaveformArea(x)) {
        // Set cursor position
        const cycle = this.renderer.xToCycle(x);
        this.config.cursorCycle = Math.max(0, cycle);
        this.emitCursorChange();
        this.render();

        // Start drag for pan
        this.isDragging = true;
        this.dragStartX = x;
        this.dragStartCycle = this.config.viewStartCycle;
        this.autoScroll = false;
      }
    }
  };

  private handleMouseMove = (event: MouseEvent): void => {
    if (!this.renderer || !this.isDragging) return;

    const rect = this.canvas!.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const deltaX = x - this.dragStartX;
    const deltaCycles = Math.round(deltaX / this.config.pixelsPerCycle);

    this.config.viewStartCycle = Math.max(0, this.dragStartCycle - deltaCycles);
    this.updateViewEndCycle();
    this.render();
  };

  private handleMouseUp = (): void => {
    this.isDragging = false;
  };

  private handleMouseLeave = (): void => {
    this.isDragging = false;
  };

  private handleWheel = (event: WheelEvent): void => {
    event.preventDefault();

    if (event.ctrlKey || event.metaKey) {
      // Zoom with Ctrl+wheel
      const zoomFactor = event.deltaY < 0 ? 1.1 : 0.9;
      this.zoom(zoomFactor, event.offsetX);
    } else {
      // Pan with wheel
      const panAmount = Math.round(event.deltaY / this.config.pixelsPerCycle);
      this.config.viewStartCycle = Math.max(0, this.config.viewStartCycle + panAmount);
      this.updateViewEndCycle();
      this.autoScroll = false;
      this.render();
    }
  };

  private handleKeyDown = (event: KeyboardEvent): void => {
    if (this.disposed) return;
    if (event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement) {
      return;
    }

    switch (event.key) {
      case '+':
      case '=':
        if (!event.ctrlKey && !event.metaKey) {
          event.preventDefault();
          this.zoom(1.5);
        }
        break;
      case '-':
        if (!event.ctrlKey && !event.metaKey) {
          event.preventDefault();
          this.zoom(1 / 1.5);
        }
        break;
    }
  };

  private zoom(factor: number, centerX?: number): void {
    const oldPixelsPerCycle = this.config.pixelsPerCycle;
    const newPixelsPerCycle = Math.min(
      WAVEFORM_LIMITS.MAX_PIXELS_PER_CYCLE,
      Math.max(
        WAVEFORM_LIMITS.MIN_PIXELS_PER_CYCLE,
        Math.round(oldPixelsPerCycle * factor)
      )
    );

    if (newPixelsPerCycle === oldPixelsPerCycle) return;

    // Zoom centered on cursor or center of view
    if (centerX !== undefined && centerX > this.config.labelWidth) {
      const cycleAtMouse = this.config.viewStartCycle +
        (centerX - this.config.labelWidth) / oldPixelsPerCycle;
      const newStartCycle = cycleAtMouse -
        (centerX - this.config.labelWidth) / newPixelsPerCycle;
      this.config.viewStartCycle = Math.max(0, Math.round(newStartCycle));
    }

    this.config.pixelsPerCycle = newPixelsPerCycle;
    this.updateViewEndCycle();
    this.updateZoomDisplay();
    this.emitZoomChange();
    this.render();
  }

  private fitAll(): void {
    const currentCycle = this.signalHistory.getCurrentCycle();
    if (currentCycle === 0) return;

    const canvasWidth = this.canvas?.getBoundingClientRect().width ?? 800;
    const waveformWidth = canvasWidth - this.config.labelWidth;

    // Calculate pixels per cycle to fit all history
    const pixelsPerCycle = Math.min(
      WAVEFORM_LIMITS.MAX_PIXELS_PER_CYCLE,
      Math.max(
        WAVEFORM_LIMITS.MIN_PIXELS_PER_CYCLE,
        Math.floor(waveformWidth / (currentCycle + 10))
      )
    );

    this.config.pixelsPerCycle = pixelsPerCycle;
    this.config.viewStartCycle = 0;
    this.updateViewEndCycle();
    this.updateZoomDisplay();
    this.emitZoomChange();
    this.render();
  }

  private scrollToEnd(): void {
    const currentCycle = this.signalHistory.getCurrentCycle();
    const canvasWidth = this.canvas?.getBoundingClientRect().width ?? 800;
    const waveformWidth = canvasWidth - this.config.labelWidth;
    const visibleCycles = Math.floor(waveformWidth / this.config.pixelsPerCycle);

    // Keep some margin on the right
    this.config.viewStartCycle = Math.max(0, currentCycle - visibleCycles + 10);
    this.updateViewEndCycle();
  }

  private updateViewEndCycle(): void {
    const canvasWidth = this.canvas?.getBoundingClientRect().width ?? 800;
    const waveformWidth = canvasWidth - this.config.labelWidth;
    const visibleCycles = Math.ceil(waveformWidth / this.config.pixelsPerCycle);
    this.config.viewEndCycle = this.config.viewStartCycle + visibleCycles;
  }

  private updateZoomDisplay(): void {
    const display = document.getElementById('waveform-zoom-value');
    if (display) {
      display.textContent = `${this.config.pixelsPerCycle} px/cyc`;
    }
  }

  private updateSignalCount(): void {
    const count = document.getElementById('waveform-signal-count');
    if (count) {
      const num = this.signalHistory.getSignals().length;
      count.textContent = `${num} signal${num === 1 ? '' : 's'}`;
    }
  }

  private clearAllSignals(): void {
    this.signalHistory.clearAll();
    this.updateSignalCount();
    this.render();
  }

  private emitCursorChange(): void {
    this.eventBus.emit('waveform:cursorChange', { cycle: this.config.cursorCycle });
  }

  private emitZoomChange(): void {
    this.eventBus.emit('waveform:zoomChange', { pixelsPerCycle: this.config.pixelsPerCycle });
  }

  private handleResize(): void {
    this.renderer?.resize();
    this.updateViewEndCycle();
  }

  private scheduleRender(): void {
    if (this.animationFrameId !== null) return;
    this.animationFrameId = requestAnimationFrame(() => {
      this.animationFrameId = null;
      this.render();
    });
  }

  private render(): void {
    if (this.disposed || !this.renderer) return;
    this.renderer.updateConfig(this.config);
  }

  getSignalHistory(): SignalHistory {
    return this.signalHistory;
  }

  getConfig(): WaveformDisplayConfig {
    return { ...this.config };
  }

  dispose(): void {
    this.disposed = true;

    if (this.animationFrameId !== null) {
      cancelAnimationFrame(this.animationFrameId);
    }

    this.resizeObserver?.disconnect();
    this.renderer?.dispose();

    document.removeEventListener('keydown', this.handleKeyDown);

    this.eventBus.off('selection:watchlistAdd', this.handleWatchlistAdd);
    this.eventBus.off('selection:watchlistRemove', this.handleWatchlistRemove);
    this.eventBus.off('simulation:stateUpdate', this.handleStateUpdate);
    this.eventBus.off('simulation:cycleComplete', this.handleCycleComplete);
    this.eventBus.off('simulation:reset', this.handleSimulationReset);
    this.eventBus.off('simulation:modeChange', this.handleModeChange);
  }
}
