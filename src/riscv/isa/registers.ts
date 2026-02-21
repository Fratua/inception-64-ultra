// ABOUTME: RISC-V register file definitions per spec Section 3.2.
// ABOUTME: Defines integer (x0-x31), FP (f0-f31), and vector (v0-v31) registers.

/**
 * Integer register count (RV64I).
 */
export const INTEGER_REGISTER_COUNT = 32;

/**
 * Integer register width in bits (RV64).
 */
export const INTEGER_REGISTER_WIDTH = 64;

/**
 * Floating-point register count (F/D extensions).
 */
export const FP_REGISTER_COUNT = 32;

/**
 * FP register width in bits (D extension = 64-bit).
 */
export const FP_REGISTER_WIDTH = 64;

/**
 * Vector register count (V extension).
 */
export const VECTOR_REGISTER_COUNT = 32;

/**
 * Vector register width in bits (VLEN=256 per spec).
 */
export const VLEN = 256;

/**
 * Vector lanes (4-lane SIMD per spec).
 */
export const VECTOR_LANES = 4;

/**
 * Physical Register File sizes (per spec Section 3.2.2).
 */
export const PhysicalRegisterFile = {
  INTEGER: {
    count: 384,      // 384 physical registers
    width: 64,       // 64 bits each
    gates: 450_000,  // ~450K gates
  },
  FP: {
    count: 256,      // 256 physical registers
    width: 64,       // 64 bits each
    gates: 280_000,  // ~280K gates
  },
  VECTOR: {
    count: 128,      // 128 physical registers
    width: 256,      // 256 bits each (VLEN)
    gates: 520_000,  // ~520K gates
  },
} as const;

/**
 * Integer register ABI names.
 */
export const IntegerRegisterABI = {
  // x0 - hardwired zero
  zero: 0,
  // x1 - return address
  ra: 1,
  // x2 - stack pointer
  sp: 2,
  // x3 - global pointer
  gp: 3,
  // x4 - thread pointer
  tp: 4,
  // x5-x7 - temporaries
  t0: 5,
  t1: 6,
  t2: 7,
  // x8 - saved register / frame pointer
  s0: 8,
  fp: 8,
  // x9 - saved register
  s1: 9,
  // x10-x11 - function arguments / return values
  a0: 10,
  a1: 11,
  // x12-x17 - function arguments
  a2: 12,
  a3: 13,
  a4: 14,
  a5: 15,
  a6: 16,
  a7: 17,
  // x18-x27 - saved registers
  s2: 18,
  s3: 19,
  s4: 20,
  s5: 21,
  s6: 22,
  s7: 23,
  s8: 24,
  s9: 25,
  s10: 26,
  s11: 27,
  // x28-x31 - temporaries
  t3: 28,
  t4: 29,
  t5: 30,
  t6: 31,
} as const;

/**
 * Get ABI name for integer register.
 */
export function getIntegerRegisterName(index: number): string {
  const names = [
    'zero', 'ra', 'sp', 'gp', 'tp',
    't0', 't1', 't2',
    's0', 's1',
    'a0', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7',
    's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9', 's10', 's11',
    't3', 't4', 't5', 't6',
  ];
  return names[index] ?? `x${index}`;
}

/**
 * Floating-point register ABI names.
 */
export const FPRegisterABI = {
  // f0-f7 - FP temporaries
  ft0: 0,
  ft1: 1,
  ft2: 2,
  ft3: 3,
  ft4: 4,
  ft5: 5,
  ft6: 6,
  ft7: 7,
  // f8-f9 - FP saved registers
  fs0: 8,
  fs1: 9,
  // f10-f11 - FP arguments / return values
  fa0: 10,
  fa1: 11,
  // f12-f17 - FP arguments
  fa2: 12,
  fa3: 13,
  fa4: 14,
  fa5: 15,
  fa6: 16,
  fa7: 17,
  // f18-f27 - FP saved registers
  fs2: 18,
  fs3: 19,
  fs4: 20,
  fs5: 21,
  fs6: 22,
  fs7: 23,
  fs8: 24,
  fs9: 25,
  fs10: 26,
  fs11: 27,
  // f28-f31 - FP temporaries
  ft8: 28,
  ft9: 29,
  ft10: 30,
  ft11: 31,
} as const;

/**
 * Get ABI name for FP register.
 */
export function getFPRegisterName(index: number): string {
  const names = [
    'ft0', 'ft1', 'ft2', 'ft3', 'ft4', 'ft5', 'ft6', 'ft7',
    'fs0', 'fs1',
    'fa0', 'fa1', 'fa2', 'fa3', 'fa4', 'fa5', 'fa6', 'fa7',
    'fs2', 'fs3', 'fs4', 'fs5', 'fs6', 'fs7', 'fs8', 'fs9', 'fs10', 'fs11',
    'ft8', 'ft9', 'ft10', 'ft11',
  ];
  return names[index] ?? `f${index}`;
}

/**
 * Get name for vector register.
 */
export function getVectorRegisterName(index: number): string {
  return `v${index}`;
}

/**
 * Architectural register state for simulation.
 */
export interface ArchitecturalState {
  // Integer registers (x0-x31), x0 always reads as 0
  x: bigint[];

  // Floating-point registers (f0-f31)
  f: bigint[];

  // Vector registers (v0-v31)
  v: Uint8Array[];

  // Program counter
  pc: bigint;

  // Floating-point CSR
  fcsr: number;

  // Vector CSRs
  vtype: bigint;
  vl: bigint;
  vstart: bigint;
  vxsat: number;
  vxrm: number;
}

/**
 * Create initial architectural state.
 */
export function createArchitecturalState(): ArchitecturalState {
  return {
    x: Array.from({ length: INTEGER_REGISTER_COUNT }, () => 0n),
    f: Array.from({ length: FP_REGISTER_COUNT }, () => 0n),
    v: Array.from({ length: VECTOR_REGISTER_COUNT }, () => new Uint8Array(VLEN / 8)),
    pc: 0n,
    fcsr: 0,
    vtype: 0n,
    vl: 0n,
    vstart: 0n,
    vxsat: 0,
    vxrm: 0,
  };
}

/**
 * Read integer register (x0 always returns 0).
 */
export function readIntegerRegister(state: ArchitecturalState, index: number): bigint {
  if (index === 0) return 0n;
  return state.x[index] ?? 0n;
}

/**
 * Write integer register (writes to x0 are discarded).
 */
export function writeIntegerRegister(state: ArchitecturalState, index: number, value: bigint): void {
  if (index === 0) return;
  if (index >= 0 && index < INTEGER_REGISTER_COUNT) {
    // Mask to 64 bits
    state.x[index] = value & ((1n << 64n) - 1n);
  }
}

/**
 * Read FP register.
 */
export function readFPRegister(state: ArchitecturalState, index: number): bigint {
  return state.f[index] ?? 0n;
}

/**
 * Write FP register.
 */
export function writeFPRegister(state: ArchitecturalState, index: number, value: bigint): void {
  if (index >= 0 && index < FP_REGISTER_COUNT) {
    state.f[index] = value & ((1n << 64n) - 1n);
  }
}

/**
 * Read vector register element.
 */
export function readVectorElement(
  state: ArchitecturalState,
  vIndex: number,
  elementIndex: number,
  elementWidth: number
): bigint {
  const reg = state.v[vIndex];
  if (!reg) return 0n;

  const byteOffset = elementIndex * (elementWidth / 8);
  let value = 0n;
  for (let i = 0; i < elementWidth / 8; i++) {
    value |= BigInt(reg[byteOffset + i] ?? 0) << BigInt(i * 8);
  }
  return value;
}

/**
 * Write vector register element.
 */
export function writeVectorElement(
  state: ArchitecturalState,
  vIndex: number,
  elementIndex: number,
  elementWidth: number,
  value: bigint
): void {
  const reg = state.v[vIndex];
  if (!reg) return;

  const byteOffset = elementIndex * (elementWidth / 8);
  for (let i = 0; i < elementWidth / 8; i++) {
    reg[byteOffset + i] = Number((value >> BigInt(i * 8)) & 0xFFn);
  }
}

/**
 * Compressed register mapping (for C extension).
 * C extension uses 3-bit register specifiers that map to x8-x15 / f8-f15.
 */
export function compressedRegisterIndex(cReg: number): number {
  return 8 + (cReg & 0x7);
}
