// ABOUTME: Defines gate type enums, signal states, and constants for simulation.
// ABOUTME: Provides type-safe gate definitions matching GPU shader expectations.

export enum GateType {
  NOT = 0,
  AND = 1,
  OR = 2,
  NAND = 3,
  NOR = 4,
  XOR = 5,
  XNOR = 6,
  BUF = 7,
  DFF = 8,    // D flip-flop (rising edge)
  LATCH = 9,  // D latch (level sensitive)
  INPUT = 10,
  OUTPUT = 11,
  CONST0 = 12,
  CONST1 = 13,
  MUX = 14,   // Multiplexer (select + data inputs)
  TRI = 15,   // Tri-state buffer (data + enable)
}

export enum SignalState {
  LOW = 0,
  HIGH = 1,
  HIGH_Z = 2,
  UNKNOWN = 3,
}

export const GATE_TYPE_NAMES: Record<GateType, string> = {
  [GateType.NOT]: 'NOT',
  [GateType.AND]: 'AND',
  [GateType.OR]: 'OR',
  [GateType.NAND]: 'NAND',
  [GateType.NOR]: 'NOR',
  [GateType.XOR]: 'XOR',
  [GateType.XNOR]: 'XNOR',
  [GateType.BUF]: 'BUF',
  [GateType.DFF]: 'DFF',
  [GateType.LATCH]: 'LATCH',
  [GateType.INPUT]: 'INPUT',
  [GateType.OUTPUT]: 'OUTPUT',
  [GateType.CONST0]: 'CONST0',
  [GateType.CONST1]: 'CONST1',
  [GateType.MUX]: 'MUX',
  [GateType.TRI]: 'TRI',
};

export const MAX_GATE_INPUTS = 8;

export interface GateFlags {
  isSequential: boolean;  // DFF or LATCH
  isOutput: boolean;      // Marked as circuit output
  isObserved: boolean;    // Visualization focus
  hasFault: boolean;      // For fault simulation
}

export function encodeGateFlags(flags: GateFlags): number {
  let encoded = 0;
  if (flags.isSequential) encoded |= 1;
  if (flags.isOutput) encoded |= 2;
  if (flags.isObserved) encoded |= 4;
  if (flags.hasFault) encoded |= 8;
  return encoded;
}

export function decodeGateFlags(encoded: number): GateFlags {
  return {
    isSequential: (encoded & 1) !== 0,
    isOutput: (encoded & 2) !== 0,
    isObserved: (encoded & 4) !== 0,
    hasFault: (encoded & 8) !== 0,
  };
}

export interface GateDefinition {
  id: number;
  name: string;
  type: GateType;
  inputs: number[];    // Indices of input gates
  waveLevel: number;   // Logic depth for scheduling
  flags: GateFlags;
  position?: { x: number; y: number; z: number };
}

export function getGateInputCount(type: GateType): { min: number; max: number } {
  switch (type) {
    case GateType.NOT:
    case GateType.BUF:
      return { min: 1, max: 1 };
    case GateType.DFF:
    case GateType.LATCH:
      return { min: 2, max: 2 }; // data + clock/enable
    case GateType.TRI:
      return { min: 2, max: 2 }; // data + enable
    case GateType.MUX:
      return { min: 3, max: MAX_GATE_INPUTS }; // select + 2+ data inputs
    case GateType.INPUT:
    case GateType.CONST0:
    case GateType.CONST1:
      return { min: 0, max: 0 };
    case GateType.OUTPUT:
      return { min: 1, max: 1 };
    default:
      return { min: 2, max: MAX_GATE_INPUTS };
  }
}

export function isSequentialGate(type: GateType): boolean {
  return type === GateType.DFF || type === GateType.LATCH;
}
