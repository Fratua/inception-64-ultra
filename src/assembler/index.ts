// ABOUTME: Public API for RISC-V RV64GCV assembler.
// ABOUTME: Exports all necessary types and functions for assembly.

// Main assembler
export {
  Assembler,
  assemble,
  parse,
  disassemble,
  type AssemblerResult,
  type AssemblerFullOptions,
} from './Assembler';

// Types
export {
  type Extension,
  type InstructionFormat,
  type OperandType,
  type RelocationType,
  type SectionType,
  type Symbol,
  type SymbolBinding,
  type SymbolType,
  type Relocation,
  type LinkedBinary,
  type AssemblerOptions,
} from './types';

// Tokenizer (for advanced use)
export { Tokenizer, TokenizerError } from './tokenizer/Tokenizer';
export { TokenType } from './tokenizer/Token';
export type { Token } from './tokenizer/Token';
export { INTEGER_REGISTERS, FP_REGISTERS, VECTOR_REGISTERS } from './tokenizer/Token';
export {
  createLocation,
  mergeLocations,
  formatLocation,
  type SourceLocation,
} from './tokenizer/SourceLocation';

// Parser (for advanced use)
export { Parser, ParserError } from './parser/Parser';
export {
  type Program,
  type Statement,
  type Label,
  type Instruction,
  type Directive,
  type Operand,
  type Expression,
  isLabel,
  isInstruction,
  isDirective,
  createProgram,
  createInstruction,
  createLabel,
  createDirective,
} from './parser/AST';
export { DIRECTIVES, isDirective as isDirectiveName, getDirective as getDirectiveInfo } from './parser/Directives';

// Encoder (for advanced use)
export { Encoder, EncoderError, type EncodedInstruction, type EncodingContext } from './encoder/Encoder';
export {
  INSTRUCTION_TABLE,
  lookupInstruction,
  isInstruction as isValidInstruction,
  getAllMnemonics,
  getInstructionsByExtension,
  type AssemblerInstructionDef,
  type OperandPattern,
} from './encoder/InstructionTable';

// Format encoders (for advanced use)
export { encodeRType, type RTypeFields } from './encoder/formats/RType';
export { encodeIType, type ITypeFields } from './encoder/formats/IType';
export { encodeSType, type STypeFields } from './encoder/formats/SType';
export { encodeBType, type BTypeFields } from './encoder/formats/BType';
export { encodeUType, type UTypeFields } from './encoder/formats/UType';
export { encodeJType, type JTypeFields } from './encoder/formats/JType';
export {
  encodeCR, encodeCI, encodeCSS, encodeCIW, encodeCL, encodeCS, encodeCA, encodeCB, encodeCJ,
  toCompressedRegister, fromCompressedRegister, canCompressRegister,
  type CRFields, type CIFields, type CSSFields, type CIWFields,
  type CLFields, type CSFields, type CAFields, type CBFields, type CJFields,
} from './encoder/formats/CType';

// Linker (for advanced use)
export { Linker, LinkerError, link, type LinkerOptions } from './linker/Linker';
export {
  SectionManager,
  SymbolTable,
  createSection,
  type Section,
  type SectionFlags,
} from './linker/Sections';
export {
  RelocationManager,
  applyRelocation,
  validateRelocations,
  createRelocation,
  type RelocationEntry,
} from './linker/Relocations';

// Diagnostics (for advanced use)
export {
  DiagnosticEngine,
  createDiagnosticEngine,
  type Diagnostic,
  type DiagnosticOptions,
} from './diagnostics/DiagnosticEngine';
export {
  ERROR_CODES,
  WARNING_CODES,
  INFO_CODES,
  formatMessage,
  getErrorMessage,
  getWarningMessage,
  getDiagnosticMessage,
  getSeverity,
  type DiagnosticSeverity,
  type DiagnosticCode,
  type ErrorCode,
  type WarningCode,
  type InfoCode,
} from './diagnostics/Messages';
