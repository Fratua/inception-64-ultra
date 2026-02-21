// ABOUTME: Main assembler orchestrator for RISC-V assembler.
// ABOUTME: Coordinates tokenization, parsing, encoding, and linking.

import { AssemblerOptions, LinkedBinary, Extension } from './types';
import { Tokenizer, TokenizerError } from './tokenizer/Tokenizer';
import { Parser, ParserError } from './parser/Parser';
import { Program } from './parser/AST';
import { Encoder, EncoderError } from './encoder/Encoder';
import { Linker, LinkerError, LinkerOptions } from './linker/Linker';
import { DiagnosticEngine, Diagnostic, createDiagnosticEngine } from './diagnostics/DiagnosticEngine';
import { createLocation } from './tokenizer/SourceLocation';

/**
 * Result of assembly operation.
 */
export interface AssemblerResult {
  success: boolean;
  binary?: LinkedBinary;
  diagnostics: Diagnostic[];
  ast?: Program;  // Optionally include AST for debugging
}

/**
 * Extended assembler options.
 */
export interface AssemblerFullOptions extends AssemblerOptions {
  filename?: string;          // Source filename for error messages
  includeAst?: boolean;       // Include AST in result
  warningsAsErrors?: boolean; // Treat warnings as errors
  suppressWarnings?: boolean; // Suppress all warnings
}

/**
 * Main assembler class that orchestrates the assembly process.
 */
export class Assembler {
  private options: AssemblerFullOptions;
  private diagnostics: DiagnosticEngine;

  constructor(options: AssemblerFullOptions = {}) {
    this.options = {
      extensions: options.extensions ?? ['I', 'M', 'A', 'F', 'D', 'C', 'Zicsr', 'Zifencei'],
      relaxation: options.relaxation ?? false,
      compressInstructions: options.compressInstructions ?? false,
      textBase: options.textBase ?? 0x80000000,
      dataBase: options.dataBase ?? 0x80100000,
      filename: options.filename ?? '<input>',
      includeAst: options.includeAst ?? false,
      warningsAsErrors: options.warningsAsErrors ?? false,
      suppressWarnings: options.suppressWarnings ?? false,
    };

    this.diagnostics = createDiagnosticEngine({
      warningsAsErrors: this.options.warningsAsErrors,
      suppressWarnings: this.options.suppressWarnings,
    });
  }

  /**
   * Assemble source code into a binary.
   */
  assemble(source: string): AssemblerResult {
    this.diagnostics.clear();
    this.diagnostics.registerSource(this.options.filename!, source);

    let ast: Program | undefined;

    try {
      // Phase 1: Tokenization
      const tokenizer = new Tokenizer(source, this.options.filename);
      const tokens = tokenizer.tokenize();

      // Phase 2: Parsing
      const parser = new Parser();
      ast = parser.parse(tokens);

      // Phase 3: Linking (includes encoding)
      const linkerOptions: LinkerOptions = {
        relaxation: this.options.relaxation,
        baseAddress: this.options.textBase,
      };
      const linker = new Linker(linkerOptions);
      const binary = linker.link(ast);

      return {
        success: true,
        binary,
        diagnostics: this.diagnostics.getDiagnostics(),
        ast: this.options.includeAst ? ast : undefined,
      };

    } catch (error) {
      this.handleError(error);

      return {
        success: false,
        diagnostics: this.diagnostics.getDiagnostics(),
        ast: this.options.includeAst ? ast : undefined,
      };
    }
  }

  /**
   * Parse source code without linking (for syntax checking).
   */
  parse(source: string): { success: boolean; ast?: Program; diagnostics: Diagnostic[] } {
    this.diagnostics.clear();
    this.diagnostics.registerSource(this.options.filename!, source);

    try {
      const tokenizer = new Tokenizer(source, this.options.filename);
      const tokens = tokenizer.tokenize();

      const parser = new Parser();
      const ast = parser.parse(tokens);

      return {
        success: true,
        ast,
        diagnostics: this.diagnostics.getDiagnostics(),
      };

    } catch (error) {
      this.handleError(error);

      return {
        success: false,
        diagnostics: this.diagnostics.getDiagnostics(),
      };
    }
  }

  /**
   * Tokenize source code (for debugging).
   */
  tokenize(source: string): { success: boolean; tokens?: ReturnType<Tokenizer['tokenize']>; diagnostics: Diagnostic[] } {
    this.diagnostics.clear();
    this.diagnostics.registerSource(this.options.filename!, source);

    try {
      const tokenizer = new Tokenizer(source, this.options.filename);
      const tokens = tokenizer.tokenize();

      return {
        success: true,
        tokens,
        diagnostics: this.diagnostics.getDiagnostics(),
      };

    } catch (error) {
      this.handleError(error);

      return {
        success: false,
        diagnostics: this.diagnostics.getDiagnostics(),
      };
    }
  }

  /**
   * Handle errors from various phases.
   */
  private handleError(error: unknown): void {
    if (error instanceof TokenizerError) {
      this.diagnostics.addRaw(
        'error',
        error.message,
        error.location,
        'E001'
      );
    } else if (error instanceof ParserError) {
      this.diagnostics.addRaw(
        'error',
        error.message,
        error.location,
        'E100'
      );
    } else if (error instanceof EncoderError) {
      this.diagnostics.addRaw(
        'error',
        error.message,
        undefined,
        'E200'
      );
    } else if (error instanceof LinkerError) {
      this.diagnostics.addRaw(
        'error',
        error.message,
        undefined,
        'E300'
      );
    } else if (error instanceof Error) {
      this.diagnostics.addRaw(
        'error',
        error.message,
        undefined,
        'E900'
      );
    } else {
      this.diagnostics.addRaw(
        'error',
        String(error),
        undefined,
        'E900'
      );
    }
  }

  /**
   * Get the diagnostic engine for advanced error handling.
   */
  getDiagnostics(): DiagnosticEngine {
    return this.diagnostics;
  }

  /**
   * Check if the last operation had errors.
   */
  hasErrors(): boolean {
    return this.diagnostics.hasErrors();
  }

  /**
   * Check if the last operation had warnings.
   */
  hasWarnings(): boolean {
    return this.diagnostics.hasWarnings();
  }

  /**
   * Format all diagnostics as a string.
   */
  formatDiagnostics(): string {
    return this.diagnostics.formatAll();
  }
}

/**
 * Convenience function to assemble source code.
 */
export function assemble(source: string, options?: AssemblerFullOptions): AssemblerResult {
  const assembler = new Assembler(options);
  return assembler.assemble(source);
}

/**
 * Convenience function to parse source code without linking.
 */
export function parse(source: string, options?: AssemblerFullOptions): { success: boolean; ast?: Program; diagnostics: Diagnostic[] } {
  const assembler = new Assembler(options);
  return assembler.parse(source);
}

/**
 * Disassemble a binary back to assembly (basic implementation).
 */
export function disassemble(binary: Uint8Array, baseAddress: number = 0): string[] {
  const lines: string[] = [];
  let pc = baseAddress;

  for (let i = 0; i < binary.length; ) {
    // Read potential instruction
    if (i + 2 > binary.length) break;

    const low16 = binary[i]! | (binary[i + 1]! << 8);

    // Check if compressed (16-bit) or regular (32-bit)
    const isCompressed = (low16 & 0x3) !== 0x3;

    if (isCompressed) {
      // 16-bit compressed instruction
      lines.push(`${formatAddress(pc)}: ${formatHex16(low16)}      <compressed>`);
      i += 2;
      pc += 2;
    } else {
      // 32-bit regular instruction
      if (i + 4 > binary.length) break;

      const insn = low16 | (binary[i + 2]! << 16) | (binary[i + 3]! << 24);
      const disasm = disassembleInstruction(insn);
      lines.push(`${formatAddress(pc)}: ${formatHex32(insn)} ${disasm}`);
      i += 4;
      pc += 4;
    }
  }

  return lines;
}

/**
 * Format an address as hex.
 */
function formatAddress(addr: number): string {
  return addr.toString(16).padStart(8, '0');
}

/**
 * Format a 16-bit value as hex.
 */
function formatHex16(value: number): string {
  return (value >>> 0).toString(16).padStart(4, '0');
}

/**
 * Format a 32-bit value as hex.
 */
function formatHex32(value: number): string {
  return (value >>> 0).toString(16).padStart(8, '0');
}

/**
 * Basic instruction disassembly (placeholder for full implementation).
 */
function disassembleInstruction(insn: number): string {
  const opcode = insn & 0x7F;
  const rd = (insn >> 7) & 0x1F;
  const funct3 = (insn >> 12) & 0x7;
  const rs1 = (insn >> 15) & 0x1F;
  const rs2 = (insn >> 20) & 0x1F;
  const funct7 = (insn >> 25) & 0x7F;

  // Register names
  const regName = (r: number) => `x${r}`;

  switch (opcode) {
    case 0x33: // R-type
      if (funct7 === 0x00) {
        switch (funct3) {
          case 0x0: return `add ${regName(rd)}, ${regName(rs1)}, ${regName(rs2)}`;
          case 0x1: return `sll ${regName(rd)}, ${regName(rs1)}, ${regName(rs2)}`;
          case 0x2: return `slt ${regName(rd)}, ${regName(rs1)}, ${regName(rs2)}`;
          case 0x3: return `sltu ${regName(rd)}, ${regName(rs1)}, ${regName(rs2)}`;
          case 0x4: return `xor ${regName(rd)}, ${regName(rs1)}, ${regName(rs2)}`;
          case 0x5: return `srl ${regName(rd)}, ${regName(rs1)}, ${regName(rs2)}`;
          case 0x6: return `or ${regName(rd)}, ${regName(rs1)}, ${regName(rs2)}`;
          case 0x7: return `and ${regName(rd)}, ${regName(rs1)}, ${regName(rs2)}`;
        }
      } else if (funct7 === 0x20) {
        switch (funct3) {
          case 0x0: return `sub ${regName(rd)}, ${regName(rs1)}, ${regName(rs2)}`;
          case 0x5: return `sra ${regName(rd)}, ${regName(rs1)}, ${regName(rs2)}`;
        }
      } else if (funct7 === 0x01) {
        switch (funct3) {
          case 0x0: return `mul ${regName(rd)}, ${regName(rs1)}, ${regName(rs2)}`;
          case 0x1: return `mulh ${regName(rd)}, ${regName(rs1)}, ${regName(rs2)}`;
          case 0x2: return `mulhsu ${regName(rd)}, ${regName(rs1)}, ${regName(rs2)}`;
          case 0x3: return `mulhu ${regName(rd)}, ${regName(rs1)}, ${regName(rs2)}`;
          case 0x4: return `div ${regName(rd)}, ${regName(rs1)}, ${regName(rs2)}`;
          case 0x5: return `divu ${regName(rd)}, ${regName(rs1)}, ${regName(rs2)}`;
          case 0x6: return `rem ${regName(rd)}, ${regName(rs1)}, ${regName(rs2)}`;
          case 0x7: return `remu ${regName(rd)}, ${regName(rs1)}, ${regName(rs2)}`;
        }
      }
      break;

    case 0x13: { // I-type (ADDI, etc.)
      const imm = (insn >> 20) & 0xFFF;
      const sext = imm & 0x800 ? imm | 0xFFFFF000 : imm;
      switch (funct3) {
        case 0x0: return `addi ${regName(rd)}, ${regName(rs1)}, ${sext}`;
        case 0x2: return `slti ${regName(rd)}, ${regName(rs1)}, ${sext}`;
        case 0x3: return `sltiu ${regName(rd)}, ${regName(rs1)}, ${imm}`;
        case 0x4: return `xori ${regName(rd)}, ${regName(rs1)}, ${sext}`;
        case 0x6: return `ori ${regName(rd)}, ${regName(rs1)}, ${sext}`;
        case 0x7: return `andi ${regName(rd)}, ${regName(rs1)}, ${sext}`;
        case 0x1: return `slli ${regName(rd)}, ${regName(rs1)}, ${imm & 0x3F}`;
        case 0x5:
          if ((imm >> 6) === 0x00) return `srli ${regName(rd)}, ${regName(rs1)}, ${imm & 0x3F}`;
          if ((imm >> 6) === 0x10) return `srai ${regName(rd)}, ${regName(rs1)}, ${imm & 0x3F}`;
          break;
      }
      break;
    }

    case 0x03: { // Loads
      const imm = (insn >> 20) & 0xFFF;
      const sext = imm & 0x800 ? imm | 0xFFFFF000 : imm;
      switch (funct3) {
        case 0x0: return `lb ${regName(rd)}, ${sext}(${regName(rs1)})`;
        case 0x1: return `lh ${regName(rd)}, ${sext}(${regName(rs1)})`;
        case 0x2: return `lw ${regName(rd)}, ${sext}(${regName(rs1)})`;
        case 0x3: return `ld ${regName(rd)}, ${sext}(${regName(rs1)})`;
        case 0x4: return `lbu ${regName(rd)}, ${sext}(${regName(rs1)})`;
        case 0x5: return `lhu ${regName(rd)}, ${sext}(${regName(rs1)})`;
        case 0x6: return `lwu ${regName(rd)}, ${sext}(${regName(rs1)})`;
      }
      break;
    }

    case 0x23: { // Stores
      const imm11_5 = (insn >> 25) & 0x7F;
      const imm4_0 = (insn >> 7) & 0x1F;
      const imm = (imm11_5 << 5) | imm4_0;
      const sext = imm & 0x800 ? imm | 0xFFFFF000 : imm;
      switch (funct3) {
        case 0x0: return `sb ${regName(rs2)}, ${sext}(${regName(rs1)})`;
        case 0x1: return `sh ${regName(rs2)}, ${sext}(${regName(rs1)})`;
        case 0x2: return `sw ${regName(rs2)}, ${sext}(${regName(rs1)})`;
        case 0x3: return `sd ${regName(rs2)}, ${sext}(${regName(rs1)})`;
      }
      break;
    }

    case 0x63: { // Branches
      const imm12 = (insn >> 31) & 0x1;
      const imm10_5 = (insn >> 25) & 0x3F;
      const imm4_1 = (insn >> 8) & 0xF;
      const imm11 = (insn >> 7) & 0x1;
      const imm = (imm12 << 12) | (imm11 << 11) | (imm10_5 << 5) | (imm4_1 << 1);
      const sext = imm & 0x1000 ? imm | 0xFFFFE000 : imm;
      switch (funct3) {
        case 0x0: return `beq ${regName(rs1)}, ${regName(rs2)}, ${sext}`;
        case 0x1: return `bne ${regName(rs1)}, ${regName(rs2)}, ${sext}`;
        case 0x4: return `blt ${regName(rs1)}, ${regName(rs2)}, ${sext}`;
        case 0x5: return `bge ${regName(rs1)}, ${regName(rs2)}, ${sext}`;
        case 0x6: return `bltu ${regName(rs1)}, ${regName(rs2)}, ${sext}`;
        case 0x7: return `bgeu ${regName(rs1)}, ${regName(rs2)}, ${sext}`;
      }
      break;
    }

    case 0x37: { // LUI
      const imm = insn & 0xFFFFF000;
      return `lui ${regName(rd)}, ${imm >>> 12}`;
    }

    case 0x17: { // AUIPC
      const imm = insn & 0xFFFFF000;
      return `auipc ${regName(rd)}, ${imm >>> 12}`;
    }

    case 0x6F: { // JAL
      const imm20 = (insn >> 31) & 0x1;
      const imm10_1 = (insn >> 21) & 0x3FF;
      const imm11 = (insn >> 20) & 0x1;
      const imm19_12 = (insn >> 12) & 0xFF;
      const imm = (imm20 << 20) | (imm19_12 << 12) | (imm11 << 11) | (imm10_1 << 1);
      const sext = imm & 0x100000 ? imm | 0xFFE00000 : imm;
      return `jal ${regName(rd)}, ${sext}`;
    }

    case 0x67: { // JALR
      const imm = (insn >> 20) & 0xFFF;
      const sext = imm & 0x800 ? imm | 0xFFFFF000 : imm;
      return `jalr ${regName(rd)}, ${sext}(${regName(rs1)})`;
    }

    case 0x73: { // SYSTEM
      const imm = (insn >> 20) & 0xFFF;
      if (funct3 === 0) {
        if (imm === 0) return 'ecall';
        if (imm === 1) return 'ebreak';
        if (imm === 0x302) return 'mret';
        if (imm === 0x102) return 'sret';
        if (imm === 0x105) return 'wfi';
      }
      // CSR instructions
      switch (funct3) {
        case 0x1: return `csrrw ${regName(rd)}, ${imm}, ${regName(rs1)}`;
        case 0x2: return `csrrs ${regName(rd)}, ${imm}, ${regName(rs1)}`;
        case 0x3: return `csrrc ${regName(rd)}, ${imm}, ${regName(rs1)}`;
        case 0x5: return `csrrwi ${regName(rd)}, ${imm}, ${rs1}`;
        case 0x6: return `csrrsi ${regName(rd)}, ${imm}, ${rs1}`;
        case 0x7: return `csrrci ${regName(rd)}, ${imm}, ${rs1}`;
      }
      break;
    }
  }

  return `<unknown: 0x${formatHex32(insn)}>`;
}
