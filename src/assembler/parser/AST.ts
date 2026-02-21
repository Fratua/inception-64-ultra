// ABOUTME: Abstract Syntax Tree node definitions for RISC-V assembler.
// ABOUTME: Represents the parsed structure of assembly source code.

import type { SourceLocation } from '../tokenizer/SourceLocation';
import type { SectionType, RelocationType } from '../types';

/**
 * Base interface for all AST nodes.
 */
export interface ASTNode {
  kind: string;
  location: SourceLocation;
}

/**
 * Root node representing an entire assembly program.
 */
export interface Program extends ASTNode {
  kind: 'Program';
  statements: Statement[];
}

/**
 * Union type of all statement kinds.
 */
export type Statement =
  | Label
  | Instruction
  | Directive
  | Comment
  | EmptyLine;

/**
 * A label definition (e.g., `main:` or `loop:`).
 */
export interface Label extends ASTNode {
  kind: 'Label';
  name: string;
}

/**
 * An assembly instruction.
 */
export interface Instruction extends ASTNode {
  kind: 'Instruction';
  mnemonic: string;
  operands: Operand[];
}

/**
 * An assembler directive (e.g., `.text`, `.word 42`).
 */
export interface Directive extends ASTNode {
  kind: 'Directive';
  name: string;
  args: DirectiveArg[];
}

/**
 * A comment line.
 */
export interface Comment extends ASTNode {
  kind: 'Comment';
  text: string;
}

/**
 * An empty line (used for preserving structure).
 */
export interface EmptyLine extends ASTNode {
  kind: 'EmptyLine';
}

/**
 * Directive argument types.
 */
export type DirectiveArg =
  | DirectiveArgInteger
  | DirectiveArgString
  | DirectiveArgIdentifier
  | DirectiveArgExpression;

export interface DirectiveArgInteger extends ASTNode {
  kind: 'DirectiveArgInteger';
  value: bigint;
}

export interface DirectiveArgString extends ASTNode {
  kind: 'DirectiveArgString';
  value: string;
}

export interface DirectiveArgIdentifier extends ASTNode {
  kind: 'DirectiveArgIdentifier';
  name: string;
}

export interface DirectiveArgExpression extends ASTNode {
  kind: 'DirectiveArgExpression';
  expr: Expression;
}

/**
 * Union type of all operand kinds.
 */
export type Operand =
  | RegisterOperand
  | ImmediateOperand
  | LabelOperand
  | MemoryOperand
  | RelocOperand
  | ExpressionOperand
  | CSROperand
  | RoundingModeOperand;

/**
 * A register operand (x0-x31, f0-f31, v0-v31).
 */
export interface RegisterOperand extends ASTNode {
  kind: 'RegisterOperand';
  register: string;
  registerType: 'integer' | 'fp' | 'vector';
  index: number;
}

/**
 * An immediate value operand.
 */
export interface ImmediateOperand extends ASTNode {
  kind: 'ImmediateOperand';
  value: bigint;
}

/**
 * A label reference operand.
 */
export interface LabelOperand extends ASTNode {
  kind: 'LabelOperand';
  label: string;
}

/**
 * A memory operand: offset(base) e.g., `8(x1)` or `symbol(x2)`.
 */
export interface MemoryOperand extends ASTNode {
  kind: 'MemoryOperand';
  offset: Expression;
  base: RegisterOperand;
}

/**
 * A relocation operand: %hi(symbol), %lo(symbol), %pcrel_hi(symbol), etc.
 */
export interface RelocOperand extends ASTNode {
  kind: 'RelocOperand';
  relocation: RelocationFunction;
  symbol: string;
  addend: bigint;
}

/**
 * Relocation function types.
 */
export type RelocationFunction =
  | 'hi'           // %hi(symbol) - upper 20 bits
  | 'lo'           // %lo(symbol) - lower 12 bits
  | 'pcrel_hi'     // %pcrel_hi(symbol) - PC-relative upper 20 bits
  | 'pcrel_lo'     // %pcrel_lo(label) - PC-relative lower 12 bits
  | 'tprel_hi'     // Thread-local upper
  | 'tprel_lo'     // Thread-local lower
  | 'tprel_add'    // Thread-local add
  | 'got_pcrel_hi' // GOT PC-relative upper
  | 'call'         // Call relocation
  | 'call_plt';    // PLT call relocation

/**
 * An expression operand (for computed values).
 */
export interface ExpressionOperand extends ASTNode {
  kind: 'ExpressionOperand';
  expr: Expression;
}

/**
 * A CSR address operand.
 */
export interface CSROperand extends ASTNode {
  kind: 'CSROperand';
  csr: string | number;  // Named CSR or numeric address
}

/**
 * A floating-point rounding mode operand.
 */
export interface RoundingModeOperand extends ASTNode {
  kind: 'RoundingModeOperand';
  mode: RoundingMode;
}

/**
 * Floating-point rounding modes.
 */
export type RoundingMode = 'rne' | 'rtz' | 'rdn' | 'rup' | 'rmm' | 'dyn';

/**
 * Expression types for computed values.
 */
export type Expression =
  | IntegerLiteral
  | SymbolReference
  | BinaryExpression
  | UnaryExpression
  | ParenExpression;

export interface IntegerLiteral extends ASTNode {
  kind: 'IntegerLiteral';
  value: bigint;
}

export interface SymbolReference extends ASTNode {
  kind: 'SymbolReference';
  name: string;
}

export interface BinaryExpression extends ASTNode {
  kind: 'BinaryExpression';
  operator: BinaryOperator;
  left: Expression;
  right: Expression;
}

export type BinaryOperator = '+' | '-' | '*' | '/' | '%' | '&' | '|' | '^' | '<<' | '>>';

export interface UnaryExpression extends ASTNode {
  kind: 'UnaryExpression';
  operator: UnaryOperator;
  operand: Expression;
}

export type UnaryOperator = '-' | '~' | '!';

export interface ParenExpression extends ASTNode {
  kind: 'ParenExpression';
  expr: Expression;
}

// ============================================================================
// AST Builder Functions
// ============================================================================

/**
 * Create a Program node.
 */
export function createProgram(statements: Statement[], location: SourceLocation): Program {
  return { kind: 'Program', statements, location };
}

/**
 * Create a Label node.
 */
export function createLabel(name: string, location: SourceLocation): Label {
  return { kind: 'Label', name, location };
}

/**
 * Create an Instruction node.
 */
export function createInstruction(
  mnemonic: string,
  operands: Operand[],
  location: SourceLocation
): Instruction {
  return { kind: 'Instruction', mnemonic, operands, location };
}

/**
 * Create a Directive node.
 */
export function createDirective(
  name: string,
  args: DirectiveArg[],
  location: SourceLocation
): Directive {
  return { kind: 'Directive', name, args, location };
}

/**
 * Create a Comment node.
 */
export function createComment(text: string, location: SourceLocation): Comment {
  return { kind: 'Comment', text, location };
}

/**
 * Create an EmptyLine node.
 */
export function createEmptyLine(location: SourceLocation): EmptyLine {
  return { kind: 'EmptyLine', location };
}

/**
 * Create a RegisterOperand node.
 */
export function createRegisterOperand(
  register: string,
  registerType: 'integer' | 'fp' | 'vector',
  index: number,
  location: SourceLocation
): RegisterOperand {
  return { kind: 'RegisterOperand', register, registerType, index, location };
}

/**
 * Create an ImmediateOperand node.
 */
export function createImmediateOperand(value: bigint, location: SourceLocation): ImmediateOperand {
  return { kind: 'ImmediateOperand', value, location };
}

/**
 * Create a LabelOperand node.
 */
export function createLabelOperand(label: string, location: SourceLocation): LabelOperand {
  return { kind: 'LabelOperand', label, location };
}

/**
 * Create a MemoryOperand node.
 */
export function createMemoryOperand(
  offset: Expression,
  base: RegisterOperand,
  location: SourceLocation
): MemoryOperand {
  return { kind: 'MemoryOperand', offset, base, location };
}

/**
 * Create a RelocOperand node.
 */
export function createRelocOperand(
  relocation: RelocationFunction,
  symbol: string,
  addend: bigint,
  location: SourceLocation
): RelocOperand {
  return { kind: 'RelocOperand', relocation, symbol, addend, location };
}

/**
 * Create a CSROperand node.
 */
export function createCSROperand(csr: string | number, location: SourceLocation): CSROperand {
  return { kind: 'CSROperand', csr, location };
}

/**
 * Create a RoundingModeOperand node.
 */
export function createRoundingModeOperand(
  mode: RoundingMode,
  location: SourceLocation
): RoundingModeOperand {
  return { kind: 'RoundingModeOperand', mode, location };
}

/**
 * Create an IntegerLiteral node.
 */
export function createIntegerLiteral(value: bigint, location: SourceLocation): IntegerLiteral {
  return { kind: 'IntegerLiteral', value, location };
}

/**
 * Create a SymbolReference node.
 */
export function createSymbolReference(name: string, location: SourceLocation): SymbolReference {
  return { kind: 'SymbolReference', name, location };
}

/**
 * Create a BinaryExpression node.
 */
export function createBinaryExpression(
  operator: BinaryOperator,
  left: Expression,
  right: Expression,
  location: SourceLocation
): BinaryExpression {
  return { kind: 'BinaryExpression', operator, left, right, location };
}

/**
 * Create a UnaryExpression node.
 */
export function createUnaryExpression(
  operator: UnaryOperator,
  operand: Expression,
  location: SourceLocation
): UnaryExpression {
  return { kind: 'UnaryExpression', operator, operand, location };
}

// ============================================================================
// Type Guard Functions
// ============================================================================

/**
 * Check if a statement is a Label.
 */
export function isLabel(stmt: Statement): stmt is Label {
  return stmt.kind === 'Label';
}

/**
 * Check if a statement is an Instruction.
 */
export function isInstruction(stmt: Statement): stmt is Instruction {
  return stmt.kind === 'Instruction';
}

/**
 * Check if a statement is a Directive.
 */
export function isDirective(stmt: Statement): stmt is Directive {
  return stmt.kind === 'Directive';
}

/**
 * Check if a statement is a Comment.
 */
export function isComment(stmt: Statement): stmt is Comment {
  return stmt.kind === 'Comment';
}

/**
 * Check if a statement is an EmptyLine.
 */
export function isEmptyLine(stmt: Statement): stmt is EmptyLine {
  return stmt.kind === 'EmptyLine';
}
