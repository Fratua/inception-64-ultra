// ABOUTME: Assembler directive definitions for RISC-V assembler.
// ABOUTME: Defines all supported assembler directives and their argument types.

/**
 * Directive argument type specifications.
 */
export type DirectiveArgType =
  | 'integer'      // Numeric constant
  | 'string'       // String literal
  | 'symbol'       // Symbol/label name
  | 'expression'   // Arithmetic expression
  | 'register'     // Register name
  | 'optional';    // Optional argument (modifier)

/**
 * Directive definition.
 */
export interface DirectiveDef {
  name: string;
  description: string;
  args: DirectiveArgSpec[];
  repeatable?: boolean;  // Can have multiple comma-separated values
  category: DirectiveCategory;
}

/**
 * Directive argument specification.
 */
export interface DirectiveArgSpec {
  type: DirectiveArgType;
  name: string;
  optional?: boolean;
  defaultValue?: string | number | bigint;
}

/**
 * Directive categories.
 */
export type DirectiveCategory =
  | 'section'      // Section selection
  | 'symbol'       // Symbol manipulation
  | 'data'         // Data emission
  | 'alignment'    // Alignment control
  | 'option'       // Assembler options
  | 'macro'        // Macro definition
  | 'conditional'  // Conditional assembly
  | 'debug'        // Debug information
  | 'other';       // Miscellaneous

/**
 * All supported assembler directives.
 */
export const DIRECTIVES: ReadonlyMap<string, DirectiveDef> = new Map([
  // Section directives
  ['.text', {
    name: '.text',
    description: 'Switch to text (code) section',
    args: [],
    category: 'section',
  }],
  ['.data', {
    name: '.data',
    description: 'Switch to data section',
    args: [],
    category: 'section',
  }],
  ['.rodata', {
    name: '.rodata',
    description: 'Switch to read-only data section',
    args: [],
    category: 'section',
  }],
  ['.bss', {
    name: '.bss',
    description: 'Switch to uninitialized data section',
    args: [],
    category: 'section',
  }],
  ['.section', {
    name: '.section',
    description: 'Switch to named section',
    args: [
      { type: 'string', name: 'name' },
      { type: 'string', name: 'flags', optional: true },
    ],
    category: 'section',
  }],

  // Symbol directives
  ['.globl', {
    name: '.globl',
    description: 'Make symbol globally visible',
    args: [{ type: 'symbol', name: 'symbol' }],
    category: 'symbol',
  }],
  ['.global', {
    name: '.global',
    description: 'Make symbol globally visible (alias for .globl)',
    args: [{ type: 'symbol', name: 'symbol' }],
    category: 'symbol',
  }],
  ['.local', {
    name: '.local',
    description: 'Mark symbol as local',
    args: [{ type: 'symbol', name: 'symbol' }],
    category: 'symbol',
  }],
  ['.weak', {
    name: '.weak',
    description: 'Mark symbol as weak',
    args: [{ type: 'symbol', name: 'symbol' }],
    category: 'symbol',
  }],
  ['.type', {
    name: '.type',
    description: 'Set symbol type',
    args: [
      { type: 'symbol', name: 'symbol' },
      { type: 'symbol', name: 'type' },  // @function, @object, etc.
    ],
    category: 'symbol',
  }],
  ['.size', {
    name: '.size',
    description: 'Set symbol size',
    args: [
      { type: 'symbol', name: 'symbol' },
      { type: 'expression', name: 'size' },
    ],
    category: 'symbol',
  }],
  ['.equ', {
    name: '.equ',
    description: 'Define symbol with value',
    args: [
      { type: 'symbol', name: 'symbol' },
      { type: 'expression', name: 'value' },
    ],
    category: 'symbol',
  }],
  ['.set', {
    name: '.set',
    description: 'Define symbol with value (alias for .equ)',
    args: [
      { type: 'symbol', name: 'symbol' },
      { type: 'expression', name: 'value' },
    ],
    category: 'symbol',
  }],
  ['.equiv', {
    name: '.equiv',
    description: 'Define symbol (error if already defined)',
    args: [
      { type: 'symbol', name: 'symbol' },
      { type: 'expression', name: 'value' },
    ],
    category: 'symbol',
  }],

  // Data directives
  ['.byte', {
    name: '.byte',
    description: 'Emit byte values',
    args: [{ type: 'expression', name: 'value' }],
    repeatable: true,
    category: 'data',
  }],
  ['.half', {
    name: '.half',
    description: 'Emit 16-bit halfword values',
    args: [{ type: 'expression', name: 'value' }],
    repeatable: true,
    category: 'data',
  }],
  ['.short', {
    name: '.short',
    description: 'Emit 16-bit values (alias for .half)',
    args: [{ type: 'expression', name: 'value' }],
    repeatable: true,
    category: 'data',
  }],
  ['.word', {
    name: '.word',
    description: 'Emit 32-bit word values',
    args: [{ type: 'expression', name: 'value' }],
    repeatable: true,
    category: 'data',
  }],
  ['.long', {
    name: '.long',
    description: 'Emit 32-bit values (alias for .word)',
    args: [{ type: 'expression', name: 'value' }],
    repeatable: true,
    category: 'data',
  }],
  ['.dword', {
    name: '.dword',
    description: 'Emit 64-bit doubleword values',
    args: [{ type: 'expression', name: 'value' }],
    repeatable: true,
    category: 'data',
  }],
  ['.quad', {
    name: '.quad',
    description: 'Emit 64-bit values (alias for .dword)',
    args: [{ type: 'expression', name: 'value' }],
    repeatable: true,
    category: 'data',
  }],
  ['.float', {
    name: '.float',
    description: 'Emit 32-bit floating-point values',
    args: [{ type: 'expression', name: 'value' }],
    repeatable: true,
    category: 'data',
  }],
  ['.double', {
    name: '.double',
    description: 'Emit 64-bit floating-point values',
    args: [{ type: 'expression', name: 'value' }],
    repeatable: true,
    category: 'data',
  }],
  ['.ascii', {
    name: '.ascii',
    description: 'Emit string without null terminator',
    args: [{ type: 'string', name: 'string' }],
    category: 'data',
  }],
  ['.asciz', {
    name: '.asciz',
    description: 'Emit null-terminated string',
    args: [{ type: 'string', name: 'string' }],
    category: 'data',
  }],
  ['.string', {
    name: '.string',
    description: 'Emit null-terminated string (alias for .asciz)',
    args: [{ type: 'string', name: 'string' }],
    category: 'data',
  }],
  ['.zero', {
    name: '.zero',
    description: 'Emit N zero bytes',
    args: [{ type: 'integer', name: 'count' }],
    category: 'data',
  }],
  ['.space', {
    name: '.space',
    description: 'Emit N bytes (optionally filled with value)',
    args: [
      { type: 'integer', name: 'count' },
      { type: 'integer', name: 'fill', optional: true, defaultValue: 0 },
    ],
    category: 'data',
  }],
  ['.skip', {
    name: '.skip',
    description: 'Skip N bytes (alias for .space)',
    args: [
      { type: 'integer', name: 'count' },
      { type: 'integer', name: 'fill', optional: true, defaultValue: 0 },
    ],
    category: 'data',
  }],
  ['.fill', {
    name: '.fill',
    description: 'Fill with repeated values',
    args: [
      { type: 'integer', name: 'repeat' },
      { type: 'integer', name: 'size', optional: true, defaultValue: 1 },
      { type: 'integer', name: 'value', optional: true, defaultValue: 0 },
    ],
    category: 'data',
  }],

  // Alignment directives
  ['.align', {
    name: '.align',
    description: 'Align to power-of-2 boundary',
    args: [
      { type: 'integer', name: 'alignment' },
      { type: 'integer', name: 'fill', optional: true },
      { type: 'integer', name: 'max', optional: true },
    ],
    category: 'alignment',
  }],
  ['.balign', {
    name: '.balign',
    description: 'Align to byte boundary',
    args: [
      { type: 'integer', name: 'alignment' },
      { type: 'integer', name: 'fill', optional: true },
      { type: 'integer', name: 'max', optional: true },
    ],
    category: 'alignment',
  }],
  ['.p2align', {
    name: '.p2align',
    description: 'Align to power-of-2 byte boundary',
    args: [
      { type: 'integer', name: 'power' },
      { type: 'integer', name: 'fill', optional: true },
      { type: 'integer', name: 'max', optional: true },
    ],
    category: 'alignment',
  }],

  // Option directives
  ['.option', {
    name: '.option',
    description: 'Set assembler option',
    args: [{ type: 'symbol', name: 'option' }],
    category: 'option',
  }],
  ['.attribute', {
    name: '.attribute',
    description: 'Set ELF attribute',
    args: [
      { type: 'symbol', name: 'tag' },
      { type: 'expression', name: 'value' },
    ],
    category: 'option',
  }],

  // Macro directives
  ['.macro', {
    name: '.macro',
    description: 'Begin macro definition',
    args: [
      { type: 'symbol', name: 'name' },
    ],
    category: 'macro',
  }],
  ['.endm', {
    name: '.endm',
    description: 'End macro definition',
    args: [],
    category: 'macro',
  }],
  ['.endmacro', {
    name: '.endmacro',
    description: 'End macro definition (alias for .endm)',
    args: [],
    category: 'macro',
  }],
  ['.exitm', {
    name: '.exitm',
    description: 'Exit macro expansion',
    args: [],
    category: 'macro',
  }],
  ['.purgem', {
    name: '.purgem',
    description: 'Undefine macro',
    args: [{ type: 'symbol', name: 'name' }],
    category: 'macro',
  }],

  // Conditional directives
  ['.if', {
    name: '.if',
    description: 'Conditional assembly',
    args: [{ type: 'expression', name: 'condition' }],
    category: 'conditional',
  }],
  ['.ifdef', {
    name: '.ifdef',
    description: 'Assemble if symbol defined',
    args: [{ type: 'symbol', name: 'symbol' }],
    category: 'conditional',
  }],
  ['.ifndef', {
    name: '.ifndef',
    description: 'Assemble if symbol not defined',
    args: [{ type: 'symbol', name: 'symbol' }],
    category: 'conditional',
  }],
  ['.else', {
    name: '.else',
    description: 'Else branch of conditional',
    args: [],
    category: 'conditional',
  }],
  ['.elseif', {
    name: '.elseif',
    description: 'Else-if branch of conditional',
    args: [{ type: 'expression', name: 'condition' }],
    category: 'conditional',
  }],
  ['.endif', {
    name: '.endif',
    description: 'End conditional assembly',
    args: [],
    category: 'conditional',
  }],

  // Debug directives
  ['.file', {
    name: '.file',
    description: 'Set source file name',
    args: [{ type: 'string', name: 'filename' }],
    category: 'debug',
  }],
  ['.loc', {
    name: '.loc',
    description: 'Set source location',
    args: [
      { type: 'integer', name: 'file' },
      { type: 'integer', name: 'line' },
      { type: 'integer', name: 'column', optional: true },
    ],
    category: 'debug',
  }],
  ['.cfi_startproc', {
    name: '.cfi_startproc',
    description: 'Start CFI procedure',
    args: [],
    category: 'debug',
  }],
  ['.cfi_endproc', {
    name: '.cfi_endproc',
    description: 'End CFI procedure',
    args: [],
    category: 'debug',
  }],
  ['.cfi_def_cfa_offset', {
    name: '.cfi_def_cfa_offset',
    description: 'Define CFA offset',
    args: [{ type: 'integer', name: 'offset' }],
    category: 'debug',
  }],
  ['.cfi_offset', {
    name: '.cfi_offset',
    description: 'Define register save offset',
    args: [
      { type: 'register', name: 'register' },
      { type: 'integer', name: 'offset' },
    ],
    category: 'debug',
  }],

  // Other directives
  ['.include', {
    name: '.include',
    description: 'Include another file',
    args: [{ type: 'string', name: 'filename' }],
    category: 'other',
  }],
  ['.incbin', {
    name: '.incbin',
    description: 'Include binary file',
    args: [
      { type: 'string', name: 'filename' },
      { type: 'integer', name: 'skip', optional: true },
      { type: 'integer', name: 'count', optional: true },
    ],
    category: 'other',
  }],
  ['.comm', {
    name: '.comm',
    description: 'Declare common symbol',
    args: [
      { type: 'symbol', name: 'symbol' },
      { type: 'integer', name: 'size' },
      { type: 'integer', name: 'alignment', optional: true },
    ],
    category: 'other',
  }],
  ['.lcomm', {
    name: '.lcomm',
    description: 'Declare local common symbol',
    args: [
      { type: 'symbol', name: 'symbol' },
      { type: 'integer', name: 'size' },
      { type: 'integer', name: 'alignment', optional: true },
    ],
    category: 'other',
  }],
  ['.ident', {
    name: '.ident',
    description: 'Add identification string',
    args: [{ type: 'string', name: 'string' }],
    category: 'other',
  }],
]);

/**
 * RISC-V specific assembler options for .option directive.
 */
export const ASSEMBLER_OPTIONS: ReadonlySet<string> = new Set([
  'rvc',         // Enable compressed instructions
  'norvc',       // Disable compressed instructions
  'relax',       // Enable linker relaxation
  'norelax',     // Disable linker relaxation
  'pic',         // Generate position-independent code
  'nopic',       // Generate position-dependent code
  'push',        // Push current options
  'pop',         // Pop saved options
]);

/**
 * Check if a directive name is valid.
 */
export function isDirective(name: string): boolean {
  return DIRECTIVES.has(name.toLowerCase());
}

/**
 * Get directive definition.
 */
export function getDirective(name: string): DirectiveDef | undefined {
  return DIRECTIVES.get(name.toLowerCase());
}

/**
 * Check if an option name is valid for .option directive.
 */
export function isAssemblerOption(name: string): boolean {
  return ASSEMBLER_OPTIONS.has(name.toLowerCase());
}
