// ABOUTME: U-type instruction encoding for RISC-V assembler.
// ABOUTME: Handles upper immediate instructions (LUI, AUIPC).

import { encodeUFormat } from '../../../riscv/isa/encoding';

/**
 * U-type instruction layout:
 * | imm[31:12] (20) | rd (5) | opcode (7) |
 *   31:12            11:7     6:0
 *
 * The immediate occupies bits 31:12 of the instruction.
 * For LUI, this becomes bits 31:12 of the destination register.
 * For AUIPC, this is added to PC and stored in destination.
 */

export interface UTypeFields {
  opcode: number;
  rd: number;
  imm: number;  // Upper 20 bits (pre-shifted, or raw 20-bit value)
}

/**
 * Encode a U-type instruction.
 * The imm should be the raw 20-bit value (bits 19:0).
 * It will be placed in bits 31:12 of the instruction.
 */
export function encodeUType(fields: UTypeFields): number {
  // If imm is already shifted (in position 31:12), use as-is
  // If imm is the 20-bit value, shift it
  const shiftedImm = (fields.imm & 0xFFFFF) << 12;
  return encodeUFormat(fields.opcode, fields.rd, shiftedImm);
}

/**
 * Encode a U-type with a pre-shifted immediate (bits already in 31:12).
 */
export function encodeUTypePreShifted(fields: UTypeFields): number {
  return encodeUFormat(fields.opcode, fields.rd, fields.imm);
}

/**
 * Check if value fits in 20-bit immediate.
 */
export function fitsInImm20(value: number | bigint): boolean {
  const n = typeof value === 'bigint' ? Number(value) : value;
  return n >= 0 && n <= 0xFFFFF;
}

/**
 * Extract upper 20 bits from a 32-bit value (for LUI).
 */
export function getUpperBits(value: number | bigint): number {
  const n = typeof value === 'bigint' ? Number(value) : value;
  return (n >>> 12) & 0xFFFFF;
}

/**
 * Extract lower 12 bits from a 32-bit value (for ADDI after LUI).
 */
export function getLowerBits(value: number | bigint): number {
  const n = typeof value === 'bigint' ? Number(value) : value;
  return n & 0xFFF;
}

/**
 * Adjust upper 20 bits if lower 12 bits are negative (sign extension).
 * When using LUI+ADDI to load a 32-bit value, if bit 11 of the lower
 * 12 bits is set, ADDI will sign-extend it, so we need to add 1 to
 * the upper 20 bits to compensate.
 */
export function adjustUpperForSignExtension(upper: number, lower: number): number {
  if (lower & 0x800) {
    return (upper + 1) & 0xFFFFF;
  }
  return upper;
}

/**
 * Split a 32-bit value into upper 20 and lower 12 bits for LUI+ADDI sequence.
 * Handles sign extension correction.
 */
export function splitForLuiAddi(value: number | bigint): { upper: number; lower: number } {
  const n = typeof value === 'bigint' ? Number(value) : value;
  const lower = n & 0xFFF;
  let upper = (n >>> 12) & 0xFFFFF;

  // Sign extend lower to check if it's negative
  const signedLower = lower >= 0x800 ? lower - 0x1000 : lower;

  // If lower is negative (bit 11 set), ADDI will subtract, so add 1 to upper
  if (signedLower < 0) {
    upper = (upper + 1) & 0xFFFFF;
  }

  return { upper, lower: signedLower & 0xFFF };
}

/**
 * Validate U-type operand values.
 */
export function validateUTypeFields(fields: UTypeFields): string | null {
  if (fields.rd < 0 || fields.rd > 31) {
    return `Invalid destination register: ${fields.rd}`;
  }
  if (!fitsInImm20(fields.imm)) {
    return `Immediate ${fields.imm} out of range [0, 1048575]`;
  }
  return null;
}
