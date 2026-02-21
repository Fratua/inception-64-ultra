// ABOUTME: Integration tests for the RISC-V assembler.
// ABOUTME: Tests complete assembly pipeline from source to binary.

import { describe, it, expect } from 'vitest';
import { assemble, disassemble } from '../../assembler/Assembler';
import { decodeInstruction } from '../../riscv/isa/encoding';
import { Opcode } from '../../riscv/isa/opcodes';

describe('Assembler Integration', () => {
  describe('Simple Instructions', () => {
    it('should assemble add x1, x2, x3', () => {
      const result = assemble('add x1, x2, x3');

      expect(result.success).toBe(true);
      expect(result.binary).toBeDefined();
      expect(result.binary!.textSection.length).toBe(4);

      // Decode and verify
      const insn = new DataView(result.binary!.textSection.buffer).getUint32(0, true);
      const decoded = decodeInstruction(insn);
      expect(decoded.format).toBe('R');
      if (decoded.format === 'R') {
        expect(decoded.rd).toBe(1);
        expect(decoded.rs1).toBe(2);
        expect(decoded.rs2).toBe(3);
      }
    });

    it('should assemble addi a0, a0, 1', () => {
      const result = assemble('addi a0, a0, 1');

      expect(result.success).toBe(true);
      expect(result.binary).toBeDefined();

      const insn = new DataView(result.binary!.textSection.buffer).getUint32(0, true);
      const decoded = decodeInstruction(insn);
      expect(decoded.format).toBe('I');
      if (decoded.format === 'I') {
        expect(decoded.rd).toBe(10);  // a0 = x10
        expect(decoded.rs1).toBe(10);
        expect(decoded.imm).toBe(1);
      }
    });

    it('should assemble lui x1, 0x12345', () => {
      const result = assemble('lui x1, 0x12345');

      expect(result.success).toBe(true);
      expect(result.binary).toBeDefined();

      const insn = new DataView(result.binary!.textSection.buffer).getUint32(0, true);
      const decoded = decodeInstruction(insn);
      expect(decoded.format).toBe('U');
      expect(decoded.opcode).toBe(Opcode.LUI);
    });

    it('should assemble lw and sw', () => {
      const result = assemble(`
        lw x1, 8(x2)
        sw x3, 16(x4)
      `);

      expect(result.success).toBe(true);
      expect(result.binary!.textSection.length).toBe(8);

      // First instruction: LW
      const lw = new DataView(result.binary!.textSection.buffer).getUint32(0, true);
      expect(decodeInstruction(lw).opcode).toBe(Opcode.LOAD);

      // Second instruction: SW
      const sw = new DataView(result.binary!.textSection.buffer).getUint32(4, true);
      expect(decodeInstruction(sw).opcode).toBe(Opcode.STORE);
    });
  });

  describe('Labels and Branches', () => {
    it('should resolve forward branch labels', () => {
      const result = assemble(`
        beq x1, x2, skip
        add x3, x4, x5
skip:
        add x6, x7, x8
      `);

      expect(result.success).toBe(true);
      expect(result.binary!.textSection.length).toBe(12);

      // BEQ should have offset of 8 (skip over one instruction)
      const beq = new DataView(result.binary!.textSection.buffer).getUint32(0, true);
      const decoded = decodeInstruction(beq);
      if (decoded.format === 'B') {
        expect(decoded.imm).toBe(8);
      }
    });

    it('should resolve backward branch labels', () => {
      const result = assemble(`
loop:
        add x1, x2, x3
        bne x1, x0, loop
      `);

      if (!result.success) {
        console.log('Backward branch diagnostics:', JSON.stringify(result.diagnostics, null, 2));
      }
      expect(result.success).toBe(true);

      // BNE should have negative offset
      const bne = new DataView(result.binary!.textSection.buffer).getUint32(4, true);
      const decoded = decodeInstruction(bne);
      if (decoded.format === 'B') {
        expect(decoded.imm).toBe(-4);
      }
    });

    it('should resolve jump labels', () => {
      const result = assemble(`
        jal ra, func
        add x0, x0, x0
func:
        ret
      `);

      expect(result.success).toBe(true);

      // JAL should have offset of 8
      const jal = new DataView(result.binary!.textSection.buffer).getUint32(0, true);
      const decoded = decodeInstruction(jal);
      if (decoded.format === 'J') {
        expect(decoded.imm).toBe(8);
      }
    });
  });

  describe('Pseudo-Instructions', () => {
    it('should expand nop to addi x0, x0, 0', () => {
      const result = assemble('nop');

      expect(result.success).toBe(true);
      expect(result.binary!.textSection.length).toBe(4);

      const insn = new DataView(result.binary!.textSection.buffer).getUint32(0, true);
      expect(insn).toBe(0x00000013); // addi x0, x0, 0
    });

    it('should expand ret to jalr x0, x1, 0', () => {
      const result = assemble('ret');

      expect(result.success).toBe(true);

      const insn = new DataView(result.binary!.textSection.buffer).getUint32(0, true);
      expect(insn).toBe(0x00008067); // jalr x0, ra, 0
    });

    it('should expand mv to addi', () => {
      const result = assemble('mv a0, a1');

      expect(result.success).toBe(true);

      const insn = new DataView(result.binary!.textSection.buffer).getUint32(0, true);
      const decoded = decodeInstruction(insn);
      expect(decoded.format).toBe('I');
      expect(decoded.opcode).toBe(Opcode.OP_IMM);
      if (decoded.format === 'I') {
        expect(decoded.rd).toBe(10);   // a0
        expect(decoded.rs1).toBe(11);  // a1
        expect(decoded.imm).toBe(0);
      }
    });

    it('should expand li with small immediate', () => {
      const result = assemble('li a0, 42');

      expect(result.success).toBe(true);
      // Small immediate should use single addi
      expect(result.binary!.textSection.length).toBe(4);
    });

    it('should expand j to jal x0, offset', () => {
      const result = assemble(`
        j skip
        add x1, x2, x3
skip:
        nop
      `);

      expect(result.success).toBe(true);

      const jal = new DataView(result.binary!.textSection.buffer).getUint32(0, true);
      const decoded = decodeInstruction(jal);
      expect(decoded.format).toBe('J');
      if (decoded.format === 'J') {
        expect(decoded.rd).toBe(0);
      }
    });
  });

  describe('Directives', () => {
    it('should handle .text and .data sections', () => {
      const result = assemble(`
        .text
        add x1, x2, x3

        .data
        .word 0x12345678
      `);

      expect(result.success).toBe(true);
      expect(result.binary!.textSection.length).toBe(4);
      expect(result.binary!.dataSection.length).toBe(4);
    });

    it('should handle .byte directive', () => {
      const result = assemble(`
        .data
        .byte 1, 2, 3, 4
      `);

      expect(result.success).toBe(true);
      expect(result.binary!.dataSection.length).toBe(4);
      expect(result.binary!.dataSection[0]).toBe(1);
      expect(result.binary!.dataSection[1]).toBe(2);
      expect(result.binary!.dataSection[2]).toBe(3);
      expect(result.binary!.dataSection[3]).toBe(4);
    });

    it('should handle .asciz directive', () => {
      const result = assemble(`
        .data
        .asciz "Hi"
      `);

      expect(result.success).toBe(true);
      expect(result.binary!.dataSection.length).toBe(3); // "Hi" + null
      expect(result.binary!.dataSection[0]).toBe('H'.charCodeAt(0));
      expect(result.binary!.dataSection[1]).toBe('i'.charCodeAt(0));
      expect(result.binary!.dataSection[2]).toBe(0);
    });

    it('should handle .align directive', () => {
      const result = assemble(`
        .data
        .byte 1
        .align 4
        .word 0x12345678
      `);

      expect(result.success).toBe(true);
      // Should have 1 byte + 3 padding bytes + 4 byte word = 8 bytes
      expect(result.binary!.dataSection.length).toBe(8);
    });

    it('should track global symbols', () => {
      const result = assemble(`
        .globl main
main:
        ret
      `);

      expect(result.success).toBe(true);
      expect(result.binary!.symbolTable.has('main')).toBe(true);
    });
  });

  describe('Complete Programs', () => {
    it('should assemble a simple loop', () => {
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
      `;

      const result = assemble(source);

      expect(result.success).toBe(true);
      expect(result.diagnostics.filter(d => d.severity === 'error')).toHaveLength(0);
      expect(result.binary!.symbolTable.has('_start')).toBe(true);
      expect(result.binary!.symbolTable.has('loop')).toBe(true);
    });

    it('should assemble factorial function', () => {
      const source = `
        .text
        .globl factorial
factorial:
        # Base case: if n <= 1, return 1
        li t0, 1
        ble a0, t0, base_case

        # Recursive case
        addi sp, sp, -16
        sd ra, 8(sp)
        sd a0, 0(sp)

        addi a0, a0, -1
        jal ra, factorial

        ld t0, 0(sp)
        mul a0, a0, t0
        ld ra, 8(sp)
        addi sp, sp, 16
        ret

base_case:
        li a0, 1
        ret
      `;

      const result = assemble(source);

      expect(result.success).toBe(true);
      expect(result.binary!.symbolTable.has('factorial')).toBe(true);
      expect(result.binary!.symbolTable.has('base_case')).toBe(true);
    });

    it('should assemble data section with strings', () => {
      const source = `
        .data
hello:  .asciz "Hello, World!"
count:  .word 42
array:  .byte 1, 2, 3, 4, 5

        .text
main:
        la a0, hello
        ret
      `;

      const result = assemble(source);

      expect(result.success).toBe(true);
      expect(result.binary!.dataSection.length).toBeGreaterThan(14);
    });
  });

  describe('Error Handling', () => {
    it('should report undefined symbol error', () => {
      const result = assemble(`
        beq x1, x2, undefined_label
      `);

      expect(result.success).toBe(false);
      expect(result.diagnostics.some(d =>
        d.message.toLowerCase().includes('undefined')
      )).toBe(true);
    });

    it('should report syntax errors', () => {
      const result = assemble('add x1,');

      expect(result.success).toBe(false);
      expect(result.diagnostics.length).toBeGreaterThan(0);
    });
  });

  describe('Disassembler', () => {
    it('should disassemble basic instructions', () => {
      const result = assemble(`
        add x1, x2, x3
        addi x4, x5, 10
        lw x6, 8(x7)
      `);

      expect(result.success).toBe(true);

      const lines = disassemble(result.binary!.textSection, 0);
      expect(lines.length).toBe(3);
      expect(lines[0]).toContain('add');
      expect(lines[1]).toContain('addi');
      expect(lines[2]).toContain('lw');
    });
  });
});
