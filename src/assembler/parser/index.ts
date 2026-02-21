// ABOUTME: Parser module exports.
// ABOUTME: Re-exports all parser components for convenient importing.

export * from './AST';
export { DIRECTIVES, ASSEMBLER_OPTIONS, isDirective, getDirective, isAssemblerOption } from './Directives';
export type { DirectiveDef, DirectiveArgSpec, DirectiveArgType, DirectiveCategory } from './Directives';
export { Parser, ParserError } from './Parser';
