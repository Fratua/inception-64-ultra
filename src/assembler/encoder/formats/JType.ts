// ABOUTME: J-type instruction encoding for RISC-V assembler.
// ABOUTME: Handles unconditional jump (JAL) instruction.

import { encodeJFormat } from '../../../riscv/isa/encoding';

/**
 * J-type instruction layout:
 * | imm[20|10:1|11|19:12] (20) | rd (5) | opcode (7) |
 *   31:12                        11:7     6:0
 *
 * The immediate encodes a signed 21-bit offset in multiples of 2.
 * Bit 0 is always 0 (implicit), so bits [20:1] are stored.
 */

export interface JTypeFields {
  opcode: number;
  rd: number;
  imm: number;  // Full signed offset (will be encoded with bit 0 implicit)
}

/**
 * Encode a J-type instruction.
 */
export function encodeJType(fields: JTypeFields): number {
  return encodeJFormat(fields.opcode, fields.rd, fields.imm);
}

/**
 * Check if jump offset fits in J-type immediate.
 * Range is -1048576 to +1048574 (signed 21-bit, LSB always 0).
 */
export function fitsInJTypeImm(offset: number | bigint): boolean {
  const n = typeof offset === 'bigint' ? Number(offset) : offset;
  return n >= -1048576 && n <= 1048574 && (n & 1) === 0;
}

/**
 * Check if jump offset is properly aligned (multiple of 2).
 */
export function isJumpAligned(offset: number | bigint): boolean {
  const n = typeof offset === 'bigint' ? Number(offset) : offset;
  return (n & 1) === 0;
}

/**
 * Validate J-type operand values.
 */
export function validateJTypeFields(fields: JTypeFields): string | null {
  if (fields.rd < 0 || fields.rd > 31) {
    return `Invalid destination register: ${fields.rd}`;
  }
  if (!isJumpAligned(fields.imm)) {
    return `Jump offset ${fields.imm} is not aligned to 2 bytes`;
  }
  if (!fitsInJTypeImm(fields.imm)) {
    return `Jump offset ${fields.imm} out of range [-1048576, 1048574]`;
  }
  return null;
}

/**
 * Calculate jump offset from current PC to target.
 */
export function calculateJumpOffset(currentPC: number, targetPC: number): number {
  return targetPC - currentPC;
}
