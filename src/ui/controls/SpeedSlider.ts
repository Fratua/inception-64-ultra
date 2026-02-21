// ABOUTME: Speed control slider for simulation speed adjustment.
// ABOUTME: Uses logarithmic scale from 0.1x to 10x with visual feedback.

import { EventBus } from '../core/EventBus';

export class SpeedSlider {
  private eventBus: EventBus;
  private slider: HTMLInputElement | null;
  private valueDisplay: HTMLElement | null;

  private speed: number = 1.0;
  private disposed: boolean = false;

  // Slider range: -10 to +10
  // Maps to speed: 0.1x to 10x (logarithmic)
  private static readonly MIN_SPEED = 0.1;
  private static readonly MAX_SPEED = 10.0;

  constructor(eventBus: EventBus) {
    this.eventBus = eventBus;

    this.slider = document.getElementById('speed-slider') as HTMLInputElement;
    this.valueDisplay = document.getElementById('speed-value');

    this.bindEvents();
    this.subscribeToEvents();
    this.updateDisplay();
  }

  private bindEvents(): void {
    this.slider?.addEventListener('input', this.handleSliderChange);
    this.slider?.addEventListener('dblclick', this.handleReset);
  }

  private subscribeToEvents(): void {
    this.eventBus.on('simulation:speedChange', this.handleSpeedChange);
  }

  private handleSliderChange = (event: Event): void => {
    const target = event.target as HTMLInputElement;
    const sliderValue = parseInt(target.value, 10);
    this.speed = this.sliderToSpeed(sliderValue);
    this.updateDisplay();
    this.eventBus.emit('simulation:speedChange', { speed: this.speed });
  };

  private handleReset = (): void => {
    this.speed = 1.0;
    if (this.slider) {
      this.slider.value = '0';
    }
    this.updateDisplay();
    this.eventBus.emit('simulation:speedChange', { speed: this.speed });
  };

  private handleSpeedChange = (data: { speed: number }): void => {
    if (Math.abs(data.speed - this.speed) > 0.001) {
      this.speed = data.speed;
      if (this.slider) {
        this.slider.value = this.speedToSlider(this.speed).toString();
      }
      this.updateDisplay();
    }
  };

  /**
   * Convert slider position (-10 to 10) to speed (0.1x to 10x).
   * Uses logarithmic scale centered at 1.0x.
   */
  private sliderToSpeed(sliderValue: number): number {
    // sliderValue: -10 to 10
    // Maps: -10 -> 0.1, 0 -> 1.0, 10 -> 10.0
    const speed = Math.pow(10, sliderValue / 10);
    return Math.round(speed * 100) / 100; // Round to 2 decimal places
  }

  /**
   * Convert speed to slider position.
   */
  private speedToSlider(speed: number): number {
    // Inverse of sliderToSpeed
    return Math.round(Math.log10(speed) * 10);
  }

  private updateDisplay(): void {
    if (this.disposed) return;

    if (this.valueDisplay) {
      this.valueDisplay.textContent = this.formatSpeed(this.speed);
    }
  }

  private formatSpeed(speed: number): string {
    if (speed >= 10) {
      return `${Math.round(speed)}x`;
    } else if (speed >= 1) {
      return `${speed.toFixed(1)}x`;
    } else {
      return `${speed.toFixed(2)}x`;
    }
  }

  getSpeed(): number {
    return this.speed;
  }

  setSpeed(speed: number): void {
    this.speed = Math.max(
      SpeedSlider.MIN_SPEED,
      Math.min(SpeedSlider.MAX_SPEED, speed)
    );
    if (this.slider) {
      this.slider.value = this.speedToSlider(this.speed).toString();
    }
    this.updateDisplay();
    this.eventBus.emit('simulation:speedChange', { speed: this.speed });
  }

  dispose(): void {
    this.disposed = true;

    this.slider?.removeEventListener('input', this.handleSliderChange);
    this.slider?.removeEventListener('dblclick', this.handleReset);

    this.eventBus.off('simulation:speedChange', this.handleSpeedChange);
  }
}
