// ABOUTME: Main linker for RISC-V assembler.
// ABOUTME: Performs two-pass linking: symbol collection and relocation resolution.

import { LinkedBinary, Relocation, RelocationType, Symbol, SymbolBinding } from '../types';
import { Program, Statement, Label, Instruction, Directive, isLabel, isInstruction, isDirective } from '../parser/AST';
import { Encoder, EncodedInstruction, EncodingContext } from '../encoder/Encoder';
import { SectionManager, SymbolTable, Section } from './Sections';
import { RelocationManager, RelocationEntry, applyRelocation, validateRelocations } from './Relocations';
import { isDirective as isDirectiveName, getDirective } from '../parser/Directives';

/**
 * Linker error class.
 */
export class LinkerError extends Error {
  constructor(
    message: string,
    public readonly symbol?: string,
    public readonly section?: string,
    public readonly offset?: number
  ) {
    super(message);
    this.name = 'LinkerError';
  }
}

/**
 * Linker options.
 */
export interface LinkerOptions {
  baseAddress?: number;      // Base address for .text section (default: 0x10000)
  entryPoint?: string;       // Entry point symbol (default: _start)
  relaxation?: boolean;      // Enable linker relaxation (default: false)
}

/**
 * Internal state during linking.
 */
interface LinkState {
  sections: SectionManager;
  symbols: SymbolTable;
  relocations: RelocationManager;
  encoder: Encoder;
  currentSection: string;
  errors: string[];
  warnings: string[];
}

/**
 * Main linker class.
 */
export class Linker {
  private options: Required<LinkerOptions>;

  constructor(options: LinkerOptions = {}) {
    this.options = {
      baseAddress: options.baseAddress ?? 0x10000,
      entryPoint: options.entryPoint ?? '_start',
      relaxation: options.relaxation ?? false,
    };
  }

  /**
   * Link a parsed program into a binary.
   */
  link(program: Program): LinkedBinary {
    // Create initial encoding context
    const encodingContext: EncodingContext = {
      section: 'text',
      offset: 0,
      symbols: new Map(),
      extensions: new Set(['I', 'M', 'A', 'F', 'D', 'C', 'Zicsr', 'Zifencei']),
    };

    const state: LinkState = {
      sections: new SectionManager(),
      symbols: new SymbolTable(),
      relocations: new RelocationManager(),
      encoder: new Encoder(encodingContext),
      currentSection: '.text',
      errors: [],
      warnings: [],
    };

    // Pass 1: Collect symbols and emit code/data
    this.pass1(program, state);

    // Check for errors after pass 1
    if (state.errors.length > 0) {
      throw new LinkerError(`Linking failed:\n${state.errors.join('\n')}`);
    }

    // Assign section addresses
    state.sections.assignAddresses(this.options.baseAddress);

    // Build address maps
    const sectionAddresses = this.buildSectionAddressMap(state.sections);
    const symbolAddresses = this.buildSymbolAddressMap(state.symbols, sectionAddresses);

    // Check for undefined symbols
    const undefinedSymbols = state.symbols.getUndefinedSymbols();
    if (undefinedSymbols.length > 0) {
      throw new LinkerError(
        `Undefined symbols:\n${undefinedSymbols.map(s => `  ${s.name}`).join('\n')}`
      );
    }

    // Validate relocations
    const relocErrors = validateRelocations(
      state.relocations.getAllRelocations(),
      symbolAddresses,
      sectionAddresses
    );
    if (relocErrors.length > 0) {
      throw new LinkerError(`Relocation errors:\n${relocErrors.join('\n')}`);
    }

    // Pass 2: Apply relocations
    this.pass2(state, sectionAddresses, symbolAddresses);

    // Build final binary
    return this.buildBinary(state, sectionAddresses, symbolAddresses);
  }

  /**
   * Pass 1: Collect symbols and emit initial code/data.
   */
  private pass1(program: Program, state: LinkState): void {
    for (const statement of program.statements) {
      try {
        this.processStatement(statement, state);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        state.errors.push(message);
      }
    }
  }

  /**
   * Process a single statement.
   */
  private processStatement(statement: Statement, state: LinkState): void {
    if (isLabel(statement)) {
      this.processLabel(statement, state);
    } else if (isInstruction(statement)) {
      this.processInstruction(statement, state);
    } else if (isDirective(statement)) {
      this.processDirective(statement, state);
    }
  }

  /**
   * Process a label definition.
   */
  private processLabel(label: Label, state: LinkState): void {
    const offset = state.sections.getCurrentOffset();
    state.symbols.define(label.name, state.currentSection, offset);
  }

  /**
   * Process an instruction.
   */
  private processInstruction(instruction: Instruction, state: LinkState): void {
    const offset = state.sections.getCurrentOffset();

    // Update encoder context with current offset and section
    state.encoder.updateContext({
      offset,
      section: state.currentSection.replace('.', '') as 'text' | 'data' | 'rodata' | 'bss',
    });

    // Encode the instruction
    const encoded = state.encoder.encode(instruction);

    // Handle expanded pseudo-instructions or single instruction
    const instructionsToEmit = encoded.expanded ?? [encoded];

    // Emit encoded bytes
    for (const enc of instructionsToEmit) {
      if (enc.bytes.length === 2) {
        // 16-bit compressed instruction
        state.sections.emitHalf(enc.bytes[0]! | (enc.bytes[1]! << 8));
      } else {
        // 32-bit instruction
        state.sections.emitWord(
          enc.bytes[0]! |
          (enc.bytes[1]! << 8) |
          (enc.bytes[2]! << 16) |
          (enc.bytes[3]! << 24)
        );
      }

      // Record relocations
      // Note: reloc.offset from encoder is already the absolute section offset
      for (const reloc of enc.relocations) {
        state.relocations.addRelocation({
          type: reloc.type,
          section: state.currentSection,
          offset: reloc.offset,
          symbol: reloc.symbol,
          addend: reloc.addend,
        });
      }
    }
  }

  /**
   * Process a directive.
   */
  private processDirective(directive: Directive, state: LinkState): void {
    const name = directive.name.toLowerCase();

    switch (name) {
      case '.text':
      case '.data':
      case '.rodata':
      case '.bss':
        state.sections.switchSection(name);
        state.currentSection = name;
        break;

      case '.section':
        if (directive.args.length > 0) {
          const sectionName = this.getStringArg(directive.args[0]);
          state.sections.switchSection(sectionName);
          state.currentSection = sectionName;
        }
        break;

      case '.globl':
      case '.global':
        for (const arg of directive.args) {
          const symbolName = this.getStringArg(arg);
          state.symbols.setBinding(symbolName, 'global');
        }
        break;

      case '.local':
        for (const arg of directive.args) {
          const symbolName = this.getStringArg(arg);
          state.symbols.setBinding(symbolName, 'local');
        }
        break;

      case '.weak':
        for (const arg of directive.args) {
          const symbolName = this.getStringArg(arg);
          state.symbols.setBinding(symbolName, 'weak');
        }
        break;

      case '.type':
        if (directive.args.length >= 2) {
          const symbolName = this.getStringArg(directive.args[0]);
          const typeStr = this.getStringArg(directive.args[1]);
          if (typeStr === '@function' || typeStr === 'function') {
            state.symbols.setType(symbolName, 'func');
          } else if (typeStr === '@object' || typeStr === 'object') {
            state.symbols.setType(symbolName, 'object');
          }
        }
        break;

      case '.align':
      case '.p2align':
        if (directive.args.length > 0) {
          const power = this.getNumberArg(directive.args[0]);
          const alignment = name === '.align' ? power : (1 << power);
          state.sections.align(alignment);
        }
        break;

      case '.balign':
        if (directive.args.length > 0) {
          const alignment = this.getNumberArg(directive.args[0]);
          state.sections.align(alignment);
        }
        break;

      case '.byte':
        for (const arg of directive.args) {
          const value = this.getNumberArg(arg);
          state.sections.emitBytes([value & 0xFF]);
        }
        break;

      case '.half':
      case '.short':
      case '.2byte':
        for (const arg of directive.args) {
          const value = this.getNumberArg(arg);
          state.sections.emitHalf(value);
        }
        break;

      case '.word':
      case '.long':
      case '.4byte':
        for (const arg of directive.args) {
          const value = this.getNumberArg(arg);
          state.sections.emitWord(value);
        }
        break;

      case '.dword':
      case '.quad':
      case '.8byte':
        for (const arg of directive.args) {
          const value = this.getBigIntArg(arg);
          state.sections.emitDword(value);
        }
        break;

      case '.float':
        for (const arg of directive.args) {
          const value = this.getNumberArg(arg);
          const buffer = new ArrayBuffer(4);
          new Float32Array(buffer)[0] = value;
          const bytes = new Uint8Array(buffer);
          state.sections.emitBytes(Array.from(bytes));
        }
        break;

      case '.double':
        for (const arg of directive.args) {
          const value = this.getNumberArg(arg);
          const buffer = new ArrayBuffer(8);
          new Float64Array(buffer)[0] = value;
          const bytes = new Uint8Array(buffer);
          state.sections.emitBytes(Array.from(bytes));
        }
        break;

      case '.ascii':
        for (const arg of directive.args) {
          const str = this.getStringArg(arg);
          for (let i = 0; i < str.length; i++) {
            state.sections.emitBytes([str.charCodeAt(i)]);
          }
        }
        break;

      case '.asciz':
      case '.string':
        for (const arg of directive.args) {
          const str = this.getStringArg(arg);
          for (let i = 0; i < str.length; i++) {
            state.sections.emitBytes([str.charCodeAt(i)]);
          }
          state.sections.emitBytes([0]); // Null terminator
        }
        break;

      case '.zero':
      case '.skip':
      case '.space':
        if (directive.args.length > 0) {
          const count = this.getNumberArg(directive.args[0]);
          const fill = directive.args.length > 1 ? this.getNumberArg(directive.args[1]) : 0;
          for (let i = 0; i < count; i++) {
            state.sections.emitBytes([fill & 0xFF]);
          }
        }
        break;

      case '.equ':
      case '.set':
        if (directive.args.length >= 2) {
          const symbolName = this.getStringArg(directive.args[0]);
          const value = this.getNumberArg(directive.args[1]);
          state.symbols.define(symbolName, '', value, 'local', 'notype');
        }
        break;

      case '.comm':
      case '.common':
        if (directive.args.length >= 2) {
          const symbolName = this.getStringArg(directive.args[0]);
          const size = this.getNumberArg(directive.args[1]);
          // Allocate in .bss
          const savedSection = state.currentSection;
          state.sections.switchSection('.bss');
          state.currentSection = '.bss';
          if (directive.args.length > 2) {
            const alignment = this.getNumberArg(directive.args[2]);
            state.sections.align(alignment);
          }
          const offset = state.sections.getCurrentOffset();
          state.symbols.define(symbolName, '.bss', offset, 'global');
          state.sections.emitZeros(size);
          state.sections.switchSection(savedSection);
          state.currentSection = savedSection;
        }
        break;

      case '.lcomm':
        if (directive.args.length >= 2) {
          const symbolName = this.getStringArg(directive.args[0]);
          const size = this.getNumberArg(directive.args[1]);
          // Allocate in .bss as local
          const savedSection = state.currentSection;
          state.sections.switchSection('.bss');
          state.currentSection = '.bss';
          const offset = state.sections.getCurrentOffset();
          state.symbols.define(symbolName, '.bss', offset, 'local');
          state.sections.emitZeros(size);
          state.sections.switchSection(savedSection);
          state.currentSection = savedSection;
        }
        break;

      case '.option':
        // Handle assembler options (rvc, norvc, etc.)
        // For now, just record them but don't change behavior
        break;

      case '.attribute':
        // RISC-V attributes - ignore for now
        break;

      case '.file':
      case '.ident':
      case '.size':
        // Metadata directives - ignore for now
        break;

      default:
        // Unknown directive - could be a warning
        state.warnings.push(`Unknown directive: ${directive.name}`);
        break;
    }
  }

  /**
   * Pass 2: Apply relocations.
   */
  private pass2(
    state: LinkState,
    sectionAddresses: Map<string, number>,
    symbolAddresses: Map<string, number>
  ): void {
    for (const reloc of state.relocations.getAllRelocations()) {
      const symbolAddr = symbolAddresses.get(reloc.symbol);
      if (symbolAddr === undefined) {
        throw new LinkerError(`Undefined symbol: ${reloc.symbol}`, reloc.symbol);
      }

      const sectionBase = sectionAddresses.get(reloc.section);
      if (sectionBase === undefined) {
        throw new LinkerError(`Unknown section: ${reloc.section}`, undefined, reloc.section);
      }

      const pcAddress = sectionBase + reloc.offset;
      applyRelocation(state.sections, reloc, symbolAddr, pcAddress);
    }
  }

  /**
   * Build section address map.
   */
  private buildSectionAddressMap(sections: SectionManager): Map<string, number> {
    const map = new Map<string, number>();
    for (const section of sections.getAllSections()) {
      map.set(section.name, section.address);
    }
    return map;
  }

  /**
   * Build symbol address map.
   */
  private buildSymbolAddressMap(
    symbols: SymbolTable,
    sectionAddresses: Map<string, number>
  ): Map<string, number> {
    const map = new Map<string, number>();

    for (const sym of symbols.getAllSymbols()) {
      if (sym.value !== undefined) {
        if (sym.section) {
          const sectionBase = sectionAddresses.get(sym.section);
          if (sectionBase !== undefined) {
            map.set(sym.name, sectionBase + sym.value);
          }
        } else {
          // Absolute symbol (from .equ/.set)
          map.set(sym.name, sym.value);
        }
      }
    }

    return map;
  }

  /**
   * Build the final binary.
   */
  private buildBinary(
    state: LinkState,
    sectionAddresses: Map<string, number>,
    symbolAddresses: Map<string, number>
  ): LinkedBinary {
    const textSection = state.sections.getSection('.text');
    const dataSection = state.sections.getSection('.data');

    // Find entry point
    let entryPoint = this.options.baseAddress;
    const entryAddr = symbolAddresses.get(this.options.entryPoint);
    if (entryAddr !== undefined) {
      entryPoint = entryAddr;
    }

    // Build symbol table for output
    const outputSymbols = new Map<string, number>();
    for (const [name, addr] of symbolAddresses) {
      outputSymbols.set(name, addr);
    }

    return {
      textSection: new Uint8Array(textSection?.data ?? []),
      dataSection: new Uint8Array(dataSection?.data ?? []),
      entryPoint,
      symbolTable: outputSymbols,
    };
  }

  /**
   * Extract a string argument from a directive arg.
   */
  private getStringArg(arg: unknown): string {
    if (typeof arg === 'string') {
      return arg;
    }
    if (typeof arg === 'object' && arg !== null) {
      if ('value' in arg && typeof (arg as { value: unknown }).value === 'string') {
        return (arg as { value: string }).value;
      }
      if ('name' in arg && typeof (arg as { name: unknown }).name === 'string') {
        return (arg as { name: string }).name;
      }
    }
    return String(arg);
  }

  /**
   * Extract a number argument from a directive arg.
   */
  private getNumberArg(arg: unknown): number {
    if (typeof arg === 'number') {
      return arg;
    }
    if (typeof arg === 'bigint') {
      return Number(arg);
    }
    if (typeof arg === 'string') {
      return parseInt(arg, 10);
    }
    if (typeof arg === 'object' && arg !== null) {
      if ('value' in arg) {
        const val = (arg as { value: unknown }).value;
        if (typeof val === 'number') return val;
        if (typeof val === 'bigint') return Number(val);
      }
    }
    return 0;
  }

  /**
   * Extract a bigint argument from a directive arg.
   */
  private getBigIntArg(arg: unknown): bigint {
    if (typeof arg === 'bigint') {
      return arg;
    }
    if (typeof arg === 'number') {
      return BigInt(arg);
    }
    if (typeof arg === 'string') {
      return BigInt(arg);
    }
    if (typeof arg === 'object' && arg !== null) {
      if ('value' in arg) {
        const val = (arg as { value: unknown }).value;
        if (typeof val === 'bigint') return val;
        if (typeof val === 'number') return BigInt(val);
      }
    }
    return 0n;
  }
}

/**
 * Convenience function to create a linker and link a program.
 */
export function link(program: Program, options?: LinkerOptions): LinkedBinary {
  const linker = new Linker(options);
  return linker.link(program);
}
