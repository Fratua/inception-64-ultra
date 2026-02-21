// ABOUTME: Represents a flattened circuit netlist ready for GPU simulation.
// ABOUTME: Provides methods for gate lookup, connectivity queries, and GPU buffer serialization.

import {
  GateDefinition,
  GateType,
  SignalState,
  encodeGateFlags,
  MAX_GATE_INPUTS,
} from './GateTypes';

export interface NetlistInput {
  name: string;
  gateIndex: number;
  bitIndex?: number;
}

export interface NetlistOutput {
  name: string;
  gateIndex: number;
  bitIndex?: number;
}

export class Netlist {
  readonly gates: GateDefinition[];
  readonly inputs: NetlistInput[];
  readonly outputs: NetlistOutput[];
  readonly maxWaveLevel: number;

  private gateNameMap: Map<string, number>;
  private inputNameMap: Map<string, number>;
  private outputNameMap: Map<string, number>;

  constructor(
    gates: GateDefinition[],
    inputs: NetlistInput[],
    outputs: NetlistOutput[]
  ) {
    this.gates = gates;
    this.inputs = inputs;
    this.outputs = outputs;

    this.gateNameMap = new Map();
    for (const gate of gates) {
      this.gateNameMap.set(gate.name, gate.id);
    }

    this.inputNameMap = new Map();
    for (const input of inputs) {
      this.inputNameMap.set(input.name, input.gateIndex);
    }

    this.outputNameMap = new Map();
    for (const output of outputs) {
      this.outputNameMap.set(output.name, output.gateIndex);
    }

    this.maxWaveLevel = this.calculateMaxWaveLevel();
  }

  private calculateMaxWaveLevel(): number {
    let max = 0;
    for (const gate of this.gates) {
      if (gate.waveLevel > max) {
        max = gate.waveLevel;
      }
    }
    return max;
  }

  getGateByName(name: string): GateDefinition | undefined {
    const index = this.gateNameMap.get(name);
    return index !== undefined ? this.gates[index] : undefined;
  }

  getGateById(id: number): GateDefinition | undefined {
    return this.gates[id];
  }

  getInputIndex(name: string): number | undefined {
    return this.inputNameMap.get(name);
  }

  getOutputIndex(name: string): number | undefined {
    return this.outputNameMap.get(name);
  }

  getGateCount(): number {
    return this.gates.length;
  }

  getInputCount(): number {
    return this.inputs.length;
  }

  getOutputCount(): number {
    return this.outputs.length;
  }

  /**
   * Get all gates in the netlist.
   */
  getGates(): GateDefinition[] {
    return this.gates;
  }

  /**
   * Serialize gate data into a GPU-compatible buffer.
   * Layout per gate (48 bytes total):
   *   - gateType: u32 (4 bytes)
   *   - inputCount: u32 (4 bytes)
   *   - waveLevel: u32 (4 bytes)
   *   - flags: u32 (4 bytes)
   *   - inputs[8]: u32[8] (32 bytes)
   */
  serializeGateData(): ArrayBuffer {
    const GATE_SIZE = 48;
    const buffer = new ArrayBuffer(this.gates.length * GATE_SIZE);
    const view = new DataView(buffer);

    for (let i = 0; i < this.gates.length; i++) {
      const gate = this.gates[i]!;
      const offset = i * GATE_SIZE;

      view.setUint32(offset + 0, gate.type, true);        // gateType
      view.setUint32(offset + 4, gate.inputs.length, true); // inputCount
      view.setUint32(offset + 8, gate.waveLevel, true);   // waveLevel
      view.setUint32(offset + 12, encodeGateFlags(gate.flags), true); // flags

      // Write input indices (pad with 0xFFFFFFFF for unused)
      for (let j = 0; j < MAX_GATE_INPUTS; j++) {
        const inputIdx = j < gate.inputs.length ? gate.inputs[j]! : 0xFFFFFFFF;
        view.setUint32(offset + 16 + j * 4, inputIdx, true);
      }
    }

    return buffer;
  }

  /**
   * Create initial state buffer with all signals unknown.
   */
  createInitialState(): Uint32Array {
    const state = new Uint32Array(this.gates.length);
    state.fill(SignalState.UNKNOWN);

    // Set constant gates
    for (const gate of this.gates) {
      if (gate.type === GateType.CONST0) {
        state[gate.id] = SignalState.LOW;
      } else if (gate.type === GateType.CONST1) {
        state[gate.id] = SignalState.HIGH;
      }
    }

    return state;
  }

  /**
   * Get all gates that read from the given gate.
   */
  getFanout(gateId: number): number[] {
    const fanout: number[] = [];
    for (const gate of this.gates) {
      if (gate.inputs.includes(gateId)) {
        fanout.push(gate.id);
      }
    }
    return fanout;
  }

  /**
   * Get all gates at a specific wave level.
   */
  getGatesAtWaveLevel(level: number): GateDefinition[] {
    return this.gates.filter((g) => g.waveLevel === level);
  }

  /**
   * Get all gates whose names start with the given prefix.
   * Used for hierarchy navigation.
   */
  getGatesByPrefix(prefix: string): GateDefinition[] {
    const normalizedPrefix = prefix.endsWith('.') ? prefix : prefix + '.';
    return this.gates.filter((g) =>
      g.name === prefix || g.name.startsWith(normalizedPrefix)
    );
  }

  /**
   * Get unique hierarchy paths from gate names.
   * Returns a set of all unique parent paths.
   */
  getHierarchyPaths(): Set<string> {
    const paths = new Set<string>();

    for (const gate of this.gates) {
      const parts = gate.name.split('.');
      let currentPath = '';

      for (let i = 0; i < parts.length - 1; i++) {
        currentPath = currentPath ? `${currentPath}.${parts[i]}` : parts[i]!;
        paths.add(currentPath);
      }
    }

    return paths;
  }

  /**
   * Get the input cone for a gate (all gates that transitively feed into it).
   */
  getInputCone(gateId: number, maxDepth: number = 100): Set<number> {
    const cone = new Set<number>();
    const queue: number[] = [gateId];
    let depth = 0;

    while (queue.length > 0 && depth < maxDepth) {
      const levelSize = queue.length;

      for (let i = 0; i < levelSize; i++) {
        const currentId = queue.shift()!;
        const gate = this.gates[currentId];

        if (!gate) continue;

        for (const inputId of gate.inputs) {
          if (!cone.has(inputId)) {
            cone.add(inputId);
            queue.push(inputId);
          }
        }
      }

      depth++;
    }

    return cone;
  }

  /**
   * Get the output cone for a gate (all gates that transitively depend on it).
   */
  getOutputCone(gateId: number, maxDepth: number = 100): Set<number> {
    const cone = new Set<number>();
    const queue: number[] = [gateId];
    let depth = 0;

    while (queue.length > 0 && depth < maxDepth) {
      const levelSize = queue.length;

      for (let i = 0; i < levelSize; i++) {
        const currentId = queue.shift()!;
        const fanout = this.getFanout(currentId);

        for (const outputId of fanout) {
          if (!cone.has(outputId)) {
            cone.add(outputId);
            queue.push(outputId);
          }
        }
      }

      depth++;
    }

    return cone;
  }
}
