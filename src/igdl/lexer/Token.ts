// ABOUTME: Token types and token structure for IGDL lexer.
// ABOUTME: Defines all terminal symbols in the IGDL grammar.

export enum TokenType {
  // Keywords
  MODULE = 'MODULE',
  ENDMODULE = 'ENDMODULE',
  INPUT = 'INPUT',
  OUTPUT = 'OUTPUT',
  INOUT = 'INOUT',
  WIRE = 'WIRE',
  REG = 'REG',
  ASSIGN = 'ASSIGN',
  GENERATE = 'GENERATE',
  ENDGENERATE = 'ENDGENERATE',
  FOR = 'FOR',
  BEGIN = 'BEGIN',
  END = 'END',
  IF = 'IF',
  ELSE = 'ELSE',
  GENVAR = 'GENVAR',
  INTEGER = 'INTEGER',
  SIGNED = 'SIGNED',
  PARAMETER = 'PARAMETER',
  LOCALPARAM = 'LOCALPARAM',

  // Literals
  IDENTIFIER = 'IDENTIFIER',
  NUMBER = 'NUMBER',
  STRING = 'STRING',

  // Operators
  PLUS = 'PLUS',           // +
  MINUS = 'MINUS',         // -
  STAR = 'STAR',           // *
  SLASH = 'SLASH',         // /
  PERCENT = 'PERCENT',     // %
  AMPERSAND = 'AMPERSAND', // &
  PIPE = 'PIPE',           // |
  CARET = 'CARET',         // ^
  TILDE = 'TILDE',         // ~
  BANG = 'BANG',           // !
  LT = 'LT',               // <
  GT = 'GT',               // >
  LE = 'LE',               // <=
  GE = 'GE',               // >=
  EQ = 'EQ',               // ==
  NE = 'NE',               // !=
  LAND = 'LAND',           // &&
  LOR = 'LOR',             // ||
  SHL = 'SHL',             // << (left shift)
  SHR = 'SHR',             // >> (logical right shift)
  ASHR = 'ASHR',           // >>> (arithmetic right shift)
  PLUS_COLON = 'PLUS_COLON',   // +: (part select)
  MINUS_COLON = 'MINUS_COLON', // -: (part select)

  // Delimiters
  LPAREN = 'LPAREN',       // (
  RPAREN = 'RPAREN',       // )
  LBRACKET = 'LBRACKET',   // [
  RBRACKET = 'RBRACKET',   // ]
  LBRACE = 'LBRACE',       // {
  RBRACE = 'RBRACE',       // }
  COMMA = 'COMMA',         // ,
  SEMICOLON = 'SEMICOLON', // ;
  COLON = 'COLON',         // :
  QUESTION = 'QUESTION',   // ? (ternary operator)
  DOT = 'DOT',             // .
  AT = 'AT',               // @
  HASH = 'HASH',           // #

  // Special
  EOF = 'EOF',
  NEWLINE = 'NEWLINE',
}

export interface Token {
  type: TokenType;
  value: string;
  line: number;
  column: number;
}

export const KEYWORDS: Record<string, TokenType> = {
  module: TokenType.MODULE,
  endmodule: TokenType.ENDMODULE,
  input: TokenType.INPUT,
  output: TokenType.OUTPUT,
  inout: TokenType.INOUT,
  wire: TokenType.WIRE,
  reg: TokenType.REG,
  assign: TokenType.ASSIGN,
  generate: TokenType.GENERATE,
  endgenerate: TokenType.ENDGENERATE,
  for: TokenType.FOR,
  begin: TokenType.BEGIN,
  end: TokenType.END,
  if: TokenType.IF,
  else: TokenType.ELSE,
  genvar: TokenType.GENVAR,
  integer: TokenType.INTEGER,
  signed: TokenType.SIGNED,
  parameter: TokenType.PARAMETER,
  localparam: TokenType.LOCALPARAM,
};

export function isKeyword(value: string): boolean {
  return value.toLowerCase() in KEYWORDS;
}

export function getKeywordType(value: string): TokenType | undefined {
  return KEYWORDS[value.toLowerCase()];
}
