// ABOUTME: Type definitions for the waveform viewer component.
// ABOUTME: Defines interfaces for signal transitions, watched signals, and display configuration.

import { SignalState } from '../core/simulation/GateTypes';

/**
 * Represents a single signal state transition at a specific cycle.
 */
export interface SignalTransition {
  cycle: number;
  state: SignalState;
}

/**
 * Represents a signal being tracked in the waveform viewer.
 */
export interface WatchedSignal {
  gateId: number;
  name: string;
  displayName: string;
  history: SignalTransition[];
  currentState: SignalState;
}

/**
 * Configuration for waveform display rendering.
 */
export interface WaveformDisplayConfig {
  pixelsPerCycle: number;      // Zoom level (default: 20)
  signalHeight: number;        // Row height in pixels (default: 24px)
  signalMargin: number;        // Row spacing in pixels (default: 4px)
  labelWidth: number;          // Name column width in pixels (default: 150px)
  cursorCycle: number | null;  // Current cursor position (null if not set)
  viewStartCycle: number;      // Visible range start cycle
  viewEndCycle: number;        // Visible range end cycle
}

/**
 * Colors used for rendering different signal states.
 */
export const WAVEFORM_COLORS = {
  LOW: '#2233ff',       // Blue for LOW state
  HIGH: '#ff3322',      // Red for HIGH state
  HIGH_Z: '#888888',    // Gray for high-impedance
  UNKNOWN: '#ffff00',   // Yellow for unknown/X
  BACKGROUND: '#1e1e1e',
  GRID: '#333333',
  CURSOR: '#ffffff',
  CURSOR_LABEL: '#ffffff',
  LABEL_TEXT: '#cccccc',
  AXIS_TEXT: '#888888',
} as const;

/**
 * Default configuration values for waveform display.
 */
export const DEFAULT_WAVEFORM_CONFIG: WaveformDisplayConfig = {
  pixelsPerCycle: 20,
  signalHeight: 24,
  signalMargin: 4,
  labelWidth: 150,
  cursorCycle: null,
  viewStartCycle: 0,
  viewEndCycle: 100,
};

/**
 * Limits for waveform history storage.
 */
export const WAVEFORM_LIMITS = {
  MAX_TOTAL_CYCLES: 100_000,        // Maximum cycles in circular buffer
  MAX_TRANSITIONS_PER_SIGNAL: 10_000, // Max transitions stored per signal
  MIN_PIXELS_PER_CYCLE: 1,          // Minimum zoom level
  MAX_PIXELS_PER_CYCLE: 100,        // Maximum zoom level
} as const;

/**
 * Get the color for a given signal state.
 */
export function getSignalColor(state: SignalState): string {
  switch (state) {
    case SignalState.LOW:
      return WAVEFORM_COLORS.LOW;
    case SignalState.HIGH:
      return WAVEFORM_COLORS.HIGH;
    case SignalState.HIGH_Z:
      return WAVEFORM_COLORS.HIGH_Z;
    default:
      return WAVEFORM_COLORS.UNKNOWN;
  }
}

/**
 * Check if a signal state should be rendered with a dashed line.
 */
export function isDashedState(state: SignalState): boolean {
  return state === SignalState.HIGH_Z || state === SignalState.UNKNOWN;
}
