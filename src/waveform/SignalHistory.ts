// ABOUTME: Sparse transition storage for waveform signal history.
// ABOUTME: Stores only state changes, using binary search for efficient lookup.

import { SignalState } from '../core/simulation/GateTypes';
import {
  SignalTransition,
  WatchedSignal,
  WAVEFORM_LIMITS,
} from './WaveformTypes';

/**
 * Manages signal history storage with sparse transition tracking.
 * Only stores state changes, not every cycle value.
 */
export class SignalHistory {
  private signals: Map<number, WatchedSignal> = new Map();
  private currentCycle: number = 0;
  private oldestCycle: number = 0;

  /**
   * Add a signal to the watchlist for tracking.
   */
  addSignal(gateId: number, name: string, displayName?: string): void {
    if (this.signals.has(gateId)) return;

    const signal: WatchedSignal = {
      gateId,
      name,
      displayName: displayName ?? name,
      history: [],
      currentState: SignalState.UNKNOWN,
    };

    this.signals.set(gateId, signal);
  }

  /**
   * Remove a signal from the watchlist.
   */
  removeSignal(gateId: number): void {
    this.signals.delete(gateId);
  }

  /**
   * Check if a signal is being tracked.
   */
  hasSignal(gateId: number): boolean {
    return this.signals.has(gateId);
  }

  /**
   * Get all tracked signals.
   */
  getSignals(): WatchedSignal[] {
    return Array.from(this.signals.values());
  }

  /**
   * Get a specific tracked signal.
   */
  getSignal(gateId: number): WatchedSignal | undefined {
    return this.signals.get(gateId);
  }

  /**
   * Record state for all tracked signals at the current cycle.
   * Only stores transitions when the state changes.
   */
  recordCycle(cycle: number, states: Uint32Array): void {
    this.currentCycle = cycle;

    // Enforce circular buffer limit
    if (cycle - this.oldestCycle > WAVEFORM_LIMITS.MAX_TOTAL_CYCLES) {
      this.oldestCycle = cycle - WAVEFORM_LIMITS.MAX_TOTAL_CYCLES;
      this.pruneOldTransitions();
    }

    for (const signal of this.signals.values()) {
      const newState = (states[signal.gateId] ?? SignalState.UNKNOWN) as SignalState;

      // Only record if state changed
      if (newState !== signal.currentState) {
        // Enforce per-signal transition limit
        if (signal.history.length >= WAVEFORM_LIMITS.MAX_TRANSITIONS_PER_SIGNAL) {
          signal.history.shift(); // Remove oldest transition
        }

        signal.history.push({
          cycle,
          state: newState,
        });
        signal.currentState = newState;
      }
    }
  }

  /**
   * Get the signal state at a specific cycle using binary search.
   */
  getStateAtCycle(gateId: number, cycle: number): SignalState {
    const signal = this.signals.get(gateId);
    if (!signal || signal.history.length === 0) {
      return SignalState.UNKNOWN;
    }

    // Binary search for the transition at or before the given cycle
    const index = this.binarySearchTransition(signal.history, cycle);

    if (index < 0) {
      // No transition at or before this cycle
      return SignalState.UNKNOWN;
    }

    const transition = signal.history[index];
    return transition ? transition.state : SignalState.UNKNOWN;
  }

  /**
   * Get all transitions in a cycle range for rendering.
   */
  getTransitionsInRange(
    gateId: number,
    startCycle: number,
    endCycle: number
  ): SignalTransition[] {
    const signal = this.signals.get(gateId);
    if (!signal || signal.history.length === 0) {
      return [];
    }

    const result: SignalTransition[] = [];

    // Find the starting index using binary search
    let startIndex = this.binarySearchTransition(signal.history, startCycle);

    // If we found a transition before startCycle, include it for context
    if (startIndex < 0) {
      startIndex = 0;
    }

    // Collect all transitions in range
    for (let i = startIndex; i < signal.history.length; i++) {
      const transition = signal.history[i];
      if (!transition || transition.cycle > endCycle) break;
      result.push(transition);
    }

    return result;
  }

  /**
   * Get the state before a cycle range starts (for drawing initial state).
   */
  getStateBeforeCycle(gateId: number, cycle: number): SignalState {
    const signal = this.signals.get(gateId);
    if (!signal || signal.history.length === 0) {
      return SignalState.UNKNOWN;
    }

    // Find the last transition before this cycle
    const index = this.binarySearchTransition(signal.history, cycle - 1);
    if (index < 0) {
      return SignalState.UNKNOWN;
    }

    const transition = signal.history[index];
    return transition ? transition.state : SignalState.UNKNOWN;
  }

  /**
   * Get the current simulation cycle.
   */
  getCurrentCycle(): number {
    return this.currentCycle;
  }

  /**
   * Get the oldest cycle still in the buffer.
   */
  getOldestCycle(): number {
    return this.oldestCycle;
  }

  /**
   * Clear all history and reset.
   */
  clear(): void {
    for (const signal of this.signals.values()) {
      signal.history = [];
      signal.currentState = SignalState.UNKNOWN;
    }
    this.currentCycle = 0;
    this.oldestCycle = 0;
  }

  /**
   * Clear all signals from the watchlist.
   */
  clearAll(): void {
    this.signals.clear();
    this.currentCycle = 0;
    this.oldestCycle = 0;
  }

  /**
   * Binary search to find the index of the last transition at or before a cycle.
   * Returns -1 if no transition exists at or before the cycle.
   */
  private binarySearchTransition(
    history: SignalTransition[],
    cycle: number
  ): number {
    if (history.length === 0) return -1;

    let left = 0;
    let right = history.length - 1;
    let result = -1;

    while (left <= right) {
      const mid = Math.floor((left + right) / 2);
      const entry = history[mid];
      if (entry && entry.cycle <= cycle) {
        result = mid;
        left = mid + 1;
      } else {
        right = mid - 1;
      }
    }

    return result;
  }

  /**
   * Remove transitions older than the oldest allowed cycle.
   */
  private pruneOldTransitions(): void {
    for (const signal of this.signals.values()) {
      // Find first transition at or after oldestCycle
      let keepFrom = 0;
      for (let i = 0; i < signal.history.length; i++) {
        const entry = signal.history[i];
        if (entry && entry.cycle >= this.oldestCycle) {
          // Keep one transition before oldestCycle for context
          keepFrom = Math.max(0, i - 1);
          break;
        }
        keepFrom = i + 1;
      }

      if (keepFrom > 0) {
        signal.history = signal.history.slice(keepFrom);
      }
    }
  }
}
