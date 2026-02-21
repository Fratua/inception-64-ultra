// ABOUTME: Recursive descent parser for RISC-V assembly language.
// ABOUTME: Converts token stream into an AST representation.

import { Token, TokenType, isIntegerRegister, isFPRegister, isVectorRegister } from '../tokenizer/Token';
import {
  type SourceLocation,
  createLocation,
  mergeLocations,
  unknownLocation,
} from '../tokenizer/SourceLocation';
import {
  type Program,
  type Statement,
  type Label,
  type Instruction,
  type Directive,
  type Operand,
  type RegisterOperand,
  type ImmediateOperand,
  type MemoryOperand,
  type LabelOperand,
  type RelocOperand,
  type CSROperand,
  type RoundingModeOperand,
  type DirectiveArg,
  type Expression,
  type RelocationFunction,
  type RoundingMode,
  type BinaryOperator,
  type UnaryOperator,
  createProgram,
  createLabel,
  createInstruction,
  createDirective,
  createComment,
  createEmptyLine,
  createRegisterOperand,
  createImmediateOperand,
  createLabelOperand,
  createMemoryOperand,
  createRelocOperand,
  createCSROperand,
  createRoundingModeOperand,
  createIntegerLiteral,
  createSymbolReference,
  createBinaryExpression,
  createUnaryExpression,
} from './AST';
import { isDirective } from './Directives';
import { IntegerRegisterABI, FPRegisterABI } from '../../riscv/isa/registers';

/**
 * Error thrown during parsing.
 */
export class ParserError extends Error {
  constructor(
    message: string,
    public location: SourceLocation
  ) {
    super(`Parser error at ${location.line}:${location.column}: ${message}`);
    this.name = 'ParserError';
  }
}

/**
 * Parser for RISC-V assembly language.
 */
export class Parser {
  private tokens: Token[] = [];
  private pos: number = 0;

  /**
   * Parse a token stream into an AST.
   */
  parse(tokens: Token[]): Program {
    this.tokens = tokens;
    this.pos = 0;

    const statements: Statement[] = [];
    const startLocation = this.peek().location;

    while (!this.isAtEnd()) {
      const stmt = this.parseStatement();
      if (stmt) {
        statements.push(stmt);
      }
    }

    const endLocation = this.tokens[this.tokens.length - 1]?.location ?? startLocation;
    return createProgram(statements, mergeLocations(startLocation, endLocation));
  }

  private parseStatement(): Statement | null {
    // Skip empty lines and comments
    while (this.check(TokenType.NEWLINE)) {
      const loc = this.advance().location;
      // We could emit EmptyLine nodes, but for simplicity we skip them
    }

    if (this.isAtEnd()) {
      return null;
    }

    // Comment
    if (this.check(TokenType.COMMENT)) {
      const token = this.advance();
      this.skipNewline();
      return createComment(token.value, token.location);
    }

    // Directive
    if (this.check(TokenType.DIRECTIVE)) {
      return this.parseDirective();
    }

    // Label or instruction
    if (this.check(TokenType.IDENTIFIER)) {
      return this.parseLabelOrInstruction();
    }

    // Unexpected token - try to recover
    const token = this.advance();
    throw new ParserError(`Unexpected token: ${token.type}`, token.location);
  }

  private parseLabelOrInstruction(): Statement {
    const identifier = this.advance();

    // Check if it's a label (followed by :)
    if (this.check(TokenType.COLON)) {
      this.advance(); // consume :
      const label = createLabel(identifier.value, identifier.location);
      this.skipNewline();
      return label;
    }

    // Otherwise it's an instruction
    return this.parseInstruction(identifier);
  }

  private parseInstruction(mnemonicToken: Token): Instruction {
    const mnemonic = mnemonicToken.value.toLowerCase();
    const operands: Operand[] = [];
    const startLocation = mnemonicToken.location;

    // Parse operands (comma-separated)
    if (!this.check(TokenType.NEWLINE) && !this.check(TokenType.COMMENT) && !this.isAtEnd()) {
      operands.push(this.parseOperand());

      while (this.check(TokenType.COMMA)) {
        this.advance(); // consume comma
        operands.push(this.parseOperand());
      }
    }

    // Skip trailing comment and newline
    if (this.check(TokenType.COMMENT)) {
      this.advance();
    }
    this.skipNewline();

    const endLocation = operands.length > 0
      ? operands[operands.length - 1]!.location
      : startLocation;

    return createInstruction(mnemonic, operands, mergeLocations(startLocation, endLocation));
  }

  private parseOperand(): Operand {
    // Relocation function: %hi(symbol), %lo(symbol), etc.
    if (this.check(TokenType.PERCENT)) {
      return this.parseRelocOperand();
    }

    // Memory operand: offset(base) or symbol(base)
    // This could be: 8(x1), symbol(x1), %lo(sym)(x1)
    if (this.checkMemoryOperand()) {
      return this.parseMemoryOperand();
    }

    // Register operand
    if (this.check(TokenType.IDENTIFIER)) {
      const name = this.peek().value.toLowerCase();
      if (isIntegerRegister(name) || isFPRegister(name) || isVectorRegister(name)) {
        return this.parseRegisterOperand();
      }
    }

    // Immediate or label
    if (this.check(TokenType.INTEGER) || this.check(TokenType.MINUS)) {
      return this.parseImmediateOperand();
    }

    // Could be a label reference or CSR name
    if (this.check(TokenType.IDENTIFIER)) {
      const token = this.advance();
      const name = token.value;

      // Check if followed by ( - then it's a memory operand base
      if (this.check(TokenType.LPAREN)) {
        // It's offset(base) where offset is a symbol
        this.advance(); // consume (
        const base = this.parseRegisterOperand();
        this.expect(TokenType.RPAREN, 'Expected )');
        const offsetExpr = createSymbolReference(name, token.location);
        return createMemoryOperand(offsetExpr, base, mergeLocations(token.location, this.previous().location));
      }

      // Check if it's a rounding mode
      const lower = name.toLowerCase();
      if (['rne', 'rtz', 'rdn', 'rup', 'rmm', 'dyn'].includes(lower)) {
        return createRoundingModeOperand(lower as RoundingMode, token.location);
      }

      // Otherwise it's a label reference
      return createLabelOperand(name, token.location);
    }

    throw new ParserError(`Expected operand`, this.peek().location);
  }

  private parseRegisterOperand(): RegisterOperand {
    const token = this.advance();
    const name = token.value.toLowerCase();

    if (isIntegerRegister(name)) {
      const index = this.getIntegerRegisterIndex(name);
      return createRegisterOperand(name, 'integer', index, token.location);
    }

    if (isFPRegister(name)) {
      const index = this.getFPRegisterIndex(name);
      return createRegisterOperand(name, 'fp', index, token.location);
    }

    if (isVectorRegister(name)) {
      const index = this.getVectorRegisterIndex(name);
      return createRegisterOperand(name, 'vector', index, token.location);
    }

    throw new ParserError(`Invalid register: ${name}`, token.location);
  }

  private parseImmediateOperand(): ImmediateOperand {
    const expr = this.parseExpression();
    // Evaluate constant expression
    const value = this.evaluateConstantExpression(expr);
    return createImmediateOperand(value, expr.location);
  }

  private parseMemoryOperand(): MemoryOperand {
    const startLocation = this.peek().location;

    // Parse offset (could be immediate, symbol, or relocation)
    let offset: Expression;

    if (this.check(TokenType.PERCENT)) {
      // Relocation as offset: %lo(symbol)(base)
      const reloc = this.parseRelocOperand();
      // Convert reloc to expression - for now just use 0 as placeholder
      offset = createIntegerLiteral(0n, reloc.location);
    } else if (this.check(TokenType.INTEGER) || this.check(TokenType.MINUS)) {
      offset = this.parseExpression();
    } else if (this.check(TokenType.IDENTIFIER)) {
      const token = this.advance();
      offset = createSymbolReference(token.value, token.location);
    } else if (this.check(TokenType.LPAREN)) {
      // Offset of 0: (base)
      offset = createIntegerLiteral(0n, this.peek().location);
    } else {
      throw new ParserError('Expected memory offset', this.peek().location);
    }

    // Parse (base)
    this.expect(TokenType.LPAREN, 'Expected ( in memory operand');
    const base = this.parseRegisterOperand();
    const endToken = this.expect(TokenType.RPAREN, 'Expected ) in memory operand');

    return createMemoryOperand(offset, base, mergeLocations(startLocation, endToken.location));
  }

  private parseRelocOperand(): RelocOperand {
    const startToken = this.expect(TokenType.PERCENT, 'Expected %');
    const funcToken = this.expect(TokenType.IDENTIFIER, 'Expected relocation function');
    const funcName = funcToken.value.toLowerCase();

    // Validate relocation function
    const validFuncs: RelocationFunction[] = [
      'hi', 'lo', 'pcrel_hi', 'pcrel_lo', 'tprel_hi', 'tprel_lo',
      'tprel_add', 'got_pcrel_hi', 'call', 'call_plt',
    ];

    if (!validFuncs.includes(funcName as RelocationFunction)) {
      throw new ParserError(`Invalid relocation function: ${funcName}`, funcToken.location);
    }

    this.expect(TokenType.LPAREN, 'Expected (');
    const symbolToken = this.expect(TokenType.IDENTIFIER, 'Expected symbol name');
    let symbol = symbolToken.value;
    let addend = 0n;

    // Check for addend: %hi(symbol + offset)
    if (this.check(TokenType.PLUS)) {
      this.advance();
      const offsetToken = this.expect(TokenType.INTEGER, 'Expected offset');
      addend = this.parseIntegerValue(offsetToken.value);
    } else if (this.check(TokenType.MINUS)) {
      this.advance();
      const offsetToken = this.expect(TokenType.INTEGER, 'Expected offset');
      addend = -this.parseIntegerValue(offsetToken.value);
    }

    const endToken = this.expect(TokenType.RPAREN, 'Expected )');

    return createRelocOperand(
      funcName as RelocationFunction,
      symbol,
      addend,
      mergeLocations(startToken.location, endToken.location)
    );
  }

  private parseDirective(): Directive {
    const directiveToken = this.advance();
    const name = directiveToken.value.toLowerCase();
    const args: DirectiveArg[] = [];
    const startLocation = directiveToken.location;

    // Parse directive arguments based on directive type
    if (!this.check(TokenType.NEWLINE) && !this.check(TokenType.COMMENT) && !this.isAtEnd()) {
      args.push(this.parseDirectiveArg());

      while (this.check(TokenType.COMMA)) {
        this.advance(); // consume comma
        args.push(this.parseDirectiveArg());
      }
    }

    // Skip trailing comment and newline
    if (this.check(TokenType.COMMENT)) {
      this.advance();
    }
    this.skipNewline();

    const endLocation = args.length > 0
      ? args[args.length - 1]!.location
      : startLocation;

    return createDirective(name, args, mergeLocations(startLocation, endLocation));
  }

  private parseDirectiveArg(): DirectiveArg {
    // String argument
    if (this.check(TokenType.STRING)) {
      const token = this.advance();
      return {
        kind: 'DirectiveArgString',
        value: token.value,
        location: token.location,
      };
    }

    // Integer argument
    if (this.check(TokenType.INTEGER) || this.check(TokenType.MINUS)) {
      const expr = this.parseExpression();
      const value = this.evaluateConstantExpression(expr);
      return {
        kind: 'DirectiveArgInteger',
        value,
        location: expr.location,
      };
    }

    // Identifier argument (symbol, option name, etc.)
    if (this.check(TokenType.IDENTIFIER)) {
      const token = this.advance();
      return {
        kind: 'DirectiveArgIdentifier',
        name: token.value,
        location: token.location,
      };
    }

    // @ followed by identifier (e.g., @function)
    if (this.check(TokenType.AT)) {
      this.advance();
      const token = this.expect(TokenType.IDENTIFIER, 'Expected identifier after @');
      return {
        kind: 'DirectiveArgIdentifier',
        name: '@' + token.value,
        location: token.location,
      };
    }

    throw new ParserError('Expected directive argument', this.peek().location);
  }

  private parseExpression(): Expression {
    return this.parseOrExpression();
  }

  private parseOrExpression(): Expression {
    let left = this.parseXorExpression();

    while (this.check(TokenType.PIPE)) {
      const op = this.advance();
      const right = this.parseXorExpression();
      left = createBinaryExpression('|', left, right, mergeLocations(left.location, right.location));
    }

    return left;
  }

  private parseXorExpression(): Expression {
    let left = this.parseAndExpression();

    while (this.check(TokenType.CARET)) {
      const op = this.advance();
      const right = this.parseAndExpression();
      left = createBinaryExpression('^', left, right, mergeLocations(left.location, right.location));
    }

    return left;
  }

  private parseAndExpression(): Expression {
    let left = this.parseShiftExpression();

    while (this.check(TokenType.AMPERSAND)) {
      const op = this.advance();
      const right = this.parseShiftExpression();
      left = createBinaryExpression('&', left, right, mergeLocations(left.location, right.location));
    }

    return left;
  }

  private parseShiftExpression(): Expression {
    let left = this.parseAddExpression();

    while (this.check(TokenType.SHL) || this.check(TokenType.SHR)) {
      const op = this.advance();
      const right = this.parseAddExpression();
      const operator: BinaryOperator = op.type === TokenType.SHL ? '<<' : '>>';
      left = createBinaryExpression(operator, left, right, mergeLocations(left.location, right.location));
    }

    return left;
  }

  private parseAddExpression(): Expression {
    let left = this.parseMulExpression();

    while (this.check(TokenType.PLUS) || this.check(TokenType.MINUS)) {
      const op = this.advance();
      const right = this.parseMulExpression();
      const operator: BinaryOperator = op.type === TokenType.PLUS ? '+' : '-';
      left = createBinaryExpression(operator, left, right, mergeLocations(left.location, right.location));
    }

    return left;
  }

  private parseMulExpression(): Expression {
    let left = this.parseUnaryExpression();

    while (this.check(TokenType.STAR) || this.check(TokenType.SLASH) || this.check(TokenType.PERCENT)) {
      const op = this.advance();
      const right = this.parseUnaryExpression();
      let operator: BinaryOperator;
      switch (op.type) {
        case TokenType.STAR: operator = '*'; break;
        case TokenType.SLASH: operator = '/'; break;
        case TokenType.PERCENT: operator = '%'; break;
        default: throw new ParserError('Unexpected operator', op.location);
      }
      left = createBinaryExpression(operator, left, right, mergeLocations(left.location, right.location));
    }

    return left;
  }

  private parseUnaryExpression(): Expression {
    if (this.check(TokenType.MINUS)) {
      const op = this.advance();
      const operand = this.parseUnaryExpression();
      return createUnaryExpression('-', operand, mergeLocations(op.location, operand.location));
    }

    if (this.check(TokenType.TILDE)) {
      const op = this.advance();
      const operand = this.parseUnaryExpression();
      return createUnaryExpression('~', operand, mergeLocations(op.location, operand.location));
    }

    if (this.check(TokenType.BANG)) {
      const op = this.advance();
      const operand = this.parseUnaryExpression();
      return createUnaryExpression('!', operand, mergeLocations(op.location, operand.location));
    }

    return this.parsePrimaryExpression();
  }

  private parsePrimaryExpression(): Expression {
    // Integer literal
    if (this.check(TokenType.INTEGER)) {
      const token = this.advance();
      const value = this.parseIntegerValue(token.value);
      return createIntegerLiteral(value, token.location);
    }

    // Character literal (as integer)
    if (this.check(TokenType.CHAR)) {
      const token = this.advance();
      const value = BigInt(token.value.charCodeAt(0));
      return createIntegerLiteral(value, token.location);
    }

    // Parenthesized expression
    if (this.check(TokenType.LPAREN)) {
      this.advance();
      const expr = this.parseExpression();
      this.expect(TokenType.RPAREN, 'Expected )');
      return expr;
    }

    // Symbol reference
    if (this.check(TokenType.IDENTIFIER)) {
      const token = this.advance();
      return createSymbolReference(token.value, token.location);
    }

    // Current location (.)
    if (this.check(TokenType.DOT)) {
      const token = this.advance();
      return createSymbolReference('.', token.location);
    }

    throw new ParserError('Expected expression', this.peek().location);
  }

  // ============================================================================
  // Helper Methods
  // ============================================================================

  private checkMemoryOperand(): boolean {
    // Look ahead to see if we have offset(base) pattern
    const pos = this.pos;
    try {
      // Skip potential offset (integer or identifier)
      if (this.check(TokenType.INTEGER) || this.check(TokenType.MINUS)) {
        // Could be immediate followed by (
        let i = this.pos;
        if (this.tokens[i]?.type === TokenType.MINUS) i++;
        if (this.tokens[i]?.type === TokenType.INTEGER) i++;
        return this.tokens[i]?.type === TokenType.LPAREN;
      }
      if (this.check(TokenType.IDENTIFIER)) {
        // Identifier followed by ( could be memory operand
        return this.tokens[this.pos + 1]?.type === TokenType.LPAREN;
      }
      if (this.check(TokenType.LPAREN)) {
        // (base) with implicit 0 offset
        return true;
      }
      return false;
    } finally {
      this.pos = pos;
    }
  }

  private parseIntegerValue(str: string): bigint {
    const s = str.replace(/_/g, '').toLowerCase();

    if (s.startsWith('0x')) {
      return BigInt(s);
    }
    if (s.startsWith('0b')) {
      return BigInt(s);
    }
    if (s.startsWith('0o')) {
      return BigInt(s);
    }
    if (s.startsWith('-0x')) {
      return -BigInt('0x' + s.slice(3));
    }
    if (s.startsWith('-0b')) {
      return -BigInt('0b' + s.slice(3));
    }
    if (s.startsWith('-0o')) {
      return -BigInt('0o' + s.slice(3));
    }
    return BigInt(s);
  }

  private evaluateConstantExpression(expr: Expression): bigint {
    switch (expr.kind) {
      case 'IntegerLiteral':
        return expr.value;
      case 'SymbolReference':
        // During parsing, we can't resolve symbols yet
        // Return 0 and let the linker resolve it
        return 0n;
      case 'BinaryExpression': {
        const left = this.evaluateConstantExpression(expr.left);
        const right = this.evaluateConstantExpression(expr.right);
        switch (expr.operator) {
          case '+': return left + right;
          case '-': return left - right;
          case '*': return left * right;
          case '/': return right !== 0n ? left / right : 0n;
          case '%': return right !== 0n ? left % right : 0n;
          case '&': return left & right;
          case '|': return left | right;
          case '^': return left ^ right;
          case '<<': return left << right;
          case '>>': return left >> right;
        }
      }
      case 'UnaryExpression': {
        const operand = this.evaluateConstantExpression(expr.operand);
        switch (expr.operator) {
          case '-': return -operand;
          case '~': return ~operand;
          case '!': return operand === 0n ? 1n : 0n;
        }
      }
      case 'ParenExpression':
        return this.evaluateConstantExpression(expr.expr);
    }
    return 0n;
  }

  private getIntegerRegisterIndex(name: string): number {
    const lower = name.toLowerCase();
    // Numeric form: x0-x31
    if (lower.startsWith('x')) {
      return parseInt(lower.slice(1), 10);
    }
    // ABI name
    const abiMap: Record<string, number> = IntegerRegisterABI as Record<string, number>;
    return abiMap[lower] ?? 0;
  }

  private getFPRegisterIndex(name: string): number {
    const lower = name.toLowerCase();
    // Numeric form: f0-f31
    if (lower.startsWith('f') && /^f\d+$/.test(lower)) {
      return parseInt(lower.slice(1), 10);
    }
    // ABI name
    const abiMap: Record<string, number> = FPRegisterABI as Record<string, number>;
    return abiMap[lower] ?? 0;
  }

  private getVectorRegisterIndex(name: string): number {
    const lower = name.toLowerCase();
    // Numeric form: v0-v31
    if (lower.startsWith('v')) {
      return parseInt(lower.slice(1), 10);
    }
    return 0;
  }

  private check(type: TokenType): boolean {
    if (this.isAtEnd()) return false;
    return this.peek().type === type;
  }

  private advance(): Token {
    if (!this.isAtEnd()) {
      this.pos++;
    }
    return this.previous();
  }

  private expect(type: TokenType, message: string): Token {
    if (this.check(type)) {
      return this.advance();
    }
    throw new ParserError(message, this.peek().location);
  }

  private peek(): Token {
    return this.tokens[this.pos]!;
  }

  private previous(): Token {
    return this.tokens[this.pos - 1]!;
  }

  private isAtEnd(): boolean {
    return this.peek().type === TokenType.EOF;
  }

  private skipNewline(): void {
    while (this.check(TokenType.NEWLINE)) {
      this.advance();
    }
  }
}
