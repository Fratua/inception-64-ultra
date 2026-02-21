// ABOUTME: Compressed (C extension) instruction encoding for RISC-V assembler.
// ABOUTME: Handles 16-bit compressed instruction formats (CR, CI, CSS, CIW, CL, CS, CA, CB, CJ).

/**
 * Compressed instruction quadrants.
 */
export const CQuadrant = {
  C0: 0b00,  // Quadrant 0
  C1: 0b01,  // Quadrant 1
  C2: 0b10,  // Quadrant 2
} as const;

/**
 * CR format: Register-Register operations
 * | funct4 (4) | rd/rs1 (5) | rs2 (5) | op (2) |
 *   15:12        11:7         6:2       1:0
 */
export interface CRFields {
  funct4: number;
  rd_rs1: number;
  rs2: number;
  op: number;
}

export function encodeCR(fields: CRFields): number {
  return (
    ((fields.funct4 & 0xF) << 12) |
    ((fields.rd_rs1 & 0x1F) << 7) |
    ((fields.rs2 & 0x1F) << 2) |
    (fields.op & 0x3)
  );
}

/**
 * CI format: Register-Immediate operations
 * | funct3 (3) | imm[5] (1) | rd/rs1 (5) | imm[4:0] (5) | op (2) |
 *   15:13        12           11:7         6:2            1:0
 */
export interface CIFields {
  funct3: number;
  imm: number;  // 6-bit immediate
  rd_rs1: number;
  op: number;
}

export function encodeCI(fields: CIFields): number {
  const imm5 = (fields.imm >> 5) & 0x1;
  const imm4_0 = fields.imm & 0x1F;
  return (
    ((fields.funct3 & 0x7) << 13) |
    (imm5 << 12) |
    ((fields.rd_rs1 & 0x1F) << 7) |
    (imm4_0 << 2) |
    (fields.op & 0x3)
  );
}

/**
 * CSS format: Stack-relative Store
 * | funct3 (3) | imm[5:0] (6) | rs2 (5) | op (2) |
 *   15:13        12:7           6:2       1:0
 */
export interface CSSFields {
  funct3: number;
  imm: number;  // Offset (varies by instruction)
  rs2: number;
  op: number;
}

export function encodeCSS(fields: CSSFields): number {
  return (
    ((fields.funct3 & 0x7) << 13) |
    ((fields.imm & 0x3F) << 7) |
    ((fields.rs2 & 0x1F) << 2) |
    (fields.op & 0x3)
  );
}

/**
 * CIW format: Wide Immediate
 * | funct3 (3) | imm (8) | rd' (3) | op (2) |
 *   15:13        12:5      4:2       1:0
 * Used by C.ADDI4SPN.
 */
export interface CIWFields {
  funct3: number;
  imm: number;  // 10-bit immediate (scaled by 4)
  rd: number;   // 3-bit compressed register (maps to x8-x15)
  op: number;
}

export function encodeCIW(fields: CIWFields): number {
  // C.ADDI4SPN: nzuimm[5:4|9:6|2|3]
  const imm = fields.imm;
  const immBits = (
    (((imm >> 4) & 0x3) << 11) |   // imm[5:4] -> bits 12:11
    (((imm >> 6) & 0xF) << 7) |    // imm[9:6] -> bits 10:7
    (((imm >> 2) & 0x1) << 6) |    // imm[2] -> bit 6
    (((imm >> 3) & 0x1) << 5)      // imm[3] -> bit 5
  );
  return (
    ((fields.funct3 & 0x7) << 13) |
    (immBits >> 5 << 5) |
    ((fields.rd & 0x7) << 2) |
    (fields.op & 0x3)
  );
}

/**
 * CL format: Load from memory
 * | funct3 (3) | imm[5:3] (3) | rs1' (3) | imm[2|6] (2) | rd' (3) | op (2) |
 *   15:13        12:10          9:7        6:5            4:2       1:0
 */
export interface CLFields {
  funct3: number;
  imm: number;  // Offset (scaled based on width)
  rs1: number;  // 3-bit compressed register
  rd: number;   // 3-bit compressed register
  op: number;
}

export function encodeCL(fields: CLFields): number {
  // For C.LW/C.LD, encoding varies
  const imm = fields.imm;
  return (
    ((fields.funct3 & 0x7) << 13) |
    (((imm >> 3) & 0x7) << 10) |
    ((fields.rs1 & 0x7) << 7) |
    (((imm >> 6) & 0x1) << 6) |
    (((imm >> 2) & 0x1) << 5) |
    ((fields.rd & 0x7) << 2) |
    (fields.op & 0x3)
  );
}

/**
 * CS format: Store to memory
 * | funct3 (3) | imm[5:3] (3) | rs1' (3) | imm[2|6] (2) | rs2' (3) | op (2) |
 *   15:13        12:10          9:7        6:5            4:2        1:0
 */
export interface CSFields {
  funct3: number;
  imm: number;
  rs1: number;
  rs2: number;
  op: number;
}

export function encodeCS(fields: CSFields): number {
  const imm = fields.imm;
  return (
    ((fields.funct3 & 0x7) << 13) |
    (((imm >> 3) & 0x7) << 10) |
    ((fields.rs1 & 0x7) << 7) |
    (((imm >> 6) & 0x1) << 6) |
    (((imm >> 2) & 0x1) << 5) |
    ((fields.rs2 & 0x7) << 2) |
    (fields.op & 0x3)
  );
}

/**
 * CA format: Arithmetic operations (uses compressed registers)
 * | funct6 (6) | rd'/rs1' (3) | funct2 (2) | rs2' (3) | op (2) |
 *   15:10        9:7            6:5          4:2        1:0
 */
export interface CAFields {
  funct6: number;
  rd_rs1: number;
  funct2: number;
  rs2: number;
  op: number;
}

export function encodeCA(fields: CAFields): number {
  return (
    ((fields.funct6 & 0x3F) << 10) |
    ((fields.rd_rs1 & 0x7) << 7) |
    ((fields.funct2 & 0x3) << 5) |
    ((fields.rs2 & 0x7) << 2) |
    (fields.op & 0x3)
  );
}

/**
 * CB format: Conditional Branch
 * | funct3 (3) | offset[8|4:3] (3) | rs1' (3) | offset[7:6|2:1|5] (5) | op (2) |
 *   15:13        12:10               9:7        6:2                     1:0
 */
export interface CBFields {
  funct3: number;
  offset: number;  // 9-bit signed offset
  rs1: number;     // 3-bit compressed register
  op: number;
}

export function encodeCB(fields: CBFields): number {
  const off = fields.offset;
  // Extract and place offset bits
  const bit8 = (off >> 8) & 0x1;
  const bits4_3 = (off >> 3) & 0x3;
  const bits7_6 = (off >> 6) & 0x3;
  const bits2_1 = (off >> 1) & 0x3;
  const bit5 = (off >> 5) & 0x1;

  return (
    ((fields.funct3 & 0x7) << 13) |
    (bit8 << 12) |
    (bits4_3 << 10) |
    ((fields.rs1 & 0x7) << 7) |
    (bits7_6 << 5) |
    (bits2_1 << 3) |
    (bit5 << 2) |
    (fields.op & 0x3)
  );
}

/**
 * CJ format: Unconditional Jump
 * | funct3 (3) | offset[11|4|9:8|10|6|7|3:1|5] (11) | op (2) |
 *   15:13        12:2                                  1:0
 */
export interface CJFields {
  funct3: number;
  offset: number;  // 12-bit signed offset
  op: number;
}

export function encodeCJ(fields: CJFields): number {
  const off = fields.offset;
  // Extract and place offset bits
  const bit11 = (off >> 11) & 0x1;
  const bit4 = (off >> 4) & 0x1;
  const bits9_8 = (off >> 8) & 0x3;
  const bit10 = (off >> 10) & 0x1;
  const bit6 = (off >> 6) & 0x1;
  const bit7 = (off >> 7) & 0x1;
  const bits3_1 = (off >> 1) & 0x7;
  const bit5 = (off >> 5) & 0x1;

  const immField = (
    (bit11 << 11) |
    (bit4 << 10) |
    (bits9_8 << 8) |
    (bit10 << 7) |
    (bit6 << 6) |
    (bit7 << 5) |
    (bits3_1 << 2) |
    (bit5 << 1)
  );

  return (
    ((fields.funct3 & 0x7) << 13) |
    ((immField >> 1) << 2) |
    (fields.op & 0x3)
  );
}

/**
 * Convert full register index (0-31) to compressed register index (0-7).
 * Compressed registers map x8-x15 to 0-7.
 */
export function toCompressedRegister(reg: number): number | null {
  if (reg >= 8 && reg <= 15) {
    return reg - 8;
  }
  return null;
}

/**
 * Convert compressed register index (0-7) to full register index.
 */
export function fromCompressedRegister(cReg: number): number {
  return cReg + 8;
}

/**
 * Check if a register can be encoded in compressed format.
 */
export function canCompressRegister(reg: number): boolean {
  return reg >= 8 && reg <= 15;
}

/**
 * Check if an immediate fits in 6 signed bits.
 */
export function fitsIn6BitSigned(value: number): boolean {
  return value >= -32 && value <= 31;
}

/**
 * Check if an immediate fits in 6 unsigned bits.
 */
export function fitsIn6BitUnsigned(value: number): boolean {
  return value >= 0 && value <= 63;
}

/**
 * Check if a branch offset fits in CB format (9-bit signed, even).
 */
export function fitsInCBOffset(offset: number): boolean {
  return offset >= -256 && offset <= 254 && (offset & 1) === 0;
}

/**
 * Check if a jump offset fits in CJ format (12-bit signed, even).
 */
export function fitsInCJOffset(offset: number): boolean {
  return offset >= -2048 && offset <= 2046 && (offset & 1) === 0;
}
