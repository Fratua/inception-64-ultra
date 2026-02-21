// ABOUTME: WGSL compute shader for sequential element clock edge capture.
// ABOUTME: Handles DFF rising edge capture and LATCH level-sensitive behavior.

export const SEQUENTIAL_CAPTURE_SHADER = /* wgsl */ `
// Gate types for sequential elements
const GATE_DFF: u32 = 8u;
const GATE_LATCH: u32 = 9u;

// Signal states
const SIGNAL_LOW: u32 = 0u;
const SIGNAL_HIGH: u32 = 1u;

const INVALID_INPUT: u32 = 0xFFFFFFFFu;

struct GateData {
  gateType: u32,
  inputCount: u32,
  waveLevel: u32,
  flags: u32,
  inputs: array<u32, 8>,
}

struct ClockInfo {
  currentClock: u32,   // Current clock state
  previousClock: u32,  // Previous clock state (for edge detection)
  _padding: vec2<u32>, // Padding to 16-byte alignment (vec2 is valid in uniform, array<u32> is not)
}

@group(0) @binding(0) var<storage, read> gateData: array<GateData>;
@group(0) @binding(1) var<storage, read> currentState: array<u32>;
@group(0) @binding(2) var<storage, read_write> nextState: array<u32>;
@group(0) @binding(3) var<uniform> clockInfo: ClockInfo;

fn isRisingEdge() -> bool {
  return clockInfo.previousClock == SIGNAL_LOW && clockInfo.currentClock == SIGNAL_HIGH;
}

fn isClockHigh() -> bool {
  return clockInfo.currentClock == SIGNAL_HIGH;
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let gateIdx = gid.x;
  let gateCount = arrayLength(&gateData);

  if (gateIdx >= gateCount) { return; }

  let gate = gateData[gateIdx];

  // Only process sequential elements
  if (gate.gateType != GATE_DFF && gate.gateType != GATE_LATCH) {
    return;
  }

  // Get data input (input[0])
  if (gate.inputCount < 1u || gate.inputs[0] == INVALID_INPUT) {
    return;
  }
  let dataInput = currentState[gate.inputs[0]];

  if (gate.gateType == GATE_DFF) {
    // DFF: Capture on rising edge only
    if (isRisingEdge()) {
      nextState[gateIdx] = dataInput;
    } else {
      // Hold previous value
      nextState[gateIdx] = currentState[gateIdx];
    }
  } else if (gate.gateType == GATE_LATCH) {
    // LATCH: Transparent when enable (clock) is high
    if (isClockHigh()) {
      nextState[gateIdx] = dataInput;
    } else {
      // Hold previous value
      nextState[gateIdx] = currentState[gateIdx];
    }
  }
}
`;
