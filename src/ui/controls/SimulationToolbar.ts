// ABOUTME: Simulation control toolbar with Play/Pause/Step/Reset buttons.
// ABOUTME: Emits events to control simulation state and displays current mode.

import { EventBus, SimulationMode } from '../core/EventBus';

export class SimulationToolbar {
  private eventBus: EventBus;
  private mode: SimulationMode = 'paused';

  private playBtn: HTMLButtonElement | null;
  private pauseBtn: HTMLButtonElement | null;
  private stepBtn: HTMLButtonElement | null;
  private resetBtn: HTMLButtonElement | null;
  private statusDot: HTMLElement | null;
  private statusText: HTMLElement | null;
  private cycleCounter: HTMLElement | null;

  private cycleCount: number = 0;
  private disposed: boolean = false;

  constructor(eventBus: EventBus) {
    this.eventBus = eventBus;

    this.playBtn = document.getElementById('btn-play') as HTMLButtonElement;
    this.pauseBtn = document.getElementById('btn-pause') as HTMLButtonElement;
    this.stepBtn = document.getElementById('btn-step') as HTMLButtonElement;
    this.resetBtn = document.getElementById('btn-reset') as HTMLButtonElement;
    this.statusDot = document.getElementById('status-dot');
    this.statusText = document.getElementById('status-text');
    this.cycleCounter = document.getElementById('cycle-counter');

    this.bindEvents();
    this.subscribeToEvents();
    this.updateUI();
  }

  private bindEvents(): void {
    this.playBtn?.addEventListener('click', this.handlePlay);
    this.pauseBtn?.addEventListener('click', this.handlePause);
    this.stepBtn?.addEventListener('click', this.handleStep);
    this.resetBtn?.addEventListener('click', this.handleReset);
  }

  private subscribeToEvents(): void {
    this.eventBus.on('simulation:modeChange', this.handleModeChange);
    this.eventBus.on('simulation:cycleComplete', this.handleCycleComplete);
  }

  private handlePlay = (): void => {
    this.eventBus.emit('simulation:play');
  };

  private handlePause = (): void => {
    this.eventBus.emit('simulation:pause');
  };

  private handleStep = (): void => {
    this.eventBus.emit('simulation:step');
  };

  private handleReset = (): void => {
    this.eventBus.emit('simulation:reset');
    this.cycleCount = 0;
    this.updateCycleCounter();
  };

  private handleModeChange = (data: { mode: SimulationMode }): void => {
    this.mode = data.mode;
    this.updateUI();
  };

  private handleCycleComplete = (data: { cycle: number }): void => {
    this.cycleCount = data.cycle;
    this.updateCycleCounter();
  };

  private updateUI(): void {
    if (this.disposed) return;

    const isRunning = this.mode === 'running';
    const isStepping = this.mode === 'stepping';

    // Toggle play/pause button visibility
    if (this.playBtn && this.pauseBtn) {
      this.playBtn.style.display = isRunning ? 'none' : '';
      this.pauseBtn.style.display = isRunning ? '' : 'none';
    }

    // Update step button state
    if (this.stepBtn) {
      this.stepBtn.disabled = isRunning;
    }

    // Update status indicator
    if (this.statusDot) {
      this.statusDot.classList.remove('running', 'paused');
      this.statusDot.classList.add(isRunning ? 'running' : 'paused');
    }

    if (this.statusText) {
      if (isRunning) {
        this.statusText.textContent = 'Running';
      } else if (isStepping) {
        this.statusText.textContent = 'Stepping...';
      } else {
        this.statusText.textContent = 'Paused';
      }
    }
  }

  private updateCycleCounter(): void {
    if (this.cycleCounter) {
      this.cycleCounter.textContent = `Cycle: ${this.cycleCount}`;
    }
  }

  getMode(): SimulationMode {
    return this.mode;
  }

  getCycleCount(): number {
    return this.cycleCount;
  }

  dispose(): void {
    this.disposed = true;

    this.playBtn?.removeEventListener('click', this.handlePlay);
    this.pauseBtn?.removeEventListener('click', this.handlePause);
    this.stepBtn?.removeEventListener('click', this.handleStep);
    this.resetBtn?.removeEventListener('click', this.handleReset);

    this.eventBus.off('simulation:modeChange', this.handleModeChange);
    this.eventBus.off('simulation:cycleComplete', this.handleCycleComplete);
  }
}
