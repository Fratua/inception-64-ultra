// ABOUTME: WGSL compute shader for copying state between buffers.
// ABOUTME: Used to swap next state to current state after evaluation.

export const STATE_COPY_SHADER = /* wgsl */ `
@group(0) @binding(0) var<storage, read> source: array<u32>;
@group(0) @binding(1) var<storage, read_write> destination: array<u32>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  let count = arrayLength(&source);

  if (idx >= count) { return; }

  destination[idx] = source[idx];
}
`;
