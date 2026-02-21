// ABOUTME: Tests for CPU execution infrastructure.
// ABOUTME: Tests memory simulator, program loading, and execution loop.

import { describe, it, expect, beforeEach } from 'vitest';
import {
  MemorySimulator,
  DramCommandType,
} from '../../cpu/MemorySimulator';
import {
  ProgramLoader,
  MEMORY_LAYOUT,
  TEST_PROGRAMS,
} from '../../cpu/ProgramLoader';
import { Assembler } from '../../assembler/Assembler';

describe('MemorySimulator', () => {
  let memory: MemorySimulator;

  beforeEach(() => {
    memory = new MemorySimulator();
  });

  describe('Region Management', () => {
    it('should create memory regions', () => {
      const region = memory.addRegion('test', 0x1000n, 0x100n);
      expect(region).toBeDefined();
      expect(region.baseAddress).toBe(0x1000n);
      expect(region.size).toBe(0x100n);
    });

    it('should create regions with permissions', () => {
      const roRegion = memory.addRegion('readonly', 0x1000n, 0x100n, {
        readable: true,
        writable: false,
        executable: false,
      });
      const exeRegion = memory.addRegion('executable', 0x2000n, 0x100n, {
        readable: true,
        writable: false,
        executable: true,
      });

      expect(roRegion.readable).toBe(true);
      expect(roRegion.writable).toBe(false);
      expect(exeRegion.executable).toBe(true);
    });
  });

  describe('Read/Write Operations', () => {
    it('should write and read bytes', () => {
      memory.addRegion('test', 0x1000n, 0x100n);
      const data = new Uint8Array([0x12, 0x34, 0x56, 0x78]);

      const writeResult = memory.writeBytes(0x1000n, data);
      expect(writeResult).toBe(true);

      const readData = memory.readBytes(0x1000n, 4);
      expect(readData).toEqual(data);
    });

    it('should write and read 32-bit values', () => {
      memory.addRegion('test', 0x1000n, 0x100n);

      memory.write32(0x1000n, 0x12345678);
      const value = memory.read32(0x1000n);

      expect(value).toBe(0x12345678);
    });

    it('should write and read 64-bit values', () => {
      memory.addRegion('test', 0x1000n, 0x100n);

      const bigValue = 0x123456789ABCDEF0n;
      memory.write64(0x1000n, bigValue);
      const value = memory.read64(0x1000n);

      expect(value).toBe(bigValue);
    });

    it('should return null for unmapped addresses', () => {
      const data = memory.readBytes(0x99999999n, 4);
      expect(data).toBeNull();
    });

    it('should support masked writes', () => {
      memory.addRegion('test', 0x1000n, 0x100n);

      // Write initial data
      memory.writeBytes(0x1000n, new Uint8Array([0xFF, 0xFF, 0xFF, 0xFF]));

      // Masked write (only first and third byte)
      const newData = new Uint8Array([0x11, 0x22, 0x33, 0x44]);
      const mask = new Uint8Array([0xFF, 0x00, 0xFF, 0x00]);
      memory.writeBytes(0x1000n, newData, mask);

      const result = memory.readBytes(0x1000n, 4);
      expect(result).toEqual(new Uint8Array([0x11, 0xFF, 0x33, 0xFF]));
    });
  });

  describe('DRAM Interface', () => {
    it('should handle DRAM read requests', () => {
      memory.addRegion('test', 0x80000000n, 0x1000n);
      const testData = new Uint8Array(64);
      for (let i = 0; i < 64; i++) testData[i] = i;
      memory.writeBytes(0x80000000n, testData);

      const response = memory.handleDramRequest(0x80000000n, DramCommandType.READ);

      expect(response.length).toBe(64); // 512 bits = 64 bytes
      expect(response[0]).toBe(0);
      expect(response[63]).toBe(63);
    });

    it('should align DRAM requests to cache line boundary', () => {
      memory.addRegion('test', 0x80000000n, 0x1000n);
      const testData = new Uint8Array(128);
      for (let i = 0; i < 128; i++) testData[i] = i;
      memory.writeBytes(0x80000000n, testData);

      // Request from unaligned address
      const response = memory.handleDramRequest(0x80000010n, DramCommandType.READ);

      // Should be aligned to cache line (assuming 64-byte lines)
      expect(response.length).toBe(64);
      expect(response[0]).toBe(0); // Aligned to start of line
    });

    it('should handle DRAM write requests', () => {
      memory.addRegion('test', 0x80000000n, 0x1000n);

      const writeData = new Uint8Array(64);
      for (let i = 0; i < 64; i++) writeData[i] = 0xAA;

      const mask = new Uint8Array(64).fill(0xFF);
      memory.handleDramWrite(0x80000000n, writeData, mask);

      const readBack = memory.readBytes(0x80000000n, 64);
      expect(readBack).toEqual(writeData);
    });
  });

  describe('Program Loading', () => {
    it('should load program with text and data sections', () => {
      const textSection = new Uint8Array([0x13, 0x00, 0x00, 0x00]); // addi x0, x0, 0 (nop)
      const dataSection = new Uint8Array([0x01, 0x02, 0x03, 0x04]);

      const layout = memory.loadProgram(textSection, dataSection);

      expect(layout.textStart).toBe(0x80000000n);
      expect(layout.textEnd).toBe(0x80000004n);
      expect(layout.dataStart).toBeGreaterThan(layout.textEnd);
    });

    it('should create executable text region', () => {
      const textSection = new Uint8Array([0x13, 0x00, 0x00, 0x00]);
      const dataSection = new Uint8Array([]);

      memory.loadProgram(textSection, dataSection);

      const textRegion = memory.getRegion('text');
      expect(textRegion).toBeDefined();
      expect(textRegion!.executable).toBe(true);
      expect(textRegion!.writable).toBe(false);
    });

    it('should create writable data region', () => {
      const textSection = new Uint8Array([0x13, 0x00, 0x00, 0x00]);
      const dataSection = new Uint8Array([0x01, 0x02, 0x03, 0x04]);

      memory.loadProgram(textSection, dataSection);

      const dataRegion = memory.getRegion('data');
      expect(dataRegion).toBeDefined();
      expect(dataRegion!.writable).toBe(true);
      expect(dataRegion!.executable).toBe(false);
    });
  });

  describe('Statistics', () => {
    it('should track read/write statistics', () => {
      memory.addRegion('test', 0x1000n, 0x100n);

      memory.write32(0x1000n, 0x12345678);
      memory.write32(0x1004n, 0x9ABCDEF0);
      memory.read32(0x1000n);

      const stats = memory.getStats();
      expect(stats.writes).toBe(2);
      expect(stats.reads).toBe(1);
    });

    it('should reset statistics', () => {
      memory.addRegion('test', 0x1000n, 0x100n);
      memory.write32(0x1000n, 0x12345678);

      memory.resetStats();

      const stats = memory.getStats();
      expect(stats.writes).toBe(0);
      expect(stats.reads).toBe(0);
    });
  });
});

describe('ProgramLoader', () => {
  let loader: ProgramLoader;
  let memory: MemorySimulator;

  beforeEach(() => {
    loader = new ProgramLoader();
    memory = new MemorySimulator();
  });

  describe('Source Assembly', () => {
    it('should assemble and load simple program', () => {
      const source = `
        .text
        .globl _start
_start:
        addi x1, x0, 42
        ebreak
      `;

      const program = loader.loadSource(source, memory);

      // Entry point should be at the expected text base (0x80000000)
      expect(program.entryPoint).toBe(MEMORY_LAYOUT.TEXT_BASE);
      expect(program.textSection.size).toBeGreaterThan(0);
    });

    it('should resolve _start symbol as entry point', () => {
      const source = `
        .text
        nop
        .globl _start
_start:
        addi x1, x0, 1
        ebreak
      `;

      const program = loader.loadSource(source, memory);

      expect(program.symbols.has('_start')).toBe(true);
      expect(program.entryPoint).toBe(program.symbols.get('_start'));
    });

    it('should throw on assembly errors', () => {
      const badSource = `
        .text
        invalid_instruction x1, x2, x3
      `;

      expect(() => loader.loadSource(badSource, memory)).toThrow();
    });
  });

  describe('Raw Instruction Loading', () => {
    it('should load raw instruction words', () => {
      // addi x1, x0, 42 (encoded)
      const addi_x1_x0_42 = 0x02A00093;

      const program = loader.loadInstructions([addi_x1_x0_42], memory);

      expect(program.entryPoint).toBe(MEMORY_LAYOUT.TEXT_BASE);
      expect(program.textSection.size).toBe(4);

      // Verify instruction is in memory
      const insn = memory.read32(MEMORY_LAYOUT.TEXT_BASE);
      expect(insn).toBe(addi_x1_x0_42);
    });

    it('should load multiple instructions', () => {
      const instructions = [
        0x02A00093, // addi x1, x0, 42
        0x00100073, // ebreak
      ];

      const program = loader.loadInstructions(instructions, memory);

      expect(program.textSection.size).toBe(8);

      const insn0 = memory.read32(MEMORY_LAYOUT.TEXT_BASE);
      const insn1 = memory.read32(MEMORY_LAYOUT.TEXT_BASE + 4n);

      expect(insn0).toBe(instructions[0]);
      expect(insn1).toBe(instructions[1]);
    });
  });

  describe('Test Programs', () => {
    it('should load SIMPLE_ADDI test program', () => {
      const program = loader.loadSource(TEST_PROGRAMS.SIMPLE_ADDI, memory);

      expect(program.entryPoint).toBeDefined();
      expect(program.textSection.size).toBeGreaterThan(0);
    });

    it('should load SIMPLE_LOOP test program', () => {
      const program = loader.loadSource(TEST_PROGRAMS.SIMPLE_LOOP, memory);

      expect(program.entryPoint).toBeDefined();
      expect(program.symbols.has('loop')).toBe(true);
    });

    it('should load FIBONACCI test program', () => {
      const program = loader.loadSource(TEST_PROGRAMS.FIBONACCI, memory);

      expect(program.entryPoint).toBeDefined();
      expect(program.symbols.has('fib_loop')).toBe(true);
    });
  });

  describe('Disassembly', () => {
    it('should disassemble loaded program', () => {
      const program = loader.loadSource(TEST_PROGRAMS.SIMPLE_ADDI, memory);
      // The program is loaded at textSection.start, disassemble from there
      // Read exactly the size of the text section
      const disasm = loader.disassemble(memory, program.textSection.start, program.textSection.size);

      expect(disasm.length).toBeGreaterThan(0);
      // First instruction should be addi x1, x0, 42
      expect(disasm[0]).toContain('addi');
    });
  });
});

describe('Assembler Integration', () => {
  describe('Instruction Encoding', () => {
    it('should correctly encode addi instruction', () => {
      const assembler = new Assembler();
      const result = assembler.assemble(`
        .text
        addi x1, x0, 42
      `);

      expect(result.success).toBe(true);
      expect(result.binary).toBeDefined();

      // addi x1, x0, 42 should encode as:
      // imm[11:0] = 42 = 0x02A
      // rs1 = x0 = 0
      // funct3 = 0
      // rd = x1 = 1
      // opcode = 0x13 (OP-IMM)
      // Full encoding: 0x02A | (0 << 15) | (0 << 12) | (1 << 7) | 0x13 = 0x02A00093
      const text = result.binary!.textSection;
      const insn = text[0]! | (text[1]! << 8) | (text[2]! << 16) | (text[3]! << 24);
      expect(insn).toBe(0x02A00093);
    });

    it('should correctly encode lui instruction', () => {
      const assembler = new Assembler();
      const result = assembler.assemble(`
        .text
        lui x1, 0x12345
      `);

      expect(result.success).toBe(true);

      // lui x1, 0x12345:
      // imm[31:12] = 0x12345
      // rd = x1 = 1
      // opcode = 0x37 (LUI)
      // Full encoding: 0x123450B7
      const text = result.binary!.textSection;
      const insn = text[0]! | (text[1]! << 8) | (text[2]! << 16) | (text[3]! << 24);
      expect(insn).toBe(0x123450B7);
    });

    it('should correctly encode branch instruction', () => {
      const assembler = new Assembler();
      const result = assembler.assemble(`
        .text
        beq x1, x2, 8
      `);

      expect(result.success).toBe(true);
      expect(result.binary!.textSection.length).toBe(4);
    });

    it('should handle labels in branches', () => {
      const assembler = new Assembler();
      const result = assembler.assemble(`
        .text
loop:
        addi x1, x1, 1
        bne x1, x2, loop
      `);

      expect(result.success).toBe(true);
      expect(result.binary!.textSection.length).toBe(8);
    });
  });

  describe('Data Section', () => {
    it('should assemble data directives', () => {
      const assembler = new Assembler();
      const result = assembler.assemble(`
        .data
        .word 0x12345678
        .byte 0x11, 0x22, 0x33
      `);

      expect(result.success).toBe(true);
      expect(result.binary!.dataSection.length).toBeGreaterThanOrEqual(7);
    });

    it('should handle string data', () => {
      const assembler = new Assembler();
      const result = assembler.assemble(`
        .data
message:
        .string "Hello"
      `);

      expect(result.success).toBe(true);
      // "Hello" + null terminator = 6 bytes
      expect(result.binary!.dataSection.length).toBeGreaterThanOrEqual(6);
    });
  });
});

describe('Register Names', () => {
  it('should map ABI names to register numbers', () => {
    // Test that assembler understands ABI names
    const assembler = new Assembler();
    const result = assembler.assemble(`
      .text
      mv a0, zero     # x10 = x0
      li t0, 42       # x5 = 42
      add sp, sp, t0  # x2 = x2 + x5
    `);

    expect(result.success).toBe(true);
    // Should generate 3 instructions (mv is pseudo for addi, li is pseudo)
    expect(result.binary!.textSection.length).toBeGreaterThanOrEqual(4);
  });
});
