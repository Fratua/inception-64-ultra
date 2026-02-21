// ABOUTME: RISC-V debugger with breakpoints, stepping, and state inspection.
// ABOUTME: Provides GDB-like debugging capabilities for the CPU simulator.

/**
 * Breakpoint types.
 */
export enum BreakpointType {
  /** Break on instruction execution */
  EXECUTION = 'execution',
  /** Break on memory read */
  READ = 'read',
  /** Break on memory write */
  WRITE = 'write',
  /** Break on memory access (read or write) */
  ACCESS = 'access',
  /** Break when register value changes */
  REGISTER = 'register',
  /** Break when condition is true */
  CONDITIONAL = 'conditional',
}

/**
 * Breakpoint definition.
 */
export interface Breakpoint {
  /** Unique breakpoint ID */
  id: number;
  /** Breakpoint type */
  type: BreakpointType;
  /** Address (for execution/memory breakpoints) */
  address?: bigint;
  /** End address (for address ranges) */
  endAddress?: bigint;
  /** Register number (for register breakpoints) */
  register?: number;
  /** Condition expression (for conditional breakpoints) */
  condition?: string;
  /** Thread ID (-1 for all threads) */
  threadId: number;
  /** Is breakpoint enabled? */
  enabled: boolean;
  /** Hit count */
  hitCount: number;
  /** Ignore count (skip N hits before breaking) */
  ignoreCount: number;
  /** Temporary (auto-delete after hit) */
  temporary: boolean;
  /** User-provided description */
  description?: string;
}

/**
 * Watchpoint (memory watch).
 */
export interface Watchpoint extends Breakpoint {
  /** Size of watched region in bytes */
  size: number;
  /** Previous value (for change detection) */
  previousValue?: bigint;
}

/**
 * Debug event types.
 */
export enum DebugEventType {
  BREAKPOINT_HIT = 'breakpoint_hit',
  WATCHPOINT_HIT = 'watchpoint_hit',
  STEP_COMPLETE = 'step_complete',
  EXCEPTION = 'exception',
  PROGRAM_EXIT = 'program_exit',
  PROGRAM_START = 'program_start',
}

/**
 * Debug event.
 */
export interface DebugEvent {
  /** Event type */
  type: DebugEventType;
  /** Thread that caused event */
  threadId: number;
  /** Current PC */
  pc: bigint;
  /** Associated breakpoint (if applicable) */
  breakpoint?: Breakpoint;
  /** Exception code (if applicable) */
  exceptionCode?: number;
  /** Additional message */
  message?: string;
  /** Cycle count */
  cycle: bigint;
}

/**
 * Debug state.
 */
export enum DebugState {
  STOPPED = 'stopped',
  RUNNING = 'running',
  STEPPING = 'stepping',
  TERMINATED = 'terminated',
}

/**
 * Step mode.
 */
export enum StepMode {
  /** Single instruction */
  INSTRUCTION = 'instruction',
  /** Step over function calls */
  OVER = 'over',
  /** Step out of current function */
  OUT = 'out',
  /** Run until specific address */
  UNTIL = 'until',
}

/**
 * Stack frame.
 */
export interface StackFrame {
  /** Frame index (0 = current) */
  index: number;
  /** Function name (if known) */
  functionName?: string;
  /** Source file (if known) */
  sourceFile?: string;
  /** Line number (if known) */
  lineNumber?: number;
  /** Return address */
  returnAddress: bigint;
  /** Frame pointer (fp/s0) */
  framePointer: bigint;
  /** Stack pointer at this frame */
  stackPointer: bigint;
}

/**
 * Symbol information.
 */
export interface DebugSymbol {
  /** Symbol name */
  name: string;
  /** Symbol address */
  address: bigint;
  /** Symbol size */
  size: number;
  /** Symbol type */
  type: 'function' | 'object' | 'label' | 'unknown';
  /** Source file */
  sourceFile?: string;
  /** Line number */
  lineNumber?: number;
}

/**
 * Memory region for display.
 */
export interface MemoryRegion {
  /** Start address */
  address: bigint;
  /** Data bytes */
  data: Uint8Array;
  /** ASCII representation */
  ascii: string;
}

/**
 * Debugger event listener.
 */
export type DebugEventListener = (event: DebugEvent) => void;

/**
 * Debugger state interface (provided by simulator).
 */
export interface DebuggerTarget {
  /** Get current PC for thread */
  getPC(threadId: number): bigint;
  /** Set PC for thread */
  setPC(threadId: number, pc: bigint): void;
  /** Get register value */
  getRegister(threadId: number, reg: number): bigint;
  /** Set register value */
  setRegister(threadId: number, reg: number, value: bigint): void;
  /** Read memory */
  readMemory(address: bigint, size: number): Uint8Array | null;
  /** Write memory */
  writeMemory(address: bigint, data: Uint8Array): boolean;
  /** Get current cycle */
  getCycle(): bigint;
  /** Get thread count */
  getThreadCount(): number;
  /** Get active thread ID */
  getActiveThread(): number;
  /** Check if address is valid */
  isValidAddress(address: bigint): boolean;
}

/**
 * RISC-V Debugger.
 *
 * Features:
 * - Breakpoints (execution, memory, register)
 * - Watchpoints
 * - Single-step, step-over, step-out
 * - Call stack unwinding
 * - Register inspection
 * - Memory inspection
 * - Symbol resolution
 */
export class Debugger {
  private target: DebuggerTarget | null = null;
  private breakpoints: Map<number, Breakpoint> = new Map();
  private watchpoints: Map<number, Watchpoint> = new Map();
  private nextBreakpointId: number = 1;
  private state: DebugState = DebugState.STOPPED;
  private listeners: DebugEventListener[] = [];
  private symbols: Map<bigint, DebugSymbol> = new Map();
  private symbolsByName: Map<string, DebugSymbol> = new Map();
  private stepState: {
    mode: StepMode;
    targetAddress?: bigint;
    startStackDepth?: number;
  } | null = null;

  /**
   * Attach to a simulator target.
   */
  attach(target: DebuggerTarget): void {
    this.target = target;
    this.state = DebugState.STOPPED;
    this.emitEvent({
      type: DebugEventType.PROGRAM_START,
      threadId: target.getActiveThread(),
      pc: target.getPC(target.getActiveThread()),
      cycle: target.getCycle(),
    });
  }

  /**
   * Detach from target.
   */
  detach(): void {
    this.target = null;
    this.state = DebugState.TERMINATED;
  }

  /**
   * Get current debug state.
   */
  getState(): DebugState {
    return this.state;
  }

  /**
   * Add a breakpoint.
   */
  addBreakpoint(options: Partial<Breakpoint>): Breakpoint {
    const bp: Breakpoint = {
      id: this.nextBreakpointId++,
      type: options.type ?? BreakpointType.EXECUTION,
      address: options.address,
      endAddress: options.endAddress,
      register: options.register,
      condition: options.condition,
      threadId: options.threadId ?? -1,
      enabled: options.enabled ?? true,
      hitCount: 0,
      ignoreCount: options.ignoreCount ?? 0,
      temporary: options.temporary ?? false,
      description: options.description,
    };

    this.breakpoints.set(bp.id, bp);
    return bp;
  }

  /**
   * Add a watchpoint (memory watch).
   */
  addWatchpoint(
    address: bigint,
    size: number,
    type: BreakpointType.READ | BreakpointType.WRITE | BreakpointType.ACCESS
  ): Watchpoint {
    const wp: Watchpoint = {
      id: this.nextBreakpointId++,
      type,
      address,
      size,
      threadId: -1,
      enabled: true,
      hitCount: 0,
      ignoreCount: 0,
      temporary: false,
    };

    // Read initial value
    if (this.target) {
      const data = this.target.readMemory(address, size);
      if (data) {
        wp.previousValue = this.bytesToBigInt(data);
      }
    }

    this.watchpoints.set(wp.id, wp);
    return wp;
  }

  /**
   * Remove a breakpoint or watchpoint.
   */
  removeBreakpoint(id: number): boolean {
    return this.breakpoints.delete(id) || this.watchpoints.delete(id);
  }

  /**
   * Enable/disable a breakpoint.
   */
  setBreakpointEnabled(id: number, enabled: boolean): void {
    const bp = this.breakpoints.get(id) ?? this.watchpoints.get(id);
    if (bp) {
      bp.enabled = enabled;
    }
  }

  /**
   * Get all breakpoints.
   */
  getBreakpoints(): Breakpoint[] {
    return [...this.breakpoints.values()];
  }

  /**
   * Get all watchpoints.
   */
  getWatchpoints(): Watchpoint[] {
    return [...this.watchpoints.values()];
  }

  /**
   * Check if execution should break at address.
   */
  shouldBreakAtAddress(address: bigint, threadId: number): Breakpoint | null {
    for (const bp of this.breakpoints.values()) {
      if (!bp.enabled) continue;
      if (bp.type !== BreakpointType.EXECUTION) continue;
      if (bp.threadId !== -1 && bp.threadId !== threadId) continue;
      if (bp.address === undefined) continue;

      if (bp.endAddress !== undefined) {
        // Range breakpoint
        if (address >= bp.address && address <= bp.endAddress) {
          return this.checkBreakpointHit(bp);
        }
      } else {
        // Single address
        if (address === bp.address) {
          return this.checkBreakpointHit(bp);
        }
      }
    }

    return null;
  }

  /**
   * Check if memory access should trigger watchpoint.
   */
  checkWatchpoint(
    address: bigint,
    size: number,
    isWrite: boolean
  ): Watchpoint | null {
    for (const wp of this.watchpoints.values()) {
      if (!wp.enabled) continue;

      // Check type
      if (wp.type === BreakpointType.READ && isWrite) continue;
      if (wp.type === BreakpointType.WRITE && !isWrite) continue;

      // Check address overlap
      const wpEnd = wp.address! + BigInt(wp.size);
      const accessEnd = address + BigInt(size);

      if (address < wpEnd && accessEnd > wp.address!) {
        return this.checkBreakpointHit(wp) as Watchpoint | null;
      }
    }

    return null;
  }

  /**
   * Check if breakpoint should trigger (handles ignore count).
   */
  private checkBreakpointHit(bp: Breakpoint): Breakpoint | null {
    bp.hitCount++;

    if (bp.hitCount <= bp.ignoreCount) {
      return null;
    }

    // Check condition if present
    if (bp.condition && this.target) {
      const result = this.evaluateCondition(bp.condition);
      if (!result) {
        return null;
      }
    }

    return bp;
  }

  /**
   * Evaluate a condition expression.
   * Simple expressions like "$x10 == 5" or "$pc > 0x1000"
   */
  private evaluateCondition(condition: string): boolean {
    if (!this.target) return false;

    // Replace register references
    let expr = condition;
    const threadId = this.target.getActiveThread();

    // Replace $xN with register values
    expr = expr.replace(/\$x(\d+)/g, (_, num) => {
      const reg = parseInt(num, 10);
      return this.target!.getRegister(threadId, reg).toString();
    });

    // Replace $pc
    expr = expr.replace(/\$pc/gi, this.target.getPC(threadId).toString());

    // Replace hex numbers
    expr = expr.replace(/0x([0-9a-f]+)/gi, (_, hex) => {
      return BigInt('0x' + hex).toString();
    });

    try {
      // Evaluate (simple comparison)
      // This is intentionally limited for safety
      const parseComparison = (op: string): [bigint, bigint] | null => {
        const parts = expr.split(op);
        if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
        return [BigInt(parts[0].trim()), BigInt(parts[1].trim())];
      };

      if (expr.includes('==')) {
        const result = parseComparison('==');
        if (!result) return false;
        return result[0] === result[1];
      }
      if (expr.includes('!=')) {
        const result = parseComparison('!=');
        if (!result) return false;
        return result[0] !== result[1];
      }
      if (expr.includes('>=')) {
        const result = parseComparison('>=');
        if (!result) return false;
        return result[0] >= result[1];
      }
      if (expr.includes('<=')) {
        const result = parseComparison('<=');
        if (!result) return false;
        return result[0] <= result[1];
      }
      if (expr.includes('>')) {
        const result = parseComparison('>');
        if (!result) return false;
        return result[0] > result[1];
      }
      if (expr.includes('<')) {
        const result = parseComparison('<');
        if (!result) return false;
        return result[0] < result[1];
      }
      return false;
    } catch {
      return false;
    }
  }

  /**
   * Continue execution.
   */
  continue(): void {
    this.state = DebugState.RUNNING;
    this.stepState = null;
  }

  /**
   * Stop execution.
   */
  stop(): void {
    this.state = DebugState.STOPPED;
    this.stepState = null;
  }

  /**
   * Single step one instruction.
   */
  stepInstruction(): void {
    this.state = DebugState.STEPPING;
    this.stepState = { mode: StepMode.INSTRUCTION };
  }

  /**
   * Step over function calls.
   */
  stepOver(): void {
    if (!this.target) return;

    this.state = DebugState.STEPPING;
    this.stepState = {
      mode: StepMode.OVER,
      startStackDepth: this.getCallStackDepth(),
    };
  }

  /**
   * Step out of current function.
   */
  stepOut(): void {
    if (!this.target) return;

    this.state = DebugState.STEPPING;
    this.stepState = {
      mode: StepMode.OUT,
      startStackDepth: this.getCallStackDepth(),
    };
  }

  /**
   * Run until address.
   */
  runUntil(address: bigint): void {
    this.state = DebugState.STEPPING;
    this.stepState = {
      mode: StepMode.UNTIL,
      targetAddress: address,
    };
  }

  /**
   * Check if stepping should complete.
   */
  shouldStopStepping(newPC: bigint, wasCall: boolean, wasReturn: boolean): boolean {
    if (!this.stepState) return false;

    switch (this.stepState.mode) {
      case StepMode.INSTRUCTION:
        return true;

      case StepMode.OVER: {
        const currentDepth = this.getCallStackDepth();
        const startDepth = this.stepState.startStackDepth ?? 0;
        // Stop if we're at or above starting stack depth
        return currentDepth <= startDepth;
      }

      case StepMode.OUT: {
        const currentDepth = this.getCallStackDepth();
        const startDepth = this.stepState.startStackDepth ?? 0;
        // Stop if we're above starting stack depth (returned)
        return currentDepth < startDepth;
      }

      case StepMode.UNTIL:
        return newPC === this.stepState.targetAddress;

      default:
        return false;
    }
  }

  /**
   * Complete step and emit event.
   */
  completeStep(): void {
    if (!this.target) return;

    this.state = DebugState.STOPPED;
    this.stepState = null;

    const threadId = this.target.getActiveThread();
    this.emitEvent({
      type: DebugEventType.STEP_COMPLETE,
      threadId,
      pc: this.target.getPC(threadId),
      cycle: this.target.getCycle(),
    });
  }

  /**
   * Handle breakpoint hit.
   */
  handleBreakpointHit(bp: Breakpoint): void {
    if (!this.target) return;

    this.state = DebugState.STOPPED;
    this.stepState = null;

    // Auto-delete temporary breakpoints
    if (bp.temporary) {
      this.removeBreakpoint(bp.id);
    }

    const threadId = this.target.getActiveThread();
    this.emitEvent({
      type: DebugEventType.BREAKPOINT_HIT,
      threadId,
      pc: this.target.getPC(threadId),
      breakpoint: bp,
      cycle: this.target.getCycle(),
    });
  }

  /**
   * Get estimated call stack depth (heuristic).
   */
  private getCallStackDepth(): number {
    // This is a heuristic based on stack pointer
    // In a real implementation, you'd track call/return pairs
    if (!this.target) return 0;

    const threadId = this.target.getActiveThread();
    const sp = this.target.getRegister(threadId, 2); // x2 = sp

    // Stack grows down, so lower SP = deeper stack
    // Normalize to a reasonable depth estimate
    const baseStack = 0x80000000n; // Typical stack base
    const depth = Number((baseStack - sp) / 16n);
    return Math.max(0, Math.min(depth, 1000));
  }

  /**
   * Get call stack (best effort).
   */
  getCallStack(): StackFrame[] {
    if (!this.target) return [];

    const frames: StackFrame[] = [];
    const threadId = this.target.getActiveThread();

    let fp = this.target.getRegister(threadId, 8); // x8 = fp/s0
    let sp = this.target.getRegister(threadId, 2);
    let ra = this.target.getRegister(threadId, 1);
    let pc = this.target.getPC(threadId);

    // Current frame
    frames.push({
      index: 0,
      functionName: this.getFunctionName(pc),
      returnAddress: ra,
      framePointer: fp,
      stackPointer: sp,
    });

    // Walk up the stack (limited iterations)
    for (let i = 1; i < 32; i++) {
      if (fp === 0n || !this.target.isValidAddress(fp)) {
        break;
      }

      // Read saved ra and fp from stack frame
      const savedRa = this.readMemoryWord(fp - 8n);
      const savedFp = this.readMemoryWord(fp - 16n);

      if (savedRa === null || savedFp === null) {
        break;
      }

      frames.push({
        index: i,
        functionName: this.getFunctionName(savedRa),
        returnAddress: savedRa,
        framePointer: savedFp,
        stackPointer: fp,
      });

      fp = savedFp;
    }

    return frames;
  }

  /**
   * Read a 64-bit word from memory.
   */
  private readMemoryWord(address: bigint): bigint | null {
    if (!this.target) return null;

    const data = this.target.readMemory(address, 8);
    if (!data) return null;

    return this.bytesToBigInt(data);
  }

  /**
   * Convert bytes to bigint (little-endian).
   */
  private bytesToBigInt(data: Uint8Array): bigint {
    let result = 0n;
    for (let i = data.length - 1; i >= 0; i--) {
      result = (result << 8n) | BigInt(data[i] ?? 0);
    }
    return result;
  }

  /**
   * Load symbols from ELF or symbol table.
   */
  loadSymbols(symbols: DebugSymbol[]): void {
    this.symbols.clear();
    this.symbolsByName.clear();

    for (const sym of symbols) {
      this.symbols.set(sym.address, sym);
      this.symbolsByName.set(sym.name, sym);
    }
  }

  /**
   * Get function name for address.
   */
  getFunctionName(address: bigint): string | undefined {
    // Find symbol containing this address
    for (const sym of this.symbols.values()) {
      if (sym.type === 'function') {
        const end = sym.address + BigInt(sym.size);
        if (address >= sym.address && address < end) {
          const offset = address - sym.address;
          return offset > 0n ? `${sym.name}+0x${offset.toString(16)}` : sym.name;
        }
      }
    }

    // Check for exact match
    const sym = this.symbols.get(address);
    return sym?.name;
  }

  /**
   * Get symbol by name.
   */
  getSymbol(name: string): DebugSymbol | undefined {
    return this.symbolsByName.get(name);
  }

  /**
   * Get register values.
   */
  getRegisters(threadId: number): { name: string; value: bigint }[] {
    if (!this.target) return [];

    const names = [
      'zero', 'ra', 'sp', 'gp', 'tp', 't0', 't1', 't2',
      's0', 's1', 'a0', 'a1', 'a2', 'a3', 'a4', 'a5',
      'a6', 'a7', 's2', 's3', 's4', 's5', 's6', 's7',
      's8', 's9', 's10', 's11', 't3', 't4', 't5', 't6',
    ];

    return names.map((name, i) => ({
      name,
      value: this.target!.getRegister(threadId, i),
    }));
  }

  /**
   * Get memory region for display.
   */
  getMemoryRegion(startAddress: bigint, length: number): MemoryRegion | null {
    if (!this.target) return null;

    const data = this.target.readMemory(startAddress, length);
    if (!data) return null;

    // Build ASCII representation
    let ascii = '';
    for (let i = 0; i < data.length; i++) {
      const byte = data[i] ?? 0;
      ascii += byte >= 32 && byte < 127 ? String.fromCharCode(byte) : '.';
    }

    return {
      address: startAddress,
      data,
      ascii,
    };
  }

  /**
   * Add event listener.
   */
  addEventListener(listener: DebugEventListener): void {
    this.listeners.push(listener);
  }

  /**
   * Remove event listener.
   */
  removeEventListener(listener: DebugEventListener): void {
    const index = this.listeners.indexOf(listener);
    if (index !== -1) {
      this.listeners.splice(index, 1);
    }
  }

  /**
   * Emit debug event.
   */
  private emitEvent(event: DebugEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch (error) {
        console.error('Debug event listener error:', error);
      }
    }
  }
}

/**
 * Create a new debugger.
 */
export function createDebugger(): Debugger {
  return new Debugger();
}
