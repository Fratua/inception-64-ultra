// ABOUTME: Hot reload support for live code updates during simulation.
// ABOUTME: Detects changes, recompiles, and updates simulator state.

import {
  type ICompiler,
  type SourceFile,
  type CompilationResult,
  type CompilerOptions,
} from './compiler/CompilerInterface';

/**
 * Hot reload state.
 */
export enum HotReloadState {
  IDLE = 'idle',
  WATCHING = 'watching',
  COMPILING = 'compiling',
  APPLYING = 'applying',
  ERROR = 'error',
}

/**
 * Hot reload event types.
 */
export enum HotReloadEventType {
  FILE_CHANGED = 'file_changed',
  COMPILATION_START = 'compilation_start',
  COMPILATION_SUCCESS = 'compilation_success',
  COMPILATION_ERROR = 'compilation_error',
  RELOAD_SUCCESS = 'reload_success',
  RELOAD_ERROR = 'reload_error',
  STATE_PRESERVED = 'state_preserved',
}

/**
 * Hot reload event.
 */
export interface HotReloadEvent {
  type: HotReloadEventType;
  file?: string;
  message?: string;
  compilation?: CompilationResult;
  preservedState?: PreservedState;
}

/**
 * Preserved simulator state for hot reload.
 */
export interface PreservedState {
  /** Register values */
  registers: Map<number, bigint>;
  /** Memory regions to preserve */
  memoryRegions: Map<bigint, Uint8Array>;
  /** Program counter */
  pc: bigint;
  /** Stack pointer */
  sp: bigint;
  /** Global variables (by name/address) */
  globals: Map<string, bigint>;
  /** Cycle count */
  cycle: bigint;
}

/**
 * Hot reload configuration.
 */
export interface HotReloadConfig {
  /** Debounce time in ms */
  debounceMs: number;
  /** Auto-compile on change */
  autoCompile: boolean;
  /** Auto-reload on successful compile */
  autoReload: boolean;
  /** Preserve register state */
  preserveRegisters: boolean;
  /** Preserve stack */
  preserveStack: boolean;
  /** Preserve heap */
  preserveHeap: boolean;
  /** Preserve globals */
  preserveGlobals: boolean;
  /** Stack region (start, size) */
  stackRegion: { start: bigint; size: number };
  /** Heap region (start, size) */
  heapRegion: { start: bigint; size: number };
}

/**
 * Default hot reload configuration.
 */
export const DEFAULT_HOT_RELOAD_CONFIG: HotReloadConfig = {
  debounceMs: 500,
  autoCompile: true,
  autoReload: true,
  preserveRegisters: true,
  preserveStack: true,
  preserveHeap: true,
  preserveGlobals: true,
  stackRegion: { start: 0x7FFFFF00n, size: 0x100000 },
  heapRegion: { start: 0x10000000n, size: 0x1000000 },
};

/**
 * Hot reload target interface.
 */
export interface HotReloadTarget {
  /** Pause simulation */
  pause(): void;
  /** Resume simulation */
  resume(): void;
  /** Load new binary */
  loadBinary(binary: Uint8Array): Promise<boolean>;
  /** Get register value */
  getRegister(reg: number): bigint;
  /** Set register value */
  setRegister(reg: number, value: bigint): void;
  /** Get PC */
  getPC(): bigint;
  /** Set PC */
  setPC(pc: bigint): void;
  /** Read memory */
  readMemory(address: bigint, size: number): Uint8Array | null;
  /** Write memory */
  writeMemory(address: bigint, data: Uint8Array): boolean;
  /** Get cycle count */
  getCycle(): bigint;
  /** Reset to initial state */
  reset(): void;
}

/**
 * File watcher callback.
 */
export type FileWatchCallback = (path: string, content: string) => void;

/**
 * Hot reload event listener.
 */
export type HotReloadListener = (event: HotReloadEvent) => void;

/**
 * Hot Reload Manager.
 *
 * Features:
 * - File change detection
 * - Debounced compilation
 * - State preservation
 * - Binary patching
 * - Automatic restart
 */
export class HotReloadManager {
  private config: HotReloadConfig;
  private compiler: ICompiler;
  private target: HotReloadTarget | null = null;
  private state: HotReloadState = HotReloadState.IDLE;
  private listeners: HotReloadListener[] = [];
  private watchedFiles: Map<string, string> = new Map();
  private compileTimeout: ReturnType<typeof setTimeout> | null = null;
  private pendingSources: SourceFile[] = [];
  private compilerOptions: Partial<CompilerOptions> = {};
  private lastPreservedState: PreservedState | null = null;

  constructor(
    compiler: ICompiler,
    config: Partial<HotReloadConfig> = {}
  ) {
    this.compiler = compiler;
    this.config = { ...DEFAULT_HOT_RELOAD_CONFIG, ...config };
  }

  /**
   * Attach to a simulator target.
   */
  attach(target: HotReloadTarget): void {
    this.target = target;
    this.state = HotReloadState.WATCHING;
  }

  /**
   * Detach from target.
   */
  detach(): void {
    this.target = null;
    this.state = HotReloadState.IDLE;
    this.stopWatching();
  }

  /**
   * Get current state.
   */
  getState(): HotReloadState {
    return this.state;
  }

  /**
   * Set compiler options.
   */
  setCompilerOptions(options: Partial<CompilerOptions>): void {
    this.compilerOptions = options;
  }

  /**
   * Start watching files.
   */
  startWatching(sources: SourceFile[]): void {
    this.pendingSources = sources;
    for (const source of sources) {
      this.watchedFiles.set(source.path, source.content);
    }
    this.state = HotReloadState.WATCHING;
  }

  /**
   * Stop watching files.
   */
  stopWatching(): void {
    this.watchedFiles.clear();
    if (this.compileTimeout) {
      clearTimeout(this.compileTimeout);
      this.compileTimeout = null;
    }
  }

  /**
   * Notify of file change.
   */
  fileChanged(path: string, newContent: string): void {
    const oldContent = this.watchedFiles.get(path);
    if (oldContent === newContent) {
      return; // No actual change
    }

    this.watchedFiles.set(path, newContent);

    // Update pending sources
    const sourceIndex = this.pendingSources.findIndex((s) => s.path === path);
    if (sourceIndex !== -1) {
      this.pendingSources[sourceIndex] = {
        ...this.pendingSources[sourceIndex]!,
        content: newContent,
      };
    } else {
      this.pendingSources.push({ path, content: newContent });
    }

    this.emitEvent({
      type: HotReloadEventType.FILE_CHANGED,
      file: path,
    });

    if (this.config.autoCompile) {
      this.scheduleCompile();
    }
  }

  /**
   * Schedule compilation with debouncing.
   */
  private scheduleCompile(): void {
    if (this.compileTimeout) {
      clearTimeout(this.compileTimeout);
    }

    this.compileTimeout = setTimeout(() => {
      this.compileTimeout = null;
      this.compile();
    }, this.config.debounceMs);
  }

  /**
   * Compile pending sources.
   */
  async compile(): Promise<CompilationResult> {
    this.state = HotReloadState.COMPILING;
    this.emitEvent({ type: HotReloadEventType.COMPILATION_START });

    try {
      const result = await this.compiler.compile(
        this.pendingSources,
        this.compilerOptions
      );

      if (result.success) {
        this.emitEvent({
          type: HotReloadEventType.COMPILATION_SUCCESS,
          compilation: result,
        });

        if (this.config.autoReload && result.output) {
          await this.reload(result.output);
        }
      } else {
        this.state = HotReloadState.ERROR;
        this.emitEvent({
          type: HotReloadEventType.COMPILATION_ERROR,
          compilation: result,
          message: result.diagnostics
            .filter((d) => d.severity === 'error')
            .map((d) => `${d.file}:${d.line}: ${d.message}`)
            .join('\n'),
        });
      }

      return result;
    } catch (error) {
      this.state = HotReloadState.ERROR;
      const result: CompilationResult = {
        success: false,
        output: null,
        diagnostics: [
          {
            severity: 'error',
            file: '',
            line: 0,
            column: 0,
            message: error instanceof Error ? error.message : 'Unknown error',
          },
        ],
        compilationTime: 0,
      };
      this.emitEvent({
        type: HotReloadEventType.COMPILATION_ERROR,
        compilation: result,
      });
      return result;
    }
  }

  /**
   * Reload with new binary.
   */
  async reload(binary: Uint8Array): Promise<boolean> {
    if (!this.target) {
      this.emitEvent({
        type: HotReloadEventType.RELOAD_ERROR,
        message: 'No target attached',
      });
      return false;
    }

    this.state = HotReloadState.APPLYING;

    try {
      // Pause simulation
      this.target.pause();

      // Preserve state if configured
      const preservedState = this.preserveState();

      // Load new binary
      const loadSuccess = await this.target.loadBinary(binary);
      if (!loadSuccess) {
        throw new Error('Failed to load binary');
      }

      // Restore preserved state
      if (preservedState) {
        this.restoreState(preservedState);
        this.emitEvent({
          type: HotReloadEventType.STATE_PRESERVED,
          preservedState,
        });
      }

      // Resume simulation
      this.target.resume();

      this.state = HotReloadState.WATCHING;
      this.emitEvent({ type: HotReloadEventType.RELOAD_SUCCESS });
      return true;
    } catch (error) {
      this.state = HotReloadState.ERROR;
      this.emitEvent({
        type: HotReloadEventType.RELOAD_ERROR,
        message: error instanceof Error ? error.message : 'Unknown error',
      });
      return false;
    }
  }

  /**
   * Preserve current simulator state.
   */
  private preserveState(): PreservedState | null {
    if (!this.target) return null;

    const state: PreservedState = {
      registers: new Map(),
      memoryRegions: new Map(),
      pc: this.target.getPC(),
      sp: this.target.getRegister(2), // x2 = sp
      globals: new Map(),
      cycle: this.target.getCycle(),
    };

    // Preserve registers
    if (this.config.preserveRegisters) {
      for (let i = 0; i < 32; i++) {
        state.registers.set(i, this.target.getRegister(i));
      }
    }

    // Preserve stack
    if (this.config.preserveStack) {
      const stackData = this.target.readMemory(
        this.config.stackRegion.start,
        this.config.stackRegion.size
      );
      if (stackData) {
        state.memoryRegions.set(this.config.stackRegion.start, stackData);
      }
    }

    // Preserve heap
    if (this.config.preserveHeap) {
      const heapData = this.target.readMemory(
        this.config.heapRegion.start,
        this.config.heapRegion.size
      );
      if (heapData) {
        state.memoryRegions.set(this.config.heapRegion.start, heapData);
      }
    }

    this.lastPreservedState = state;
    return state;
  }

  /**
   * Restore preserved state.
   */
  private restoreState(state: PreservedState): void {
    if (!this.target) return;

    // Restore registers
    if (this.config.preserveRegisters) {
      for (const [reg, value] of state.registers) {
        if (reg !== 0) { // Don't try to write x0
          this.target.setRegister(reg, value);
        }
      }
    }

    // Restore memory regions
    for (const [address, data] of state.memoryRegions) {
      this.target.writeMemory(address, data);
    }

    // Don't restore PC - let it start from entry point or continue
    // The user can manually set PC if needed
  }

  /**
   * Get last preserved state.
   */
  getLastPreservedState(): PreservedState | null {
    return this.lastPreservedState;
  }

  /**
   * Force full reload (no state preservation).
   */
  async forceReload(): Promise<boolean> {
    if (!this.target) return false;

    const result = await this.compile();
    if (!result.success || !result.output) {
      return false;
    }

    this.target.pause();
    this.target.reset();
    const success = await this.target.loadBinary(result.output);
    if (success) {
      this.target.resume();
    }
    return success;
  }

  /**
   * Add event listener.
   */
  addEventListener(listener: HotReloadListener): void {
    this.listeners.push(listener);
  }

  /**
   * Remove event listener.
   */
  removeEventListener(listener: HotReloadListener): void {
    const index = this.listeners.indexOf(listener);
    if (index !== -1) {
      this.listeners.splice(index, 1);
    }
  }

  /**
   * Emit event.
   */
  private emitEvent(event: HotReloadEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch (error) {
        console.error('Hot reload listener error:', error);
      }
    }
  }

  /**
   * Get configuration.
   */
  getConfig(): HotReloadConfig {
    return { ...this.config };
  }

  /**
   * Update configuration.
   */
  setConfig(config: Partial<HotReloadConfig>): void {
    this.config = { ...this.config, ...config };
  }
}

/**
 * Create hot reload manager.
 */
export function createHotReloadManager(
  compiler: ICompiler,
  config: Partial<HotReloadConfig> = {}
): HotReloadManager {
  return new HotReloadManager(compiler, config);
}
