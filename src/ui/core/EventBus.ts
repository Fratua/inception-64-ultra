// ABOUTME: Typed event bus for decoupled UI component communication.
// ABOUTME: Provides type-safe pub/sub events for simulation, selection, and UI state.

import { GateDefinition, SignalState } from '../../core/simulation/GateTypes';

/**
 * Simulation-related events
 */
export interface SimulationStats {
  gateEvaluations: number;
  settlingIterations: number;
  simulationTimeMs: number;
}

export interface SimulationEvents {
  'simulation:play': void;
  'simulation:pause': void;
  'simulation:step': void;
  'simulation:reset': void;
  'simulation:speedChange': { speed: number };
  'simulation:modeChange': { mode: SimulationMode };
  'simulation:cycleComplete': { cycle: number; stats: SimulationStats };
  'simulation:stateUpdate': { states: Uint32Array; cycle?: number };
}

/**
 * Selection-related events
 */
export interface SelectionEvents {
  'selection:gateSelected': { gate: GateDefinition | null };
  'selection:gateHovered': { gate: GateDefinition | null };
  'selection:watchlistAdd': { gateId: number };
  'selection:watchlistRemove': { gateId: number };
  'selection:clearSelection': void;
}

/**
 * Hierarchy navigation events
 */
export interface HierarchyEvents {
  'hierarchy:nodeSelected': { path: string; gateIds: number[] };
  'hierarchy:nodeExpanded': { path: string };
  'hierarchy:nodeCollapsed': { path: string };
  'hierarchy:focusRequested': { gateIds: number[] };
}

/**
 * Context menu events
 */
export interface ContextMenuEvents {
  'context:show': { x: number; y: number; target: GateDefinition | null };
  'context:hide': void;
  'context:action': { action: string; target: GateDefinition | null };
}

/**
 * UI state events
 */
export interface UIEvents {
  'ui:sidebarToggle': { visible: boolean };
  'ui:bottomPanelToggle': { visible: boolean };
  'ui:panelResize': { panel: string; size: number };
  'ui:themeChange': { theme: string };
}

/**
 * Waveform viewer events
 */
export interface WaveformEvents {
  'waveform:cursorChange': { cycle: number | null };
  'waveform:zoomChange': { pixelsPerCycle: number };
}

/**
 * Visualization animation events
 */
export interface VisualizationEvents {
  'visualization:animationStart': { animationId: string; type: string };
  'visualization:animationComplete': { animationId: string; type: string };
  'visualization:branchFlush': { pc: bigint; flushedCount: number };
  'visualization:cacheAccess': { level: number; hit: boolean; address: bigint };
  'visualization:instructionToken': { instructionId: number; stage: string; action: 'enter' | 'exit' | 'stall' };
  'visualization:thermalUpdate': { subsystem: string; temperature: number };
  'visualization:lodChange': { level: number; visibleGates: number };
  'visualization:metricsUpdate': { ipc: number; branchAccuracy: number; cacheHitRate: number };
}

/**
 * Circuit loading events
 */
export interface CircuitEvents {
  'circuit:loadRequested': {
    circuitId: string;
    path: string;
    topModule: string;
    dependencies?: string[];
  };
  'circuit:loaded': { circuitId: string; gateCount: number };
  'circuit:loadError': { circuitId: string; error: string };
}

/**
 * Combined event map for all UI events
 */
export type UIEventMap = SimulationEvents &
  SelectionEvents &
  HierarchyEvents &
  ContextMenuEvents &
  UIEvents &
  WaveformEvents &
  VisualizationEvents &
  CircuitEvents;

export type SimulationMode = 'paused' | 'running' | 'stepping';

type EventCallback<T> = T extends void ? () => void : (data: T) => void;

interface EventListener<T> {
  callback: EventCallback<T>;
  once: boolean;
}

/**
 * Type-safe event bus for UI component communication.
 * Allows components to communicate without direct dependencies.
 */
export class EventBus {
  private listeners: Map<string, Set<EventListener<unknown>>> = new Map();

  /**
   * Subscribe to an event.
   * @returns Unsubscribe function
   */
  on<K extends keyof UIEventMap>(
    event: K,
    callback: EventCallback<UIEventMap[K]>
  ): () => void {
    return this.addListener(event, callback, false);
  }

  /**
   * Subscribe to an event for a single emission.
   * @returns Unsubscribe function
   */
  once<K extends keyof UIEventMap>(
    event: K,
    callback: EventCallback<UIEventMap[K]>
  ): () => void {
    return this.addListener(event, callback, true);
  }

  /**
   * Unsubscribe from an event.
   */
  off<K extends keyof UIEventMap>(
    event: K,
    callback: EventCallback<UIEventMap[K]>
  ): void {
    const eventListeners = this.listeners.get(event);
    if (!eventListeners) return;

    for (const listener of eventListeners) {
      if (listener.callback === callback) {
        eventListeners.delete(listener);
        break;
      }
    }

    if (eventListeners.size === 0) {
      this.listeners.delete(event);
    }
  }

  /**
   * Emit an event to all subscribers.
   */
  emit<K extends keyof UIEventMap>(
    event: K,
    ...args: UIEventMap[K] extends void ? [] : [UIEventMap[K]]
  ): void {
    const eventListeners = this.listeners.get(event);
    if (!eventListeners) return;

    const data = args[0];
    const toRemove: EventListener<unknown>[] = [];

    for (const listener of eventListeners) {
      try {
        if (data === undefined) {
          (listener.callback as () => void)();
        } else {
          (listener.callback as (d: unknown) => void)(data);
        }

        if (listener.once) {
          toRemove.push(listener);
        }
      } catch (error) {
        console.error(`Error in event listener for ${event}:`, error);
      }
    }

    for (const listener of toRemove) {
      eventListeners.delete(listener);
    }
  }

  /**
   * Remove all listeners for an event or all events.
   */
  clear(event?: keyof UIEventMap): void {
    if (event) {
      this.listeners.delete(event);
    } else {
      this.listeners.clear();
    }
  }

  /**
   * Get the number of listeners for an event.
   */
  listenerCount(event: keyof UIEventMap): number {
    return this.listeners.get(event)?.size ?? 0;
  }

  private addListener<K extends keyof UIEventMap>(
    event: K,
    callback: EventCallback<UIEventMap[K]>,
    once: boolean
  ): () => void {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }

    const listener: EventListener<UIEventMap[K]> = { callback, once };
    this.listeners.get(event)!.add(listener as EventListener<unknown>);

    return () => {
      const eventListeners = this.listeners.get(event);
      if (eventListeners) {
        eventListeners.delete(listener as EventListener<unknown>);
        if (eventListeners.size === 0) {
          this.listeners.delete(event);
        }
      }
    };
  }
}

/**
 * Create a singleton event bus for the application.
 */
let globalEventBus: EventBus | null = null;

export function getEventBus(): EventBus {
  if (!globalEventBus) {
    globalEventBus = new EventBus();
  }
  return globalEventBus;
}

export function resetEventBus(): void {
  if (globalEventBus) {
    globalEventBus.clear();
    globalEventBus = null;
  }
}
