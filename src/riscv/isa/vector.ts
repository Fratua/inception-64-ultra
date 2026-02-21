// ABOUTME: RISC-V Vector (V) extension instruction definitions per spec Section 3.3.
// ABOUTME: Defines ~300 vector instructions with VLEN=256, 4-lane SIMD.

import { Opcode, VectorFunct3, VectorWidth } from './opcodes';
import type { InstructionDef, InstructionCategory } from './instructions';

/**
 * Vector configuration per spec Section 3.3.
 */
export const VECTOR_CONFIG = {
  VLEN: 256,           // Vector register length in bits
  LANES: 4,            // Number of SIMD lanes
  ELEN: 64,            // Maximum element width
  MAX_LMUL: 8,         // Maximum LMUL
  MIN_LMUL: 0.125,     // Minimum LMUL (1/8)
} as const;

/**
 * Vector instruction subcategories.
 */
export type VectorSubcategory =
  | 'vconfig'      // Configuration (vsetvl/vsetvli/vsetivli)
  | 'vload'        // Vector loads
  | 'vstore'       // Vector stores
  | 'varith'       // Integer arithmetic
  | 'vfixed'       // Fixed-point arithmetic
  | 'vfp'          // Floating-point arithmetic
  | 'vreduce'      // Reductions
  | 'vmask'        // Mask operations
  | 'vpermute'     // Permutation operations
  | 'vmove';       // Move operations

/**
 * Vector instruction with additional metadata.
 */
export interface VectorInstructionDef extends InstructionDef {
  category: 'V';
  subcategory: VectorSubcategory;
  elementTypes?: ('i8' | 'i16' | 'i32' | 'i64' | 'f16' | 'f32' | 'f64')[];
}

// ============================================================================
// Vector Configuration Instructions (3 instructions)
// ============================================================================

export const V_CONFIG_INSTRUCTIONS: VectorInstructionDef[] = [
  {
    mnemonic: 'VSETVLI',
    category: 'V',
    subcategory: 'vconfig',
    format: 'I',
    opcode: Opcode.OP_V,
    funct3: VectorFunct3.OPCFG,
    description: 'Set Vector Length with Immediate vtype',
  },
  {
    mnemonic: 'VSETIVLI',
    category: 'V',
    subcategory: 'vconfig',
    format: 'I',
    opcode: Opcode.OP_V,
    funct3: VectorFunct3.OPCFG,
    description: 'Set Vector Length with Immediate AVL and vtype',
  },
  {
    mnemonic: 'VSETVL',
    category: 'V',
    subcategory: 'vconfig',
    format: 'R',
    opcode: Opcode.OP_V,
    funct3: VectorFunct3.OPCFG,
    description: 'Set Vector Length from Register',
  },
];

// ============================================================================
// Vector Load Instructions (~24 instructions)
// ============================================================================

const LOAD_WIDTHS = ['E8', 'E16', 'E32', 'E64'] as const;
const LOAD_TYPES = [
  { suffix: '', desc: 'Unit-stride' },
  { suffix: 'FF', desc: 'Unit-stride Fault-only-first' },
  { suffix: 'S', desc: 'Strided' },
  { suffix: 'X', desc: 'Indexed' },
] as const;

export const V_LOAD_INSTRUCTIONS: VectorInstructionDef[] = [];

// Generate unit-stride and strided loads
for (const width of LOAD_WIDTHS) {
  // Unit-stride load
  V_LOAD_INSTRUCTIONS.push({
    mnemonic: `VL${width}.V`,
    category: 'V',
    subcategory: 'vload',
    format: 'R',
    opcode: Opcode.LOAD_FP,
    funct3: VectorWidth[width],
    description: `Vector Unit-stride Load ${width.slice(1)}-bit`,
  });

  // Fault-only-first load
  V_LOAD_INSTRUCTIONS.push({
    mnemonic: `VL${width}FF.V`,
    category: 'V',
    subcategory: 'vload',
    format: 'R',
    opcode: Opcode.LOAD_FP,
    description: `Vector Fault-First Load ${width.slice(1)}-bit`,
  });

  // Strided load
  V_LOAD_INSTRUCTIONS.push({
    mnemonic: `VLS${width}.V`,
    category: 'V',
    subcategory: 'vload',
    format: 'R',
    opcode: Opcode.LOAD_FP,
    description: `Vector Strided Load ${width.slice(1)}-bit`,
  });

  // Indexed unordered load
  V_LOAD_INSTRUCTIONS.push({
    mnemonic: `VLUX${width}.V`,
    category: 'V',
    subcategory: 'vload',
    format: 'R',
    opcode: Opcode.LOAD_FP,
    description: `Vector Indexed Unordered Load ${width.slice(1)}-bit`,
  });

  // Indexed ordered load
  V_LOAD_INSTRUCTIONS.push({
    mnemonic: `VLOX${width}.V`,
    category: 'V',
    subcategory: 'vload',
    format: 'R',
    opcode: Opcode.LOAD_FP,
    description: `Vector Indexed Ordered Load ${width.slice(1)}-bit`,
  });
}

// Whole register loads (VL1R, VL2R, VL4R, VL8R)
for (const nreg of [1, 2, 4, 8]) {
  V_LOAD_INSTRUCTIONS.push({
    mnemonic: `VL${nreg}RE8.V`,
    category: 'V',
    subcategory: 'vload',
    format: 'R',
    opcode: Opcode.LOAD_FP,
    description: `Vector Load ${nreg} Whole Register(s)`,
  });
}

// ============================================================================
// Vector Store Instructions (~20 instructions)
// ============================================================================

export const V_STORE_INSTRUCTIONS: VectorInstructionDef[] = [];

for (const width of LOAD_WIDTHS) {
  // Unit-stride store
  V_STORE_INSTRUCTIONS.push({
    mnemonic: `VS${width}.V`,
    category: 'V',
    subcategory: 'vstore',
    format: 'R',
    opcode: Opcode.STORE_FP,
    description: `Vector Unit-stride Store ${width.slice(1)}-bit`,
  });

  // Strided store
  V_STORE_INSTRUCTIONS.push({
    mnemonic: `VSS${width}.V`,
    category: 'V',
    subcategory: 'vstore',
    format: 'R',
    opcode: Opcode.STORE_FP,
    description: `Vector Strided Store ${width.slice(1)}-bit`,
  });

  // Indexed unordered store
  V_STORE_INSTRUCTIONS.push({
    mnemonic: `VSUX${width}.V`,
    category: 'V',
    subcategory: 'vstore',
    format: 'R',
    opcode: Opcode.STORE_FP,
    description: `Vector Indexed Unordered Store ${width.slice(1)}-bit`,
  });

  // Indexed ordered store
  V_STORE_INSTRUCTIONS.push({
    mnemonic: `VSOX${width}.V`,
    category: 'V',
    subcategory: 'vstore',
    format: 'R',
    opcode: Opcode.STORE_FP,
    description: `Vector Indexed Ordered Store ${width.slice(1)}-bit`,
  });
}

// Whole register stores
for (const nreg of [1, 2, 4, 8]) {
  V_STORE_INSTRUCTIONS.push({
    mnemonic: `VS${nreg}R.V`,
    category: 'V',
    subcategory: 'vstore',
    format: 'R',
    opcode: Opcode.STORE_FP,
    description: `Vector Store ${nreg} Whole Register(s)`,
  });
}

// ============================================================================
// Vector Integer Arithmetic Instructions (~80 instructions)
// ============================================================================

const INTEGER_OPS = [
  // Basic arithmetic
  { mnemonic: 'VADD', desc: 'Add' },
  { mnemonic: 'VSUB', desc: 'Subtract' },
  { mnemonic: 'VRSUB', desc: 'Reverse Subtract' },

  // Min/Max
  { mnemonic: 'VMINU', desc: 'Minimum Unsigned' },
  { mnemonic: 'VMIN', desc: 'Minimum Signed' },
  { mnemonic: 'VMAXU', desc: 'Maximum Unsigned' },
  { mnemonic: 'VMAX', desc: 'Maximum Signed' },

  // Logical
  { mnemonic: 'VAND', desc: 'AND' },
  { mnemonic: 'VOR', desc: 'OR' },
  { mnemonic: 'VXOR', desc: 'XOR' },

  // Shifts
  { mnemonic: 'VSLL', desc: 'Shift Left Logical' },
  { mnemonic: 'VSRL', desc: 'Shift Right Logical' },
  { mnemonic: 'VSRA', desc: 'Shift Right Arithmetic' },

  // Narrowing shifts
  { mnemonic: 'VNSRL', desc: 'Narrowing Shift Right Logical' },
  { mnemonic: 'VNSRA', desc: 'Narrowing Shift Right Arithmetic' },

  // Compare
  { mnemonic: 'VMSEQ', desc: 'Compare Equal' },
  { mnemonic: 'VMSNE', desc: 'Compare Not Equal' },
  { mnemonic: 'VMSLTU', desc: 'Compare Less Than Unsigned' },
  { mnemonic: 'VMSLT', desc: 'Compare Less Than Signed' },
  { mnemonic: 'VMSLEU', desc: 'Compare Less or Equal Unsigned' },
  { mnemonic: 'VMSLE', desc: 'Compare Less or Equal Signed' },
  { mnemonic: 'VMSGTU', desc: 'Compare Greater Than Unsigned' },
  { mnemonic: 'VMSGT', desc: 'Compare Greater Than Signed' },

  // Multiply
  { mnemonic: 'VMUL', desc: 'Multiply' },
  { mnemonic: 'VMULH', desc: 'Multiply High Signed' },
  { mnemonic: 'VMULHU', desc: 'Multiply High Unsigned' },
  { mnemonic: 'VMULHSU', desc: 'Multiply High Signed-Unsigned' },

  // Divide
  { mnemonic: 'VDIVU', desc: 'Divide Unsigned' },
  { mnemonic: 'VDIV', desc: 'Divide Signed' },
  { mnemonic: 'VREMU', desc: 'Remainder Unsigned' },
  { mnemonic: 'VREM', desc: 'Remainder Signed' },

  // Widening operations
  { mnemonic: 'VWADDU', desc: 'Widening Add Unsigned' },
  { mnemonic: 'VWADD', desc: 'Widening Add Signed' },
  { mnemonic: 'VWSUBU', desc: 'Widening Subtract Unsigned' },
  { mnemonic: 'VWSUB', desc: 'Widening Subtract Signed' },
  { mnemonic: 'VWMUL', desc: 'Widening Multiply Signed' },
  { mnemonic: 'VWMULU', desc: 'Widening Multiply Unsigned' },
  { mnemonic: 'VWMULSU', desc: 'Widening Multiply Signed-Unsigned' },

  // Multiply-Add
  { mnemonic: 'VMACC', desc: 'Multiply-Accumulate' },
  { mnemonic: 'VNMSAC', desc: 'Negated Multiply-Subtract-Accumulate' },
  { mnemonic: 'VMADD', desc: 'Multiply-Add' },
  { mnemonic: 'VNMSUB', desc: 'Negated Multiply-Subtract' },

  // Widening Multiply-Add
  { mnemonic: 'VWMACCU', desc: 'Widening Multiply-Accumulate Unsigned' },
  { mnemonic: 'VWMACC', desc: 'Widening Multiply-Accumulate Signed' },
  { mnemonic: 'VWMACCSU', desc: 'Widening Multiply-Accumulate Signed-Unsigned' },
  { mnemonic: 'VWMACCUS', desc: 'Widening Multiply-Accumulate Unsigned-Signed' },

  // Merge and Move
  { mnemonic: 'VMERGE', desc: 'Merge' },
  { mnemonic: 'VMV', desc: 'Move' },
];

export const V_INTEGER_INSTRUCTIONS: VectorInstructionDef[] = [];

for (const op of INTEGER_OPS) {
  // Vector-Vector form
  V_INTEGER_INSTRUCTIONS.push({
    mnemonic: `${op.mnemonic}.VV`,
    category: 'V',
    subcategory: 'varith',
    format: 'R',
    opcode: Opcode.OP_V,
    funct3: VectorFunct3.OPIVV,
    description: `Vector ${op.desc} Vector-Vector`,
  });

  // Vector-Scalar (register) form
  V_INTEGER_INSTRUCTIONS.push({
    mnemonic: `${op.mnemonic}.VX`,
    category: 'V',
    subcategory: 'varith',
    format: 'R',
    opcode: Opcode.OP_V,
    funct3: VectorFunct3.OPIVX,
    description: `Vector ${op.desc} Vector-Scalar`,
  });

  // Vector-Immediate form (where applicable)
  if (!op.mnemonic.includes('MUL') && !op.mnemonic.includes('DIV') && !op.mnemonic.includes('REM')) {
    V_INTEGER_INSTRUCTIONS.push({
      mnemonic: `${op.mnemonic}.VI`,
      category: 'V',
      subcategory: 'varith',
      format: 'R',
      opcode: Opcode.OP_V,
      funct3: VectorFunct3.OPIVI,
      description: `Vector ${op.desc} Vector-Immediate`,
    });
  }
}

// ============================================================================
// Vector Fixed-Point Instructions (~30 instructions)
// ============================================================================

const FIXED_POINT_OPS = [
  { mnemonic: 'VSADDU', desc: 'Saturating Add Unsigned' },
  { mnemonic: 'VSADD', desc: 'Saturating Add Signed' },
  { mnemonic: 'VSSUBU', desc: 'Saturating Subtract Unsigned' },
  { mnemonic: 'VSSUB', desc: 'Saturating Subtract Signed' },
  { mnemonic: 'VAADDU', desc: 'Averaging Add Unsigned' },
  { mnemonic: 'VAADD', desc: 'Averaging Add Signed' },
  { mnemonic: 'VASUBU', desc: 'Averaging Subtract Unsigned' },
  { mnemonic: 'VASUB', desc: 'Averaging Subtract Signed' },
  { mnemonic: 'VSMUL', desc: 'Saturating Multiply' },
  { mnemonic: 'VSSRL', desc: 'Scaling Shift Right Logical' },
  { mnemonic: 'VSSRA', desc: 'Scaling Shift Right Arithmetic' },
  { mnemonic: 'VNCLIPU', desc: 'Narrowing Clip Unsigned' },
  { mnemonic: 'VNCLIP', desc: 'Narrowing Clip Signed' },
];

export const V_FIXED_POINT_INSTRUCTIONS: VectorInstructionDef[] = [];

for (const op of FIXED_POINT_OPS) {
  V_FIXED_POINT_INSTRUCTIONS.push({
    mnemonic: `${op.mnemonic}.VV`,
    category: 'V',
    subcategory: 'vfixed',
    format: 'R',
    opcode: Opcode.OP_V,
    funct3: VectorFunct3.OPIVV,
    description: `Vector ${op.desc} Vector-Vector`,
  });

  V_FIXED_POINT_INSTRUCTIONS.push({
    mnemonic: `${op.mnemonic}.VX`,
    category: 'V',
    subcategory: 'vfixed',
    format: 'R',
    opcode: Opcode.OP_V,
    funct3: VectorFunct3.OPIVX,
    description: `Vector ${op.desc} Vector-Scalar`,
  });
}

// ============================================================================
// Vector Floating-Point Instructions (~60 instructions)
// ============================================================================

const FP_OPS = [
  // Basic arithmetic
  { mnemonic: 'VFADD', desc: 'FP Add' },
  { mnemonic: 'VFSUB', desc: 'FP Subtract' },
  { mnemonic: 'VFRSUB', desc: 'FP Reverse Subtract' },
  { mnemonic: 'VFMUL', desc: 'FP Multiply' },
  { mnemonic: 'VFDIV', desc: 'FP Divide' },
  { mnemonic: 'VFRDIV', desc: 'FP Reverse Divide' },

  // Widening FP
  { mnemonic: 'VFWADD', desc: 'Widening FP Add' },
  { mnemonic: 'VFWSUB', desc: 'Widening FP Subtract' },
  { mnemonic: 'VFWMUL', desc: 'Widening FP Multiply' },

  // FMA
  { mnemonic: 'VFMACC', desc: 'FP Multiply-Accumulate' },
  { mnemonic: 'VFNMACC', desc: 'FP Negated Multiply-Accumulate' },
  { mnemonic: 'VFMSAC', desc: 'FP Multiply-Subtract-Accumulate' },
  { mnemonic: 'VFNMSAC', desc: 'FP Negated Multiply-Subtract-Accumulate' },
  { mnemonic: 'VFMADD', desc: 'FP Multiply-Add' },
  { mnemonic: 'VFNMADD', desc: 'FP Negated Multiply-Add' },
  { mnemonic: 'VFMSUB', desc: 'FP Multiply-Subtract' },
  { mnemonic: 'VFNMSUB', desc: 'FP Negated Multiply-Subtract' },

  // Widening FMA
  { mnemonic: 'VFWMACC', desc: 'Widening FP Multiply-Accumulate' },
  { mnemonic: 'VFWNMACC', desc: 'Widening FP Negated Multiply-Accumulate' },
  { mnemonic: 'VFWMSAC', desc: 'Widening FP Multiply-Subtract-Accumulate' },
  { mnemonic: 'VFWNMSAC', desc: 'Widening FP Negated Multiply-Subtract-Accumulate' },

  // Min/Max
  { mnemonic: 'VFMIN', desc: 'FP Minimum' },
  { mnemonic: 'VFMAX', desc: 'FP Maximum' },

  // Sign manipulation
  { mnemonic: 'VFSGNJ', desc: 'FP Sign Inject' },
  { mnemonic: 'VFSGNJN', desc: 'FP Sign Inject Negate' },
  { mnemonic: 'VFSGNJX', desc: 'FP Sign Inject XOR' },

  // Compare
  { mnemonic: 'VMFEQ', desc: 'FP Compare Equal' },
  { mnemonic: 'VMFNE', desc: 'FP Compare Not Equal' },
  { mnemonic: 'VMFLT', desc: 'FP Compare Less Than' },
  { mnemonic: 'VMFLE', desc: 'FP Compare Less or Equal' },
  { mnemonic: 'VMFGT', desc: 'FP Compare Greater Than' },
  { mnemonic: 'VMFGE', desc: 'FP Compare Greater or Equal' },

  // Merge and Move
  { mnemonic: 'VFMERGE', desc: 'FP Merge' },
  { mnemonic: 'VFMV', desc: 'FP Move' },
];

export const V_FP_INSTRUCTIONS: VectorInstructionDef[] = [];

for (const op of FP_OPS) {
  // Vector-Vector form
  V_FP_INSTRUCTIONS.push({
    mnemonic: `${op.mnemonic}.VV`,
    category: 'V',
    subcategory: 'vfp',
    format: 'R',
    opcode: Opcode.OP_V,
    funct3: VectorFunct3.OPFVV,
    description: `Vector ${op.desc} Vector-Vector`,
  });

  // Vector-Scalar (FP register) form
  V_FP_INSTRUCTIONS.push({
    mnemonic: `${op.mnemonic}.VF`,
    category: 'V',
    subcategory: 'vfp',
    format: 'R',
    opcode: Opcode.OP_V,
    funct3: VectorFunct3.OPFVF,
    description: `Vector ${op.desc} Vector-Scalar`,
  });
}

// Single-operand FP instructions
const FP_UNARY_OPS = [
  { mnemonic: 'VFSQRT', desc: 'FP Square Root' },
  { mnemonic: 'VFRSQRT7', desc: 'FP Reciprocal Square Root Estimate (7 bits)' },
  { mnemonic: 'VFREC7', desc: 'FP Reciprocal Estimate (7 bits)' },
  { mnemonic: 'VFCLASS', desc: 'FP Classify' },
];

for (const op of FP_UNARY_OPS) {
  V_FP_INSTRUCTIONS.push({
    mnemonic: `${op.mnemonic}.V`,
    category: 'V',
    subcategory: 'vfp',
    format: 'R',
    opcode: Opcode.OP_V,
    funct3: VectorFunct3.OPFVV,
    description: `Vector ${op.desc}`,
  });
}

// Conversions
const FP_CONVERT_OPS = [
  { mnemonic: 'VFCVT.XU.F', desc: 'Convert FP to Unsigned Integer' },
  { mnemonic: 'VFCVT.X.F', desc: 'Convert FP to Signed Integer' },
  { mnemonic: 'VFCVT.RTZ.XU.F', desc: 'Convert FP to Unsigned Integer (Round to Zero)' },
  { mnemonic: 'VFCVT.RTZ.X.F', desc: 'Convert FP to Signed Integer (Round to Zero)' },
  { mnemonic: 'VFCVT.F.XU', desc: 'Convert Unsigned Integer to FP' },
  { mnemonic: 'VFCVT.F.X', desc: 'Convert Signed Integer to FP' },
  { mnemonic: 'VFWCVT.XU.F', desc: 'Widening Convert FP to Unsigned Integer' },
  { mnemonic: 'VFWCVT.X.F', desc: 'Widening Convert FP to Signed Integer' },
  { mnemonic: 'VFWCVT.F.XU', desc: 'Widening Convert Unsigned Integer to FP' },
  { mnemonic: 'VFWCVT.F.X', desc: 'Widening Convert Signed Integer to FP' },
  { mnemonic: 'VFWCVT.F.F', desc: 'Widening Convert FP to FP' },
  { mnemonic: 'VFNCVT.XU.F', desc: 'Narrowing Convert FP to Unsigned Integer' },
  { mnemonic: 'VFNCVT.X.F', desc: 'Narrowing Convert FP to Signed Integer' },
  { mnemonic: 'VFNCVT.F.XU', desc: 'Narrowing Convert Unsigned Integer to FP' },
  { mnemonic: 'VFNCVT.F.X', desc: 'Narrowing Convert Signed Integer to FP' },
  { mnemonic: 'VFNCVT.F.F', desc: 'Narrowing Convert FP to FP' },
  { mnemonic: 'VFNCVT.ROD.F.F', desc: 'Narrowing Convert FP to FP (Round to Odd)' },
];

for (const op of FP_CONVERT_OPS) {
  V_FP_INSTRUCTIONS.push({
    mnemonic: `${op.mnemonic}.V`,
    category: 'V',
    subcategory: 'vfp',
    format: 'R',
    opcode: Opcode.OP_V,
    funct3: VectorFunct3.OPFVV,
    description: `Vector ${op.desc}`,
  });
}

// ============================================================================
// Vector Reduction Instructions (~20 instructions)
// ============================================================================

const REDUCE_OPS = [
  // Integer reductions
  { mnemonic: 'VREDSUM', desc: 'Sum Reduction' },
  { mnemonic: 'VREDAND', desc: 'AND Reduction' },
  { mnemonic: 'VREDOR', desc: 'OR Reduction' },
  { mnemonic: 'VREDXOR', desc: 'XOR Reduction' },
  { mnemonic: 'VREDMINU', desc: 'Minimum Unsigned Reduction' },
  { mnemonic: 'VREDMIN', desc: 'Minimum Signed Reduction' },
  { mnemonic: 'VREDMAXU', desc: 'Maximum Unsigned Reduction' },
  { mnemonic: 'VREDMAX', desc: 'Maximum Signed Reduction' },

  // Widening integer reductions
  { mnemonic: 'VWREDSUMU', desc: 'Widening Sum Unsigned Reduction' },
  { mnemonic: 'VWREDSUM', desc: 'Widening Sum Signed Reduction' },

  // FP reductions
  { mnemonic: 'VFREDOSUM', desc: 'Ordered FP Sum Reduction' },
  { mnemonic: 'VFREDUSUM', desc: 'Unordered FP Sum Reduction' },
  { mnemonic: 'VFREDMAX', desc: 'FP Maximum Reduction' },
  { mnemonic: 'VFREDMIN', desc: 'FP Minimum Reduction' },

  // Widening FP reductions
  { mnemonic: 'VFWREDOSUM', desc: 'Widening Ordered FP Sum Reduction' },
  { mnemonic: 'VFWREDUSUM', desc: 'Widening Unordered FP Sum Reduction' },
];

export const V_REDUCE_INSTRUCTIONS: VectorInstructionDef[] = [];

for (const op of REDUCE_OPS) {
  V_REDUCE_INSTRUCTIONS.push({
    mnemonic: `${op.mnemonic}.VS`,
    category: 'V',
    subcategory: 'vreduce',
    format: 'R',
    opcode: Opcode.OP_V,
    funct3: op.mnemonic.startsWith('VF') ? VectorFunct3.OPFVV : VectorFunct3.OPMVV,
    description: `Vector ${op.desc}`,
  });
}

// ============================================================================
// Vector Mask Instructions (~16 instructions)
// ============================================================================

export const V_MASK_INSTRUCTIONS: VectorInstructionDef[] = [
  // Mask-register logical
  { mnemonic: 'VMAND.MM', category: 'V', subcategory: 'vmask', format: 'R', opcode: Opcode.OP_V, funct3: VectorFunct3.OPMVV, description: 'Mask AND' },
  { mnemonic: 'VMNAND.MM', category: 'V', subcategory: 'vmask', format: 'R', opcode: Opcode.OP_V, funct3: VectorFunct3.OPMVV, description: 'Mask NAND' },
  { mnemonic: 'VMANDN.MM', category: 'V', subcategory: 'vmask', format: 'R', opcode: Opcode.OP_V, funct3: VectorFunct3.OPMVV, description: 'Mask AND-NOT' },
  { mnemonic: 'VMXOR.MM', category: 'V', subcategory: 'vmask', format: 'R', opcode: Opcode.OP_V, funct3: VectorFunct3.OPMVV, description: 'Mask XOR' },
  { mnemonic: 'VMOR.MM', category: 'V', subcategory: 'vmask', format: 'R', opcode: Opcode.OP_V, funct3: VectorFunct3.OPMVV, description: 'Mask OR' },
  { mnemonic: 'VMNOR.MM', category: 'V', subcategory: 'vmask', format: 'R', opcode: Opcode.OP_V, funct3: VectorFunct3.OPMVV, description: 'Mask NOR' },
  { mnemonic: 'VMORN.MM', category: 'V', subcategory: 'vmask', format: 'R', opcode: Opcode.OP_V, funct3: VectorFunct3.OPMVV, description: 'Mask OR-NOT' },
  { mnemonic: 'VMXNOR.MM', category: 'V', subcategory: 'vmask', format: 'R', opcode: Opcode.OP_V, funct3: VectorFunct3.OPMVV, description: 'Mask XNOR' },

  // Mask population count
  { mnemonic: 'VCPOP.M', category: 'V', subcategory: 'vmask', format: 'R', opcode: Opcode.OP_V, funct3: VectorFunct3.OPMVV, description: 'Count Population in Mask' },
  { mnemonic: 'VFIRST.M', category: 'V', subcategory: 'vmask', format: 'R', opcode: Opcode.OP_V, funct3: VectorFunct3.OPMVV, description: 'Find First Set Bit' },

  // Mask set
  { mnemonic: 'VMSBF.M', category: 'V', subcategory: 'vmask', format: 'R', opcode: Opcode.OP_V, funct3: VectorFunct3.OPMVV, description: 'Set Before First' },
  { mnemonic: 'VMSIF.M', category: 'V', subcategory: 'vmask', format: 'R', opcode: Opcode.OP_V, funct3: VectorFunct3.OPMVV, description: 'Set Including First' },
  { mnemonic: 'VMSOF.M', category: 'V', subcategory: 'vmask', format: 'R', opcode: Opcode.OP_V, funct3: VectorFunct3.OPMVV, description: 'Set Only First' },

  // Iota
  { mnemonic: 'VIOTA.M', category: 'V', subcategory: 'vmask', format: 'R', opcode: Opcode.OP_V, funct3: VectorFunct3.OPMVV, description: 'Iota (Count 1s before each element)' },

  // Element index
  { mnemonic: 'VID.V', category: 'V', subcategory: 'vmask', format: 'R', opcode: Opcode.OP_V, funct3: VectorFunct3.OPMVV, description: 'Element Index' },
];

// ============================================================================
// Vector Permutation Instructions (~20 instructions)
// ============================================================================

export const V_PERMUTE_INSTRUCTIONS: VectorInstructionDef[] = [
  // Scalar move
  { mnemonic: 'VMV.X.S', category: 'V', subcategory: 'vpermute', format: 'R', opcode: Opcode.OP_V, funct3: VectorFunct3.OPMVV, description: 'Move Scalar to X Register' },
  { mnemonic: 'VMV.S.X', category: 'V', subcategory: 'vpermute', format: 'R', opcode: Opcode.OP_V, funct3: VectorFunct3.OPMVX, description: 'Move X Register to Scalar' },
  { mnemonic: 'VFMV.F.S', category: 'V', subcategory: 'vpermute', format: 'R', opcode: Opcode.OP_V, funct3: VectorFunct3.OPFVV, description: 'Move Scalar to FP Register' },
  { mnemonic: 'VFMV.S.F', category: 'V', subcategory: 'vpermute', format: 'R', opcode: Opcode.OP_V, funct3: VectorFunct3.OPFVF, description: 'Move FP Register to Scalar' },

  // Slide
  { mnemonic: 'VSLIDEUP.VX', category: 'V', subcategory: 'vpermute', format: 'R', opcode: Opcode.OP_V, funct3: VectorFunct3.OPMVX, description: 'Slide Up by X' },
  { mnemonic: 'VSLIDEUP.VI', category: 'V', subcategory: 'vpermute', format: 'R', opcode: Opcode.OP_V, funct3: VectorFunct3.OPIVI, description: 'Slide Up by Immediate' },
  { mnemonic: 'VSLIDEDOWN.VX', category: 'V', subcategory: 'vpermute', format: 'R', opcode: Opcode.OP_V, funct3: VectorFunct3.OPMVX, description: 'Slide Down by X' },
  { mnemonic: 'VSLIDEDOWN.VI', category: 'V', subcategory: 'vpermute', format: 'R', opcode: Opcode.OP_V, funct3: VectorFunct3.OPIVI, description: 'Slide Down by Immediate' },
  { mnemonic: 'VSLIDE1UP.VX', category: 'V', subcategory: 'vpermute', format: 'R', opcode: Opcode.OP_V, funct3: VectorFunct3.OPMVX, description: 'Slide Up by 1' },
  { mnemonic: 'VFSLIDE1UP.VF', category: 'V', subcategory: 'vpermute', format: 'R', opcode: Opcode.OP_V, funct3: VectorFunct3.OPFVF, description: 'FP Slide Up by 1' },
  { mnemonic: 'VSLIDE1DOWN.VX', category: 'V', subcategory: 'vpermute', format: 'R', opcode: Opcode.OP_V, funct3: VectorFunct3.OPMVX, description: 'Slide Down by 1' },
  { mnemonic: 'VFSLIDE1DOWN.VF', category: 'V', subcategory: 'vpermute', format: 'R', opcode: Opcode.OP_V, funct3: VectorFunct3.OPFVF, description: 'FP Slide Down by 1' },

  // Gather
  { mnemonic: 'VRGATHER.VV', category: 'V', subcategory: 'vpermute', format: 'R', opcode: Opcode.OP_V, funct3: VectorFunct3.OPIVV, description: 'Gather with Vector Indices' },
  { mnemonic: 'VRGATHER.VX', category: 'V', subcategory: 'vpermute', format: 'R', opcode: Opcode.OP_V, funct3: VectorFunct3.OPIVX, description: 'Gather with X Index' },
  { mnemonic: 'VRGATHER.VI', category: 'V', subcategory: 'vpermute', format: 'R', opcode: Opcode.OP_V, funct3: VectorFunct3.OPIVI, description: 'Gather with Immediate Index' },
  { mnemonic: 'VRGATHEREI16.VV', category: 'V', subcategory: 'vpermute', format: 'R', opcode: Opcode.OP_V, funct3: VectorFunct3.OPIVV, description: 'Gather with 16-bit Vector Indices' },

  // Compress
  { mnemonic: 'VCOMPRESS.VM', category: 'V', subcategory: 'vpermute', format: 'R', opcode: Opcode.OP_V, funct3: VectorFunct3.OPMVV, description: 'Compress Active Elements' },

  // Whole register move
  { mnemonic: 'VMV1R.V', category: 'V', subcategory: 'vpermute', format: 'R', opcode: Opcode.OP_V, description: 'Whole Register Move (1 reg)' },
  { mnemonic: 'VMV2R.V', category: 'V', subcategory: 'vpermute', format: 'R', opcode: Opcode.OP_V, description: 'Whole Register Move (2 regs)' },
  { mnemonic: 'VMV4R.V', category: 'V', subcategory: 'vpermute', format: 'R', opcode: Opcode.OP_V, description: 'Whole Register Move (4 regs)' },
  { mnemonic: 'VMV8R.V', category: 'V', subcategory: 'vpermute', format: 'R', opcode: Opcode.OP_V, description: 'Whole Register Move (8 regs)' },
];

// ============================================================================
// Combined Vector Instructions
// ============================================================================

export const ALL_VECTOR_INSTRUCTIONS: VectorInstructionDef[] = [
  ...V_CONFIG_INSTRUCTIONS,
  ...V_LOAD_INSTRUCTIONS,
  ...V_STORE_INSTRUCTIONS,
  ...V_INTEGER_INSTRUCTIONS,
  ...V_FIXED_POINT_INSTRUCTIONS,
  ...V_FP_INSTRUCTIONS,
  ...V_REDUCE_INSTRUCTIONS,
  ...V_MASK_INSTRUCTIONS,
  ...V_PERMUTE_INSTRUCTIONS,
];

/**
 * Get vector instruction count by subcategory.
 */
export function getVectorInstructionCountBySubcategory(): Record<VectorSubcategory, number> {
  const counts: Partial<Record<VectorSubcategory, number>> = {};
  for (const instr of ALL_VECTOR_INSTRUCTIONS) {
    counts[instr.subcategory] = (counts[instr.subcategory] ?? 0) + 1;
  }
  return counts as Record<VectorSubcategory, number>;
}

/**
 * Total vector instruction count.
 */
export const VECTOR_INSTRUCTION_COUNT = ALL_VECTOR_INSTRUCTIONS.length;
