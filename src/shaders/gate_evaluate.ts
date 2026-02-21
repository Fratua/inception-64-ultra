// ABOUTME: WGSL compute shader for parallel gate evaluation.
// ABOUTME: Evaluates gate outputs based on type and input states.

export const GATE_EVALUATE_SHADER = /* wgsl */ `
// Gate types (must match GateType enum in TypeScript)
const GATE_NOT: u32 = 0u;
const GATE_AND: u32 = 1u;
const GATE_OR: u32 = 2u;
const GATE_NAND: u32 = 3u;
const GATE_NOR: u32 = 4u;
const GATE_XOR: u32 = 5u;
const GATE_XNOR: u32 = 6u;
const GATE_BUF: u32 = 7u;
const GATE_DFF: u32 = 8u;
const GATE_LATCH: u32 = 9u;
const GATE_INPUT: u32 = 10u;
const GATE_OUTPUT: u32 = 11u;
const GATE_CONST0: u32 = 12u;
const GATE_CONST1: u32 = 13u;
const GATE_MUX: u32 = 14u;
const GATE_TRI: u32 = 15u;

// Signal states
const SIGNAL_LOW: u32 = 0u;
const SIGNAL_HIGH: u32 = 1u;
const SIGNAL_HIGH_Z: u32 = 2u;
const SIGNAL_UNKNOWN: u32 = 3u;

const INVALID_INPUT: u32 = 0xFFFFFFFFu;

// Gate data structure (48 bytes per gate)
struct GateData {
  gateType: u32,
  inputCount: u32,
  waveLevel: u32,
  flags: u32,
  inputs: array<u32, 8>,
}

@group(0) @binding(0) var<storage, read> gateData: array<GateData>;
@group(0) @binding(1) var<storage, read> currentState: array<u32>;
@group(0) @binding(2) var<storage, read_write> nextState: array<u32>;
@group(0) @binding(3) var<storage, read_write> changeCount: atomic<u32>;

fn evaluateNot(input0: u32) -> u32 {
  if (input0 == SIGNAL_LOW) { return SIGNAL_HIGH; }
  if (input0 == SIGNAL_HIGH) { return SIGNAL_LOW; }
  return SIGNAL_UNKNOWN;
}

fn evaluateAnd(gate: GateData) -> u32 {
  var result: u32 = SIGNAL_HIGH;
  var hasUnknown: bool = false;

  for (var i: u32 = 0u; i < gate.inputCount; i++) {
    let inputIdx = gate.inputs[i];
    if (inputIdx == INVALID_INPUT) { continue; }

    let inputVal = currentState[inputIdx];
    if (inputVal == SIGNAL_LOW) { return SIGNAL_LOW; }
    if (inputVal == SIGNAL_UNKNOWN || inputVal == SIGNAL_HIGH_Z) { hasUnknown = true; }
  }

  if (hasUnknown) { return SIGNAL_UNKNOWN; }
  return result;
}

fn evaluateOr(gate: GateData) -> u32 {
  var result: u32 = SIGNAL_LOW;
  var hasUnknown: bool = false;

  for (var i: u32 = 0u; i < gate.inputCount; i++) {
    let inputIdx = gate.inputs[i];
    if (inputIdx == INVALID_INPUT) { continue; }

    let inputVal = currentState[inputIdx];
    if (inputVal == SIGNAL_HIGH) { return SIGNAL_HIGH; }
    if (inputVal == SIGNAL_UNKNOWN || inputVal == SIGNAL_HIGH_Z) { hasUnknown = true; }
  }

  if (hasUnknown) { return SIGNAL_UNKNOWN; }
  return result;
}

fn evaluateXor(gate: GateData) -> u32 {
  var result: u32 = SIGNAL_LOW;

  for (var i: u32 = 0u; i < gate.inputCount; i++) {
    let inputIdx = gate.inputs[i];
    if (inputIdx == INVALID_INPUT) { continue; }

    let inputVal = currentState[inputIdx];
    if (inputVal == SIGNAL_UNKNOWN || inputVal == SIGNAL_HIGH_Z) { return SIGNAL_UNKNOWN; }

    if (inputVal == SIGNAL_HIGH) {
      if (result == SIGNAL_LOW) { result = SIGNAL_HIGH; }
      else { result = SIGNAL_LOW; }
    }
  }

  return result;
}

// MUX: inputs[0] = select, inputs[1..n] = data inputs
// For 2:1 MUX: if select=0 output data0, if select=1 output data1
// For larger MUXes: select is treated as binary index into data inputs
fn evaluateMux(gate: GateData) -> u32 {
  if (gate.inputCount < 3u) { return SIGNAL_UNKNOWN; }

  let selectIdx = gate.inputs[0];
  if (selectIdx == INVALID_INPUT) { return SIGNAL_UNKNOWN; }

  let selectVal = currentState[selectIdx];

  // If select is unknown or high-Z, output is unknown
  if (selectVal == SIGNAL_UNKNOWN || selectVal == SIGNAL_HIGH_Z) { return SIGNAL_UNKNOWN; }

  // For simple 2:1 MUX: select chooses between input[1] and input[2]
  var dataIndex: u32 = 1u;
  if (selectVal == SIGNAL_HIGH) {
    dataIndex = 2u;
  }

  if (dataIndex >= gate.inputCount) { return SIGNAL_UNKNOWN; }

  let dataInputIdx = gate.inputs[dataIndex];
  if (dataInputIdx == INVALID_INPUT) { return SIGNAL_UNKNOWN; }

  return currentState[dataInputIdx];
}

// TRI-state buffer: inputs[0] = data, inputs[1] = enable
// When enable=HIGH, output = data; when enable=LOW, output = HIGH_Z
fn evaluateTri(gate: GateData) -> u32 {
  if (gate.inputCount < 2u) { return SIGNAL_UNKNOWN; }

  let dataIdx = gate.inputs[0];
  let enableIdx = gate.inputs[1];

  if (dataIdx == INVALID_INPUT || enableIdx == INVALID_INPUT) { return SIGNAL_UNKNOWN; }

  let enableVal = currentState[enableIdx];

  // If enable is unknown, output could be either data or HIGH_Z - return unknown
  if (enableVal == SIGNAL_UNKNOWN || enableVal == SIGNAL_HIGH_Z) { return SIGNAL_UNKNOWN; }

  // If enable is LOW, output is high-impedance
  if (enableVal == SIGNAL_LOW) { return SIGNAL_HIGH_Z; }

  // Enable is HIGH, pass through data
  return currentState[dataIdx];
}

fn evaluateGate(gateIdx: u32) -> u32 {
  let gate = gateData[gateIdx];
  let gateType = gate.gateType;

  // Constant and input gates - preserve current state
  if (gateType == GATE_INPUT || gateType == GATE_CONST0 || gateType == GATE_CONST1) {
    return currentState[gateIdx];
  }

  // Output gate - pass through input
  if (gateType == GATE_OUTPUT) {
    if (gate.inputCount > 0u && gate.inputs[0] != INVALID_INPUT) {
      return currentState[gate.inputs[0]];
    }
    return SIGNAL_UNKNOWN;
  }

  // Buffer - pass through
  if (gateType == GATE_BUF) {
    if (gate.inputCount > 0u && gate.inputs[0] != INVALID_INPUT) {
      return currentState[gate.inputs[0]];
    }
    return SIGNAL_UNKNOWN;
  }

  // NOT gate
  if (gateType == GATE_NOT) {
    if (gate.inputCount > 0u && gate.inputs[0] != INVALID_INPUT) {
      return evaluateNot(currentState[gate.inputs[0]]);
    }
    return SIGNAL_UNKNOWN;
  }

  // AND gate
  if (gateType == GATE_AND) {
    return evaluateAnd(gate);
  }

  // OR gate
  if (gateType == GATE_OR) {
    return evaluateOr(gate);
  }

  // NAND gate
  if (gateType == GATE_NAND) {
    return evaluateNot(evaluateAnd(gate));
  }

  // NOR gate
  if (gateType == GATE_NOR) {
    return evaluateNot(evaluateOr(gate));
  }

  // XOR gate
  if (gateType == GATE_XOR) {
    return evaluateXor(gate);
  }

  // XNOR gate
  if (gateType == GATE_XNOR) {
    return evaluateNot(evaluateXor(gate));
  }

  // Sequential elements (simplified - clock handling would go here)
  if (gateType == GATE_DFF || gateType == GATE_LATCH) {
    // For now, just pass through data input
    if (gate.inputCount > 0u && gate.inputs[0] != INVALID_INPUT) {
      return currentState[gate.inputs[0]];
    }
    return SIGNAL_UNKNOWN;
  }

  // MUX gate - multiplexer
  if (gateType == GATE_MUX) {
    return evaluateMux(gate);
  }

  // TRI gate - tri-state buffer
  if (gateType == GATE_TRI) {
    return evaluateTri(gate);
  }

  return SIGNAL_UNKNOWN;
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let gateIdx = gid.x;
  let gateCount = arrayLength(&gateData);

  if (gateIdx >= gateCount) { return; }

  let newValue = evaluateGate(gateIdx);
  let oldValue = currentState[gateIdx];

  nextState[gateIdx] = newValue;

  // Track if value changed
  if (newValue != oldValue) {
    atomicAdd(&changeCount, 1u);
  }
}
`;
