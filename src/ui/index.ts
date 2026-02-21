// ABOUTME: UI module exports for INCEPTION 64 ULTRA.
// ABOUTME: Re-exports all UI components for easy importing.

export { EventBus, getEventBus, resetEventBus } from './core/EventBus';
export type {
  SimulationMode,
  SimulationEvents,
  SelectionEvents,
  HierarchyEvents,
  ContextMenuEvents,
  UIEvents,
  WaveformEvents,
  CircuitEvents,
  UIEventMap,
  SimulationStats,
} from './core/EventBus';

export { UIManager } from './core/UIManager';
export type { UIManagerConfig } from './core/UIManager';

export { SimulationToolbar } from './controls/SimulationToolbar';
export { SpeedSlider } from './controls/SpeedSlider';
export { CircuitSelector } from './controls/CircuitSelector';

export { SelectionManager } from './selection/SelectionManager';
export type { SelectionState } from './selection/SelectionManager';

export { InspectorPanel } from './panels/InspectorPanel';
export { HierarchyBrowser } from './panels/HierarchyBrowser';
export { PerformancePanel } from './panels/PerformancePanel';
export type { PerformanceStats } from './panels/PerformancePanel';
export { ContextMenu } from './panels/ContextMenu';
export type { ContextMenuAction } from './panels/ContextMenu';
export { WaveformPanel } from './panels/WaveformPanel';
