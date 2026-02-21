// ABOUTME: Instruction table mapping mnemonics to encoding information.
// ABOUTME: Bridges between assembler syntax and machine code encoding.

import type { InstructionFormat, OperandType, Extension } from '../types';
import {
  ALL_INSTRUCTIONS,
  type InstructionDef as ISAInstructionDef,
} from '../../riscv/isa/instructions';
import { ALL_VECTOR_INSTRUCTIONS } from '../../riscv/isa/vector';

/**
 * Assembler instruction definition with operand specifications.
 */
export interface AssemblerInstructionDef {
  mnemonic: string;
  format: InstructionFormat;
  opcode: number;
  funct3?: number;
  funct7?: number;
  funct5?: number;
  operands: OperandPattern[];
  extensions: Extension[];
  description: string;
  isPseudo?: boolean;
  expandsTo?: string[];  // For pseudo-instructions
}

/**
 * Operand pattern for instruction matching.
 */
export interface OperandPattern {
  type: OperandType;
  name: string;
  bits?: number;       // Bit width for immediates
  signed?: boolean;    // Whether immediate is signed
  shiftLeft?: number;  // Left shift for immediate (e.g., branches shift by 1)
  optional?: boolean;
}

/**
 * Convert ISA instruction category to extension.
 */
function categoryToExtension(category: string): Extension[] {
  switch (category) {
    case 'RV64I': return ['I'];
    case 'M': return ['M'];
    case 'A': return ['A'];
    case 'F': return ['F'];
    case 'D': return ['D'];
    case 'C': return ['C'];
    case 'Zicsr': return ['Zicsr'];
    case 'Zifencei': return ['Zifencei'];
    case 'V': return ['V'];
    default: return ['I'];
  }
}

/**
 * Get operand patterns for an instruction based on its format and category.
 */
function getOperandPatterns(instr: ISAInstructionDef): OperandPattern[] {
  const mnemonic = instr.mnemonic.toLowerCase();

  // Special cases for specific instructions
  switch (mnemonic) {
    // Load instructions: rd, offset(rs1)
    case 'lb': case 'lh': case 'lw': case 'ld':
    case 'lbu': case 'lhu': case 'lwu':
      return [
        { type: 'rd', name: 'rd' },
        { type: 'memory', name: 'offset(rs1)' },
      ];

    // FP load instructions
    case 'flw': case 'fld':
      return [
        { type: 'fd', name: 'fd' },
        { type: 'memory', name: 'offset(rs1)' },
      ];

    // Store instructions: rs2, offset(rs1)
    case 'sb': case 'sh': case 'sw': case 'sd':
      return [
        { type: 'rs2', name: 'rs2' },
        { type: 'memory', name: 'offset(rs1)' },
      ];

    // FP store instructions
    case 'fsw': case 'fsd':
      return [
        { type: 'fs2', name: 'fs2' },
        { type: 'memory', name: 'offset(rs1)' },
      ];

    // Branch instructions: rs1, rs2, offset
    case 'beq': case 'bne': case 'blt': case 'bge':
    case 'bltu': case 'bgeu':
      return [
        { type: 'rs1', name: 'rs1' },
        { type: 'rs2', name: 'rs2' },
        { type: 'label', name: 'offset', bits: 13, signed: true, shiftLeft: 1 },
      ];

    // JAL: rd, offset
    case 'jal':
      return [
        { type: 'rd', name: 'rd' },
        { type: 'label', name: 'offset', bits: 21, signed: true, shiftLeft: 1 },
      ];

    // JALR: rd, rs1, offset or rd, offset(rs1)
    case 'jalr':
      return [
        { type: 'rd', name: 'rd' },
        { type: 'memory', name: 'offset(rs1)' },
      ];

    // LUI/AUIPC: rd, imm20
    case 'lui': case 'auipc':
      return [
        { type: 'rd', name: 'rd' },
        { type: 'imm20', name: 'imm', bits: 20 },
      ];

    // CSR instructions
    case 'csrrw': case 'csrrs': case 'csrrc':
      return [
        { type: 'rd', name: 'rd' },
        { type: 'csr', name: 'csr' },
        { type: 'rs1', name: 'rs1' },
      ];
    case 'csrrwi': case 'csrrsi': case 'csrrci':
      return [
        { type: 'rd', name: 'rd' },
        { type: 'csr', name: 'csr' },
        { type: 'zimm', name: 'zimm', bits: 5 },
      ];

    // System instructions
    case 'ecall': case 'ebreak': case 'fence.i':
      return [];

    case 'fence':
      return [
        { type: 'imm5', name: 'pred', bits: 4, optional: true },
        { type: 'imm5', name: 'succ', bits: 4, optional: true },
      ];
  }

  // Format-based default patterns
  switch (instr.format) {
    case 'R':
      // Check for specific R-type variations
      if (mnemonic.startsWith('f') && !mnemonic.startsWith('fence')) {
        // FP R-type: fd, fs1, fs2
        if (mnemonic.includes('.s') || mnemonic.includes('.d')) {
          if (mnemonic.startsWith('fcvt') || mnemonic.startsWith('fmv')) {
            // Conversion instructions have varied patterns
            if (mnemonic.includes('.w.') || mnemonic.includes('.l.')) {
              return [
                { type: 'rd', name: 'rd' },
                { type: 'fs1', name: 'fs1' },
                { type: 'rm', name: 'rm', optional: true },
              ];
            } else if (mnemonic.includes('.s.w') || mnemonic.includes('.d.w') ||
                       mnemonic.includes('.s.l') || mnemonic.includes('.d.l')) {
              return [
                { type: 'fd', name: 'fd' },
                { type: 'rs1', name: 'rs1' },
                { type: 'rm', name: 'rm', optional: true },
              ];
            }
          }
          if (mnemonic.startsWith('feq') || mnemonic.startsWith('flt') || mnemonic.startsWith('fle')) {
            return [
              { type: 'rd', name: 'rd' },
              { type: 'fs1', name: 'fs1' },
              { type: 'fs2', name: 'fs2' },
            ];
          }
          if (mnemonic.startsWith('fclass')) {
            return [
              { type: 'rd', name: 'rd' },
              { type: 'fs1', name: 'fs1' },
            ];
          }
          if (mnemonic.startsWith('fsqrt')) {
            return [
              { type: 'fd', name: 'fd' },
              { type: 'fs1', name: 'fs1' },
              { type: 'rm', name: 'rm', optional: true },
            ];
          }
          return [
            { type: 'fd', name: 'fd' },
            { type: 'fs1', name: 'fs1' },
            { type: 'fs2', name: 'fs2' },
            { type: 'rm', name: 'rm', optional: true },
          ];
        }
      }
      // Atomic instructions
      if (mnemonic.startsWith('lr.')) {
        return [
          { type: 'rd', name: 'rd' },
          { type: 'memory', name: '(rs1)' },
          { type: 'aqrl', name: 'aqrl', optional: true },
        ];
      }
      if (mnemonic.startsWith('sc.') || mnemonic.startsWith('amo')) {
        return [
          { type: 'rd', name: 'rd' },
          { type: 'rs2', name: 'rs2' },
          { type: 'memory', name: '(rs1)' },
          { type: 'aqrl', name: 'aqrl', optional: true },
        ];
      }
      // Standard R-type: rd, rs1, rs2
      return [
        { type: 'rd', name: 'rd' },
        { type: 'rs1', name: 'rs1' },
        { type: 'rs2', name: 'rs2' },
      ];

    case 'I':
      // Shift instructions use shamt
      if (mnemonic.includes('slli') || mnemonic.includes('srli') || mnemonic.includes('srai')) {
        return [
          { type: 'rd', name: 'rd' },
          { type: 'rs1', name: 'rs1' },
          { type: 'imm6', name: 'shamt', bits: 6 },
        ];
      }
      // Standard I-type: rd, rs1, imm12
      return [
        { type: 'rd', name: 'rd' },
        { type: 'rs1', name: 'rs1' },
        { type: 'imm12', name: 'imm', bits: 12, signed: true },
      ];

    case 'S':
      return [
        { type: 'rs2', name: 'rs2' },
        { type: 'memory', name: 'offset(rs1)' },
      ];

    case 'B':
      return [
        { type: 'rs1', name: 'rs1' },
        { type: 'rs2', name: 'rs2' },
        { type: 'label', name: 'offset', bits: 13, signed: true, shiftLeft: 1 },
      ];

    case 'U':
      return [
        { type: 'rd', name: 'rd' },
        { type: 'imm20', name: 'imm', bits: 20 },
      ];

    case 'J':
      return [
        { type: 'rd', name: 'rd' },
        { type: 'label', name: 'offset', bits: 21, signed: true, shiftLeft: 1 },
      ];

    case 'R4':
      // FP fused multiply-add: fd, fs1, fs2, fs3
      return [
        { type: 'fd', name: 'fd' },
        { type: 'fs1', name: 'fs1' },
        { type: 'fs2', name: 'fs2' },
        { type: 'fs3', name: 'fs3' },
        { type: 'rm', name: 'rm', optional: true },
      ];

    case 'C':
      // Compressed instructions have varied patterns
      return getCompressedOperandPatterns(mnemonic);

    default:
      return [];
  }
}

/**
 * Get operand patterns for compressed instructions.
 */
function getCompressedOperandPatterns(mnemonic: string): OperandPattern[] {
  switch (mnemonic) {
    case 'c.addi4spn':
      return [
        { type: 'rd', name: 'rd' },
        { type: 'imm12', name: 'imm', bits: 10 },
      ];
    case 'c.lw': case 'c.ld': case 'c.fld':
      return [
        { type: 'rd', name: 'rd' },
        { type: 'memory', name: 'offset(rs1)' },
      ];
    case 'c.sw': case 'c.sd': case 'c.fsd':
      return [
        { type: 'rs2', name: 'rs2' },
        { type: 'memory', name: 'offset(rs1)' },
      ];
    case 'c.nop':
      return [];
    case 'c.addi': case 'c.addiw':
      return [
        { type: 'rd', name: 'rd' },
        { type: 'imm6', name: 'imm', bits: 6, signed: true },
      ];
    case 'c.li':
      return [
        { type: 'rd', name: 'rd' },
        { type: 'imm6', name: 'imm', bits: 6, signed: true },
      ];
    case 'c.addi16sp':
      return [
        { type: 'imm12', name: 'imm', bits: 10, signed: true },
      ];
    case 'c.lui':
      return [
        { type: 'rd', name: 'rd' },
        { type: 'imm20', name: 'imm', bits: 6, signed: true },
      ];
    case 'c.srli': case 'c.srai': case 'c.slli':
      return [
        { type: 'rd', name: 'rd' },
        { type: 'imm6', name: 'shamt', bits: 6 },
      ];
    case 'c.andi':
      return [
        { type: 'rd', name: 'rd' },
        { type: 'imm6', name: 'imm', bits: 6, signed: true },
      ];
    case 'c.sub': case 'c.xor': case 'c.or': case 'c.and':
    case 'c.subw': case 'c.addw':
      return [
        { type: 'rd', name: 'rd' },
        { type: 'rs2', name: 'rs2' },
      ];
    case 'c.j':
      return [
        { type: 'label', name: 'offset', bits: 12, signed: true, shiftLeft: 1 },
      ];
    case 'c.beqz': case 'c.bnez':
      return [
        { type: 'rs1', name: 'rs1' },
        { type: 'label', name: 'offset', bits: 9, signed: true, shiftLeft: 1 },
      ];
    case 'c.lwsp': case 'c.ldsp': case 'c.fldsp':
      return [
        { type: 'rd', name: 'rd' },
        { type: 'memory', name: 'offset(sp)' },
      ];
    case 'c.swsp': case 'c.sdsp': case 'c.fsdsp':
      return [
        { type: 'rs2', name: 'rs2' },
        { type: 'memory', name: 'offset(sp)' },
      ];
    case 'c.jr':
      return [
        { type: 'rs1', name: 'rs1' },
      ];
    case 'c.mv':
      return [
        { type: 'rd', name: 'rd' },
        { type: 'rs2', name: 'rs2' },
      ];
    case 'c.ebreak':
      return [];
    case 'c.jalr':
      return [
        { type: 'rs1', name: 'rs1' },
      ];
    case 'c.add':
      return [
        { type: 'rd', name: 'rd' },
        { type: 'rs2', name: 'rs2' },
      ];
    default:
      return [];
  }
}

/**
 * Build assembler instruction definition from ISA definition.
 */
function buildAssemblerDef(instr: ISAInstructionDef): AssemblerInstructionDef {
  return {
    mnemonic: instr.mnemonic.toLowerCase(),
    format: instr.format,
    opcode: instr.opcode,
    funct3: instr.funct3,
    funct7: instr.funct7,
    funct5: instr.funct5,
    operands: getOperandPatterns(instr),
    extensions: categoryToExtension(instr.category),
    description: instr.description,
  };
}

/**
 * Build instruction table from ISA definitions.
 */
function buildInstructionTable(): Map<string, AssemblerInstructionDef> {
  const table = new Map<string, AssemblerInstructionDef>();

  // Add all non-vector instructions
  for (const instr of ALL_INSTRUCTIONS) {
    const def = buildAssemblerDef(instr);
    table.set(def.mnemonic, def);
  }

  // Add vector instructions
  for (const instr of ALL_VECTOR_INSTRUCTIONS) {
    const def = buildAssemblerDef(instr as ISAInstructionDef);
    def.extensions = ['V'];
    // Vector instructions have special operand patterns
    def.operands = getVectorOperandPatterns(def.mnemonic);
    table.set(def.mnemonic, def);
  }

  // Add common pseudo-instructions
  addPseudoInstructions(table);

  return table;
}

/**
 * Get operand patterns for vector instructions.
 */
function getVectorOperandPatterns(mnemonic: string): OperandPattern[] {
  // Vector configuration
  if (mnemonic === 'vsetvli' || mnemonic === 'vsetivli') {
    return [
      { type: 'rd', name: 'rd' },
      { type: 'rs1', name: 'rs1' },
      { type: 'imm12', name: 'vtypei', bits: 11 },
    ];
  }
  if (mnemonic === 'vsetvl') {
    return [
      { type: 'rd', name: 'rd' },
      { type: 'rs1', name: 'rs1' },
      { type: 'rs2', name: 'rs2' },
    ];
  }

  // Vector loads
  if (mnemonic.startsWith('vl') && mnemonic.endsWith('.v')) {
    return [
      { type: 'vd', name: 'vd' },
      { type: 'memory', name: '(rs1)' },
      { type: 'vm', name: 'vm', optional: true },
    ];
  }

  // Vector stores
  if (mnemonic.startsWith('vs') && mnemonic.endsWith('.v')) {
    return [
      { type: 'vs3', name: 'vs3' },
      { type: 'memory', name: '(rs1)' },
      { type: 'vm', name: 'vm', optional: true },
    ];
  }

  // Vector-Vector operations
  if (mnemonic.endsWith('.vv')) {
    return [
      { type: 'vd', name: 'vd' },
      { type: 'vs2', name: 'vs2' },
      { type: 'vs1', name: 'vs1' },
      { type: 'vm', name: 'vm', optional: true },
    ];
  }

  // Vector-Scalar operations
  if (mnemonic.endsWith('.vx')) {
    return [
      { type: 'vd', name: 'vd' },
      { type: 'vs2', name: 'vs2' },
      { type: 'rs1', name: 'rs1' },
      { type: 'vm', name: 'vm', optional: true },
    ];
  }

  // Vector-Immediate operations
  if (mnemonic.endsWith('.vi')) {
    return [
      { type: 'vd', name: 'vd' },
      { type: 'vs2', name: 'vs2' },
      { type: 'imm5', name: 'imm', bits: 5, signed: true },
      { type: 'vm', name: 'vm', optional: true },
    ];
  }

  // Vector-FP operations
  if (mnemonic.endsWith('.vf')) {
    return [
      { type: 'vd', name: 'vd' },
      { type: 'vs2', name: 'vs2' },
      { type: 'fs1', name: 'fs1' },
      { type: 'vm', name: 'vm', optional: true },
    ];
  }

  // Reduction operations
  if (mnemonic.endsWith('.vs')) {
    return [
      { type: 'vd', name: 'vd' },
      { type: 'vs2', name: 'vs2' },
      { type: 'vs1', name: 'vs1' },
      { type: 'vm', name: 'vm', optional: true },
    ];
  }

  // Mask operations
  if (mnemonic.endsWith('.mm') || mnemonic.endsWith('.m')) {
    return [
      { type: 'vd', name: 'vd' },
      { type: 'vs2', name: 'vs2' },
      { type: 'vs1', name: 'vs1', optional: true },
    ];
  }

  return [];
}

/**
 * Add pseudo-instructions to the table.
 */
function addPseudoInstructions(table: Map<string, AssemblerInstructionDef>): void {
  // nop = addi x0, x0, 0
  table.set('nop', {
    mnemonic: 'nop',
    format: 'I',
    opcode: 0b0010011,
    funct3: 0b000,
    operands: [],
    extensions: ['I'],
    description: 'No operation',
    isPseudo: true,
    expandsTo: ['addi x0, x0, 0'],
  });

  // li rd, imm = lui + addi (or just addi for small immediates)
  table.set('li', {
    mnemonic: 'li',
    format: 'I',
    opcode: 0,
    operands: [
      { type: 'rd', name: 'rd' },
      { type: 'imm12', name: 'imm', bits: 64, signed: true },
    ],
    extensions: ['I'],
    description: 'Load immediate',
    isPseudo: true,
  });

  // la rd, symbol = auipc + addi
  table.set('la', {
    mnemonic: 'la',
    format: 'I',
    opcode: 0,
    operands: [
      { type: 'rd', name: 'rd' },
      { type: 'label', name: 'symbol' },
    ],
    extensions: ['I'],
    description: 'Load address',
    isPseudo: true,
  });

  // mv rd, rs = addi rd, rs, 0
  table.set('mv', {
    mnemonic: 'mv',
    format: 'I',
    opcode: 0b0010011,
    funct3: 0b000,
    operands: [
      { type: 'rd', name: 'rd' },
      { type: 'rs1', name: 'rs' },
    ],
    extensions: ['I'],
    description: 'Move register',
    isPseudo: true,
    expandsTo: ['addi rd, rs, 0'],
  });

  // not rd, rs = xori rd, rs, -1
  table.set('not', {
    mnemonic: 'not',
    format: 'I',
    opcode: 0b0010011,
    funct3: 0b100,
    operands: [
      { type: 'rd', name: 'rd' },
      { type: 'rs1', name: 'rs' },
    ],
    extensions: ['I'],
    description: 'Ones complement',
    isPseudo: true,
    expandsTo: ['xori rd, rs, -1'],
  });

  // neg rd, rs = sub rd, x0, rs
  table.set('neg', {
    mnemonic: 'neg',
    format: 'R',
    opcode: 0b0110011,
    funct3: 0b000,
    funct7: 0b0100000,
    operands: [
      { type: 'rd', name: 'rd' },
      { type: 'rs2', name: 'rs' },
    ],
    extensions: ['I'],
    description: 'Twos complement',
    isPseudo: true,
    expandsTo: ['sub rd, x0, rs'],
  });

  // seqz rd, rs = sltiu rd, rs, 1
  table.set('seqz', {
    mnemonic: 'seqz',
    format: 'I',
    opcode: 0b0010011,
    funct3: 0b011,
    operands: [
      { type: 'rd', name: 'rd' },
      { type: 'rs1', name: 'rs' },
    ],
    extensions: ['I'],
    description: 'Set if equal to zero',
    isPseudo: true,
    expandsTo: ['sltiu rd, rs, 1'],
  });

  // snez rd, rs = sltu rd, x0, rs
  table.set('snez', {
    mnemonic: 'snez',
    format: 'R',
    opcode: 0b0110011,
    funct3: 0b011,
    operands: [
      { type: 'rd', name: 'rd' },
      { type: 'rs2', name: 'rs' },
    ],
    extensions: ['I'],
    description: 'Set if not equal to zero',
    isPseudo: true,
    expandsTo: ['sltu rd, x0, rs'],
  });

  // j offset = jal x0, offset
  table.set('j', {
    mnemonic: 'j',
    format: 'J',
    opcode: 0b1101111,
    operands: [
      { type: 'label', name: 'offset', bits: 21, signed: true, shiftLeft: 1 },
    ],
    extensions: ['I'],
    description: 'Jump',
    isPseudo: true,
    expandsTo: ['jal x0, offset'],
  });

  // jr rs = jalr x0, rs, 0
  table.set('jr', {
    mnemonic: 'jr',
    format: 'I',
    opcode: 0b1100111,
    funct3: 0b000,
    operands: [
      { type: 'rs1', name: 'rs' },
    ],
    extensions: ['I'],
    description: 'Jump register',
    isPseudo: true,
    expandsTo: ['jalr x0, rs, 0'],
  });

  // ret = jalr x0, ra, 0
  table.set('ret', {
    mnemonic: 'ret',
    format: 'I',
    opcode: 0b1100111,
    funct3: 0b000,
    operands: [],
    extensions: ['I'],
    description: 'Return',
    isPseudo: true,
    expandsTo: ['jalr x0, ra, 0'],
  });

  // call symbol = auipc ra, %pcrel_hi(symbol); jalr ra, ra, %pcrel_lo(symbol)
  table.set('call', {
    mnemonic: 'call',
    format: 'J',
    opcode: 0,
    operands: [
      { type: 'label', name: 'symbol' },
    ],
    extensions: ['I'],
    description: 'Call subroutine',
    isPseudo: true,
  });

  // tail symbol = auipc t1, %pcrel_hi(symbol); jalr x0, t1, %pcrel_lo(symbol)
  table.set('tail', {
    mnemonic: 'tail',
    format: 'J',
    opcode: 0,
    operands: [
      { type: 'label', name: 'symbol' },
    ],
    extensions: ['I'],
    description: 'Tail call',
    isPseudo: true,
  });

  // Branch pseudo-instructions
  // beqz rs, offset = beq rs, x0, offset
  table.set('beqz', {
    mnemonic: 'beqz',
    format: 'B',
    opcode: 0b1100011,
    funct3: 0b000,
    operands: [
      { type: 'rs1', name: 'rs' },
      { type: 'label', name: 'offset', bits: 13, signed: true, shiftLeft: 1 },
    ],
    extensions: ['I'],
    description: 'Branch if equal to zero',
    isPseudo: true,
    expandsTo: ['beq rs, x0, offset'],
  });

  // bnez rs, offset = bne rs, x0, offset
  table.set('bnez', {
    mnemonic: 'bnez',
    format: 'B',
    opcode: 0b1100011,
    funct3: 0b001,
    operands: [
      { type: 'rs1', name: 'rs' },
      { type: 'label', name: 'offset', bits: 13, signed: true, shiftLeft: 1 },
    ],
    extensions: ['I'],
    description: 'Branch if not equal to zero',
    isPseudo: true,
    expandsTo: ['bne rs, x0, offset'],
  });

  // blez rs, offset = bge x0, rs, offset
  table.set('blez', {
    mnemonic: 'blez',
    format: 'B',
    opcode: 0b1100011,
    funct3: 0b101,
    operands: [
      { type: 'rs2', name: 'rs' },
      { type: 'label', name: 'offset', bits: 13, signed: true, shiftLeft: 1 },
    ],
    extensions: ['I'],
    description: 'Branch if less than or equal to zero',
    isPseudo: true,
    expandsTo: ['bge x0, rs, offset'],
  });

  // bgez rs, offset = bge rs, x0, offset
  table.set('bgez', {
    mnemonic: 'bgez',
    format: 'B',
    opcode: 0b1100011,
    funct3: 0b101,
    operands: [
      { type: 'rs1', name: 'rs' },
      { type: 'label', name: 'offset', bits: 13, signed: true, shiftLeft: 1 },
    ],
    extensions: ['I'],
    description: 'Branch if greater than or equal to zero',
    isPseudo: true,
    expandsTo: ['bge rs, x0, offset'],
  });

  // bltz rs, offset = blt rs, x0, offset
  table.set('bltz', {
    mnemonic: 'bltz',
    format: 'B',
    opcode: 0b1100011,
    funct3: 0b100,
    operands: [
      { type: 'rs1', name: 'rs' },
      { type: 'label', name: 'offset', bits: 13, signed: true, shiftLeft: 1 },
    ],
    extensions: ['I'],
    description: 'Branch if less than zero',
    isPseudo: true,
    expandsTo: ['blt rs, x0, offset'],
  });

  // bgtz rs, offset = blt x0, rs, offset
  table.set('bgtz', {
    mnemonic: 'bgtz',
    format: 'B',
    opcode: 0b1100011,
    funct3: 0b100,
    operands: [
      { type: 'rs2', name: 'rs' },
      { type: 'label', name: 'offset', bits: 13, signed: true, shiftLeft: 1 },
    ],
    extensions: ['I'],
    description: 'Branch if greater than zero',
    isPseudo: true,
    expandsTo: ['blt x0, rs, offset'],
  });

  // bgt, ble, bgtu, bleu - reverse operand versions
  table.set('bgt', {
    mnemonic: 'bgt',
    format: 'B',
    opcode: 0b1100011,
    funct3: 0b100,
    operands: [
      { type: 'rs1', name: 'rs' },
      { type: 'rs2', name: 'rt' },
      { type: 'label', name: 'offset', bits: 13, signed: true, shiftLeft: 1 },
    ],
    extensions: ['I'],
    description: 'Branch if greater than',
    isPseudo: true,
    expandsTo: ['blt rt, rs, offset'],
  });

  table.set('ble', {
    mnemonic: 'ble',
    format: 'B',
    opcode: 0b1100011,
    funct3: 0b101,
    operands: [
      { type: 'rs1', name: 'rs' },
      { type: 'rs2', name: 'rt' },
      { type: 'label', name: 'offset', bits: 13, signed: true, shiftLeft: 1 },
    ],
    extensions: ['I'],
    description: 'Branch if less than or equal',
    isPseudo: true,
    expandsTo: ['bge rt, rs, offset'],
  });

  table.set('bgtu', {
    mnemonic: 'bgtu',
    format: 'B',
    opcode: 0b1100011,
    funct3: 0b110,
    operands: [
      { type: 'rs1', name: 'rs' },
      { type: 'rs2', name: 'rt' },
      { type: 'label', name: 'offset', bits: 13, signed: true, shiftLeft: 1 },
    ],
    extensions: ['I'],
    description: 'Branch if greater than unsigned',
    isPseudo: true,
    expandsTo: ['bltu rt, rs, offset'],
  });

  table.set('bleu', {
    mnemonic: 'bleu',
    format: 'B',
    opcode: 0b1100011,
    funct3: 0b111,
    operands: [
      { type: 'rs1', name: 'rs' },
      { type: 'rs2', name: 'rt' },
      { type: 'label', name: 'offset', bits: 13, signed: true, shiftLeft: 1 },
    ],
    extensions: ['I'],
    description: 'Branch if less than or equal unsigned',
    isPseudo: true,
    expandsTo: ['bgeu rt, rs, offset'],
  });

  // CSR pseudo-instructions
  table.set('csrr', {
    mnemonic: 'csrr',
    format: 'I',
    opcode: 0b1110011,
    funct3: 0b010,
    operands: [
      { type: 'rd', name: 'rd' },
      { type: 'csr', name: 'csr' },
    ],
    extensions: ['Zicsr'],
    description: 'Read CSR',
    isPseudo: true,
    expandsTo: ['csrrs rd, csr, x0'],
  });

  table.set('csrw', {
    mnemonic: 'csrw',
    format: 'I',
    opcode: 0b1110011,
    funct3: 0b001,
    operands: [
      { type: 'csr', name: 'csr' },
      { type: 'rs1', name: 'rs' },
    ],
    extensions: ['Zicsr'],
    description: 'Write CSR',
    isPseudo: true,
    expandsTo: ['csrrw x0, csr, rs'],
  });

  table.set('csrs', {
    mnemonic: 'csrs',
    format: 'I',
    opcode: 0b1110011,
    funct3: 0b010,
    operands: [
      { type: 'csr', name: 'csr' },
      { type: 'rs1', name: 'rs' },
    ],
    extensions: ['Zicsr'],
    description: 'Set bits in CSR',
    isPseudo: true,
    expandsTo: ['csrrs x0, csr, rs'],
  });

  table.set('csrc', {
    mnemonic: 'csrc',
    format: 'I',
    opcode: 0b1110011,
    funct3: 0b011,
    operands: [
      { type: 'csr', name: 'csr' },
      { type: 'rs1', name: 'rs' },
    ],
    extensions: ['Zicsr'],
    description: 'Clear bits in CSR',
    isPseudo: true,
    expandsTo: ['csrrc x0, csr, rs'],
  });

  // FP pseudo-instructions
  table.set('fmv.s', {
    mnemonic: 'fmv.s',
    format: 'R',
    opcode: 0b1010011,
    funct5: 0b00100,
    operands: [
      { type: 'fd', name: 'fd' },
      { type: 'fs1', name: 'fs' },
    ],
    extensions: ['F'],
    description: 'Move single-precision register',
    isPseudo: true,
    expandsTo: ['fsgnj.s fd, fs, fs'],
  });

  table.set('fabs.s', {
    mnemonic: 'fabs.s',
    format: 'R',
    opcode: 0b1010011,
    funct5: 0b00100,
    operands: [
      { type: 'fd', name: 'fd' },
      { type: 'fs1', name: 'fs' },
    ],
    extensions: ['F'],
    description: 'Absolute value single-precision',
    isPseudo: true,
    expandsTo: ['fsgnjx.s fd, fs, fs'],
  });

  table.set('fneg.s', {
    mnemonic: 'fneg.s',
    format: 'R',
    opcode: 0b1010011,
    funct5: 0b00100,
    operands: [
      { type: 'fd', name: 'fd' },
      { type: 'fs1', name: 'fs' },
    ],
    extensions: ['F'],
    description: 'Negate single-precision',
    isPseudo: true,
    expandsTo: ['fsgnjn.s fd, fs, fs'],
  });

  table.set('fmv.d', {
    mnemonic: 'fmv.d',
    format: 'R',
    opcode: 0b1010011,
    funct5: 0b00100,
    operands: [
      { type: 'fd', name: 'fd' },
      { type: 'fs1', name: 'fs' },
    ],
    extensions: ['D'],
    description: 'Move double-precision register',
    isPseudo: true,
    expandsTo: ['fsgnj.d fd, fs, fs'],
  });

  table.set('fabs.d', {
    mnemonic: 'fabs.d',
    format: 'R',
    opcode: 0b1010011,
    funct5: 0b00100,
    operands: [
      { type: 'fd', name: 'fd' },
      { type: 'fs1', name: 'fs' },
    ],
    extensions: ['D'],
    description: 'Absolute value double-precision',
    isPseudo: true,
    expandsTo: ['fsgnjx.d fd, fs, fs'],
  });

  table.set('fneg.d', {
    mnemonic: 'fneg.d',
    format: 'R',
    opcode: 0b1010011,
    funct5: 0b00100,
    operands: [
      { type: 'fd', name: 'fd' },
      { type: 'fs1', name: 'fs' },
    ],
    extensions: ['D'],
    description: 'Negate double-precision',
    isPseudo: true,
    expandsTo: ['fsgnjn.d fd, fs, fs'],
  });
}

/**
 * The instruction table singleton.
 */
export const INSTRUCTION_TABLE: ReadonlyMap<string, AssemblerInstructionDef> = buildInstructionTable();

/**
 * Look up an instruction by mnemonic.
 */
export function lookupInstruction(mnemonic: string): AssemblerInstructionDef | undefined {
  return INSTRUCTION_TABLE.get(mnemonic.toLowerCase());
}

/**
 * Check if a mnemonic is a valid instruction.
 */
export function isInstruction(mnemonic: string): boolean {
  return INSTRUCTION_TABLE.has(mnemonic.toLowerCase());
}

/**
 * Get all instruction mnemonics.
 */
export function getAllMnemonics(): string[] {
  return Array.from(INSTRUCTION_TABLE.keys());
}

/**
 * Get instructions for a specific extension.
 */
export function getInstructionsByExtension(extension: Extension): AssemblerInstructionDef[] {
  return Array.from(INSTRUCTION_TABLE.values()).filter(
    def => def.extensions.includes(extension)
  );
}
