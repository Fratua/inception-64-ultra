// ABOUTME: Source location tracking for assembler error reporting.
// ABOUTME: Provides line/column information for diagnostics.

/**
 * Represents a location in source code.
 */
export interface SourceLocation {
  /** 1-indexed line number */
  line: number;
  /** 1-indexed column number */
  column: number;
  /** Byte offset from start of source */
  offset: number;
  /** Length of the span in characters */
  length: number;
  /** Source file name (optional) */
  file?: string;
  /** End column for multi-character spans (optional) */
  endColumn?: number;
}

/**
 * Create a source location.
 */
export function createLocation(
  line: number,
  column: number,
  offset: number,
  length: number = 1
): SourceLocation {
  return { line, column, offset, length };
}

/**
 * Create an unknown/invalid location.
 */
export function unknownLocation(): SourceLocation {
  return { line: 0, column: 0, offset: 0, length: 0 };
}

/**
 * Merge two locations into a span covering both.
 */
export function mergeLocations(start: SourceLocation, end: SourceLocation): SourceLocation {
  return {
    line: start.line,
    column: start.column,
    offset: start.offset,
    length: (end.offset + end.length) - start.offset,
  };
}

/**
 * Format a location for error messages.
 */
export function formatLocation(loc: SourceLocation): string {
  if (loc.line === 0) {
    return '<unknown>';
  }
  return `${loc.line}:${loc.column}`;
}
