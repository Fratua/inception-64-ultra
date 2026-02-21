// ABOUTME: RISC-V instruction encoding and decoding utilities.
// ABOUTME: Supports R, I, S, B, U, J instruction formats and compressed (C) instructions.

import { Opcode, CompressedOpcode } from './opcodes';

/**
 * RISC-V instruction formats.
 */
export type InstructionFormat = 'R' | 'I' | 'S' | 'B' | 'U' | 'J' | 'R4' | 'C';

/**
 * Base instruction interface with common fields.
 */
export interface InstructionBase {
  raw: number;
  opcode: number;
  format: InstructionFormat;
  isCompressed: boolean;
}

/**
 * R-format instruction (register-register operations).
 * Used by: ADD, SUB, SLL, SLT, SLTU, XOR, SRL, SRA, OR, AND, MUL, DIV, etc.
 *
 * Layout: | funct7 (7) | rs2 (5) | rs1 (5) | funct3 (3) | rd (5) | opcode (7) |
 */
export interface RFormatInstruction extends InstructionBase {
  format: 'R';
  rd: number;
  rs1: number;
  rs2: number;
  funct3: number;
  funct7: number;
}

/**
 * I-format instruction (immediate operations, loads, JALR).
 * Used by: ADDI, SLTI, XORI, ORI, ANDI, LB, LH, LW, LD, JALR, etc.
 *
 * Layout: | imm[11:0] (12) | rs1 (5) | funct3 (3) | rd (5) | opcode (7) |
 */
export interface IFormatInstruction extends InstructionBase {
  format: 'I';
  rd: number;
  rs1: number;
  funct3: number;
  imm: number; // Sign-extended 12-bit immediate
}

/**
 * S-format instruction (stores).
 * Used by: SB, SH, SW, SD
 *
 * Layout: | imm[11:5] (7) | rs2 (5) | rs1 (5) | funct3 (3) | imm[4:0] (5) | opcode (7) |
 */
export interface SFormatInstruction extends InstructionBase {
  format: 'S';
  rs1: number;
  rs2: number;
  funct3: number;
  imm: number; // Sign-extended 12-bit immediate
}

/**
 * B-format instruction (conditional branches).
 * Used by: BEQ, BNE, BLT, BGE, BLTU, BGEU
 *
 * Layout: | imm[12|10:5] (7) | rs2 (5) | rs1 (5) | funct3 (3) | imm[4:1|11] (5) | opcode (7) |
 */
export interface BFormatInstruction extends InstructionBase {
  format: 'B';
  rs1: number;
  rs2: number;
  funct3: number;
  imm: number; // Sign-extended 13-bit immediate (bit 0 always 0)
}

/**
 * U-format instruction (upper immediate).
 * Used by: LUI, AUIPC
 *
 * Layout: | imm[31:12] (20) | rd (5) | opcode (7) |
 */
export interface UFormatInstruction extends InstructionBase {
  format: 'U';
  rd: number;
  imm: number; // Upper 20 bits, shifted left by 12
}

/**
 * J-format instruction (unconditional jumps).
 * Used by: JAL
 *
 * Layout: | imm[20|10:1|11|19:12] (20) | rd (5) | opcode (7) |
 */
export interface JFormatInstruction extends InstructionBase {
  format: 'J';
  rd: number;
  imm: number; // Sign-extended 21-bit immediate (bit 0 always 0)
}

/**
 * R4-format instruction (floating-point fused multiply-add).
 * Used by: FMADD, FMSUB, FNMSUB, FNMADD
 *
 * Layout: | rs3 (5) | fmt (2) | rs2 (5) | rs1 (5) | rm (3) | rd (5) | opcode (7) |
 */
export interface R4FormatInstruction extends InstructionBase {
  format: 'R4';
  rd: number;
  rs1: number;
  rs2: number;
  rs3: number;
  rm: number;  // Rounding mode
  fmt: number; // Format (S=0, D=1)
}

/**
 * Compressed instruction (16-bit).
 */
export interface CompressedInstruction extends InstructionBase {
  format: 'C';
  isCompressed: true;
  quadrant: number;
  funct3: number;
  // Fields vary by instruction
}

export type DecodedInstruction =
  | RFormatInstruction
  | IFormatInstruction
  | SFormatInstruction
  | BFormatInstruction
  | UFormatInstruction
  | JFormatInstruction
  | R4FormatInstruction
  | CompressedInstruction;

/**
 * Sign-extend a value from a given bit width to 32 bits.
 */
export function signExtend(value: number, bits: number): number {
  const mask = 1 << (bits - 1);
  return (value ^ mask) - mask;
}

/**
 * Sign-extend a value to 64 bits (as bigint).
 */
export function signExtend64(value: number, bits: number): bigint {
  const mask = 1 << (bits - 1);
  const extended = (value ^ mask) - mask;
  return BigInt(extended);
}

/**
 * Extract bits from an instruction word.
 */
export function extractBits(value: number, high: number, low: number): number {
  const mask = (1 << (high - low + 1)) - 1;
  return (value >>> low) & mask;
}

/**
 * Check if an instruction is compressed (16-bit).
 */
export function isCompressedInstruction(raw: number): boolean {
  // Compressed instructions have bits [1:0] != 0b11
  return (raw & 0b11) !== 0b11;
}

/**
 * Decode a 32-bit RISC-V instruction.
 */
export function decodeInstruction(raw: number): DecodedInstruction {
  // Check for compressed instruction
  if (isCompressedInstruction(raw)) {
    return decodeCompressedInstruction(raw & 0xFFFF);
  }

  const opcode = extractBits(raw, 6, 0);

  // Determine format based on opcode
  switch (opcode) {
    case Opcode.OP:
    case Opcode.OP_32:
    case Opcode.OP_FP:
    case Opcode.AMO:
      return decodeRFormat(raw, opcode);

    case Opcode.OP_IMM:
    case Opcode.OP_IMM_32:
    case Opcode.LOAD:
    case Opcode.LOAD_FP:
    case Opcode.JALR:
    case Opcode.SYSTEM:
    case Opcode.MISC_MEM:
      return decodeIFormat(raw, opcode);

    case Opcode.STORE:
    case Opcode.STORE_FP:
      return decodeSFormat(raw, opcode);

    case Opcode.BRANCH:
      return decodeBFormat(raw, opcode);

    case Opcode.LUI:
    case Opcode.AUIPC:
      return decodeUFormat(raw, opcode);

    case Opcode.JAL:
      return decodeJFormat(raw, opcode);

    case Opcode.MADD:
    case Opcode.MSUB:
    case Opcode.NMSUB:
    case Opcode.NMADD:
      return decodeR4Format(raw, opcode);

    case Opcode.OP_V:
      // Vector instructions use various formats
      return decodeRFormat(raw, opcode);

    default:
      // Unknown opcode, decode as R-format for debugging
      return decodeRFormat(raw, opcode);
  }
}

/**
 * Decode R-format instruction.
 */
function decodeRFormat(raw: number, opcode: number): RFormatInstruction {
  return {
    raw,
    opcode,
    format: 'R',
    isCompressed: false,
    rd: extractBits(raw, 11, 7),
    funct3: extractBits(raw, 14, 12),
    rs1: extractBits(raw, 19, 15),
    rs2: extractBits(raw, 24, 20),
    funct7: extractBits(raw, 31, 25),
  };
}

/**
 * Decode I-format instruction.
 */
function decodeIFormat(raw: number, opcode: number): IFormatInstruction {
  const immRaw = extractBits(raw, 31, 20);
  return {
    raw,
    opcode,
    format: 'I',
    isCompressed: false,
    rd: extractBits(raw, 11, 7),
    funct3: extractBits(raw, 14, 12),
    rs1: extractBits(raw, 19, 15),
    imm: signExtend(immRaw, 12),
  };
}

/**
 * Decode S-format instruction.
 */
function decodeSFormat(raw: number, opcode: number): SFormatInstruction {
  const immLow = extractBits(raw, 11, 7);
  const immHigh = extractBits(raw, 31, 25);
  const immRaw = (immHigh << 5) | immLow;
  return {
    raw,
    opcode,
    format: 'S',
    isCompressed: false,
    funct3: extractBits(raw, 14, 12),
    rs1: extractBits(raw, 19, 15),
    rs2: extractBits(raw, 24, 20),
    imm: signExtend(immRaw, 12),
  };
}

/**
 * Decode B-format instruction.
 */
function decodeBFormat(raw: number, opcode: number): BFormatInstruction {
  // imm[12|10:5] in bits 31:25, imm[4:1|11] in bits 11:7
  const imm11 = extractBits(raw, 7, 7);
  const imm4_1 = extractBits(raw, 11, 8);
  const imm10_5 = extractBits(raw, 30, 25);
  const imm12 = extractBits(raw, 31, 31);
  const immRaw = (imm12 << 12) | (imm11 << 11) | (imm10_5 << 5) | (imm4_1 << 1);
  return {
    raw,
    opcode,
    format: 'B',
    isCompressed: false,
    funct3: extractBits(raw, 14, 12),
    rs1: extractBits(raw, 19, 15),
    rs2: extractBits(raw, 24, 20),
    imm: signExtend(immRaw, 13),
  };
}

/**
 * Decode U-format instruction.
 */
function decodeUFormat(raw: number, opcode: number): UFormatInstruction {
  // imm[31:12] stored in bits 31:12, already in correct position
  const imm = raw & 0xFFFFF000;
  return {
    raw,
    opcode,
    format: 'U',
    isCompressed: false,
    rd: extractBits(raw, 11, 7),
    imm: signExtend(imm >>> 0, 32), // Sign extend the 32-bit value
  };
}

/**
 * Decode J-format instruction.
 */
function decodeJFormat(raw: number, opcode: number): JFormatInstruction {
  // imm[20|10:1|11|19:12] in bits 31:12
  const imm19_12 = extractBits(raw, 19, 12);
  const imm11 = extractBits(raw, 20, 20);
  const imm10_1 = extractBits(raw, 30, 21);
  const imm20 = extractBits(raw, 31, 31);
  const immRaw = (imm20 << 20) | (imm19_12 << 12) | (imm11 << 11) | (imm10_1 << 1);
  return {
    raw,
    opcode,
    format: 'J',
    isCompressed: false,
    rd: extractBits(raw, 11, 7),
    imm: signExtend(immRaw, 21),
  };
}

/**
 * Decode R4-format instruction (FP fused multiply-add).
 */
function decodeR4Format(raw: number, opcode: number): R4FormatInstruction {
  return {
    raw,
    opcode,
    format: 'R4',
    isCompressed: false,
    rd: extractBits(raw, 11, 7),
    rm: extractBits(raw, 14, 12),
    rs1: extractBits(raw, 19, 15),
    rs2: extractBits(raw, 24, 20),
    fmt: extractBits(raw, 26, 25),
    rs3: extractBits(raw, 31, 27),
  };
}

/**
 * Decode compressed (16-bit) instruction.
 */
function decodeCompressedInstruction(raw: number): CompressedInstruction {
  const quadrant = raw & 0b11;
  const funct3 = extractBits(raw, 15, 13);

  return {
    raw,
    opcode: quadrant,
    format: 'C',
    isCompressed: true,
    quadrant,
    funct3,
  };
}

/**
 * Encode an R-format instruction.
 */
export function encodeRFormat(
  opcode: number,
  rd: number,
  funct3: number,
  rs1: number,
  rs2: number,
  funct7: number
): number {
  return (
    (funct7 << 25) |
    (rs2 << 20) |
    (rs1 << 15) |
    (funct3 << 12) |
    (rd << 7) |
    opcode
  );
}

/**
 * Encode an I-format instruction.
 */
export function encodeIFormat(
  opcode: number,
  rd: number,
  funct3: number,
  rs1: number,
  imm: number
): number {
  return (
    ((imm & 0xFFF) << 20) |
    (rs1 << 15) |
    (funct3 << 12) |
    (rd << 7) |
    opcode
  );
}

/**
 * Encode an S-format instruction.
 */
export function encodeSFormat(
  opcode: number,
  funct3: number,
  rs1: number,
  rs2: number,
  imm: number
): number {
  const immLow = imm & 0x1F;
  const immHigh = (imm >> 5) & 0x7F;
  return (
    (immHigh << 25) |
    (rs2 << 20) |
    (rs1 << 15) |
    (funct3 << 12) |
    (immLow << 7) |
    opcode
  );
}

/**
 * Encode a B-format instruction.
 */
export function encodeBFormat(
  opcode: number,
  funct3: number,
  rs1: number,
  rs2: number,
  imm: number
): number {
  const imm12 = (imm >> 12) & 0x1;
  const imm10_5 = (imm >> 5) & 0x3F;
  const imm4_1 = (imm >> 1) & 0xF;
  const imm11 = (imm >> 11) & 0x1;
  return (
    (imm12 << 31) |
    (imm10_5 << 25) |
    (rs2 << 20) |
    (rs1 << 15) |
    (funct3 << 12) |
    (imm4_1 << 8) |
    (imm11 << 7) |
    opcode
  );
}

/**
 * Encode a U-format instruction.
 */
export function encodeUFormat(opcode: number, rd: number, imm: number): number {
  return (imm & 0xFFFFF000) | (rd << 7) | opcode;
}

/**
 * Encode a J-format instruction.
 */
export function encodeJFormat(opcode: number, rd: number, imm: number): number {
  const imm20 = (imm >> 20) & 0x1;
  const imm10_1 = (imm >> 1) & 0x3FF;
  const imm11 = (imm >> 11) & 0x1;
  const imm19_12 = (imm >> 12) & 0xFF;
  return (
    (imm20 << 31) |
    (imm10_1 << 21) |
    (imm11 << 20) |
    (imm19_12 << 12) |
    (rd << 7) |
    opcode
  );
}
