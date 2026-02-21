// ABOUTME: Tests for the RISC-V assembler encoder.
// ABOUTME: Verifies instruction encoding for all instruction formats.

import { describe, it, expect } from 'vitest';
import {
  encodeRType,
  encodeIType,
  encodeSType,
  encodeBType,
  encodeUType,
  encodeJType,
} from '../../assembler/encoder/formats';
import {
  encodeCR,
  encodeCI,
  encodeCA,
  encodeCB,
  encodeCJ,
  toCompressedRegister,
  canCompressRegister,
  fitsIn6BitSigned,
  fitsInCBOffset,
  fitsInCJOffset,
} from '../../assembler/encoder/formats/CType';
import { Opcode, OpFunct7, LoadFunct3, StoreFunct3, BranchFunct3 } from '../../riscv/isa/opcodes';
import { decodeInstruction } from '../../riscv/isa/encoding';

describe('Assembler Encoder', () => {
  describe('R-Type Encoding', () => {
    it('should encode ADD correctly', () => {
      // ADD x1, x2, x3
      const encoded = encodeRType({
        opcode: Opcode.OP,
        rd: 1,
        funct3: 0b000,
        rs1: 2,
        rs2: 3,
        funct7: OpFunct7.NORMAL,
      });

      const decoded = decodeInstruction(encoded);
      expect(decoded.format).toBe('R');
      if (decoded.format === 'R') {
        expect(decoded.rd).toBe(1);
        expect(decoded.rs1).toBe(2);
        expect(decoded.rs2).toBe(3);
        expect(decoded.funct3).toBe(0b000);
        expect(decoded.funct7).toBe(OpFunct7.NORMAL);
      }
    });

    it('should encode SUB correctly', () => {
      // SUB x5, x6, x7
      const encoded = encodeRType({
        opcode: Opcode.OP,
        rd: 5,
        funct3: 0b000,
        rs1: 6,
        rs2: 7,
        funct7: OpFunct7.ALTERNATE,
      });

      const decoded = decodeInstruction(encoded);
      expect(decoded.format).toBe('R');
      if (decoded.format === 'R') {
        expect(decoded.funct7).toBe(OpFunct7.ALTERNATE);
      }
    });

    it('should encode SLL correctly', () => {
      // SLL x1, x2, x3
      const encoded = encodeRType({
        opcode: Opcode.OP,
        rd: 1,
        funct3: 0b001,
        rs1: 2,
        rs2: 3,
        funct7: OpFunct7.NORMAL,
      });

      const decoded = decodeInstruction(encoded);
      if (decoded.format === 'R') {
        expect(decoded.funct3).toBe(0b001);
      }
    });
  });

  describe('I-Type Encoding', () => {
    it('should encode ADDI correctly', () => {
      // ADDI x1, x2, 100
      const encoded = encodeIType({
        opcode: Opcode.OP_IMM,
        rd: 1,
        funct3: 0b000,
        rs1: 2,
        imm: 100,
      });

      const decoded = decodeInstruction(encoded);
      expect(decoded.format).toBe('I');
      if (decoded.format === 'I') {
        expect(decoded.rd).toBe(1);
        expect(decoded.rs1).toBe(2);
        expect(decoded.imm).toBe(100);
      }
    });

    it('should encode ADDI with negative immediate', () => {
      // ADDI x1, x2, -1
      const encoded = encodeIType({
        opcode: Opcode.OP_IMM,
        rd: 1,
        funct3: 0b000,
        rs1: 2,
        imm: -1,
      });

      const decoded = decodeInstruction(encoded);
      if (decoded.format === 'I') {
        expect(decoded.imm).toBe(-1);
      }
    });

    it('should encode LW correctly', () => {
      // LW x1, 8(x2)
      const encoded = encodeIType({
        opcode: Opcode.LOAD,
        rd: 1,
        funct3: LoadFunct3.LW,
        rs1: 2,
        imm: 8,
      });

      const decoded = decodeInstruction(encoded);
      if (decoded.format === 'I') {
        expect(decoded.imm).toBe(8);
      }
    });

    it('should encode LD correctly', () => {
      // LD x1, 16(x2)
      const encoded = encodeIType({
        opcode: Opcode.LOAD,
        rd: 1,
        funct3: LoadFunct3.LD,
        rs1: 2,
        imm: 16,
      });

      const decoded = decodeInstruction(encoded);
      expect(decoded.opcode).toBe(Opcode.LOAD);
      if (decoded.format === 'I') {
        expect(decoded.funct3).toBe(LoadFunct3.LD);
      }
    });
  });

  describe('S-Type Encoding', () => {
    it('should encode SW correctly', () => {
      // SW x3, 48(x2)
      const encoded = encodeSType({
        opcode: Opcode.STORE,
        funct3: StoreFunct3.SW,
        rs1: 2,
        rs2: 3,
        imm: 48,
      });

      const decoded = decodeInstruction(encoded);
      expect(decoded.format).toBe('S');
      if (decoded.format === 'S') {
        expect(decoded.rs1).toBe(2);
        expect(decoded.rs2).toBe(3);
        expect(decoded.imm).toBe(48);
      }
    });

    it('should encode SD with negative offset', () => {
      // SD x3, -8(x2)
      const encoded = encodeSType({
        opcode: Opcode.STORE,
        funct3: StoreFunct3.SD,
        rs1: 2,
        rs2: 3,
        imm: -8,
      });

      const decoded = decodeInstruction(encoded);
      if (decoded.format === 'S') {
        expect(decoded.imm).toBe(-8);
      }
    });
  });

  describe('B-Type Encoding', () => {
    it('should encode BEQ correctly', () => {
      // BEQ x1, x2, 16
      const encoded = encodeBType({
        opcode: Opcode.BRANCH,
        funct3: BranchFunct3.BEQ,
        rs1: 1,
        rs2: 2,
        imm: 16,
      });

      const decoded = decodeInstruction(encoded);
      expect(decoded.format).toBe('B');
      if (decoded.format === 'B') {
        expect(decoded.rs1).toBe(1);
        expect(decoded.rs2).toBe(2);
        expect(decoded.imm).toBe(16);
      }
    });

    it('should encode BNE with negative offset', () => {
      // BNE x1, x2, -8
      const encoded = encodeBType({
        opcode: Opcode.BRANCH,
        funct3: BranchFunct3.BNE,
        rs1: 1,
        rs2: 2,
        imm: -8,
      });

      const decoded = decodeInstruction(encoded);
      if (decoded.format === 'B') {
        expect(decoded.imm).toBe(-8);
      }
    });

    it('should encode maximum positive branch offset', () => {
      const encoded = encodeBType({
        opcode: Opcode.BRANCH,
        funct3: BranchFunct3.BEQ,
        rs1: 0,
        rs2: 0,
        imm: 4094,
      });

      const decoded = decodeInstruction(encoded);
      if (decoded.format === 'B') {
        expect(decoded.imm).toBe(4094);
      }
    });

    it('should encode maximum negative branch offset', () => {
      const encoded = encodeBType({
        opcode: Opcode.BRANCH,
        funct3: BranchFunct3.BEQ,
        rs1: 0,
        rs2: 0,
        imm: -4096,
      });

      const decoded = decodeInstruction(encoded);
      if (decoded.format === 'B') {
        expect(decoded.imm).toBe(-4096);
      }
    });
  });

  describe('U-Type Encoding', () => {
    it('should encode LUI correctly', () => {
      // LUI x1, 0x12345
      // encodeUType expects the raw 20-bit value, not pre-shifted
      const encoded = encodeUType({
        opcode: Opcode.LUI,
        rd: 1,
        imm: 0x12345,  // Raw 20-bit value - encoder shifts it to bits [31:12]
      });

      const decoded = decodeInstruction(encoded);
      expect(decoded.format).toBe('U');
      if (decoded.format === 'U') {
        expect(decoded.rd).toBe(1);
        // Decoded immediate is the full 32-bit value with bits [31:12] set
        expect(decoded.imm).toBe(0x12345000);
      }
    });

    it('should encode AUIPC correctly', () => {
      // AUIPC x2, 0x1000
      // encodeUType expects the raw 20-bit value
      const encoded = encodeUType({
        opcode: Opcode.AUIPC,
        rd: 2,
        imm: 0x1000,  // Raw 20-bit value - encoder shifts it to bits [31:12]
      });

      const decoded = decodeInstruction(encoded);
      expect(decoded.opcode).toBe(Opcode.AUIPC);
      if (decoded.format === 'U') {
        expect(decoded.rd).toBe(2);
        expect(decoded.imm).toBe(0x1000000);  // Shifted value
      }
    });
  });

  describe('J-Type Encoding', () => {
    it('should encode JAL correctly', () => {
      // JAL x1, 1024
      const encoded = encodeJType({
        opcode: Opcode.JAL,
        rd: 1,
        imm: 1024,
      });

      const decoded = decodeInstruction(encoded);
      expect(decoded.format).toBe('J');
      if (decoded.format === 'J') {
        expect(decoded.rd).toBe(1);
        expect(decoded.imm).toBe(1024);
      }
    });

    it('should encode JAL with negative offset', () => {
      // JAL x0, -1024
      const encoded = encodeJType({
        opcode: Opcode.JAL,
        rd: 0,
        imm: -1024,
      });

      const decoded = decodeInstruction(encoded);
      if (decoded.format === 'J') {
        expect(decoded.imm).toBe(-1024);
      }
    });

    it('should encode maximum positive jump offset', () => {
      const encoded = encodeJType({
        opcode: Opcode.JAL,
        rd: 0,
        imm: 1048574,
      });

      const decoded = decodeInstruction(encoded);
      if (decoded.format === 'J') {
        expect(decoded.imm).toBe(1048574);
      }
    });
  });

  describe('Compressed Format Helpers', () => {
    it('should convert registers to compressed format', () => {
      expect(toCompressedRegister(8)).toBe(0);
      expect(toCompressedRegister(15)).toBe(7);
      expect(toCompressedRegister(0)).toBeNull();
      expect(toCompressedRegister(16)).toBeNull();
    });

    it('should check if register can be compressed', () => {
      expect(canCompressRegister(8)).toBe(true);
      expect(canCompressRegister(15)).toBe(true);
      expect(canCompressRegister(0)).toBe(false);
      expect(canCompressRegister(31)).toBe(false);
    });

    it('should check 6-bit signed immediate range', () => {
      expect(fitsIn6BitSigned(0)).toBe(true);
      expect(fitsIn6BitSigned(31)).toBe(true);
      expect(fitsIn6BitSigned(-32)).toBe(true);
      expect(fitsIn6BitSigned(32)).toBe(false);
      expect(fitsIn6BitSigned(-33)).toBe(false);
    });

    it('should check CB offset range', () => {
      expect(fitsInCBOffset(0)).toBe(true);
      expect(fitsInCBOffset(254)).toBe(true);
      expect(fitsInCBOffset(-256)).toBe(true);
      expect(fitsInCBOffset(256)).toBe(false);
      expect(fitsInCBOffset(1)).toBe(false); // Not aligned
    });

    it('should check CJ offset range', () => {
      expect(fitsInCJOffset(0)).toBe(true);
      expect(fitsInCJOffset(2046)).toBe(true);
      expect(fitsInCJOffset(-2048)).toBe(true);
      expect(fitsInCJOffset(2048)).toBe(false);
      expect(fitsInCJOffset(1)).toBe(false); // Not aligned
    });
  });

  describe('Compressed Instruction Encoding', () => {
    it('should encode CR format (c.mv, c.add, c.jr, c.jalr)', () => {
      // C.ADD x1, x2 (add rd, rd, rs2)
      const encoded = encodeCR({
        funct4: 0b1001,
        rd_rs1: 1,
        rs2: 2,
        op: 0b10,
      });

      expect((encoded & 0x3)).toBe(0b10); // Quadrant 2
      expect(((encoded >> 12) & 0xF)).toBe(0b1001); // funct4
    });

    it('should encode CI format (c.addi, c.li)', () => {
      // C.ADDI x1, 5
      const encoded = encodeCI({
        funct3: 0b000,
        imm: 5,
        rd_rs1: 1,
        op: 0b01,
      });

      expect((encoded & 0x3)).toBe(0b01); // Quadrant 1
      expect(((encoded >> 13) & 0x7)).toBe(0b000); // funct3
    });

    it('should encode CA format (c.and, c.or, c.xor, c.sub)', () => {
      // C.SUB x8, x9 (x8 = x8 - x9)
      const encoded = encodeCA({
        funct6: 0b100011,
        rd_rs1: 0, // x8 -> compressed 0
        funct2: 0b00,
        rs2: 1,    // x9 -> compressed 1
        op: 0b01,
      });

      expect((encoded & 0x3)).toBe(0b01);
      expect(((encoded >> 10) & 0x3F)).toBe(0b100011);
    });

    it('should encode CB format (c.beqz, c.bnez)', () => {
      // C.BEQZ x8, 16
      const encoded = encodeCB({
        funct3: 0b110,
        offset: 16,
        rs1: 0, // x8 -> compressed 0
        op: 0b01,
      });

      expect((encoded & 0x3)).toBe(0b01);
      expect(((encoded >> 13) & 0x7)).toBe(0b110);
    });

    it('should encode CJ format (c.j, c.jal)', () => {
      // C.J 256
      const encoded = encodeCJ({
        funct3: 0b101,
        offset: 256,
        op: 0b01,
      });

      expect((encoded & 0x3)).toBe(0b01);
      expect(((encoded >> 13) & 0x7)).toBe(0b101);
    });
  });

  describe('Specific Instruction Encodings', () => {
    it('should encode NOP (ADDI x0, x0, 0)', () => {
      const encoded = encodeIType({
        opcode: Opcode.OP_IMM,
        rd: 0,
        funct3: 0b000,
        rs1: 0,
        imm: 0,
      });

      // NOP encoding: 0x00000013
      expect(encoded).toBe(0x00000013);
    });

    it('should encode ECALL', () => {
      const encoded = encodeIType({
        opcode: Opcode.SYSTEM,
        rd: 0,
        funct3: 0b000,
        rs1: 0,
        imm: 0,
      });

      // ECALL encoding: 0x00000073
      expect(encoded).toBe(0x00000073);
    });

    it('should encode EBREAK', () => {
      const encoded = encodeIType({
        opcode: Opcode.SYSTEM,
        rd: 0,
        funct3: 0b000,
        rs1: 0,
        imm: 1,
      });

      // EBREAK encoding: 0x00100073
      expect(encoded).toBe(0x00100073);
    });

    it('should encode JALR (ret = jalr x0, x1, 0)', () => {
      const encoded = encodeIType({
        opcode: Opcode.JALR,
        rd: 0,
        funct3: 0b000,
        rs1: 1,
        imm: 0,
      });

      // RET encoding: 0x00008067
      expect(encoded).toBe(0x00008067);
    });
  });
});
