// ABOUTME: Instruction decoder module exports.
// ABOUTME: Provides instruction decoding from raw bits to MicroOps.

export {
  InstructionDecoder,
  createInstructionDecoder,
  extractFields,
  InternalOpcode,
  type DecodedFields,
  type DecodeResult,
} from './InstructionDecoder';

export {
  CExtensionDecoder,
  createCExtensionDecoder,
  type CExpansionResult,
} from './CExtension';
