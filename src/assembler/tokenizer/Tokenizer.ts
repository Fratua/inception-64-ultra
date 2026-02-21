// ABOUTME: Tokenizer (lexer) for RISC-V assembly language.
// ABOUTME: Converts source text into a stream of tokens for parsing.

import { Token, TokenType } from './Token';
import { createLocation, type SourceLocation } from './SourceLocation';

/**
 * Error thrown during tokenization.
 */
export class TokenizerError extends Error {
  constructor(
    message: string,
    public location: SourceLocation
  ) {
    super(`Tokenizer error at ${location.line}:${location.column}: ${message}`);
    this.name = 'TokenizerError';
  }
}

/**
 * Tokenizer for RISC-V assembly language.
 */
export class Tokenizer {
  private source: string;
  private filename: string;
  private pos: number = 0;
  private line: number = 1;
  private column: number = 1;
  private lineStart: number = 0;
  private tokens: Token[] = [];

  constructor(source: string, filename: string = '<input>') {
    this.source = source;
    this.filename = filename;
  }

  /**
   * Tokenize the entire source.
   */
  tokenize(): Token[] {
    this.tokens = [];
    this.pos = 0;
    this.line = 1;
    this.column = 1;
    this.lineStart = 0;

    while (!this.isAtEnd()) {
      this.scanToken();
    }

    this.addToken(TokenType.EOF, '', this.createCurrentLocation(0));
    return this.tokens;
  }

  private scanToken(): void {
    this.skipWhitespace();
    if (this.isAtEnd()) return;

    const startPos = this.pos;
    const startLine = this.line;
    const startColumn = this.column;
    const char = this.advance();

    // Comment
    if (char === '#') {
      this.scanComment(startPos, startLine, startColumn);
      return;
    }

    // C-style comments
    if (char === '/' && this.peek() === '/') {
      this.advance(); // consume second /
      this.scanComment(startPos, startLine, startColumn);
      return;
    }

    if (char === '/' && this.peek() === '*') {
      this.advance(); // consume *
      this.skipBlockComment();
      return;
    }

    // Newline
    if (char === '\n') {
      this.addToken(
        TokenType.NEWLINE,
        '\n',
        createLocation(startLine, startColumn, startPos, 1)
      );
      this.line++;
      this.column = 1;
      this.lineStart = this.pos;
      return;
    }

    // Carriage return (handle Windows line endings)
    if (char === '\r') {
      if (this.peek() === '\n') {
        this.advance();
      }
      this.addToken(
        TokenType.NEWLINE,
        '\n',
        createLocation(startLine, startColumn, startPos, this.pos - startPos)
      );
      this.line++;
      this.column = 1;
      this.lineStart = this.pos;
      return;
    }

    // Single-character tokens
    switch (char) {
      case ':':
        this.addToken(TokenType.COLON, char, createLocation(startLine, startColumn, startPos, 1));
        return;
      case ',':
        this.addToken(TokenType.COMMA, char, createLocation(startLine, startColumn, startPos, 1));
        return;
      case '(':
        this.addToken(TokenType.LPAREN, char, createLocation(startLine, startColumn, startPos, 1));
        return;
      case ')':
        this.addToken(TokenType.RPAREN, char, createLocation(startLine, startColumn, startPos, 1));
        return;
      case '[':
        this.addToken(TokenType.LBRACKET, char, createLocation(startLine, startColumn, startPos, 1));
        return;
      case ']':
        this.addToken(TokenType.RBRACKET, char, createLocation(startLine, startColumn, startPos, 1));
        return;
      case '+':
        this.addToken(TokenType.PLUS, char, createLocation(startLine, startColumn, startPos, 1));
        return;
      case '-':
        this.addToken(TokenType.MINUS, char, createLocation(startLine, startColumn, startPos, 1));
        return;
      case '*':
        this.addToken(TokenType.STAR, char, createLocation(startLine, startColumn, startPos, 1));
        return;
      case '/':
        this.addToken(TokenType.SLASH, char, createLocation(startLine, startColumn, startPos, 1));
        return;
      case '%':
        this.addToken(TokenType.PERCENT, char, createLocation(startLine, startColumn, startPos, 1));
        return;
      case '@':
        this.addToken(TokenType.AT, char, createLocation(startLine, startColumn, startPos, 1));
        return;
      case '&':
        this.addToken(TokenType.AMPERSAND, char, createLocation(startLine, startColumn, startPos, 1));
        return;
      case '|':
        this.addToken(TokenType.PIPE, char, createLocation(startLine, startColumn, startPos, 1));
        return;
      case '^':
        this.addToken(TokenType.CARET, char, createLocation(startLine, startColumn, startPos, 1));
        return;
      case '~':
        this.addToken(TokenType.TILDE, char, createLocation(startLine, startColumn, startPos, 1));
        return;
      case '!':
        this.addToken(TokenType.BANG, char, createLocation(startLine, startColumn, startPos, 1));
        return;
      case '=':
        this.addToken(TokenType.EQUALS, char, createLocation(startLine, startColumn, startPos, 1));
        return;
    }

    // Two-character tokens
    if (char === '<') {
      if (this.match('<')) {
        this.addToken(TokenType.SHL, '<<', createLocation(startLine, startColumn, startPos, 2));
      } else {
        this.addToken(TokenType.LT, char, createLocation(startLine, startColumn, startPos, 1));
      }
      return;
    }

    if (char === '>') {
      if (this.match('>')) {
        this.addToken(TokenType.SHR, '>>', createLocation(startLine, startColumn, startPos, 2));
      } else {
        this.addToken(TokenType.GT, char, createLocation(startLine, startColumn, startPos, 1));
      }
      return;
    }

    // Directive (starts with .)
    if (char === '.') {
      if (this.isAlpha(this.peek())) {
        this.scanDirective(startPos, startLine, startColumn);
      } else {
        this.addToken(TokenType.DOT, char, createLocation(startLine, startColumn, startPos, 1));
      }
      return;
    }

    // String literal
    if (char === '"') {
      this.scanString(startPos, startLine, startColumn);
      return;
    }

    // Character literal
    if (char === "'") {
      this.scanChar(startPos, startLine, startColumn);
      return;
    }

    // Number
    if (this.isDigit(char) || (char === '-' && this.isDigit(this.peek()))) {
      this.scanNumber(char, startPos, startLine, startColumn);
      return;
    }

    // Identifier (instruction, register, label)
    if (this.isAlpha(char) || char === '_') {
      this.scanIdentifier(char, startPos, startLine, startColumn);
      return;
    }

    throw new TokenizerError(
      `Unexpected character '${char}'`,
      createLocation(startLine, startColumn, startPos, 1)
    );
  }

  private scanComment(startPos: number, startLine: number, startColumn: number): void {
    const commentStart = this.pos;
    while (!this.isAtEnd() && this.peek() !== '\n' && this.peek() !== '\r') {
      this.advance();
    }
    const value = this.source.slice(commentStart, this.pos);
    this.addToken(
      TokenType.COMMENT,
      value,
      createLocation(startLine, startColumn, startPos, this.pos - startPos)
    );
  }

  private skipBlockComment(): void {
    const startLine = this.line;
    const startColumn = this.column;

    while (!this.isAtEnd()) {
      if (this.peek() === '*' && this.peekNext() === '/') {
        this.advance(); // consume *
        this.advance(); // consume /
        return;
      }
      if (this.peek() === '\n') {
        this.line++;
        this.column = 0;
        this.lineStart = this.pos + 1;
      }
      this.advance();
    }

    throw new TokenizerError(
      'Unterminated block comment',
      createLocation(startLine, startColumn, this.pos, 1)
    );
  }

  private scanDirective(startPos: number, startLine: number, startColumn: number): void {
    while (this.isAlphaNumeric(this.peek()) || this.peek() === '_') {
      this.advance();
    }
    const value = this.source.slice(startPos, this.pos);
    this.addToken(
      TokenType.DIRECTIVE,
      value,
      createLocation(startLine, startColumn, startPos, this.pos - startPos)
    );
  }

  private scanString(startPos: number, startLine: number, startColumn: number): void {
    let value = '';

    while (!this.isAtEnd() && this.peek() !== '"') {
      if (this.peek() === '\n' || this.peek() === '\r') {
        throw new TokenizerError(
          'Unterminated string literal',
          createLocation(startLine, startColumn, startPos, this.pos - startPos)
        );
      }
      if (this.peek() === '\\') {
        this.advance(); // consume backslash
        if (this.isAtEnd()) {
          throw new TokenizerError(
            'Unterminated escape sequence',
            createLocation(startLine, startColumn, startPos, this.pos - startPos)
          );
        }
        const escaped = this.advance();
        switch (escaped) {
          case 'n': value += '\n'; break;
          case 'r': value += '\r'; break;
          case 't': value += '\t'; break;
          case '\\': value += '\\'; break;
          case '"': value += '"'; break;
          case '0': value += '\0'; break;
          case 'x': {
            // Hex escape: \xNN
            const hex = this.source.slice(this.pos, this.pos + 2);
            if (!/^[0-9a-fA-F]{2}$/.test(hex)) {
              throw new TokenizerError(
                'Invalid hex escape sequence',
                createLocation(startLine, startColumn, startPos, this.pos - startPos)
              );
            }
            this.pos += 2;
            this.column += 2;
            value += String.fromCharCode(parseInt(hex, 16));
            break;
          }
          default:
            value += escaped;
        }
      } else {
        value += this.advance();
      }
    }

    if (this.isAtEnd()) {
      throw new TokenizerError(
        'Unterminated string literal',
        createLocation(startLine, startColumn, startPos, this.pos - startPos)
      );
    }

    this.advance(); // consume closing "
    this.addToken(
      TokenType.STRING,
      value,
      createLocation(startLine, startColumn, startPos, this.pos - startPos)
    );
  }

  private scanChar(startPos: number, startLine: number, startColumn: number): void {
    let value: string;

    if (this.isAtEnd()) {
      throw new TokenizerError(
        'Unterminated character literal',
        createLocation(startLine, startColumn, startPos, 1)
      );
    }

    if (this.peek() === '\\') {
      this.advance(); // consume backslash
      if (this.isAtEnd()) {
        throw new TokenizerError(
          'Unterminated escape sequence',
          createLocation(startLine, startColumn, startPos, this.pos - startPos)
        );
      }
      const escaped = this.advance();
      switch (escaped) {
        case 'n': value = '\n'; break;
        case 'r': value = '\r'; break;
        case 't': value = '\t'; break;
        case '\\': value = '\\'; break;
        case "'": value = "'"; break;
        case '0': value = '\0'; break;
        default: value = escaped;
      }
    } else {
      value = this.advance();
    }

    if (this.peek() !== "'") {
      throw new TokenizerError(
        'Unterminated character literal',
        createLocation(startLine, startColumn, startPos, this.pos - startPos)
      );
    }
    this.advance(); // consume closing '

    this.addToken(
      TokenType.CHAR,
      value,
      createLocation(startLine, startColumn, startPos, this.pos - startPos)
    );
  }

  private scanNumber(firstChar: string, startPos: number, startLine: number, startColumn: number): void {
    let value = firstChar;

    // Handle negative sign
    if (firstChar === '-') {
      value += this.advance();
    }

    // Check for hex (0x), binary (0b), or octal (0o) prefix
    if (value === '0' || value === '-0') {
      const prefix = this.peek().toLowerCase();
      if (prefix === 'x' || prefix === 'b' || prefix === 'o') {
        value += this.advance(); // consume prefix letter

        if (prefix === 'x') {
          // Hex
          while (this.isHexDigit(this.peek()) || this.peek() === '_') {
            if (this.peek() !== '_') {
              value += this.advance();
            } else {
              this.advance(); // skip underscore
            }
          }
        } else if (prefix === 'b') {
          // Binary
          while (this.peek() === '0' || this.peek() === '1' || this.peek() === '_') {
            if (this.peek() !== '_') {
              value += this.advance();
            } else {
              this.advance(); // skip underscore
            }
          }
        } else {
          // Octal
          while (this.peek() >= '0' && this.peek() <= '7' || this.peek() === '_') {
            if (this.peek() !== '_') {
              value += this.advance();
            } else {
              this.advance(); // skip underscore
            }
          }
        }

        this.addToken(
          TokenType.INTEGER,
          value,
          createLocation(startLine, startColumn, startPos, this.pos - startPos)
        );
        return;
      }
    }

    // Decimal number
    while (this.isDigit(this.peek()) || this.peek() === '_') {
      if (this.peek() !== '_') {
        value += this.advance();
      } else {
        this.advance(); // skip underscore
      }
    }

    this.addToken(
      TokenType.INTEGER,
      value,
      createLocation(startLine, startColumn, startPos, this.pos - startPos)
    );
  }

  private scanIdentifier(firstChar: string, startPos: number, startLine: number, startColumn: number): void {
    let value = firstChar;

    while (this.isAlphaNumeric(this.peek()) || this.peek() === '_' || this.peek() === '.') {
      value += this.advance();
    }

    this.addToken(
      TokenType.IDENTIFIER,
      value,
      createLocation(startLine, startColumn, startPos, this.pos - startPos)
    );
  }

  private skipWhitespace(): void {
    while (!this.isAtEnd()) {
      const char = this.peek();
      if (char === ' ' || char === '\t') {
        this.advance();
      } else {
        break;
      }
    }
  }

  private addToken(type: TokenType, value: string, location: SourceLocation): void {
    this.tokens.push({ type, value, location });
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

  private createCurrentLocation(length: number): SourceLocation {
    return createLocation(this.line, this.column, this.pos, length);
  }
}
