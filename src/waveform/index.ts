// ABOUTME: Waveform module exports for INCEPTION 64 ULTRA.
// ABOUTME: Re-exports signal history, renderer, and type definitions.

export { SignalHistory } from './SignalHistory';
export { WaveformRenderer } from './WaveformRenderer';

export type {
  SignalTransition,
  WatchedSignal,
  WaveformDisplayConfig,
} from './WaveformTypes';

export {
  WAVEFORM_COLORS,
  WAVEFORM_LIMITS,
  DEFAULT_WAVEFORM_CONFIG,
  getSignalColor,
  isDashedState,
} from './WaveformTypes';
