// ABOUTME: IDE module exports for code editing, compilation, and debugging.
// ABOUTME: Provides Monaco editor, compiler, debugger, and hot reload support.

export {
  MonacoEditor,
  createMonacoEditor,
  EditorLanguage,
  type EditorConfig,
  type EditorMarker,
  type CompletionItem,
  DEFAULT_EDITOR_CONFIG,
} from './MonacoEditor';

export {
  Debugger,
  createDebugger,
  BreakpointType,
  DebugEventType,
  DebugState,
  StepMode,
  type Breakpoint,
  type Watchpoint,
  type DebugEvent,
  type StackFrame,
  type DebugSymbol,
  type MemoryRegion,
  type DebuggerTarget,
  type DebugEventListener,
} from './debugger/Debugger';

export {
  WASMCompiler,
  createCompiler,
  OptimizationLevel,
  type ICompiler,
  type CompilerTarget,
  type CompilerOptions,
  type CompilerDiagnostic,
  type CompilationResult,
  type SourceFile,
  type DebugSymbolInfo,
  DEFAULT_TARGET,
  DEFAULT_COMPILER_OPTIONS,
} from './compiler/CompilerInterface';

export {
  HotReloadManager,
  createHotReloadManager,
  HotReloadState,
  HotReloadEventType,
  type HotReloadEvent,
  type HotReloadConfig,
  type HotReloadTarget,
  type HotReloadListener,
  type PreservedState,
  DEFAULT_HOT_RELOAD_CONFIG,
} from './HotReload';
