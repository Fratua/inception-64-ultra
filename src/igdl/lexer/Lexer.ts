// ABOUTME: Tokenizer for IGDL (Inception Gate Description Language).
// ABOUTME: Converts source text into a stream of tokens for parsing.

import { Token, TokenType, KEYWORDS } from './Token';

export class LexerError extends Error {
  constructor(
    message: string,
    public line: number,
    public column: number
  ) {
    super(`Lexer error at ${line}:${column}: ${message}`);
    this.name = 'LexerError';
  }
}

export class Lexer {
  private source: string;
  private pos: number = 0;
  private line: number = 1;
  private column: number = 1;
  private tokens: Token[] = [];

  constructor(source: string) {
    this.source = source;
  }

  tokenize(): Token[] {
    this.tokens = [];
    this.pos = 0;
    this.line = 1;
    this.column = 1;

    while (!this.isAtEnd()) {
      this.scanToken();
    }

    this.tokens.push({
      type: TokenType.EOF,
      value: '',
      line: this.line,
      column: this.column,
    });

    return this.tokens;
  }

  private scanToken(): void {
    this.skipWhitespace();
    if (this.isAtEnd()) return;

    const startLine = this.line;
    const startColumn = this.column;
    const char = this.advance();

    // Single-character tokens
    switch (char) {
      case '(': this.addToken(TokenType.LPAREN, char, startLine, startColumn); return;
      case ')': this.addToken(TokenType.RPAREN, char, startLine, startColumn); return;
      case '[': this.addToken(TokenType.LBRACKET, char, startLine, startColumn); return;
      case ']': this.addToken(TokenType.RBRACKET, char, startLine, startColumn); return;
      case '{': this.addToken(TokenType.LBRACE, char, startLine, startColumn); return;
      case '}': this.addToken(TokenType.RBRACE, char, startLine, startColumn); return;
      case ',': this.addToken(TokenType.COMMA, char, startLine, startColumn); return;
      case ';': this.addToken(TokenType.SEMICOLON, char, startLine, startColumn); return;
      case ':': this.addToken(TokenType.COLON, char, startLine, startColumn); return;
      case '?': this.addToken(TokenType.QUESTION, char, startLine, startColumn); return;
      case '.': this.addToken(TokenType.DOT, char, startLine, startColumn); return;
      case '@': this.addToken(TokenType.AT, char, startLine, startColumn); return;
      case '#': this.addToken(TokenType.HASH, char, startLine, startColumn); return;
      case '*': this.addToken(TokenType.STAR, char, startLine, startColumn); return;
      case '%': this.addToken(TokenType.PERCENT, char, startLine, startColumn); return;
      case '^': this.addToken(TokenType.CARET, char, startLine, startColumn); return;
      case '~': this.addToken(TokenType.TILDE, char, startLine, startColumn); return;
    }

    // Two-character tokens
    if (char === '+') {
      if (this.match(':')) {
        this.addToken(TokenType.PLUS_COLON, '+:', startLine, startColumn);
      } else {
        this.addToken(TokenType.PLUS, char, startLine, startColumn);
      }
      return;
    }

    if (char === '-') {
      if (this.match(':')) {
        this.addToken(TokenType.MINUS_COLON, '-:', startLine, startColumn);
      } else {
        this.addToken(TokenType.MINUS, char, startLine, startColumn);
      }
      return;
    }

    if (char === '&') {
      if (this.match('&')) {
        this.addToken(TokenType.LAND, '&&', startLine, startColumn);
      } else {
        this.addToken(TokenType.AMPERSAND, char, startLine, startColumn);
      }
      return;
    }

    if (char === '|') {
      if (this.match('|')) {
        this.addToken(TokenType.LOR, '||', startLine, startColumn);
      } else {
        this.addToken(TokenType.PIPE, char, startLine, startColumn);
      }
      return;
    }

    if (char === '<') {
      if (this.match('<')) {
        this.addToken(TokenType.SHL, '<<', startLine, startColumn);
      } else if (this.match('=')) {
        this.addToken(TokenType.LE, '<=', startLine, startColumn);
      } else {
        this.addToken(TokenType.LT, char, startLine, startColumn);
      }
      return;
    }

    if (char === '>') {
      if (this.match('>')) {
        if (this.match('>')) {
          this.addToken(TokenType.ASHR, '>>>', startLine, startColumn);
        } else {
          this.addToken(TokenType.SHR, '>>', startLine, startColumn);
        }
      } else if (this.match('=')) {
        this.addToken(TokenType.GE, '>=', startLine, startColumn);
      } else {
        this.addToken(TokenType.GT, char, startLine, startColumn);
      }
      return;
    }

    if (char === '=') {
      if (this.match('=')) {
        this.addToken(TokenType.EQ, '==', startLine, startColumn);
      } else {
        // Single = used in assignments
        this.addToken(TokenType.ASSIGN, char, startLine, startColumn);
      }
      return;
    }

    if (char === '!') {
      if (this.match('=')) {
        this.addToken(TokenType.NE, '!=', startLine, startColumn);
      } else {
        this.addToken(TokenType.BANG, char, startLine, startColumn);
      }
      return;
    }

    // Comments
    if (char === '/') {
      if (this.match('/')) {
        this.skipLineComment();
        return;
      } else if (this.match('*')) {
        this.skipBlockComment();
        return;
      } else {
        this.addToken(TokenType.SLASH, char, startLine, startColumn);
        return;
      }
    }

    // Numbers (including sized literals like 64'b0)
    if (this.isDigit(char)) {
      this.scanNumber(char, startLine, startColumn);
      return;
    }

    // Identifiers and keywords
    if (this.isAlpha(char) || char === '_' || char === '$') {
      this.scanIdentifier(char, startLine, startColumn);
      return;
    }

    // String literals
    if (char === '"') {
      this.scanString(startLine, startColumn);
      return;
    }

    // Verilog compiler directives and macro references
    if (char === '`') {
      // Check if this is a directive that should be skipped
      const directiveKeywords = ['define', 'include', 'ifdef', 'ifndef', 'else', 'endif', 'undef', 'timescale'];
      let directiveWord = '';
      let peekPos = 0;

      while (this.isAlpha(this.peekAt(peekPos))) {
        directiveWord += this.peekAt(peekPos);
        peekPos++;
      }

      if (directiveKeywords.includes(directiveWord.toLowerCase())) {
        // Skip directive to end of line
        this.skipLineComment();
        return;
      }

      // Otherwise, this is a macro reference like `FMT_I - treat as identifier
      // Scan the macro name
      let macroName = '';
      while (this.isAlphaNumeric(this.peek()) || this.peek() === '_') {
        macroName += this.advance();
      }

      if (macroName.length > 0) {
        // Emit as identifier (we'll substitute macro values during elaboration if needed)
        this.addToken(TokenType.IDENTIFIER, macroName, startLine, startColumn);
        return;
      }

      // Lone backtick - skip it
      return;
    }

    throw new LexerError(`Unexpected character '${char}'`, startLine, startColumn);
  }

  private scanNumber(firstChar: string, startLine: number, startColumn: number): void {
    let value = firstChar;

    // Collect digits
    while (this.isDigit(this.peek())) {
      value += this.advance();
    }

    // Check for sized literal (e.g., 64'b, 8'h)
    if (this.peek() === "'") {
      value += this.advance(); // consume '
      const base = this.advance().toLowerCase();
      value += base;

      if (base === 'b' || base === 'd' || base === 'h' || base === 'o') {
        while (this.isHexDigit(this.peek()) || this.peek() === '_' || this.peek() === 'x' || this.peek() === 'z') {
          value += this.advance();
        }
      }
    }

    this.addToken(TokenType.NUMBER, value, startLine, startColumn);
  }

  private scanIdentifier(firstChar: string, startLine: number, startColumn: number): void {
    let value = firstChar;

    while (this.isAlphaNumeric(this.peek()) || this.peek() === '_' || this.peek() === '$') {
      value += this.advance();
    }

    // Check if it's a keyword
    const keywordType = KEYWORDS[value.toLowerCase()];
    if (keywordType) {
      this.addToken(keywordType, value, startLine, startColumn);
    } else {
      this.addToken(TokenType.IDENTIFIER, value, startLine, startColumn);
    }
  }

  private scanString(startLine: number, startColumn: number): void {
    let value = '';

    while (this.peek() !== '"' && !this.isAtEnd()) {
      if (this.peek() === '\n') {
        this.line++;
        this.column = 1;
      }
      if (this.peek() === '\\') {
        this.advance();
        if (!this.isAtEnd()) {
          value += this.advance();
        }
      } else {
        value += this.advance();
      }
    }

    if (this.isAtEnd()) {
      throw new LexerError('Unterminated string', startLine, startColumn);
    }

    this.advance(); // consume closing "
    this.addToken(TokenType.STRING, value, startLine, startColumn);
  }

  private skipWhitespace(): void {
    while (!this.isAtEnd()) {
      const char = this.peek();
      if (char === ' ' || char === '\t' || char === '\r') {
        this.advance();
      } else if (char === '\n') {
        this.advance();
        this.line++;
        this.column = 1;
      } else {
        break;
      }
    }
  }

  private skipLineComment(): void {
    while (this.peek() !== '\n' && !this.isAtEnd()) {
      this.advance();
    }
  }

  private skipBlockComment(): void {
    const startLine = this.line;
    const startColumn = this.column;

    while (!this.isAtEnd()) {
      if (this.peek() === '*' && this.peekNext() === '/') {
        this.advance();
        this.advance();
        return;
      }
      if (this.peek() === '\n') {
        this.line++;
        this.column = 1;
      }
      this.advance();
    }

    throw new LexerError('Unterminated block comment', startLine, startColumn);
  }

  private addToken(type: TokenType, value: string, line: number, column: number): void {
    this.tokens.push({ type, value, line, column });
  }

  private advance(): string {
    const char = this.source[this.pos]!;
    this.pos++;
    this.column++;
    return char;
  }

  private peek(): string {
    if (this.isAtEnd()) return '\0';
    return this.source[this.pos]!;
  }

  private peekNext(): string {
    if (this.pos + 1 >= this.source.length) return '\0';
    return this.source[this.pos + 1]!;
  }

  private peekAt(offset: number): string {
    if (this.pos + offset >= this.source.length) return '\0';
    return this.source[this.pos + offset]!;
  }

  private match(expected: string): boolean {
    if (this.isAtEnd()) return false;
    if (this.source[this.pos] !== expected) return false;
    this.pos++;
    this.column++;
    return true;
  }

  private isAtEnd(): boolean {
    return this.pos >= this.source.length;
  }

  private isDigit(char: string): boolean {
    return char >= '0' && char <= '9';
  }

  private isHexDigit(char: string): boolean {
    return this.isDigit(char) || (char >= 'a' && char <= 'f') || (char >= 'A' && char <= 'F');
  }

  private isAlpha(char: string): boolean {
    return (char >= 'a' && char <= 'z') || (char >= 'A' && char <= 'Z');
  }

  private isAlphaNumeric(char: string): boolean {
    return this.isAlpha(char) || this.isDigit(char);
  }
}
