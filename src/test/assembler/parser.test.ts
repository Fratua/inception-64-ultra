// ABOUTME: Tests for the RISC-V assembler parser.
// ABOUTME: Verifies parsing of assembly instructions, directives, and labels.

import { describe, it, expect } from 'vitest';
import { Tokenizer } from '../../assembler/tokenizer/Tokenizer';
import { Parser, ParserError } from '../../assembler/parser/Parser';
import { isLabel, isInstruction, isDirective } from '../../assembler/parser/AST';

function parse(source: string) {
  const tokenizer = new Tokenizer(source);
  const tokens = tokenizer.tokenize();
  const parser = new Parser();
  return parser.parse(tokens);
}

describe('Assembler Parser', () => {
  describe('Labels', () => {
    it('should parse a simple label', () => {
      const ast = parse('main:');

      expect(ast.statements).toHaveLength(1);
      expect(isLabel(ast.statements[0]!)).toBe(true);
      if (isLabel(ast.statements[0]!)) {
        expect(ast.statements[0]!.name).toBe('main');
      }
    });

    it('should parse multiple labels', () => {
      const ast = parse('start:\nloop:\nend:');

      const labels = ast.statements.filter(isLabel);
      expect(labels).toHaveLength(3);
      expect(labels.map(l => l.name)).toEqual(['start', 'loop', 'end']);
    });
  });

  describe('Instructions', () => {
    it('should parse R-type instruction', () => {
      const ast = parse('add x1, x2, x3');

      expect(ast.statements).toHaveLength(1);
      expect(isInstruction(ast.statements[0]!)).toBe(true);
      if (isInstruction(ast.statements[0]!)) {
        expect(ast.statements[0]!.mnemonic).toBe('add');
        expect(ast.statements[0]!.operands).toHaveLength(3);
      }
    });

    it('should parse I-type instruction', () => {
      const ast = parse('addi x1, x2, 100');

      expect(ast.statements).toHaveLength(1);
      expect(isInstruction(ast.statements[0]!)).toBe(true);
      if (isInstruction(ast.statements[0]!)) {
        expect(ast.statements[0]!.mnemonic).toBe('addi');
        expect(ast.statements[0]!.operands).toHaveLength(3);
      }
    });

    it('should parse load instruction with memory operand', () => {
      const ast = parse('lw x1, 8(x2)');

      expect(ast.statements).toHaveLength(1);
      expect(isInstruction(ast.statements[0]!)).toBe(true);
      if (isInstruction(ast.statements[0]!)) {
        expect(ast.statements[0]!.mnemonic).toBe('lw');
        expect(ast.statements[0]!.operands).toHaveLength(2);
      }
    });

    it('should parse store instruction with memory operand', () => {
      const ast = parse('sw x1, 16(x2)');

      expect(ast.statements).toHaveLength(1);
      expect(isInstruction(ast.statements[0]!)).toBe(true);
      if (isInstruction(ast.statements[0]!)) {
        expect(ast.statements[0]!.mnemonic).toBe('sw');
      }
    });

    it('should parse branch instruction with label', () => {
      const ast = parse('beq x1, x2, loop');

      expect(ast.statements).toHaveLength(1);
      expect(isInstruction(ast.statements[0]!)).toBe(true);
      if (isInstruction(ast.statements[0]!)) {
        expect(ast.statements[0]!.mnemonic).toBe('beq');
        expect(ast.statements[0]!.operands).toHaveLength(3);
      }
    });

    it('should parse jump instruction', () => {
      const ast = parse('jal ra, func');

      expect(isInstruction(ast.statements[0]!)).toBe(true);
      if (isInstruction(ast.statements[0]!)) {
        expect(ast.statements[0]!.mnemonic).toBe('jal');
      }
    });

    it('should parse lui instruction', () => {
      const ast = parse('lui x1, 0x12345');

      expect(isInstruction(ast.statements[0]!)).toBe(true);
      if (isInstruction(ast.statements[0]!)) {
        expect(ast.statements[0]!.mnemonic).toBe('lui');
        expect(ast.statements[0]!.operands).toHaveLength(2);
      }
    });

    it('should parse auipc instruction', () => {
      const ast = parse('auipc x1, 0x1000');

      expect(isInstruction(ast.statements[0]!)).toBe(true);
      if (isInstruction(ast.statements[0]!)) {
        expect(ast.statements[0]!.mnemonic).toBe('auipc');
      }
    });

    it('should parse negative immediates', () => {
      const ast = parse('addi x1, x1, -1');

      expect(isInstruction(ast.statements[0]!)).toBe(true);
      if (isInstruction(ast.statements[0]!)) {
        expect(ast.statements[0]!.mnemonic).toBe('addi');
      }
    });

    it('should parse ABI register names', () => {
      const ast = parse('add a0, a1, a2');

      expect(isInstruction(ast.statements[0]!)).toBe(true);
      if (isInstruction(ast.statements[0]!)) {
        expect(ast.statements[0]!.operands).toHaveLength(3);
      }
    });
  });

  describe('Pseudo-Instructions', () => {
    it('should parse li (load immediate)', () => {
      const ast = parse('li a0, 42');

      expect(isInstruction(ast.statements[0]!)).toBe(true);
      if (isInstruction(ast.statements[0]!)) {
        expect(ast.statements[0]!.mnemonic).toBe('li');
      }
    });

    it('should parse mv (move)', () => {
      const ast = parse('mv a0, a1');

      expect(isInstruction(ast.statements[0]!)).toBe(true);
      if (isInstruction(ast.statements[0]!)) {
        expect(ast.statements[0]!.mnemonic).toBe('mv');
      }
    });

    it('should parse nop', () => {
      const ast = parse('nop');

      expect(isInstruction(ast.statements[0]!)).toBe(true);
      if (isInstruction(ast.statements[0]!)) {
        expect(ast.statements[0]!.mnemonic).toBe('nop');
        expect(ast.statements[0]!.operands).toHaveLength(0);
      }
    });

    it('should parse ret', () => {
      const ast = parse('ret');

      expect(isInstruction(ast.statements[0]!)).toBe(true);
      if (isInstruction(ast.statements[0]!)) {
        expect(ast.statements[0]!.mnemonic).toBe('ret');
      }
    });

    it('should parse j (jump)', () => {
      const ast = parse('j loop');

      expect(isInstruction(ast.statements[0]!)).toBe(true);
      if (isInstruction(ast.statements[0]!)) {
        expect(ast.statements[0]!.mnemonic).toBe('j');
      }
    });

    it('should parse call', () => {
      const ast = parse('call func');

      expect(isInstruction(ast.statements[0]!)).toBe(true);
      if (isInstruction(ast.statements[0]!)) {
        expect(ast.statements[0]!.mnemonic).toBe('call');
      }
    });

    it('should parse beqz (branch if equal zero)', () => {
      const ast = parse('beqz a0, done');

      expect(isInstruction(ast.statements[0]!)).toBe(true);
      if (isInstruction(ast.statements[0]!)) {
        expect(ast.statements[0]!.mnemonic).toBe('beqz');
      }
    });
  });

  describe('Directives', () => {
    it('should parse .text directive', () => {
      const ast = parse('.text');

      expect(ast.statements).toHaveLength(1);
      expect(isDirective(ast.statements[0]!)).toBe(true);
      if (isDirective(ast.statements[0]!)) {
        expect(ast.statements[0]!.name).toBe('.text');
      }
    });

    it('should parse .data directive', () => {
      const ast = parse('.data');

      expect(isDirective(ast.statements[0]!)).toBe(true);
      if (isDirective(ast.statements[0]!)) {
        expect(ast.statements[0]!.name).toBe('.data');
      }
    });

    it('should parse .globl directive with symbol', () => {
      const ast = parse('.globl main');

      expect(isDirective(ast.statements[0]!)).toBe(true);
      if (isDirective(ast.statements[0]!)) {
        expect(ast.statements[0]!.name).toBe('.globl');
        expect(ast.statements[0]!.args).toHaveLength(1);
      }
    });

    it('should parse .word directive with value', () => {
      const ast = parse('.word 0x12345678');

      expect(isDirective(ast.statements[0]!)).toBe(true);
      if (isDirective(ast.statements[0]!)) {
        expect(ast.statements[0]!.name).toBe('.word');
        expect(ast.statements[0]!.args).toHaveLength(1);
      }
    });

    it('should parse .byte directive with multiple values', () => {
      const ast = parse('.byte 1, 2, 3, 4');

      expect(isDirective(ast.statements[0]!)).toBe(true);
      if (isDirective(ast.statements[0]!)) {
        expect(ast.statements[0]!.name).toBe('.byte');
        expect(ast.statements[0]!.args).toHaveLength(4);
      }
    });

    it('should parse .asciz directive with string', () => {
      const ast = parse('.asciz "Hello, World!"');

      expect(isDirective(ast.statements[0]!)).toBe(true);
      if (isDirective(ast.statements[0]!)) {
        expect(ast.statements[0]!.name).toBe('.asciz');
        expect(ast.statements[0]!.args).toHaveLength(1);
      }
    });

    it('should parse .align directive', () => {
      const ast = parse('.align 4');

      expect(isDirective(ast.statements[0]!)).toBe(true);
      if (isDirective(ast.statements[0]!)) {
        expect(ast.statements[0]!.name).toBe('.align');
      }
    });

    it('should parse .equ directive', () => {
      const ast = parse('.equ SIZE, 1024');

      expect(isDirective(ast.statements[0]!)).toBe(true);
      if (isDirective(ast.statements[0]!)) {
        expect(ast.statements[0]!.name).toBe('.equ');
        expect(ast.statements[0]!.args).toHaveLength(2);
      }
    });
  });

  describe('Relocations', () => {
    it('should parse %hi relocation', () => {
      const ast = parse('lui x1, %hi(symbol)');

      expect(isInstruction(ast.statements[0]!)).toBe(true);
      if (isInstruction(ast.statements[0]!)) {
        expect(ast.statements[0]!.operands).toHaveLength(2);
      }
    });

    it('should parse %lo relocation', () => {
      const ast = parse('addi x1, x1, %lo(symbol)');

      expect(isInstruction(ast.statements[0]!)).toBe(true);
    });

    it('should parse %pcrel_hi relocation', () => {
      const ast = parse('auipc x1, %pcrel_hi(symbol)');

      expect(isInstruction(ast.statements[0]!)).toBe(true);
    });
  });

  describe('FP Instructions', () => {
    it('should parse fadd.s', () => {
      const ast = parse('fadd.s f0, f1, f2');

      expect(isInstruction(ast.statements[0]!)).toBe(true);
      if (isInstruction(ast.statements[0]!)) {
        expect(ast.statements[0]!.mnemonic).toBe('fadd.s');
      }
    });

    it('should parse fld (load double)', () => {
      const ast = parse('fld f0, 0(a0)');

      expect(isInstruction(ast.statements[0]!)).toBe(true);
      if (isInstruction(ast.statements[0]!)) {
        expect(ast.statements[0]!.mnemonic).toBe('fld');
      }
    });

    it('should parse fsd (store double)', () => {
      const ast = parse('fsd f0, 8(a0)');

      expect(isInstruction(ast.statements[0]!)).toBe(true);
      if (isInstruction(ast.statements[0]!)) {
        expect(ast.statements[0]!.mnemonic).toBe('fsd');
      }
    });
  });

  describe('Atomic Instructions', () => {
    it('should parse lr.w', () => {
      const ast = parse('lr.w a0, (a1)');

      expect(isInstruction(ast.statements[0]!)).toBe(true);
      if (isInstruction(ast.statements[0]!)) {
        expect(ast.statements[0]!.mnemonic).toBe('lr.w');
      }
    });

    it('should parse sc.w', () => {
      const ast = parse('sc.w a0, a2, (a1)');

      expect(isInstruction(ast.statements[0]!)).toBe(true);
      if (isInstruction(ast.statements[0]!)) {
        expect(ast.statements[0]!.mnemonic).toBe('sc.w');
      }
    });

    it('should parse amoswap.w', () => {
      const ast = parse('amoswap.w a0, a2, (a1)');

      expect(isInstruction(ast.statements[0]!)).toBe(true);
    });
  });

  describe('CSR Instructions', () => {
    it('should parse csrr (read)', () => {
      const ast = parse('csrr a0, mstatus');

      expect(isInstruction(ast.statements[0]!)).toBe(true);
      if (isInstruction(ast.statements[0]!)) {
        expect(ast.statements[0]!.mnemonic).toBe('csrr');
      }
    });

    it('should parse csrw (write)', () => {
      const ast = parse('csrw mstatus, a0');

      expect(isInstruction(ast.statements[0]!)).toBe(true);
      if (isInstruction(ast.statements[0]!)) {
        expect(ast.statements[0]!.mnemonic).toBe('csrw');
      }
    });

    it('should parse csrrs', () => {
      const ast = parse('csrrs a0, mstatus, a1');

      expect(isInstruction(ast.statements[0]!)).toBe(true);
    });
  });

  describe('Complete Program', () => {
    it('should parse a complete program', () => {
      const source = `
        .text
        .globl _start

_start:
        li a0, 0
        li a1, 10
loop:
        add a0, a0, a1
        addi a1, a1, -1
        bnez a1, loop
        ret

        .data
msg:    .asciz "Hello"
      `;

      const ast = parse(source);

      // Should have multiple statements
      expect(ast.statements.length).toBeGreaterThan(5);

      // Should have directives
      const directives = ast.statements.filter(isDirective);
      expect(directives.length).toBeGreaterThan(0);

      // Should have labels
      const labels = ast.statements.filter(isLabel);
      expect(labels.length).toBeGreaterThan(0);

      // Should have instructions
      const instructions = ast.statements.filter(isInstruction);
      expect(instructions.length).toBeGreaterThan(0);
    });
  });

  describe('Error Handling', () => {
    it('should report error for missing operands', () => {
      expect(() => parse('add x1,')).toThrow(ParserError);
    });

    it('should parse invalid register names as labels (validation deferred to encoder)', () => {
      // The parser is permissive - x99 is not a valid register but parses as a label operand
      // Register validation happens during encoding, not parsing
      const ast = parse('add x99, x1, x2');
      expect(ast.statements).toHaveLength(1);
      expect(isInstruction(ast.statements[0]!)).toBe(true);
      if (isInstruction(ast.statements[0]!)) {
        expect(ast.statements[0]!.mnemonic).toBe('add');
        // x99 would be parsed as a label since it's not a valid register
        expect(ast.statements[0]!.operands).toHaveLength(3);
      }
    });
  });
});
