// ABOUTME: Manages CPU-GPU state synchronization for simulation results.
// ABOUTME: Handles input value injection and output value extraction.

import { WebGPUContext } from '../gpu/WebGPUContext';
import { SimulationBuffers } from '../gpu/BufferManager';
import { SignalState } from './GateTypes';
import { Netlist } from './Netlist';

export class StateManager {
  private ctx: WebGPUContext;
  private buffers: SimulationBuffers;
  private netlist: Netlist;

  constructor(ctx: WebGPUContext, buffers: SimulationBuffers, netlist: Netlist) {
    this.ctx = ctx;
    this.buffers = buffers;
    this.netlist = netlist;
  }

  /**
   * Set input values from a map of input names to signal states.
   */
  setInputs(inputValues: Map<string, SignalState>): void {
    const inputArray = new Uint32Array(this.netlist.inputs.length);

    for (let i = 0; i < this.netlist.inputs.length; i++) {
      const input = this.netlist.inputs[i]!;
      const value = inputValues.get(input.name);
      inputArray[i] = value ?? SignalState.UNKNOWN;
    }

    this.ctx.writeBuffer(this.buffers.inputValues, inputArray);
  }

  /**
   * Set input values from a 64-bit number (for vector inputs like a[63:0]).
   */
  setInputVector(baseName: string, value: bigint, bitWidth: number): void {
    const state = new Uint32Array(bitWidth);
    for (let i = 0; i < bitWidth; i++) {
      state[i] = (value >> BigInt(i)) & 1n ? SignalState.HIGH : SignalState.LOW;
    }

    // Find inputs matching baseName[i] pattern
    for (let i = 0; i < bitWidth; i++) {
      const name = `${baseName}[${i}]`;
      const inputInfo = this.netlist.inputs.find((inp) => inp.name === name);
      if (inputInfo) {
        // Write directly to the gate's state in currentState buffer
        const gateIndex = inputInfo.gateIndex;
        const singleValue = new Uint32Array([state[i]!]);
        this.ctx.writeBuffer(
          this.buffers.currentState,
          singleValue,
          gateIndex * 4
        );
      }
    }
  }

  /**
   * Set a single input by name.
   */
  setInput(name: string, value: SignalState): void {
    const inputInfo = this.netlist.inputs.find((inp) => inp.name === name);
    if (!inputInfo) {
      throw new Error(`Input '${name}' not found`);
    }

    const singleValue = new Uint32Array([value]);
    this.ctx.writeBuffer(
      this.buffers.currentState,
      singleValue,
      inputInfo.gateIndex * 4
    );
  }

  /**
   * Read all output values.
   */
  async getOutputs(): Promise<Map<string, SignalState>> {
    const stateData = await this.ctx.readBuffer(this.buffers.currentState);
    const stateArray = new Uint32Array(stateData);

    const outputs = new Map<string, SignalState>();
    for (const output of this.netlist.outputs) {
      outputs.set(output.name, stateArray[output.gateIndex] as SignalState);
    }

    return outputs;
  }

  /**
   * Read output values as a 64-bit number.
   */
  async getOutputVector(baseName: string, bitWidth: number): Promise<bigint> {
    const stateData = await this.ctx.readBuffer(this.buffers.currentState);
    const stateArray = new Uint32Array(stateData);

    let result = 0n;
    for (let i = 0; i < bitWidth; i++) {
      const name = `${baseName}[${i}]`;
      const outputInfo = this.netlist.outputs.find((out) => out.name === name);
      if (outputInfo && stateArray[outputInfo.gateIndex] === SignalState.HIGH) {
        result |= 1n << BigInt(i);
      }
    }

    return result;
  }

  /**
   * Read a single output by name.
   */
  async getOutput(name: string): Promise<SignalState> {
    const outputInfo = this.netlist.outputs.find((out) => out.name === name);
    if (!outputInfo) {
      throw new Error(`Output '${name}' not found`);
    }

    const stateData = await this.ctx.readBuffer(
      this.buffers.currentState,
      outputInfo.gateIndex * 4,
      4
    );
    return new Uint32Array(stateData)[0] as SignalState;
  }

  /**
   * Read the entire state array for visualization.
   */
  async getAllStates(): Promise<Uint32Array> {
    const data = await this.ctx.readBuffer(this.buffers.currentState);
    return new Uint32Array(data);
  }

  /**
   * Initialize state buffer with netlist initial values.
   */
  initializeState(): void {
    const initialState = this.netlist.createInitialState();
    // Cast to ArrayBuffer for WebGPU compatibility
    this.ctx.writeBuffer(this.buffers.currentState, initialState.buffer as ArrayBuffer);
    this.ctx.writeBuffer(this.buffers.nextState, initialState.buffer as ArrayBuffer);
  }

  /**
   * Reset change counter for settling detection.
   */
  resetChangeCount(): void {
    const zero = new Uint32Array([0]);
    this.ctx.writeBuffer(this.buffers.changeCount, zero);
  }

  /**
   * Read the change count (number of signals that changed in last iteration).
   */
  async getChangeCount(): Promise<number> {
    const data = await this.ctx.readBuffer(this.buffers.changeCount);
    return new Uint32Array(data)[0]!;
  }

  /**
   * Set a wide input bus from bytes (for DRAM data, etc.).
   * Writes bitWidth bits starting from baseName[0].
   */
  setInputBusBytes(baseName: string, data: Uint8Array, bitWidth: number): void {
    for (let byteIdx = 0; byteIdx < Math.min(data.length, bitWidth / 8); byteIdx++) {
      const byteValue = data[byteIdx]!;
      for (let bitIdx = 0; bitIdx < 8; bitIdx++) {
        const signalName = `${baseName}[${byteIdx * 8 + bitIdx}]`;
        const bitValue = (byteValue >> bitIdx) & 1;
        const inputInfo = this.netlist.inputs.find((inp) => inp.name === signalName);
        if (inputInfo) {
          const singleValue = new Uint32Array([bitValue ? SignalState.HIGH : SignalState.LOW]);
          this.ctx.writeBuffer(
            this.buffers.currentState,
            singleValue,
            inputInfo.gateIndex * 4
          );
        }
      }
    }
  }

  /**
   * Read a wide output bus as bytes.
   */
  async getOutputBusBytes(baseName: string, bitWidth: number): Promise<Uint8Array> {
    const stateData = await this.ctx.readBuffer(this.buffers.currentState);
    const stateArray = new Uint32Array(stateData);
    const bytes = new Uint8Array(bitWidth / 8);

    for (let byteIdx = 0; byteIdx < bytes.length; byteIdx++) {
      let byteValue = 0;
      for (let bitIdx = 0; bitIdx < 8; bitIdx++) {
        const signalName = `${baseName}[${byteIdx * 8 + bitIdx}]`;
        const outputInfo = this.netlist.outputs.find((out) => out.name === signalName);
        if (outputInfo && stateArray[outputInfo.gateIndex] === SignalState.HIGH) {
          byteValue |= 1 << bitIdx;
        }
      }
      bytes[byteIdx] = byteValue;
    }

    return bytes;
  }

  /**
   * Read a gate's state by its gate index.
   */
  async getGateState(gateIndex: number): Promise<SignalState> {
    const stateData = await this.ctx.readBuffer(
      this.buffers.currentState,
      gateIndex * 4,
      4
    );
    return new Uint32Array(stateData)[0] as SignalState;
  }

  /**
   * Set a gate's state by its gate index.
   */
  setGateState(gateIndex: number, value: SignalState): void {
    const singleValue = new Uint32Array([value]);
    this.ctx.writeBuffer(
      this.buffers.currentState,
      singleValue,
      gateIndex * 4
    );
  }

  /**
   * Find a signal by name pattern (supports wildcards).
   * Returns gate indices matching the pattern.
   */
  findSignals(pattern: string): number[] {
    const regex = new RegExp('^' + pattern.replace(/\*/g, '.*').replace(/\?/g, '.') + '$');
    const matches: number[] = [];

    // Search inputs
    for (const input of this.netlist.inputs) {
      if (regex.test(input.name)) {
        matches.push(input.gateIndex);
      }
    }

    // Search outputs
    for (const output of this.netlist.outputs) {
      if (regex.test(output.name) && !matches.includes(output.gateIndex)) {
        matches.push(output.gateIndex);
      }
    }

    // Search all gates
    for (const gate of this.netlist.getGates()) {
      if (regex.test(gate.name) && !matches.includes(gate.id)) {
        matches.push(gate.id);
      }
    }

    return matches;
  }

  /**
   * Read multiple signal states at once.
   */
  async getSignalStates(gateIndices: number[]): Promise<Map<number, SignalState>> {
    const stateData = await this.ctx.readBuffer(this.buffers.currentState);
    const stateArray = new Uint32Array(stateData);
    const result = new Map<number, SignalState>();

    for (const idx of gateIndices) {
      if (idx >= 0 && idx < stateArray.length) {
        result.set(idx, stateArray[idx] as SignalState);
      }
    }

    return result;
  }

  /**
   * Get the netlist for signal name lookups.
   */
  getNetlist(): Netlist {
    return this.netlist;
  }
}
