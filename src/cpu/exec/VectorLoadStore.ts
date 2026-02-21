// ABOUTME: Vector load/store unit for RVV memory operations.
// ABOUTME: Handles unit-stride, strided, and indexed vector loads/stores.

import { InternalOpcode } from '../decode/InstructionDecoder';
import {
  type ExecutionResult,
  type ExecutionContext,
  createExecutionResult,
} from './ExecutionUnit';
import {
  type VectorRegister,
  type VectorState,
  type SEW,
  SEW as SEWEnum,
  VECTOR_CONFIG,
  readVectorElement,
  writeVectorElement,
  createVectorRegister,
  isElementActive,
  getBytesPerElement,
} from './VectorConfig';

/**
 * Vector load/store address generation result.
 */
export interface VectorLSResult extends ExecutionResult {
  /** Addresses for each element (for memory subsystem) */
  addresses: bigint[];
  /** Element sizes in bytes */
  elementSize: number;
  /** Is this a store operation? */
  isStore: boolean;
  /** Store data (for stores) */
  storeData: bigint[];
  /** Element mask (which elements are active) */
  activeMask: boolean[];
  /** Number of active elements */
  activeCount: number;
  /** Fault on first only (for unit-stride) */
  faultOnlyFirst: boolean;
}

/**
 * Vector load result with loaded data.
 */
export interface VectorLoadResult {
  /** Loaded vector register data */
  vdData: VectorRegister;
  /** Elements loaded */
  elementsLoaded: number;
  /** Fault occurred */
  fault: boolean;
  /** Faulting element index */
  faultIndex: number;
}

/**
 * Vector load/store context.
 */
export interface VectorLSContext extends ExecutionContext {
  /** Base address (from rs1) */
  baseAddress: bigint;
  /** Stride value (from rs2, for strided ops) */
  stride: bigint;
  /** Index vector (for indexed ops) */
  indexData: VectorRegister;
  /** Store data vector */
  vs3Data: VectorRegister;
  /** Mask register (v0) */
  v0Data: VectorRegister;
  /** Vector state */
  vstate: VectorState;
  /** Mask disabled (vm=1) */
  vm: boolean;
}

/**
 * Vector Load/Store Unit.
 *
 * Features:
 * - Unit-stride: VLE8, VLE16, VLE32, VLE64
 * - Strided: VLSE8, VLSE16, VLSE32, VLSE64
 * - Indexed: VLUXEI8, VLUXEI16, VLUXEI32, VLUXEI64
 * - Corresponding stores: VSE*, VSSE*, VSUXEI*
 * - Whole register loads/stores
 * - Fault-only-first loads
 */
export class VectorLoadStore {
  /** Base latency for address generation */
  private latency: number = 1;

  /**
   * Check if this unit can handle the given opcode.
   */
  canHandle(opcode: number): boolean {
    return (
      // Loads
      (opcode >= InternalOpcode.VLE8_V && opcode <= InternalOpcode.VLUXEI64_V) ||
      // Stores
      (opcode >= InternalOpcode.VSE8_V && opcode <= InternalOpcode.VSUXEI64_V)
    );
  }

  /**
   * Get latency for address generation.
   */
  getLatency(_opcode: number): number {
    return this.latency;
  }

  /**
   * Check if opcode is a load operation.
   */
  isLoad(opcode: number): boolean {
    return opcode >= InternalOpcode.VLE8_V && opcode <= InternalOpcode.VLUXEI64_V;
  }

  /**
   * Check if opcode is a store operation.
   */
  isStore(opcode: number): boolean {
    return opcode >= InternalOpcode.VSE8_V && opcode <= InternalOpcode.VSUXEI64_V;
  }

  /**
   * Get element size in bytes for the opcode.
   */
  getElementSize(opcode: number): number {
    switch (opcode) {
      case InternalOpcode.VLE8_V:
      case InternalOpcode.VLSE8_V:
      case InternalOpcode.VLUXEI8_V:
      case InternalOpcode.VSE8_V:
      case InternalOpcode.VSSE8_V:
      case InternalOpcode.VSUXEI8_V:
        return 1;

      case InternalOpcode.VLE16_V:
      case InternalOpcode.VLSE16_V:
      case InternalOpcode.VLUXEI16_V:
      case InternalOpcode.VSE16_V:
      case InternalOpcode.VSSE16_V:
      case InternalOpcode.VSUXEI16_V:
        return 2;

      case InternalOpcode.VLE32_V:
      case InternalOpcode.VLSE32_V:
      case InternalOpcode.VLUXEI32_V:
      case InternalOpcode.VSE32_V:
      case InternalOpcode.VSSE32_V:
      case InternalOpcode.VSUXEI32_V:
        return 4;

      case InternalOpcode.VLE64_V:
      case InternalOpcode.VLSE64_V:
      case InternalOpcode.VLUXEI64_V:
      case InternalOpcode.VSE64_V:
      case InternalOpcode.VSSE64_V:
      case InternalOpcode.VSUXEI64_V:
        return 8;

      default:
        return 8;
    }
  }

  /**
   * Check if opcode is unit-stride.
   */
  isUnitStride(opcode: number): boolean {
    return (
      opcode === InternalOpcode.VLE8_V ||
      opcode === InternalOpcode.VLE16_V ||
      opcode === InternalOpcode.VLE32_V ||
      opcode === InternalOpcode.VLE64_V ||
      opcode === InternalOpcode.VSE8_V ||
      opcode === InternalOpcode.VSE16_V ||
      opcode === InternalOpcode.VSE32_V ||
      opcode === InternalOpcode.VSE64_V
    );
  }

  /**
   * Check if opcode is strided.
   */
  isStrided(opcode: number): boolean {
    return (
      opcode === InternalOpcode.VLSE8_V ||
      opcode === InternalOpcode.VLSE16_V ||
      opcode === InternalOpcode.VLSE32_V ||
      opcode === InternalOpcode.VLSE64_V ||
      opcode === InternalOpcode.VSSE8_V ||
      opcode === InternalOpcode.VSSE16_V ||
      opcode === InternalOpcode.VSSE32_V ||
      opcode === InternalOpcode.VSSE64_V
    );
  }

  /**
   * Check if opcode is indexed.
   */
  isIndexed(opcode: number): boolean {
    return (
      opcode === InternalOpcode.VLUXEI8_V ||
      opcode === InternalOpcode.VLUXEI16_V ||
      opcode === InternalOpcode.VLUXEI32_V ||
      opcode === InternalOpcode.VLUXEI64_V ||
      opcode === InternalOpcode.VSUXEI8_V ||
      opcode === InternalOpcode.VSUXEI16_V ||
      opcode === InternalOpcode.VSUXEI32_V ||
      opcode === InternalOpcode.VSUXEI64_V
    );
  }

  /**
   * Generate addresses for vector load/store operation.
   */
  generateAddresses(opcode: number, ctx: VectorLSContext): VectorLSResult {
    const vl = ctx.vstate.vl;
    const elementSize = this.getElementSize(opcode);
    const addresses: bigint[] = [];
    const activeMask: boolean[] = [];
    const storeData: bigint[] = [];
    let activeCount = 0;

    const sew = ctx.vstate.vtype.sew;
    const isStoreOp = this.isStore(opcode);

    for (let i = 0; i < vl; i++) {
      const active = isElementActive(ctx.v0Data, i, ctx.vm);
      activeMask.push(active);

      let addr: bigint;

      if (this.isUnitStride(opcode)) {
        // Unit stride: base + i * eew
        addr = ctx.baseAddress + BigInt(i * elementSize);
      } else if (this.isStrided(opcode)) {
        // Strided: base + i * stride
        addr = ctx.baseAddress + BigInt(i) * ctx.stride;
      } else if (this.isIndexed(opcode)) {
        // Indexed: base + index[i]
        const indexSew = this.getIndexSEW(opcode);
        const index = readVectorElement(ctx.indexData, i, indexSew);
        addr = ctx.baseAddress + index;
      } else {
        addr = ctx.baseAddress + BigInt(i * elementSize);
      }

      addresses.push(addr);

      if (active) {
        activeCount++;
        if (isStoreOp) {
          // Get store data from vs3
          const data = readVectorElement(ctx.vs3Data, i, sew);
          storeData.push(data);
        }
      } else {
        storeData.push(0n);
      }
    }

    return {
      ...createExecutionResult(0n),
      addresses,
      elementSize,
      isStore: isStoreOp,
      storeData,
      activeMask,
      activeCount,
      faultOnlyFirst: false,  // Can be set for VLEff variants
    };
  }

  /**
   * Complete load operation with fetched data.
   */
  completeLoad(
    ctx: VectorLSContext,
    lsResult: VectorLSResult,
    loadedData: bigint[]
  ): VectorLoadResult {
    const vdData = createVectorRegister();
    const sew = ctx.vstate.vtype.sew;
    let elementsLoaded = 0;
    let fault = false;
    let faultIndex = -1;

    for (let i = 0; i < lsResult.addresses.length; i++) {
      if (!lsResult.activeMask[i]) {
        // Masked off - leave as zero or tail value
        continue;
      }

      const data = loadedData[i];
      if (data === undefined) {
        // Fault on this element
        if (!fault) {
          fault = true;
          faultIndex = i;
        }
        if (lsResult.faultOnlyFirst) {
          // Stop processing on first fault
          break;
        }
        continue;
      }

      // Zero-extend or sign-extend based on element width
      const elementSize = lsResult.elementSize;
      const sewBytes = sew / 8;

      let value = data;
      if (elementSize < sewBytes) {
        // Zero extend smaller elements
        const mask = (1n << BigInt(elementSize * 8)) - 1n;
        value = data & mask;
      }

      writeVectorElement(vdData, i, sew, value);
      elementsLoaded++;
    }

    return {
      vdData,
      elementsLoaded,
      fault,
      faultIndex,
    };
  }

  /**
   * Get index SEW for indexed load/store.
   * The index width is encoded in the instruction (EEW).
   */
  private getIndexSEW(opcode: number): SEW {
    switch (opcode) {
      case InternalOpcode.VLUXEI8_V:
      case InternalOpcode.VSUXEI8_V:
        return SEWEnum.SEW8;
      case InternalOpcode.VLUXEI16_V:
      case InternalOpcode.VSUXEI16_V:
        return SEWEnum.SEW16;
      case InternalOpcode.VLUXEI32_V:
      case InternalOpcode.VSUXEI32_V:
        return SEWEnum.SEW32;
      case InternalOpcode.VLUXEI64_V:
      case InternalOpcode.VSUXEI64_V:
        return SEWEnum.SEW64;
      default:
        return SEWEnum.SEW64;
    }
  }
}

/**
 * Create a new Vector Load/Store unit.
 */
export function createVectorLoadStore(): VectorLoadStore {
  return new VectorLoadStore();
}

/**
 * Helper to pack vector store data into bytes.
 */
export function packVectorStoreData(
  lsResult: VectorLSResult,
  elementSize: number
): Uint8Array[] {
  const result: Uint8Array[] = [];

  for (let i = 0; i < lsResult.storeData.length; i++) {
    if (!lsResult.activeMask[i]) {
      result.push(new Uint8Array(0));
      continue;
    }

    const data = lsResult.storeData[i] ?? 0n;
    const bytes = new Uint8Array(elementSize);

    for (let b = 0; b < elementSize; b++) {
      bytes[b] = Number((data >> BigInt(b * 8)) & 0xFFn);
    }

    result.push(bytes);
  }

  return result;
}

/**
 * Helper to unpack loaded bytes into bigints.
 */
export function unpackVectorLoadData(
  loadedBytes: (Uint8Array | null)[],
  elementSize: number
): bigint[] {
  const result: bigint[] = [];

  for (const bytes of loadedBytes) {
    if (!bytes) {
      result.push(0n);
      continue;
    }

    let value = 0n;
    for (let b = 0; b < Math.min(bytes.length, elementSize); b++) {
      value |= BigInt(bytes[b] ?? 0) << BigInt(b * 8);
    }

    result.push(value);
  }

  return result;
}
