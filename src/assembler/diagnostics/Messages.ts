// ABOUTME: Error and warning message templates for RISC-V assembler.
// ABOUTME: Provides standardized error codes and message formatting.

/**
 * Diagnostic severity levels.
 */
export type DiagnosticSeverity = 'error' | 'warning' | 'info' | 'hint';

/**
 * Error message codes.
 */
export const ERROR_CODES = {
  // Tokenizer errors (E0xx)
  E001: 'Unexpected character: {0}',
  E002: 'Unterminated string literal',
  E003: 'Unterminated character literal',
  E004: 'Invalid escape sequence: {0}',
  E005: 'Invalid number format: {0}',
  E006: 'Number out of range: {0}',
  E007: 'Empty character literal',
  E008: 'Unterminated block comment',

  // Parser errors (E1xx)
  E100: 'Unexpected token: expected {0}, got {1}',
  E101: 'Unknown instruction: {0}',
  E102: 'Invalid operand for {0}: expected {1}',
  E103: 'Too few operands for {0}: expected {1}, got {2}',
  E104: 'Too many operands for {0}: expected {1}, got {2}',
  E105: 'Invalid register: {0}',
  E106: 'Invalid immediate value: {0}',
  E107: 'Unknown directive: {0}',
  E108: 'Invalid directive argument: {0}',
  E109: 'Missing directive argument',
  E110: 'Unexpected end of input',
  E111: 'Invalid memory operand syntax',
  E112: 'Invalid expression',
  E113: 'Expected label name',
  E114: 'Invalid relocation type: {0}',

  // Encoder errors (E2xx)
  E200: 'Immediate value out of range: {0} not in [{1}, {2}]',
  E201: 'Misaligned branch target: {0}',
  E202: 'Misaligned jump target: {0}',
  E203: 'Register {0} cannot be used with compressed instructions',
  E204: 'Immediate {0} cannot be encoded in compressed format',
  E205: 'Invalid CSR number: {0}',
  E206: 'Invalid rounding mode: {0}',
  E207: 'Invalid fence ordering: {0}',
  E208: 'Invalid atomic ordering',
  E209: 'Unknown pseudo-instruction: {0}',
  E210: 'Invalid vector configuration',

  // Linker errors (E3xx)
  E300: 'Undefined symbol: {0}',
  E301: 'Symbol already defined: {0}',
  E302: 'Branch offset out of range: {0} (max ±4KB)',
  E303: 'Jump offset out of range: {0} (max ±1MB)',
  E304: 'RVC branch offset out of range: {0} (max ±256B)',
  E305: 'RVC jump offset out of range: {0} (max ±2KB)',
  E306: 'Cannot relocate to external symbol: {0}',
  E307: 'Section overflow: {0}',
  E308: 'Invalid relocation type for target: {0}',
  E309: 'Alignment constraint violated: expected {0}, got {1}',

  // General errors (E9xx)
  E900: 'Internal assembler error: {0}',
  E901: 'File not found: {0}',
  E902: 'IO error: {0}',
} as const;

/**
 * Warning message codes.
 */
export const WARNING_CODES = {
  // Instruction warnings (W0xx)
  W001: 'Instruction {0} is deprecated, use {1} instead',
  W002: 'Redundant instruction: {0}',
  W003: 'Instruction may have unintended behavior: {0}',
  W004: 'Using hint instruction: {0}',

  // Encoding warnings (W1xx)
  W100: 'Instruction could be compressed: {0} -> {1}',
  W101: 'Large immediate could use LUI+ADDI sequence',
  W102: 'Using uncompressed form when compressed available',

  // Linker warnings (W2xx)
  W200: 'Symbol {0} defined but never used',
  W201: 'Section {0} is empty',
  W202: 'Weak symbol {0} not defined',
  W203: 'Large offset may cause performance issues: {0}',

  // General warnings (W9xx)
  W900: 'Unknown directive ignored: {0}',
  W901: 'Redundant alignment directive',
  W902: 'Section switch has no effect',
} as const;

/**
 * Info message codes.
 */
export const INFO_CODES = {
  I001: 'Symbol {0} resolved to {1}',
  I002: 'Using relaxed addressing for {0}',
  I003: 'Compressed {0} to {1}',
} as const;

export type ErrorCode = keyof typeof ERROR_CODES;
export type WarningCode = keyof typeof WARNING_CODES;
export type InfoCode = keyof typeof INFO_CODES;
export type DiagnosticCode = ErrorCode | WarningCode | InfoCode;

/**
 * Format a message template with arguments.
 */
export function formatMessage(template: string, ...args: (string | number)[]): string {
  return template.replace(/\{(\d+)\}/g, (match, index) => {
    const argIndex = parseInt(index, 10);
    return argIndex < args.length ? String(args[argIndex]) : match;
  });
}

/**
 * Get an error message by code.
 */
export function getErrorMessage(code: ErrorCode, ...args: (string | number)[]): string {
  const template = ERROR_CODES[code];
  return formatMessage(template, ...args);
}

/**
 * Get a warning message by code.
 */
export function getWarningMessage(code: WarningCode, ...args: (string | number)[]): string {
  const template = WARNING_CODES[code];
  return formatMessage(template, ...args);
}

/**
 * Get an info message by code.
 */
export function getInfoMessage(code: InfoCode, ...args: (string | number)[]): string {
  const template = INFO_CODES[code];
  return formatMessage(template, ...args);
}

/**
 * Get severity for a diagnostic code.
 */
export function getSeverity(code: DiagnosticCode): DiagnosticSeverity {
  if (code.startsWith('E')) return 'error';
  if (code.startsWith('W')) return 'warning';
  if (code.startsWith('I')) return 'info';
  return 'error';
}

/**
 * Get the full message for a diagnostic code.
 */
export function getDiagnosticMessage(code: DiagnosticCode, ...args: (string | number)[]): string {
  if (code in ERROR_CODES) {
    return getErrorMessage(code as ErrorCode, ...args);
  }
  if (code in WARNING_CODES) {
    return getWarningMessage(code as WarningCode, ...args);
  }
  if (code in INFO_CODES) {
    return getInfoMessage(code as InfoCode, ...args);
  }
  return `Unknown diagnostic code: ${code}`;
}
