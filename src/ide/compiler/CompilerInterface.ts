// ABOUTME: Compiler interface for C/C++ to RISC-V compilation.
// ABOUTME: Abstracts compiler backend (LLVM WASM or remote server).

/**
 * Compilation target configuration.
 */
export interface CompilerTarget {
  /** Target architecture */
  arch: 'rv64gc' | 'rv64imafdc' | 'rv64i';
  /** Target ABI */
  abi: 'lp64d' | 'lp64' | 'lp64f';
  /** Code model */
  codeModel: 'medlow' | 'medany';
  /** Relocation model */
  relocationModel: 'static' | 'pic';
}

/**
 * Default target configuration.
 */
export const DEFAULT_TARGET: CompilerTarget = {
  arch: 'rv64gc',
  abi: 'lp64d',
  codeModel: 'medlow',
  relocationModel: 'static',
};

/**
 * Optimization level.
 */
export enum OptimizationLevel {
  O0 = '0',  // No optimization
  O1 = '1',  // Basic optimization
  O2 = '2',  // Standard optimization
  O3 = '3',  // Aggressive optimization
  Os = 's',  // Optimize for size
  Oz = 'z',  // Aggressive size optimization
}

/**
 * Compiler options.
 */
export interface CompilerOptions {
  /** Optimization level */
  optimization: OptimizationLevel;
  /** Include debug information */
  debug: boolean;
  /** Warning level */
  warnings: 'none' | 'default' | 'all' | 'extra';
  /** Treat warnings as errors */
  warningsAsErrors: boolean;
  /** C/C++ standard version */
  standard?: 'c99' | 'c11' | 'c17' | 'c++11' | 'c++14' | 'c++17' | 'c++20';
  /** Additional include paths */
  includePaths: string[];
  /** Additional defines */
  defines: Map<string, string>;
  /** Additional compiler flags */
  extraFlags: string[];
  /** Generate assembly output instead of object */
  emitAssembly: boolean;
  /** Target configuration */
  target: CompilerTarget;
}

/**
 * Default compiler options.
 */
export const DEFAULT_COMPILER_OPTIONS: CompilerOptions = {
  optimization: OptimizationLevel.O2,
  debug: true,
  warnings: 'default',
  warningsAsErrors: false,
  standard: 'c17',
  includePaths: [],
  defines: new Map(),
  extraFlags: [],
  emitAssembly: false,
  target: DEFAULT_TARGET,
};

/**
 * Compiler diagnostic.
 */
export interface CompilerDiagnostic {
  /** Severity */
  severity: 'error' | 'warning' | 'note';
  /** File path */
  file: string;
  /** Line number (1-indexed) */
  line: number;
  /** Column number (1-indexed) */
  column: number;
  /** Message */
  message: string;
  /** Diagnostic code (if available) */
  code?: string;
  /** Source line (if available) */
  sourceLine?: string;
  /** Fix suggestion (if available) */
  fixSuggestion?: string;
}

/**
 * Compilation result.
 */
export interface CompilationResult {
  /** Success status */
  success: boolean;
  /** Output binary or assembly */
  output: Uint8Array | null;
  /** Output as assembly text (if emitAssembly) */
  assembly?: string;
  /** Diagnostics (errors, warnings) */
  diagnostics: CompilerDiagnostic[];
  /** Compilation time in ms */
  compilationTime: number;
  /** Symbol table (if debug enabled) */
  symbols?: DebugSymbolInfo[];
}

/**
 * Debug symbol information from compilation.
 */
export interface DebugSymbolInfo {
  /** Symbol name */
  name: string;
  /** Symbol type */
  type: 'function' | 'variable' | 'type';
  /** Address offset (relative to section) */
  offset: number;
  /** Size in bytes */
  size: number;
  /** Source file */
  file?: string;
  /** Line number */
  line?: number;
}

/**
 * Source file for compilation.
 */
export interface SourceFile {
  /** File path/name */
  path: string;
  /** File content */
  content: string;
  /** Language (auto-detected if not specified) */
  language?: 'c' | 'cpp' | 'asm';
}

/**
 * Compiler interface.
 */
export interface ICompiler {
  /** Check if compiler is available */
  isAvailable(): Promise<boolean>;

  /** Initialize compiler (load WASM, etc.) */
  initialize(): Promise<boolean>;

  /** Compile source files */
  compile(
    sources: SourceFile[],
    options?: Partial<CompilerOptions>
  ): Promise<CompilationResult>;

  /** Get compiler version string */
  getVersion(): string;

  /** Get supported features */
  getSupportedFeatures(): string[];
}

/**
 * In-browser LLVM-based compiler using WASM.
 * This is a stub that would connect to a real LLVM WASM build.
 */
export class WASMCompiler implements ICompiler {
  private initialized: boolean = false;
  private version: string = '0.1.0';

  async isAvailable(): Promise<boolean> {
    // Check if WASM is supported
    return typeof WebAssembly !== 'undefined';
  }

  async initialize(): Promise<boolean> {
    if (this.initialized) {
      return true;
    }

    try {
      // In a real implementation, this would load the LLVM WASM module
      // For now, we just mark as initialized
      console.log('WASMCompiler: Compiler initialization (stub)');
      this.initialized = true;
      return true;
    } catch (error) {
      console.error('Failed to initialize WASM compiler:', error);
      return false;
    }
  }

  async compile(
    sources: SourceFile[],
    options: Partial<CompilerOptions> = {}
  ): Promise<CompilationResult> {
    const startTime = performance.now();
    const opts = { ...DEFAULT_COMPILER_OPTIONS, ...options };

    if (!this.initialized) {
      return {
        success: false,
        output: null,
        diagnostics: [
          {
            severity: 'error',
            file: '',
            line: 0,
            column: 0,
            message: 'Compiler not initialized',
          },
        ],
        compilationTime: 0,
      };
    }

    // Build command line arguments (for debugging/logging)
    const args = this.buildCommandLine(opts);
    console.log('WASMCompiler: Would compile with args:', args.join(' '));

    // In a real implementation, this would call into the WASM module
    // For now, return a stub result
    const diagnostics: CompilerDiagnostic[] = [];

    // Basic syntax checking for demonstration
    for (const source of sources) {
      const errors = this.basicSyntaxCheck(source);
      diagnostics.push(...errors);
    }

    const hasErrors = diagnostics.some((d) => d.severity === 'error');

    return {
      success: !hasErrors,
      output: hasErrors ? null : new Uint8Array(0),
      assembly: opts.emitAssembly ? '; Stub assembly output\n' : undefined,
      diagnostics,
      compilationTime: performance.now() - startTime,
    };
  }

  getVersion(): string {
    return this.version;
  }

  getSupportedFeatures(): string[] {
    return [
      'c99', 'c11', 'c17',
      'c++11', 'c++14', 'c++17',
      'rv64gc',
      'optimization',
      'debug-info',
    ];
  }

  /**
   * Build command line arguments for compilation.
   */
  private buildCommandLine(opts: CompilerOptions): string[] {
    const args: string[] = [];

    // Target
    args.push(`--target=riscv64-unknown-elf`);
    args.push(`-march=${opts.target.arch}`);
    args.push(`-mabi=${opts.target.abi}`);
    args.push(`-mcmodel=${opts.target.codeModel}`);

    // Optimization
    args.push(`-O${opts.optimization}`);

    // Debug
    if (opts.debug) {
      args.push('-g');
    }

    // Warnings
    switch (opts.warnings) {
      case 'all':
        args.push('-Wall');
        break;
      case 'extra':
        args.push('-Wall', '-Wextra');
        break;
      case 'none':
        args.push('-w');
        break;
    }

    if (opts.warningsAsErrors) {
      args.push('-Werror');
    }

    // Standard
    if (opts.standard) {
      args.push(`-std=${opts.standard}`);
    }

    // Include paths
    for (const path of opts.includePaths) {
      args.push(`-I${path}`);
    }

    // Defines
    for (const [key, value] of opts.defines) {
      if (value) {
        args.push(`-D${key}=${value}`);
      } else {
        args.push(`-D${key}`);
      }
    }

    // Assembly output
    if (opts.emitAssembly) {
      args.push('-S');
    }

    // Extra flags
    args.push(...opts.extraFlags);

    return args;
  }

  /**
   * Basic syntax checking (very limited, for demonstration).
   */
  private basicSyntaxCheck(source: SourceFile): CompilerDiagnostic[] {
    const diagnostics: CompilerDiagnostic[] = [];
    const lines = source.content.split('\n');

    let braceCount = 0;
    let parenCount = 0;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] ?? '';
      const lineNum = i + 1;

      // Count braces
      for (const char of line) {
        if (char === '{') braceCount++;
        if (char === '}') braceCount--;
        if (char === '(') parenCount++;
        if (char === ')') parenCount--;
      }

      // Check for common issues
      if (braceCount < 0) {
        diagnostics.push({
          severity: 'error',
          file: source.path,
          line: lineNum,
          column: 1,
          message: 'Unmatched closing brace',
          sourceLine: line,
        });
        braceCount = 0;
      }

      if (parenCount < 0) {
        diagnostics.push({
          severity: 'error',
          file: source.path,
          line: lineNum,
          column: 1,
          message: 'Unmatched closing parenthesis',
          sourceLine: line,
        });
        parenCount = 0;
      }
    }

    // Check for unclosed at end
    if (braceCount > 0) {
      diagnostics.push({
        severity: 'error',
        file: source.path,
        line: lines.length,
        column: 1,
        message: `${braceCount} unclosed brace(s)`,
      });
    }

    if (parenCount > 0) {
      diagnostics.push({
        severity: 'error',
        file: source.path,
        line: lines.length,
        column: 1,
        message: `${parenCount} unclosed parenthesis`,
      });
    }

    return diagnostics;
  }
}

/**
 * Create compiler instance.
 */
export function createCompiler(): ICompiler {
  return new WASMCompiler();
}
