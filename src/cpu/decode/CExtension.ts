// ABOUTME: RV64C compressed instruction decoder.
// ABOUTME: Expands 16-bit compressed instructions to 32-bit equivalents.

import {
  Opcode,
  LoadFunct3,
  StoreFunct3,
  BranchFunct3,
  OpImmFunct3,
  OpFunct3,
  OpFunct7,
} from '@/riscv/isa/opcodes';

/**
 * C extension instruction quadrant (bits 1:0).
 */
export enum CQuadrant {
  Q0 = 0b00,
  Q1 = 0b01,
  Q2 = 0b10,
}

/**
 * C.0 quadrant opcodes (bits 15:13).
 */
export enum C0Opcode {
  C_ADDI4SPN = 0b000,
  C_FLD = 0b001,
  C_LW = 0b010,
  C_LD = 0b011,
  C_RESERVED = 0b100,
  C_FSD = 0b101,
  C_SW = 0b110,
  C_SD = 0b111,
}

/**
 * C.1 quadrant opcodes (bits 15:13).
 */
export enum C1Opcode {
  C_ADDI = 0b000,
  C_ADDIW = 0b001,
  C_LI = 0b010,
  C_LUI_ADDI16SP = 0b011,
  C_MISC_ALU = 0b100,
  C_J = 0b101,
  C_BEQZ = 0b110,
  C_BNEZ = 0b111,
}

/**
 * C.2 quadrant opcodes (bits 15:13).
 */
export enum C2Opcode {
  C_SLLI = 0b000,
  C_FLDSP = 0b001,
  C_LWSP = 0b010,
  C_LDSP = 0b011,
  C_JR_MV_ADD = 0b100,
  C_FSDSP = 0b101,
  C_SWSP = 0b110,
  C_SDSP = 0b111,
}

/**
 * Result of compressed instruction expansion.
 */
export interface CExpansionResult {
  /** Successfully expanded */
  valid: boolean;
  /** Expanded 32-bit instruction */
  instruction: number;
  /** Error message if invalid */
  error?: string;
}

/**
 * Compressed register mapping (3-bit to 5-bit).
 * C extension uses registers x8-x15 (s0-s1, a0-a5).
 */
function cReg(cr: number): number {
  return (cr & 0x7) + 8;
}

/**
 * C Extension Decoder.
 *
 * Expands 16-bit RV64C compressed instructions to their
 * 32-bit RV64I equivalents for uniform execution.
 */
export class CExtensionDecoder {
  /**
   * Check if instruction is compressed (16-bit).
   */
  isCompressed(instruction: number): boolean {
    // Compressed instructions have bits 1:0 != 11
    return (instruction & 0x3) !== 0x3;
  }

  /**
   * Expand a compressed instruction to 32-bit equivalent.
   */
  expand(compressed: number): CExpansionResult {
    const quadrant = compressed & 0x3;
    const opcode = (compressed >> 13) & 0x7;

    switch (quadrant) {
      case CQuadrant.Q0:
        return this.expandQ0(compressed, opcode);
      case CQuadrant.Q1:
        return this.expandQ1(compressed, opcode);
      case CQuadrant.Q2:
        return this.expandQ2(compressed, opcode);
      default:
        return { valid: false, instruction: 0, error: 'Invalid quadrant (0x3 is not compressed)' };
    }
  }

  /**
   * Expand C.0 quadrant instructions.
   */
  private expandQ0(compressed: number, opcode: number): CExpansionResult {
    switch (opcode) {
      case C0Opcode.C_ADDI4SPN: {
        // C.ADDI4SPN -> ADDI rd', x2, nzuimm
        const rd = cReg((compressed >> 2) & 0x7);
        const nzuimm =
          ((compressed >> 5) & 0x1) << 3 |
          ((compressed >> 6) & 0x1) << 2 |
          ((compressed >> 7) & 0xF) << 6 |
          ((compressed >> 11) & 0x3) << 4;

        if (nzuimm === 0) {
          return { valid: false, instruction: 0, error: 'C.ADDI4SPN with zero immediate is reserved' };
        }

        // ADDI rd, x2, nzuimm
        const instr = (nzuimm << 20) | (2 << 15) | (OpImmFunct3.ADDI << 12) | (rd << 7) | Opcode.OP_IMM;
        return { valid: true, instruction: instr };
      }

      case C0Opcode.C_FLD: {
        // C.FLD -> FLD rd', offset(rs1')
        const rd = cReg((compressed >> 2) & 0x7);
        const rs1 = cReg((compressed >> 7) & 0x7);
        const uimm =
          ((compressed >> 5) & 0x3) << 6 |
          ((compressed >> 10) & 0x7) << 3;

        const instr = (uimm << 20) | (rs1 << 15) | (0x3 << 12) | (rd << 7) | 0x07; // FLD opcode
        return { valid: true, instruction: instr };
      }

      case C0Opcode.C_LW: {
        // C.LW -> LW rd', offset(rs1')
        const rd = cReg((compressed >> 2) & 0x7);
        const rs1 = cReg((compressed >> 7) & 0x7);
        const uimm =
          ((compressed >> 5) & 0x1) << 6 |
          ((compressed >> 6) & 0x1) << 2 |
          ((compressed >> 10) & 0x7) << 3;

        const instr = (uimm << 20) | (rs1 << 15) | (LoadFunct3.LW << 12) | (rd << 7) | Opcode.LOAD;
        return { valid: true, instruction: instr };
      }

      case C0Opcode.C_LD: {
        // C.LD -> LD rd', offset(rs1') (RV64)
        const rd = cReg((compressed >> 2) & 0x7);
        const rs1 = cReg((compressed >> 7) & 0x7);
        const uimm =
          ((compressed >> 5) & 0x3) << 6 |
          ((compressed >> 10) & 0x7) << 3;

        const instr = (uimm << 20) | (rs1 << 15) | (LoadFunct3.LD << 12) | (rd << 7) | Opcode.LOAD;
        return { valid: true, instruction: instr };
      }

      case C0Opcode.C_FSD: {
        // C.FSD -> FSD rs2', offset(rs1')
        const rs2 = cReg((compressed >> 2) & 0x7);
        const rs1 = cReg((compressed >> 7) & 0x7);
        const uimm =
          ((compressed >> 5) & 0x3) << 6 |
          ((compressed >> 10) & 0x7) << 3;

        const imm11_5 = (uimm >> 5) & 0x7F;
        const imm4_0 = uimm & 0x1F;
        const instr = (imm11_5 << 25) | (rs2 << 20) | (rs1 << 15) | (0x3 << 12) | (imm4_0 << 7) | 0x27; // FSD opcode
        return { valid: true, instruction: instr };
      }

      case C0Opcode.C_SW: {
        // C.SW -> SW rs2', offset(rs1')
        const rs2 = cReg((compressed >> 2) & 0x7);
        const rs1 = cReg((compressed >> 7) & 0x7);
        const uimm =
          ((compressed >> 5) & 0x1) << 6 |
          ((compressed >> 6) & 0x1) << 2 |
          ((compressed >> 10) & 0x7) << 3;

        const imm11_5 = (uimm >> 5) & 0x7F;
        const imm4_0 = uimm & 0x1F;
        const instr = (imm11_5 << 25) | (rs2 << 20) | (rs1 << 15) | (StoreFunct3.SW << 12) | (imm4_0 << 7) | Opcode.STORE;
        return { valid: true, instruction: instr };
      }

      case C0Opcode.C_SD: {
        // C.SD -> SD rs2', offset(rs1') (RV64)
        const rs2 = cReg((compressed >> 2) & 0x7);
        const rs1 = cReg((compressed >> 7) & 0x7);
        const uimm =
          ((compressed >> 5) & 0x3) << 6 |
          ((compressed >> 10) & 0x7) << 3;

        const imm11_5 = (uimm >> 5) & 0x7F;
        const imm4_0 = uimm & 0x1F;
        const instr = (imm11_5 << 25) | (rs2 << 20) | (rs1 << 15) | (StoreFunct3.SD << 12) | (imm4_0 << 7) | Opcode.STORE;
        return { valid: true, instruction: instr };
      }

      default:
        return { valid: false, instruction: 0, error: `Unknown C.0 opcode: ${opcode}` };
    }
  }

  /**
   * Expand C.1 quadrant instructions.
   */
  private expandQ1(compressed: number, opcode: number): CExpansionResult {
    switch (opcode) {
      case C1Opcode.C_ADDI: {
        // C.ADDI -> ADDI rd, rd, nzimm
        const rd = (compressed >> 7) & 0x1F;
        const imm5 = (compressed >> 12) & 0x1;
        const imm4_0 = (compressed >> 2) & 0x1F;
        let imm = (imm5 << 5) | imm4_0;
        // Sign extend
        if (imm5) imm |= ~0x3F;

        if (rd === 0) {
          // C.NOP
          return { valid: true, instruction: 0x00000013 }; // ADDI x0, x0, 0
        }

        const instr = ((imm & 0xFFF) << 20) | (rd << 15) | (OpImmFunct3.ADDI << 12) | (rd << 7) | Opcode.OP_IMM;
        return { valid: true, instruction: instr };
      }

      case C1Opcode.C_ADDIW: {
        // C.ADDIW -> ADDIW rd, rd, imm (RV64)
        const rd = (compressed >> 7) & 0x1F;
        if (rd === 0) {
          return { valid: false, instruction: 0, error: 'C.ADDIW rd=0 is reserved' };
        }

        const imm5 = (compressed >> 12) & 0x1;
        const imm4_0 = (compressed >> 2) & 0x1F;
        let imm = (imm5 << 5) | imm4_0;
        if (imm5) imm |= ~0x3F;

        const instr = ((imm & 0xFFF) << 20) | (rd << 15) | (OpImmFunct3.ADDI << 12) | (rd << 7) | Opcode.OP_IMM_32;
        return { valid: true, instruction: instr };
      }

      case C1Opcode.C_LI: {
        // C.LI -> ADDI rd, x0, imm
        const rd = (compressed >> 7) & 0x1F;
        const imm5 = (compressed >> 12) & 0x1;
        const imm4_0 = (compressed >> 2) & 0x1F;
        let imm = (imm5 << 5) | imm4_0;
        if (imm5) imm |= ~0x3F;

        const instr = ((imm & 0xFFF) << 20) | (0 << 15) | (OpImmFunct3.ADDI << 12) | (rd << 7) | Opcode.OP_IMM;
        return { valid: true, instruction: instr };
      }

      case C1Opcode.C_LUI_ADDI16SP: {
        const rd = (compressed >> 7) & 0x1F;

        if (rd === 2) {
          // C.ADDI16SP -> ADDI x2, x2, nzimm
          const imm9 = (compressed >> 12) & 0x1;
          const imm4 = (compressed >> 6) & 0x1;
          const imm6 = (compressed >> 5) & 0x1;
          const imm8_7 = (compressed >> 3) & 0x3;
          const imm5 = (compressed >> 2) & 0x1;

          let imm = (imm9 << 9) | (imm8_7 << 7) | (imm6 << 6) | (imm5 << 5) | (imm4 << 4);
          if (imm9) imm |= ~0x3FF;

          if ((imm & 0x3FF) === 0) {
            return { valid: false, instruction: 0, error: 'C.ADDI16SP with zero immediate is reserved' };
          }

          const instr = ((imm & 0xFFF) << 20) | (2 << 15) | (OpImmFunct3.ADDI << 12) | (2 << 7) | Opcode.OP_IMM;
          return { valid: true, instruction: instr };
        } else {
          // C.LUI -> LUI rd, nzimm
          if (rd === 0) {
            return { valid: false, instruction: 0, error: 'C.LUI rd=0 is reserved' };
          }

          const imm17 = (compressed >> 12) & 0x1;
          const imm16_12 = (compressed >> 2) & 0x1F;
          let imm = (imm17 << 17) | (imm16_12 << 12);
          if (imm17) imm |= ~0x3FFFF;

          if ((imm & 0x3FFFF) === 0) {
            return { valid: false, instruction: 0, error: 'C.LUI with zero immediate is reserved' };
          }

          const instr = ((imm >> 12) & 0xFFFFF) << 12 | (rd << 7) | Opcode.LUI;
          return { valid: true, instruction: instr };
        }
      }

      case C1Opcode.C_MISC_ALU: {
        const rd = cReg((compressed >> 7) & 0x7);
        const funct2 = (compressed >> 10) & 0x3;

        switch (funct2) {
          case 0b00: {
            // C.SRLI -> SRLI rd', rd', shamt
            const shamt = ((compressed >> 12) & 0x1) << 5 | ((compressed >> 2) & 0x1F);
            const instr = (shamt << 20) | (rd << 15) | (OpImmFunct3.SRLI_SRAI << 12) | (rd << 7) | Opcode.OP_IMM;
            return { valid: true, instruction: instr };
          }

          case 0b01: {
            // C.SRAI -> SRAI rd', rd', shamt
            const shamt = ((compressed >> 12) & 0x1) << 5 | ((compressed >> 2) & 0x1F);
            const instr = (0x10 << 26) | (shamt << 20) | (rd << 15) | (OpImmFunct3.SRLI_SRAI << 12) | (rd << 7) | Opcode.OP_IMM;
            return { valid: true, instruction: instr };
          }

          case 0b10: {
            // C.ANDI -> ANDI rd', rd', imm
            const imm5 = (compressed >> 12) & 0x1;
            const imm4_0 = (compressed >> 2) & 0x1F;
            let imm = (imm5 << 5) | imm4_0;
            if (imm5) imm |= ~0x3F;

            const instr = ((imm & 0xFFF) << 20) | (rd << 15) | (OpImmFunct3.ANDI << 12) | (rd << 7) | Opcode.OP_IMM;
            return { valid: true, instruction: instr };
          }

          case 0b11: {
            const rs2 = cReg((compressed >> 2) & 0x7);
            const funct1 = (compressed >> 12) & 0x1;
            const funct2_sub = (compressed >> 5) & 0x3;

            if (funct1 === 0) {
              switch (funct2_sub) {
                case 0b00: {
                  // C.SUB -> SUB rd', rd', rs2'
                  const instr = (OpFunct7.ALTERNATE << 25) | (rs2 << 20) | (rd << 15) | (OpFunct3.ADD_SUB << 12) | (rd << 7) | Opcode.OP;
                  return { valid: true, instruction: instr };
                }
                case 0b01: {
                  // C.XOR -> XOR rd', rd', rs2'
                  const instr = (rs2 << 20) | (rd << 15) | (OpFunct3.XOR << 12) | (rd << 7) | Opcode.OP;
                  return { valid: true, instruction: instr };
                }
                case 0b10: {
                  // C.OR -> OR rd', rd', rs2'
                  const instr = (rs2 << 20) | (rd << 15) | (OpFunct3.OR << 12) | (rd << 7) | Opcode.OP;
                  return { valid: true, instruction: instr };
                }
                case 0b11: {
                  // C.AND -> AND rd', rd', rs2'
                  const instr = (rs2 << 20) | (rd << 15) | (OpFunct3.AND << 12) | (rd << 7) | Opcode.OP;
                  return { valid: true, instruction: instr };
                }
              }
            } else {
              switch (funct2_sub) {
                case 0b00: {
                  // C.SUBW -> SUBW rd', rd', rs2' (RV64)
                  const instr = (OpFunct7.ALTERNATE << 25) | (rs2 << 20) | (rd << 15) | (OpFunct3.ADD_SUB << 12) | (rd << 7) | Opcode.OP_32;
                  return { valid: true, instruction: instr };
                }
                case 0b01: {
                  // C.ADDW -> ADDW rd', rd', rs2' (RV64)
                  const instr = (rs2 << 20) | (rd << 15) | (OpFunct3.ADD_SUB << 12) | (rd << 7) | Opcode.OP_32;
                  return { valid: true, instruction: instr };
                }
                default:
                  return { valid: false, instruction: 0, error: 'Reserved C.MISC_ALU encoding' };
              }
            }
            break;
          }
        }
        return { valid: false, instruction: 0, error: 'Unknown C.MISC_ALU' };
      }

      case C1Opcode.C_J: {
        // C.J -> JAL x0, offset
        let offset =
          ((compressed >> 12) & 0x1) << 11 |
          ((compressed >> 11) & 0x1) << 4 |
          ((compressed >> 9) & 0x3) << 8 |
          ((compressed >> 8) & 0x1) << 10 |
          ((compressed >> 7) & 0x1) << 6 |
          ((compressed >> 6) & 0x1) << 7 |
          ((compressed >> 3) & 0x7) << 1 |
          ((compressed >> 2) & 0x1) << 5;

        if ((compressed >> 12) & 0x1) offset |= ~0x7FF;

        // JAL x0, offset
        const imm20 = (offset >> 20) & 0x1;
        const imm10_1 = (offset >> 1) & 0x3FF;
        const imm11 = (offset >> 11) & 0x1;
        const imm19_12 = (offset >> 12) & 0xFF;
        const jImm = (imm20 << 19) | (imm10_1 << 9) | (imm11 << 8) | imm19_12;
        const instr = (jImm << 12) | (0 << 7) | Opcode.JAL;
        return { valid: true, instruction: instr };
      }

      case C1Opcode.C_BEQZ: {
        // C.BEQZ -> BEQ rs1', x0, offset
        const rs1 = cReg((compressed >> 7) & 0x7);
        let offset =
          ((compressed >> 12) & 0x1) << 8 |
          ((compressed >> 10) & 0x3) << 3 |
          ((compressed >> 5) & 0x3) << 6 |
          ((compressed >> 3) & 0x3) << 1 |
          ((compressed >> 2) & 0x1) << 5;

        if ((compressed >> 12) & 0x1) offset |= ~0xFF;

        const imm12 = (offset >> 12) & 0x1;
        const imm10_5 = (offset >> 5) & 0x3F;
        const imm4_1 = (offset >> 1) & 0xF;
        const imm11 = (offset >> 11) & 0x1;
        const instr = (imm12 << 31) | (imm10_5 << 25) | (0 << 20) | (rs1 << 15) | (BranchFunct3.BEQ << 12) | (imm4_1 << 8) | (imm11 << 7) | Opcode.BRANCH;
        return { valid: true, instruction: instr };
      }

      case C1Opcode.C_BNEZ: {
        // C.BNEZ -> BNE rs1', x0, offset
        const rs1 = cReg((compressed >> 7) & 0x7);
        let offset =
          ((compressed >> 12) & 0x1) << 8 |
          ((compressed >> 10) & 0x3) << 3 |
          ((compressed >> 5) & 0x3) << 6 |
          ((compressed >> 3) & 0x3) << 1 |
          ((compressed >> 2) & 0x1) << 5;

        if ((compressed >> 12) & 0x1) offset |= ~0xFF;

        const imm12 = (offset >> 12) & 0x1;
        const imm10_5 = (offset >> 5) & 0x3F;
        const imm4_1 = (offset >> 1) & 0xF;
        const imm11 = (offset >> 11) & 0x1;
        const instr = (imm12 << 31) | (imm10_5 << 25) | (0 << 20) | (rs1 << 15) | (BranchFunct3.BNE << 12) | (imm4_1 << 8) | (imm11 << 7) | Opcode.BRANCH;
        return { valid: true, instruction: instr };
      }

      default:
        return { valid: false, instruction: 0, error: `Unknown C.1 opcode: ${opcode}` };
    }
  }

  /**
   * Expand C.2 quadrant instructions.
   */
  private expandQ2(compressed: number, opcode: number): CExpansionResult {
    switch (opcode) {
      case C2Opcode.C_SLLI: {
        // C.SLLI -> SLLI rd, rd, shamt
        const rd = (compressed >> 7) & 0x1F;
        const shamt = ((compressed >> 12) & 0x1) << 5 | ((compressed >> 2) & 0x1F);

        if (rd === 0) {
          return { valid: false, instruction: 0, error: 'C.SLLI rd=0 is reserved' };
        }

        const instr = (shamt << 20) | (rd << 15) | (OpImmFunct3.SLLI << 12) | (rd << 7) | Opcode.OP_IMM;
        return { valid: true, instruction: instr };
      }

      case C2Opcode.C_FLDSP: {
        // C.FLDSP -> FLD rd, offset(x2)
        const rd = (compressed >> 7) & 0x1F;
        const uimm =
          ((compressed >> 12) & 0x1) << 5 |
          ((compressed >> 5) & 0x3) << 3 |
          ((compressed >> 2) & 0x7) << 6;

        const instr = (uimm << 20) | (2 << 15) | (0x3 << 12) | (rd << 7) | 0x07; // FLD opcode
        return { valid: true, instruction: instr };
      }

      case C2Opcode.C_LWSP: {
        // C.LWSP -> LW rd, offset(x2)
        const rd = (compressed >> 7) & 0x1F;
        if (rd === 0) {
          return { valid: false, instruction: 0, error: 'C.LWSP rd=0 is reserved' };
        }

        const uimm =
          ((compressed >> 12) & 0x1) << 5 |
          ((compressed >> 4) & 0x7) << 2 |
          ((compressed >> 2) & 0x3) << 6;

        const instr = (uimm << 20) | (2 << 15) | (LoadFunct3.LW << 12) | (rd << 7) | Opcode.LOAD;
        return { valid: true, instruction: instr };
      }

      case C2Opcode.C_LDSP: {
        // C.LDSP -> LD rd, offset(x2) (RV64)
        const rd = (compressed >> 7) & 0x1F;
        if (rd === 0) {
          return { valid: false, instruction: 0, error: 'C.LDSP rd=0 is reserved' };
        }

        const uimm =
          ((compressed >> 12) & 0x1) << 5 |
          ((compressed >> 5) & 0x3) << 3 |
          ((compressed >> 2) & 0x7) << 6;

        const instr = (uimm << 20) | (2 << 15) | (LoadFunct3.LD << 12) | (rd << 7) | Opcode.LOAD;
        return { valid: true, instruction: instr };
      }

      case C2Opcode.C_JR_MV_ADD: {
        const rd = (compressed >> 7) & 0x1F;
        const rs2 = (compressed >> 2) & 0x1F;
        const bit12 = (compressed >> 12) & 0x1;

        if (bit12 === 0) {
          if (rs2 === 0) {
            // C.JR -> JALR x0, rs1, 0
            if (rd === 0) {
              return { valid: false, instruction: 0, error: 'C.JR rs1=0 is reserved' };
            }
            const instr = (0 << 20) | (rd << 15) | (0 << 12) | (0 << 7) | Opcode.JALR;
            return { valid: true, instruction: instr };
          } else {
            // C.MV -> ADD rd, x0, rs2
            const instr = (rs2 << 20) | (0 << 15) | (OpFunct3.ADD_SUB << 12) | (rd << 7) | Opcode.OP;
            return { valid: true, instruction: instr };
          }
        } else {
          if (rs2 === 0) {
            if (rd === 0) {
              // C.EBREAK -> EBREAK
              return { valid: true, instruction: 0x00100073 };
            } else {
              // C.JALR -> JALR x1, rs1, 0
              const instr = (0 << 20) | (rd << 15) | (0 << 12) | (1 << 7) | Opcode.JALR;
              return { valid: true, instruction: instr };
            }
          } else {
            // C.ADD -> ADD rd, rd, rs2
            const instr = (rs2 << 20) | (rd << 15) | (OpFunct3.ADD_SUB << 12) | (rd << 7) | Opcode.OP;
            return { valid: true, instruction: instr };
          }
        }
      }

      case C2Opcode.C_FSDSP: {
        // C.FSDSP -> FSD rs2, offset(x2)
        const rs2 = (compressed >> 2) & 0x1F;
        const uimm =
          ((compressed >> 10) & 0x7) << 3 |
          ((compressed >> 7) & 0x7) << 6;

        const imm11_5 = (uimm >> 5) & 0x7F;
        const imm4_0 = uimm & 0x1F;
        const instr = (imm11_5 << 25) | (rs2 << 20) | (2 << 15) | (0x3 << 12) | (imm4_0 << 7) | 0x27; // FSD opcode
        return { valid: true, instruction: instr };
      }

      case C2Opcode.C_SWSP: {
        // C.SWSP -> SW rs2, offset(x2)
        const rs2 = (compressed >> 2) & 0x1F;
        const uimm =
          ((compressed >> 9) & 0xF) << 2 |
          ((compressed >> 7) & 0x3) << 6;

        const imm11_5 = (uimm >> 5) & 0x7F;
        const imm4_0 = uimm & 0x1F;
        const instr = (imm11_5 << 25) | (rs2 << 20) | (2 << 15) | (StoreFunct3.SW << 12) | (imm4_0 << 7) | Opcode.STORE;
        return { valid: true, instruction: instr };
      }

      case C2Opcode.C_SDSP: {
        // C.SDSP -> SD rs2, offset(x2) (RV64)
        const rs2 = (compressed >> 2) & 0x1F;
        const uimm =
          ((compressed >> 10) & 0x7) << 3 |
          ((compressed >> 7) & 0x7) << 6;

        const imm11_5 = (uimm >> 5) & 0x7F;
        const imm4_0 = uimm & 0x1F;
        const instr = (imm11_5 << 25) | (rs2 << 20) | (2 << 15) | (StoreFunct3.SD << 12) | (imm4_0 << 7) | Opcode.STORE;
        return { valid: true, instruction: instr };
      }

      default:
        return { valid: false, instruction: 0, error: `Unknown C.2 opcode: ${opcode}` };
    }
  }
}

/**
 * Create a new C extension decoder.
 */
export function createCExtensionDecoder(): CExtensionDecoder {
  return new CExtensionDecoder();
}
