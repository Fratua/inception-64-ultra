// ABOUTME: Bridge between simulation events and visualization callbacks.
// ABOUTME: Provides debouncing, event filtering, and visualization-specific event types.

import { EventBus, getEventBus } from '../../ui/core/EventBus';

/**
 * Simulation event types for visualization.
 */
export type SimulationEventType =
  | 'clock_tick'
  | 'clock_rising_edge'
  | 'clock_falling_edge'
  | 'branch_mispredict'
  | 'branch_correct'
  | 'cache_miss'
  | 'cache_hit'
  | 'cache_evict'
  | 'cache_prefetch'
  | 'instruction_fetch'
  | 'instruction_decode'
  | 'instruction_issue'
  | 'instruction_execute'
  | 'instruction_retire'
  | 'pipeline_stall'
  | 'pipeline_flush'
  | 'store_buffer_full'
  | 'store_commit'
  | 'load_forward'
  | 'rob_full'
  | 'rat_update'
  | 'register_write'
  | 'memory_access'
  | 'tlb_miss'
  | 'page_fault'
  | 'exception'
  | 'interrupt'
  | 'vector_lane_active'
  | 'vector_chaining'
  | 'smt_thread_switch';

/**
 * Base event data shared by all simulation events.
 */
export interface SimulationEventBase {
  /** Event type */
  type: SimulationEventType;
  /** Simulation cycle when event occurred */
  cycle: number;
  /** Timestamp in milliseconds */
  timestamp: number;
}

/**
 * Clock tick event.
 */
export interface ClockTickEvent extends SimulationEventBase {
  type: 'clock_tick' | 'clock_rising_edge' | 'clock_falling_edge';
  /** Clock value (0 or 1) */
  value: number;
}

/**
 * Branch prediction event.
 */
export interface BranchEvent extends SimulationEventBase {
  type: 'branch_mispredict' | 'branch_correct';
  /** Program counter of the branch */
  pc: bigint;
  /** Whether branch was taken */
  taken: boolean;
  /** Number of instructions flushed (for mispredicts) */
  flushedCount?: number;
  /** IDs of instructions in the pipeline that were speculative */
  speculativeInstructions?: number[];
}

/**
 * Cache event.
 */
export interface CacheEvent extends SimulationEventBase {
  type: 'cache_miss' | 'cache_hit' | 'cache_evict' | 'cache_prefetch';
  /** Cache level (1, 2, 3, or 0 for DRAM) */
  level: number;
  /** Memory address accessed */
  address: bigint;
  /** Cache set index */
  setIndex?: number;
  /** Cache way */
  way?: number;
  /** Latency in cycles */
  latencyCycles?: number;
}

/**
 * Pipeline instruction event.
 */
export interface InstructionEvent extends SimulationEventBase {
  type: 'instruction_fetch' | 'instruction_decode' | 'instruction_issue' | 'instruction_execute' | 'instruction_retire';
  /** Unique instruction ID (ROB slot) */
  instructionId: number;
  /** Program counter */
  pc: bigint;
  /** Opcode/instruction type */
  opcode?: number;
  /** Pipeline stage */
  stage: string;
  /** Thread ID for SMT */
  threadId?: number;
  /** Whether this instruction is speculative */
  speculative?: boolean;
}

/**
 * Pipeline control event.
 */
export interface PipelineEvent extends SimulationEventBase {
  type: 'pipeline_stall' | 'pipeline_flush';
  /** Reason for stall/flush */
  reason: string;
  /** Stages affected */
  stages?: string[];
  /** Number of instructions affected */
  instructionCount?: number;
}

/**
 * Store buffer event.
 */
export interface StoreEvent extends SimulationEventBase {
  type: 'store_buffer_full' | 'store_commit' | 'load_forward';
  /** Memory address */
  address?: bigint;
  /** Store buffer entry index */
  entryIndex?: number;
}

/**
 * Out-of-order execution event.
 */
export interface OoOEvent extends SimulationEventBase {
  type: 'rob_full' | 'rat_update' | 'register_write';
  /** ROB/RAT entry index */
  entryIndex?: number;
  /** Logical register */
  logicalReg?: number;
  /** Physical register */
  physicalReg?: number;
}

/**
 * Memory subsystem event.
 */
export interface MemoryEvent extends SimulationEventBase {
  type: 'memory_access' | 'tlb_miss' | 'page_fault';
  /** Virtual address */
  virtualAddress?: bigint;
  /** Physical address */
  physicalAddress?: bigint;
  /** Access type */
  accessType?: 'read' | 'write' | 'execute';
}

/**
 * Exception/interrupt event.
 */
export interface ExceptionEvent extends SimulationEventBase {
  type: 'exception' | 'interrupt';
  /** Exception/interrupt code */
  code: number;
  /** Exception/interrupt name */
  name: string;
  /** Program counter at exception */
  pc?: bigint;
}

/**
 * Vector execution event.
 */
export interface VectorEvent extends SimulationEventBase {
  type: 'vector_lane_active' | 'vector_chaining';
  /** Which lanes are active (bitmask) */
  activeLanes?: number;
  /** Vector length */
  vectorLength?: number;
  /** Is chaining occurring */
  chaining?: boolean;
}

/**
 * SMT thread event.
 */
export interface SMTEvent extends SimulationEventBase {
  type: 'smt_thread_switch';
  /** Thread switching from */
  fromThread: number;
  /** Thread switching to */
  toThread: number;
}

/**
 * Union of all simulation event types.
 */
export type SimulationEvent =
  | ClockTickEvent
  | BranchEvent
  | CacheEvent
  | InstructionEvent
  | PipelineEvent
  | StoreEvent
  | OoOEvent
  | MemoryEvent
  | ExceptionEvent
  | VectorEvent
  | SMTEvent;

/**
 * Callback for simulation events.
 */
export type SimulationEventCallback<T extends SimulationEvent = SimulationEvent> = (event: T) => void;

/**
 * Subscription options.
 */
export interface SubscriptionOptions {
  /** Debounce interval in milliseconds (default: 0 = no debounce) */
  debounceMs?: number;
  /** Maximum events to batch before forcing delivery (default: 100) */
  maxBatchSize?: number;
  /** Filter function to selectively receive events */
  filter?: (event: SimulationEvent) => boolean;
}

/**
 * Internal subscription record.
 */
interface Subscription {
  eventTypes: SimulationEventType[];
  callback: SimulationEventCallback;
  options: SubscriptionOptions;
  debounceTimer?: ReturnType<typeof setTimeout>;
  pendingEvents: SimulationEvent[];
}

/**
 * Bridge between simulation events and visualization callbacks.
 * Provides debouncing for high-frequency events and event filtering.
 */
export class SimulationEventBridge {
  private subscriptions: Map<string, Subscription> = new Map();
  private subscriptionCounter: number = 0;
  private eventBus: EventBus;
  private currentCycle: number = 0;

  constructor(eventBus?: EventBus) {
    this.eventBus = eventBus ?? getEventBus();
    this.setupUIEventListeners();
  }

  /**
   * Subscribe to simulation events.
   * @param eventTypes Array of event types to subscribe to
   * @param callback Function to call when events occur
   * @param options Subscription options
   * @returns Unsubscribe function
   */
  subscribe(
    eventTypes: SimulationEventType[],
    callback: SimulationEventCallback,
    options: SubscriptionOptions = {}
  ): () => void {
    const id = `sub_${++this.subscriptionCounter}`;

    const subscription: Subscription = {
      eventTypes,
      callback,
      options: {
        debounceMs: options.debounceMs ?? 0,
        maxBatchSize: options.maxBatchSize ?? 100,
        filter: options.filter,
      },
      pendingEvents: [],
    };

    this.subscriptions.set(id, subscription);

    return () => {
      const sub = this.subscriptions.get(id);
      if (sub?.debounceTimer) {
        clearTimeout(sub.debounceTimer);
      }
      this.subscriptions.delete(id);
    };
  }

  /**
   * Subscribe to a single event type.
   */
  on<T extends SimulationEvent>(
    eventType: T['type'],
    callback: SimulationEventCallback<T>,
    options: SubscriptionOptions = {}
  ): () => void {
    return this.subscribe(
      [eventType],
      callback as SimulationEventCallback,
      options
    );
  }

  /**
   * Emit a simulation event to all subscribers.
   */
  emit(event: SimulationEvent): void {
    // Ensure timestamp is set
    if (!event.timestamp) {
      event.timestamp = performance.now();
    }
    if (event.cycle === undefined) {
      event.cycle = this.currentCycle;
    }

    for (const subscription of this.subscriptions.values()) {
      if (!subscription.eventTypes.includes(event.type)) {
        continue;
      }

      // Apply filter
      if (subscription.options.filter && !subscription.options.filter(event)) {
        continue;
      }

      // Handle debouncing
      if (subscription.options.debounceMs && subscription.options.debounceMs > 0) {
        subscription.pendingEvents.push(event);

        // Force delivery if batch size exceeded
        if (subscription.pendingEvents.length >= (subscription.options.maxBatchSize ?? 100)) {
          this.deliverPendingEvents(subscription);
        } else if (!subscription.debounceTimer) {
          // Start debounce timer
          subscription.debounceTimer = setTimeout(() => {
            this.deliverPendingEvents(subscription);
          }, subscription.options.debounceMs);
        }
      } else {
        // Immediate delivery
        try {
          subscription.callback(event);
        } catch (error) {
          console.error('SimulationEventBridge: Error in event callback:', error);
        }
      }
    }
  }

  /**
   * Emit multiple events at once.
   */
  emitBatch(events: SimulationEvent[]): void {
    for (const event of events) {
      this.emit(event);
    }
  }

  /**
   * Set the current simulation cycle (for event timestamps).
   */
  setCycle(cycle: number): void {
    this.currentCycle = cycle;
  }

  /**
   * Get the current cycle.
   */
  getCycle(): number {
    return this.currentCycle;
  }

  /**
   * Flush all pending debounced events immediately.
   */
  flush(): void {
    for (const subscription of this.subscriptions.values()) {
      if (subscription.pendingEvents.length > 0) {
        this.deliverPendingEvents(subscription);
      }
    }
  }

  /**
   * Clear all subscriptions.
   */
  clear(): void {
    for (const subscription of this.subscriptions.values()) {
      if (subscription.debounceTimer) {
        clearTimeout(subscription.debounceTimer);
      }
    }
    this.subscriptions.clear();
  }

  /**
   * Get the number of active subscriptions.
   */
  getSubscriptionCount(): number {
    return this.subscriptions.size;
  }

  // ==================== Convenience Emit Methods ====================

  /**
   * Emit a clock tick event.
   */
  emitClockTick(value: number): void {
    const type: SimulationEventType = value === 1 ? 'clock_rising_edge' : 'clock_falling_edge';
    this.emit({
      type,
      cycle: this.currentCycle,
      timestamp: performance.now(),
      value,
    } as ClockTickEvent);

    this.emit({
      type: 'clock_tick',
      cycle: this.currentCycle,
      timestamp: performance.now(),
      value,
    } as ClockTickEvent);
  }

  /**
   * Emit a branch misprediction event.
   */
  emitBranchMispredict(pc: bigint, taken: boolean, flushedCount: number, speculativeInstructions?: number[]): void {
    this.emit({
      type: 'branch_mispredict',
      cycle: this.currentCycle,
      timestamp: performance.now(),
      pc,
      taken,
      flushedCount,
      speculativeInstructions,
    } as BranchEvent);

    // Also emit pipeline flush
    this.emit({
      type: 'pipeline_flush',
      cycle: this.currentCycle,
      timestamp: performance.now(),
      reason: 'branch_mispredict',
      instructionCount: flushedCount,
    } as PipelineEvent);
  }

  /**
   * Emit a cache miss event.
   */
  emitCacheMiss(level: number, address: bigint, latencyCycles?: number): void {
    this.emit({
      type: 'cache_miss',
      cycle: this.currentCycle,
      timestamp: performance.now(),
      level,
      address,
      latencyCycles,
    } as CacheEvent);
  }

  /**
   * Emit a cache hit event.
   */
  emitCacheHit(level: number, address: bigint): void {
    this.emit({
      type: 'cache_hit',
      cycle: this.currentCycle,
      timestamp: performance.now(),
      level,
      address,
    } as CacheEvent);
  }

  /**
   * Emit an instruction retirement event.
   */
  emitInstructionRetire(instructionId: number, pc: bigint, threadId?: number): void {
    this.emit({
      type: 'instruction_retire',
      cycle: this.currentCycle,
      timestamp: performance.now(),
      instructionId,
      pc,
      stage: 'retire',
      threadId,
    } as InstructionEvent);
  }

  /**
   * Emit a pipeline stall event.
   */
  emitPipelineStall(reason: string, stages?: string[]): void {
    this.emit({
      type: 'pipeline_stall',
      cycle: this.currentCycle,
      timestamp: performance.now(),
      reason,
      stages,
    } as PipelineEvent);
  }

  // ==================== Private Methods ====================

  private deliverPendingEvents(subscription: Subscription): void {
    if (subscription.debounceTimer) {
      clearTimeout(subscription.debounceTimer);
      subscription.debounceTimer = undefined;
    }

    const events = subscription.pendingEvents;
    subscription.pendingEvents = [];

    for (const event of events) {
      try {
        subscription.callback(event);
      } catch (error) {
        console.error('SimulationEventBridge: Error in event callback:', error);
      }
    }
  }

  private setupUIEventListeners(): void {
    // Listen for simulation cycle complete events from the UI event bus
    this.eventBus.on('simulation:cycleComplete', (data) => {
      this.currentCycle = data.cycle;
    });
  }
}

/**
 * Singleton instance for global event bridge.
 */
let globalEventBridge: SimulationEventBridge | null = null;

/**
 * Get the global simulation event bridge instance.
 */
export function getSimulationEventBridge(): SimulationEventBridge {
  if (!globalEventBridge) {
    globalEventBridge = new SimulationEventBridge();
  }
  return globalEventBridge;
}

/**
 * Reset the global simulation event bridge.
 */
export function resetSimulationEventBridge(): void {
  if (globalEventBridge) {
    globalEventBridge.clear();
    globalEventBridge = null;
  }
}
