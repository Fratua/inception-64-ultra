// ABOUTME: I-type instruction encoding for RISC-V assembler.
// ABOUTME: Handles immediate arithmetic, loads, JALR, and system instructions.

import { encodeIFormat } from '../../../riscv/isa/encoding';

/**
 * I-type instruction layout:
 * | imm[11:0] (12) | rs1 (5) | funct3 (3) | rd (5) | opcode (7) |
 *   31:20            19:15     14:12        11:7     6:0
 */

export interface ITypeFields {
  opcode: number;
  rd: number;
  funct3: number;
  rs1: number;
  imm: number;
}

/**
 * Encode an I-type instruction.
 */
export function encodeIType(fields: ITypeFields): number {
  return encodeIFormat(
    fields.opcode,
    fields.rd,
    fields.funct3,
    fields.rs1,
    fields.imm
  );
}

/**
 * Encode a shift-immediate instruction (SLLI, SRLI, SRAI).
 * For RV64, shift amount is 6 bits (bits 25:20).
 * funct6 is in bits 31:26.
 */
export function encodeShiftImmediate(
  opcode: number,
  rd: number,
  funct3: number,
  rs1: number,
  shamt: number,
  funct6: number
): number {
  const imm = (funct6 << 6) | (shamt & 0x3F);
  return encodeIFormat(opcode, rd, funct3, rs1, imm);
}

/**
 * Encode a CSR instruction.
 * The 12-bit immediate is the CSR address.
 */
export function encodeCSR(
  opcode: number,
  rd: number,
  funct3: number,
  rs1OrZimm: number,
  csrAddr: number
): number {
  return encodeIFormat(opcode, rd, funct3, rs1OrZimm, csrAddr);
}

/**
 * Check if immediate fits in 12 signed bits.
 */
export function fitsInSignedImm12(value: number | bigint): boolean {
  const n = typeof value === 'bigint' ? Number(value) : value;
  return n >= -2048 && n <= 2047;
}

/**
 * Check if immediate fits in 12 unsigned bits.
 */
export function fitsInUnsignedImm12(value: number | bigint): boolean {
  const n = typeof value === 'bigint' ? Number(value) : value;
  return n >= 0 && n <= 4095;
}

/**
 * Check if shift amount is valid for RV64.
 */
export function isValidShamt64(shamt: number): boolean {
  return shamt >= 0 && shamt <= 63;
}

/**
 * Check if shift amount is valid for RV32 (or word operations in RV64).
 */
export function isValidShamt32(shamt: number): boolean {
  return shamt >= 0 && shamt <= 31;
}

/**
 * Validate I-type operand values.
 */
export function validateITypeFields(fields: ITypeFields, signed: boolean = true): string | null {
  if (fields.rd < 0 || fields.rd > 31) {
    return `Invalid destination register: ${fields.rd}`;
  }
  if (fields.rs1 < 0 || fields.rs1 > 31) {
    return `Invalid source register: ${fields.rs1}`;
  }
  if (fields.funct3 < 0 || fields.funct3 > 7) {
    return `Invalid funct3: ${fields.funct3}`;
  }
  if (signed) {
    if (!fitsInSignedImm12(fields.imm)) {
      return `Immediate ${fields.imm} out of range [-2048, 2047]`;
    }
  } else {
    if (!fitsInUnsignedImm12(fields.imm)) {
      return `Immediate ${fields.imm} out of range [0, 4095]`;
    }
  }
  return null;
}
