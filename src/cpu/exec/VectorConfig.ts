// ABOUTME: Vector extension configuration and state management.
// ABOUTME: Handles VLEN/ELEN/SEW/LMUL configuration for RVV 1.0.

/**
 * Vector configuration constants per spec.
 * 256-bit VLEN with 4 lanes.
 */
export const VECTOR_CONFIG = {
  /** Vector register length in bits */
  VLEN: 256,
  /** Maximum element width in bits */
  ELEN: 64,
  /** Number of vector registers */
  NREG: 32,
  /** Number of parallel lanes */
  LANES: 4,
  /** Bytes per vector register */
  VLEN_BYTES: 32,
} as const;

/**
 * Selected Element Width (SEW).
 */
export enum SEW {
  SEW8 = 8,
  SEW16 = 16,
  SEW32 = 32,
  SEW64 = 64,
}

/**
 * Length Multiplier (LMUL).
 * Values < 1 are fractional (stored as negative).
 */
export enum LMUL {
  LMUL_1_8 = -3,  // 1/8
  LMUL_1_4 = -2,  // 1/4
  LMUL_1_2 = -1,  // 1/2
  LMUL_1 = 0,     // 1
  LMUL_2 = 1,     // 2
  LMUL_4 = 2,     // 4
  LMUL_8 = 3,     // 8
}

/**
 * Vector tail agnostic/undisturbed policy.
 */
export enum VTA {
  UNDISTURBED = 0,
  AGNOSTIC = 1,
}

/**
 * Vector mask agnostic/undisturbed policy.
 */
export enum VMA {
  UNDISTURBED = 0,
  AGNOSTIC = 1,
}

/**
 * VTYPE register encoding.
 */
export interface VType {
  /** Selected element width */
  sew: SEW;
  /** Length multiplier */
  lmul: LMUL;
  /** Tail agnostic */
  vta: VTA;
  /** Mask agnostic */
  vma: VMA;
  /** Illegal configuration */
  vill: boolean;
}

/**
 * Create default VTYPE (SEW=8, LMUL=1, undisturbed).
 */
export function createVType(): VType {
  return {
    sew: SEW.SEW8,
    lmul: LMUL.LMUL_1,
    vta: VTA.UNDISTURBED,
    vma: VMA.UNDISTURBED,
    vill: false,
  };
}

/**
 * Decode vtype from immediate value (used by VSETVLI).
 */
export function decodeVType(vtypeImm: number): VType {
  const vsew = (vtypeImm >> 3) & 0x7;
  const vlmul = vtypeImm & 0x7;
  const vta = (vtypeImm >> 6) & 0x1;
  const vma = (vtypeImm >> 7) & 0x1;

  // Decode LMUL (3-bit encoding)
  let lmul: LMUL;
  switch (vlmul) {
    case 0: lmul = LMUL.LMUL_1; break;
    case 1: lmul = LMUL.LMUL_2; break;
    case 2: lmul = LMUL.LMUL_4; break;
    case 3: lmul = LMUL.LMUL_8; break;
    case 5: lmul = LMUL.LMUL_1_8; break;
    case 6: lmul = LMUL.LMUL_1_4; break;
    case 7: lmul = LMUL.LMUL_1_2; break;
    default: lmul = LMUL.LMUL_1; break;
  }

  // Decode SEW
  let sew: SEW;
  switch (vsew) {
    case 0: sew = SEW.SEW8; break;
    case 1: sew = SEW.SEW16; break;
    case 2: sew = SEW.SEW32; break;
    case 3: sew = SEW.SEW64; break;
    default: sew = SEW.SEW8; break;
  }

  // Check for illegal configurations
  const vill = checkVTypeIllegal(sew, lmul);

  return {
    sew,
    lmul,
    vta: vta ? VTA.AGNOSTIC : VTA.UNDISTURBED,
    vma: vma ? VMA.AGNOSTIC : VMA.UNDISTURBED,
    vill,
  };
}

/**
 * Encode vtype to immediate value.
 */
export function encodeVType(vtype: VType): number {
  let vlmul: number;
  switch (vtype.lmul) {
    case LMUL.LMUL_1: vlmul = 0; break;
    case LMUL.LMUL_2: vlmul = 1; break;
    case LMUL.LMUL_4: vlmul = 2; break;
    case LMUL.LMUL_8: vlmul = 3; break;
    case LMUL.LMUL_1_8: vlmul = 5; break;
    case LMUL.LMUL_1_4: vlmul = 6; break;
    case LMUL.LMUL_1_2: vlmul = 7; break;
    default: vlmul = 0; break;
  }

  let vsew: number;
  switch (vtype.sew) {
    case SEW.SEW8: vsew = 0; break;
    case SEW.SEW16: vsew = 1; break;
    case SEW.SEW32: vsew = 2; break;
    case SEW.SEW64: vsew = 3; break;
    default: vsew = 0; break;
  }

  return vlmul | (vsew << 3) |
         (vtype.vta === VTA.AGNOSTIC ? (1 << 6) : 0) |
         (vtype.vma === VMA.AGNOSTIC ? (1 << 7) : 0);
}

/**
 * Check if vtype configuration is illegal.
 */
function checkVTypeIllegal(sew: SEW, lmul: LMUL): boolean {
  // SEW > ELEN is illegal
  if (sew > VECTOR_CONFIG.ELEN) {
    return true;
  }

  // LMUL * SEW > VLEN is illegal (fractional LMUL case)
  // For fractional LMUL, SEW/LMUL must fit in VLEN
  if (lmul < 0) {
    const effectiveLmul = 1 / (1 << (-lmul));
    if (sew / effectiveLmul > VECTOR_CONFIG.VLEN) {
      return true;
    }
  }

  return false;
}

/**
 * Calculate VLMAX (maximum vector length) for current configuration.
 */
export function calculateVLMAX(vtype: VType): number {
  if (vtype.vill) {
    return 0;
  }

  const sew = vtype.sew;
  let lmulValue: number;

  if (vtype.lmul >= 0) {
    lmulValue = 1 << vtype.lmul;
  } else {
    lmulValue = 1 / (1 << (-vtype.lmul));
  }

  return Math.floor((VECTOR_CONFIG.VLEN / sew) * lmulValue);
}

/**
 * Calculate actual VL from AVL and VLMAX.
 */
export function calculateVL(avl: number, vlmax: number): number {
  if (avl <= vlmax) {
    return avl;
  } else if (avl < 2 * vlmax) {
    return Math.ceil(avl / 2);
  } else {
    return vlmax;
  }
}

/**
 * Vector state per thread.
 */
export interface VectorState {
  /** Vector length register */
  vl: number;
  /** Vector type register */
  vtype: VType;
  /** Vector start index (for resumable operations) */
  vstart: number;
  /** Vector fixed-point rounding mode */
  vxrm: number;
  /** Vector fixed-point saturation flag */
  vxsat: boolean;
}

/**
 * Create initial vector state.
 */
export function createVectorState(): VectorState {
  return {
    vl: 0,
    vtype: createVType(),
    vstart: 0,
    vxrm: 0,
    vxsat: false,
  };
}

/**
 * Execute VSETVLI instruction.
 * Returns the new VL value.
 */
export function executeVSETVLI(
  state: VectorState,
  avl: number,
  vtypeImm: number
): number {
  state.vtype = decodeVType(vtypeImm);

  if (state.vtype.vill) {
    state.vl = 0;
    return 0;
  }

  const vlmax = calculateVLMAX(state.vtype);
  state.vl = calculateVL(avl, vlmax);
  return state.vl;
}

/**
 * Execute VSETIVLI instruction (immediate AVL).
 */
export function executeVSETIVLI(
  state: VectorState,
  avlImm: number,
  vtypeImm: number
): number {
  return executeVSETVLI(state, avlImm, vtypeImm);
}

/**
 * Execute VSETVL instruction (register AVL and VTYPE).
 */
export function executeVSETVL(
  state: VectorState,
  avl: number,
  vtypeValue: bigint
): number {
  return executeVSETVLI(state, avl, Number(vtypeValue & 0xFFn));
}

/**
 * Get number of elements per lane for current configuration.
 */
export function getElementsPerLane(vtype: VType): number {
  const vlmax = calculateVLMAX(vtype);
  return Math.ceil(vlmax / VECTOR_CONFIG.LANES);
}

/**
 * Get bytes per element for current SEW.
 */
export function getBytesPerElement(sew: SEW): number {
  return sew / 8;
}

/**
 * Vector register data (256 bits = 32 bytes = 4 x 64-bit elements).
 */
export interface VectorRegister {
  /** 4 x 64-bit lanes */
  lanes: bigint[];
}

/**
 * Create an empty vector register.
 */
export function createVectorRegister(): VectorRegister {
  return {
    lanes: [0n, 0n, 0n, 0n],
  };
}

/**
 * Read element from vector register at given index.
 */
export function readVectorElement(
  reg: VectorRegister,
  elementIndex: number,
  sew: SEW
): bigint {
  const bytesPerElement = getBytesPerElement(sew);
  const elementsPerLane = 8 / bytesPerElement;
  const laneIndex = Math.floor(elementIndex / elementsPerLane);
  const elementInLane = elementIndex % elementsPerLane;

  if (laneIndex >= VECTOR_CONFIG.LANES) {
    return 0n;
  }

  const laneValue = reg.lanes[laneIndex] ?? 0n;
  const shift = BigInt(elementInLane * sew);
  const mask = (1n << BigInt(sew)) - 1n;

  return (laneValue >> shift) & mask;
}

/**
 * Write element to vector register at given index.
 */
export function writeVectorElement(
  reg: VectorRegister,
  elementIndex: number,
  sew: SEW,
  value: bigint
): void {
  const bytesPerElement = getBytesPerElement(sew);
  const elementsPerLane = 8 / bytesPerElement;
  const laneIndex = Math.floor(elementIndex / elementsPerLane);
  const elementInLane = elementIndex % elementsPerLane;

  if (laneIndex >= VECTOR_CONFIG.LANES) {
    return;
  }

  const shift = BigInt(elementInLane * sew);
  const mask = (1n << BigInt(sew)) - 1n;
  const clearMask = ~(mask << shift);
  const insertValue = (value & mask) << shift;

  const laneValue = reg.lanes[laneIndex] ?? 0n;
  reg.lanes[laneIndex] = (laneValue & clearMask) | insertValue;
}

/**
 * Check if element is active (not masked).
 */
export function isElementActive(
  maskReg: VectorRegister,
  elementIndex: number,
  vm: boolean  // vm=1 means unmasked (all active)
): boolean {
  if (vm) {
    return true;  // Unmasked operation
  }

  // Read mask bit from v0
  const byteIndex = Math.floor(elementIndex / 8);
  const bitIndex = elementIndex % 8;
  const laneIndex = Math.floor(byteIndex / 8);
  const byteInLane = byteIndex % 8;

  if (laneIndex >= VECTOR_CONFIG.LANES) {
    return false;
  }

  const laneValue = maskReg.lanes[laneIndex] ?? 0n;
  const shift = BigInt(byteInLane * 8 + bitIndex);

  return ((laneValue >> shift) & 1n) === 1n;
}
