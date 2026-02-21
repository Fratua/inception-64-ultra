// ABOUTME: RISC-V RV64GCV opcode definitions per spec Section 3.1.
// ABOUTME: Defines all major opcodes, funct3, funct7 fields for instruction decoding.

/**
 * Major opcodes (bits 6:0) per RISC-V specification.
 * These form the primary instruction classification.
 */
export const Opcode = {
  // RV32I Base
  LOAD: 0b0000011,      // LB, LH, LW, LBU, LHU (+ RV64I: LD, LWU)
  LOAD_FP: 0b0000111,   // FLW, FLD
  MISC_MEM: 0b0001111,  // FENCE, FENCE.I
  OP_IMM: 0b0010011,    // ADDI, SLTI, SLTIU, XORI, ORI, ANDI, SLLI, SRLI, SRAI
  AUIPC: 0b0010111,     // AUIPC
  OP_IMM_32: 0b0011011, // RV64I: ADDIW, SLLIW, SRLIW, SRAIW
  STORE: 0b0100011,     // SB, SH, SW (+ RV64I: SD)
  STORE_FP: 0b0100111,  // FSW, FSD
  AMO: 0b0101111,       // Atomic operations (A extension)
  OP: 0b0110011,        // ADD, SUB, SLL, SLT, SLTU, XOR, SRL, SRA, OR, AND (+ M: MUL, DIV)
  LUI: 0b0110111,       // LUI
  OP_32: 0b0111011,     // RV64I: ADDW, SUBW, SLLW, SRLW, SRAW (+ M: MULW, DIVW)
  MADD: 0b1000011,      // FMADD.S, FMADD.D
  MSUB: 0b1000111,      // FMSUB.S, FMSUB.D
  NMSUB: 0b1001011,     // FNMSUB.S, FNMSUB.D
  NMADD: 0b1001111,     // FNMADD.S, FNMADD.D
  OP_FP: 0b1010011,     // Floating-point operations
  OP_V: 0b1010111,      // Vector operations (V extension)
  BRANCH: 0b1100011,    // BEQ, BNE, BLT, BGE, BLTU, BGEU
  JALR: 0b1100111,      // JALR
  JAL: 0b1101111,       // JAL
  SYSTEM: 0b1110011,    // ECALL, EBREAK, CSR operations
} as const;

export type OpcodeType = (typeof Opcode)[keyof typeof Opcode];

/**
 * Funct3 fields for LOAD instructions.
 */
export const LoadFunct3 = {
  LB: 0b000,   // Load Byte (sign-extended)
  LH: 0b001,   // Load Halfword (sign-extended)
  LW: 0b010,   // Load Word (sign-extended for RV64)
  LD: 0b011,   // Load Doubleword (RV64I only)
  LBU: 0b100,  // Load Byte Unsigned
  LHU: 0b101,  // Load Halfword Unsigned
  LWU: 0b110,  // Load Word Unsigned (RV64I only)
} as const;

/**
 * Funct3 fields for STORE instructions.
 */
export const StoreFunct3 = {
  SB: 0b000,   // Store Byte
  SH: 0b001,   // Store Halfword
  SW: 0b010,   // Store Word
  SD: 0b011,   // Store Doubleword (RV64I only)
} as const;

/**
 * Funct3 fields for BRANCH instructions.
 */
export const BranchFunct3 = {
  BEQ: 0b000,  // Branch if Equal
  BNE: 0b001,  // Branch if Not Equal
  BLT: 0b100,  // Branch if Less Than (signed)
  BGE: 0b101,  // Branch if Greater or Equal (signed)
  BLTU: 0b110, // Branch if Less Than Unsigned
  BGEU: 0b111, // Branch if Greater or Equal Unsigned
} as const;

/**
 * Funct3 fields for OP-IMM instructions (immediate arithmetic).
 */
export const OpImmFunct3 = {
  ADDI: 0b000,  // Add Immediate
  SLTI: 0b010,  // Set Less Than Immediate (signed)
  SLTIU: 0b011, // Set Less Than Immediate Unsigned
  XORI: 0b100,  // XOR Immediate
  ORI: 0b110,   // OR Immediate
  ANDI: 0b111,  // AND Immediate
  SLLI: 0b001,  // Shift Left Logical Immediate
  SRLI_SRAI: 0b101, // Shift Right (Logical/Arithmetic based on funct7)
} as const;

/**
 * Funct3 fields for OP instructions (register-register).
 */
export const OpFunct3 = {
  ADD_SUB: 0b000,  // ADD or SUB (based on funct7)
  SLL: 0b001,      // Shift Left Logical
  SLT: 0b010,      // Set Less Than (signed)
  SLTU: 0b011,     // Set Less Than Unsigned
  XOR: 0b100,      // XOR
  SRL_SRA: 0b101,  // Shift Right (Logical/Arithmetic based on funct7)
  OR: 0b110,       // OR
  AND: 0b111,      // AND
} as const;

/**
 * Funct7 fields for OP instructions.
 */
export const OpFunct7 = {
  NORMAL: 0b0000000,   // ADD, SRL, etc.
  ALTERNATE: 0b0100000, // SUB, SRA
  MULDIV: 0b0000001,   // M extension: MUL, DIV, etc.
} as const;

/**
 * Funct3 fields for M extension (multiply/divide).
 */
export const MulDivFunct3 = {
  MUL: 0b000,    // Multiply (low bits)
  MULH: 0b001,   // Multiply High (signed × signed)
  MULHSU: 0b010, // Multiply High (signed × unsigned)
  MULHU: 0b011,  // Multiply High (unsigned × unsigned)
  DIV: 0b100,    // Divide (signed)
  DIVU: 0b101,   // Divide (unsigned)
  REM: 0b110,    // Remainder (signed)
  REMU: 0b111,   // Remainder (unsigned)
} as const;

/**
 * Funct3 fields for SYSTEM instructions.
 */
export const SystemFunct3 = {
  PRIV: 0b000,    // ECALL, EBREAK, xRET, WFI
  CSRRW: 0b001,   // CSR Read/Write
  CSRRS: 0b010,   // CSR Read/Set
  CSRRC: 0b011,   // CSR Read/Clear
  CSRRWI: 0b101,  // CSR Read/Write Immediate
  CSRRSI: 0b110,  // CSR Read/Set Immediate
  CSRRCI: 0b111,  // CSR Read/Clear Immediate
} as const;

/**
 * Funct5 fields for AMO (Atomic Memory Operations).
 */
export const AmoFunct5 = {
  LR: 0b00010,      // Load-Reserved
  SC: 0b00011,      // Store-Conditional
  AMOSWAP: 0b00001, // Atomic Swap
  AMOADD: 0b00000,  // Atomic Add
  AMOXOR: 0b00100,  // Atomic XOR
  AMOAND: 0b01100,  // Atomic AND
  AMOOR: 0b01000,   // Atomic OR
  AMOMIN: 0b10000,  // Atomic Minimum (signed)
  AMOMAX: 0b10100,  // Atomic Maximum (signed)
  AMOMINU: 0b11000, // Atomic Minimum (unsigned)
  AMOMAXU: 0b11100, // Atomic Maximum (unsigned)
} as const;

/**
 * Funct3 fields for AMO width.
 */
export const AmoFunct3 = {
  W: 0b010,  // Word (32-bit)
  D: 0b011,  // Doubleword (64-bit)
} as const;

/**
 * Floating-point format fields (funct7 bits 26:25 for R4 format, rm for others).
 */
export const FpFormat = {
  S: 0b00, // Single-precision (32-bit)
  D: 0b01, // Double-precision (64-bit)
  H: 0b10, // Half-precision (16-bit) - not in RV64GC
  Q: 0b11, // Quad-precision (128-bit) - not in RV64GC
} as const;

/**
 * Floating-point rounding modes.
 */
export const FpRoundingMode = {
  RNE: 0b000, // Round to Nearest, ties to Even
  RTZ: 0b001, // Round towards Zero
  RDN: 0b010, // Round Down (towards -∞)
  RUP: 0b011, // Round Up (towards +∞)
  RMM: 0b100, // Round to Nearest, ties to Max Magnitude
  DYN: 0b111, // Dynamic (use frm CSR)
} as const;

/**
 * Floating-point operation funct5 fields.
 */
export const FpFunct5 = {
  FADD: 0b00000,
  FSUB: 0b00001,
  FMUL: 0b00010,
  FDIV: 0b00011,
  FSQRT: 0b01011,
  FSGNJ: 0b00100,  // FSGNJ, FSGNJN, FSGNJX (based on funct3)
  FMIN_MAX: 0b00101,
  FCVT_W: 0b11000, // FCVT.W.S, FCVT.WU.S, etc.
  FMV_X: 0b11100,  // FMV.X.W, FCLASS
  FCMP: 0b10100,   // FEQ, FLT, FLE
  FCVT_S: 0b01000, // FCVT.S.D, FCVT.D.S
  FCVT_FROM_INT: 0b11010, // FCVT.S.W, FCVT.S.WU, etc.
  FMV_W: 0b11110,  // FMV.W.X
} as const;

/**
 * Vector instruction categories (V extension).
 */
export const VectorFunct3 = {
  OPIVV: 0b000, // Vector-Vector integer
  OPFVV: 0b001, // Vector-Vector FP
  OPMVV: 0b010, // Vector-Vector mask/reduction
  OPIVI: 0b011, // Vector-Immediate integer
  OPIVX: 0b100, // Vector-Scalar integer
  OPFVF: 0b101, // Vector-Scalar FP
  OPMVX: 0b110, // Vector-Scalar mask
  OPCFG: 0b111, // Configuration (vsetvli, etc.)
} as const;

/**
 * Vector load/store width encoding.
 */
export const VectorWidth = {
  E8: 0b000,   // 8-bit elements
  E16: 0b101,  // 16-bit elements
  E32: 0b110,  // 32-bit elements
  E64: 0b111,  // 64-bit elements
} as const;

/**
 * C extension (compressed) opcodes (bits 1:0).
 */
export const CompressedOpcode = {
  C0: 0b00, // Quadrant 0
  C1: 0b01, // Quadrant 1
  C2: 0b10, // Quadrant 2
  // 0b11 is reserved for non-compressed instructions
} as const;

/**
 * C extension funct3 fields for each quadrant.
 */
export const CompressedFunct3 = {
  // Quadrant 0 (C0)
  C_ADDI4SPN: 0b000,
  C_FLD: 0b001,
  C_LW: 0b010,
  C_LD: 0b011, // RV64C
  C_FSD: 0b101,
  C_SW: 0b110,
  C_SD: 0b111, // RV64C

  // Quadrant 1 (C1)
  C_ADDI: 0b000, // Also C.NOP when rd=0, imm=0
  C_ADDIW: 0b001, // RV64C
  C_LI: 0b010,
  C_LUI_ADDI16SP: 0b011, // C.LUI or C.ADDI16SP based on rd
  C_MISC_ALU: 0b100, // C.SRLI, C.SRAI, C.ANDI, C.SUB, C.XOR, C.OR, C.AND, etc.
  C_J: 0b101,
  C_BEQZ: 0b110,
  C_BNEZ: 0b111,

  // Quadrant 2 (C2)
  C_SLLI: 0b000,
  C_FLDSP: 0b001,
  C_LWSP: 0b010,
  C_LDSP: 0b011, // RV64C
  C_JR_MV_EBREAK_JALR_ADD: 0b100,
  C_FSDSP: 0b101,
  C_SWSP: 0b110,
  C_SDSP: 0b111, // RV64C
} as const;
