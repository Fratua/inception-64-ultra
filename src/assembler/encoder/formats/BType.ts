// ABOUTME: B-type instruction encoding for RISC-V assembler.
// ABOUTME: Handles conditional branch instructions.

import { encodeBFormat } from '../../../riscv/isa/encoding';

/**
 * B-type instruction layout:
 * | imm[12|10:5] (7) | rs2 (5) | rs1 (5) | funct3 (3) | imm[4:1|11] (5) | opcode (7) |
 *   31:25              24:20     19:15     14:12        11:7              6:0
 *
 * The immediate encodes a signed 13-bit offset in multiples of 2.
 * Bit 0 is always 0 (implicit), so bits [12:1] are stored.
 */

export interface BTypeFields {
  opcode: number;
  funct3: number;
  rs1: number;
  rs2: number;
  imm: number;  // Full signed offset (will be shifted right by 1 for encoding)
}

/**
 * Encode a B-type instruction.
 */
export function encodeBType(fields: BTypeFields): number {
  return encodeBFormat(
    fields.opcode,
    fields.funct3,
    fields.rs1,
    fields.rs2,
    fields.imm
  );
}

/**
 * Check if branch offset fits in B-type immediate.
 * Range is -4096 to +4094 (signed 13-bit, LSB always 0).
 */
export function fitsInBTypeImm(offset: number | bigint): boolean {
  const n = typeof offset === 'bigint' ? Number(offset) : offset;
  return n >= -4096 && n <= 4094 && (n & 1) === 0;
}

/**
 * Check if branch offset is properly aligned (multiple of 2).
 */
export function isBranchAligned(offset: number | bigint): boolean {
  const n = typeof offset === 'bigint' ? Number(offset) : offset;
  return (n & 1) === 0;
}

/**
 * Validate B-type operand values.
 */
export function validateBTypeFields(fields: BTypeFields): string | null {
  if (fields.rs1 < 0 || fields.rs1 > 31) {
    return `Invalid source register 1: ${fields.rs1}`;
  }
  if (fields.rs2 < 0 || fields.rs2 > 31) {
    return `Invalid source register 2: ${fields.rs2}`;
  }
  if (fields.funct3 < 0 || fields.funct3 > 7) {
    return `Invalid funct3: ${fields.funct3}`;
  }
  if (!isBranchAligned(fields.imm)) {
    return `Branch offset ${fields.imm} is not aligned to 2 bytes`;
  }
  if (!fitsInBTypeImm(fields.imm)) {
    return `Branch offset ${fields.imm} out of range [-4096, 4094]`;
  }
  return null;
}

/**
 * Calculate branch offset from current PC to target.
 */
export function calculateBranchOffset(currentPC: number, targetPC: number): number {
  return targetPC - currentPC;
}
