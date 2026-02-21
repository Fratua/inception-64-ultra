// ABOUTME: Computes wave-based scheduling for gate evaluation order.
// ABOUTME: Topologically sorts gates by logic depth for parallel GPU dispatch.

import { GateDefinition, GateType, isSequentialGate } from './GateTypes';
import { Netlist } from './Netlist';

export interface WaveSchedule {
  waveCount: number;
  flattenedGates: Uint32Array;  // Gate indices grouped by wave
  waveOffsets: Uint32Array;     // Start offset of each wave in flattenedGates
  waveCounts: Uint32Array;      // Number of gates in each wave
}

export class WaveScheduler {
  /**
   * Compute wave levels for all gates based on their dependencies.
   * Wave level = max(input wave levels) + 1 for combinational gates.
   * Sequential gates (DFF, LATCH) reset wave level to 0 for their outputs.
   */
  static computeWaveLevels(gates: GateDefinition[]): Map<number, number> {
    const waveLevels = new Map<number, number>();
    const visited = new Set<number>();
    const visiting = new Set<number>();

    const computeLevel = (gateId: number): number => {
      if (waveLevels.has(gateId)) {
        return waveLevels.get(gateId)!;
      }

      const gate = gates[gateId];
      if (!gate) {
        throw new Error(`Gate ${gateId} not found`);
      }

      // Input gates and constants have wave level 0
      if (gate.type === GateType.INPUT || gate.type === GateType.CONST0 || gate.type === GateType.CONST1) {
        waveLevels.set(gateId, 0);
        return 0;
      }

      // Detect cycles
      if (visiting.has(gateId)) {
        // Combinational loop detected - this is an error condition
        // but we handle it gracefully by assigning current level
        console.warn(`Combinational loop detected at gate ${gateId}`);
        return 0;
      }

      visiting.add(gateId);

      let maxInputLevel = -1;
      for (const inputId of gate.inputs) {
        const inputGate = gates[inputId];
        if (!inputGate) continue;

        // Sequential elements break timing paths
        if (isSequentialGate(inputGate.type)) {
          // Output of sequential element is always level 0
          maxInputLevel = Math.max(maxInputLevel, 0);
        } else {
          const inputLevel = computeLevel(inputId);
          maxInputLevel = Math.max(maxInputLevel, inputLevel);
        }
      }

      visiting.delete(gateId);
      visited.add(gateId);

      const level = maxInputLevel + 1;
      waveLevels.set(gateId, level);
      return level;
    };

    // Compute levels for all gates
    for (let i = 0; i < gates.length; i++) {
      computeLevel(i);
    }

    return waveLevels;
  }

  /**
   * Apply computed wave levels back to gate definitions.
   */
  static applyWaveLevels(gates: GateDefinition[], waveLevels: Map<number, number>): void {
    for (const gate of gates) {
      const level = waveLevels.get(gate.id);
      if (level !== undefined) {
        gate.waveLevel = level;
      }
    }
  }

  /**
   * Create a wave schedule for GPU dispatch.
   * Gates are grouped by wave level for parallel evaluation.
   */
  static createSchedule(netlist: Netlist): WaveSchedule {
    const waveCount = netlist.maxWaveLevel + 1;
    const waveCounts = new Uint32Array(waveCount);
    const waveOffsets = new Uint32Array(waveCount);

    // Count gates per wave
    for (const gate of netlist.gates) {
      waveCounts[gate.waveLevel]!++;
    }

    // Compute offsets (prefix sum)
    let offset = 0;
    for (let w = 0; w < waveCount; w++) {
      waveOffsets[w] = offset;
      offset += waveCounts[w]!;
    }

    // Create flattened array of gate indices
    const flattenedGates = new Uint32Array(netlist.gates.length);
    const wavePositions = new Uint32Array(waveCount);

    for (const gate of netlist.gates) {
      const waveOffset = waveOffsets[gate.waveLevel]!;
      const posInWave = wavePositions[gate.waveLevel]!;
      flattenedGates[waveOffset + posInWave] = gate.id;
      wavePositions[gate.waveLevel]!++;
    }

    return {
      waveCount,
      flattenedGates,
      waveOffsets,
      waveCounts,
    };
  }

  /**
   * Get iteration count for a specific wave.
   */
  static getWaveWorkgroups(schedule: WaveSchedule, waveIndex: number, workgroupSize: number): number {
    const count = schedule.waveCounts[waveIndex];
    if (count === undefined) return 0;
    return Math.ceil(count / workgroupSize);
  }
}
