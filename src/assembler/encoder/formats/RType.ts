// ABOUTME: R-type instruction encoding for RISC-V assembler.
// ABOUTME: Handles register-register arithmetic and logic operations.

import { encodeRFormat } from '../../../riscv/isa/encoding';

/**
 * R-type instruction layout:
 * | funct7 (7) | rs2 (5) | rs1 (5) | funct3 (3) | rd (5) | opcode (7) |
 *   31:25        24:20     19:15     14:12        11:7     6:0
 */

export interface RTypeFields {
  opcode: number;
  rd: number;
  funct3: number;
  rs1: number;
  rs2: number;
  funct7: number;
}

/**
 * Encode an R-type instruction.
 */
export function encodeRType(fields: RTypeFields): number {
  return encodeRFormat(
    fields.opcode,
    fields.rd,
    fields.funct3,
    fields.rs1,
    fields.rs2,
    fields.funct7
  );
}

/**
 * Encode an R-type instruction with acquire/release bits (atomics).
 * For atomic instructions, bits 26:25 are aq/rl.
 */
export function encodeRTypeAtomic(
  opcode: number,
  rd: number,
  funct3: number,
  rs1: number,
  rs2: number,
  funct5: number,
  aq: boolean,
  rl: boolean
): number {
  const funct7 = (funct5 << 2) | (aq ? 0b10 : 0) | (rl ? 0b01 : 0);
  return encodeRFormat(opcode, rd, funct3, rs1, rs2, funct7);
}

/**
 * Validate R-type operand values.
 */
export function validateRTypeFields(fields: RTypeFields): string | null {
  if (fields.rd < 0 || fields.rd > 31) {
    return `Invalid destination register: ${fields.rd}`;
  }
  if (fields.rs1 < 0 || fields.rs1 > 31) {
    return `Invalid source register 1: ${fields.rs1}`;
  }
  if (fields.rs2 < 0 || fields.rs2 > 31) {
    return `Invalid source register 2: ${fields.rs2}`;
  }
  if (fields.funct3 < 0 || fields.funct3 > 7) {
    return `Invalid funct3: ${fields.funct3}`;
  }
  if (fields.funct7 < 0 || fields.funct7 > 127) {
    return `Invalid funct7: ${fields.funct7}`;
  }
  return null;
}
