// ABOUTME: WGSL compute shader for resolving tri-state bus conflicts.
// ABOUTME: Handles multiple drivers on shared bus lines with proper impedance resolution.

export const BUS_RESOLVE_SHADER = /* wgsl */ `
// Signal states (must match gate_evaluate.ts)
const SIGNAL_LOW: u32 = 0u;
const SIGNAL_HIGH: u32 = 1u;
const SIGNAL_HIGH_Z: u32 = 2u;
const SIGNAL_UNKNOWN: u32 = 3u;

// Bus definition structure
// Each bus has a node index and multiple driver indices
struct BusData {
  nodeIndex: u32,      // Index of the bus node in state array
  driverCount: u32,    // Number of tri-state drivers
  drivers: array<u32, 8>,  // Indices of driver gate outputs
}

@group(0) @binding(0) var<storage, read> busData: array<BusData>;
@group(0) @binding(1) var<storage, read> driverStates: array<u32>;
@group(0) @binding(2) var<storage, read_write> busStates: array<u32>;
@group(0) @binding(3) var<storage, read_write> conflictFlags: array<u32>;

// Resolve tri-state bus with multiple drivers
// Returns the resolved bus state
fn resolveBus(bus: BusData) -> u32 {
  var activeValue: u32 = SIGNAL_HIGH_Z;
  var activeCount: u32 = 0u;
  var hasConflict: bool = false;

  for (var i: u32 = 0u; i < bus.driverCount; i++) {
    let driverIdx = bus.drivers[i];
    let driverVal = driverStates[driverIdx];

    // Skip high-impedance drivers
    if (driverVal == SIGNAL_HIGH_Z) {
      continue;
    }

    // Unknown driver propagates uncertainty
    if (driverVal == SIGNAL_UNKNOWN) {
      return SIGNAL_UNKNOWN;
    }

    // Found an active driver (HIGH or LOW)
    if (activeCount == 0u) {
      activeValue = driverVal;
      activeCount = 1u;
    } else {
      // Multiple active drivers
      if (driverVal != activeValue) {
        // Conflict: different drivers driving different values
        hasConflict = true;
      }
      activeCount = activeCount + 1u;
    }
  }

  // Multiple drivers with same value is okay (wired-OR/AND behavior)
  // Multiple drivers with different values is a conflict
  if (hasConflict) {
    return SIGNAL_UNKNOWN;
  }

  return activeValue;
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let busIdx = gid.x;
  let busCount = arrayLength(&busData);

  if (busIdx >= busCount) { return; }

  let bus = busData[busIdx];
  let resolvedState = resolveBus(bus);

  busStates[bus.nodeIndex] = resolvedState;

  // Flag conflicts for debugging/visualization
  if (resolvedState == SIGNAL_UNKNOWN) {
    conflictFlags[busIdx] = 1u;
  } else {
    conflictFlags[busIdx] = 0u;
  }
}
`;
