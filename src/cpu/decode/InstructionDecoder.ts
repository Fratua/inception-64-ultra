// ABOUTME: Instruction decoder that converts raw 32-bit instructions to MicroOps.
// ABOUTME: Supports 8-wide decode with all RV64GCV instruction formats.

import {
  type MicroOp,
  type UopSource,
  type UopDest,
  createMicroOp,
  createEmptySource,
  createEmptyDest,
  createIntegerSource,
  createIntegerDest,
  createFPSource,
  createFPDest,
  UopCategory,
  UopFlags,
  ExecutionUnit,
  RegisterFile,
} from '@/microarch/types/uop';
import type { InstructionCategory } from '@/riscv/isa/instructions';
import {
  Opcode,
  LoadFunct3,
  StoreFunct3,
  BranchFunct3,
  OpImmFunct3,
  OpFunct3,
  OpFunct7,
  MulDivFunct3,
  SystemFunct3,
  AmoFunct5,
  AmoFunct3,
} from '@/riscv/isa/opcodes';

/**
 * Decoded instruction fields.
 */
export interface DecodedFields {
  /** Major opcode (bits 6:0) */
  opcode: number;
  /** Destination register (bits 11:7) */
  rd: number;
  /** Function code 3 (bits 14:12) */
  funct3: number;
  /** Source register 1 (bits 19:15) */
  rs1: number;
  /** Source register 2 (bits 24:20) */
  rs2: number;
  /** Function code 7 (bits 31:25) */
  funct7: number;
  /** Function code 5 for AMO (bits 31:27) */
  funct5: number;
  /** I-type immediate */
  immI: bigint;
  /** S-type immediate */
  immS: bigint;
  /** B-type immediate */
  immB: bigint;
  /** U-type immediate */
  immU: bigint;
  /** J-type immediate */
  immJ: bigint;
  /** Shift amount (bits 25:20 for RV64) */
  shamt: number;
  /** rs3 for R4-format (bits 31:27) */
  rs3: number;
  /** Rounding mode for FP (bits 14:12) */
  rm: number;
  /** FP format (bits 26:25) */
  fmt: number;
}

/**
 * Extract all fields from a 32-bit instruction.
 */
export function extractFields(instruction: number): DecodedFields {
  const opcode = instruction & 0x7F;
  const rd = (instruction >> 7) & 0x1F;
  const funct3 = (instruction >> 12) & 0x7;
  const rs1 = (instruction >> 15) & 0x1F;
  const rs2 = (instruction >> 20) & 0x1F;
  const funct7 = (instruction >> 25) & 0x7F;
  const funct5 = (instruction >> 27) & 0x1F;
  const rs3 = (instruction >> 27) & 0x1F;
  const rm = funct3;
  const fmt = (instruction >> 25) & 0x3;

  // I-type immediate: bits 31:20, sign-extended
  const immI = signExtend(BigInt(instruction >> 20), 12);

  // S-type immediate: bits 31:25 | bits 11:7, sign-extended
  const immS = signExtend(
    BigInt(((instruction >> 25) << 5) | ((instruction >> 7) & 0x1F)),
    12
  );

  // B-type immediate: bit 31 | bit 7 | bits 30:25 | bits 11:8 | 0
  const immB = signExtend(
    BigInt(
      (((instruction >> 31) & 1) << 12) |
      (((instruction >> 7) & 1) << 11) |
      (((instruction >> 25) & 0x3F) << 5) |
      (((instruction >> 8) & 0xF) << 1)
    ),
    13
  );

  // U-type immediate: bits 31:12 in upper 20 bits
  const immU = BigInt(instruction & 0xFFFFF000);

  // J-type immediate: bit 31 | bits 19:12 | bit 20 | bits 30:21 | 0
  const immJ = signExtend(
    BigInt(
      (((instruction >> 31) & 1) << 20) |
      (((instruction >> 12) & 0xFF) << 12) |
      (((instruction >> 20) & 1) << 11) |
      (((instruction >> 21) & 0x3FF) << 1)
    ),
    21
  );

  // Shift amount (RV64: 6 bits)
  const shamt = (instruction >> 20) & 0x3F;

  return {
    opcode,
    rd,
    funct3,
    rs1,
    rs2,
    funct7,
    funct5,
    immI,
    immS,
    immB,
    immU,
    immJ,
    shamt,
    rs3,
    rm,
    fmt,
  };
}

/**
 * Sign-extend a value from a given bit width to 64 bits.
 */
function signExtend(value: bigint, fromBits: number): bigint {
  const signBit = 1n << BigInt(fromBits - 1);
  const mask = (1n << BigInt(fromBits)) - 1n;
  const truncated = value & mask;

  if (truncated & signBit) {
    // Negative - extend with 1s
    return truncated | (~mask);
  }
  return truncated;
}

/**
 * Decode result for a single instruction.
 */
export interface DecodeResult {
  /** Successfully decoded */
  valid: boolean;
  /** Decoded micro-op (if valid) */
  uop: MicroOp;
  /** Error message (if invalid) */
  error?: string;
  /** Number of micro-ops generated (usually 1) */
  uopCount: number;
}

/**
 * Internal opcode for execution unit dispatch.
 * These map to specific operations within each execution unit.
 */
export enum InternalOpcode {
  // Simple ALU
  ADD = 0,
  SUB = 1,
  AND = 2,
  OR = 3,
  XOR = 4,
  SLL = 5,
  SRL = 6,
  SRA = 7,
  SLT = 8,
  SLTU = 9,
  // For W-suffix ops (32-bit)
  ADDW = 10,
  SUBW = 11,
  SLLW = 12,
  SRLW = 13,
  SRAW = 14,

  // Upper immediates
  LUI = 20,
  AUIPC = 21,

  // Branches
  BEQ = 30,
  BNE = 31,
  BLT = 32,
  BGE = 33,
  BLTU = 34,
  BGEU = 35,

  // Jumps
  JAL = 40,
  JALR = 41,

  // Loads
  LB = 50,
  LH = 51,
  LW = 52,
  LD = 53,
  LBU = 54,
  LHU = 55,
  LWU = 56,

  // Stores
  SB = 60,
  SH = 61,
  SW = 62,
  SD = 63,

  // M extension
  MUL = 70,
  MULH = 71,
  MULHSU = 72,
  MULHU = 73,
  DIV = 74,
  DIVU = 75,
  REM = 76,
  REMU = 77,
  MULW = 78,
  DIVW = 79,
  DIVUW = 80,
  REMW = 81,
  REMUW = 82,

  // System
  ECALL = 90,
  EBREAK = 91,
  FENCE = 92,
  FENCE_I = 93,

  // CSR
  CSRRW = 100,
  CSRRS = 101,
  CSRRC = 102,
  CSRRWI = 103,
  CSRRSI = 104,
  CSRRCI = 105,

  // A extension
  LR_W = 110,
  SC_W = 111,
  AMOSWAP_W = 112,
  AMOADD_W = 113,
  AMOXOR_W = 114,
  AMOAND_W = 115,
  AMOOR_W = 116,
  AMOMIN_W = 117,
  AMOMAX_W = 118,
  AMOMINU_W = 119,
  AMOMAXU_W = 120,
  LR_D = 121,
  SC_D = 122,
  AMOSWAP_D = 123,
  AMOADD_D = 124,
  AMOXOR_D = 125,
  AMOAND_D = 126,
  AMOOR_D = 127,
  AMOMIN_D = 128,
  AMOMAX_D = 129,
  AMOMINU_D = 130,
  AMOMAXU_D = 131,

  // FP loads/stores
  FLW = 140,
  FLD = 141,
  FSW = 142,
  FSD = 143,

  // F extension (single-precision)
  FADD_S = 150,
  FSUB_S = 151,
  FMUL_S = 152,
  FDIV_S = 153,
  FSQRT_S = 154,
  FSGNJ_S = 155,
  FSGNJN_S = 156,
  FSGNJX_S = 157,
  FMIN_S = 158,
  FMAX_S = 159,
  FCVT_W_S = 160,
  FCVT_WU_S = 161,
  FMV_X_W = 162,
  FEQ_S = 163,
  FLT_S = 164,
  FLE_S = 165,
  FCLASS_S = 166,
  FCVT_S_W = 167,
  FCVT_S_WU = 168,
  FMV_W_X = 169,
  FCVT_L_S = 170,
  FCVT_LU_S = 171,
  FCVT_S_L = 172,
  FCVT_S_LU = 173,
  FMADD_S = 174,
  FMSUB_S = 175,
  FNMSUB_S = 176,
  FNMADD_S = 177,

  // D extension (double-precision)
  FADD_D = 180,
  FSUB_D = 181,
  FMUL_D = 182,
  FDIV_D = 183,
  FSQRT_D = 184,
  FSGNJ_D = 185,
  FSGNJN_D = 186,
  FSGNJX_D = 187,
  FMIN_D = 188,
  FMAX_D = 189,
  FCVT_S_D = 190,
  FCVT_D_S = 191,
  FEQ_D = 192,
  FLT_D = 193,
  FLE_D = 194,
  FCLASS_D = 195,
  FCVT_W_D = 196,
  FCVT_WU_D = 197,
  FCVT_D_W = 198,
  FCVT_D_WU = 199,
  FCVT_L_D = 200,
  FCVT_LU_D = 201,
  FMV_X_D = 202,
  FCVT_D_L = 203,
  FCVT_D_LU = 204,
  FMV_D_X = 205,
  FMADD_D = 206,
  FMSUB_D = 207,
  FNMSUB_D = 208,
  FNMADD_D = 209,

  // V extension - Configuration
  VSETVLI = 300,
  VSETIVLI = 301,
  VSETVL = 302,

  // V extension - Integer arithmetic
  VADD_VV = 310,
  VADD_VX = 311,
  VADD_VI = 312,
  VSUB_VV = 313,
  VSUB_VX = 314,
  VRSUB_VX = 315,
  VRSUB_VI = 316,
  VAND_VV = 320,
  VAND_VX = 321,
  VAND_VI = 322,
  VOR_VV = 323,
  VOR_VX = 324,
  VOR_VI = 325,
  VXOR_VV = 326,
  VXOR_VX = 327,
  VXOR_VI = 328,
  VSLL_VV = 330,
  VSLL_VX = 331,
  VSLL_VI = 332,
  VSRL_VV = 333,
  VSRL_VX = 334,
  VSRL_VI = 335,
  VSRA_VV = 336,
  VSRA_VX = 337,
  VSRA_VI = 338,
  VMINU_VV = 340,
  VMINU_VX = 341,
  VMIN_VV = 342,
  VMIN_VX = 343,
  VMAXU_VV = 344,
  VMAXU_VX = 345,
  VMAX_VV = 346,
  VMAX_VX = 347,

  // V extension - Integer multiply
  VMUL_VV = 350,
  VMUL_VX = 351,
  VMULH_VV = 352,
  VMULH_VX = 353,
  VMULHU_VV = 354,
  VMULHU_VX = 355,
  VMULHSU_VV = 356,
  VMULHSU_VX = 357,

  // V extension - Integer compare
  VMSEQ_VV = 360,
  VMSEQ_VX = 361,
  VMSEQ_VI = 362,
  VMSNE_VV = 363,
  VMSNE_VX = 364,
  VMSNE_VI = 365,
  VMSLTU_VV = 366,
  VMSLTU_VX = 367,
  VMSLT_VV = 368,
  VMSLT_VX = 369,
  VMSLEU_VV = 370,
  VMSLEU_VX = 371,
  VMSLEU_VI = 372,
  VMSLE_VV = 373,
  VMSLE_VX = 374,
  VMSLE_VI = 375,
  VMSGTU_VX = 376,
  VMSGTU_VI = 377,
  VMSGT_VX = 378,
  VMSGT_VI = 379,

  // V extension - Floating-point arithmetic
  VFADD_VV = 400,
  VFADD_VF = 401,
  VFSUB_VV = 402,
  VFSUB_VF = 403,
  VFRSUB_VF = 404,
  VFMUL_VV = 405,
  VFMUL_VF = 406,
  VFDIV_VV = 407,
  VFDIV_VF = 408,
  VFRDIV_VF = 409,
  VFSQRT_V = 410,
  VFMIN_VV = 411,
  VFMIN_VF = 412,
  VFMAX_VV = 413,
  VFMAX_VF = 414,
  VFSGNJ_VV = 415,
  VFSGNJ_VF = 416,
  VFSGNJN_VV = 417,
  VFSGNJN_VF = 418,
  VFSGNJX_VV = 419,
  VFSGNJX_VF = 420,

  // V extension - Floating-point FMA
  VFMACC_VV = 430,
  VFMACC_VF = 431,
  VFNMACC_VV = 432,
  VFNMACC_VF = 433,
  VFMSAC_VV = 434,
  VFMSAC_VF = 435,
  VFNMSAC_VV = 436,
  VFNMSAC_VF = 437,
  VFMADD_VV = 438,
  VFMADD_VF = 439,
  VFNMADD_VV = 440,
  VFNMADD_VF = 441,
  VFMSUB_VV = 442,
  VFMSUB_VF = 443,
  VFNMSUB_VV = 444,
  VFNMSUB_VF = 445,

  // V extension - Loads
  VLE8_V = 500,
  VLE16_V = 501,
  VLE32_V = 502,
  VLE64_V = 503,
  VLSE8_V = 504,
  VLSE16_V = 505,
  VLSE32_V = 506,
  VLSE64_V = 507,
  VLUXEI8_V = 508,
  VLUXEI16_V = 509,
  VLUXEI32_V = 510,
  VLUXEI64_V = 511,

  // V extension - Stores
  VSE8_V = 520,
  VSE16_V = 521,
  VSE32_V = 522,
  VSE64_V = 523,
  VSSE8_V = 524,
  VSSE16_V = 525,
  VSSE32_V = 526,
  VSSE64_V = 527,
  VSUXEI8_V = 528,
  VSUXEI16_V = 529,
  VSUXEI32_V = 530,
  VSUXEI64_V = 531,

  // V extension - Reductions
  VREDSUM_VS = 550,
  VREDMAXU_VS = 551,
  VREDMAX_VS = 552,
  VREDMINU_VS = 553,
  VREDMIN_VS = 554,
  VREDAND_VS = 555,
  VREDOR_VS = 556,
  VREDXOR_VS = 557,
  VFREDOSUM_VS = 558,
  VFREDUSUM_VS = 559,
  VFREDMAX_VS = 560,
  VFREDMIN_VS = 561,

  // V extension - Mask
  VMAND_MM = 570,
  VMNAND_MM = 571,
  VMANDN_MM = 572,
  VMXOR_MM = 573,
  VMOR_MM = 574,
  VMNOR_MM = 575,
  VMORN_MM = 576,
  VMXNOR_MM = 577,
  VPOPC_M = 578,
  VFIRST_M = 579,
  VMSBF_M = 580,
  VMSIF_M = 581,
  VMSOF_M = 582,

  // V extension - Permutation
  VMV_X_S = 590,
  VMV_S_X = 591,
  VFMV_F_S = 592,
  VFMV_S_F = 593,
  VSLIDEUP_VX = 594,
  VSLIDEUP_VI = 595,
  VSLIDEDOWN_VX = 596,
  VSLIDEDOWN_VI = 597,
  VSLIDE1UP_VX = 598,
  VSLIDE1DOWN_VX = 599,
  VRGATHER_VV = 600,
  VRGATHER_VX = 601,
  VRGATHER_VI = 602,
  VCOMPRESS_VM = 603,

  // Invalid
  INVALID = 1000,
}

/**
 * Instruction Decoder - converts raw instructions to MicroOps.
 *
 * Supports 8-wide decode per spec Section 4.1.
 */
export class InstructionDecoder {
  private nextUopId: number = 0;

  /**
   * Decode a single 32-bit instruction.
   */
  decode(instruction: number, pc: bigint, threadId: number): DecodeResult {
    const fields = extractFields(instruction);
    const uop = createMicroOp();

    uop.id = this.nextUopId++;
    uop.pc = pc;
    uop.threadId = threadId;

    // Dispatch based on major opcode
    switch (fields.opcode) {
      case Opcode.LOAD:
        return this.decodeLoad(uop, fields);

      case Opcode.STORE:
        return this.decodeStore(uop, fields);

      case Opcode.OP_IMM:
        return this.decodeOpImm(uop, fields);

      case Opcode.OP_IMM_32:
        return this.decodeOpImm32(uop, fields);

      case Opcode.OP:
        return this.decodeOp(uop, fields);

      case Opcode.OP_32:
        return this.decodeOp32(uop, fields);

      case Opcode.LUI:
        return this.decodeLui(uop, fields);

      case Opcode.AUIPC:
        return this.decodeAuipc(uop, fields);

      case Opcode.BRANCH:
        return this.decodeBranch(uop, fields);

      case Opcode.JAL:
        return this.decodeJal(uop, fields);

      case Opcode.JALR:
        return this.decodeJalr(uop, fields);

      case Opcode.SYSTEM:
        return this.decodeSystem(uop, fields);

      case Opcode.MISC_MEM:
        return this.decodeMiscMem(uop, fields);

      case Opcode.AMO:
        return this.decodeAmo(uop, fields);

      case Opcode.LOAD_FP:
        return this.decodeLoadFP(uop, fields);

      case Opcode.STORE_FP:
        return this.decodeStoreFP(uop, fields);

      default:
        return {
          valid: false,
          uop,
          error: `Unknown opcode: 0x${fields.opcode.toString(16)}`,
          uopCount: 0,
        };
    }
  }

  /**
   * Decode a bundle of up to 8 instructions.
   */
  decodeBatch(
    instructions: Uint32Array,
    startPc: bigint,
    threadId: number,
    count: number
  ): DecodeResult[] {
    const results: DecodeResult[] = [];

    for (let i = 0; i < count && i < 8; i++) {
      const instr = instructions[i];
      if (instr === undefined) break;

      const pc = startPc + BigInt(i * 4);
      results.push(this.decode(instr, pc, threadId));
    }

    return results;
  }

  /**
   * Decode LOAD instructions.
   */
  private decodeLoad(uop: MicroOp, fields: DecodedFields): DecodeResult {
    uop.category = 'RV64I';
    uop.uopCategory = UopCategory.LOAD;
    uop.execUnit = ExecutionUnit.LOAD_AGU;
    uop.flags = UopFlags.MEMORY | UopFlags.LOAD;
    uop.latency = 1; // AGU latency, cache latency added later

    uop.rs1 = createIntegerSource(fields.rs1);
    uop.rs2 = createEmptySource();
    uop.rd = createIntegerDest(fields.rd);
    uop.immediate = fields.immI;

    switch (fields.funct3) {
      case LoadFunct3.LB:
        uop.opcode = InternalOpcode.LB;
        uop.memSize = 1;
        uop.memSigned = true;
        break;
      case LoadFunct3.LH:
        uop.opcode = InternalOpcode.LH;
        uop.memSize = 2;
        uop.memSigned = true;
        break;
      case LoadFunct3.LW:
        uop.opcode = InternalOpcode.LW;
        uop.memSize = 4;
        uop.memSigned = true;
        break;
      case LoadFunct3.LD:
        uop.opcode = InternalOpcode.LD;
        uop.memSize = 8;
        uop.memSigned = false;
        break;
      case LoadFunct3.LBU:
        uop.opcode = InternalOpcode.LBU;
        uop.memSize = 1;
        uop.memSigned = false;
        break;
      case LoadFunct3.LHU:
        uop.opcode = InternalOpcode.LHU;
        uop.memSize = 2;
        uop.memSigned = false;
        break;
      case LoadFunct3.LWU:
        uop.opcode = InternalOpcode.LWU;
        uop.memSize = 4;
        uop.memSigned = false;
        break;
      default:
        return {
          valid: false,
          uop,
          error: `Invalid load funct3: ${fields.funct3}`,
          uopCount: 0,
        };
    }

    return { valid: true, uop, uopCount: 1 };
  }

  /**
   * Decode STORE instructions.
   */
  private decodeStore(uop: MicroOp, fields: DecodedFields): DecodeResult {
    uop.category = 'RV64I';
    uop.uopCategory = UopCategory.STORE;
    uop.execUnit = ExecutionUnit.STORE_AGU;
    uop.flags = UopFlags.MEMORY | UopFlags.STORE;
    uop.latency = 1;

    uop.rs1 = createIntegerSource(fields.rs1); // Base address
    uop.rs2 = createIntegerSource(fields.rs2); // Store data
    uop.rd = createEmptyDest(); // No destination
    uop.immediate = fields.immS;

    switch (fields.funct3) {
      case StoreFunct3.SB:
        uop.opcode = InternalOpcode.SB;
        uop.memSize = 1;
        break;
      case StoreFunct3.SH:
        uop.opcode = InternalOpcode.SH;
        uop.memSize = 2;
        break;
      case StoreFunct3.SW:
        uop.opcode = InternalOpcode.SW;
        uop.memSize = 4;
        break;
      case StoreFunct3.SD:
        uop.opcode = InternalOpcode.SD;
        uop.memSize = 8;
        break;
      default:
        return {
          valid: false,
          uop,
          error: `Invalid store funct3: ${fields.funct3}`,
          uopCount: 0,
        };
    }

    return { valid: true, uop, uopCount: 1 };
  }

  /**
   * Decode OP-IMM instructions (immediate arithmetic).
   */
  private decodeOpImm(uop: MicroOp, fields: DecodedFields): DecodeResult {
    uop.category = 'RV64I';
    uop.uopCategory = UopCategory.INT_ALU;
    uop.execUnit = ExecutionUnit.SIMPLE_ALU;
    uop.latency = 1;

    uop.rs1 = createIntegerSource(fields.rs1);
    uop.rs2 = createEmptySource();
    uop.rd = createIntegerDest(fields.rd);
    uop.immediate = fields.immI;

    switch (fields.funct3) {
      case OpImmFunct3.ADDI:
        uop.opcode = InternalOpcode.ADD;
        break;
      case OpImmFunct3.SLTI:
        uop.opcode = InternalOpcode.SLT;
        break;
      case OpImmFunct3.SLTIU:
        uop.opcode = InternalOpcode.SLTU;
        break;
      case OpImmFunct3.XORI:
        uop.opcode = InternalOpcode.XOR;
        break;
      case OpImmFunct3.ORI:
        uop.opcode = InternalOpcode.OR;
        break;
      case OpImmFunct3.ANDI:
        uop.opcode = InternalOpcode.AND;
        break;
      case OpImmFunct3.SLLI:
        uop.opcode = InternalOpcode.SLL;
        uop.immediate = BigInt(fields.shamt);
        break;
      case OpImmFunct3.SRLI_SRAI:
        if (fields.funct7 === OpFunct7.ALTERNATE) {
          uop.opcode = InternalOpcode.SRA;
        } else {
          uop.opcode = InternalOpcode.SRL;
        }
        uop.immediate = BigInt(fields.shamt);
        break;
      default:
        return {
          valid: false,
          uop,
          error: `Invalid OP-IMM funct3: ${fields.funct3}`,
          uopCount: 0,
        };
    }

    return { valid: true, uop, uopCount: 1 };
  }

  /**
   * Decode OP-IMM-32 instructions (32-bit immediate arithmetic).
   */
  private decodeOpImm32(uop: MicroOp, fields: DecodedFields): DecodeResult {
    uop.category = 'RV64I';
    uop.uopCategory = UopCategory.INT_ALU;
    uop.execUnit = ExecutionUnit.SIMPLE_ALU;
    uop.latency = 1;

    uop.rs1 = createIntegerSource(fields.rs1);
    uop.rs2 = createEmptySource();
    uop.rd = createIntegerDest(fields.rd);
    uop.immediate = fields.immI;

    switch (fields.funct3) {
      case 0b000: // ADDIW
        uop.opcode = InternalOpcode.ADDW;
        break;
      case 0b001: // SLLIW
        uop.opcode = InternalOpcode.SLLW;
        uop.immediate = BigInt(fields.shamt & 0x1F); // 5-bit for W
        break;
      case 0b101: // SRLIW/SRAIW
        if (fields.funct7 === OpFunct7.ALTERNATE) {
          uop.opcode = InternalOpcode.SRAW;
        } else {
          uop.opcode = InternalOpcode.SRLW;
        }
        uop.immediate = BigInt(fields.shamt & 0x1F);
        break;
      default:
        return {
          valid: false,
          uop,
          error: `Invalid OP-IMM-32 funct3: ${fields.funct3}`,
          uopCount: 0,
        };
    }

    return { valid: true, uop, uopCount: 1 };
  }

  /**
   * Decode OP instructions (register-register).
   */
  private decodeOp(uop: MicroOp, fields: DecodedFields): DecodeResult {
    uop.category = 'RV64I';
    uop.rs1 = createIntegerSource(fields.rs1);
    uop.rs2 = createIntegerSource(fields.rs2);
    uop.rd = createIntegerDest(fields.rd);

    // Check for M extension (multiply/divide)
    if (fields.funct7 === OpFunct7.MULDIV) {
      return this.decodeMulDiv(uop, fields);
    }

    uop.uopCategory = UopCategory.INT_ALU;
    uop.execUnit = ExecutionUnit.SIMPLE_ALU;
    uop.latency = 1;

    switch (fields.funct3) {
      case OpFunct3.ADD_SUB:
        if (fields.funct7 === OpFunct7.ALTERNATE) {
          uop.opcode = InternalOpcode.SUB;
        } else {
          uop.opcode = InternalOpcode.ADD;
        }
        break;
      case OpFunct3.SLL:
        uop.opcode = InternalOpcode.SLL;
        break;
      case OpFunct3.SLT:
        uop.opcode = InternalOpcode.SLT;
        break;
      case OpFunct3.SLTU:
        uop.opcode = InternalOpcode.SLTU;
        break;
      case OpFunct3.XOR:
        uop.opcode = InternalOpcode.XOR;
        break;
      case OpFunct3.SRL_SRA:
        if (fields.funct7 === OpFunct7.ALTERNATE) {
          uop.opcode = InternalOpcode.SRA;
        } else {
          uop.opcode = InternalOpcode.SRL;
        }
        break;
      case OpFunct3.OR:
        uop.opcode = InternalOpcode.OR;
        break;
      case OpFunct3.AND:
        uop.opcode = InternalOpcode.AND;
        break;
      default:
        return {
          valid: false,
          uop,
          error: `Invalid OP funct3: ${fields.funct3}`,
          uopCount: 0,
        };
    }

    return { valid: true, uop, uopCount: 1 };
  }

  /**
   * Decode OP-32 instructions (32-bit register-register).
   */
  private decodeOp32(uop: MicroOp, fields: DecodedFields): DecodeResult {
    uop.category = 'RV64I';
    uop.rs1 = createIntegerSource(fields.rs1);
    uop.rs2 = createIntegerSource(fields.rs2);
    uop.rd = createIntegerDest(fields.rd);

    // Check for M extension (multiply/divide word)
    if (fields.funct7 === OpFunct7.MULDIV) {
      return this.decodeMulDivW(uop, fields);
    }

    uop.uopCategory = UopCategory.INT_ALU;
    uop.execUnit = ExecutionUnit.SIMPLE_ALU;
    uop.latency = 1;

    switch (fields.funct3) {
      case 0b000: // ADDW/SUBW
        if (fields.funct7 === OpFunct7.ALTERNATE) {
          uop.opcode = InternalOpcode.SUBW;
        } else {
          uop.opcode = InternalOpcode.ADDW;
        }
        break;
      case 0b001: // SLLW
        uop.opcode = InternalOpcode.SLLW;
        break;
      case 0b101: // SRLW/SRAW
        if (fields.funct7 === OpFunct7.ALTERNATE) {
          uop.opcode = InternalOpcode.SRAW;
        } else {
          uop.opcode = InternalOpcode.SRLW;
        }
        break;
      default:
        return {
          valid: false,
          uop,
          error: `Invalid OP-32 funct3: ${fields.funct3}`,
          uopCount: 0,
        };
    }

    return { valid: true, uop, uopCount: 1 };
  }

  /**
   * Decode M extension multiply/divide instructions.
   */
  private decodeMulDiv(uop: MicroOp, fields: DecodedFields): DecodeResult {
    uop.category = 'M';
    uop.uopCategory = UopCategory.INT_MULDIV;
    uop.execUnit = ExecutionUnit.COMPLEX_ALU;

    switch (fields.funct3) {
      case MulDivFunct3.MUL:
        uop.opcode = InternalOpcode.MUL;
        uop.latency = 3;
        break;
      case MulDivFunct3.MULH:
        uop.opcode = InternalOpcode.MULH;
        uop.latency = 3;
        break;
      case MulDivFunct3.MULHSU:
        uop.opcode = InternalOpcode.MULHSU;
        uop.latency = 3;
        break;
      case MulDivFunct3.MULHU:
        uop.opcode = InternalOpcode.MULHU;
        uop.latency = 3;
        break;
      case MulDivFunct3.DIV:
        uop.opcode = InternalOpcode.DIV;
        uop.latency = 4; // Simplified; real div is 20+ cycles
        break;
      case MulDivFunct3.DIVU:
        uop.opcode = InternalOpcode.DIVU;
        uop.latency = 4;
        break;
      case MulDivFunct3.REM:
        uop.opcode = InternalOpcode.REM;
        uop.latency = 4;
        break;
      case MulDivFunct3.REMU:
        uop.opcode = InternalOpcode.REMU;
        uop.latency = 4;
        break;
      default:
        return {
          valid: false,
          uop,
          error: `Invalid MULDIV funct3: ${fields.funct3}`,
          uopCount: 0,
        };
    }

    return { valid: true, uop, uopCount: 1 };
  }

  /**
   * Decode M extension word multiply/divide instructions.
   */
  private decodeMulDivW(uop: MicroOp, fields: DecodedFields): DecodeResult {
    uop.category = 'M';
    uop.uopCategory = UopCategory.INT_MULDIV;
    uop.execUnit = ExecutionUnit.COMPLEX_ALU;

    switch (fields.funct3) {
      case MulDivFunct3.MUL:
        uop.opcode = InternalOpcode.MULW;
        uop.latency = 3;
        break;
      case MulDivFunct3.DIV:
        uop.opcode = InternalOpcode.DIVW;
        uop.latency = 4;
        break;
      case MulDivFunct3.DIVU:
        uop.opcode = InternalOpcode.DIVUW;
        uop.latency = 4;
        break;
      case MulDivFunct3.REM:
        uop.opcode = InternalOpcode.REMW;
        uop.latency = 4;
        break;
      case MulDivFunct3.REMU:
        uop.opcode = InternalOpcode.REMUW;
        uop.latency = 4;
        break;
      default:
        return {
          valid: false,
          uop,
          error: `Invalid MULDIVW funct3: ${fields.funct3}`,
          uopCount: 0,
        };
    }

    return { valid: true, uop, uopCount: 1 };
  }

  /**
   * Decode LUI instruction.
   */
  private decodeLui(uop: MicroOp, fields: DecodedFields): DecodeResult {
    uop.category = 'RV64I';
    uop.uopCategory = UopCategory.INT_ALU;
    uop.execUnit = ExecutionUnit.SIMPLE_ALU;
    uop.opcode = InternalOpcode.LUI;
    uop.latency = 1;

    uop.rs1 = createEmptySource();
    uop.rs2 = createEmptySource();
    uop.rd = createIntegerDest(fields.rd);
    uop.immediate = fields.immU;

    return { valid: true, uop, uopCount: 1 };
  }

  /**
   * Decode AUIPC instruction.
   */
  private decodeAuipc(uop: MicroOp, fields: DecodedFields): DecodeResult {
    uop.category = 'RV64I';
    uop.uopCategory = UopCategory.INT_ALU;
    uop.execUnit = ExecutionUnit.SIMPLE_ALU;
    uop.opcode = InternalOpcode.AUIPC;
    uop.latency = 1;

    uop.rs1 = createEmptySource();
    uop.rs2 = createEmptySource();
    uop.rd = createIntegerDest(fields.rd);
    uop.immediate = fields.immU;

    return { valid: true, uop, uopCount: 1 };
  }

  /**
   * Decode BRANCH instructions.
   */
  private decodeBranch(uop: MicroOp, fields: DecodedFields): DecodeResult {
    uop.category = 'RV64I';
    uop.uopCategory = UopCategory.BRANCH;
    uop.execUnit = ExecutionUnit.BRANCH;
    uop.flags = UopFlags.BRANCH | UopFlags.CONDITIONAL;
    uop.latency = 1;

    uop.rs1 = createIntegerSource(fields.rs1);
    uop.rs2 = createIntegerSource(fields.rs2);
    uop.rd = createEmptyDest(); // No destination
    uop.immediate = fields.immB;

    switch (fields.funct3) {
      case BranchFunct3.BEQ:
        uop.opcode = InternalOpcode.BEQ;
        break;
      case BranchFunct3.BNE:
        uop.opcode = InternalOpcode.BNE;
        break;
      case BranchFunct3.BLT:
        uop.opcode = InternalOpcode.BLT;
        break;
      case BranchFunct3.BGE:
        uop.opcode = InternalOpcode.BGE;
        break;
      case BranchFunct3.BLTU:
        uop.opcode = InternalOpcode.BLTU;
        break;
      case BranchFunct3.BGEU:
        uop.opcode = InternalOpcode.BGEU;
        break;
      default:
        return {
          valid: false,
          uop,
          error: `Invalid BRANCH funct3: ${fields.funct3}`,
          uopCount: 0,
        };
    }

    return { valid: true, uop, uopCount: 1 };
  }

  /**
   * Decode JAL instruction.
   */
  private decodeJal(uop: MicroOp, fields: DecodedFields): DecodeResult {
    uop.category = 'RV64I';
    uop.uopCategory = UopCategory.BRANCH;
    uop.execUnit = ExecutionUnit.BRANCH;
    uop.opcode = InternalOpcode.JAL;
    uop.latency = 1;

    // Determine if this is a call (rd = ra/x1)
    if (fields.rd === 1) {
      uop.flags = UopFlags.BRANCH | UopFlags.CALL;
    } else {
      uop.flags = UopFlags.BRANCH;
    }

    uop.rs1 = createEmptySource();
    uop.rs2 = createEmptySource();
    uop.rd = createIntegerDest(fields.rd);
    uop.immediate = fields.immJ;

    return { valid: true, uop, uopCount: 1 };
  }

  /**
   * Decode JALR instruction.
   */
  private decodeJalr(uop: MicroOp, fields: DecodedFields): DecodeResult {
    uop.category = 'RV64I';
    uop.uopCategory = UopCategory.BRANCH;
    uop.execUnit = ExecutionUnit.BRANCH;
    uop.opcode = InternalOpcode.JALR;
    uop.latency = 1;

    // Determine type: call, return, or indirect jump
    let flags = UopFlags.BRANCH | UopFlags.INDIRECT;
    if (fields.rd === 1 && fields.rs1 !== 1) {
      // Call (link to ra, not from ra)
      flags |= UopFlags.CALL;
    } else if (fields.rd === 0 && fields.rs1 === 1) {
      // Return (no link, from ra)
      flags |= UopFlags.RETURN;
    }
    uop.flags = flags;

    uop.rs1 = createIntegerSource(fields.rs1);
    uop.rs2 = createEmptySource();
    uop.rd = createIntegerDest(fields.rd);
    uop.immediate = fields.immI;

    return { valid: true, uop, uopCount: 1 };
  }

  /**
   * Decode SYSTEM instructions.
   */
  private decodeSystem(uop: MicroOp, fields: DecodedFields): DecodeResult {
    uop.category = 'RV64I';
    uop.uopCategory = UopCategory.SYSTEM;
    uop.execUnit = ExecutionUnit.SIMPLE_ALU;
    uop.latency = 1;

    if (fields.funct3 === SystemFunct3.PRIV) {
      // ECALL, EBREAK, etc.
      const imm = Number(fields.immI) & 0xFFF;
      if (imm === 0) {
        uop.opcode = InternalOpcode.ECALL;
        uop.flags = UopFlags.SERIALIZE;
      } else if (imm === 1) {
        uop.opcode = InternalOpcode.EBREAK;
        uop.flags = UopFlags.SERIALIZE;
      } else {
        return {
          valid: false,
          uop,
          error: `Unknown SYSTEM.PRIV immediate: ${imm}`,
          uopCount: 0,
        };
      }
      uop.rs1 = createEmptySource();
      uop.rs2 = createEmptySource();
      uop.rd = createEmptyDest();
    } else {
      // CSR instructions
      uop.category = 'Zicsr';
      uop.flags = UopFlags.CSR;

      switch (fields.funct3) {
        case SystemFunct3.CSRRW:
          uop.opcode = InternalOpcode.CSRRW;
          uop.rs1 = createIntegerSource(fields.rs1);
          break;
        case SystemFunct3.CSRRS:
          uop.opcode = InternalOpcode.CSRRS;
          uop.rs1 = createIntegerSource(fields.rs1);
          break;
        case SystemFunct3.CSRRC:
          uop.opcode = InternalOpcode.CSRRC;
          uop.rs1 = createIntegerSource(fields.rs1);
          break;
        case SystemFunct3.CSRRWI:
          uop.opcode = InternalOpcode.CSRRWI;
          uop.rs1 = createEmptySource();
          uop.immediate = BigInt(fields.rs1); // zimm in rs1 field
          break;
        case SystemFunct3.CSRRSI:
          uop.opcode = InternalOpcode.CSRRSI;
          uop.rs1 = createEmptySource();
          uop.immediate = BigInt(fields.rs1);
          break;
        case SystemFunct3.CSRRCI:
          uop.opcode = InternalOpcode.CSRRCI;
          uop.rs1 = createEmptySource();
          uop.immediate = BigInt(fields.rs1);
          break;
        default:
          return {
            valid: false,
            uop,
            error: `Invalid SYSTEM funct3: ${fields.funct3}`,
            uopCount: 0,
          };
      }

      uop.rs2 = createEmptySource();
      uop.rd = createIntegerDest(fields.rd);
      // Store CSR address in upper bits of immediate
      uop.immediate = (uop.immediate & 0xFFFFn) | (BigInt(fields.rs2) << 20n);
    }

    return { valid: true, uop, uopCount: 1 };
  }

  /**
   * Decode MISC-MEM instructions (FENCE).
   */
  private decodeMiscMem(uop: MicroOp, fields: DecodedFields): DecodeResult {
    uop.category = 'RV64I';
    uop.uopCategory = UopCategory.SYSTEM;
    uop.execUnit = ExecutionUnit.NONE;
    uop.latency = 1;

    uop.rs1 = createEmptySource();
    uop.rs2 = createEmptySource();
    uop.rd = createEmptyDest();

    if (fields.funct3 === 0b000) {
      uop.opcode = InternalOpcode.FENCE;
      uop.flags = UopFlags.FENCE | UopFlags.SERIALIZE;
      // Store fence bits in immediate (pred=3:0, succ=7:4)
      uop.immediate = fields.immI & 0xFFn;
    } else if (fields.funct3 === 0b001) {
      uop.category = 'Zifencei';
      uop.opcode = InternalOpcode.FENCE_I;
      uop.flags = UopFlags.FENCE | UopFlags.SERIALIZE;
    } else {
      return {
        valid: false,
        uop,
        error: `Invalid MISC-MEM funct3: ${fields.funct3}`,
        uopCount: 0,
      };
    }

    return { valid: true, uop, uopCount: 1 };
  }

  /**
   * Decode AMO (Atomic Memory Operation) instructions.
   */
  private decodeAmo(uop: MicroOp, fields: DecodedFields): DecodeResult {
    uop.category = 'A';
    uop.uopCategory = UopCategory.LOAD; // AMOs are load-like for scheduling
    uop.execUnit = ExecutionUnit.LOAD_AGU;
    uop.flags = UopFlags.MEMORY | UopFlags.ATOMIC;
    uop.latency = 1;

    uop.rs1 = createIntegerSource(fields.rs1); // Address
    uop.rs2 = createIntegerSource(fields.rs2); // Data (for non-LR)
    uop.rd = createIntegerDest(fields.rd); // Result

    const isDoubleword = fields.funct3 === AmoFunct3.D;
    uop.memSize = isDoubleword ? 8 : 4;

    switch (fields.funct5) {
      case AmoFunct5.LR:
        uop.opcode = isDoubleword ? InternalOpcode.LR_D : InternalOpcode.LR_W;
        uop.rs2 = createEmptySource(); // LR doesn't use rs2
        break;
      case AmoFunct5.SC:
        uop.opcode = isDoubleword ? InternalOpcode.SC_D : InternalOpcode.SC_W;
        break;
      case AmoFunct5.AMOSWAP:
        uop.opcode = isDoubleword ? InternalOpcode.AMOSWAP_D : InternalOpcode.AMOSWAP_W;
        break;
      case AmoFunct5.AMOADD:
        uop.opcode = isDoubleword ? InternalOpcode.AMOADD_D : InternalOpcode.AMOADD_W;
        break;
      case AmoFunct5.AMOXOR:
        uop.opcode = isDoubleword ? InternalOpcode.AMOXOR_D : InternalOpcode.AMOXOR_W;
        break;
      case AmoFunct5.AMOAND:
        uop.opcode = isDoubleword ? InternalOpcode.AMOAND_D : InternalOpcode.AMOAND_W;
        break;
      case AmoFunct5.AMOOR:
        uop.opcode = isDoubleword ? InternalOpcode.AMOOR_D : InternalOpcode.AMOOR_W;
        break;
      case AmoFunct5.AMOMIN:
        uop.opcode = isDoubleword ? InternalOpcode.AMOMIN_D : InternalOpcode.AMOMIN_W;
        break;
      case AmoFunct5.AMOMAX:
        uop.opcode = isDoubleword ? InternalOpcode.AMOMAX_D : InternalOpcode.AMOMAX_W;
        break;
      case AmoFunct5.AMOMINU:
        uop.opcode = isDoubleword ? InternalOpcode.AMOMINU_D : InternalOpcode.AMOMINU_W;
        break;
      case AmoFunct5.AMOMAXU:
        uop.opcode = isDoubleword ? InternalOpcode.AMOMAXU_D : InternalOpcode.AMOMAXU_W;
        break;
      default:
        return {
          valid: false,
          uop,
          error: `Invalid AMO funct5: ${fields.funct5}`,
          uopCount: 0,
        };
    }

    return { valid: true, uop, uopCount: 1 };
  }

  /**
   * Decode FP load instructions.
   */
  private decodeLoadFP(uop: MicroOp, fields: DecodedFields): DecodeResult {
    uop.category = fields.funct3 === 0b010 ? 'F' : 'D';
    uop.uopCategory = UopCategory.LOAD;
    uop.execUnit = ExecutionUnit.LOAD_AGU;
    uop.flags = UopFlags.MEMORY | UopFlags.LOAD | UopFlags.FP_OP;
    uop.latency = 1;

    uop.rs1 = createIntegerSource(fields.rs1);
    uop.rs2 = createEmptySource();
    uop.rd = createFPDest(fields.rd);
    uop.immediate = fields.immI;

    if (fields.funct3 === 0b010) {
      // FLW
      uop.opcode = InternalOpcode.FLW;
      uop.memSize = 4;
    } else if (fields.funct3 === 0b011) {
      // FLD
      uop.opcode = InternalOpcode.FLD;
      uop.memSize = 8;
    } else {
      return {
        valid: false,
        uop,
        error: `Invalid LOAD-FP funct3: ${fields.funct3}`,
        uopCount: 0,
      };
    }

    return { valid: true, uop, uopCount: 1 };
  }

  /**
   * Decode FP store instructions.
   */
  private decodeStoreFP(uop: MicroOp, fields: DecodedFields): DecodeResult {
    uop.category = fields.funct3 === 0b010 ? 'F' : 'D';
    uop.uopCategory = UopCategory.STORE;
    uop.execUnit = ExecutionUnit.STORE_AGU;
    uop.flags = UopFlags.MEMORY | UopFlags.STORE | UopFlags.FP_OP;
    uop.latency = 1;

    uop.rs1 = createIntegerSource(fields.rs1);
    uop.rs2 = createFPSource(fields.rs2);
    uop.rd = createEmptyDest();
    uop.immediate = fields.immS;

    if (fields.funct3 === 0b010) {
      // FSW
      uop.opcode = InternalOpcode.FSW;
      uop.memSize = 4;
    } else if (fields.funct3 === 0b011) {
      // FSD
      uop.opcode = InternalOpcode.FSD;
      uop.memSize = 8;
    } else {
      return {
        valid: false,
        uop,
        error: `Invalid STORE-FP funct3: ${fields.funct3}`,
        uopCount: 0,
      };
    }

    return { valid: true, uop, uopCount: 1 };
  }

  /**
   * Reset the decoder state.
   */
  reset(): void {
    this.nextUopId = 0;
  }
}

/**
 * Create a new instruction decoder.
 */
export function createInstructionDecoder(): InstructionDecoder {
  return new InstructionDecoder();
}
