// ABOUTME: Encoder module exports.
// ABOUTME: Re-exports all encoder components for convenient importing.

export { Encoder, EncoderError, type EncodedInstruction, type EncodingContext } from './Encoder';
export {
  INSTRUCTION_TABLE,
  lookupInstruction,
  isInstruction,
  getAllMnemonics,
  getInstructionsByExtension,
  type AssemblerInstructionDef,
  type OperandPattern,
} from './InstructionTable';
export * from './formats';
