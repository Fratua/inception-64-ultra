// ABOUTME: Section management for RISC-V assembler linker.
// ABOUTME: Handles .text, .data, .rodata, .bss sections and address allocation.

import { SectionType, Symbol, SymbolBinding, SymbolType } from '../types';

/**
 * A section in the assembled output.
 */
export interface Section {
  name: string;
  type: SectionType;
  data: number[];  // Bytes in this section
  address: number; // Base address (assigned during linking)
  alignment: number;
  flags: SectionFlags;
}

/**
 * Section flags indicating properties.
 */
export interface SectionFlags {
  writable: boolean;
  executable: boolean;
  allocatable: boolean;
}

/**
 * Default section configurations.
 */
export const DEFAULT_SECTIONS: Record<SectionType, { flags: SectionFlags; alignment: number }> = {
  text: {
    flags: { writable: false, executable: true, allocatable: true },
    alignment: 4,
  },
  data: {
    flags: { writable: true, executable: false, allocatable: true },
    alignment: 8,
  },
  rodata: {
    flags: { writable: false, executable: false, allocatable: true },
    alignment: 8,
  },
  bss: {
    flags: { writable: true, executable: false, allocatable: true },
    alignment: 8,
  },
};

/**
 * Create a new empty section.
 */
export function createSection(name: string, type: SectionType): Section {
  const defaults = DEFAULT_SECTIONS[type];
  return {
    name,
    type,
    data: [],
    address: 0,
    alignment: defaults.alignment,
    flags: { ...defaults.flags },
  };
}

/**
 * Manages sections during assembly.
 */
export class SectionManager {
  private sections: Map<string, Section> = new Map();
  private currentSection: Section;
  private currentOffset: number = 0;

  constructor() {
    // Create default sections
    this.sections.set('.text', createSection('.text', 'text'));
    this.sections.set('.data', createSection('.data', 'data'));
    this.sections.set('.rodata', createSection('.rodata', 'rodata'));
    this.sections.set('.bss', createSection('.bss', 'bss'));

    // Start in .text section
    this.currentSection = this.sections.get('.text')!;
  }

  /**
   * Switch to a different section.
   */
  switchSection(name: string): void {
    let section = this.sections.get(name);
    if (!section) {
      // Determine type from name
      let type: SectionType = 'text';
      if (name.includes('data')) type = 'data';
      else if (name.includes('rodata')) type = 'rodata';
      else if (name.includes('bss')) type = 'bss';

      section = createSection(name, type);
      this.sections.set(name, section);
    }
    this.currentSection = section;
    this.currentOffset = section.data.length;
  }

  /**
   * Get the current section.
   */
  getCurrentSection(): Section {
    return this.currentSection;
  }

  /**
   * Get current offset within the current section.
   */
  getCurrentOffset(): number {
    return this.currentOffset;
  }

  /**
   * Emit bytes to the current section.
   */
  emitBytes(bytes: number[]): void {
    for (const byte of bytes) {
      this.currentSection.data.push(byte & 0xFF);
    }
    this.currentOffset += bytes.length;
  }

  /**
   * Emit a 16-bit value (little-endian).
   */
  emitHalf(value: number): void {
    this.emitBytes([
      value & 0xFF,
      (value >> 8) & 0xFF,
    ]);
  }

  /**
   * Emit a 32-bit value (little-endian).
   */
  emitWord(value: number): void {
    this.emitBytes([
      value & 0xFF,
      (value >> 8) & 0xFF,
      (value >> 16) & 0xFF,
      (value >> 24) & 0xFF,
    ]);
  }

  /**
   * Emit a 64-bit value (little-endian).
   */
  emitDword(value: bigint | number): void {
    const n = typeof value === 'bigint' ? value : BigInt(value);
    this.emitBytes([
      Number(n & 0xFFn),
      Number((n >> 8n) & 0xFFn),
      Number((n >> 16n) & 0xFFn),
      Number((n >> 24n) & 0xFFn),
      Number((n >> 32n) & 0xFFn),
      Number((n >> 40n) & 0xFFn),
      Number((n >> 48n) & 0xFFn),
      Number((n >> 56n) & 0xFFn),
    ]);
  }

  /**
   * Emit zero-filled bytes.
   */
  emitZeros(count: number): void {
    for (let i = 0; i < count; i++) {
      this.currentSection.data.push(0);
    }
    this.currentOffset += count;
  }

  /**
   * Align the current position to a boundary.
   * Returns the number of padding bytes added.
   */
  align(boundary: number, fillValue: number = 0): number {
    if (boundary <= 0 || (boundary & (boundary - 1)) !== 0) {
      throw new Error(`Alignment must be a power of 2, got ${boundary}`);
    }

    const currentPos = this.currentOffset;
    const aligned = (currentPos + boundary - 1) & ~(boundary - 1);
    const padding = aligned - currentPos;

    for (let i = 0; i < padding; i++) {
      this.currentSection.data.push(fillValue);
    }
    this.currentOffset = aligned;

    return padding;
  }

  /**
   * Reserve space in .bss section.
   */
  reserveBss(size: number): void {
    if (this.currentSection.type !== 'bss') {
      throw new Error('Can only reserve space in .bss section');
    }
    // BSS doesn't actually store data, just track the size
    this.currentOffset += size;
    // For our purposes, we'll track it as zeros in the data array
    // but they won't be emitted to the binary
    for (let i = 0; i < size; i++) {
      this.currentSection.data.push(0);
    }
  }

  /**
   * Get a section by name.
   */
  getSection(name: string): Section | undefined {
    return this.sections.get(name);
  }

  /**
   * Get all sections.
   */
  getAllSections(): Section[] {
    return Array.from(this.sections.values());
  }

  /**
   * Patch bytes at a specific offset in a section.
   */
  patchBytes(sectionName: string, offset: number, bytes: number[]): void {
    const section = this.sections.get(sectionName);
    if (!section) {
      throw new Error(`Unknown section: ${sectionName}`);
    }
    for (let i = 0; i < bytes.length; i++) {
      if (offset + i >= section.data.length) {
        throw new Error(`Patch offset ${offset + i} out of bounds for section ${sectionName}`);
      }
      section.data[offset + i] = bytes[i]! & 0xFF;
    }
  }

  /**
   * Patch a 32-bit word at a specific offset.
   */
  patchWord(sectionName: string, offset: number, value: number): void {
    this.patchBytes(sectionName, offset, [
      value & 0xFF,
      (value >> 8) & 0xFF,
      (value >> 16) & 0xFF,
      (value >> 24) & 0xFF,
    ]);
  }

  /**
   * Read a 32-bit word from a section.
   */
  readWord(sectionName: string, offset: number): number {
    const section = this.sections.get(sectionName);
    if (!section) {
      throw new Error(`Unknown section: ${sectionName}`);
    }
    if (offset + 3 >= section.data.length) {
      throw new Error(`Read offset ${offset} out of bounds for section ${sectionName}`);
    }
    return (
      section.data[offset]! |
      (section.data[offset + 1]! << 8) |
      (section.data[offset + 2]! << 16) |
      (section.data[offset + 3]! << 24)
    ) >>> 0;
  }

  /**
   * Assign addresses to all sections based on a layout.
   */
  assignAddresses(baseAddress: number = 0x10000): void {
    let currentAddress = baseAddress;

    // Order: .text, .rodata, .data, .bss
    const order: SectionType[] = ['text', 'rodata', 'data', 'bss'];

    for (const type of order) {
      for (const section of this.sections.values()) {
        if (section.type === type) {
          // Align section start
          const alignment = section.alignment;
          currentAddress = (currentAddress + alignment - 1) & ~(alignment - 1);
          section.address = currentAddress;
          currentAddress += section.data.length;
        }
      }
    }
  }

  /**
   * Get total size of all sections.
   */
  getTotalSize(): number {
    let size = 0;
    for (const section of this.sections.values()) {
      size += section.data.length;
    }
    return size;
  }
}

/**
 * Symbol table for tracking labels and their addresses.
 */
export class SymbolTable {
  private symbols: Map<string, Symbol> = new Map();

  /**
   * Define a new symbol.
   */
  define(
    name: string,
    section: string,
    offset: number,
    binding: SymbolBinding = 'local',
    type: SymbolType = 'notype'
  ): void {
    if (this.symbols.has(name)) {
      const existing = this.symbols.get(name)!;
      // Allow redefining forward references
      if (existing.value !== undefined) {
        throw new Error(`Symbol '${name}' is already defined`);
      }
    }

    this.symbols.set(name, {
      name,
      value: offset,
      section,
      binding,
      type,
    });
  }

  /**
   * Reference a symbol (creates undefined symbol if not exists).
   */
  reference(name: string): Symbol {
    if (!this.symbols.has(name)) {
      // Create undefined symbol (forward reference)
      this.symbols.set(name, {
        name,
        value: undefined,
        section: undefined,
        binding: 'global',
        type: 'notype',
      });
    }
    return this.symbols.get(name)!;
  }

  /**
   * Look up a symbol.
   */
  lookup(name: string): Symbol | undefined {
    return this.symbols.get(name);
  }

  /**
   * Check if a symbol is defined.
   */
  isDefined(name: string): boolean {
    const sym = this.symbols.get(name);
    return sym !== undefined && sym.value !== undefined;
  }

  /**
   * Set symbol binding (global/local).
   */
  setBinding(name: string, binding: SymbolBinding): void {
    const sym = this.symbols.get(name);
    if (sym) {
      sym.binding = binding;
    } else {
      // Create symbol with specified binding
      this.symbols.set(name, {
        name,
        value: undefined,
        section: undefined,
        binding,
        type: 'notype',
      });
    }
  }

  /**
   * Set symbol type.
   */
  setType(name: string, type: SymbolType): void {
    const sym = this.symbols.get(name);
    if (sym) {
      sym.type = type;
    }
  }

  /**
   * Get all symbols.
   */
  getAllSymbols(): Symbol[] {
    return Array.from(this.symbols.values());
  }

  /**
   * Get undefined symbols.
   */
  getUndefinedSymbols(): Symbol[] {
    return this.getAllSymbols().filter(s => s.value === undefined);
  }

  /**
   * Get global symbols.
   */
  getGlobalSymbols(): Symbol[] {
    return this.getAllSymbols().filter(s => s.binding === 'global');
  }

  /**
   * Resolve symbol to absolute address given section base addresses.
   */
  resolveAddress(name: string, sectionAddresses: Map<string, number>): number | undefined {
    const sym = this.symbols.get(name);
    if (!sym || sym.value === undefined || !sym.section) {
      return undefined;
    }
    const sectionBase = sectionAddresses.get(sym.section);
    if (sectionBase === undefined) {
      return undefined;
    }
    return sectionBase + sym.value;
  }
}
