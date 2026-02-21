// ABOUTME: Monaco Editor integration for RISC-V assembly and C/C++ editing.
// ABOUTME: Provides syntax highlighting, autocomplete, and inline documentation.

/**
 * Editor language identifiers.
 */
export enum EditorLanguage {
  RISCV_ASM = 'riscv-asm',
  C = 'c',
  CPP = 'cpp',
}

/**
 * Editor configuration.
 */
export interface EditorConfig {
  /** Theme (dark/light) */
  theme: 'dark' | 'light';
  /** Font size in pixels */
  fontSize: number;
  /** Tab size in spaces */
  tabSize: number;
  /** Use spaces for indentation */
  insertSpaces: boolean;
  /** Show line numbers */
  lineNumbers: boolean;
  /** Show minimap */
  minimap: boolean;
  /** Word wrap */
  wordWrap: 'on' | 'off' | 'wordWrapColumn';
  /** Word wrap column */
  wordWrapColumn: number;
  /** Enable autocomplete */
  autocomplete: boolean;
  /** Enable inline documentation */
  inlineHints: boolean;
}

/**
 * Default editor configuration.
 */
export const DEFAULT_EDITOR_CONFIG: EditorConfig = {
  theme: 'dark',
  fontSize: 14,
  tabSize: 4,
  insertSpaces: true,
  lineNumbers: true,
  minimap: true,
  wordWrap: 'on',
  wordWrapColumn: 80,
  autocomplete: true,
  inlineHints: true,
};

/**
 * RISC-V instruction documentation.
 */
interface InstructionDoc {
  /** Instruction mnemonic */
  mnemonic: string;
  /** Instruction format */
  format: string;
  /** Description */
  description: string;
  /** Example usage */
  example: string;
  /** Extension required */
  extension: string;
}

/**
 * RISC-V instruction documentation database.
 */
const RISCV_INSTRUCTIONS: InstructionDoc[] = [
  // RV64I Base
  { mnemonic: 'add', format: 'add rd, rs1, rs2', description: 'Add two registers', example: 'add x1, x2, x3', extension: 'RV64I' },
  { mnemonic: 'sub', format: 'sub rd, rs1, rs2', description: 'Subtract rs2 from rs1', example: 'sub x1, x2, x3', extension: 'RV64I' },
  { mnemonic: 'and', format: 'and rd, rs1, rs2', description: 'Bitwise AND', example: 'and x1, x2, x3', extension: 'RV64I' },
  { mnemonic: 'or', format: 'or rd, rs1, rs2', description: 'Bitwise OR', example: 'or x1, x2, x3', extension: 'RV64I' },
  { mnemonic: 'xor', format: 'xor rd, rs1, rs2', description: 'Bitwise XOR', example: 'xor x1, x2, x3', extension: 'RV64I' },
  { mnemonic: 'sll', format: 'sll rd, rs1, rs2', description: 'Shift left logical', example: 'sll x1, x2, x3', extension: 'RV64I' },
  { mnemonic: 'srl', format: 'srl rd, rs1, rs2', description: 'Shift right logical', example: 'srl x1, x2, x3', extension: 'RV64I' },
  { mnemonic: 'sra', format: 'sra rd, rs1, rs2', description: 'Shift right arithmetic', example: 'sra x1, x2, x3', extension: 'RV64I' },
  { mnemonic: 'slt', format: 'slt rd, rs1, rs2', description: 'Set if less than (signed)', example: 'slt x1, x2, x3', extension: 'RV64I' },
  { mnemonic: 'sltu', format: 'sltu rd, rs1, rs2', description: 'Set if less than (unsigned)', example: 'sltu x1, x2, x3', extension: 'RV64I' },
  { mnemonic: 'addi', format: 'addi rd, rs1, imm', description: 'Add immediate', example: 'addi x1, x2, 10', extension: 'RV64I' },
  { mnemonic: 'andi', format: 'andi rd, rs1, imm', description: 'AND immediate', example: 'andi x1, x2, 0xFF', extension: 'RV64I' },
  { mnemonic: 'ori', format: 'ori rd, rs1, imm', description: 'OR immediate', example: 'ori x1, x2, 0xFF', extension: 'RV64I' },
  { mnemonic: 'xori', format: 'xori rd, rs1, imm', description: 'XOR immediate', example: 'xori x1, x2, 0xFF', extension: 'RV64I' },
  { mnemonic: 'slti', format: 'slti rd, rs1, imm', description: 'Set if less than immediate (signed)', example: 'slti x1, x2, 10', extension: 'RV64I' },
  { mnemonic: 'sltiu', format: 'sltiu rd, rs1, imm', description: 'Set if less than immediate (unsigned)', example: 'sltiu x1, x2, 10', extension: 'RV64I' },
  { mnemonic: 'lui', format: 'lui rd, imm', description: 'Load upper immediate', example: 'lui x1, 0x12345', extension: 'RV64I' },
  { mnemonic: 'auipc', format: 'auipc rd, imm', description: 'Add upper immediate to PC', example: 'auipc x1, 0x1000', extension: 'RV64I' },
  { mnemonic: 'ld', format: 'ld rd, offset(rs1)', description: 'Load doubleword', example: 'ld x1, 0(x2)', extension: 'RV64I' },
  { mnemonic: 'lw', format: 'lw rd, offset(rs1)', description: 'Load word (sign-extended)', example: 'lw x1, 0(x2)', extension: 'RV64I' },
  { mnemonic: 'lh', format: 'lh rd, offset(rs1)', description: 'Load halfword (sign-extended)', example: 'lh x1, 0(x2)', extension: 'RV64I' },
  { mnemonic: 'lb', format: 'lb rd, offset(rs1)', description: 'Load byte (sign-extended)', example: 'lb x1, 0(x2)', extension: 'RV64I' },
  { mnemonic: 'lwu', format: 'lwu rd, offset(rs1)', description: 'Load word unsigned', example: 'lwu x1, 0(x2)', extension: 'RV64I' },
  { mnemonic: 'lhu', format: 'lhu rd, offset(rs1)', description: 'Load halfword unsigned', example: 'lhu x1, 0(x2)', extension: 'RV64I' },
  { mnemonic: 'lbu', format: 'lbu rd, offset(rs1)', description: 'Load byte unsigned', example: 'lbu x1, 0(x2)', extension: 'RV64I' },
  { mnemonic: 'sd', format: 'sd rs2, offset(rs1)', description: 'Store doubleword', example: 'sd x1, 0(x2)', extension: 'RV64I' },
  { mnemonic: 'sw', format: 'sw rs2, offset(rs1)', description: 'Store word', example: 'sw x1, 0(x2)', extension: 'RV64I' },
  { mnemonic: 'sh', format: 'sh rs2, offset(rs1)', description: 'Store halfword', example: 'sh x1, 0(x2)', extension: 'RV64I' },
  { mnemonic: 'sb', format: 'sb rs2, offset(rs1)', description: 'Store byte', example: 'sb x1, 0(x2)', extension: 'RV64I' },
  { mnemonic: 'beq', format: 'beq rs1, rs2, label', description: 'Branch if equal', example: 'beq x1, x2, loop', extension: 'RV64I' },
  { mnemonic: 'bne', format: 'bne rs1, rs2, label', description: 'Branch if not equal', example: 'bne x1, x2, loop', extension: 'RV64I' },
  { mnemonic: 'blt', format: 'blt rs1, rs2, label', description: 'Branch if less than (signed)', example: 'blt x1, x2, loop', extension: 'RV64I' },
  { mnemonic: 'bge', format: 'bge rs1, rs2, label', description: 'Branch if greater or equal (signed)', example: 'bge x1, x2, loop', extension: 'RV64I' },
  { mnemonic: 'bltu', format: 'bltu rs1, rs2, label', description: 'Branch if less than (unsigned)', example: 'bltu x1, x2, loop', extension: 'RV64I' },
  { mnemonic: 'bgeu', format: 'bgeu rs1, rs2, label', description: 'Branch if greater or equal (unsigned)', example: 'bgeu x1, x2, loop', extension: 'RV64I' },
  { mnemonic: 'jal', format: 'jal rd, label', description: 'Jump and link', example: 'jal x1, function', extension: 'RV64I' },
  { mnemonic: 'jalr', format: 'jalr rd, offset(rs1)', description: 'Jump and link register', example: 'jalr x1, 0(x2)', extension: 'RV64I' },
  { mnemonic: 'ecall', format: 'ecall', description: 'Environment call', example: 'ecall', extension: 'RV64I' },
  { mnemonic: 'ebreak', format: 'ebreak', description: 'Environment breakpoint', example: 'ebreak', extension: 'RV64I' },

  // RV64M - Multiply/Divide
  { mnemonic: 'mul', format: 'mul rd, rs1, rs2', description: 'Multiply (low bits)', example: 'mul x1, x2, x3', extension: 'RV64M' },
  { mnemonic: 'mulh', format: 'mulh rd, rs1, rs2', description: 'Multiply high (signed×signed)', example: 'mulh x1, x2, x3', extension: 'RV64M' },
  { mnemonic: 'mulhu', format: 'mulhu rd, rs1, rs2', description: 'Multiply high (unsigned×unsigned)', example: 'mulhu x1, x2, x3', extension: 'RV64M' },
  { mnemonic: 'mulhsu', format: 'mulhsu rd, rs1, rs2', description: 'Multiply high (signed×unsigned)', example: 'mulhsu x1, x2, x3', extension: 'RV64M' },
  { mnemonic: 'div', format: 'div rd, rs1, rs2', description: 'Divide (signed)', example: 'div x1, x2, x3', extension: 'RV64M' },
  { mnemonic: 'divu', format: 'divu rd, rs1, rs2', description: 'Divide (unsigned)', example: 'divu x1, x2, x3', extension: 'RV64M' },
  { mnemonic: 'rem', format: 'rem rd, rs1, rs2', description: 'Remainder (signed)', example: 'rem x1, x2, x3', extension: 'RV64M' },
  { mnemonic: 'remu', format: 'remu rd, rs1, rs2', description: 'Remainder (unsigned)', example: 'remu x1, x2, x3', extension: 'RV64M' },

  // RV64A - Atomics
  { mnemonic: 'lr.d', format: 'lr.d rd, (rs1)', description: 'Load reserved (doubleword)', example: 'lr.d x1, (x2)', extension: 'RV64A' },
  { mnemonic: 'sc.d', format: 'sc.d rd, rs2, (rs1)', description: 'Store conditional (doubleword)', example: 'sc.d x1, x3, (x2)', extension: 'RV64A' },
  { mnemonic: 'amoswap.d', format: 'amoswap.d rd, rs2, (rs1)', description: 'Atomic swap', example: 'amoswap.d x1, x3, (x2)', extension: 'RV64A' },
  { mnemonic: 'amoadd.d', format: 'amoadd.d rd, rs2, (rs1)', description: 'Atomic add', example: 'amoadd.d x1, x3, (x2)', extension: 'RV64A' },
  { mnemonic: 'amoand.d', format: 'amoand.d rd, rs2, (rs1)', description: 'Atomic AND', example: 'amoand.d x1, x3, (x2)', extension: 'RV64A' },
  { mnemonic: 'amoor.d', format: 'amoor.d rd, rs2, (rs1)', description: 'Atomic OR', example: 'amoor.d x1, x3, (x2)', extension: 'RV64A' },
  { mnemonic: 'amoxor.d', format: 'amoxor.d rd, rs2, (rs1)', description: 'Atomic XOR', example: 'amoxor.d x1, x3, (x2)', extension: 'RV64A' },
  { mnemonic: 'amomax.d', format: 'amomax.d rd, rs2, (rs1)', description: 'Atomic max (signed)', example: 'amomax.d x1, x3, (x2)', extension: 'RV64A' },
  { mnemonic: 'amomin.d', format: 'amomin.d rd, rs2, (rs1)', description: 'Atomic min (signed)', example: 'amomin.d x1, x3, (x2)', extension: 'RV64A' },

  // RV64F/D - Floating-Point
  { mnemonic: 'fadd.d', format: 'fadd.d rd, rs1, rs2', description: 'FP add (double)', example: 'fadd.d f1, f2, f3', extension: 'RV64D' },
  { mnemonic: 'fsub.d', format: 'fsub.d rd, rs1, rs2', description: 'FP subtract (double)', example: 'fsub.d f1, f2, f3', extension: 'RV64D' },
  { mnemonic: 'fmul.d', format: 'fmul.d rd, rs1, rs2', description: 'FP multiply (double)', example: 'fmul.d f1, f2, f3', extension: 'RV64D' },
  { mnemonic: 'fdiv.d', format: 'fdiv.d rd, rs1, rs2', description: 'FP divide (double)', example: 'fdiv.d f1, f2, f3', extension: 'RV64D' },
  { mnemonic: 'fsqrt.d', format: 'fsqrt.d rd, rs1', description: 'FP square root (double)', example: 'fsqrt.d f1, f2', extension: 'RV64D' },
  { mnemonic: 'fmadd.d', format: 'fmadd.d rd, rs1, rs2, rs3', description: 'FP fused multiply-add (double)', example: 'fmadd.d f1, f2, f3, f4', extension: 'RV64D' },
  { mnemonic: 'fld', format: 'fld rd, offset(rs1)', description: 'FP load (double)', example: 'fld f1, 0(x2)', extension: 'RV64D' },
  { mnemonic: 'fsd', format: 'fsd rs2, offset(rs1)', description: 'FP store (double)', example: 'fsd f1, 0(x2)', extension: 'RV64D' },

  // RV64V - Vector
  { mnemonic: 'vsetvli', format: 'vsetvli rd, rs1, vtypei', description: 'Set vector length immediate', example: 'vsetvli t0, a0, e32, m4', extension: 'RV64V' },
  { mnemonic: 'vle32.v', format: 'vle32.v vd, (rs1)', description: 'Vector load (32-bit elements)', example: 'vle32.v v1, (a0)', extension: 'RV64V' },
  { mnemonic: 'vse32.v', format: 'vse32.v vs3, (rs1)', description: 'Vector store (32-bit elements)', example: 'vse32.v v1, (a0)', extension: 'RV64V' },
  { mnemonic: 'vadd.vv', format: 'vadd.vv vd, vs2, vs1', description: 'Vector add (vector-vector)', example: 'vadd.vv v1, v2, v3', extension: 'RV64V' },
  { mnemonic: 'vmul.vv', format: 'vmul.vv vd, vs2, vs1', description: 'Vector multiply (vector-vector)', example: 'vmul.vv v1, v2, v3', extension: 'RV64V' },
  { mnemonic: 'vredsum.vs', format: 'vredsum.vs vd, vs2, vs1', description: 'Vector reduction sum', example: 'vredsum.vs v0, v1, v0', extension: 'RV64V' },
];

/**
 * RISC-V register names.
 */
const RISCV_REGISTERS = [
  { name: 'x0', alias: 'zero', description: 'Hard-wired zero' },
  { name: 'x1', alias: 'ra', description: 'Return address' },
  { name: 'x2', alias: 'sp', description: 'Stack pointer' },
  { name: 'x3', alias: 'gp', description: 'Global pointer' },
  { name: 'x4', alias: 'tp', description: 'Thread pointer' },
  { name: 'x5', alias: 't0', description: 'Temporary/alternate link' },
  { name: 'x6', alias: 't1', description: 'Temporary' },
  { name: 'x7', alias: 't2', description: 'Temporary' },
  { name: 'x8', alias: 's0/fp', description: 'Saved/frame pointer' },
  { name: 'x9', alias: 's1', description: 'Saved register' },
  { name: 'x10', alias: 'a0', description: 'Function argument/return value' },
  { name: 'x11', alias: 'a1', description: 'Function argument/return value' },
  { name: 'x12', alias: 'a2', description: 'Function argument' },
  { name: 'x13', alias: 'a3', description: 'Function argument' },
  { name: 'x14', alias: 'a4', description: 'Function argument' },
  { name: 'x15', alias: 'a5', description: 'Function argument' },
  { name: 'x16', alias: 'a6', description: 'Function argument' },
  { name: 'x17', alias: 'a7', description: 'Function argument' },
  { name: 'x18', alias: 's2', description: 'Saved register' },
  { name: 'x19', alias: 's3', description: 'Saved register' },
  { name: 'x20', alias: 's4', description: 'Saved register' },
  { name: 'x21', alias: 's5', description: 'Saved register' },
  { name: 'x22', alias: 's6', description: 'Saved register' },
  { name: 'x23', alias: 's7', description: 'Saved register' },
  { name: 'x24', alias: 's8', description: 'Saved register' },
  { name: 'x25', alias: 's9', description: 'Saved register' },
  { name: 'x26', alias: 's10', description: 'Saved register' },
  { name: 'x27', alias: 's11', description: 'Saved register' },
  { name: 'x28', alias: 't3', description: 'Temporary' },
  { name: 'x29', alias: 't4', description: 'Temporary' },
  { name: 'x30', alias: 't5', description: 'Temporary' },
  { name: 'x31', alias: 't6', description: 'Temporary' },
];

/**
 * Editor marker (error, warning, etc.).
 */
export interface EditorMarker {
  /** Start line (1-indexed) */
  startLine: number;
  /** Start column (1-indexed) */
  startColumn: number;
  /** End line */
  endLine: number;
  /** End column */
  endColumn: number;
  /** Message */
  message: string;
  /** Severity */
  severity: 'error' | 'warning' | 'info' | 'hint';
}

/**
 * Completion item for autocomplete.
 */
export interface CompletionItem {
  /** Display label */
  label: string;
  /** Kind of completion */
  kind: 'keyword' | 'function' | 'variable' | 'constant' | 'snippet';
  /** Text to insert */
  insertText: string;
  /** Documentation */
  documentation?: string;
  /** Sort order */
  sortText?: string;
}

/**
 * Monaco Editor wrapper.
 *
 * Provides RISC-V assembly and C/C++ editing with:
 * - Syntax highlighting
 * - Autocomplete
 * - Inline documentation
 * - Error markers
 */
export class MonacoEditor {
  private config: EditorConfig;
  private instructionMap: Map<string, InstructionDoc> = new Map();

  constructor(config: Partial<EditorConfig> = {}) {
    this.config = { ...DEFAULT_EDITOR_CONFIG, ...config };
    this.buildInstructionMap();
  }

  /**
   * Build instruction lookup map.
   */
  private buildInstructionMap(): void {
    for (const inst of RISCV_INSTRUCTIONS) {
      this.instructionMap.set(inst.mnemonic.toLowerCase(), inst);
    }
  }

  /**
   * Get RISC-V syntax highlighting tokens.
   */
  getRISCVTokens(): { keywords: string[]; registers: string[]; directives: string[] } {
    return {
      keywords: RISCV_INSTRUCTIONS.map((i) => i.mnemonic),
      registers: [
        ...RISCV_REGISTERS.map((r) => r.name),
        ...RISCV_REGISTERS.map((r) => r.alias),
        // FP registers
        'f0', 'f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7',
        'f8', 'f9', 'f10', 'f11', 'f12', 'f13', 'f14', 'f15',
        'f16', 'f17', 'f18', 'f19', 'f20', 'f21', 'f22', 'f23',
        'f24', 'f25', 'f26', 'f27', 'f28', 'f29', 'f30', 'f31',
        'ft0', 'ft1', 'ft2', 'ft3', 'ft4', 'ft5', 'ft6', 'ft7',
        'fs0', 'fs1', 'fa0', 'fa1', 'fa2', 'fa3', 'fa4', 'fa5',
        'fa6', 'fa7', 'fs2', 'fs3', 'fs4', 'fs5', 'fs6', 'fs7',
        'fs8', 'fs9', 'fs10', 'fs11', 'ft8', 'ft9', 'ft10', 'ft11',
        // Vector registers
        'v0', 'v1', 'v2', 'v3', 'v4', 'v5', 'v6', 'v7',
        'v8', 'v9', 'v10', 'v11', 'v12', 'v13', 'v14', 'v15',
        'v16', 'v17', 'v18', 'v19', 'v20', 'v21', 'v22', 'v23',
        'v24', 'v25', 'v26', 'v27', 'v28', 'v29', 'v30', 'v31',
      ],
      directives: [
        '.text', '.data', '.bss', '.rodata',
        '.section', '.global', '.globl', '.local',
        '.align', '.balign', '.p2align',
        '.byte', '.half', '.word', '.dword', '.quad',
        '.ascii', '.asciz', '.string',
        '.zero', '.space', '.fill',
        '.equ', '.set', '.equiv',
        '.include', '.incbin',
        '.macro', '.endm', '.exitm',
        '.if', '.ifdef', '.ifndef', '.else', '.elseif', '.endif',
        '.option',
      ],
    };
  }

  /**
   * Get completions for RISC-V assembly at a position.
   */
  getCompletions(
    text: string,
    line: number,
    column: number
  ): CompletionItem[] {
    const lines = text.split('\n');
    const currentLine = lines[line - 1] ?? '';
    const beforeCursor = currentLine.substring(0, column - 1);
    const completions: CompletionItem[] = [];

    // Check if we're at the start of a line (instruction)
    const trimmed = beforeCursor.trim();
    const isStartOfInstruction = trimmed === '' || trimmed.endsWith(':');

    if (isStartOfInstruction || /^\s*[a-z]*$/i.test(beforeCursor)) {
      // Suggest instructions
      for (const inst of RISCV_INSTRUCTIONS) {
        completions.push({
          label: inst.mnemonic,
          kind: 'keyword',
          insertText: inst.mnemonic,
          documentation: `${inst.description}\n\nFormat: ${inst.format}\nExample: ${inst.example}\nExtension: ${inst.extension}`,
          sortText: '0' + inst.mnemonic,
        });
      }
    }

    // Check if we might be typing a register
    if (/[,\s(][xfva]?\d*$/i.test(beforeCursor)) {
      for (const reg of RISCV_REGISTERS) {
        completions.push({
          label: reg.name,
          kind: 'variable',
          insertText: reg.name,
          documentation: `${reg.alias} - ${reg.description}`,
          sortText: '1' + reg.name,
        });
        completions.push({
          label: reg.alias,
          kind: 'variable',
          insertText: reg.alias,
          documentation: `${reg.name} - ${reg.description}`,
          sortText: '1' + reg.alias,
        });
      }
    }

    // Check if we might be typing a directive
    if (/^\s*\./.test(beforeCursor)) {
      const tokens = this.getRISCVTokens();
      for (const dir of tokens.directives) {
        completions.push({
          label: dir,
          kind: 'keyword',
          insertText: dir,
          documentation: `Assembler directive: ${dir}`,
          sortText: '2' + dir,
        });
      }
    }

    return completions;
  }

  /**
   * Get hover documentation for a symbol at position.
   */
  getHoverDocumentation(
    text: string,
    line: number,
    column: number
  ): { content: string; range: { startColumn: number; endColumn: number } } | null {
    const lines = text.split('\n');
    const currentLine = lines[line - 1] ?? '';

    // Find word at position
    let start = column - 1;
    let end = column - 1;

    while (start > 0 && /[a-z0-9_.]/i.test(currentLine[start - 1] ?? '')) {
      start--;
    }
    while (end < currentLine.length && /[a-z0-9_.]/i.test(currentLine[end] ?? '')) {
      end++;
    }

    const word = currentLine.substring(start, end).toLowerCase();

    // Check if it's an instruction
    const inst = this.instructionMap.get(word);
    if (inst) {
      return {
        content: `**${inst.mnemonic.toUpperCase()}** (${inst.extension})\n\n${inst.description}\n\n\`\`\`\n${inst.format}\n\`\`\`\n\nExample: \`${inst.example}\``,
        range: { startColumn: start + 1, endColumn: end + 1 },
      };
    }

    // Check if it's a register
    for (const reg of RISCV_REGISTERS) {
      if (reg.name === word || reg.alias === word || reg.alias.startsWith(word + '/')) {
        return {
          content: `**${reg.name}** (${reg.alias})\n\n${reg.description}`,
          range: { startColumn: start + 1, endColumn: end + 1 },
        };
      }
    }

    return null;
  }

  /**
   * Get editor configuration.
   */
  getConfig(): EditorConfig {
    return { ...this.config };
  }

  /**
   * Update editor configuration.
   */
  setConfig(config: Partial<EditorConfig>): void {
    this.config = { ...this.config, ...config };
  }

  /**
   * Generate Monaco language definition for RISC-V assembly.
   */
  getMonacoLanguageDefinition(): object {
    const tokens = this.getRISCVTokens();

    return {
      defaultToken: '',
      ignoreCase: true,
      tokenizer: {
        root: [
          // Comments
          [/#.*$/, 'comment'],
          [/\/\/.*$/, 'comment'],
          [/\/\*/, 'comment', '@comment'],

          // Labels
          [/^[a-z_][a-z0-9_]*:/i, 'type.identifier'],

          // Directives
          [/\.[a-z_]+/i, 'keyword.directive'],

          // Numbers
          [/0x[0-9a-f]+/i, 'number.hex'],
          [/0b[01]+/i, 'number.binary'],
          [/-?[0-9]+/, 'number'],

          // Strings
          [/"([^"\\]|\\.)*$/, 'string.invalid'],
          [/"/, 'string', '@string'],

          // Registers (matched before identifiers)
          [new RegExp(`\\b(${tokens.registers.join('|')})\\b`, 'i'), 'variable.register'],

          // Instructions
          [new RegExp(`\\b(${tokens.keywords.join('|')})\\b`, 'i'), 'keyword.instruction'],

          // Identifiers (labels, symbols)
          [/[a-z_][a-z0-9_]*/i, 'identifier'],

          // Punctuation
          [/[(),]/, 'delimiter'],
        ],
        comment: [
          [/[^/*]+/, 'comment'],
          [/\*\//, 'comment', '@pop'],
          [/[/*]/, 'comment'],
        ],
        string: [
          [/[^\\"]+/, 'string'],
          [/\\./, 'string.escape'],
          [/"/, 'string', '@pop'],
        ],
      },
    };
  }

  /**
   * Generate Monaco theme for CPU simulator.
   */
  getMonacoTheme(isDark: boolean): object {
    if (isDark) {
      return {
        base: 'vs-dark',
        inherit: true,
        rules: [
          { token: 'comment', foreground: '6A9955', fontStyle: 'italic' },
          { token: 'keyword.instruction', foreground: '569CD6', fontStyle: 'bold' },
          { token: 'keyword.directive', foreground: 'C586C0' },
          { token: 'variable.register', foreground: '9CDCFE' },
          { token: 'number', foreground: 'B5CEA8' },
          { token: 'number.hex', foreground: 'B5CEA8' },
          { token: 'number.binary', foreground: 'B5CEA8' },
          { token: 'string', foreground: 'CE9178' },
          { token: 'string.escape', foreground: 'D7BA7D' },
          { token: 'type.identifier', foreground: '4EC9B0' },
          { token: 'identifier', foreground: 'DCDCAA' },
        ],
        colors: {
          'editor.background': '#1E1E1E',
          'editor.foreground': '#D4D4D4',
          'editorLineNumber.foreground': '#858585',
          'editorCursor.foreground': '#AEAFAD',
          'editor.selectionBackground': '#264F78',
        },
      };
    } else {
      return {
        base: 'vs',
        inherit: true,
        rules: [
          { token: 'comment', foreground: '008000', fontStyle: 'italic' },
          { token: 'keyword.instruction', foreground: '0000FF', fontStyle: 'bold' },
          { token: 'keyword.directive', foreground: 'AF00DB' },
          { token: 'variable.register', foreground: '001080' },
          { token: 'number', foreground: '098658' },
          { token: 'number.hex', foreground: '098658' },
          { token: 'number.binary', foreground: '098658' },
          { token: 'string', foreground: 'A31515' },
          { token: 'string.escape', foreground: 'EE0000' },
          { token: 'type.identifier', foreground: '267F99' },
          { token: 'identifier', foreground: '795E26' },
        ],
        colors: {
          'editor.background': '#FFFFFF',
          'editor.foreground': '#000000',
        },
      };
    }
  }
}

/**
 * Create a new Monaco editor wrapper.
 */
export function createMonacoEditor(
  config: Partial<EditorConfig> = {}
): MonacoEditor {
  return new MonacoEditor(config);
}
