// ABOUTME: S-type instruction encoding for RISC-V assembler.
// ABOUTME: Handles store instructions (SB, SH, SW, SD).

import { encodeSFormat } from '../../../riscv/isa/encoding';

/**
 * S-type instruction layout:
 * | imm[11:5] (7) | rs2 (5) | rs1 (5) | funct3 (3) | imm[4:0] (5) | opcode (7) |
 *   31:25           24:20     19:15     14:12        11:7           6:0
 */

export interface STypeFields {
  opcode: number;
  funct3: number;
  rs1: number;
  rs2: number;
  imm: number;
}

/**
 * Encode an S-type instruction.
 */
export function encodeSType(fields: STypeFields): number {
  return encodeSFormat(
    fields.opcode,
    fields.funct3,
    fields.rs1,
    fields.rs2,
    fields.imm
  );
}

/**
 * Check if immediate fits in 12 signed bits (S-type uses same range as I-type).
 */
export function fitsInSTypeImm(value: number | bigint): boolean {
  const n = typeof value === 'bigint' ? Number(value) : value;
  return n >= -2048 && n <= 2047;
}

/**
 * Validate S-type operand values.
 */
export function validateSTypeFields(fields: STypeFields): string | null {
  if (fields.rs1 < 0 || fields.rs1 > 31) {
    return `Invalid base register: ${fields.rs1}`;
  }
  if (fields.rs2 < 0 || fields.rs2 > 31) {
    return `Invalid source register: ${fields.rs2}`;
  }
  if (fields.funct3 < 0 || fields.funct3 > 7) {
    return `Invalid funct3: ${fields.funct3}`;
  }
  if (!fitsInSTypeImm(fields.imm)) {
    return `Offset ${fields.imm} out of range [-2048, 2047]`;
  }
  return null;
}
