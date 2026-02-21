// ABOUTME: CPU-based gate simulator for testing without WebGPU.
// ABOUTME: Provides wave-based evaluation for unit tests of flattened circuits.

import { Netlist } from '../../src/core/simulation/Netlist';
import { GateType, SignalState } from '../../src/core/simulation/GateTypes';

/**
 * CPU-based gate simulator for testing.
 * Evaluates gates level by level (wave-based) without GPU acceleration.
 */
export class CPUSimulator {
  private netlist: Netlist;
  private state: Uint32Array;
  private nextState: Uint32Array;
  private clockHigh: boolean = false;

  constructor(netlist: Netlist) {
    this.netlist = netlist;
    this.state = netlist.createInitialState();
    this.nextState = new Uint32Array(this.state.length);
    this.nextState.set(this.state);
  }

  /**
   * Set an input signal by name.
   */
  setInput(name: string, value: SignalState): void {
    const index = this.netlist.getInputIndex(name);
    if (index === undefined) {
      throw new Error(`Unknown input: ${name}`);
    }
    this.state[index] = value;
    this.nextState[index] = value;
  }

  /**
   * Set a vector input (multiple bits).
   */
  setInputVector(baseName: string, value: bigint, width: number): void {
    for (let i = 0; i < width; i++) {
      const bitName = `${baseName}[${i}]`;
      const bitValue = (value >> BigInt(i)) & 1n;
      try {
        this.setInput(bitName, bitValue === 1n ? SignalState.HIGH : SignalState.LOW);
      } catch {
        // Try without brackets
        const altName = `${baseName}_${i}`;
        try {
          this.setInput(altName, bitValue === 1n ? SignalState.HIGH : SignalState.LOW);
        } catch {
          // Skip if not found - may be a partial vector
        }
      }
    }
  }

  /**
   * Get an output signal by name.
   */
  getOutput(name: string): SignalState {
    const index = this.netlist.getOutputIndex(name);
    if (index === undefined) {
      throw new Error(`Unknown output: ${name}`);
    }
    return this.state[index] as SignalState;
  }

  /**
   * Get a vector output (multiple bits).
   */
  getOutputVector(baseName: string, width: number): bigint {
    let result = 0n;
    for (let i = 0; i < width; i++) {
      const bitName = `${baseName}[${i}]`;
      let value: SignalState;
      try {
        value = this.getOutput(bitName);
      } catch {
        // Try without brackets
        const altName = `${baseName}_${i}`;
        try {
          value = this.getOutput(altName);
        } catch {
          value = SignalState.UNKNOWN;
        }
      }
      if (value === SignalState.HIGH) {
        result |= 1n << BigInt(i);
      }
    }
    return result;
  }

  /**
   * Get the state of a gate by ID.
   */
  getGateState(gateId: number): SignalState {
    return this.state[gateId] as SignalState;
  }

  /**
   * Evaluate a single gate.
   */
  private evaluateGate(gateId: number): SignalState {
    const gate = this.netlist.gates[gateId];
    if (!gate) return SignalState.UNKNOWN;

    const inputValues = gate.inputs.map((id) => this.state[id] as SignalState);

    switch (gate.type) {
      case GateType.INPUT:
        // INPUT gates retain their set value - don't overwrite
        return this.state[gateId] as SignalState;
      case GateType.CONST0:
        return SignalState.LOW;
      case GateType.CONST1:
        return SignalState.HIGH;

      case GateType.BUF:
      case GateType.OUTPUT:
        return inputValues[0] ?? SignalState.UNKNOWN;

      case GateType.NOT:
        return this.invertSignal(inputValues[0] ?? SignalState.UNKNOWN);

      case GateType.AND:
        return this.andSignals(inputValues);

      case GateType.OR:
        return this.orSignals(inputValues);

      case GateType.NAND:
        return this.invertSignal(this.andSignals(inputValues));

      case GateType.NOR:
        return this.invertSignal(this.orSignals(inputValues));

      case GateType.XOR:
        return this.xorSignals(inputValues);

      case GateType.XNOR:
        return this.invertSignal(this.xorSignals(inputValues));

      case GateType.DFF:
        // DFF: input[0] = data, input[1] = clock
        // Capture on rising edge (handled in step())
        return this.state[gateId] as SignalState;

      case GateType.LATCH:
        // LATCH: input[0] = data, input[1] = enable
        // Transparent when enable is high
        if (inputValues[1] === SignalState.HIGH) {
          return inputValues[0] ?? SignalState.UNKNOWN;
        }
        return this.state[gateId] as SignalState;

      case GateType.MUX:
        // MUX: input[0] = select, input[1...] = data
        if (inputValues.length < 3) return SignalState.UNKNOWN;
        const select = inputValues[0] === SignalState.HIGH ? 1 : 0;
        return inputValues[1 + select] ?? SignalState.UNKNOWN;

      case GateType.TRI:
        // TRI: input[0] = data, input[1] = enable
        if (inputValues[1] === SignalState.HIGH) {
          return inputValues[0] ?? SignalState.UNKNOWN;
        }
        return SignalState.HIGH_Z;

      default:
        return SignalState.UNKNOWN;
    }
  }

  private invertSignal(signal: SignalState): SignalState {
    if (signal === SignalState.LOW) return SignalState.HIGH;
    if (signal === SignalState.HIGH) return SignalState.LOW;
    return SignalState.UNKNOWN;
  }

  private andSignals(signals: SignalState[]): SignalState {
    let hasUnknown = false;
    for (const s of signals) {
      if (s === SignalState.LOW) return SignalState.LOW;
      if (s === SignalState.UNKNOWN || s === SignalState.HIGH_Z) hasUnknown = true;
    }
    return hasUnknown ? SignalState.UNKNOWN : SignalState.HIGH;
  }

  private orSignals(signals: SignalState[]): SignalState {
    let hasUnknown = false;
    for (const s of signals) {
      if (s === SignalState.HIGH) return SignalState.HIGH;
      if (s === SignalState.UNKNOWN || s === SignalState.HIGH_Z) hasUnknown = true;
    }
    return hasUnknown ? SignalState.UNKNOWN : SignalState.LOW;
  }

  private xorSignals(signals: SignalState[]): SignalState {
    let count = 0;
    for (const s of signals) {
      if (s === SignalState.UNKNOWN || s === SignalState.HIGH_Z) return SignalState.UNKNOWN;
      if (s === SignalState.HIGH) count++;
    }
    return count % 2 === 1 ? SignalState.HIGH : SignalState.LOW;
  }

  /**
   * Run one simulation step (settling + clock edge).
   * Returns the number of settling iterations.
   */
  step(maxIterations: number = 1000): number {
    let iterations = 0;
    let changed = true;

    // Settling loop
    while (changed && iterations < maxIterations) {
      changed = false;
      iterations++;

      // Evaluate all gates level by level
      for (let level = 0; level <= this.netlist.maxWaveLevel; level++) {
        const gates = this.netlist.getGatesAtWaveLevel(level);
        for (const gate of gates) {
          // Skip sequential elements during settling
          if (gate.type === GateType.DFF) continue;

          const newValue = this.evaluateGate(gate.id);
          if (newValue !== this.nextState[gate.id]) {
            this.nextState[gate.id] = newValue;
            changed = true;
          }
        }
      }

      // Copy next state to current state
      this.state.set(this.nextState);
    }

    // Toggle clock
    const wasLow = !this.clockHigh;
    this.clockHigh = !this.clockHigh;

    // Capture DFFs on rising edge
    if (wasLow && this.clockHigh) {
      for (const gate of this.netlist.gates) {
        if (gate.type === GateType.DFF) {
          const dataInput = gate.inputs[0];
          if (dataInput !== undefined) {
            this.state[gate.id] = this.state[dataInput]!;
            this.nextState[gate.id] = this.state[dataInput]!;
          }
        }
      }

      // Re-settle after DFF capture
      changed = true;
      while (changed && iterations < maxIterations) {
        changed = false;
        iterations++;

        for (let level = 0; level <= this.netlist.maxWaveLevel; level++) {
          const gates = this.netlist.getGatesAtWaveLevel(level);
          for (const gate of gates) {
            if (gate.type === GateType.DFF) continue;

            const newValue = this.evaluateGate(gate.id);
            if (newValue !== this.nextState[gate.id]) {
              this.nextState[gate.id] = newValue;
              changed = true;
            }
          }
        }

        this.state.set(this.nextState);
      }
    }

    return iterations;
  }

  /**
   * Run combinational simulation without clock (just settle).
   */
  settle(maxIterations: number = 1000): number {
    let iterations = 0;
    let changed = true;

    while (changed && iterations < maxIterations) {
      changed = false;
      iterations++;

      for (let level = 0; level <= this.netlist.maxWaveLevel; level++) {
        const gates = this.netlist.getGatesAtWaveLevel(level);
        for (const gate of gates) {
          if (gate.type === GateType.DFF) continue;

          const newValue = this.evaluateGate(gate.id);
          if (newValue !== this.nextState[gate.id]) {
            this.nextState[gate.id] = newValue;
            changed = true;
          }
        }
      }

      this.state.set(this.nextState);
    }

    return iterations;
  }

  /**
   * Reset simulation state.
   */
  reset(): void {
    this.state = this.netlist.createInitialState();
    this.nextState = new Uint32Array(this.state.length);
    this.nextState.set(this.state);
    this.clockHigh = false;
  }

  /**
   * Get gate count.
   */
  getGateCount(): number {
    return this.netlist.getGateCount();
  }

  /**
   * Get the netlist.
   */
  getNetlist(): Netlist {
    return this.netlist;
  }
}
