// ABOUTME: Token types and token structure for RISC-V assembler lexer.
// ABOUTME: Defines all terminal symbols in the assembly language grammar.

import type { SourceLocation } from './SourceLocation';

/**
 * Token types for RISC-V assembly language.
 */
export enum TokenType {
  // Identifiers and literals
  IDENTIFIER = 'IDENTIFIER',     // Labels, register names, instruction mnemonics
  INTEGER = 'INTEGER',           // Decimal, hex, binary, octal literals
  STRING = 'STRING',             // "string literals"
  CHAR = 'CHAR',                 // 'c' character literals

  // Punctuation
  COLON = 'COLON',               // :
  COMMA = 'COMMA',               // ,
  LPAREN = 'LPAREN',             // (
  RPAREN = 'RPAREN',             // )
  PLUS = 'PLUS',                 // +
  MINUS = 'MINUS',               // -
  DOT = 'DOT',                   // .
  PERCENT = 'PERCENT',           // % (for %hi, %lo, etc.)
  AT = 'AT',                     // @ (for some syntaxes)
  LBRACKET = 'LBRACKET',         // [
  RBRACKET = 'RBRACKET',         // ]
  STAR = 'STAR',                 // *
  SLASH = 'SLASH',               // /
  AMPERSAND = 'AMPERSAND',       // &
  PIPE = 'PIPE',                 // |
  CARET = 'CARET',               // ^
  TILDE = 'TILDE',               // ~
  BANG = 'BANG',                 // !
  LT = 'LT',                     // <
  GT = 'GT',                     // >
  SHL = 'SHL',                   // <<
  SHR = 'SHR',                   // >>
  EQUALS = 'EQUALS',             // =

  // Directives (start with .)
  DIRECTIVE = 'DIRECTIVE',       // .text, .data, .word, etc.

  // Special
  NEWLINE = 'NEWLINE',           // Line separator
  COMMENT = 'COMMENT',           // # comment
  EOF = 'EOF',                   // End of file
}

/**
 * A token produced by the lexer.
 */
export interface Token {
  type: TokenType;
  value: string;
  location: SourceLocation;
}

/**
 * Check if a token is a specific type.
 */
export function isTokenType(token: Token, type: TokenType): boolean {
  return token.type === type;
}

/**
 * Check if a token is one of several types.
 */
export function isOneOfTypes(token: Token, types: TokenType[]): boolean {
  return types.includes(token.type);
}

/**
 * Integer register names (x0-x31 and ABI names).
 */
export const INTEGER_REGISTERS: ReadonlySet<string> = new Set([
  // Numeric names
  'x0', 'x1', 'x2', 'x3', 'x4', 'x5', 'x6', 'x7',
  'x8', 'x9', 'x10', 'x11', 'x12', 'x13', 'x14', 'x15',
  'x16', 'x17', 'x18', 'x19', 'x20', 'x21', 'x22', 'x23',
  'x24', 'x25', 'x26', 'x27', 'x28', 'x29', 'x30', 'x31',
  // ABI names
  'zero', 'ra', 'sp', 'gp', 'tp',
  't0', 't1', 't2', 't3', 't4', 't5', 't6',
  's0', 's1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9', 's10', 's11',
  'fp',  // alias for s0
  'a0', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7',
]);

/**
 * FP register names (f0-f31 and ABI names).
 */
export const FP_REGISTERS: ReadonlySet<string> = new Set([
  // Numeric names
  'f0', 'f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7',
  'f8', 'f9', 'f10', 'f11', 'f12', 'f13', 'f14', 'f15',
  'f16', 'f17', 'f18', 'f19', 'f20', 'f21', 'f22', 'f23',
  'f24', 'f25', 'f26', 'f27', 'f28', 'f29', 'f30', 'f31',
  // ABI names
  'ft0', 'ft1', 'ft2', 'ft3', 'ft4', 'ft5', 'ft6', 'ft7',
  'ft8', 'ft9', 'ft10', 'ft11',
  'fs0', 'fs1', 'fs2', 'fs3', 'fs4', 'fs5', 'fs6', 'fs7',
  'fs8', 'fs9', 'fs10', 'fs11',
  'fa0', 'fa1', 'fa2', 'fa3', 'fa4', 'fa5', 'fa6', 'fa7',
]);

/**
 * Vector register names (v0-v31).
 */
export const VECTOR_REGISTERS: ReadonlySet<string> = new Set([
  'v0', 'v1', 'v2', 'v3', 'v4', 'v5', 'v6', 'v7',
  'v8', 'v9', 'v10', 'v11', 'v12', 'v13', 'v14', 'v15',
  'v16', 'v17', 'v18', 'v19', 'v20', 'v21', 'v22', 'v23',
  'v24', 'v25', 'v26', 'v27', 'v28', 'v29', 'v30', 'v31',
]);

/**
 * Check if a string is an integer register name.
 */
export function isIntegerRegister(name: string): boolean {
  return INTEGER_REGISTERS.has(name.toLowerCase());
}

/**
 * Check if a string is an FP register name.
 */
export function isFPRegister(name: string): boolean {
  return FP_REGISTERS.has(name.toLowerCase());
}

/**
 * Check if a string is a vector register name.
 */
export function isVectorRegister(name: string): boolean {
  return VECTOR_REGISTERS.has(name.toLowerCase());
}

/**
 * Check if a string is any register name.
 */
export function isRegister(name: string): boolean {
  const lower = name.toLowerCase();
  return INTEGER_REGISTERS.has(lower) || FP_REGISTERS.has(lower) || VECTOR_REGISTERS.has(lower);
}
