// ABOUTME: Diagnostic engine for RISC-V assembler error collection and reporting.
// ABOUTME: Collects errors, warnings, and info messages during assembly.

import { SourceLocation, formatLocation } from '../tokenizer/SourceLocation';
import {
  DiagnosticSeverity,
  DiagnosticCode,
  ErrorCode,
  WarningCode,
  InfoCode,
  getDiagnosticMessage,
  getSeverity,
} from './Messages';

/**
 * A single diagnostic message.
 */
export interface Diagnostic {
  severity: DiagnosticSeverity;
  code: DiagnosticCode;
  message: string;
  location?: SourceLocation;
  source?: string;  // Source line text
  notes?: string[]; // Additional notes
}

/**
 * Options for diagnostic engine.
 */
export interface DiagnosticOptions {
  maxErrors?: number;        // Maximum errors before stopping (default: 100)
  warningsAsErrors?: boolean; // Treat warnings as errors
  suppressWarnings?: boolean; // Suppress all warnings
  suppressInfo?: boolean;     // Suppress all info messages
}

/**
 * Diagnostic engine for collecting and reporting assembly errors.
 */
export class DiagnosticEngine {
  private diagnostics: Diagnostic[] = [];
  private errorCount: number = 0;
  private warningCount: number = 0;
  private infoCount: number = 0;
  private options: Required<DiagnosticOptions>;
  private sourceLines: Map<string, string[]> = new Map();

  constructor(options: DiagnosticOptions = {}) {
    this.options = {
      maxErrors: options.maxErrors ?? 100,
      warningsAsErrors: options.warningsAsErrors ?? false,
      suppressWarnings: options.suppressWarnings ?? false,
      suppressInfo: options.suppressInfo ?? false,
    };
  }

  /**
   * Register source code for a file (for error context).
   */
  registerSource(filename: string, source: string): void {
    this.sourceLines.set(filename, source.split('\n'));
  }

  /**
   * Add an error diagnostic.
   */
  error(code: ErrorCode, location?: SourceLocation, ...args: (string | number)[]): void {
    if (this.errorCount >= this.options.maxErrors) {
      return;
    }

    const message = getDiagnosticMessage(code, ...args);
    const diagnostic: Diagnostic = {
      severity: 'error',
      code,
      message,
      location,
      source: this.getSourceLine(location),
    };

    this.diagnostics.push(diagnostic);
    this.errorCount++;
  }

  /**
   * Add a warning diagnostic.
   */
  warning(code: WarningCode, location?: SourceLocation, ...args: (string | number)[]): void {
    if (this.options.suppressWarnings) {
      return;
    }

    const message = getDiagnosticMessage(code, ...args);
    const severity: DiagnosticSeverity = this.options.warningsAsErrors ? 'error' : 'warning';
    const diagnostic: Diagnostic = {
      severity,
      code,
      message,
      location,
      source: this.getSourceLine(location),
    };

    this.diagnostics.push(diagnostic);
    if (this.options.warningsAsErrors) {
      this.errorCount++;
    } else {
      this.warningCount++;
    }
  }

  /**
   * Add an info diagnostic.
   */
  info(code: InfoCode, location?: SourceLocation, ...args: (string | number)[]): void {
    if (this.options.suppressInfo) {
      return;
    }

    const message = getDiagnosticMessage(code, ...args);
    const diagnostic: Diagnostic = {
      severity: 'info',
      code,
      message,
      location,
      source: this.getSourceLine(location),
    };

    this.diagnostics.push(diagnostic);
    this.infoCount++;
  }

  /**
   * Add a diagnostic with notes.
   */
  errorWithNotes(
    code: ErrorCode,
    location: SourceLocation | undefined,
    notes: string[],
    ...args: (string | number)[]
  ): void {
    if (this.errorCount >= this.options.maxErrors) {
      return;
    }

    const message = getDiagnosticMessage(code, ...args);
    const diagnostic: Diagnostic = {
      severity: 'error',
      code,
      message,
      location,
      source: this.getSourceLine(location),
      notes,
    };

    this.diagnostics.push(diagnostic);
    this.errorCount++;
  }

  /**
   * Add a raw diagnostic (for custom messages).
   */
  addRaw(
    severity: DiagnosticSeverity,
    message: string,
    location?: SourceLocation,
    code?: DiagnosticCode
  ): void {
    if (severity === 'error' && this.errorCount >= this.options.maxErrors) {
      return;
    }
    if (severity === 'warning' && this.options.suppressWarnings) {
      return;
    }
    if (severity === 'info' && this.options.suppressInfo) {
      return;
    }

    const diagnostic: Diagnostic = {
      severity,
      code: code ?? (severity === 'error' ? 'E900' : severity === 'warning' ? 'W900' : 'I001'),
      message,
      location,
      source: this.getSourceLine(location),
    };

    this.diagnostics.push(diagnostic);

    if (severity === 'error') {
      this.errorCount++;
    } else if (severity === 'warning') {
      this.warningCount++;
    } else {
      this.infoCount++;
    }
  }

  /**
   * Get source line for a location.
   */
  private getSourceLine(location?: SourceLocation): string | undefined {
    if (!location) return undefined;

    const lines = this.sourceLines.get(location.file ?? '<unknown>');
    if (!lines || location.line < 1 || location.line > lines.length) {
      return undefined;
    }

    return lines[location.line - 1];
  }

  /**
   * Check if there are any errors.
   */
  hasErrors(): boolean {
    return this.errorCount > 0;
  }

  /**
   * Check if there are any warnings.
   */
  hasWarnings(): boolean {
    return this.warningCount > 0;
  }

  /**
   * Check if maximum errors reached.
   */
  hasReachedMaxErrors(): boolean {
    return this.errorCount >= this.options.maxErrors;
  }

  /**
   * Get error count.
   */
  getErrorCount(): number {
    return this.errorCount;
  }

  /**
   * Get warning count.
   */
  getWarningCount(): number {
    return this.warningCount;
  }

  /**
   * Get all diagnostics.
   */
  getDiagnostics(): Diagnostic[] {
    return [...this.diagnostics];
  }

  /**
   * Get only errors.
   */
  getErrors(): Diagnostic[] {
    return this.diagnostics.filter(d => d.severity === 'error');
  }

  /**
   * Get only warnings.
   */
  getWarnings(): Diagnostic[] {
    return this.diagnostics.filter(d => d.severity === 'warning');
  }

  /**
   * Clear all diagnostics.
   */
  clear(): void {
    this.diagnostics = [];
    this.errorCount = 0;
    this.warningCount = 0;
    this.infoCount = 0;
  }

  /**
   * Format a single diagnostic for display.
   */
  formatDiagnostic(diagnostic: Diagnostic): string {
    const lines: string[] = [];

    // Main message line
    const locationStr = diagnostic.location
      ? formatLocation(diagnostic.location)
      : '<unknown>';
    const severityStr = diagnostic.severity.toUpperCase();
    lines.push(`${locationStr}: ${severityStr} [${diagnostic.code}]: ${diagnostic.message}`);

    // Source line with caret
    if (diagnostic.source && diagnostic.location) {
      lines.push(`  ${diagnostic.location.line} | ${diagnostic.source}`);
      const caretPos = diagnostic.location.column + String(diagnostic.location.line).length + 4;
      const caretLine = ' '.repeat(caretPos) + '^';
      if (diagnostic.location.endColumn && diagnostic.location.endColumn > diagnostic.location.column) {
        const underlineLength = diagnostic.location.endColumn - diagnostic.location.column - 1;
        lines.push(caretLine + '~'.repeat(underlineLength));
      } else {
        lines.push(caretLine);
      }
    }

    // Notes
    if (diagnostic.notes) {
      for (const note of diagnostic.notes) {
        lines.push(`  note: ${note}`);
      }
    }

    return lines.join('\n');
  }

  /**
   * Format all diagnostics for display.
   */
  formatAll(): string {
    const formatted = this.diagnostics.map(d => this.formatDiagnostic(d));
    const summary: string[] = [];

    if (this.errorCount > 0 || this.warningCount > 0) {
      summary.push('');
      const parts: string[] = [];
      if (this.errorCount > 0) {
        parts.push(`${this.errorCount} error${this.errorCount !== 1 ? 's' : ''}`);
      }
      if (this.warningCount > 0) {
        parts.push(`${this.warningCount} warning${this.warningCount !== 1 ? 's' : ''}`);
      }
      summary.push(parts.join(', ') + ' generated.');
    }

    return [...formatted, ...summary].join('\n');
  }

  /**
   * Print all diagnostics to console.
   */
  printAll(): void {
    console.error(this.formatAll());
  }
}

/**
 * Create a diagnostic engine with default options.
 */
export function createDiagnosticEngine(options?: DiagnosticOptions): DiagnosticEngine {
  return new DiagnosticEngine(options);
}
