// ABOUTME: Main instruction encoder for RISC-V assembler.
// ABOUTME: Converts parsed instructions into machine code bytes.

import type { Instruction, Operand, RegisterOperand, ImmediateOperand, MemoryOperand, LabelOperand, RelocOperand, Expression, CSROperand } from '../parser/AST';
import type { SourceLocation } from '../tokenizer/SourceLocation';
import type { Symbol, Relocation, RelocationType, Extension, SectionType } from '../types';
import { lookupInstruction, type AssemblerInstructionDef } from './InstructionTable';
import { encodeRType, type RTypeFields, encodeRTypeAtomic } from './formats/RType';
import { encodeIType, encodeShiftImmediate, type ITypeFields } from './formats/IType';
import { encodeSType, type STypeFields } from './formats/SType';
import { encodeBType, type BTypeFields, calculateBranchOffset } from './formats/BType';
import { encodeUType, type UTypeFields, splitForLuiAddi } from './formats/UType';
import { encodeJType, type JTypeFields, calculateJumpOffset } from './formats/JType';
import {
  encodeCR,
  encodeCI,
  encodeCSS,
  encodeCIW,
  encodeCL,
  encodeCS,
  encodeCA,
  encodeCB,
  encodeCJ,
  toCompressedRegister,
  CQuadrant,
} from './formats/CType';
import { IntegerRegisterABI } from '../../riscv/isa/registers';
import { Opcode } from '../../riscv/isa/opcodes';
import { lookupCSRAddress } from '../../riscv/isa/csr';

/**
 * Encoded instruction result.
 */
export interface EncodedInstruction {
  /** Encoded bytes (4 bytes for normal, 2 for compressed) */
  bytes: Uint8Array;
  /** Size in bytes */
  size: number;
  /** Relocations needed for this instruction */
  relocations: Relocation[];
  /** Whether this is a pseudo-instruction that expands to multiple instructions */
  expanded?: EncodedInstruction[];
}

/**
 * Encoding context passed to the encoder.
 */
export interface EncodingContext {
  /** Current section */
  section: SectionType;
  /** Current offset within section */
  offset: number;
  /** Symbol table for label resolution */
  symbols: Map<string, Symbol>;
  /** Enabled extensions */
  extensions: Set<Extension>;
}

/**
 * Error thrown during encoding.
 */
export class EncoderError extends Error {
  constructor(
    message: string,
    public location: SourceLocation
  ) {
    super(`Encoder error at ${location.line}:${location.column}: ${message}`);
    this.name = 'EncoderError';
  }
}

/**
 * Instruction encoder.
 */
export class Encoder {
  private context: EncodingContext;

  constructor(context: EncodingContext) {
    this.context = context;
  }

  /**
   * Update encoding context.
   */
  updateContext(updates: Partial<EncodingContext>): void {
    Object.assign(this.context, updates);
  }

  /**
   * Encode a single instruction.
   */
  encode(instruction: Instruction): EncodedInstruction {
    const def = lookupInstruction(instruction.mnemonic);
    if (!def) {
      throw new EncoderError(
        `Unknown instruction: ${instruction.mnemonic}`,
        instruction.location
      );
    }

    // Check if required extensions are enabled
    for (const ext of def.extensions) {
      if (!this.context.extensions.has(ext)) {
        throw new EncoderError(
          `Instruction ${instruction.mnemonic} requires extension ${ext}`,
          instruction.location
        );
      }
    }

    // Handle pseudo-instructions
    if (def.isPseudo) {
      return this.encodePseudo(instruction, def);
    }

    // Encode based on format
    switch (def.format) {
      case 'R':
        return this.encodeRFormat(instruction, def);
      case 'I':
        return this.encodeIFormat(instruction, def);
      case 'S':
        return this.encodeSFormat(instruction, def);
      case 'B':
        return this.encodeBFormat(instruction, def);
      case 'U':
        return this.encodeUFormat(instruction, def);
      case 'J':
        return this.encodeJFormat(instruction, def);
      case 'R4':
        return this.encodeR4Format(instruction, def);
      case 'C':
        return this.encodeCFormat(instruction, def);
      default:
        throw new EncoderError(
          `Unsupported instruction format: ${def.format}`,
          instruction.location
        );
    }
  }

  /**
   * Encode R-type instruction.
   */
  private encodeRFormat(instr: Instruction, def: AssemblerInstructionDef): EncodedInstruction {
    const operands = instr.operands;

    // Handle atomic instructions specially
    if (instr.mnemonic.startsWith('lr.') || instr.mnemonic.startsWith('sc.') ||
        instr.mnemonic.startsWith('amo')) {
      return this.encodeAtomicInstruction(instr, def);
    }

    // Standard R-type: rd, rs1, rs2
    const rd = this.getRegisterIndex(operands[0], instr.location);
    const rs1 = this.getRegisterIndex(operands[1], instr.location);
    const rs2 = this.getRegisterIndex(operands[2], instr.location);

    const encoded = encodeRType({
      opcode: def.opcode,
      rd,
      funct3: def.funct3 ?? 0,
      rs1,
      rs2,
      funct7: def.funct7 ?? 0,
    });

    return this.makeResult(encoded);
  }

  /**
   * Encode I-type instruction.
   */
  private encodeIFormat(instr: Instruction, def: AssemblerInstructionDef): EncodedInstruction {
    const operands = instr.operands;
    const mnemonic = instr.mnemonic.toLowerCase();
    const relocations: Relocation[] = [];

    // Handle different I-type instruction patterns
    if (mnemonic.startsWith('l') && !mnemonic.startsWith('lui')) {
      // Load instruction: rd, offset(rs1)
      const rd = this.getRegisterIndex(operands[0], instr.location);
      const memory = this.getMemoryOperand(operands[1], instr.location);
      const imm = this.resolveImmediate(memory.offset, relocations, 'R_RISCV_LO12_I', instr.location);

      const encoded = encodeIType({
        opcode: def.opcode,
        rd,
        funct3: def.funct3 ?? 0,
        rs1: memory.base,
        imm,
      });

      return this.makeResult(encoded, relocations);
    }

    if (mnemonic === 'jalr') {
      // JALR: rd, offset(rs1) or rd, rs1, offset
      const rd = this.getRegisterIndex(operands[0], instr.location);
      let rs1: number;
      let imm: number;

      if (operands[1]?.kind === 'MemoryOperand') {
        const memory = this.getMemoryOperand(operands[1], instr.location);
        rs1 = memory.base;
        imm = this.resolveImmediate(memory.offset, relocations, 'R_RISCV_LO12_I', instr.location);
      } else {
        rs1 = this.getRegisterIndex(operands[1], instr.location);
        imm = operands[2] ? this.getImmediateValue(operands[2], instr.location) : 0;
      }

      const encoded = encodeIType({
        opcode: def.opcode,
        rd,
        funct3: def.funct3 ?? 0,
        rs1,
        imm,
      });

      return this.makeResult(encoded, relocations);
    }

    if (mnemonic.includes('slli') || mnemonic.includes('srli') || mnemonic.includes('srai')) {
      // Shift instructions: rd, rs1, shamt
      const rd = this.getRegisterIndex(operands[0], instr.location);
      const rs1 = this.getRegisterIndex(operands[1], instr.location);
      const shamt = this.getImmediateValue(operands[2], instr.location);

      // Determine funct6 based on instruction
      let funct6 = 0b000000;
      if (mnemonic.includes('srai')) {
        funct6 = 0b010000;
      }
      // Word variants use different encoding
      if (mnemonic.endsWith('w')) {
        // RV64 word shifts: shamt is 5 bits, funct7 determines operation
        const funct7 = mnemonic.includes('srai') ? 0b0100000 : 0b0000000;
        const encoded = encodeIType({
          opcode: def.opcode,
          rd,
          funct3: def.funct3 ?? 0,
          rs1,
          imm: (funct7 << 5) | (shamt & 0x1F),
        });
        return this.makeResult(encoded);
      }

      const encoded = encodeShiftImmediate(
        def.opcode,
        rd,
        def.funct3 ?? 0,
        rs1,
        shamt & 0x3F,
        funct6
      );

      return this.makeResult(encoded);
    }

    if (mnemonic.startsWith('csr')) {
      // CSR instructions
      return this.encodeCSRInstruction(instr, def);
    }

    if (mnemonic === 'ecall' || mnemonic === 'ebreak') {
      // System instructions with specific immediate
      const imm = mnemonic === 'ecall' ? 0 : 1;
      const encoded = encodeIType({
        opcode: def.opcode,
        rd: 0,
        funct3: 0,
        rs1: 0,
        imm,
      });
      return this.makeResult(encoded);
    }

    if (mnemonic === 'fence' || mnemonic === 'fence.i') {
      // Fence instructions
      const encoded = encodeIType({
        opcode: def.opcode,
        rd: 0,
        funct3: def.funct3 ?? 0,
        rs1: 0,
        imm: mnemonic === 'fence.i' ? 0 : 0x0FF,  // Default fence pred/succ = iorw, iorw
      });
      return this.makeResult(encoded);
    }

    // Standard I-type: rd, rs1, imm
    const rd = this.getRegisterIndex(operands[0], instr.location);
    const rs1 = this.getRegisterIndex(operands[1], instr.location);
    const imm = this.getImmediateValue(operands[2], instr.location);

    const encoded = encodeIType({
      opcode: def.opcode,
      rd,
      funct3: def.funct3 ?? 0,
      rs1,
      imm,
    });

    return this.makeResult(encoded);
  }

  /**
   * Encode S-type instruction.
   */
  private encodeSFormat(instr: Instruction, def: AssemblerInstructionDef): EncodedInstruction {
    const operands = instr.operands;
    const relocations: Relocation[] = [];

    // Store: rs2, offset(rs1)
    const rs2 = this.getRegisterIndex(operands[0], instr.location);
    const memory = this.getMemoryOperand(operands[1], instr.location);
    const imm = this.resolveImmediate(memory.offset, relocations, 'R_RISCV_LO12_S', instr.location);

    const encoded = encodeSType({
      opcode: def.opcode,
      funct3: def.funct3 ?? 0,
      rs1: memory.base,
      rs2,
      imm,
    });

    return this.makeResult(encoded, relocations);
  }

  /**
   * Encode B-type instruction.
   */
  private encodeBFormat(instr: Instruction, def: AssemblerInstructionDef): EncodedInstruction {
    const operands = instr.operands;
    const relocations: Relocation[] = [];

    // Branch: rs1, rs2, label
    const rs1 = this.getRegisterIndex(operands[0], instr.location);
    const rs2 = this.getRegisterIndex(operands[1], instr.location);
    const offset = this.resolveBranchTarget(operands[2], relocations, instr.location);

    const encoded = encodeBType({
      opcode: def.opcode,
      funct3: def.funct3 ?? 0,
      rs1,
      rs2,
      imm: offset,
    });

    return this.makeResult(encoded, relocations);
  }

  /**
   * Encode U-type instruction.
   */
  private encodeUFormat(instr: Instruction, def: AssemblerInstructionDef): EncodedInstruction {
    const operands = instr.operands;
    const relocations: Relocation[] = [];

    // LUI/AUIPC: rd, imm20
    const rd = this.getRegisterIndex(operands[0], instr.location);
    let imm = this.resolveUpperImmediate(operands[1], relocations, def.opcode === Opcode.AUIPC, instr.location);

    const encoded = encodeUType({
      opcode: def.opcode,
      rd,
      imm,
    });

    return this.makeResult(encoded, relocations);
  }

  /**
   * Encode J-type instruction.
   */
  private encodeJFormat(instr: Instruction, def: AssemblerInstructionDef): EncodedInstruction {
    const operands = instr.operands;
    const relocations: Relocation[] = [];

    // JAL: rd, label
    const rd = this.getRegisterIndex(operands[0], instr.location);
    const offset = this.resolveJumpTarget(operands[1], relocations, instr.location);

    const encoded = encodeJType({
      opcode: def.opcode,
      rd,
      imm: offset,
    });

    return this.makeResult(encoded, relocations);
  }

  /**
   * Encode R4-type instruction (FP fused multiply-add).
   */
  private encodeR4Format(instr: Instruction, def: AssemblerInstructionDef): EncodedInstruction {
    const operands = instr.operands;

    // FMADD/FMSUB/etc: fd, fs1, fs2, fs3[, rm]
    const fd = this.getRegisterIndex(operands[0], instr.location);
    const fs1 = this.getRegisterIndex(operands[1], instr.location);
    const fs2 = this.getRegisterIndex(operands[2], instr.location);
    const fs3 = this.getRegisterIndex(operands[3], instr.location);
    const rm = operands[4] ? this.getRoundingMode(operands[4], instr.location) : 0b111; // DYN

    // Determine format bit (S=0, D=1)
    const fmt = instr.mnemonic.toLowerCase().endsWith('.d') ? 0b01 : 0b00;

    // R4 format: rs3 | fmt | rs2 | rs1 | rm | rd | opcode
    const encoded = (
      (fs3 << 27) |
      (fmt << 25) |
      (fs2 << 20) |
      (fs1 << 15) |
      (rm << 12) |
      (fd << 7) |
      def.opcode
    );

    return this.makeResult(encoded);
  }

  /**
   * Encode C-type (compressed) instruction.
   */
  private encodeCFormat(instr: Instruction, def: AssemblerInstructionDef): EncodedInstruction {
    const mnemonic = instr.mnemonic.toLowerCase();
    const operands = instr.operands;
    const relocations: Relocation[] = [];

    let encoded: number;

    switch (mnemonic) {
      // CR format: c.mv, c.add, c.jr, c.jalr, c.ebreak
      case 'c.mv': {
        const rd = this.getRegisterIndex(operands[0], instr.location);
        const rs2 = this.getRegisterIndex(operands[1], instr.location);
        encoded = encodeCR({ funct4: 0b1000, rd_rs1: rd, rs2, op: CQuadrant.C2 });
        break;
      }
      case 'c.add': {
        const rd = this.getRegisterIndex(operands[0], instr.location);
        const rs2 = this.getRegisterIndex(operands[1], instr.location);
        encoded = encodeCR({ funct4: 0b1001, rd_rs1: rd, rs2, op: CQuadrant.C2 });
        break;
      }
      case 'c.jr': {
        const rs1 = this.getRegisterIndex(operands[0], instr.location);
        encoded = encodeCR({ funct4: 0b1000, rd_rs1: rs1, rs2: 0, op: CQuadrant.C2 });
        break;
      }
      case 'c.jalr': {
        const rs1 = this.getRegisterIndex(operands[0], instr.location);
        encoded = encodeCR({ funct4: 0b1001, rd_rs1: rs1, rs2: 0, op: CQuadrant.C2 });
        break;
      }
      case 'c.ebreak': {
        encoded = encodeCR({ funct4: 0b1001, rd_rs1: 0, rs2: 0, op: CQuadrant.C2 });
        break;
      }

      // CI format: c.li, c.lui, c.addi, c.addiw, c.slli
      case 'c.li': {
        const rd = this.getRegisterIndex(operands[0], instr.location);
        const imm = this.getImmediateValue(operands[1], instr.location) & 0x3F;
        encoded = encodeCI({ funct3: 0b010, imm, rd_rs1: rd, op: CQuadrant.C1 });
        break;
      }
      case 'c.lui': {
        const rd = this.getRegisterIndex(operands[0], instr.location);
        const imm = (this.getImmediateValue(operands[1], instr.location) >> 12) & 0x3F;
        encoded = encodeCI({ funct3: 0b011, imm, rd_rs1: rd, op: CQuadrant.C1 });
        break;
      }
      case 'c.addi': {
        const rd = this.getRegisterIndex(operands[0], instr.location);
        const imm = this.getImmediateValue(operands[1], instr.location) & 0x3F;
        encoded = encodeCI({ funct3: 0b000, imm, rd_rs1: rd, op: CQuadrant.C1 });
        break;
      }
      case 'c.addiw': {
        const rd = this.getRegisterIndex(operands[0], instr.location);
        const imm = this.getImmediateValue(operands[1], instr.location) & 0x3F;
        encoded = encodeCI({ funct3: 0b001, imm, rd_rs1: rd, op: CQuadrant.C1 });
        break;
      }
      case 'c.slli': {
        const rd = this.getRegisterIndex(operands[0], instr.location);
        const shamt = this.getImmediateValue(operands[1], instr.location) & 0x3F;
        encoded = encodeCI({ funct3: 0b000, imm: shamt, rd_rs1: rd, op: CQuadrant.C2 });
        break;
      }
      case 'c.addi16sp': {
        const imm = this.getImmediateValue(operands[0], instr.location);
        // Special encoding for sp-relative immediate
        const nzimm = (imm >> 4) & 0x3F;
        encoded = encodeCI({ funct3: 0b011, imm: nzimm, rd_rs1: 2, op: CQuadrant.C1 });
        break;
      }
      case 'c.nop': {
        encoded = encodeCI({ funct3: 0b000, imm: 0, rd_rs1: 0, op: CQuadrant.C1 });
        break;
      }

      // CSS format: c.swsp, c.sdsp, c.fsdsp
      case 'c.swsp': {
        const rs2 = this.getRegisterIndex(operands[0], instr.location);
        const mem = this.getMemoryOperand(operands[1], instr.location);
        const offset = this.resolveImmediate(mem.offset, relocations, 'R_RISCV_LO12_S', instr.location);
        // imm[5:2|7:6] for c.swsp
        const immBits = ((offset >> 2) & 0xF) | (((offset >> 6) & 0x3) << 4);
        encoded = encodeCSS({ funct3: 0b110, imm: immBits, rs2, op: CQuadrant.C2 });
        break;
      }
      case 'c.sdsp': {
        const rs2 = this.getRegisterIndex(operands[0], instr.location);
        const mem = this.getMemoryOperand(operands[1], instr.location);
        const offset = this.resolveImmediate(mem.offset, relocations, 'R_RISCV_LO12_S', instr.location);
        // imm[5:3|8:6] for c.sdsp
        const immBits = ((offset >> 3) & 0x7) | (((offset >> 6) & 0x7) << 3);
        encoded = encodeCSS({ funct3: 0b111, imm: immBits, rs2, op: CQuadrant.C2 });
        break;
      }
      case 'c.fsdsp': {
        const rs2 = this.getRegisterIndex(operands[0], instr.location);
        const mem = this.getMemoryOperand(operands[1], instr.location);
        const offset = this.resolveImmediate(mem.offset, relocations, 'R_RISCV_LO12_S', instr.location);
        const immBits = ((offset >> 3) & 0x7) | (((offset >> 6) & 0x7) << 3);
        encoded = encodeCSS({ funct3: 0b101, imm: immBits, rs2, op: CQuadrant.C2 });
        break;
      }

      // CIW format: c.addi4spn
      case 'c.addi4spn': {
        const rd = this.getRegisterIndex(operands[0], instr.location);
        const rdPrime = toCompressedRegister(rd);
        if (rdPrime === null) {
          throw new EncoderError('c.addi4spn requires compressed register (x8-x15)', instr.location);
        }
        const imm = this.getImmediateValue(operands[1], instr.location);
        encoded = encodeCIW({ funct3: 0b000, imm, rd: rdPrime, op: CQuadrant.C0 });
        break;
      }

      // CL format: c.lw, c.ld, c.fld
      case 'c.lw': {
        const rd = this.getRegisterIndex(operands[0], instr.location);
        const rdPrime = toCompressedRegister(rd);
        if (rdPrime === null) {
          throw new EncoderError('c.lw requires compressed register (x8-x15)', instr.location);
        }
        const mem = this.getMemoryOperand(operands[1], instr.location);
        const rs1Prime = toCompressedRegister(mem.base);
        if (rs1Prime === null) {
          throw new EncoderError('c.lw requires compressed base register (x8-x15)', instr.location);
        }
        const offset = this.resolveImmediate(mem.offset, relocations, 'R_RISCV_LO12_I', instr.location);
        encoded = encodeCL({ funct3: 0b010, imm: offset, rs1: rs1Prime, rd: rdPrime, op: CQuadrant.C0 });
        break;
      }
      case 'c.ld': {
        const rd = this.getRegisterIndex(operands[0], instr.location);
        const rdPrime = toCompressedRegister(rd);
        if (rdPrime === null) {
          throw new EncoderError('c.ld requires compressed register (x8-x15)', instr.location);
        }
        const mem = this.getMemoryOperand(operands[1], instr.location);
        const rs1Prime = toCompressedRegister(mem.base);
        if (rs1Prime === null) {
          throw new EncoderError('c.ld requires compressed base register (x8-x15)', instr.location);
        }
        const offset = this.resolveImmediate(mem.offset, relocations, 'R_RISCV_LO12_I', instr.location);
        encoded = encodeCL({ funct3: 0b011, imm: offset, rs1: rs1Prime, rd: rdPrime, op: CQuadrant.C0 });
        break;
      }
      case 'c.fld': {
        const rd = this.getRegisterIndex(operands[0], instr.location);
        const rdPrime = toCompressedRegister(rd);
        if (rdPrime === null) {
          throw new EncoderError('c.fld requires compressed register (f8-f15)', instr.location);
        }
        const mem = this.getMemoryOperand(operands[1], instr.location);
        const rs1Prime = toCompressedRegister(mem.base);
        if (rs1Prime === null) {
          throw new EncoderError('c.fld requires compressed base register (x8-x15)', instr.location);
        }
        const offset = this.resolveImmediate(mem.offset, relocations, 'R_RISCV_LO12_I', instr.location);
        encoded = encodeCL({ funct3: 0b001, imm: offset, rs1: rs1Prime, rd: rdPrime, op: CQuadrant.C0 });
        break;
      }

      // CS format: c.sw, c.sd, c.fsd
      case 'c.sw': {
        const rs2 = this.getRegisterIndex(operands[0], instr.location);
        const rs2Prime = toCompressedRegister(rs2);
        if (rs2Prime === null) {
          throw new EncoderError('c.sw requires compressed register (x8-x15)', instr.location);
        }
        const mem = this.getMemoryOperand(operands[1], instr.location);
        const rs1Prime = toCompressedRegister(mem.base);
        if (rs1Prime === null) {
          throw new EncoderError('c.sw requires compressed base register (x8-x15)', instr.location);
        }
        const offset = this.resolveImmediate(mem.offset, relocations, 'R_RISCV_LO12_S', instr.location);
        encoded = encodeCS({ funct3: 0b110, imm: offset, rs1: rs1Prime, rs2: rs2Prime, op: CQuadrant.C0 });
        break;
      }
      case 'c.sd': {
        const rs2 = this.getRegisterIndex(operands[0], instr.location);
        const rs2Prime = toCompressedRegister(rs2);
        if (rs2Prime === null) {
          throw new EncoderError('c.sd requires compressed register (x8-x15)', instr.location);
        }
        const mem = this.getMemoryOperand(operands[1], instr.location);
        const rs1Prime = toCompressedRegister(mem.base);
        if (rs1Prime === null) {
          throw new EncoderError('c.sd requires compressed base register (x8-x15)', instr.location);
        }
        const offset = this.resolveImmediate(mem.offset, relocations, 'R_RISCV_LO12_S', instr.location);
        encoded = encodeCS({ funct3: 0b111, imm: offset, rs1: rs1Prime, rs2: rs2Prime, op: CQuadrant.C0 });
        break;
      }
      case 'c.fsd': {
        const rs2 = this.getRegisterIndex(operands[0], instr.location);
        const rs2Prime = toCompressedRegister(rs2);
        if (rs2Prime === null) {
          throw new EncoderError('c.fsd requires compressed register (f8-f15)', instr.location);
        }
        const mem = this.getMemoryOperand(operands[1], instr.location);
        const rs1Prime = toCompressedRegister(mem.base);
        if (rs1Prime === null) {
          throw new EncoderError('c.fsd requires compressed base register (x8-x15)', instr.location);
        }
        const offset = this.resolveImmediate(mem.offset, relocations, 'R_RISCV_LO12_S', instr.location);
        encoded = encodeCS({ funct3: 0b101, imm: offset, rs1: rs1Prime, rs2: rs2Prime, op: CQuadrant.C0 });
        break;
      }

      // CA format: c.sub, c.xor, c.or, c.and, c.subw, c.addw
      case 'c.sub': {
        const rd = this.getRegisterIndex(operands[0], instr.location);
        const rdPrime = toCompressedRegister(rd);
        const rs2 = this.getRegisterIndex(operands[1], instr.location);
        const rs2Prime = toCompressedRegister(rs2);
        if (rdPrime === null || rs2Prime === null) {
          throw new EncoderError('c.sub requires compressed registers (x8-x15)', instr.location);
        }
        encoded = encodeCA({ funct6: 0b100011, rd_rs1: rdPrime, funct2: 0b00, rs2: rs2Prime, op: CQuadrant.C1 });
        break;
      }
      case 'c.xor': {
        const rd = this.getRegisterIndex(operands[0], instr.location);
        const rdPrime = toCompressedRegister(rd);
        const rs2 = this.getRegisterIndex(operands[1], instr.location);
        const rs2Prime = toCompressedRegister(rs2);
        if (rdPrime === null || rs2Prime === null) {
          throw new EncoderError('c.xor requires compressed registers (x8-x15)', instr.location);
        }
        encoded = encodeCA({ funct6: 0b100011, rd_rs1: rdPrime, funct2: 0b01, rs2: rs2Prime, op: CQuadrant.C1 });
        break;
      }
      case 'c.or': {
        const rd = this.getRegisterIndex(operands[0], instr.location);
        const rdPrime = toCompressedRegister(rd);
        const rs2 = this.getRegisterIndex(operands[1], instr.location);
        const rs2Prime = toCompressedRegister(rs2);
        if (rdPrime === null || rs2Prime === null) {
          throw new EncoderError('c.or requires compressed registers (x8-x15)', instr.location);
        }
        encoded = encodeCA({ funct6: 0b100011, rd_rs1: rdPrime, funct2: 0b10, rs2: rs2Prime, op: CQuadrant.C1 });
        break;
      }
      case 'c.and': {
        const rd = this.getRegisterIndex(operands[0], instr.location);
        const rdPrime = toCompressedRegister(rd);
        const rs2 = this.getRegisterIndex(operands[1], instr.location);
        const rs2Prime = toCompressedRegister(rs2);
        if (rdPrime === null || rs2Prime === null) {
          throw new EncoderError('c.and requires compressed registers (x8-x15)', instr.location);
        }
        encoded = encodeCA({ funct6: 0b100011, rd_rs1: rdPrime, funct2: 0b11, rs2: rs2Prime, op: CQuadrant.C1 });
        break;
      }
      case 'c.subw': {
        const rd = this.getRegisterIndex(operands[0], instr.location);
        const rdPrime = toCompressedRegister(rd);
        const rs2 = this.getRegisterIndex(operands[1], instr.location);
        const rs2Prime = toCompressedRegister(rs2);
        if (rdPrime === null || rs2Prime === null) {
          throw new EncoderError('c.subw requires compressed registers (x8-x15)', instr.location);
        }
        encoded = encodeCA({ funct6: 0b100111, rd_rs1: rdPrime, funct2: 0b00, rs2: rs2Prime, op: CQuadrant.C1 });
        break;
      }
      case 'c.addw': {
        const rd = this.getRegisterIndex(operands[0], instr.location);
        const rdPrime = toCompressedRegister(rd);
        const rs2 = this.getRegisterIndex(operands[1], instr.location);
        const rs2Prime = toCompressedRegister(rs2);
        if (rdPrime === null || rs2Prime === null) {
          throw new EncoderError('c.addw requires compressed registers (x8-x15)', instr.location);
        }
        encoded = encodeCA({ funct6: 0b100111, rd_rs1: rdPrime, funct2: 0b01, rs2: rs2Prime, op: CQuadrant.C1 });
        break;
      }

      // CB format variations: c.srli, c.srai, c.andi
      case 'c.srli': {
        const rd = this.getRegisterIndex(operands[0], instr.location);
        const rdPrime = toCompressedRegister(rd);
        if (rdPrime === null) {
          throw new EncoderError('c.srli requires compressed register (x8-x15)', instr.location);
        }
        const shamt = this.getImmediateValue(operands[1], instr.location);
        // CB-like format for shifts
        const bit5 = (shamt >> 5) & 0x1;
        const bits4_0 = shamt & 0x1F;
        encoded = (0b100 << 13) | (bit5 << 12) | (0b00 << 10) | (rdPrime << 7) | (bits4_0 << 2) | CQuadrant.C1;
        break;
      }
      case 'c.srai': {
        const rd = this.getRegisterIndex(operands[0], instr.location);
        const rdPrime = toCompressedRegister(rd);
        if (rdPrime === null) {
          throw new EncoderError('c.srai requires compressed register (x8-x15)', instr.location);
        }
        const shamt = this.getImmediateValue(operands[1], instr.location);
        const bit5 = (shamt >> 5) & 0x1;
        const bits4_0 = shamt & 0x1F;
        encoded = (0b100 << 13) | (bit5 << 12) | (0b01 << 10) | (rdPrime << 7) | (bits4_0 << 2) | CQuadrant.C1;
        break;
      }
      case 'c.andi': {
        const rd = this.getRegisterIndex(operands[0], instr.location);
        const rdPrime = toCompressedRegister(rd);
        if (rdPrime === null) {
          throw new EncoderError('c.andi requires compressed register (x8-x15)', instr.location);
        }
        const imm = this.getImmediateValue(operands[1], instr.location);
        const bit5 = (imm >> 5) & 0x1;
        const bits4_0 = imm & 0x1F;
        encoded = (0b100 << 13) | (bit5 << 12) | (0b10 << 10) | (rdPrime << 7) | (bits4_0 << 2) | CQuadrant.C1;
        break;
      }

      // CB format: c.beqz, c.bnez
      case 'c.beqz': {
        const rs1 = this.getRegisterIndex(operands[0], instr.location);
        const rs1Prime = toCompressedRegister(rs1);
        if (rs1Prime === null) {
          throw new EncoderError('c.beqz requires compressed register (x8-x15)', instr.location);
        }
        const offset = this.resolveBranchTarget(operands[1], relocations, instr.location);
        encoded = encodeCB({ funct3: 0b110, offset, rs1: rs1Prime, op: CQuadrant.C1 });
        break;
      }
      case 'c.bnez': {
        const rs1 = this.getRegisterIndex(operands[0], instr.location);
        const rs1Prime = toCompressedRegister(rs1);
        if (rs1Prime === null) {
          throw new EncoderError('c.bnez requires compressed register (x8-x15)', instr.location);
        }
        const offset = this.resolveBranchTarget(operands[1], relocations, instr.location);
        encoded = encodeCB({ funct3: 0b111, offset, rs1: rs1Prime, op: CQuadrant.C1 });
        break;
      }

      // CJ format: c.j
      case 'c.j': {
        const offset = this.resolveJumpTarget(operands[0], relocations, instr.location);
        encoded = encodeCJ({ funct3: 0b101, offset, op: CQuadrant.C1 });
        break;
      }

      // SP-relative loads
      case 'c.lwsp': {
        const rd = this.getRegisterIndex(operands[0], instr.location);
        const mem = this.getMemoryOperand(operands[1], instr.location);
        const offset = this.resolveImmediate(mem.offset, relocations, 'R_RISCV_LO12_I', instr.location);
        // imm[5] | imm[4:2|7:6]
        const bit5 = (offset >> 5) & 0x1;
        const bits4_2 = (offset >> 2) & 0x7;
        const bits7_6 = (offset >> 6) & 0x3;
        const immField = (bit5 << 5) | (bits4_2 << 2) | bits7_6;
        encoded = encodeCI({ funct3: 0b010, imm: immField, rd_rs1: rd, op: CQuadrant.C2 });
        break;
      }
      case 'c.ldsp': {
        const rd = this.getRegisterIndex(operands[0], instr.location);
        const mem = this.getMemoryOperand(operands[1], instr.location);
        const offset = this.resolveImmediate(mem.offset, relocations, 'R_RISCV_LO12_I', instr.location);
        // imm[5] | imm[4:3|8:6]
        const bit5 = (offset >> 5) & 0x1;
        const bits4_3 = (offset >> 3) & 0x3;
        const bits8_6 = (offset >> 6) & 0x7;
        const immField = (bit5 << 5) | (bits4_3 << 3) | bits8_6;
        encoded = encodeCI({ funct3: 0b011, imm: immField, rd_rs1: rd, op: CQuadrant.C2 });
        break;
      }
      case 'c.fldsp': {
        const rd = this.getRegisterIndex(operands[0], instr.location);
        const mem = this.getMemoryOperand(operands[1], instr.location);
        const offset = this.resolveImmediate(mem.offset, relocations, 'R_RISCV_LO12_I', instr.location);
        const bit5 = (offset >> 5) & 0x1;
        const bits4_3 = (offset >> 3) & 0x3;
        const bits8_6 = (offset >> 6) & 0x7;
        const immField = (bit5 << 5) | (bits4_3 << 3) | bits8_6;
        encoded = encodeCI({ funct3: 0b001, imm: immField, rd_rs1: rd, op: CQuadrant.C2 });
        break;
      }

      default:
        throw new EncoderError(
          `Unsupported compressed instruction: ${mnemonic}`,
          instr.location
        );
    }

    return this.make16BitResult(encoded, relocations);
  }

  /**
   * Create a 16-bit encoded instruction result (for compressed instructions).
   */
  private make16BitResult(encoded: number, relocations: Relocation[] = []): EncodedInstruction {
    const bytes = new Uint8Array(2);
    bytes[0] = encoded & 0xFF;
    bytes[1] = (encoded >> 8) & 0xFF;
    return { bytes, size: 2, relocations };
  }

  /**
   * Encode atomic instruction.
   */
  private encodeAtomicInstruction(instr: Instruction, def: AssemblerInstructionDef): EncodedInstruction {
    const operands = instr.operands;
    const mnemonic = instr.mnemonic.toLowerCase();

    // Parse acquire/release from operands or mnemonic
    const aq = mnemonic.includes('.aq') || mnemonic.includes('.aqrl');
    const rl = mnemonic.includes('.rl') || mnemonic.includes('.aqrl');

    // LR: rd, (rs1)
    if (mnemonic.startsWith('lr.')) {
      const rd = this.getRegisterIndex(operands[0], instr.location);
      const memory = this.getMemoryOperand(operands[1], instr.location);

      const encoded = encodeRTypeAtomic(
        def.opcode,
        rd,
        def.funct3 ?? 0,
        memory.base,
        0,  // rs2 = 0 for LR
        def.funct5 ?? 0,
        aq,
        rl
      );

      return this.makeResult(encoded);
    }

    // SC and AMO: rd, rs2, (rs1)
    const rd = this.getRegisterIndex(operands[0], instr.location);
    const rs2 = this.getRegisterIndex(operands[1], instr.location);
    const memory = this.getMemoryOperand(operands[2], instr.location);

    const encoded = encodeRTypeAtomic(
      def.opcode,
      rd,
      def.funct3 ?? 0,
      memory.base,
      rs2,
      def.funct5 ?? 0,
      aq,
      rl
    );

    return this.makeResult(encoded);
  }

  /**
   * Encode CSR instruction.
   */
  private encodeCSRInstruction(instr: Instruction, def: AssemblerInstructionDef): EncodedInstruction {
    const operands = instr.operands;
    const mnemonic = instr.mnemonic.toLowerCase();

    const rd = this.getRegisterIndex(operands[0], instr.location);
    const csrAddr = this.getCSRAddress(operands[1], instr.location);

    let rs1OrZimm: number;
    if (mnemonic.endsWith('i')) {
      // Immediate CSR: rd, csr, zimm
      rs1OrZimm = this.getImmediateValue(operands[2], instr.location) & 0x1F;
    } else {
      // Register CSR: rd, csr, rs1
      rs1OrZimm = this.getRegisterIndex(operands[2], instr.location);
    }

    const encoded = encodeIType({
      opcode: def.opcode,
      rd,
      funct3: def.funct3 ?? 0,
      rs1: rs1OrZimm,
      imm: csrAddr,
    });

    return this.makeResult(encoded);
  }

  /**
   * Encode pseudo-instruction.
   */
  private encodePseudo(instr: Instruction, def: AssemblerInstructionDef): EncodedInstruction {
    const mnemonic = instr.mnemonic.toLowerCase();
    const operands = instr.operands;
    const relocations: Relocation[] = [];

    switch (mnemonic) {
      case 'nop': {
        // nop = addi x0, x0, 0
        const encoded = encodeIType({
          opcode: Opcode.OP_IMM,
          rd: 0,
          funct3: 0,
          rs1: 0,
          imm: 0,
        });
        return this.makeResult(encoded);
      }

      case 'li': {
        // li rd, imm - load immediate
        const rd = this.getRegisterIndex(operands[0], instr.location);
        const imm = this.getImmediateValue(operands[1], instr.location);

        // If fits in 12 bits, use addi
        if (imm >= -2048 && imm <= 2047) {
          const encoded = encodeIType({
            opcode: Opcode.OP_IMM,
            rd,
            funct3: 0,
            rs1: 0,
            imm,
          });
          return this.makeResult(encoded);
        }

        // Otherwise use lui + addi
        const { upper, lower } = splitForLuiAddi(imm);

        const lui = encodeUType({ opcode: Opcode.LUI, rd, imm: upper });
        const addi = encodeIType({
          opcode: Opcode.OP_IMM,
          rd,
          funct3: 0,
          rs1: rd,
          imm: lower,
        });

        return {
          bytes: new Uint8Array(8),
          size: 8,
          relocations: [],
          expanded: [
            this.makeResult(lui),
            this.makeResult(addi),
          ],
        };
      }

      case 'mv': {
        // mv rd, rs = addi rd, rs, 0
        const rd = this.getRegisterIndex(operands[0], instr.location);
        const rs = this.getRegisterIndex(operands[1], instr.location);
        const encoded = encodeIType({
          opcode: Opcode.OP_IMM,
          rd,
          funct3: 0,
          rs1: rs,
          imm: 0,
        });
        return this.makeResult(encoded);
      }

      case 'not': {
        // not rd, rs = xori rd, rs, -1
        const rd = this.getRegisterIndex(operands[0], instr.location);
        const rs = this.getRegisterIndex(operands[1], instr.location);
        const encoded = encodeIType({
          opcode: Opcode.OP_IMM,
          rd,
          funct3: 0b100,
          rs1: rs,
          imm: -1,
        });
        return this.makeResult(encoded);
      }

      case 'neg': {
        // neg rd, rs = sub rd, x0, rs
        const rd = this.getRegisterIndex(operands[0], instr.location);
        const rs = this.getRegisterIndex(operands[1], instr.location);
        const encoded = encodeRType({
          opcode: Opcode.OP,
          rd,
          funct3: 0,
          rs1: 0,
          rs2: rs,
          funct7: 0b0100000,
        });
        return this.makeResult(encoded);
      }

      case 'j': {
        // j offset = jal x0, offset
        const offset = this.resolveJumpTarget(operands[0], relocations, instr.location);
        const encoded = encodeJType({
          opcode: Opcode.JAL,
          rd: 0,
          imm: offset,
        });
        return this.makeResult(encoded, relocations);
      }

      case 'jr': {
        // jr rs = jalr x0, rs, 0
        const rs = this.getRegisterIndex(operands[0], instr.location);
        const encoded = encodeIType({
          opcode: Opcode.JALR,
          rd: 0,
          funct3: 0,
          rs1: rs,
          imm: 0,
        });
        return this.makeResult(encoded);
      }

      case 'ret': {
        // ret = jalr x0, ra, 0
        const encoded = encodeIType({
          opcode: Opcode.JALR,
          rd: 0,
          funct3: 0,
          rs1: IntegerRegisterABI.ra,
          imm: 0,
        });
        return this.makeResult(encoded);
      }

      case 'beqz': {
        // beqz rs, offset = beq rs, x0, offset
        const rs = this.getRegisterIndex(operands[0], instr.location);
        const offset = this.resolveBranchTarget(operands[1], relocations, instr.location);
        const encoded = encodeBType({
          opcode: Opcode.BRANCH,
          funct3: 0b000,
          rs1: rs,
          rs2: 0,
          imm: offset,
        });
        return this.makeResult(encoded, relocations);
      }

      case 'bnez': {
        // bnez rs, offset = bne rs, x0, offset
        const rs = this.getRegisterIndex(operands[0], instr.location);
        const offset = this.resolveBranchTarget(operands[1], relocations, instr.location);
        const encoded = encodeBType({
          opcode: Opcode.BRANCH,
          funct3: 0b001,
          rs1: rs,
          rs2: 0,
          imm: offset,
        });
        return this.makeResult(encoded, relocations);
      }

      case 'seqz': {
        // seqz rd, rs = sltiu rd, rs, 1
        const rd = this.getRegisterIndex(operands[0], instr.location);
        const rs = this.getRegisterIndex(operands[1], instr.location);
        const encoded = encodeIType({
          opcode: Opcode.OP_IMM,
          rd,
          funct3: 0b011,
          rs1: rs,
          imm: 1,
        });
        return this.makeResult(encoded);
      }

      case 'snez': {
        // snez rd, rs = sltu rd, x0, rs
        const rd = this.getRegisterIndex(operands[0], instr.location);
        const rs = this.getRegisterIndex(operands[1], instr.location);
        const encoded = encodeRType({
          opcode: Opcode.OP,
          rd,
          funct3: 0b011,
          rs1: 0,
          rs2: rs,
          funct7: 0,
        });
        return this.makeResult(encoded);
      }

      case 'bgt': {
        // bgt rs1, rs2, offset = blt rs2, rs1, offset (swap operands)
        const rs1 = this.getRegisterIndex(operands[0], instr.location);
        const rs2 = this.getRegisterIndex(operands[1], instr.location);
        const offset = this.resolveBranchTarget(operands[2], relocations, instr.location);
        const encoded = encodeBType({
          opcode: Opcode.BRANCH,
          funct3: 0b100, // BLT
          rs1: rs2,
          rs2: rs1,
          imm: offset,
        });
        return this.makeResult(encoded, relocations);
      }

      case 'ble': {
        // ble rs1, rs2, offset = bge rs2, rs1, offset (swap operands)
        const rs1 = this.getRegisterIndex(operands[0], instr.location);
        const rs2 = this.getRegisterIndex(operands[1], instr.location);
        const offset = this.resolveBranchTarget(operands[2], relocations, instr.location);
        const encoded = encodeBType({
          opcode: Opcode.BRANCH,
          funct3: 0b101, // BGE
          rs1: rs2,
          rs2: rs1,
          imm: offset,
        });
        return this.makeResult(encoded, relocations);
      }

      case 'bgtu': {
        // bgtu rs1, rs2, offset = bltu rs2, rs1, offset (swap operands)
        const rs1 = this.getRegisterIndex(operands[0], instr.location);
        const rs2 = this.getRegisterIndex(operands[1], instr.location);
        const offset = this.resolveBranchTarget(operands[2], relocations, instr.location);
        const encoded = encodeBType({
          opcode: Opcode.BRANCH,
          funct3: 0b110, // BLTU
          rs1: rs2,
          rs2: rs1,
          imm: offset,
        });
        return this.makeResult(encoded, relocations);
      }

      case 'bleu': {
        // bleu rs1, rs2, offset = bgeu rs2, rs1, offset (swap operands)
        const rs1 = this.getRegisterIndex(operands[0], instr.location);
        const rs2 = this.getRegisterIndex(operands[1], instr.location);
        const offset = this.resolveBranchTarget(operands[2], relocations, instr.location);
        const encoded = encodeBType({
          opcode: Opcode.BRANCH,
          funct3: 0b111, // BGEU
          rs1: rs2,
          rs2: rs1,
          imm: offset,
        });
        return this.makeResult(encoded, relocations);
      }

      case 'la': {
        // la rd, symbol = auipc rd, %pcrel_hi(symbol) + addi rd, rd, %pcrel_lo(symbol)
        const rd = this.getRegisterIndex(operands[0], instr.location);
        const labelOp = operands[1];

        if (labelOp?.kind !== 'LabelOperand') {
          throw new EncoderError('Expected label operand for la pseudo-instruction', instr.location);
        }
        const label = (labelOp as LabelOperand).label;

        // Create relocations for the two-instruction sequence
        const auipcRelocs: Relocation[] = [{
          type: 'R_RISCV_PCREL_HI20',
          section: this.context.section,
          offset: this.context.offset,
          symbol: label,
          addend: 0,
        }];

        const addiRelocs: Relocation[] = [{
          type: 'R_RISCV_PCREL_LO12',
          section: this.context.section,
          offset: this.context.offset + 4,
          symbol: label,
          addend: 0,
        }];

        const auipc = encodeUType({
          opcode: Opcode.AUIPC,
          rd,
          imm: 0, // Will be patched by relocation
        });

        const addi = encodeIType({
          opcode: Opcode.OP_IMM,
          rd,
          funct3: 0,
          rs1: rd,
          imm: 0, // Will be patched by relocation
        });

        return {
          bytes: new Uint8Array(8),
          size: 8,
          relocations: [],
          expanded: [
            { ...this.makeResult(auipc), relocations: auipcRelocs },
            { ...this.makeResult(addi), relocations: addiRelocs },
          ],
        };
      }

      case 'call': {
        // call symbol = auipc ra, %pcrel_hi(symbol) + jalr ra, ra, %pcrel_lo(symbol)
        const labelOp = operands[0];

        if (labelOp?.kind !== 'LabelOperand') {
          throw new EncoderError('Expected label operand for call pseudo-instruction', instr.location);
        }
        const label = (labelOp as LabelOperand).label;

        const auipcRelocs: Relocation[] = [{
          type: 'R_RISCV_PCREL_HI20',
          section: this.context.section,
          offset: this.context.offset,
          symbol: label,
          addend: 0,
        }];

        const jalrRelocs: Relocation[] = [{
          type: 'R_RISCV_PCREL_LO12',
          section: this.context.section,
          offset: this.context.offset + 4,
          symbol: label,
          addend: 0,
        }];

        const auipc = encodeUType({
          opcode: Opcode.AUIPC,
          rd: IntegerRegisterABI.ra,
          imm: 0,
        });

        const jalr = encodeIType({
          opcode: Opcode.JALR,
          rd: IntegerRegisterABI.ra,
          funct3: 0,
          rs1: IntegerRegisterABI.ra,
          imm: 0,
        });

        return {
          bytes: new Uint8Array(8),
          size: 8,
          relocations: [],
          expanded: [
            { ...this.makeResult(auipc), relocations: auipcRelocs },
            { ...this.makeResult(jalr), relocations: jalrRelocs },
          ],
        };
      }

      case 'tail': {
        // tail symbol = auipc t1, %pcrel_hi(symbol) + jalr x0, t1, %pcrel_lo(symbol)
        const labelOp = operands[0];

        if (labelOp?.kind !== 'LabelOperand') {
          throw new EncoderError('Expected label operand for tail pseudo-instruction', instr.location);
        }
        const label = (labelOp as LabelOperand).label;

        const auipcRelocs: Relocation[] = [{
          type: 'R_RISCV_PCREL_HI20',
          section: this.context.section,
          offset: this.context.offset,
          symbol: label,
          addend: 0,
        }];

        const jalrRelocs: Relocation[] = [{
          type: 'R_RISCV_PCREL_LO12',
          section: this.context.section,
          offset: this.context.offset + 4,
          symbol: label,
          addend: 0,
        }];

        const auipc = encodeUType({
          opcode: Opcode.AUIPC,
          rd: IntegerRegisterABI.t1,
          imm: 0,
        });

        const jalr = encodeIType({
          opcode: Opcode.JALR,
          rd: 0,
          funct3: 0,
          rs1: IntegerRegisterABI.t1,
          imm: 0,
        });

        return {
          bytes: new Uint8Array(8),
          size: 8,
          relocations: [],
          expanded: [
            { ...this.makeResult(auipc), relocations: auipcRelocs },
            { ...this.makeResult(jalr), relocations: jalrRelocs },
          ],
        };
      }

      default:
        throw new EncoderError(
          `Unimplemented pseudo-instruction: ${mnemonic}`,
          instr.location
        );
    }
  }

  // ============================================================================
  // Helper Methods
  // ============================================================================

  private getRegisterIndex(operand: Operand | undefined, loc: SourceLocation): number {
    if (!operand) {
      throw new EncoderError('Missing register operand', loc);
    }
    if (operand.kind !== 'RegisterOperand') {
      throw new EncoderError(`Expected register, got ${operand.kind}`, loc);
    }
    return (operand as RegisterOperand).index;
  }

  private getImmediateValue(operand: Operand | undefined, loc: SourceLocation): number {
    if (!operand) {
      throw new EncoderError('Missing immediate operand', loc);
    }
    if (operand.kind === 'ImmediateOperand') {
      return Number((operand as ImmediateOperand).value);
    }
    if (operand.kind === 'LabelOperand') {
      // Will be resolved later
      return 0;
    }
    throw new EncoderError(`Expected immediate, got ${operand.kind}`, loc);
  }

  private getMemoryOperand(operand: Operand | undefined, loc: SourceLocation): { base: number; offset: Expression } {
    if (!operand) {
      throw new EncoderError('Missing memory operand', loc);
    }
    if (operand.kind !== 'MemoryOperand') {
      throw new EncoderError(`Expected memory operand, got ${operand.kind}`, loc);
    }
    const mem = operand as MemoryOperand;
    return {
      base: mem.base.index,
      offset: mem.offset,
    };
  }

  private getCSRAddress(operand: Operand | undefined, loc: SourceLocation): number {
    if (!operand) {
      throw new EncoderError('Missing CSR operand', loc);
    }
    if (operand.kind === 'ImmediateOperand') {
      return Number((operand as ImmediateOperand).value) & 0xFFF;
    }
    if (operand.kind === 'CSROperand') {
      const csrOp = operand as CSROperand;
      if (typeof csrOp.csr === 'number') {
        return csrOp.csr & 0xFFF;
      }
      const addr = lookupCSRAddress(csrOp.csr);
      if (addr === undefined) {
        throw new EncoderError(`Unknown CSR: ${csrOp.csr}`, loc);
      }
      return addr;
    }
    if (operand.kind === 'LabelOperand') {
      // CSR name as identifier
      const csrName = (operand as LabelOperand).label;
      const addr = lookupCSRAddress(csrName);
      if (addr === undefined) {
        throw new EncoderError(`Unknown CSR: ${csrName}`, loc);
      }
      return addr;
    }
    throw new EncoderError(`Expected CSR address, got ${operand.kind}`, loc);
  }

  private getRoundingMode(operand: Operand | undefined, loc: SourceLocation): number {
    if (!operand) {
      return 0b111; // DYN (dynamic)
    }
    if (operand.kind === 'RoundingModeOperand') {
      const modes: Record<string, number> = {
        rne: 0b000,
        rtz: 0b001,
        rdn: 0b010,
        rup: 0b011,
        rmm: 0b100,
        dyn: 0b111,
      };
      return modes[operand.mode] ?? 0b111;
    }
    throw new EncoderError(`Expected rounding mode, got ${operand.kind}`, loc);
  }

  private resolveImmediate(
    expr: Expression,
    relocations: Relocation[],
    relocType: RelocationType,
    loc: SourceLocation
  ): number {
    if (expr.kind === 'IntegerLiteral') {
      return Number(expr.value);
    }
    if (expr.kind === 'SymbolReference') {
      const symbol = this.context.symbols.get(expr.name);
      if (symbol && symbol.defined && symbol.offset !== undefined) {
        return symbol.offset;
      }
      // Add relocation
      relocations.push({
        type: relocType,
        section: this.context.section,
        offset: this.context.offset,
        symbol: expr.name,
        addend: 0,
      });
      return 0;
    }
    if (expr.kind === 'BinaryExpression') {
      const left = this.resolveImmediateValue(expr.left, loc);
      const right = this.resolveImmediateValue(expr.right, loc);

      // Check if one side is a symbol that needs relocation
      if (left.needsReloc && !right.needsReloc) {
        relocations.push({
          type: relocType,
          section: this.context.section,
          offset: this.context.offset,
          symbol: left.symbol!,
          addend: this.applyBinaryOp(expr.operator, 0, right.value),
        });
        return 0;
      }
      if (!left.needsReloc && right.needsReloc) {
        // Only + makes sense here (e.g., 4 + symbol)
        if (expr.operator !== '+') {
          throw new EncoderError(`Cannot apply '${expr.operator}' with symbol on right side`, loc);
        }
        relocations.push({
          type: relocType,
          section: this.context.section,
          offset: this.context.offset,
          symbol: right.symbol!,
          addend: left.value,
        });
        return 0;
      }
      if (left.needsReloc && right.needsReloc) {
        throw new EncoderError('Cannot have symbols on both sides of binary expression', loc);
      }

      // Both are constants
      return this.applyBinaryOp(expr.operator, left.value, right.value);
    }
    if (expr.kind === 'UnaryExpression') {
      const operand = this.resolveImmediateValue(expr.operand, loc);
      if (operand.needsReloc) {
        throw new EncoderError('Cannot apply unary operator to symbol', loc);
      }
      switch (expr.operator) {
        case '-': return -operand.value;
        case '~': return ~operand.value;
        case '!': return operand.value === 0 ? 1 : 0;
      }
    }
    throw new EncoderError(`Unsupported expression kind in immediate: ${expr.kind}`, loc);
  }

  private resolveImmediateValue(
    expr: Expression,
    loc: SourceLocation
  ): { value: number; needsReloc: boolean; symbol?: string } {
    if (expr.kind === 'IntegerLiteral') {
      return { value: Number(expr.value), needsReloc: false };
    }
    if (expr.kind === 'SymbolReference') {
      const symbol = this.context.symbols.get(expr.name);
      if (symbol && symbol.defined && symbol.offset !== undefined) {
        return { value: symbol.offset, needsReloc: false };
      }
      return { value: 0, needsReloc: true, symbol: expr.name };
    }
    if (expr.kind === 'BinaryExpression') {
      const left = this.resolveImmediateValue(expr.left, loc);
      const right = this.resolveImmediateValue(expr.right, loc);
      if (left.needsReloc || right.needsReloc) {
        throw new EncoderError('Nested binary expressions with symbols not supported', loc);
      }
      return { value: this.applyBinaryOp(expr.operator, left.value, right.value), needsReloc: false };
    }
    if (expr.kind === 'UnaryExpression') {
      const operand = this.resolveImmediateValue(expr.operand, loc);
      if (operand.needsReloc) {
        throw new EncoderError('Cannot apply unary operator to symbol', loc);
      }
      switch (expr.operator) {
        case '-': return { value: -operand.value, needsReloc: false };
        case '~': return { value: ~operand.value, needsReloc: false };
        case '!': return { value: operand.value === 0 ? 1 : 0, needsReloc: false };
      }
    }
    throw new EncoderError(`Unsupported expression kind: ${expr.kind}`, loc);
  }

  private applyBinaryOp(op: string, left: number, right: number): number {
    switch (op) {
      case '+': return left + right;
      case '-': return left - right;
      case '*': return left * right;
      case '/': return Math.floor(left / right);
      case '%': return left % right;
      case '&': return left & right;
      case '|': return left | right;
      case '^': return left ^ right;
      case '<<': return left << right;
      case '>>': return left >> right;
      case '>>>': return left >>> right;
      default:
        throw new Error(`Unsupported binary operator: ${op}`);
    }
  }

  private resolveUpperImmediate(
    operand: Operand | undefined,
    relocations: Relocation[],
    isPCRel: boolean,
    loc: SourceLocation
  ): number {
    if (!operand) {
      throw new EncoderError('Missing immediate operand', loc);
    }
    if (operand.kind === 'ImmediateOperand') {
      return Number((operand as ImmediateOperand).value) & 0xFFFFF;
    }
    if (operand.kind === 'RelocOperand') {
      const reloc = operand as RelocOperand;
      const relocType: RelocationType = isPCRel ? 'R_RISCV_PCREL_HI20' : 'R_RISCV_HI20';
      relocations.push({
        type: relocType,
        section: this.context.section,
        offset: this.context.offset,
        symbol: reloc.symbol,
        addend: Number(reloc.addend),
      });
      return 0;
    }
    if (operand.kind === 'LabelOperand') {
      const relocType: RelocationType = isPCRel ? 'R_RISCV_PCREL_HI20' : 'R_RISCV_HI20';
      relocations.push({
        type: relocType,
        section: this.context.section,
        offset: this.context.offset,
        symbol: (operand as LabelOperand).label,
        addend: 0,
      });
      return 0;
    }
    throw new EncoderError(`Expected immediate or relocation, got ${operand.kind}`, loc);
  }

  private resolveBranchTarget(
    operand: Operand | undefined,
    relocations: Relocation[],
    loc: SourceLocation
  ): number {
    if (!operand) {
      throw new EncoderError('Missing branch target', loc);
    }
    if (operand.kind === 'ImmediateOperand') {
      return Number((operand as ImmediateOperand).value);
    }
    if (operand.kind === 'LabelOperand') {
      const label = (operand as LabelOperand).label;
      const symbol = this.context.symbols.get(label);
      if (symbol && symbol.defined && symbol.offset !== undefined) {
        return calculateBranchOffset(this.context.offset, symbol.offset);
      }
      // Add relocation
      relocations.push({
        type: 'R_RISCV_BRANCH',
        section: this.context.section,
        offset: this.context.offset,
        symbol: label,
        addend: 0,
      });
      return 0;
    }
    throw new EncoderError(`Expected branch target, got ${operand.kind}`, loc);
  }

  private resolveJumpTarget(
    operand: Operand | undefined,
    relocations: Relocation[],
    loc: SourceLocation
  ): number {
    if (!operand) {
      throw new EncoderError('Missing jump target', loc);
    }
    if (operand.kind === 'ImmediateOperand') {
      return Number((operand as ImmediateOperand).value);
    }
    if (operand.kind === 'LabelOperand') {
      const label = (operand as LabelOperand).label;
      const symbol = this.context.symbols.get(label);
      if (symbol && symbol.defined && symbol.offset !== undefined) {
        return calculateJumpOffset(this.context.offset, symbol.offset);
      }
      // Add relocation
      relocations.push({
        type: 'R_RISCV_JAL',
        section: this.context.section,
        offset: this.context.offset,
        symbol: label,
        addend: 0,
      });
      return 0;
    }
    throw new EncoderError(`Expected jump target, got ${operand.kind}`, loc);
  }

  private makeResult(encoded: number, relocations: Relocation[] = []): EncodedInstruction {
    const bytes = new Uint8Array(4);
    bytes[0] = encoded & 0xFF;
    bytes[1] = (encoded >> 8) & 0xFF;
    bytes[2] = (encoded >> 16) & 0xFF;
    bytes[3] = (encoded >> 24) & 0xFF;
    return { bytes, size: 4, relocations };
  }
}
