// ABOUTME: Manages clock signal generation and edge detection for sequential simulation.
// ABOUTME: Coordinates with SimulationController to provide clock state for DFF/LATCH capture.

export type ClockEdge = 'rising' | 'falling' | 'none';

export interface ClockState {
  current: number;    // Current clock value (0 or 1)
  previous: number;   // Previous clock value (for edge detection)
  cycleCount: number; // Total completed cycles (rising edges)
}

/**
 * Manages clock signal generation and edge detection.
 * Provides clock state information to the sequential capture shader.
 */
export class ClockManager {
  private clockState: number = 0;
  private previousState: number = 0;
  private cycleCount: number = 0;

  /**
   * Toggle the clock and return the edge type.
   * A full cycle consists of: low -> high (rising) -> high -> low (falling)
   */
  tick(): ClockEdge {
    this.previousState = this.clockState;
    this.clockState = 1 - this.clockState;

    if (this.clockState === 1) {
      this.cycleCount++;
      return 'rising';
    }
    return 'falling';
  }

  /**
   * Check if the last tick was a rising edge.
   */
  isRisingEdge(): boolean {
    return this.previousState === 0 && this.clockState === 1;
  }

  /**
   * Check if the last tick was a falling edge.
   */
  isFallingEdge(): boolean {
    return this.previousState === 1 && this.clockState === 0;
  }

  /**
   * Check if clock is currently high.
   */
  isClockHigh(): boolean {
    return this.clockState === 1;
  }

  /**
   * Get the current clock state as a Uint32Array for GPU upload.
   * Layout: { currentClock: u32, previousClock: u32, padding[2] }
   */
  getClockInfo(): Uint32Array {
    return new Uint32Array([this.clockState, this.previousState, 0, 0]);
  }

  /**
   * Get the full clock state object.
   */
  getState(): ClockState {
    return {
      current: this.clockState,
      previous: this.previousState,
      cycleCount: this.cycleCount,
    };
  }

  /**
   * Get the number of completed clock cycles.
   */
  getCycleCount(): number {
    return this.cycleCount;
  }

  /**
   * Get current clock value (0 or 1).
   */
  getCurrentValue(): number {
    return this.clockState;
  }

  /**
   * Get previous clock value (0 or 1).
   */
  getPreviousValue(): number {
    return this.previousState;
  }

  /**
   * Reset the clock to initial state.
   */
  reset(): void {
    this.clockState = 0;
    this.previousState = 0;
    this.cycleCount = 0;
  }

  /**
   * Force set the clock state (useful for testing or initialization).
   */
  forceState(current: number, previous: number = current): void {
    this.clockState = current & 1;
    this.previousState = previous & 1;
  }
}
