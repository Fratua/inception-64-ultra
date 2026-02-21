// ABOUTME: Unit tests for IGDL lexer tokenization.
// ABOUTME: Validates token generation from source text.

import { describe, it, expect } from 'vitest';
import { Lexer, LexerError } from '../../igdl/lexer/Lexer';
import { TokenType } from '../../igdl/lexer/Token';

describe('Lexer', () => {
  describe('Keywords', () => {
    it('should tokenize module keyword', () => {
      const lexer = new Lexer('module');
      const tokens = lexer.tokenize();

      expect(tokens.length).toBe(2); // MODULE + EOF
      expect(tokens[0]!.type).toBe(TokenType.MODULE);
      expect(tokens[0]!.value).toBe('module');
    });

    it('should tokenize all keywords', () => {
      const source = 'module endmodule input output wire assign generate endgenerate for begin end';
      const lexer = new Lexer(source);
      const tokens = lexer.tokenize();

      expect(tokens[0]!.type).toBe(TokenType.MODULE);
      expect(tokens[1]!.type).toBe(TokenType.ENDMODULE);
      expect(tokens[2]!.type).toBe(TokenType.INPUT);
      expect(tokens[3]!.type).toBe(TokenType.OUTPUT);
      expect(tokens[4]!.type).toBe(TokenType.WIRE);
      expect(tokens[5]!.type).toBe(TokenType.ASSIGN);
      expect(tokens[6]!.type).toBe(TokenType.GENERATE);
      expect(tokens[7]!.type).toBe(TokenType.ENDGENERATE);
      expect(tokens[8]!.type).toBe(TokenType.FOR);
      expect(tokens[9]!.type).toBe(TokenType.BEGIN);
      expect(tokens[10]!.type).toBe(TokenType.END);
    });
  });

  describe('Identifiers', () => {
    it('should tokenize simple identifiers', () => {
      const lexer = new Lexer('foo bar_baz');
      const tokens = lexer.tokenize();

      expect(tokens[0]!.type).toBe(TokenType.IDENTIFIER);
      expect(tokens[0]!.value).toBe('foo');
      expect(tokens[1]!.type).toBe(TokenType.IDENTIFIER);
      expect(tokens[1]!.value).toBe('bar_baz');
    });

    it('should tokenize identifiers with numbers', () => {
      const lexer = new Lexer('a1 b2c3');
      const tokens = lexer.tokenize();

      expect(tokens[0]!.type).toBe(TokenType.IDENTIFIER);
      expect(tokens[0]!.value).toBe('a1');
      expect(tokens[1]!.type).toBe(TokenType.IDENTIFIER);
      expect(tokens[1]!.value).toBe('b2c3');
    });

    it('should tokenize identifiers starting with underscore', () => {
      const lexer = new Lexer('_private __internal');
      const tokens = lexer.tokenize();

      expect(tokens[0]!.type).toBe(TokenType.IDENTIFIER);
      expect(tokens[0]!.value).toBe('_private');
      expect(tokens[1]!.type).toBe(TokenType.IDENTIFIER);
      expect(tokens[1]!.value).toBe('__internal');
    });
  });

  describe('Numbers', () => {
    it('should tokenize decimal numbers', () => {
      const lexer = new Lexer('42 123 0');
      const tokens = lexer.tokenize();

      expect(tokens[0]!.type).toBe(TokenType.NUMBER);
      expect(tokens[0]!.value).toBe('42');
      expect(tokens[1]!.type).toBe(TokenType.NUMBER);
      expect(tokens[1]!.value).toBe('123');
      expect(tokens[2]!.type).toBe(TokenType.NUMBER);
      expect(tokens[2]!.value).toBe('0');
    });

    it('should tokenize sized binary literals', () => {
      const lexer = new Lexer("8'b10101010");
      const tokens = lexer.tokenize();

      expect(tokens[0]!.type).toBe(TokenType.NUMBER);
      expect(tokens[0]!.value).toBe("8'b10101010");
    });

    it('should tokenize sized hex literals', () => {
      const lexer = new Lexer("16'hABCD");
      const tokens = lexer.tokenize();

      expect(tokens[0]!.type).toBe(TokenType.NUMBER);
      expect(tokens[0]!.value).toBe("16'hABCD");
    });

    it('should tokenize sized decimal literals', () => {
      const lexer = new Lexer("32'd255");
      const tokens = lexer.tokenize();

      expect(tokens[0]!.type).toBe(TokenType.NUMBER);
      expect(tokens[0]!.value).toBe("32'd255");
    });
  });

  describe('Operators', () => {
    it('should tokenize single-character operators', () => {
      const lexer = new Lexer('+ - * / %');
      const tokens = lexer.tokenize();

      expect(tokens[0]!.type).toBe(TokenType.PLUS);
      expect(tokens[1]!.type).toBe(TokenType.MINUS);
      expect(tokens[2]!.type).toBe(TokenType.STAR);
      expect(tokens[3]!.type).toBe(TokenType.SLASH);
      expect(tokens[4]!.type).toBe(TokenType.PERCENT);
    });

    it('should tokenize bitwise operators', () => {
      const lexer = new Lexer('& | ^ ~');
      const tokens = lexer.tokenize();

      expect(tokens[0]!.type).toBe(TokenType.AMPERSAND);
      expect(tokens[1]!.type).toBe(TokenType.PIPE);
      expect(tokens[2]!.type).toBe(TokenType.CARET);
      expect(tokens[3]!.type).toBe(TokenType.TILDE);
    });

    it('should tokenize comparison operators', () => {
      const lexer = new Lexer('< > <= >= == !=');
      const tokens = lexer.tokenize();

      expect(tokens[0]!.type).toBe(TokenType.LT);
      expect(tokens[1]!.type).toBe(TokenType.GT);
      expect(tokens[2]!.type).toBe(TokenType.LE);
      expect(tokens[3]!.type).toBe(TokenType.GE);
      expect(tokens[4]!.type).toBe(TokenType.EQ);
      expect(tokens[5]!.type).toBe(TokenType.NE);
    });

    it('should tokenize logical operators', () => {
      const lexer = new Lexer('&& ||');
      const tokens = lexer.tokenize();

      expect(tokens[0]!.type).toBe(TokenType.LAND);
      expect(tokens[1]!.type).toBe(TokenType.LOR);
    });
  });

  describe('Delimiters', () => {
    it('should tokenize brackets and braces', () => {
      const lexer = new Lexer('( ) [ ] { }');
      const tokens = lexer.tokenize();

      expect(tokens[0]!.type).toBe(TokenType.LPAREN);
      expect(tokens[1]!.type).toBe(TokenType.RPAREN);
      expect(tokens[2]!.type).toBe(TokenType.LBRACKET);
      expect(tokens[3]!.type).toBe(TokenType.RBRACKET);
      expect(tokens[4]!.type).toBe(TokenType.LBRACE);
      expect(tokens[5]!.type).toBe(TokenType.RBRACE);
    });

    it('should tokenize punctuation', () => {
      const lexer = new Lexer(', ; : .');
      const tokens = lexer.tokenize();

      expect(tokens[0]!.type).toBe(TokenType.COMMA);
      expect(tokens[1]!.type).toBe(TokenType.SEMICOLON);
      expect(tokens[2]!.type).toBe(TokenType.COLON);
      expect(tokens[3]!.type).toBe(TokenType.DOT);
    });
  });

  describe('Comments', () => {
    it('should skip line comments', () => {
      const lexer = new Lexer('a // comment\nb');
      const tokens = lexer.tokenize();

      expect(tokens.length).toBe(3); // a, b, EOF
      expect(tokens[0]!.value).toBe('a');
      expect(tokens[1]!.value).toBe('b');
    });

    it('should skip block comments', () => {
      const lexer = new Lexer('a /* comment */ b');
      const tokens = lexer.tokenize();

      expect(tokens.length).toBe(3); // a, b, EOF
      expect(tokens[0]!.value).toBe('a');
      expect(tokens[1]!.value).toBe('b');
    });

    it('should handle multi-line block comments', () => {
      const lexer = new Lexer('a /* multi\nline\ncomment */ b');
      const tokens = lexer.tokenize();

      expect(tokens.length).toBe(3);
      expect(tokens[0]!.value).toBe('a');
      expect(tokens[1]!.value).toBe('b');
    });
  });

  describe('Complex expressions', () => {
    it('should tokenize wire declaration', () => {
      const lexer = new Lexer('wire [7:0] data;');
      const tokens = lexer.tokenize();

      expect(tokens[0]!.type).toBe(TokenType.WIRE);
      expect(tokens[1]!.type).toBe(TokenType.LBRACKET);
      expect(tokens[2]!.type).toBe(TokenType.NUMBER);
      expect(tokens[2]!.value).toBe('7');
      expect(tokens[3]!.type).toBe(TokenType.COLON);
      expect(tokens[4]!.type).toBe(TokenType.NUMBER);
      expect(tokens[4]!.value).toBe('0');
      expect(tokens[5]!.type).toBe(TokenType.RBRACKET);
      expect(tokens[6]!.type).toBe(TokenType.IDENTIFIER);
      expect(tokens[6]!.value).toBe('data');
      expect(tokens[7]!.type).toBe(TokenType.SEMICOLON);
    });

    it('should tokenize assignment', () => {
      const lexer = new Lexer('assign y = a ^ b;');
      const tokens = lexer.tokenize();

      expect(tokens[0]!.type).toBe(TokenType.ASSIGN);
      expect(tokens[1]!.type).toBe(TokenType.IDENTIFIER);
      expect(tokens[2]!.type).toBe(TokenType.ASSIGN);
      expect(tokens[3]!.type).toBe(TokenType.IDENTIFIER);
      expect(tokens[4]!.type).toBe(TokenType.CARET);
      expect(tokens[5]!.type).toBe(TokenType.IDENTIFIER);
      expect(tokens[6]!.type).toBe(TokenType.SEMICOLON);
    });
  });

  describe('Line/column tracking', () => {
    it('should track line numbers', () => {
      const lexer = new Lexer('a\nb\nc');
      const tokens = lexer.tokenize();

      expect(tokens[0]!.line).toBe(1);
      expect(tokens[1]!.line).toBe(2);
      expect(tokens[2]!.line).toBe(3);
    });

    it('should track column numbers', () => {
      const lexer = new Lexer('ab cd');
      const tokens = lexer.tokenize();

      expect(tokens[0]!.column).toBe(1);
      expect(tokens[1]!.column).toBe(4);
    });
  });

  describe('Error handling', () => {
    it('should throw on unexpected character', () => {
      // $ is valid as identifier start in our lexer
      // Backtick is now valid for macro references
      // Use a truly invalid character like \x01
      const lexer = new Lexer('a \x01 b');
      expect(() => lexer.tokenize()).toThrow(LexerError);
    });

    it('should throw on unterminated block comment', () => {
      const lexer = new Lexer('a /* unterminated');
      expect(() => lexer.tokenize()).toThrow(LexerError);
    });
  });
});
