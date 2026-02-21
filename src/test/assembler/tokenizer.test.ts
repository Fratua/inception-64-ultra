// ABOUTME: Tests for the RISC-V assembler tokenizer.
// ABOUTME: Verifies lexical analysis of assembly source code.

import { describe, it, expect } from 'vitest';
import { Tokenizer, TokenizerError } from '../../assembler/tokenizer/Tokenizer';
import { TokenType } from '../../assembler/tokenizer/Token';

describe('Assembler Tokenizer', () => {
  describe('Basic Tokens', () => {
    it('should tokenize identifiers', () => {
      const tokenizer = new Tokenizer('hello world _test');
      const tokens = tokenizer.tokenize();

      expect(tokens.filter(t => t.type === TokenType.IDENTIFIER)).toHaveLength(3);
      expect(tokens[0]!.value).toBe('hello');
      expect(tokens[1]!.value).toBe('world');
      expect(tokens[2]!.value).toBe('_test');
    });

    it('should tokenize decimal integers as strings', () => {
      const tokenizer = new Tokenizer('42 0 12345');
      const tokens = tokenizer.tokenize();

      const numbers = tokens.filter(t => t.type === TokenType.INTEGER);
      expect(numbers).toHaveLength(3);
      // Tokenizer stores raw string values
      expect(numbers[0]!.value).toBe('42');
      expect(numbers[1]!.value).toBe('0');
      expect(numbers[2]!.value).toBe('12345');
    });

    it('should tokenize hexadecimal integers', () => {
      const tokenizer = new Tokenizer('0x10 0xFF 0xDEADBEEF');
      const tokens = tokenizer.tokenize();

      const numbers = tokens.filter(t => t.type === TokenType.INTEGER);
      expect(numbers).toHaveLength(3);
      expect(numbers[0]!.value).toBe('0x10');
      expect(numbers[1]!.value).toBe('0xFF');
      expect(numbers[2]!.value).toBe('0xDEADBEEF');
    });

    it('should tokenize binary integers', () => {
      const tokenizer = new Tokenizer('0b1010 0b11111111');
      const tokens = tokenizer.tokenize();

      const numbers = tokens.filter(t => t.type === TokenType.INTEGER);
      expect(numbers).toHaveLength(2);
      expect(numbers[0]!.value).toBe('0b1010');
      expect(numbers[1]!.value).toBe('0b11111111');
    });

    it('should tokenize negative numbers with separate minus token', () => {
      const tokenizer = new Tokenizer('-42 -0x10');
      const tokens = tokenizer.tokenize();

      // Minus is a separate token
      expect(tokens[0]!.type).toBe(TokenType.MINUS);
      expect(tokens[1]!.type).toBe(TokenType.INTEGER);
      expect(tokens[1]!.value).toBe('42');
    });
  });

  describe('Strings and Characters', () => {
    it('should tokenize string literals', () => {
      const tokenizer = new Tokenizer('"hello world"');
      const tokens = tokenizer.tokenize();

      const strings = tokens.filter(t => t.type === TokenType.STRING);
      expect(strings).toHaveLength(1);
      expect(strings[0]!.value).toBe('hello world');
    });

    it('should handle escape sequences in strings', () => {
      const tokenizer = new Tokenizer('"hello\\nworld\\t!"');
      const tokens = tokenizer.tokenize();

      const strings = tokens.filter(t => t.type === TokenType.STRING);
      expect(strings).toHaveLength(1);
      expect(strings[0]!.value).toBe('hello\nworld\t!');
    });

    it('should tokenize character literals as strings', () => {
      const tokenizer = new Tokenizer("'a' 'Z' '\\n'");
      const tokens = tokenizer.tokenize();

      const chars = tokens.filter(t => t.type === TokenType.CHAR);
      expect(chars).toHaveLength(3);
      // Tokenizer stores the character value as a string
      expect(chars[0]!.value).toBe('a');
      expect(chars[1]!.value).toBe('Z');
      expect(chars[2]!.value).toBe('\n');
    });
  });

  describe('Punctuation', () => {
    it('should tokenize all punctuation marks', () => {
      const tokenizer = new Tokenizer(': , ( ) + - . %');
      const tokens = tokenizer.tokenize();

      expect(tokens[0]!.type).toBe(TokenType.COLON);
      expect(tokens[1]!.type).toBe(TokenType.COMMA);
      expect(tokens[2]!.type).toBe(TokenType.LPAREN);
      expect(tokens[3]!.type).toBe(TokenType.RPAREN);
      expect(tokens[4]!.type).toBe(TokenType.PLUS);
      expect(tokens[5]!.type).toBe(TokenType.MINUS);
      expect(tokens[6]!.type).toBe(TokenType.DOT);
      expect(tokens[7]!.type).toBe(TokenType.PERCENT);
    });
  });

  describe('Comments', () => {
    it('should handle single-line comments', () => {
      const tokenizer = new Tokenizer('add x1, x2, x3 # this is a comment\naddi x1, x1, 1');
      const tokens = tokenizer.tokenize();

      // Comments are tokenized but can be filtered out
      const identifiers = tokens.filter(t => t.type === TokenType.IDENTIFIER);
      expect(identifiers.some(t => t.value === 'add')).toBe(true);
      expect(identifiers.some(t => t.value === 'addi')).toBe(true);
    });

    it('should handle C-style single-line comments', () => {
      const tokenizer = new Tokenizer('add x1, x2, x3 // C-style comment');
      const tokens = tokenizer.tokenize();

      const comments = tokens.filter(t => t.type === TokenType.COMMENT);
      expect(comments).toHaveLength(1);
    });

    it('should handle block comments', () => {
      const tokenizer = new Tokenizer('add /* comment */ x1');
      const tokens = tokenizer.tokenize();

      const identifiers = tokens.filter(t => t.type === TokenType.IDENTIFIER);
      expect(identifiers.map(t => t.value)).toContain('add');
      expect(identifiers.map(t => t.value)).toContain('x1');
    });
  });

  describe('Directives', () => {
    it('should tokenize directives', () => {
      const tokenizer = new Tokenizer('.text .data .globl main');
      const tokens = tokenizer.tokenize();

      const directives = tokens.filter(t => t.type === TokenType.DIRECTIVE);
      expect(directives).toHaveLength(3);
      expect(directives[0]!.value).toBe('.text');
      expect(directives[1]!.value).toBe('.data');
      expect(directives[2]!.value).toBe('.globl');
    });
  });

  describe('Registers and Identifiers', () => {
    it('should tokenize register-like names as identifiers', () => {
      // The tokenizer treats all identifiers uniformly
      // The parser distinguishes registers from other identifiers
      const tokenizer = new Tokenizer('x0 x1 x31');
      const tokens = tokenizer.tokenize();

      const identifiers = tokens.filter(t => t.type === TokenType.IDENTIFIER);
      expect(identifiers).toHaveLength(3);
      expect(identifiers[0]!.value).toBe('x0');
      expect(identifiers[1]!.value).toBe('x1');
      expect(identifiers[2]!.value).toBe('x31');
    });

    it('should tokenize ABI register names as identifiers', () => {
      const tokenizer = new Tokenizer('zero ra sp a0 t0');
      const tokens = tokenizer.tokenize();

      const identifiers = tokens.filter(t => t.type === TokenType.IDENTIFIER);
      expect(identifiers).toHaveLength(5);
      expect(identifiers[0]!.value).toBe('zero');
      expect(identifiers[1]!.value).toBe('ra');
      expect(identifiers[2]!.value).toBe('sp');
      expect(identifiers[3]!.value).toBe('a0');
      expect(identifiers[4]!.value).toBe('t0');
    });

    it('should tokenize FP register names as identifiers', () => {
      const tokenizer = new Tokenizer('f0 f31 fa0 ft0');
      const tokens = tokenizer.tokenize();

      const identifiers = tokens.filter(t => t.type === TokenType.IDENTIFIER);
      expect(identifiers).toHaveLength(4);
    });

    it('should tokenize vector register names as identifiers', () => {
      const tokenizer = new Tokenizer('v0 v1 v31');
      const tokens = tokenizer.tokenize();

      const identifiers = tokens.filter(t => t.type === TokenType.IDENTIFIER);
      expect(identifiers).toHaveLength(3);
    });
  });

  describe('Instructions', () => {
    it('should tokenize a simple instruction', () => {
      const tokenizer = new Tokenizer('add x1, x2, x3');
      const tokens = tokenizer.tokenize();

      expect(tokens[0]!.type).toBe(TokenType.IDENTIFIER);
      expect(tokens[0]!.value).toBe('add');
      expect(tokens[1]!.type).toBe(TokenType.IDENTIFIER);
      expect(tokens[1]!.value).toBe('x1');
      expect(tokens[2]!.type).toBe(TokenType.COMMA);
      expect(tokens[3]!.type).toBe(TokenType.IDENTIFIER);
      expect(tokens[3]!.value).toBe('x2');
      expect(tokens[4]!.type).toBe(TokenType.COMMA);
      expect(tokens[5]!.type).toBe(TokenType.IDENTIFIER);
      expect(tokens[5]!.value).toBe('x3');
    });

    it('should tokenize a load instruction with memory operand', () => {
      const tokenizer = new Tokenizer('lw x1, 8(x2)');
      const tokens = tokenizer.tokenize();

      expect(tokens[0]!.value).toBe('lw');
      expect(tokens[1]!.value).toBe('x1');
      expect(tokens[2]!.type).toBe(TokenType.COMMA);
      expect(tokens[3]!.type).toBe(TokenType.INTEGER);
      expect(tokens[3]!.value).toBe('8');
      expect(tokens[4]!.type).toBe(TokenType.LPAREN);
      expect(tokens[5]!.value).toBe('x2');
      expect(tokens[6]!.type).toBe(TokenType.RPAREN);
    });

    it('should tokenize a branch with label', () => {
      const tokenizer = new Tokenizer('beq x1, x2, loop');
      const tokens = tokenizer.tokenize();

      expect(tokens[0]!.value).toBe('beq');
      expect(tokens[5]!.type).toBe(TokenType.IDENTIFIER);
      expect(tokens[5]!.value).toBe('loop');
    });
  });

  describe('Labels', () => {
    it('should tokenize labels with colons', () => {
      const tokenizer = new Tokenizer('main:\n  add x1, x2, x3');
      const tokens = tokenizer.tokenize();

      expect(tokens[0]!.type).toBe(TokenType.IDENTIFIER);
      expect(tokens[0]!.value).toBe('main');
      expect(tokens[1]!.type).toBe(TokenType.COLON);
    });
  });

  describe('Relocations', () => {
    it('should tokenize %hi and %lo relocations', () => {
      const tokenizer = new Tokenizer('lui x1, %hi(symbol)\naddi x1, x1, %lo(symbol)');
      const tokens = tokenizer.tokenize();

      expect(tokens.some(t => t.type === TokenType.PERCENT)).toBe(true);
      expect(tokens.some(t => t.value === 'hi')).toBe(true);
      expect(tokens.some(t => t.value === 'lo')).toBe(true);
    });
  });

  describe('Full Assembly Program', () => {
    it('should tokenize a complete program', () => {
      const source = `
        .text
        .globl _start
_start:
        li a0, 0        # Load 0 into a0
        li a1, 10       # Load 10 into a1
loop:
        add a0, a0, a1  # a0 = a0 + a1
        addi a1, a1, -1 # a1 = a1 - 1
        bnez a1, loop   # if a1 != 0, goto loop
        ret             # return
      `;

      const tokenizer = new Tokenizer(source);
      const tokens = tokenizer.tokenize();

      // Should have tokens without errors
      expect(tokens.length).toBeGreaterThan(20);
      expect(tokens[tokens.length - 1]!.type).toBe(TokenType.EOF);

      // Check for key tokens
      const identifiers = tokens.filter(t => t.type === TokenType.IDENTIFIER).map(t => t.value);
      expect(identifiers).toContain('_start');
      expect(identifiers).toContain('loop');
      expect(identifiers).toContain('li');
      expect(identifiers).toContain('add');
      expect(identifiers).toContain('ret');
    });
  });

  describe('Error Handling', () => {
    it('should throw on unterminated string', () => {
      const tokenizer = new Tokenizer('"unterminated');
      expect(() => tokenizer.tokenize()).toThrow(TokenizerError);
    });

    it('should throw on unterminated character', () => {
      const tokenizer = new Tokenizer("'a");
      expect(() => tokenizer.tokenize()).toThrow(TokenizerError);
    });

    it('should handle unknown escape sequences by preserving the character', () => {
      // The tokenizer preserves unknown escape sequences
      const tokenizer = new Tokenizer('"hello\\z"');
      const tokens = tokenizer.tokenize();
      const strings = tokens.filter(t => t.type === TokenType.STRING);
      expect(strings[0]!.value).toBe('helloz');
    });
  });

  describe('Source Location Tracking', () => {
    it('should track line and column for tokens', () => {
      const tokenizer = new Tokenizer('add x1, x2, x3\nsub x4, x5, x6');
      const tokens = tokenizer.tokenize();

      // First instruction on line 1
      expect(tokens[0]!.location.line).toBe(1);
      expect(tokens[0]!.location.column).toBe(1);

      // Second instruction on line 2
      const subToken = tokens.find(t => t.value === 'sub');
      expect(subToken).toBeDefined();
      expect(subToken!.location.line).toBe(2);
    });
  });
});
