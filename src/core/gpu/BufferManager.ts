// ABOUTME: Manages GPU buffer allocation for simulation state and gate data.
// ABOUTME: Handles double-buffering for settling loop and staging buffers for readback.

import { WebGPUContext } from './WebGPUContext';

export interface BufferAllocation {
  buffer: GPUBuffer;
  size: number;
  usage: GPUBufferUsageFlags;
}

export interface SimulationBuffers {
  gateData: GPUBuffer;       // Gate definitions (type, inputs, wave level)
  currentState: GPUBuffer;   // Current signal states
  nextState: GPUBuffer;      // Next signal states (for settling)
  changeCount: GPUBuffer;    // Atomic counter for delta detection
  inputValues: GPUBuffer;    // External input values
  outputValues: GPUBuffer;   // Output signal values for readback
  // Transition history buffers (per spec 2.3)
  previousState: GPUBuffer;  // Previous cycle's state (for transition detection)
  transitions: GPUBuffer;    // Encoded transitions (from/to state pairs)
  transitionCount: GPUBuffer; // Atomic counter for transitions in current cycle
  // Clock management for sequential elements
  clockInfo: GPUBuffer;      // 16 bytes: { currentClock: u32, previousClock: u32, padding[2] }
}

export const GATE_DATA_SIZE = 48; // bytes per gate (aligned)
export const STATE_SIZE = 4;      // bytes per state (u32)

export class BufferManager {
  private ctx: WebGPUContext;
  private allocations: Map<string, BufferAllocation> = new Map();

  constructor(ctx: WebGPUContext) {
    this.ctx = ctx;
  }

  createSimulationBuffers(gateCount: number, inputCount: number, outputCount: number): SimulationBuffers {
    const gateDataSize = gateCount * GATE_DATA_SIZE;
    const stateSize = gateCount * STATE_SIZE;

    const gateData = this.allocate('gateData', {
      size: gateDataSize,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });

    const currentState = this.allocate('currentState', {
      size: stateSize,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
    });

    const nextState = this.allocate('nextState', {
      size: stateSize,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
    });

    // Atomic counter for change detection (single u32)
    const changeCount = this.allocate('changeCount', {
      size: 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
    });

    const inputValues = this.allocate('inputValues', {
      size: Math.max(inputCount * STATE_SIZE, 4),
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });

    const outputValues = this.allocate('outputValues', {
      size: Math.max(outputCount * STATE_SIZE, 4),
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
    });

    // Transition history buffers (per spec 2.3 - computed on GPU)
    const previousState = this.allocate('previousState', {
      size: stateSize,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
    });

    const transitions = this.allocate('transitions', {
      size: stateSize, // One u32 per gate (encoded transition)
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
    });

    const transitionCount = this.allocate('transitionCount', {
      size: 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
    });

    // Clock info buffer for sequential capture (16 bytes: 2 u32s + 2 padding)
    const clockInfo = this.allocate('clockInfo', {
      size: 16,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });

    return {
      gateData,
      currentState,
      nextState,
      changeCount,
      inputValues,
      outputValues,
      previousState,
      transitions,
      transitionCount,
      clockInfo,
    };
  }

  allocate(name: string, descriptor: GPUBufferDescriptor): GPUBuffer {
    const existing = this.allocations.get(name);
    if (existing) {
      existing.buffer.destroy();
    }

    const buffer = this.ctx.createBuffer(descriptor);
    this.allocations.set(name, {
      buffer,
      size: descriptor.size,
      usage: descriptor.usage,
    });

    return buffer;
  }

  get(name: string): GPUBuffer | undefined {
    return this.allocations.get(name)?.buffer;
  }

  destroy(name: string): void {
    const allocation = this.allocations.get(name);
    if (allocation) {
      allocation.buffer.destroy();
      this.allocations.delete(name);
    }
  }

  destroyAll(): void {
    for (const allocation of this.allocations.values()) {
      allocation.buffer.destroy();
    }
    this.allocations.clear();
  }

  getTotalAllocatedSize(): number {
    let total = 0;
    for (const allocation of this.allocations.values()) {
      total += allocation.size;
    }
    return total;
  }
}
