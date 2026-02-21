// ABOUTME: Loads assembled RISC-V programs into memory simulator.
// ABOUTME: Handles text/data section placement and provides entry point.

import { Assembler, AssemblerResult } from '../assembler/Assembler';
import { LinkedBinary } from '../assembler/types';
import { MemorySimulator } from './MemorySimulator';

/**
 * Standard RISC-V memory layout addresses.
 */
export const MEMORY_LAYOUT = {
  /** Text section start (instruction memory) */
  TEXT_BASE: 0x8000_0000n,
  /** Data section start */
  DATA_BASE: 0x8010_0000n,
  /** Stack pointer initial value (grows down) */
  STACK_TOP: 0x8020_0000n,
  /** Heap start */
  HEAP_BASE: 0x8030_0000n,
} as const;

/**
 * Result of loading a program into memory.
 */
export interface LoadedProgram {
  /** Entry point address (where PC should start) */
  entryPoint: bigint;
  /** Text section bounds */
  textSection: {
    start: bigint;
    end: bigint;
    size: number;
  };
  /** Data section bounds */
  dataSection: {
    start: bigint;
    end: bigint;
    size: number;
  };
  /** Symbol table for debugging */
  symbols: Map<string, bigint>;
  /** Initial stack pointer value */
  stackPointer: bigint;
}

/**
 * Options for loading a program.
 */
export interface LoadOptions {
  /** Override text section base address */
  textBase?: bigint;
  /** Override data section base address */
  dataBase?: bigint;
  /** Override initial stack pointer */
  stackTop?: bigint;
  /** Symbol to use as entry point (default: "_start" or first address) */
  entrySymbol?: string;
}

/**
 * Program loader that takes assembled binaries and loads them into memory.
 */
export class ProgramLoader {
  private assembler: Assembler;

  constructor() {
    this.assembler = new Assembler({
      extensions: ['I', 'M', 'A', 'F', 'D', 'C', 'V', 'Zicsr', 'Zifencei'],
      textBase: Number(MEMORY_LAYOUT.TEXT_BASE),
      dataBase: Number(MEMORY_LAYOUT.DATA_BASE),
    });
  }

  /**
   * Assemble source code and load it into memory.
   */
  loadSource(
    source: string,
    memory: MemorySimulator,
    options: LoadOptions = {}
  ): LoadedProgram {
    const result = this.assembler.assemble(source);

    if (!result.success || !result.binary) {
      const errors = result.diagnostics
        .filter(d => d.severity === 'error')
        .map(d => d.message)
        .join('\n');
      throw new Error(`Assembly failed:\n${errors}`);
    }

    return this.loadBinary(result.binary, memory, options);
  }

  /**
   * Load a pre-assembled binary into memory.
   */
  loadBinary(
    binary: LinkedBinary,
    memory: MemorySimulator,
    options: LoadOptions = {}
  ): LoadedProgram {
    const textBase = options.textBase ?? MEMORY_LAYOUT.TEXT_BASE;
    const dataBase = options.dataBase ?? MEMORY_LAYOUT.DATA_BASE;
    const stackTop = options.stackTop ?? MEMORY_LAYOUT.STACK_TOP;

    // Load sections into memory
    const layout = memory.loadProgram(
      binary.textSection,
      binary.dataSection,
      textBase,
      dataBase
    );

    // Convert symbol table to bigint addresses
    // Use >>> 0 to ensure unsigned interpretation of 32-bit addresses
    const symbols = new Map<string, bigint>();
    for (const [name, addr] of binary.symbolTable) {
      symbols.set(name, BigInt(addr >>> 0));
    }

    // Determine entry point
    let entryPoint: bigint;
    if (options.entrySymbol && symbols.has(options.entrySymbol)) {
      entryPoint = symbols.get(options.entrySymbol)!;
    } else if (symbols.has('_start')) {
      entryPoint = symbols.get('_start')!;
    } else if (symbols.has('main')) {
      entryPoint = symbols.get('main')!;
    } else {
      // Default to text section start (use >>> 0 for unsigned conversion)
      entryPoint = BigInt(binary.entryPoint >>> 0);
    }

    return {
      entryPoint,
      textSection: {
        start: layout.textStart,
        end: layout.textEnd,
        size: binary.textSection.length,
      },
      dataSection: {
        start: layout.dataStart,
        end: layout.dataEnd,
        size: binary.dataSection.length,
      },
      symbols,
      stackPointer: stackTop,
    };
  }

  /**
   * Load raw bytes as the text section.
   */
  loadRawBytes(
    bytes: Uint8Array,
    memory: MemorySimulator,
    options: LoadOptions = {}
  ): LoadedProgram {
    const textBase = options.textBase ?? MEMORY_LAYOUT.TEXT_BASE;
    const stackTop = options.stackTop ?? MEMORY_LAYOUT.STACK_TOP;

    // Create text region
    memory.addRegion('text', textBase, BigInt(bytes.length), {
      readable: true,
      writable: false,
      executable: true,
    });

    const textRegion = memory.getRegion('text');
    if (textRegion) {
      textRegion.data.set(bytes);
    }

    // Create stack region
    const stackSize = 0x1_0000n;
    memory.addRegion('stack', stackTop - stackSize, stackSize, {
      readable: true,
      writable: true,
      executable: false,
    });

    return {
      entryPoint: textBase,
      textSection: {
        start: textBase,
        end: textBase + BigInt(bytes.length),
        size: bytes.length,
      },
      dataSection: {
        start: 0n,
        end: 0n,
        size: 0,
      },
      symbols: new Map(),
      stackPointer: stackTop,
    };
  }

  /**
   * Create a simple test program from instruction bytes.
   * Useful for testing individual instructions.
   */
  loadInstructions(
    instructions: number[],
    memory: MemorySimulator,
    options: LoadOptions = {}
  ): LoadedProgram {
    // Convert 32-bit instructions to bytes (little-endian)
    const bytes = new Uint8Array(instructions.length * 4);
    for (let i = 0; i < instructions.length; i++) {
      const insn = instructions[i]!;
      bytes[i * 4] = insn & 0xFF;
      bytes[i * 4 + 1] = (insn >> 8) & 0xFF;
      bytes[i * 4 + 2] = (insn >> 16) & 0xFF;
      bytes[i * 4 + 3] = (insn >> 24) & 0xFF;
    }

    return this.loadRawBytes(bytes, memory, options);
  }

  /**
   * Get the assembler for direct use.
   */
  getAssembler(): Assembler {
    return this.assembler;
  }

  /**
   * Parse and validate source without loading.
   */
  validate(source: string): AssemblerResult {
    return this.assembler.assemble(source);
  }

  /**
   * Disassemble memory contents.
   */
  disassemble(memory: MemorySimulator, start: bigint, count: number): string[] {
    const bytes = memory.readBytes(start, count);
    if (!bytes) {
      return [`<unmapped: 0x${start.toString(16)}>`];
    }

    const lines: string[] = [];
    let pc = start;
    let i = 0;

    while (i < bytes.length) {
      // Read potential instruction
      if (i + 2 > bytes.length) break;

      const low16 = bytes[i]! | (bytes[i + 1]! << 8);

      // Check if compressed (16-bit) or regular (32-bit)
      const isCompressed = (low16 & 0x3) !== 0x3;

      if (isCompressed) {
        const hex = low16.toString(16).padStart(4, '0');
        lines.push(`${pc.toString(16).padStart(16, '0')}: ${hex}      <compressed>`);
        i += 2;
        pc += 2n;
      } else {
        if (i + 4 > bytes.length) break;

        const insn = low16 | (bytes[i + 2]! << 16) | (bytes[i + 3]! << 24);
        const hex = (insn >>> 0).toString(16).padStart(8, '0');
        const disasm = this.disassembleInstruction(insn);
        lines.push(`${pc.toString(16).padStart(16, '0')}: ${hex} ${disasm}`);
        i += 4;
        pc += 4n;
      }
    }

    return lines;
  }

  /**
   * Basic instruction disassembly.
   */
  private disassembleInstruction(insn: number): string {
    const opcode = insn & 0x7F;
    const rd = (insn >> 7) & 0x1F;
    const funct3 = (insn >> 12) & 0x7;
    const rs1 = (insn >> 15) & 0x1F;
    const rs2 = (insn >> 20) & 0x1F;
    const funct7 = (insn >> 25) & 0x7F;

    const reg = (r: number) => `x${r}`;

    switch (opcode) {
      case 0x33: // R-type
        if (funct7 === 0x00) {
          const ops = ['add', 'sll', 'slt', 'sltu', 'xor', 'srl', 'or', 'and'];
          return `${ops[funct3]} ${reg(rd)}, ${reg(rs1)}, ${reg(rs2)}`;
        } else if (funct7 === 0x20) {
          if (funct3 === 0) return `sub ${reg(rd)}, ${reg(rs1)}, ${reg(rs2)}`;
          if (funct3 === 5) return `sra ${reg(rd)}, ${reg(rs1)}, ${reg(rs2)}`;
        }
        break;

      case 0x13: { // I-type
        const imm = (insn >> 20) & 0xFFF;
        const sext = imm & 0x800 ? imm | 0xFFFFF000 : imm;
        const ops = ['addi', 'slli', 'slti', 'sltiu', 'xori', 'srli', 'ori', 'andi'];
        if (funct3 === 1 || funct3 === 5) {
          return `${ops[funct3]} ${reg(rd)}, ${reg(rs1)}, ${imm & 0x3F}`;
        }
        return `${ops[funct3]} ${reg(rd)}, ${reg(rs1)}, ${sext >> 0}`;
      }

      case 0x03: { // Loads
        const imm = (insn >> 20) & 0xFFF;
        const sext = imm & 0x800 ? imm | 0xFFFFF000 : imm;
        const ops = ['lb', 'lh', 'lw', 'ld', 'lbu', 'lhu', 'lwu'];
        return `${ops[funct3] ?? '?'} ${reg(rd)}, ${sext >> 0}(${reg(rs1)})`;
      }

      case 0x23: { // Stores
        const imm = ((insn >> 25) << 5) | ((insn >> 7) & 0x1F);
        const sext = imm & 0x800 ? imm | 0xFFFFF000 : imm;
        const ops = ['sb', 'sh', 'sw', 'sd'];
        return `${ops[funct3] ?? '?'} ${reg(rs2)}, ${sext >> 0}(${reg(rs1)})`;
      }

      case 0x63: { // Branches
        const imm = ((insn >> 31) << 12) | (((insn >> 7) & 1) << 11) |
                   (((insn >> 25) & 0x3F) << 5) | (((insn >> 8) & 0xF) << 1);
        const sext = imm & 0x1000 ? imm | 0xFFFFE000 : imm;
        const ops = ['beq', 'bne', '?', '?', 'blt', 'bge', 'bltu', 'bgeu'];
        return `${ops[funct3]} ${reg(rs1)}, ${reg(rs2)}, ${sext >> 0}`;
      }

      case 0x37: // LUI
        return `lui ${reg(rd)}, ${(insn >>> 12) & 0xFFFFF}`;

      case 0x17: // AUIPC
        return `auipc ${reg(rd)}, ${(insn >>> 12) & 0xFFFFF}`;

      case 0x6F: { // JAL
        const imm = ((insn >> 31) << 20) | (((insn >> 12) & 0xFF) << 12) |
                   (((insn >> 20) & 1) << 11) | (((insn >> 21) & 0x3FF) << 1);
        const sext = imm & 0x100000 ? imm | 0xFFE00000 : imm;
        return `jal ${reg(rd)}, ${sext >> 0}`;
      }

      case 0x67: { // JALR
        const imm = (insn >> 20) & 0xFFF;
        const sext = imm & 0x800 ? imm | 0xFFFFF000 : imm;
        return `jalr ${reg(rd)}, ${sext >> 0}(${reg(rs1)})`;
      }

      case 0x73: // SYSTEM
        if (insn === 0x00000073) return 'ecall';
        if (insn === 0x00100073) return 'ebreak';
        break;
    }

    return `<unknown: 0x${(insn >>> 0).toString(16).padStart(8, '0')}>`;
  }
}

/**
 * Pre-assembled test programs for basic verification.
 */
export const TEST_PROGRAMS = {
  /**
   * Simple ALU test: addi x1, x0, 42
   * Result: x1 = 42
   */
  SIMPLE_ADDI: `
    .text
    .globl _start
_start:
    addi x1, x0, 42
    ebreak
`,

  /**
   * Basic loop: count from 0 to 10
   * Result: x1 = 10
   */
  SIMPLE_LOOP: `
    .text
    .globl _start
_start:
    addi x1, x0, 0      # counter = 0
    addi x2, x0, 10     # limit = 10
loop:
    addi x1, x1, 1      # counter++
    blt x1, x2, loop    # while counter < limit
    ebreak
`,

  /**
   * Fibonacci sequence: compute fib(10)
   * Result: x3 = 55
   */
  FIBONACCI: `
    .text
    .globl _start
_start:
    addi x1, x0, 1      # a = 1
    addi x2, x0, 1      # b = 1
    addi x4, x0, 10     # n = 10
    addi x5, x0, 2      # i = 2
fib_loop:
    add x3, x1, x2      # c = a + b
    mv x1, x2           # a = b
    mv x2, x3           # b = c
    addi x5, x5, 1      # i++
    blt x5, x4, fib_loop
    ebreak
`,

  /**
   * Memory test: store and load
   * Result: x2 = 0x12345678
   */
  MEMORY_TEST: `
    .text
    .globl _start
_start:
    lui x1, 0x12345
    addi x1, x1, 0x678  # x1 = 0x12345678
    lui x3, 0x80100     # x3 = data address
    sw x1, 0(x3)        # store word
    lw x2, 0(x3)        # load word back
    ebreak

    .data
    .align 4
buffer:
    .word 0
`,
} as const;
