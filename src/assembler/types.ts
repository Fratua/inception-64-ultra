// ABOUTME: Shared type definitions for the RISC-V RV64GCV assembler.
// ABOUTME: Defines common types used across tokenizer, parser, encoder, and linker.

/**
 * Supported RISC-V extensions.
 */
export type Extension =
  | 'I'        // Base integer
  | 'M'        // Multiply/divide
  | 'A'        // Atomics
  | 'F'        // Single-precision FP
  | 'D'        // Double-precision FP
  | 'C'        // Compressed
  | 'V'        // Vector
  | 'Zicsr'    // CSR instructions
  | 'Zifencei'; // Instruction fence

/**
 * All extensions in RV64GCV.
 */
export const ALL_EXTENSIONS: readonly Extension[] = [
  'I', 'M', 'A', 'F', 'D', 'C', 'V', 'Zicsr', 'Zifencei',
] as const;

/**
 * Instruction format types.
 */
export type InstructionFormat = 'R' | 'I' | 'S' | 'B' | 'U' | 'J' | 'R4' | 'C';

/**
 * Register types.
 */
export type RegisterType = 'integer' | 'fp' | 'vector';

/**
 * Operand types for instructions.
 */
export type OperandType =
  | 'rd'              // Destination register (integer)
  | 'rs1'             // Source register 1 (integer)
  | 'rs2'             // Source register 2 (integer)
  | 'rs3'             // Source register 3 (R4 format)
  | 'fd'              // FP destination
  | 'fs1'             // FP source 1
  | 'fs2'             // FP source 2
  | 'fs3'             // FP source 3
  | 'vd'              // Vector destination
  | 'vs1'             // Vector source 1
  | 'vs2'             // Vector source 2
  | 'vs3'             // Vector source 3
  | 'vm'              // Vector mask
  | 'imm5'            // 5-bit immediate
  | 'imm6'            // 6-bit immediate (shifts)
  | 'imm12'           // 12-bit immediate
  | 'imm20'           // 20-bit immediate
  | 'offset12'        // 12-bit offset (stores, branches)
  | 'offset20'        // 20-bit offset (JAL)
  | 'csr'             // CSR address
  | 'rm'              // Rounding mode
  | 'aqrl'            // Acquire/release bits
  | 'zimm'            // Zero-extended immediate
  | 'memory'          // Memory operand: offset(rs1)
  | 'label';          // Branch/jump label

/**
 * Section types in the assembled output.
 */
export type SectionType = 'text' | 'data' | 'rodata' | 'bss';

/**
 * Symbol binding (visibility).
 */
export type SymbolBinding = 'local' | 'global' | 'weak';

/**
 * Symbol type.
 */
export type SymbolType = 'notype' | 'object' | 'func' | 'section' | 'file';

/**
 * Symbol table entry.
 */
export interface Symbol {
  name: string;
  value?: number;               // Offset within section (undefined for forward refs)
  section?: string;             // Section name (undefined for absolute symbols)
  binding: SymbolBinding;
  type: SymbolType;
  /** Whether the symbol has been defined (not just referenced) */
  defined?: boolean;
  /** Alias for value - offset within section */
  offset?: number;
}

/**
 * Relocation types per RISC-V ELF specification.
 */
export type RelocationType =
  | 'R_RISCV_BRANCH'        // B-type branch offset
  | 'R_RISCV_JAL'           // J-type jump offset
  | 'R_RISCV_HI20'          // Upper 20 bits
  | 'R_RISCV_LO12_I'        // Lower 12 bits (I-type)
  | 'R_RISCV_LO12_S'        // Lower 12 bits (S-type)
  | 'R_RISCV_PCREL_HI20'    // PC-relative high 20 bits
  | 'R_RISCV_PCREL_LO12'    // PC-relative low 12 bits
  | 'R_RISCV_CALL'          // Function call (AUIPC + JALR)
  | 'R_RISCV_CALL_PLT'      // PLT call
  | 'R_RISCV_32'            // 32-bit absolute
  | 'R_RISCV_64'            // 64-bit absolute
  | 'R_RISCV_RVC_BRANCH'    // Compressed branch
  | 'R_RISCV_RVC_JUMP';     // Compressed jump

/**
 * Relocation entry.
 */
export interface Relocation {
  type: RelocationType;
  offset: number;           // Offset within instruction/section
  symbol: string;           // Target symbol name
  addend: number;           // Addend value
  section?: SectionType;    // Section containing the relocation
}

/**
 * Final assembled and linked binary.
 */
export interface LinkedBinary {
  textSection: Uint8Array;
  dataSection: Uint8Array;
  entryPoint: number;
  symbolTable: Map<string, number>;
}

/**
 * Assembler configuration options.
 */
export interface AssemblerOptions {
  /** Extensions to enable (default: all RV64GCV extensions) */
  extensions?: Extension[];
  /** Enable linker relaxation for call sequences */
  relaxation?: boolean;
  /** Automatically compress instructions when possible */
  compressInstructions?: boolean;
  /** Base address for text section */
  textBase?: number;
  /** Base address for data section */
  dataBase?: number;
}

/**
 * Default assembler options.
 */
export const DEFAULT_OPTIONS: Required<AssemblerOptions> = {
  extensions: [...ALL_EXTENSIONS],
  relaxation: false,
  compressInstructions: false,
  textBase: 0x80000000,
  dataBase: 0x80100000,
};
