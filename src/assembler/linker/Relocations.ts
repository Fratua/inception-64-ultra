// ABOUTME: Relocation types and application for RISC-V assembler linker.
// ABOUTME: Handles various RISC-V relocation types for symbol resolution.

import { Relocation, RelocationType } from '../types';
import { SectionManager } from './Sections';

/**
 * Relocation record with full context.
 */
export interface RelocationEntry {
  type: RelocationType;
  section: string;      // Section containing the relocation
  offset: number;       // Offset within section
  symbol: string;       // Symbol being referenced
  addend: number;       // Addend value
}

/**
 * Create a relocation entry.
 */
export function createRelocation(
  type: RelocationType,
  section: string,
  offset: number,
  symbol: string,
  addend: number = 0
): RelocationEntry {
  return { type, section, offset, symbol, addend };
}

/**
 * Manages relocations during assembly.
 */
export class RelocationManager {
  private relocations: RelocationEntry[] = [];

  /**
   * Add a relocation.
   */
  addRelocation(relocation: RelocationEntry): void {
    this.relocations.push(relocation);
  }

  /**
   * Add a branch relocation (B-type).
   */
  addBranchRelocation(section: string, offset: number, symbol: string, addend: number = 0): void {
    this.relocations.push({
      type: 'R_RISCV_BRANCH',
      section,
      offset,
      symbol,
      addend,
    });
  }

  /**
   * Add a JAL relocation (J-type).
   */
  addJalRelocation(section: string, offset: number, symbol: string, addend: number = 0): void {
    this.relocations.push({
      type: 'R_RISCV_JAL',
      section,
      offset,
      symbol,
      addend,
    });
  }

  /**
   * Add a HI20 relocation (for LUI/AUIPC upper 20 bits).
   */
  addHi20Relocation(section: string, offset: number, symbol: string, addend: number = 0): void {
    this.relocations.push({
      type: 'R_RISCV_HI20',
      section,
      offset,
      symbol,
      addend,
    });
  }

  /**
   * Add a LO12_I relocation (for I-type lower 12 bits).
   */
  addLo12IRelocation(section: string, offset: number, symbol: string, addend: number = 0): void {
    this.relocations.push({
      type: 'R_RISCV_LO12_I',
      section,
      offset,
      symbol,
      addend,
    });
  }

  /**
   * Add a LO12_S relocation (for S-type lower 12 bits).
   */
  addLo12SRelocation(section: string, offset: number, symbol: string, addend: number = 0): void {
    this.relocations.push({
      type: 'R_RISCV_LO12_S',
      section,
      offset,
      symbol,
      addend,
    });
  }

  /**
   * Add a PC-relative HI20 relocation.
   */
  addPcrelHi20Relocation(section: string, offset: number, symbol: string, addend: number = 0): void {
    this.relocations.push({
      type: 'R_RISCV_PCREL_HI20',
      section,
      offset,
      symbol,
      addend,
    });
  }

  /**
   * Add a PC-relative LO12 relocation.
   */
  addPcrelLo12Relocation(section: string, offset: number, symbol: string, addend: number = 0): void {
    this.relocations.push({
      type: 'R_RISCV_PCREL_LO12',
      section,
      offset,
      symbol,
      addend,
    });
  }

  /**
   * Add a compressed branch relocation.
   */
  addRvcBranchRelocation(section: string, offset: number, symbol: string, addend: number = 0): void {
    this.relocations.push({
      type: 'R_RISCV_RVC_BRANCH',
      section,
      offset,
      symbol,
      addend,
    });
  }

  /**
   * Add a compressed jump relocation.
   */
  addRvcJumpRelocation(section: string, offset: number, symbol: string, addend: number = 0): void {
    this.relocations.push({
      type: 'R_RISCV_RVC_JUMP',
      section,
      offset,
      symbol,
      addend,
    });
  }

  /**
   * Get all relocations.
   */
  getAllRelocations(): RelocationEntry[] {
    return [...this.relocations];
  }

  /**
   * Get relocations for a specific section.
   */
  getRelocationsForSection(section: string): RelocationEntry[] {
    return this.relocations.filter(r => r.section === section);
  }

  /**
   * Clear all relocations.
   */
  clear(): void {
    this.relocations = [];
  }
}

/**
 * Apply a relocation to the binary.
 */
export function applyRelocation(
  sections: SectionManager,
  reloc: RelocationEntry,
  symbolAddress: number,
  pcAddress: number
): void {
  const targetAddress = symbolAddress + reloc.addend;

  switch (reloc.type) {
    case 'R_RISCV_BRANCH':
      applyBranchRelocation(sections, reloc, pcAddress, targetAddress);
      break;

    case 'R_RISCV_JAL':
      applyJalRelocation(sections, reloc, pcAddress, targetAddress);
      break;

    case 'R_RISCV_HI20':
      applyHi20Relocation(sections, reloc, targetAddress);
      break;

    case 'R_RISCV_LO12_I':
      applyLo12IRelocation(sections, reloc, targetAddress);
      break;

    case 'R_RISCV_LO12_S':
      applyLo12SRelocation(sections, reloc, targetAddress);
      break;

    case 'R_RISCV_PCREL_HI20':
      applyPcrelHi20Relocation(sections, reloc, pcAddress, targetAddress);
      break;

    case 'R_RISCV_PCREL_LO12':
      applyPcrelLo12Relocation(sections, reloc, pcAddress, targetAddress);
      break;

    case 'R_RISCV_RVC_BRANCH':
      applyRvcBranchRelocation(sections, reloc, pcAddress, targetAddress);
      break;

    case 'R_RISCV_RVC_JUMP':
      applyRvcJumpRelocation(sections, reloc, pcAddress, targetAddress);
      break;

    default:
      throw new Error(`Unsupported relocation type: ${reloc.type}`);
  }
}

/**
 * Apply B-type branch relocation.
 * Encodes 13-bit signed offset (12:1) into B-type immediate field.
 */
function applyBranchRelocation(
  sections: SectionManager,
  reloc: RelocationEntry,
  pcAddress: number,
  targetAddress: number
): void {
  const offset = targetAddress - pcAddress;

  // Check range: -4096 to +4094, must be even
  if (offset < -4096 || offset > 4094) {
    throw new Error(`Branch offset ${offset} out of range at ${reloc.section}+${reloc.offset}`);
  }
  if ((offset & 1) !== 0) {
    throw new Error(`Branch offset ${offset} is not aligned at ${reloc.section}+${reloc.offset}`);
  }

  // Read existing instruction
  const insn = sections.readWord(reloc.section, reloc.offset);

  // Extract and encode immediate bits
  // B-type: imm[12|10:5] | rs2 | rs1 | funct3 | imm[4:1|11] | opcode
  const bit12 = (offset >> 12) & 0x1;
  const bits10_5 = (offset >> 5) & 0x3F;
  const bits4_1 = (offset >> 1) & 0xF;
  const bit11 = (offset >> 11) & 0x1;

  // Clear existing immediate bits and set new ones
  const mask = 0x01FFF07F; // Preserve opcode, funct3, rs1, rs2
  const newInsn = (insn & mask) |
    (bit12 << 31) |
    (bits10_5 << 25) |
    (bits4_1 << 8) |
    (bit11 << 7);

  sections.patchWord(reloc.section, reloc.offset, newInsn);
}

/**
 * Apply J-type JAL relocation.
 * Encodes 21-bit signed offset (20:1) into J-type immediate field.
 */
function applyJalRelocation(
  sections: SectionManager,
  reloc: RelocationEntry,
  pcAddress: number,
  targetAddress: number
): void {
  const offset = targetAddress - pcAddress;

  // Check range: -1048576 to +1048574, must be even
  if (offset < -1048576 || offset > 1048574) {
    throw new Error(`JAL offset ${offset} out of range at ${reloc.section}+${reloc.offset}`);
  }
  if ((offset & 1) !== 0) {
    throw new Error(`JAL offset ${offset} is not aligned at ${reloc.section}+${reloc.offset}`);
  }

  // Read existing instruction
  const insn = sections.readWord(reloc.section, reloc.offset);

  // Extract and encode immediate bits
  // J-type: imm[20|10:1|11|19:12] | rd | opcode
  const bit20 = (offset >> 20) & 0x1;
  const bits10_1 = (offset >> 1) & 0x3FF;
  const bit11 = (offset >> 11) & 0x1;
  const bits19_12 = (offset >> 12) & 0xFF;

  // Clear existing immediate bits and set new ones
  const mask = 0x00000FFF; // Preserve opcode and rd
  const newInsn = (insn & mask) |
    (bit20 << 31) |
    (bits10_1 << 21) |
    (bit11 << 20) |
    (bits19_12 << 12);

  sections.patchWord(reloc.section, reloc.offset, newInsn);
}

/**
 * Apply HI20 relocation (upper 20 bits).
 * Used for LUI and AUIPC.
 */
function applyHi20Relocation(
  sections: SectionManager,
  reloc: RelocationEntry,
  targetAddress: number
): void {
  // Read existing instruction
  const insn = sections.readWord(reloc.section, reloc.offset);

  // Calculate upper 20 bits with sign-extension adjustment
  // If bit 11 of target is set, add 1 to upper bits (for sign extension in ADDI)
  let hi20 = (targetAddress + 0x800) >> 12;
  hi20 = hi20 & 0xFFFFF; // Mask to 20 bits

  // U-type: imm[31:12] | rd | opcode
  const mask = 0x00000FFF; // Preserve opcode and rd
  const newInsn = (insn & mask) | (hi20 << 12);

  sections.patchWord(reloc.section, reloc.offset, newInsn);
}

/**
 * Apply LO12_I relocation (lower 12 bits for I-type).
 * Used for ADDI, loads, etc.
 */
function applyLo12IRelocation(
  sections: SectionManager,
  reloc: RelocationEntry,
  targetAddress: number
): void {
  // Read existing instruction
  const insn = sections.readWord(reloc.section, reloc.offset);

  // Get lower 12 bits (sign-extended)
  const lo12 = targetAddress & 0xFFF;

  // I-type: imm[11:0] | rs1 | funct3 | rd | opcode
  const mask = 0x000FFFFF; // Preserve everything except immediate
  const newInsn = (insn & mask) | (lo12 << 20);

  sections.patchWord(reloc.section, reloc.offset, newInsn);
}

/**
 * Apply LO12_S relocation (lower 12 bits for S-type).
 * Used for stores.
 */
function applyLo12SRelocation(
  sections: SectionManager,
  reloc: RelocationEntry,
  targetAddress: number
): void {
  // Read existing instruction
  const insn = sections.readWord(reloc.section, reloc.offset);

  // Get lower 12 bits
  const lo12 = targetAddress & 0xFFF;
  const imm11_5 = (lo12 >> 5) & 0x7F;
  const imm4_0 = lo12 & 0x1F;

  // S-type: imm[11:5] | rs2 | rs1 | funct3 | imm[4:0] | opcode
  const mask = 0x01FFF07F; // Preserve rs2, rs1, funct3, opcode
  const newInsn = (insn & mask) | (imm11_5 << 25) | (imm4_0 << 7);

  sections.patchWord(reloc.section, reloc.offset, newInsn);
}

/**
 * Apply PC-relative HI20 relocation.
 * Used for AUIPC in PC-relative addressing.
 */
function applyPcrelHi20Relocation(
  sections: SectionManager,
  reloc: RelocationEntry,
  pcAddress: number,
  targetAddress: number
): void {
  const offset = targetAddress - pcAddress;

  // Read existing instruction
  const insn = sections.readWord(reloc.section, reloc.offset);

  // Calculate upper 20 bits with sign-extension adjustment
  let hi20 = (offset + 0x800) >> 12;
  hi20 = hi20 & 0xFFFFF;

  // U-type: imm[31:12] | rd | opcode
  const mask = 0x00000FFF;
  const newInsn = (insn & mask) | (hi20 << 12);

  sections.patchWord(reloc.section, reloc.offset, newInsn);
}

/**
 * Apply PC-relative LO12 relocation.
 * Must reference a PCREL_HI20 relocation to get the correct value.
 */
function applyPcrelLo12Relocation(
  sections: SectionManager,
  reloc: RelocationEntry,
  pcAddress: number,
  targetAddress: number
): void {
  const offset = targetAddress - pcAddress;

  // Read existing instruction
  const insn = sections.readWord(reloc.section, reloc.offset);

  // Get lower 12 bits of the offset
  const lo12 = offset & 0xFFF;

  // Determine if this is I-type or S-type based on opcode
  const opcode = insn & 0x7F;
  const isStore = opcode === 0x23; // S-type store opcode

  if (isStore) {
    const imm11_5 = (lo12 >> 5) & 0x7F;
    const imm4_0 = lo12 & 0x1F;
    const mask = 0x01FFF07F;
    const newInsn = (insn & mask) | (imm11_5 << 25) | (imm4_0 << 7);
    sections.patchWord(reloc.section, reloc.offset, newInsn);
  } else {
    const mask = 0x000FFFFF;
    const newInsn = (insn & mask) | (lo12 << 20);
    sections.patchWord(reloc.section, reloc.offset, newInsn);
  }
}

/**
 * Apply RVC branch relocation.
 * Encodes 9-bit signed offset for C.BEQZ/C.BNEZ.
 */
function applyRvcBranchRelocation(
  sections: SectionManager,
  reloc: RelocationEntry,
  pcAddress: number,
  targetAddress: number
): void {
  const offset = targetAddress - pcAddress;

  // Check range: -256 to +254, must be even
  if (offset < -256 || offset > 254) {
    throw new Error(`RVC branch offset ${offset} out of range at ${reloc.section}+${reloc.offset}`);
  }
  if ((offset & 1) !== 0) {
    throw new Error(`RVC branch offset ${offset} is not aligned at ${reloc.section}+${reloc.offset}`);
  }

  // Read existing 16-bit instruction
  const section = sections.getSection(reloc.section);
  if (!section) {
    throw new Error(`Unknown section: ${reloc.section}`);
  }
  const insn = section.data[reloc.offset]! | (section.data[reloc.offset + 1]! << 8);

  // CB format: funct3 | offset[8|4:3] | rs1' | offset[7:6|2:1|5] | op
  const bit8 = (offset >> 8) & 0x1;
  const bits4_3 = (offset >> 3) & 0x3;
  const bits7_6 = (offset >> 6) & 0x3;
  const bits2_1 = (offset >> 1) & 0x3;
  const bit5 = (offset >> 5) & 0x1;

  const mask = 0xE383; // Preserve funct3, rs1', op
  const newInsn = (insn & mask) |
    (bit8 << 12) |
    (bits4_3 << 10) |
    (bits7_6 << 5) |
    (bits2_1 << 3) |
    (bit5 << 2);

  // Write back 16-bit instruction
  sections.patchBytes(reloc.section, reloc.offset, [newInsn & 0xFF, (newInsn >> 8) & 0xFF]);
}

/**
 * Apply RVC jump relocation.
 * Encodes 12-bit signed offset for C.J/C.JAL.
 */
function applyRvcJumpRelocation(
  sections: SectionManager,
  reloc: RelocationEntry,
  pcAddress: number,
  targetAddress: number
): void {
  const offset = targetAddress - pcAddress;

  // Check range: -2048 to +2046, must be even
  if (offset < -2048 || offset > 2046) {
    throw new Error(`RVC jump offset ${offset} out of range at ${reloc.section}+${reloc.offset}`);
  }
  if ((offset & 1) !== 0) {
    throw new Error(`RVC jump offset ${offset} is not aligned at ${reloc.section}+${reloc.offset}`);
  }

  // Read existing 16-bit instruction
  const section = sections.getSection(reloc.section);
  if (!section) {
    throw new Error(`Unknown section: ${reloc.section}`);
  }
  const insn = section.data[reloc.offset]! | (section.data[reloc.offset + 1]! << 8);

  // CJ format: funct3 | offset[11|4|9:8|10|6|7|3:1|5] | op
  const bit11 = (offset >> 11) & 0x1;
  const bit4 = (offset >> 4) & 0x1;
  const bits9_8 = (offset >> 8) & 0x3;
  const bit10 = (offset >> 10) & 0x1;
  const bit6 = (offset >> 6) & 0x1;
  const bit7 = (offset >> 7) & 0x1;
  const bits3_1 = (offset >> 1) & 0x7;
  const bit5 = (offset >> 5) & 0x1;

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

  const mask = 0xE003; // Preserve funct3 and op
  const newInsn = (insn & mask) | ((immField >> 1) << 2);

  // Write back 16-bit instruction
  sections.patchBytes(reloc.section, reloc.offset, [newInsn & 0xFF, (newInsn >> 8) & 0xFF]);
}

/**
 * Validate that all relocations can be resolved within their ranges.
 */
export function validateRelocations(
  relocations: RelocationEntry[],
  symbolAddresses: Map<string, number>,
  sectionAddresses: Map<string, number>
): string[] {
  const errors: string[] = [];

  for (const reloc of relocations) {
    const symbolAddr = symbolAddresses.get(reloc.symbol);
    if (symbolAddr === undefined) {
      errors.push(`Undefined symbol: ${reloc.symbol}`);
      continue;
    }

    const sectionBase = sectionAddresses.get(reloc.section);
    if (sectionBase === undefined) {
      errors.push(`Unknown section: ${reloc.section}`);
      continue;
    }

    const pcAddress = sectionBase + reloc.offset;
    const targetAddress = symbolAddr + reloc.addend;
    const offset = targetAddress - pcAddress;

    switch (reloc.type) {
      case 'R_RISCV_BRANCH':
        if (offset < -4096 || offset > 4094) {
          errors.push(`Branch to ${reloc.symbol} out of range: offset ${offset}`);
        }
        break;

      case 'R_RISCV_JAL':
        if (offset < -1048576 || offset > 1048574) {
          errors.push(`JAL to ${reloc.symbol} out of range: offset ${offset}`);
        }
        break;

      case 'R_RISCV_RVC_BRANCH':
        if (offset < -256 || offset > 254) {
          errors.push(`RVC branch to ${reloc.symbol} out of range: offset ${offset}`);
        }
        break;

      case 'R_RISCV_RVC_JUMP':
        if (offset < -2048 || offset > 2046) {
          errors.push(`RVC jump to ${reloc.symbol} out of range: offset ${offset}`);
        }
        break;
    }
  }

  return errors;
}
