// ABOUTME: WGSL compute shader for detecting signal transitions.
// ABOUTME: Compares current and previous state to identify changed signals.

export const TRANSITION_DETECT_SHADER = /* wgsl */ `
// Signal states
const SIGNAL_LOW: u32 = 0u;
const SIGNAL_HIGH: u32 = 1u;
const SIGNAL_HIGH_Z: u32 = 2u;
const SIGNAL_UNKNOWN: u32 = 3u;

// No transition marker
const NO_TRANSITION: u32 = 0xFFFFFFFFu;

// Transition encoding: upper 16 bits = from state, lower 16 bits = to state
fn encodeTransition(fromState: u32, toState: u32) -> u32 {
  return (fromState << 16u) | toState;
}

@group(0) @binding(0) var<storage, read> previousState: array<u32>;
@group(0) @binding(1) var<storage, read> currentState: array<u32>;
@group(0) @binding(2) var<storage, read_write> transitions: array<u32>;
@group(0) @binding(3) var<storage, read_write> transitionCount: atomic<u32>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let gateIdx = gid.x;
  let gateCount = arrayLength(&currentState);

  if (gateIdx >= gateCount) { return; }

  let prevVal = previousState[gateIdx];
  let currVal = currentState[gateIdx];

  if (prevVal != currVal) {
    // Record transition: encode from/to states
    transitions[gateIdx] = encodeTransition(prevVal, currVal);
    atomicAdd(&transitionCount, 1u);
  } else {
    // No transition
    transitions[gateIdx] = NO_TRANSITION;
  }
}
`;

/**
 * Decode a transition value back to from/to states.
 */
export function decodeTransition(encoded: number): { from: number; to: number } | null {
  if (encoded === 0xFFFFFFFF) {
    return null; // No transition
  }
  return {
    from: (encoded >> 16) & 0xFFFF,
    to: encoded & 0xFFFF,
  };
}

/**
 * Check if a transition value indicates a change.
 */
export function hasTransition(encoded: number): boolean {
  return encoded !== 0xFFFFFFFF;
}
