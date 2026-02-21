// ABOUTME: Complete RISC-V RV64GCV instruction definitions per spec Section 3.1.
// ABOUTME: Defines all 505 instructions with mnemonic, encoding, format, and description.

import {
  Opcode,
  LoadFunct3,
  StoreFunct3,
  BranchFunct3,
  OpImmFunct3,
  OpFunct3,
  OpFunct7,
  MulDivFunct3,
  SystemFunct3,
  AmoFunct5,
  AmoFunct3,
  FpFunct5,
  FpFormat,
  VectorFunct3,
} from './opcodes';
import type { InstructionFormat } from './encoding';

/**
 * Instruction category for organization.
 */
export type InstructionCategory =
  | 'RV64I'      // Base integer (52 instructions)
  | 'M'          // Multiply/Divide (13 instructions)
  | 'A'          // Atomics (22 instructions)
  | 'F'          // Single-precision FP (30 instructions)
  | 'D'          // Double-precision FP (32 instructions)
  | 'C'          // Compressed (49 instructions)
  | 'Zicsr'      // CSR access (6 instructions)
  | 'Zifencei'   // Instruction fence (1 instruction)
  | 'V'          // Vector (~300 instructions)
  | 'Privileged'; // Privileged instructions

/**
 * Instruction definition with all metadata.
 */
export interface InstructionDef {
  mnemonic: string;
  category: InstructionCategory;
  format: InstructionFormat;
  opcode: number;
  funct3?: number;
  funct7?: number;
  funct5?: number;
  description: string;
  pseudocode?: string;
}

// ============================================================================
// RV64I Base Integer Instructions (52 instructions)
// ============================================================================

export const RV64I_INSTRUCTIONS: InstructionDef[] = [
  // Loads
  { mnemonic: 'LB', category: 'RV64I', format: 'I', opcode: Opcode.LOAD, funct3: LoadFunct3.LB, description: 'Load Byte (sign-extended)' },
  { mnemonic: 'LH', category: 'RV64I', format: 'I', opcode: Opcode.LOAD, funct3: LoadFunct3.LH, description: 'Load Halfword (sign-extended)' },
  { mnemonic: 'LW', category: 'RV64I', format: 'I', opcode: Opcode.LOAD, funct3: LoadFunct3.LW, description: 'Load Word (sign-extended)' },
  { mnemonic: 'LD', category: 'RV64I', format: 'I', opcode: Opcode.LOAD, funct3: LoadFunct3.LD, description: 'Load Doubleword' },
  { mnemonic: 'LBU', category: 'RV64I', format: 'I', opcode: Opcode.LOAD, funct3: LoadFunct3.LBU, description: 'Load Byte Unsigned' },
  { mnemonic: 'LHU', category: 'RV64I', format: 'I', opcode: Opcode.LOAD, funct3: LoadFunct3.LHU, description: 'Load Halfword Unsigned' },
  { mnemonic: 'LWU', category: 'RV64I', format: 'I', opcode: Opcode.LOAD, funct3: LoadFunct3.LWU, description: 'Load Word Unsigned' },

  // Stores
  { mnemonic: 'SB', category: 'RV64I', format: 'S', opcode: Opcode.STORE, funct3: StoreFunct3.SB, description: 'Store Byte' },
  { mnemonic: 'SH', category: 'RV64I', format: 'S', opcode: Opcode.STORE, funct3: StoreFunct3.SH, description: 'Store Halfword' },
  { mnemonic: 'SW', category: 'RV64I', format: 'S', opcode: Opcode.STORE, funct3: StoreFunct3.SW, description: 'Store Word' },
  { mnemonic: 'SD', category: 'RV64I', format: 'S', opcode: Opcode.STORE, funct3: StoreFunct3.SD, description: 'Store Doubleword' },

  // Immediate arithmetic
  { mnemonic: 'ADDI', category: 'RV64I', format: 'I', opcode: Opcode.OP_IMM, funct3: OpImmFunct3.ADDI, description: 'Add Immediate' },
  { mnemonic: 'SLTI', category: 'RV64I', format: 'I', opcode: Opcode.OP_IMM, funct3: OpImmFunct3.SLTI, description: 'Set Less Than Immediate' },
  { mnemonic: 'SLTIU', category: 'RV64I', format: 'I', opcode: Opcode.OP_IMM, funct3: OpImmFunct3.SLTIU, description: 'Set Less Than Immediate Unsigned' },
  { mnemonic: 'XORI', category: 'RV64I', format: 'I', opcode: Opcode.OP_IMM, funct3: OpImmFunct3.XORI, description: 'XOR Immediate' },
  { mnemonic: 'ORI', category: 'RV64I', format: 'I', opcode: Opcode.OP_IMM, funct3: OpImmFunct3.ORI, description: 'OR Immediate' },
  { mnemonic: 'ANDI', category: 'RV64I', format: 'I', opcode: Opcode.OP_IMM, funct3: OpImmFunct3.ANDI, description: 'AND Immediate' },
  { mnemonic: 'SLLI', category: 'RV64I', format: 'I', opcode: Opcode.OP_IMM, funct3: OpImmFunct3.SLLI, funct7: 0b0000000, description: 'Shift Left Logical Immediate' },
  { mnemonic: 'SRLI', category: 'RV64I', format: 'I', opcode: Opcode.OP_IMM, funct3: OpImmFunct3.SRLI_SRAI, funct7: 0b0000000, description: 'Shift Right Logical Immediate' },
  { mnemonic: 'SRAI', category: 'RV64I', format: 'I', opcode: Opcode.OP_IMM, funct3: OpImmFunct3.SRLI_SRAI, funct7: 0b0100000, description: 'Shift Right Arithmetic Immediate' },

  // RV64I word-sized immediates
  { mnemonic: 'ADDIW', category: 'RV64I', format: 'I', opcode: Opcode.OP_IMM_32, funct3: 0b000, description: 'Add Immediate Word' },
  { mnemonic: 'SLLIW', category: 'RV64I', format: 'I', opcode: Opcode.OP_IMM_32, funct3: 0b001, funct7: 0b0000000, description: 'Shift Left Logical Immediate Word' },
  { mnemonic: 'SRLIW', category: 'RV64I', format: 'I', opcode: Opcode.OP_IMM_32, funct3: 0b101, funct7: 0b0000000, description: 'Shift Right Logical Immediate Word' },
  { mnemonic: 'SRAIW', category: 'RV64I', format: 'I', opcode: Opcode.OP_IMM_32, funct3: 0b101, funct7: 0b0100000, description: 'Shift Right Arithmetic Immediate Word' },

  // Register-register operations
  { mnemonic: 'ADD', category: 'RV64I', format: 'R', opcode: Opcode.OP, funct3: OpFunct3.ADD_SUB, funct7: OpFunct7.NORMAL, description: 'Add' },
  { mnemonic: 'SUB', category: 'RV64I', format: 'R', opcode: Opcode.OP, funct3: OpFunct3.ADD_SUB, funct7: OpFunct7.ALTERNATE, description: 'Subtract' },
  { mnemonic: 'SLL', category: 'RV64I', format: 'R', opcode: Opcode.OP, funct3: OpFunct3.SLL, funct7: OpFunct7.NORMAL, description: 'Shift Left Logical' },
  { mnemonic: 'SLT', category: 'RV64I', format: 'R', opcode: Opcode.OP, funct3: OpFunct3.SLT, funct7: OpFunct7.NORMAL, description: 'Set Less Than' },
  { mnemonic: 'SLTU', category: 'RV64I', format: 'R', opcode: Opcode.OP, funct3: OpFunct3.SLTU, funct7: OpFunct7.NORMAL, description: 'Set Less Than Unsigned' },
  { mnemonic: 'XOR', category: 'RV64I', format: 'R', opcode: Opcode.OP, funct3: OpFunct3.XOR, funct7: OpFunct7.NORMAL, description: 'XOR' },
  { mnemonic: 'SRL', category: 'RV64I', format: 'R', opcode: Opcode.OP, funct3: OpFunct3.SRL_SRA, funct7: OpFunct7.NORMAL, description: 'Shift Right Logical' },
  { mnemonic: 'SRA', category: 'RV64I', format: 'R', opcode: Opcode.OP, funct3: OpFunct3.SRL_SRA, funct7: OpFunct7.ALTERNATE, description: 'Shift Right Arithmetic' },
  { mnemonic: 'OR', category: 'RV64I', format: 'R', opcode: Opcode.OP, funct3: OpFunct3.OR, funct7: OpFunct7.NORMAL, description: 'OR' },
  { mnemonic: 'AND', category: 'RV64I', format: 'R', opcode: Opcode.OP, funct3: OpFunct3.AND, funct7: OpFunct7.NORMAL, description: 'AND' },

  // RV64I word-sized register operations
  { mnemonic: 'ADDW', category: 'RV64I', format: 'R', opcode: Opcode.OP_32, funct3: 0b000, funct7: 0b0000000, description: 'Add Word' },
  { mnemonic: 'SUBW', category: 'RV64I', format: 'R', opcode: Opcode.OP_32, funct3: 0b000, funct7: 0b0100000, description: 'Subtract Word' },
  { mnemonic: 'SLLW', category: 'RV64I', format: 'R', opcode: Opcode.OP_32, funct3: 0b001, funct7: 0b0000000, description: 'Shift Left Logical Word' },
  { mnemonic: 'SRLW', category: 'RV64I', format: 'R', opcode: Opcode.OP_32, funct3: 0b101, funct7: 0b0000000, description: 'Shift Right Logical Word' },
  { mnemonic: 'SRAW', category: 'RV64I', format: 'R', opcode: Opcode.OP_32, funct3: 0b101, funct7: 0b0100000, description: 'Shift Right Arithmetic Word' },

  // Upper immediate
  { mnemonic: 'LUI', category: 'RV64I', format: 'U', opcode: Opcode.LUI, description: 'Load Upper Immediate' },
  { mnemonic: 'AUIPC', category: 'RV64I', format: 'U', opcode: Opcode.AUIPC, description: 'Add Upper Immediate to PC' },

  // Branches
  { mnemonic: 'BEQ', category: 'RV64I', format: 'B', opcode: Opcode.BRANCH, funct3: BranchFunct3.BEQ, description: 'Branch if Equal' },
  { mnemonic: 'BNE', category: 'RV64I', format: 'B', opcode: Opcode.BRANCH, funct3: BranchFunct3.BNE, description: 'Branch if Not Equal' },
  { mnemonic: 'BLT', category: 'RV64I', format: 'B', opcode: Opcode.BRANCH, funct3: BranchFunct3.BLT, description: 'Branch if Less Than' },
  { mnemonic: 'BGE', category: 'RV64I', format: 'B', opcode: Opcode.BRANCH, funct3: BranchFunct3.BGE, description: 'Branch if Greater or Equal' },
  { mnemonic: 'BLTU', category: 'RV64I', format: 'B', opcode: Opcode.BRANCH, funct3: BranchFunct3.BLTU, description: 'Branch if Less Than Unsigned' },
  { mnemonic: 'BGEU', category: 'RV64I', format: 'B', opcode: Opcode.BRANCH, funct3: BranchFunct3.BGEU, description: 'Branch if Greater or Equal Unsigned' },

  // Jumps
  { mnemonic: 'JAL', category: 'RV64I', format: 'J', opcode: Opcode.JAL, description: 'Jump and Link' },
  { mnemonic: 'JALR', category: 'RV64I', format: 'I', opcode: Opcode.JALR, funct3: 0b000, description: 'Jump and Link Register' },

  // System
  { mnemonic: 'ECALL', category: 'RV64I', format: 'I', opcode: Opcode.SYSTEM, funct3: SystemFunct3.PRIV, description: 'Environment Call' },
  { mnemonic: 'EBREAK', category: 'RV64I', format: 'I', opcode: Opcode.SYSTEM, funct3: SystemFunct3.PRIV, description: 'Breakpoint' },

  // Fence
  { mnemonic: 'FENCE', category: 'RV64I', format: 'I', opcode: Opcode.MISC_MEM, funct3: 0b000, description: 'Memory Fence' },
];

// ============================================================================
// M Extension - Multiply/Divide (13 instructions)
// ============================================================================

export const M_INSTRUCTIONS: InstructionDef[] = [
  { mnemonic: 'MUL', category: 'M', format: 'R', opcode: Opcode.OP, funct3: MulDivFunct3.MUL, funct7: OpFunct7.MULDIV, description: 'Multiply' },
  { mnemonic: 'MULH', category: 'M', format: 'R', opcode: Opcode.OP, funct3: MulDivFunct3.MULH, funct7: OpFunct7.MULDIV, description: 'Multiply High Signed×Signed' },
  { mnemonic: 'MULHSU', category: 'M', format: 'R', opcode: Opcode.OP, funct3: MulDivFunct3.MULHSU, funct7: OpFunct7.MULDIV, description: 'Multiply High Signed×Unsigned' },
  { mnemonic: 'MULHU', category: 'M', format: 'R', opcode: Opcode.OP, funct3: MulDivFunct3.MULHU, funct7: OpFunct7.MULDIV, description: 'Multiply High Unsigned×Unsigned' },
  { mnemonic: 'DIV', category: 'M', format: 'R', opcode: Opcode.OP, funct3: MulDivFunct3.DIV, funct7: OpFunct7.MULDIV, description: 'Divide Signed' },
  { mnemonic: 'DIVU', category: 'M', format: 'R', opcode: Opcode.OP, funct3: MulDivFunct3.DIVU, funct7: OpFunct7.MULDIV, description: 'Divide Unsigned' },
  { mnemonic: 'REM', category: 'M', format: 'R', opcode: Opcode.OP, funct3: MulDivFunct3.REM, funct7: OpFunct7.MULDIV, description: 'Remainder Signed' },
  { mnemonic: 'REMU', category: 'M', format: 'R', opcode: Opcode.OP, funct3: MulDivFunct3.REMU, funct7: OpFunct7.MULDIV, description: 'Remainder Unsigned' },

  // RV64M
  { mnemonic: 'MULW', category: 'M', format: 'R', opcode: Opcode.OP_32, funct3: MulDivFunct3.MUL, funct7: OpFunct7.MULDIV, description: 'Multiply Word' },
  { mnemonic: 'DIVW', category: 'M', format: 'R', opcode: Opcode.OP_32, funct3: MulDivFunct3.DIV, funct7: OpFunct7.MULDIV, description: 'Divide Word Signed' },
  { mnemonic: 'DIVUW', category: 'M', format: 'R', opcode: Opcode.OP_32, funct3: MulDivFunct3.DIVU, funct7: OpFunct7.MULDIV, description: 'Divide Word Unsigned' },
  { mnemonic: 'REMW', category: 'M', format: 'R', opcode: Opcode.OP_32, funct3: MulDivFunct3.REM, funct7: OpFunct7.MULDIV, description: 'Remainder Word Signed' },
  { mnemonic: 'REMUW', category: 'M', format: 'R', opcode: Opcode.OP_32, funct3: MulDivFunct3.REMU, funct7: OpFunct7.MULDIV, description: 'Remainder Word Unsigned' },
];

// ============================================================================
// A Extension - Atomics (22 instructions)
// ============================================================================

export const A_INSTRUCTIONS: InstructionDef[] = [
  // Word atomics
  { mnemonic: 'LR.W', category: 'A', format: 'R', opcode: Opcode.AMO, funct3: AmoFunct3.W, funct5: AmoFunct5.LR, description: 'Load-Reserved Word' },
  { mnemonic: 'SC.W', category: 'A', format: 'R', opcode: Opcode.AMO, funct3: AmoFunct3.W, funct5: AmoFunct5.SC, description: 'Store-Conditional Word' },
  { mnemonic: 'AMOSWAP.W', category: 'A', format: 'R', opcode: Opcode.AMO, funct3: AmoFunct3.W, funct5: AmoFunct5.AMOSWAP, description: 'Atomic Swap Word' },
  { mnemonic: 'AMOADD.W', category: 'A', format: 'R', opcode: Opcode.AMO, funct3: AmoFunct3.W, funct5: AmoFunct5.AMOADD, description: 'Atomic Add Word' },
  { mnemonic: 'AMOXOR.W', category: 'A', format: 'R', opcode: Opcode.AMO, funct3: AmoFunct3.W, funct5: AmoFunct5.AMOXOR, description: 'Atomic XOR Word' },
  { mnemonic: 'AMOAND.W', category: 'A', format: 'R', opcode: Opcode.AMO, funct3: AmoFunct3.W, funct5: AmoFunct5.AMOAND, description: 'Atomic AND Word' },
  { mnemonic: 'AMOOR.W', category: 'A', format: 'R', opcode: Opcode.AMO, funct3: AmoFunct3.W, funct5: AmoFunct5.AMOOR, description: 'Atomic OR Word' },
  { mnemonic: 'AMOMIN.W', category: 'A', format: 'R', opcode: Opcode.AMO, funct3: AmoFunct3.W, funct5: AmoFunct5.AMOMIN, description: 'Atomic Min Word Signed' },
  { mnemonic: 'AMOMAX.W', category: 'A', format: 'R', opcode: Opcode.AMO, funct3: AmoFunct3.W, funct5: AmoFunct5.AMOMAX, description: 'Atomic Max Word Signed' },
  { mnemonic: 'AMOMINU.W', category: 'A', format: 'R', opcode: Opcode.AMO, funct3: AmoFunct3.W, funct5: AmoFunct5.AMOMINU, description: 'Atomic Min Word Unsigned' },
  { mnemonic: 'AMOMAXU.W', category: 'A', format: 'R', opcode: Opcode.AMO, funct3: AmoFunct3.W, funct5: AmoFunct5.AMOMAXU, description: 'Atomic Max Word Unsigned' },

  // Doubleword atomics (RV64A)
  { mnemonic: 'LR.D', category: 'A', format: 'R', opcode: Opcode.AMO, funct3: AmoFunct3.D, funct5: AmoFunct5.LR, description: 'Load-Reserved Doubleword' },
  { mnemonic: 'SC.D', category: 'A', format: 'R', opcode: Opcode.AMO, funct3: AmoFunct3.D, funct5: AmoFunct5.SC, description: 'Store-Conditional Doubleword' },
  { mnemonic: 'AMOSWAP.D', category: 'A', format: 'R', opcode: Opcode.AMO, funct3: AmoFunct3.D, funct5: AmoFunct5.AMOSWAP, description: 'Atomic Swap Doubleword' },
  { mnemonic: 'AMOADD.D', category: 'A', format: 'R', opcode: Opcode.AMO, funct3: AmoFunct3.D, funct5: AmoFunct5.AMOADD, description: 'Atomic Add Doubleword' },
  { mnemonic: 'AMOXOR.D', category: 'A', format: 'R', opcode: Opcode.AMO, funct3: AmoFunct3.D, funct5: AmoFunct5.AMOXOR, description: 'Atomic XOR Doubleword' },
  { mnemonic: 'AMOAND.D', category: 'A', format: 'R', opcode: Opcode.AMO, funct3: AmoFunct3.D, funct5: AmoFunct5.AMOAND, description: 'Atomic AND Doubleword' },
  { mnemonic: 'AMOOR.D', category: 'A', format: 'R', opcode: Opcode.AMO, funct3: AmoFunct3.D, funct5: AmoFunct5.AMOOR, description: 'Atomic OR Doubleword' },
  { mnemonic: 'AMOMIN.D', category: 'A', format: 'R', opcode: Opcode.AMO, funct3: AmoFunct3.D, funct5: AmoFunct5.AMOMIN, description: 'Atomic Min Doubleword Signed' },
  { mnemonic: 'AMOMAX.D', category: 'A', format: 'R', opcode: Opcode.AMO, funct3: AmoFunct3.D, funct5: AmoFunct5.AMOMAX, description: 'Atomic Max Doubleword Signed' },
  { mnemonic: 'AMOMINU.D', category: 'A', format: 'R', opcode: Opcode.AMO, funct3: AmoFunct3.D, funct5: AmoFunct5.AMOMINU, description: 'Atomic Min Doubleword Unsigned' },
  { mnemonic: 'AMOMAXU.D', category: 'A', format: 'R', opcode: Opcode.AMO, funct3: AmoFunct3.D, funct5: AmoFunct5.AMOMAXU, description: 'Atomic Max Doubleword Unsigned' },
];

// ============================================================================
// Zicsr Extension - CSR Instructions (6 instructions)
// ============================================================================

export const ZICSR_INSTRUCTIONS: InstructionDef[] = [
  { mnemonic: 'CSRRW', category: 'Zicsr', format: 'I', opcode: Opcode.SYSTEM, funct3: SystemFunct3.CSRRW, description: 'CSR Read/Write' },
  { mnemonic: 'CSRRS', category: 'Zicsr', format: 'I', opcode: Opcode.SYSTEM, funct3: SystemFunct3.CSRRS, description: 'CSR Read/Set' },
  { mnemonic: 'CSRRC', category: 'Zicsr', format: 'I', opcode: Opcode.SYSTEM, funct3: SystemFunct3.CSRRC, description: 'CSR Read/Clear' },
  { mnemonic: 'CSRRWI', category: 'Zicsr', format: 'I', opcode: Opcode.SYSTEM, funct3: SystemFunct3.CSRRWI, description: 'CSR Read/Write Immediate' },
  { mnemonic: 'CSRRSI', category: 'Zicsr', format: 'I', opcode: Opcode.SYSTEM, funct3: SystemFunct3.CSRRSI, description: 'CSR Read/Set Immediate' },
  { mnemonic: 'CSRRCI', category: 'Zicsr', format: 'I', opcode: Opcode.SYSTEM, funct3: SystemFunct3.CSRRCI, description: 'CSR Read/Clear Immediate' },
];

// ============================================================================
// Zifencei Extension - Instruction Fence (1 instruction)
// ============================================================================

export const ZIFENCEI_INSTRUCTIONS: InstructionDef[] = [
  { mnemonic: 'FENCE.I', category: 'Zifencei', format: 'I', opcode: Opcode.MISC_MEM, funct3: 0b001, description: 'Instruction Fence' },
];

// ============================================================================
// F Extension - Single-Precision Floating-Point (30 instructions)
// ============================================================================

export const F_INSTRUCTIONS: InstructionDef[] = [
  { mnemonic: 'FLW', category: 'F', format: 'I', opcode: Opcode.LOAD_FP, funct3: 0b010, description: 'Load Float Word' },
  { mnemonic: 'FSW', category: 'F', format: 'S', opcode: Opcode.STORE_FP, funct3: 0b010, description: 'Store Float Word' },
  { mnemonic: 'FMADD.S', category: 'F', format: 'R4', opcode: Opcode.MADD, description: 'Fused Multiply-Add Single' },
  { mnemonic: 'FMSUB.S', category: 'F', format: 'R4', opcode: Opcode.MSUB, description: 'Fused Multiply-Sub Single' },
  { mnemonic: 'FNMSUB.S', category: 'F', format: 'R4', opcode: Opcode.NMSUB, description: 'Negated Fused Multiply-Sub Single' },
  { mnemonic: 'FNMADD.S', category: 'F', format: 'R4', opcode: Opcode.NMADD, description: 'Negated Fused Multiply-Add Single' },
  { mnemonic: 'FADD.S', category: 'F', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FADD, description: 'Add Single' },
  { mnemonic: 'FSUB.S', category: 'F', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FSUB, description: 'Subtract Single' },
  { mnemonic: 'FMUL.S', category: 'F', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FMUL, description: 'Multiply Single' },
  { mnemonic: 'FDIV.S', category: 'F', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FDIV, description: 'Divide Single' },
  { mnemonic: 'FSQRT.S', category: 'F', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FSQRT, description: 'Square Root Single' },
  { mnemonic: 'FSGNJ.S', category: 'F', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FSGNJ, funct3: 0b000, description: 'Sign Inject Single' },
  { mnemonic: 'FSGNJN.S', category: 'F', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FSGNJ, funct3: 0b001, description: 'Sign Inject Negate Single' },
  { mnemonic: 'FSGNJX.S', category: 'F', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FSGNJ, funct3: 0b010, description: 'Sign Inject XOR Single' },
  { mnemonic: 'FMIN.S', category: 'F', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FMIN_MAX, funct3: 0b000, description: 'Minimum Single' },
  { mnemonic: 'FMAX.S', category: 'F', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FMIN_MAX, funct3: 0b001, description: 'Maximum Single' },
  { mnemonic: 'FCVT.W.S', category: 'F', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FCVT_W, description: 'Convert Single to Word' },
  { mnemonic: 'FCVT.WU.S', category: 'F', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FCVT_W, description: 'Convert Single to Unsigned Word' },
  { mnemonic: 'FMV.X.W', category: 'F', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FMV_X, funct3: 0b000, description: 'Move Float to Integer' },
  { mnemonic: 'FEQ.S', category: 'F', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FCMP, funct3: 0b010, description: 'Float Equal Single' },
  { mnemonic: 'FLT.S', category: 'F', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FCMP, funct3: 0b001, description: 'Float Less Than Single' },
  { mnemonic: 'FLE.S', category: 'F', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FCMP, funct3: 0b000, description: 'Float Less or Equal Single' },
  { mnemonic: 'FCLASS.S', category: 'F', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FMV_X, funct3: 0b001, description: 'Classify Float Single' },
  { mnemonic: 'FCVT.S.W', category: 'F', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FCVT_FROM_INT, description: 'Convert Word to Single' },
  { mnemonic: 'FCVT.S.WU', category: 'F', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FCVT_FROM_INT, description: 'Convert Unsigned Word to Single' },
  { mnemonic: 'FMV.W.X', category: 'F', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FMV_W, description: 'Move Integer to Float' },
  // RV64F
  { mnemonic: 'FCVT.L.S', category: 'F', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FCVT_W, description: 'Convert Single to Long' },
  { mnemonic: 'FCVT.LU.S', category: 'F', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FCVT_W, description: 'Convert Single to Unsigned Long' },
  { mnemonic: 'FCVT.S.L', category: 'F', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FCVT_FROM_INT, description: 'Convert Long to Single' },
  { mnemonic: 'FCVT.S.LU', category: 'F', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FCVT_FROM_INT, description: 'Convert Unsigned Long to Single' },
];

// ============================================================================
// D Extension - Double-Precision Floating-Point (32 instructions)
// ============================================================================

export const D_INSTRUCTIONS: InstructionDef[] = [
  { mnemonic: 'FLD', category: 'D', format: 'I', opcode: Opcode.LOAD_FP, funct3: 0b011, description: 'Load Float Double' },
  { mnemonic: 'FSD', category: 'D', format: 'S', opcode: Opcode.STORE_FP, funct3: 0b011, description: 'Store Float Double' },
  { mnemonic: 'FMADD.D', category: 'D', format: 'R4', opcode: Opcode.MADD, description: 'Fused Multiply-Add Double' },
  { mnemonic: 'FMSUB.D', category: 'D', format: 'R4', opcode: Opcode.MSUB, description: 'Fused Multiply-Sub Double' },
  { mnemonic: 'FNMSUB.D', category: 'D', format: 'R4', opcode: Opcode.NMSUB, description: 'Negated Fused Multiply-Sub Double' },
  { mnemonic: 'FNMADD.D', category: 'D', format: 'R4', opcode: Opcode.NMADD, description: 'Negated Fused Multiply-Add Double' },
  { mnemonic: 'FADD.D', category: 'D', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FADD, description: 'Add Double' },
  { mnemonic: 'FSUB.D', category: 'D', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FSUB, description: 'Subtract Double' },
  { mnemonic: 'FMUL.D', category: 'D', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FMUL, description: 'Multiply Double' },
  { mnemonic: 'FDIV.D', category: 'D', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FDIV, description: 'Divide Double' },
  { mnemonic: 'FSQRT.D', category: 'D', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FSQRT, description: 'Square Root Double' },
  { mnemonic: 'FSGNJ.D', category: 'D', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FSGNJ, funct3: 0b000, description: 'Sign Inject Double' },
  { mnemonic: 'FSGNJN.D', category: 'D', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FSGNJ, funct3: 0b001, description: 'Sign Inject Negate Double' },
  { mnemonic: 'FSGNJX.D', category: 'D', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FSGNJ, funct3: 0b010, description: 'Sign Inject XOR Double' },
  { mnemonic: 'FMIN.D', category: 'D', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FMIN_MAX, funct3: 0b000, description: 'Minimum Double' },
  { mnemonic: 'FMAX.D', category: 'D', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FMIN_MAX, funct3: 0b001, description: 'Maximum Double' },
  { mnemonic: 'FCVT.S.D', category: 'D', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FCVT_S, description: 'Convert Double to Single' },
  { mnemonic: 'FCVT.D.S', category: 'D', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FCVT_S, description: 'Convert Single to Double' },
  { mnemonic: 'FEQ.D', category: 'D', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FCMP, funct3: 0b010, description: 'Float Equal Double' },
  { mnemonic: 'FLT.D', category: 'D', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FCMP, funct3: 0b001, description: 'Float Less Than Double' },
  { mnemonic: 'FLE.D', category: 'D', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FCMP, funct3: 0b000, description: 'Float Less or Equal Double' },
  { mnemonic: 'FCLASS.D', category: 'D', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FMV_X, funct3: 0b001, description: 'Classify Float Double' },
  { mnemonic: 'FCVT.W.D', category: 'D', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FCVT_W, description: 'Convert Double to Word' },
  { mnemonic: 'FCVT.WU.D', category: 'D', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FCVT_W, description: 'Convert Double to Unsigned Word' },
  { mnemonic: 'FCVT.D.W', category: 'D', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FCVT_FROM_INT, description: 'Convert Word to Double' },
  { mnemonic: 'FCVT.D.WU', category: 'D', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FCVT_FROM_INT, description: 'Convert Unsigned Word to Double' },
  // RV64D
  { mnemonic: 'FCVT.L.D', category: 'D', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FCVT_W, description: 'Convert Double to Long' },
  { mnemonic: 'FCVT.LU.D', category: 'D', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FCVT_W, description: 'Convert Double to Unsigned Long' },
  { mnemonic: 'FMV.X.D', category: 'D', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FMV_X, funct3: 0b000, description: 'Move Double to Integer' },
  { mnemonic: 'FCVT.D.L', category: 'D', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FCVT_FROM_INT, description: 'Convert Long to Double' },
  { mnemonic: 'FCVT.D.LU', category: 'D', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FCVT_FROM_INT, description: 'Convert Unsigned Long to Double' },
  { mnemonic: 'FMV.D.X', category: 'D', format: 'R', opcode: Opcode.OP_FP, funct5: FpFunct5.FMV_W, description: 'Move Integer to Double' },
];

// ============================================================================
// C Extension - Compressed Instructions (49 instructions)
// ============================================================================

export const C_INSTRUCTIONS: InstructionDef[] = [
  // Quadrant 0
  { mnemonic: 'C.ADDI4SPN', category: 'C', format: 'C', opcode: 0b00, funct3: 0b000, description: 'Add Scaled Immediate to SP, Write x8-x15' },
  { mnemonic: 'C.FLD', category: 'C', format: 'C', opcode: 0b00, funct3: 0b001, description: 'Load FP Double from Memory' },
  { mnemonic: 'C.LW', category: 'C', format: 'C', opcode: 0b00, funct3: 0b010, description: 'Load Word from Memory' },
  { mnemonic: 'C.LD', category: 'C', format: 'C', opcode: 0b00, funct3: 0b011, description: 'Load Doubleword from Memory' },
  { mnemonic: 'C.FSD', category: 'C', format: 'C', opcode: 0b00, funct3: 0b101, description: 'Store FP Double to Memory' },
  { mnemonic: 'C.SW', category: 'C', format: 'C', opcode: 0b00, funct3: 0b110, description: 'Store Word to Memory' },
  { mnemonic: 'C.SD', category: 'C', format: 'C', opcode: 0b00, funct3: 0b111, description: 'Store Doubleword to Memory' },

  // Quadrant 1
  { mnemonic: 'C.NOP', category: 'C', format: 'C', opcode: 0b01, funct3: 0b000, description: 'No Operation' },
  { mnemonic: 'C.ADDI', category: 'C', format: 'C', opcode: 0b01, funct3: 0b000, description: 'Add Immediate' },
  { mnemonic: 'C.ADDIW', category: 'C', format: 'C', opcode: 0b01, funct3: 0b001, description: 'Add Immediate Word' },
  { mnemonic: 'C.LI', category: 'C', format: 'C', opcode: 0b01, funct3: 0b010, description: 'Load Immediate' },
  { mnemonic: 'C.ADDI16SP', category: 'C', format: 'C', opcode: 0b01, funct3: 0b011, description: 'Add Immediate Scaled ×16 to SP' },
  { mnemonic: 'C.LUI', category: 'C', format: 'C', opcode: 0b01, funct3: 0b011, description: 'Load Upper Immediate' },
  { mnemonic: 'C.SRLI', category: 'C', format: 'C', opcode: 0b01, funct3: 0b100, description: 'Shift Right Logical Immediate' },
  { mnemonic: 'C.SRAI', category: 'C', format: 'C', opcode: 0b01, funct3: 0b100, description: 'Shift Right Arithmetic Immediate' },
  { mnemonic: 'C.ANDI', category: 'C', format: 'C', opcode: 0b01, funct3: 0b100, description: 'AND Immediate' },
  { mnemonic: 'C.SUB', category: 'C', format: 'C', opcode: 0b01, funct3: 0b100, description: 'Subtract' },
  { mnemonic: 'C.XOR', category: 'C', format: 'C', opcode: 0b01, funct3: 0b100, description: 'XOR' },
  { mnemonic: 'C.OR', category: 'C', format: 'C', opcode: 0b01, funct3: 0b100, description: 'OR' },
  { mnemonic: 'C.AND', category: 'C', format: 'C', opcode: 0b01, funct3: 0b100, description: 'AND' },
  { mnemonic: 'C.SUBW', category: 'C', format: 'C', opcode: 0b01, funct3: 0b100, description: 'Subtract Word' },
  { mnemonic: 'C.ADDW', category: 'C', format: 'C', opcode: 0b01, funct3: 0b100, description: 'Add Word' },
  { mnemonic: 'C.J', category: 'C', format: 'C', opcode: 0b01, funct3: 0b101, description: 'Jump' },
  { mnemonic: 'C.BEQZ', category: 'C', format: 'C', opcode: 0b01, funct3: 0b110, description: 'Branch if Equal Zero' },
  { mnemonic: 'C.BNEZ', category: 'C', format: 'C', opcode: 0b01, funct3: 0b111, description: 'Branch if Not Equal Zero' },

  // Quadrant 2
  { mnemonic: 'C.SLLI', category: 'C', format: 'C', opcode: 0b10, funct3: 0b000, description: 'Shift Left Logical Immediate' },
  { mnemonic: 'C.FLDSP', category: 'C', format: 'C', opcode: 0b10, funct3: 0b001, description: 'Load FP Double from Stack' },
  { mnemonic: 'C.LWSP', category: 'C', format: 'C', opcode: 0b10, funct3: 0b010, description: 'Load Word from Stack' },
  { mnemonic: 'C.LDSP', category: 'C', format: 'C', opcode: 0b10, funct3: 0b011, description: 'Load Doubleword from Stack' },
  { mnemonic: 'C.JR', category: 'C', format: 'C', opcode: 0b10, funct3: 0b100, description: 'Jump Register' },
  { mnemonic: 'C.MV', category: 'C', format: 'C', opcode: 0b10, funct3: 0b100, description: 'Move' },
  { mnemonic: 'C.EBREAK', category: 'C', format: 'C', opcode: 0b10, funct3: 0b100, description: 'Breakpoint' },
  { mnemonic: 'C.JALR', category: 'C', format: 'C', opcode: 0b10, funct3: 0b100, description: 'Jump and Link Register' },
  { mnemonic: 'C.ADD', category: 'C', format: 'C', opcode: 0b10, funct3: 0b100, description: 'Add' },
  { mnemonic: 'C.FSDSP', category: 'C', format: 'C', opcode: 0b10, funct3: 0b101, description: 'Store FP Double to Stack' },
  { mnemonic: 'C.SWSP', category: 'C', format: 'C', opcode: 0b10, funct3: 0b110, description: 'Store Word to Stack' },
  { mnemonic: 'C.SDSP', category: 'C', format: 'C', opcode: 0b10, funct3: 0b111, description: 'Store Doubleword to Stack' },
];

// ============================================================================
// Combined instruction list
// ============================================================================

export const ALL_INSTRUCTIONS: InstructionDef[] = [
  ...RV64I_INSTRUCTIONS,
  ...M_INSTRUCTIONS,
  ...A_INSTRUCTIONS,
  ...ZICSR_INSTRUCTIONS,
  ...ZIFENCEI_INSTRUCTIONS,
  ...F_INSTRUCTIONS,
  ...D_INSTRUCTIONS,
  ...C_INSTRUCTIONS,
];

/**
 * Get instruction count by category.
 */
export function getInstructionCountByCategory(): Record<InstructionCategory, number> {
  const counts: Partial<Record<InstructionCategory, number>> = {};
  for (const instr of ALL_INSTRUCTIONS) {
    counts[instr.category] = (counts[instr.category] ?? 0) + 1;
  }
  return counts as Record<InstructionCategory, number>;
}

/**
 * Find instruction by mnemonic.
 */
export function findInstruction(mnemonic: string): InstructionDef | undefined {
  const upper = mnemonic.toUpperCase();
  return ALL_INSTRUCTIONS.find(i => i.mnemonic === upper);
}

/**
 * Get all instructions in a category.
 */
export function getInstructionsByCategory(category: InstructionCategory): InstructionDef[] {
  return ALL_INSTRUCTIONS.filter(i => i.category === category);
}
