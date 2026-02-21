// ABOUTME: Memory-efficient netlist using TypedArrays for large circuits.
// ABOUTME: Stores gate data in packed binary format, names generated on-demand.

import { GateType, GateFlags, decodeGateFlags, MAX_GATE_INPUTS } from './GateTypes';
import { Netlist, NetlistInput, NetlistOutput } from './Netlist';

/**
 * Compact representation of a gate-level netlist using TypedArrays.
 * Memory usage: ~40 bytes per gate vs ~350+ bytes for object-based storage.
 *
 * For a 5M gate design:
 *   - Object-based: ~1.75 GB + string overhead = 15+ GB with GC pressure
 *   - CompactNetlist: ~200 MB
 */
export class CompactNetlist {
  // Core gate data in TypedArrays
  private gateTypes: Uint8Array;      // GateType enum (1 byte each)
  private gateFlags: Uint8Array;      // Encoded flags (1 byte each)
  private waveLevels: Uint32Array;    // Wave level for scheduling
  private inputCounts: Uint8Array;    // Number of inputs per gate
  private inputIndices: Uint32Array;  // Flattened input array (MAX_GATE_INPUTS per gate)

  // Metadata
  private _gateCount: number;
  private _maxWaveLevel: number;

  // Named gates (inputs/outputs only - much smaller than all gates)
  readonly inputs: NetlistInput[];
  readonly outputs: NetlistOutput[];

  // For name lookup - only store hierarchy segments, not full names
  private hierarchyTree: HierarchyNode | null = null;
  private gateNameSegments: Map<number, string>;  // Only for gates that need names

  // Input/output name maps
  private inputNameMap: Map<string, number>;
  private outputNameMap: Map<string, number>;

  constructor(gateCount: number) {
    this._gateCount = gateCount;
    this._maxWaveLevel = 0;

    // Pre-allocate all arrays
    this.gateTypes = new Uint8Array(gateCount);
    this.gateFlags = new Uint8Array(gateCount);
    this.waveLevels = new Uint32Array(gateCount);
    this.inputCounts = new Uint8Array(gateCount);
    this.inputIndices = new Uint32Array(gateCount * MAX_GATE_INPUTS);

    // Initialize input indices to invalid
    this.inputIndices.fill(0xFFFFFFFF);

    this.inputs = [];
    this.outputs = [];
    this.gateNameSegments = new Map();
    this.inputNameMap = new Map();
    this.outputNameMap = new Map();
  }

  /**
   * Set gate data at a specific index.
   */
  setGate(
    id: number,
    type: GateType,
    inputs: number[],
    flags: number,
    waveLevel: number
  ): void {
    if (id < 0 || id >= this._gateCount) {
      throw new Error(`Gate ID ${id} out of range [0, ${this._gateCount})`);
    }

    this.gateTypes[id] = type;
    this.gateFlags[id] = flags;
    this.waveLevels[id] = waveLevel;
    this.inputCounts[id] = inputs.length;

    const baseIdx = id * MAX_GATE_INPUTS;
    for (let i = 0; i < inputs.length && i < MAX_GATE_INPUTS; i++) {
      this.inputIndices[baseIdx + i] = inputs[i]!;
    }

    if (waveLevel > this._maxWaveLevel) {
      this._maxWaveLevel = waveLevel;
    }
  }

  /**
   * Add a named input gate.
   */
  addInput(name: string, gateIndex: number, bitIndex?: number): void {
    this.inputs.push({ name, gateIndex, bitIndex });
    this.inputNameMap.set(name, gateIndex);
    this.gateNameSegments.set(gateIndex, name);
  }

  /**
   * Add a named output gate.
   */
  addOutput(name: string, gateIndex: number, bitIndex?: number): void {
    this.outputs.push({ name, gateIndex, bitIndex });
    this.outputNameMap.set(name, gateIndex);
    this.gateNameSegments.set(gateIndex, name);
  }

  /**
   * Store a name segment for a gate (only for named wires, not intermediates).
   */
  setGateName(gateId: number, name: string): void {
    this.gateNameSegments.set(gateId, name);
  }

  get gateCount(): number {
    return this._gateCount;
  }

  get maxWaveLevel(): number {
    return this._maxWaveLevel;
  }

  getGateCount(): number {
    return this._gateCount;
  }

  getInputCount(): number {
    return this.inputs.length;
  }

  getOutputCount(): number {
    return this.outputs.length;
  }

  getGateType(id: number): GateType {
    return this.gateTypes[id]!;
  }

  getGateFlags(id: number): GateFlags {
    return decodeGateFlags(this.gateFlags[id]!);
  }

  getGateWaveLevel(id: number): number {
    return this.waveLevels[id]!;
  }

  getGateInputs(id: number): number[] {
    const count = this.inputCounts[id]!;
    const baseIdx = id * MAX_GATE_INPUTS;
    const result: number[] = [];
    for (let i = 0; i < count; i++) {
      result.push(this.inputIndices[baseIdx + i]!);
    }
    return result;
  }

  getGateName(id: number): string {
    const name = this.gateNameSegments.get(id);
    if (name) return name;
    // For unnamed intermediate gates, generate a synthetic name
    return `_g${id}`;
  }

  getInputIndex(name: string): number | undefined {
    return this.inputNameMap.get(name);
  }

  getOutputIndex(name: string): number | undefined {
    return this.outputNameMap.get(name);
  }

  /**
   * Serialize gate data into a GPU-compatible buffer.
   * Same format as Netlist.serializeGateData() for compatibility.
   */
  serializeGateData(): ArrayBuffer {
    const GATE_SIZE = 48;
    const buffer = new ArrayBuffer(this._gateCount * GATE_SIZE);
    const view = new DataView(buffer);

    for (let i = 0; i < this._gateCount; i++) {
      const offset = i * GATE_SIZE;

      view.setUint32(offset + 0, this.gateTypes[i]!, true);
      view.setUint32(offset + 4, this.inputCounts[i]!, true);
      view.setUint32(offset + 8, this.waveLevels[i]!, true);
      view.setUint32(offset + 12, this.gateFlags[i]!, true);

      // Copy input indices
      const baseIdx = i * MAX_GATE_INPUTS;
      for (let j = 0; j < MAX_GATE_INPUTS; j++) {
        view.setUint32(offset + 16 + j * 4, this.inputIndices[baseIdx + j]!, true);
      }
    }

    return buffer;
  }

  /**
   * Create initial state buffer with all signals unknown.
   */
  createInitialState(): Uint32Array {
    const state = new Uint32Array(this._gateCount);
    state.fill(3); // SignalState.UNKNOWN

    // Set constant gates
    for (let i = 0; i < this._gateCount; i++) {
      const type = this.gateTypes[i];
      if (type === GateType.CONST0) {
        state[i] = 0; // SignalState.LOW
      } else if (type === GateType.CONST1) {
        state[i] = 1; // SignalState.HIGH
      }
    }

    return state;
  }

  /**
   * Convert to standard Netlist for compatibility.
   * Note: This recreates all the object overhead, so only use when needed.
   */
  toNetlist(): Netlist {
    const gates = [];

    for (let i = 0; i < this._gateCount; i++) {
      gates.push({
        id: i,
        name: this.getGateName(i),
        type: this.gateTypes[i]! as GateType,
        inputs: this.getGateInputs(i),
        waveLevel: this.waveLevels[i]!,
        flags: this.getGateFlags(i),
      });
    }

    return new Netlist(gates, this.inputs, this.outputs);
  }

  /**
   * Get memory usage estimate in bytes.
   */
  getMemoryUsage(): number {
    return (
      this.gateTypes.byteLength +
      this.gateFlags.byteLength +
      this.waveLevels.byteLength +
      this.inputCounts.byteLength +
      this.inputIndices.byteLength +
      this.gateNameSegments.size * 50  // Rough estimate for named gates
    );
  }
}

/**
 * Node in hierarchy tree for reconstructing gate names.
 */
interface HierarchyNode {
  name: string;
  parent: HierarchyNode | null;
  children: Map<string, HierarchyNode>;
  gateIdBase?: number;
  gateCount?: number;
}
