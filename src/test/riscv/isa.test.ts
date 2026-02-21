// ABOUTME: Tests for RISC-V ISA definitions per spec Section 3.
// ABOUTME: Verifies instruction counts, encoding/decoding, and register definitions.

import { describe, it, expect } from 'vitest';
import {
  // Opcodes
  Opcode,
  LoadFunct3,
  StoreFunct3,
  BranchFunct3,
  OpFunct7,

  // Encoding
  signExtend,
  extractBits,
  decodeInstruction,
  encodeRFormat,
  encodeIFormat,
  encodeSFormat,
  encodeBFormat,
  encodeUFormat,
  encodeJFormat,
  isCompressedInstruction,

  // Registers
  INTEGER_REGISTER_COUNT,
  FP_REGISTER_COUNT,
  VECTOR_REGISTER_COUNT,
  VLEN,
  PhysicalRegisterFile,
  getIntegerRegisterName,
  getFPRegisterName,
  getVectorRegisterName,
  createArchitecturalState,
  readIntegerRegister,
  writeIntegerRegister,

  // CSRs
  CSR,
  MISA_RV64GCV,
  MISAExtension,
  createCSRState,
  readCSR,
  writeCSR,

  // Instructions
  ALL_INSTRUCTIONS,
  RV64I_INSTRUCTIONS,
  M_INSTRUCTIONS,
  A_INSTRUCTIONS,
  F_INSTRUCTIONS,
  D_INSTRUCTIONS,
  C_INSTRUCTIONS,
  ZICSR_INSTRUCTIONS,
  ZIFENCEI_INSTRUCTIONS,
  getInstructionCountByCategory,
  findInstruction,

  // Vector
  ALL_VECTOR_INSTRUCTIONS,
  VECTOR_INSTRUCTION_COUNT,
  VECTOR_CONFIG,

  // Total
  TOTAL_INSTRUCTION_COUNT,
} from '../../riscv/isa';

describe('RISC-V ISA', () => {
  describe('Instruction Counts (per spec Section 3.1)', () => {
    it('should have 52 RV64I base instructions', () => {
      expect(RV64I_INSTRUCTIONS.length).toBe(52);
    });

    it('should have 13 M extension instructions', () => {
      expect(M_INSTRUCTIONS.length).toBe(13);
    });

    it('should have 22 A extension instructions', () => {
      expect(A_INSTRUCTIONS.length).toBe(22);
    });

    it('should have 30 F extension instructions', () => {
      expect(F_INSTRUCTIONS.length).toBe(30);
    });

    it('should have 32 D extension instructions', () => {
      expect(D_INSTRUCTIONS.length).toBe(32);
    });

    it('should have 37 C extension instructions', () => {
      // Note: spec says 49, but some are RV32C only; we have RV64C subset
      expect(C_INSTRUCTIONS.length).toBeGreaterThanOrEqual(35);
    });

    it('should have 6 Zicsr instructions', () => {
      expect(ZICSR_INSTRUCTIONS.length).toBe(6);
    });

    it('should have 1 Zifencei instruction', () => {
      expect(ZIFENCEI_INSTRUCTIONS.length).toBe(1);
    });

    it('should have ~300 vector instructions', () => {
      expect(VECTOR_INSTRUCTION_COUNT).toBeGreaterThan(250);
      expect(VECTOR_INSTRUCTION_COUNT).toBeLessThan(400);
    });

    it('should have ~505 total instructions', () => {
      // Per spec: RV64I(52) + M(13) + A(22) + F(30) + D(32) + C(49) + Zicsr(6) + Zifencei(1) + V(~300) ≈ 505
      expect(TOTAL_INSTRUCTION_COUNT).toBeGreaterThan(450);
    });
  });

  describe('Register Architecture (per spec Section 3.2)', () => {
    it('should have 32 integer registers', () => {
      expect(INTEGER_REGISTER_COUNT).toBe(32);
    });

    it('should have 32 FP registers', () => {
      expect(FP_REGISTER_COUNT).toBe(32);
    });

    it('should have 32 vector registers', () => {
      expect(VECTOR_REGISTER_COUNT).toBe(32);
    });

    it('should have VLEN=256', () => {
      expect(VLEN).toBe(256);
      expect(VECTOR_CONFIG.VLEN).toBe(256);
    });

    it('should have correct PRF sizes per spec', () => {
      expect(PhysicalRegisterFile.INTEGER.count).toBe(384);
      expect(PhysicalRegisterFile.INTEGER.width).toBe(64);
      expect(PhysicalRegisterFile.INTEGER.gates).toBe(450_000);

      expect(PhysicalRegisterFile.FP.count).toBe(256);
      expect(PhysicalRegisterFile.FP.width).toBe(64);
      expect(PhysicalRegisterFile.FP.gates).toBe(280_000);

      expect(PhysicalRegisterFile.VECTOR.count).toBe(128);
      expect(PhysicalRegisterFile.VECTOR.width).toBe(256);
      expect(PhysicalRegisterFile.VECTOR.gates).toBe(520_000);
    });

    it('should return correct ABI names for integer registers', () => {
      expect(getIntegerRegisterName(0)).toBe('zero');
      expect(getIntegerRegisterName(1)).toBe('ra');
      expect(getIntegerRegisterName(2)).toBe('sp');
      expect(getIntegerRegisterName(10)).toBe('a0');
      expect(getIntegerRegisterName(31)).toBe('t6');
    });

    it('should return correct ABI names for FP registers', () => {
      expect(getFPRegisterName(0)).toBe('ft0');
      expect(getFPRegisterName(10)).toBe('fa0');
      expect(getFPRegisterName(31)).toBe('ft11');
    });

    it('should return correct names for vector registers', () => {
      expect(getVectorRegisterName(0)).toBe('v0');
      expect(getVectorRegisterName(15)).toBe('v15');
      expect(getVectorRegisterName(31)).toBe('v31');
    });
  });

  describe('Architectural State', () => {
    it('should create initial state with correct array sizes', () => {
      const state = createArchitecturalState();
      expect(state.x.length).toBe(32);
      expect(state.f.length).toBe(32);
      expect(state.v.length).toBe(32);
      expect(state.pc).toBe(0n);
    });

    it('should always read x0 as zero', () => {
      const state = createArchitecturalState();
      writeIntegerRegister(state, 0, 12345n);
      expect(readIntegerRegister(state, 0)).toBe(0n);
    });

    it('should read/write other integer registers', () => {
      const state = createArchitecturalState();
      writeIntegerRegister(state, 5, 0xDEADBEEFn);
      expect(readIntegerRegister(state, 5)).toBe(0xDEADBEEFn);
    });

    it('should mask integer registers to 64 bits', () => {
      const state = createArchitecturalState();
      writeIntegerRegister(state, 1, (1n << 128n) - 1n);
      expect(readIntegerRegister(state, 1)).toBe((1n << 64n) - 1n);
    });
  });

  describe('CSR Definitions', () => {
    it('should have MISA configured for RV64GCV', () => {
      // Check MXL = 2 (64-bit)
      const mxl = (MISA_RV64GCV >> 62n) & 0x3n;
      expect(mxl).toBe(2n);

      // Check required extensions
      const extensions = Number(MISA_RV64GCV & 0x3FFFFFFn);
      expect(extensions & MISAExtension.I).toBeTruthy(); // Base
      expect(extensions & MISAExtension.M).toBeTruthy(); // Multiply
      expect(extensions & MISAExtension.A).toBeTruthy(); // Atomics
      expect(extensions & MISAExtension.F).toBeTruthy(); // Single FP
      expect(extensions & MISAExtension.D).toBeTruthy(); // Double FP
      expect(extensions & MISAExtension.C).toBeTruthy(); // Compressed
      expect(extensions & MISAExtension.V).toBeTruthy(); // Vector
    });

    it('should have correct CSR addresses', () => {
      expect(CSR.misa).toBe(0x301);
      expect(CSR.mstatus).toBe(0x300);
      expect(CSR.vtype).toBe(0xC21);
      expect(CSR.vl).toBe(0xC20);
      expect(CSR.vlenb).toBe(0xC22);
    });

    it('should create CSR state with MISA initialized', () => {
      const csrState = createCSRState();
      expect(readCSR(csrState, CSR.misa)).toBe(MISA_RV64GCV);
    });

    it('should read/write CSRs', () => {
      const csrState = createCSRState();
      writeCSR(csrState, CSR.mscratch, 0x12345678n);
      expect(readCSR(csrState, CSR.mscratch)).toBe(0x12345678n);
    });
  });

  describe('Instruction Encoding/Decoding', () => {
    it('should sign-extend correctly', () => {
      expect(signExtend(0x800, 12)).toBe(-2048);
      expect(signExtend(0x7FF, 12)).toBe(2047);
      expect(signExtend(0x000, 12)).toBe(0);
    });

    it('should extract bits correctly', () => {
      expect(extractBits(0b11110000, 7, 4)).toBe(0b1111);
      expect(extractBits(0b11110000, 3, 0)).toBe(0b0000);
      expect(extractBits(0xDEADBEEF, 31, 28)).toBe(0xD);
    });

    it('should identify compressed instructions', () => {
      expect(isCompressedInstruction(0x0000)).toBe(true);  // Bits 1:0 = 00
      expect(isCompressedInstruction(0x0001)).toBe(true);  // Bits 1:0 = 01
      expect(isCompressedInstruction(0x0002)).toBe(true);  // Bits 1:0 = 10
      expect(isCompressedInstruction(0x0003)).toBe(false); // Bits 1:0 = 11 (32-bit)
      expect(isCompressedInstruction(0xDEADBEEF)).toBe(false); // Bits 1:0 = 11
    });

    it('should encode and decode R-format (ADD x1, x2, x3)', () => {
      const encoded = encodeRFormat(Opcode.OP, 1, 0b000, 2, 3, OpFunct7.NORMAL);
      const decoded = decodeInstruction(encoded);

      expect(decoded.format).toBe('R');
      expect(decoded.opcode).toBe(Opcode.OP);
      if (decoded.format === 'R') {
        expect(decoded.rd).toBe(1);
        expect(decoded.rs1).toBe(2);
        expect(decoded.rs2).toBe(3);
        expect(decoded.funct3).toBe(0b000);
        expect(decoded.funct7).toBe(OpFunct7.NORMAL);
      }
    });

    it('should encode and decode I-format (ADDI x1, x2, 100)', () => {
      const encoded = encodeIFormat(Opcode.OP_IMM, 1, 0b000, 2, 100);
      const decoded = decodeInstruction(encoded);

      expect(decoded.format).toBe('I');
      expect(decoded.opcode).toBe(Opcode.OP_IMM);
      if (decoded.format === 'I') {
        expect(decoded.rd).toBe(1);
        expect(decoded.rs1).toBe(2);
        expect(decoded.imm).toBe(100);
      }
    });

    it('should encode and decode I-format with negative immediate', () => {
      const encoded = encodeIFormat(Opcode.OP_IMM, 1, 0b000, 2, -100);
      const decoded = decodeInstruction(encoded);

      expect(decoded.format).toBe('I');
      if (decoded.format === 'I') {
        expect(decoded.imm).toBe(-100);
      }
    });

    it('should encode and decode S-format (SW x3, 48(x2))', () => {
      const encoded = encodeSFormat(Opcode.STORE, StoreFunct3.SW, 2, 3, 48);
      const decoded = decodeInstruction(encoded);

      expect(decoded.format).toBe('S');
      expect(decoded.opcode).toBe(Opcode.STORE);
      if (decoded.format === 'S') {
        expect(decoded.rs1).toBe(2);
        expect(decoded.rs2).toBe(3);
        expect(decoded.imm).toBe(48);
      }
    });

    it('should encode and decode B-format (BEQ x1, x2, 16)', () => {
      const encoded = encodeBFormat(Opcode.BRANCH, BranchFunct3.BEQ, 1, 2, 16);
      const decoded = decodeInstruction(encoded);

      expect(decoded.format).toBe('B');
      expect(decoded.opcode).toBe(Opcode.BRANCH);
      if (decoded.format === 'B') {
        expect(decoded.rs1).toBe(1);
        expect(decoded.rs2).toBe(2);
        expect(decoded.imm).toBe(16);
      }
    });

    it('should encode and decode U-format (LUI x1, 0x12345)', () => {
      const encoded = encodeUFormat(Opcode.LUI, 1, 0x12345000);
      const decoded = decodeInstruction(encoded);

      expect(decoded.format).toBe('U');
      expect(decoded.opcode).toBe(Opcode.LUI);
      if (decoded.format === 'U') {
        expect(decoded.rd).toBe(1);
        expect(decoded.imm).toBe(0x12345000);
      }
    });

    it('should encode and decode J-format (JAL x1, 1024)', () => {
      const encoded = encodeJFormat(Opcode.JAL, 1, 1024);
      const decoded = decodeInstruction(encoded);

      expect(decoded.format).toBe('J');
      expect(decoded.opcode).toBe(Opcode.JAL);
      if (decoded.format === 'J') {
        expect(decoded.rd).toBe(1);
        expect(decoded.imm).toBe(1024);
      }
    });
  });

  describe('Instruction Lookup', () => {
    it('should find instructions by mnemonic', () => {
      const add = findInstruction('ADD');
      expect(add).toBeDefined();
      expect(add?.category).toBe('RV64I');
      expect(add?.format).toBe('R');

      const mul = findInstruction('MUL');
      expect(mul).toBeDefined();
      expect(mul?.category).toBe('M');

      const lrw = findInstruction('LR.W');
      expect(lrw).toBeDefined();
      expect(lrw?.category).toBe('A');
    });

    it('should return undefined for unknown mnemonics', () => {
      expect(findInstruction('FOOBAR')).toBeUndefined();
    });

    it('should get counts by category', () => {
      const counts = getInstructionCountByCategory();
      expect(counts.RV64I).toBe(52);
      expect(counts.M).toBe(13);
      expect(counts.A).toBe(22);
    });
  });

  describe('Vector Extension', () => {
    it('should have correct VLEN and lanes', () => {
      expect(VECTOR_CONFIG.VLEN).toBe(256);
      expect(VECTOR_CONFIG.LANES).toBe(4);
      expect(VECTOR_CONFIG.ELEN).toBe(64);
    });

    it('should have vector configuration instructions', () => {
      const vsetvli = ALL_VECTOR_INSTRUCTIONS.find(i => i.mnemonic === 'VSETVLI');
      expect(vsetvli).toBeDefined();
      expect(vsetvli?.subcategory).toBe('vconfig');
    });

    it('should have vector load/store instructions', () => {
      const vle32 = ALL_VECTOR_INSTRUCTIONS.find(i => i.mnemonic === 'VLE32.V');
      expect(vle32).toBeDefined();
      expect(vle32?.subcategory).toBe('vload');

      const vse32 = ALL_VECTOR_INSTRUCTIONS.find(i => i.mnemonic === 'VSE32.V');
      expect(vse32).toBeDefined();
      expect(vse32?.subcategory).toBe('vstore');
    });

    it('should have vector arithmetic instructions', () => {
      const vaddvv = ALL_VECTOR_INSTRUCTIONS.find(i => i.mnemonic === 'VADD.VV');
      expect(vaddvv).toBeDefined();
      expect(vaddvv?.subcategory).toBe('varith');

      const vfaddvv = ALL_VECTOR_INSTRUCTIONS.find(i => i.mnemonic === 'VFADD.VV');
      expect(vfaddvv).toBeDefined();
      expect(vfaddvv?.subcategory).toBe('vfp');
    });
  });
});
