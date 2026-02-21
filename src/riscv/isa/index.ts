// ABOUTME: RISC-V RV64GCV ISA module exports.
// ABOUTME: Re-exports all ISA definitions for convenient importing.

// Opcodes and encoding fields
export {
  Opcode,
  type OpcodeType,
  LoadFunct3,
  StoreFunct3,
  BranchFunct3,
  OpImmFunct3,
  OpFunct3,
  OpFunct7,
  MulDivFunct3,
  SystemFunct3,
  AmoFunct5,
  AmoFunct3,
  FpFunct5,
  FpFormat,
  FpRoundingMode,
  VectorFunct3,
  VectorWidth,
  CompressedOpcode,
  CompressedFunct3,
} from './opcodes';

// Instruction encoding/decoding
export {
  type InstructionFormat,
  type InstructionBase,
  type RFormatInstruction,
  type IFormatInstruction,
  type SFormatInstruction,
  type BFormatInstruction,
  type UFormatInstruction,
  type JFormatInstruction,
  type R4FormatInstruction,
  type CompressedInstruction,
  type DecodedInstruction,
  signExtend,
  signExtend64,
  extractBits,
  isCompressedInstruction,
  decodeInstruction,
  encodeRFormat,
  encodeIFormat,
  encodeSFormat,
  encodeBFormat,
  encodeUFormat,
  encodeJFormat,
} from './encoding';

// Register definitions
export {
  INTEGER_REGISTER_COUNT,
  INTEGER_REGISTER_WIDTH,
  FP_REGISTER_COUNT,
  FP_REGISTER_WIDTH,
  VECTOR_REGISTER_COUNT,
  VLEN,
  VECTOR_LANES,
  PhysicalRegisterFile,
  IntegerRegisterABI,
  FPRegisterABI,
  getIntegerRegisterName,
  getFPRegisterName,
  getVectorRegisterName,
  type ArchitecturalState,
  createArchitecturalState,
  readIntegerRegister,
  writeIntegerRegister,
  readFPRegister,
  writeFPRegister,
  readVectorElement,
  writeVectorElement,
  compressedRegisterIndex,
} from './registers';

// CSR definitions
export {
  CSR,
  type CSRAddress,
  CSRAccess,
  getCSRPrivilege,
  isCSRReadOnly,
  MISAExtension,
  MISA_RV64GCV,
  MStatusField,
  StatusValue,
  PrivilegeLevel,
  TrapCause,
  FCSRField,
  VTypeField,
  VSEW,
  VLMUL,
  type CSRState,
  createCSRState,
  readCSR,
  writeCSR,
} from './csr';

// Instruction definitions
export {
  type InstructionCategory,
  type InstructionDef,
  RV64I_INSTRUCTIONS,
  M_INSTRUCTIONS,
  A_INSTRUCTIONS,
  ZICSR_INSTRUCTIONS,
  ZIFENCEI_INSTRUCTIONS,
  F_INSTRUCTIONS,
  D_INSTRUCTIONS,
  C_INSTRUCTIONS,
  ALL_INSTRUCTIONS,
  getInstructionCountByCategory,
  findInstruction,
  getInstructionsByCategory,
} from './instructions';

// Vector extension
export {
  VECTOR_CONFIG,
  type VectorSubcategory,
  type VectorInstructionDef,
  V_CONFIG_INSTRUCTIONS,
  V_LOAD_INSTRUCTIONS,
  V_STORE_INSTRUCTIONS,
  V_INTEGER_INSTRUCTIONS,
  V_FIXED_POINT_INSTRUCTIONS,
  V_FP_INSTRUCTIONS,
  V_REDUCE_INSTRUCTIONS,
  V_MASK_INSTRUCTIONS,
  V_PERMUTE_INSTRUCTIONS,
  ALL_VECTOR_INSTRUCTIONS,
  getVectorInstructionCountBySubcategory,
  VECTOR_INSTRUCTION_COUNT,
} from './vector';

// Total instruction count
import { ALL_INSTRUCTIONS } from './instructions';
import { VECTOR_INSTRUCTION_COUNT } from './vector';

export const TOTAL_INSTRUCTION_COUNT = ALL_INSTRUCTIONS.length + VECTOR_INSTRUCTION_COUNT;
