// ABOUTME: High-level JavaScript API for RISC-V CPU simulation.
// ABOUTME: Provides lifecycle, control, state access, breakpoints, and event handling.

import { CPUCore, createCPUCore, type CPUPerformanceCounters } from '@/cpu/CPUCore';
import type { CommitStats } from '@/cpu/commit';
import type { PipelineState } from '@/microarch/types/pipeline';
import { type OoOState, ROBEntryState, IQEntryState } from '@/microarch/types/ooo';

/**
 * Breakpoint types
 */
export enum BreakpointType {
  /** Break on instruction fetch at address */
  INSTRUCTION = 'instruction',
  /** Break on memory read at address */
  READ = 'read',
  /** Break on memory write at address */
  WRITE = 'write',
  /** Break on register value match */
  REGISTER = 'register',
  /** Break after N cycles */
  CYCLE = 'cycle',
  /** Break after N instructions */
  INSTRUCTION_COUNT = 'instruction_count',
}

/**
 * Breakpoint definition
 */
export interface Breakpoint {
  /** Breakpoint type */
  type: BreakpointType;
  /** Address for INSTRUCTION/READ/WRITE breakpoints */
  address?: bigint;
  /** Register number for REGISTER breakpoint */
  register?: number;
  /** Value to match for REGISTER breakpoint */
  value?: bigint;
  /** Thread ID (0-1) for register/address breakpoints */
  threadId?: number;
  /** Cycle count for CYCLE breakpoint */
  cycleCount?: bigint;
  /** Instruction count for INSTRUCTION_COUNT breakpoint */
  instructionCount?: bigint;
  /** Is this breakpoint enabled? */
  enabled?: boolean;
  /** Optional label for identification */
  label?: string;
}

/**
 * Active breakpoint with ID
 */
interface ActiveBreakpoint extends Breakpoint {
  id: number;
}

/**
 * Simulator event types
 */
export type SimulatorEventType =
  | 'cycle'
  | 'instruction'
  | 'breakpoint'
  | 'exception'
  | 'halt'
  | 'branch_mispredict'
  | 'cache_miss'
  | 'commit'
  | 'flush';

/**
 * Simulator event
 */
export interface SimulatorEvent {
  type: SimulatorEventType;
  cycle: bigint;
  threadId?: number;
  pc?: bigint;
  data?: unknown;
}

/**
 * Event handler function type
 */
export type EventHandler = (event: SimulatorEvent) => void;

/**
 * Simulator state for save/load
 */
interface SimulatorState {
  version: number;
  cycle: bigint;
  memory: [string, number][];
  registers: [number, bigint][];
  fpRegisters: [number, bigint][];
  fetchPc: [bigint, bigint];
  counters: CPUPerformanceCounters;
}

/**
 * Statistics summary
 */
export interface Statistics {
  /** Current cycle count */
  cycles: bigint;
  /** Instructions committed */
  instructions: bigint;
  /** Instructions per cycle (floating point) */
  ipc: number;
  /** Branch prediction accuracy (0-1) */
  branchAccuracy: number;
  /** I-Cache hit rate (0-1) */
  iCacheHitRate: number;
  /** D-Cache hit rate (0-1) */
  dCacheHitRate: number;
  /** Stall rate (0-1) */
  stallRate: number;
  /** ROB utilization (0-1) */
  robUtilization: number;
  /** IQ utilization (0-1) */
  iqUtilization: number;
  /** Performance counters */
  counters: CPUPerformanceCounters;
  /** Commit stage statistics */
  commitStats: CommitStats;
}

/**
 * Inception Simulator - High-level API for RISC-V CPU simulation
 *
 * Provides:
 * - Program loading and initialization
 * - Execution control (run, pause, step)
 * - State inspection (registers, memory, counters)
 * - Breakpoint management
 * - Event subscriptions
 * - State save/load
 */
export class InceptionSimulator {
  private cpu: CPUCore;
  private running: boolean = false;
  private paused: boolean = false;
  private halted: boolean = false;
  private haltReason: string = '';

  // Breakpoints
  private breakpoints: Map<number, ActiveBreakpoint> = new Map();
  private nextBreakpointId: number = 1;

  // Event handlers
  private eventHandlers: Map<SimulatorEventType, EventHandler[]> = new Map();

  // Execution control
  private maxCyclesPerStep: number = 1000;
  private targetCyclesPerSecond: number = 1_000_000;
  private lastStepTime: number = 0;

  // Memory regions tracking
  private programStart: bigint = 0n;
  private programEnd: bigint = 0n;
  private stackPointer: bigint = 0x7FFFFFF0n;
  private heapStart: bigint = 0x10000000n;

  constructor() {
    this.cpu = createCPUCore();
    this.initializeEventHandlers();
  }

  // ========== Lifecycle ==========

  /**
   * Load a binary program into memory
   */
  loadBinary(bytes: Uint8Array, startAddress: bigint = 0x80000000n): void {
    this.cpu.loadProgram(startAddress, bytes);
    this.programStart = startAddress;
    this.programEnd = startAddress + BigInt(bytes.length);
    this.cpu.setFetchPC(0, startAddress);
    this.cpu.setFetchPC(1, startAddress);
    this.halted = false;
    this.haltReason = '';
  }

  /**
   * Load a program from an array of 32-bit instructions
   */
  loadInstructions(instructions: Uint32Array, startAddress: bigint = 0x80000000n): void {
    const bytes = new Uint8Array(instructions.length * 4);
    for (let i = 0; i < instructions.length; i++) {
      const instr = instructions[i] ?? 0;
      bytes[i * 4] = instr & 0xFF;
      bytes[i * 4 + 1] = (instr >> 8) & 0xFF;
      bytes[i * 4 + 2] = (instr >> 16) & 0xFF;
      bytes[i * 4 + 3] = (instr >> 24) & 0xFF;
    }
    this.loadBinary(bytes, startAddress);
  }

  /**
   * Reset the simulator to initial state
   */
  reset(): void {
    this.cpu.reset();
    this.running = false;
    this.paused = false;
    this.halted = false;
    this.haltReason = '';
    this.emit({ type: 'halt', cycle: 0n, data: { reason: 'reset' } });
  }

  // ========== Control ==========

  /**
   * Start continuous execution
   */
  run(): void {
    if (this.halted) {
      return;
    }
    this.running = true;
    this.paused = false;
    this.runLoop();
  }

  /**
   * Pause execution
   */
  pause(): void {
    this.paused = true;
    this.running = false;
  }

  /**
   * Execute a single cycle
   */
  step(): boolean {
    if (this.halted) {
      return false;
    }
    return this.executeCycle();
  }

  /**
   * Execute N cycles
   */
  stepN(n: number): number {
    if (this.halted) {
      return 0;
    }

    let executed = 0;
    for (let i = 0; i < n; i++) {
      if (!this.executeCycle()) {
        break;
      }
      executed++;
      if (this.checkBreakpoints()) {
        break;
      }
    }
    return executed;
  }

  /**
   * Execute until a breakpoint or halt
   */
  continue(): void {
    this.run();
  }

  /**
   * Check if simulator is running
   */
  isRunning(): boolean {
    return this.running && !this.paused && !this.halted;
  }

  /**
   * Check if simulator is halted
   */
  isHalted(): boolean {
    return this.halted;
  }

  /**
   * Get halt reason
   */
  getHaltReason(): string {
    return this.haltReason;
  }

  // ========== State Access ==========

  /**
   * Get program counter for a thread
   */
  getPC(threadId: number = 0): bigint {
    return this.cpu.getFetchPC(threadId);
  }

  /**
   * Set program counter for a thread
   */
  setPC(threadId: number, pc: bigint): void {
    this.cpu.setFetchPC(threadId, pc);
  }

  /**
   * Get register value (architectural, committed)
   */
  getRegister(threadId: number, reg: number): bigint {
    if (reg === 0) return 0n;
    return this.cpu.readRegister(threadId, reg);
  }

  /**
   * Set register value
   */
  setRegister(threadId: number, reg: number, value: bigint): void {
    this.cpu.writeRegister(threadId, reg, value);
  }

  /**
   * Get all registers for a thread
   */
  getRegisters(threadId: number = 0): bigint[] {
    const regs: bigint[] = [];
    for (let i = 0; i < 32; i++) {
      regs.push(this.getRegister(threadId, i));
    }
    return regs;
  }

  /**
   * Read memory
   */
  readMemory(address: bigint, length: number): Uint8Array {
    const bytes = new Uint8Array(length);
    for (let i = 0; i < length; i++) {
      bytes[i] = Number(this.cpu.readMemory(address + BigInt(i), 1));
    }
    return bytes;
  }

  /**
   * Write memory
   */
  writeMemory(address: bigint, data: Uint8Array): void {
    for (let i = 0; i < data.length; i++) {
      this.cpu.writeMemory(address + BigInt(i), 1, BigInt(data[i] ?? 0));
    }
  }

  /**
   * Read a 32-bit word from memory
   */
  readWord(address: bigint): number {
    return Number(this.cpu.readMemory(address, 4) & 0xFFFFFFFFn);
  }

  /**
   * Read a 64-bit doubleword from memory
   */
  readDoubleword(address: bigint): bigint {
    return this.cpu.readMemory(address, 8);
  }

  /**
   * Get current cycle count
   */
  getCycle(): bigint {
    return this.cpu.getCounters().cycles;
  }

  /**
   * Get instruction count
   */
  getInstructionCount(): bigint {
    return this.cpu.getCounters().instructions;
  }

  /**
   * Get statistics summary
   */
  getStatistics(): Statistics {
    const counters = this.cpu.getCounters();
    const commitStats = this.cpu.getCommitStats();
    const oooState = this.cpu.getOoOState();

    // Calculate utilizations
    let robUsed = 0;
    for (const entry of oooState.rob.entries) {
      if (entry.state !== ROBEntryState.INVALID) {
        robUsed++;
      }
    }

    let iqUsed = 0;
    for (const entry of oooState.iq.entries) {
      if (entry.state !== IQEntryState.INVALID) {
        iqUsed++;
      }
    }

    const iCacheTotal = counters.iCacheHits + counters.iCacheMisses;
    const dCacheTotal = counters.dCacheHits + counters.dCacheMisses;

    return {
      cycles: counters.cycles,
      instructions: counters.instructions,
      ipc: counters.ipcTimes100 / 100,
      branchAccuracy: counters.branchAccuracyTimes100 / 100,
      iCacheHitRate: iCacheTotal > 0n ? Number(counters.iCacheHits) / Number(iCacheTotal) : 1,
      dCacheHitRate: dCacheTotal > 0n ? Number(counters.dCacheHits) / Number(dCacheTotal) : 1,
      stallRate: counters.cycles > 0n ? Number(counters.stallCycles) / Number(counters.cycles) : 0,
      robUtilization: robUsed / oooState.rob.entries.length,
      iqUtilization: iqUsed / oooState.iq.entries.length,
      counters,
      commitStats,
    };
  }

  /**
   * Get pipeline state for visualization
   */
  getPipelineState(): PipelineState {
    return this.cpu.getPipelineState();
  }

  /**
   * Get OoO state for visualization
   */
  getOoOState(): OoOState {
    return this.cpu.getOoOState();
  }

  // ========== Breakpoints ==========

  /**
   * Set a breakpoint
   * @returns Breakpoint ID for later removal
   */
  setBreakpoint(bp: Breakpoint): number {
    const id = this.nextBreakpointId++;
    this.breakpoints.set(id, {
      ...bp,
      id,
      enabled: bp.enabled ?? true,
    });
    return id;
  }

  /**
   * Remove a breakpoint by ID
   */
  clearBreakpoint(id: number): boolean {
    return this.breakpoints.delete(id);
  }

  /**
   * Clear all breakpoints
   */
  clearAllBreakpoints(): void {
    this.breakpoints.clear();
  }

  /**
   * Enable/disable a breakpoint
   */
  enableBreakpoint(id: number, enabled: boolean): void {
    const bp = this.breakpoints.get(id);
    if (bp) {
      bp.enabled = enabled;
    }
  }

  /**
   * Get all breakpoints
   */
  getBreakpoints(): Breakpoint[] {
    return Array.from(this.breakpoints.values());
  }

  // ========== Events ==========

  /**
   * Subscribe to simulator events
   */
  on(event: SimulatorEventType, handler: EventHandler): void {
    const handlers = this.eventHandlers.get(event);
    if (handlers) {
      handlers.push(handler);
    }
  }

  /**
   * Unsubscribe from simulator events
   */
  off(event: SimulatorEventType, handler: EventHandler): void {
    const handlers = this.eventHandlers.get(event);
    if (handlers) {
      const index = handlers.indexOf(handler);
      if (index !== -1) {
        handlers.splice(index, 1);
      }
    }
  }

  /**
   * Unsubscribe all handlers for an event
   */
  offAll(event: SimulatorEventType): void {
    this.eventHandlers.set(event, []);
  }

  // ========== Save/Load ==========

  /**
   * Save simulator state to a blob
   */
  async saveState(): Promise<Blob> {
    const state: SimulatorState = {
      version: 1,
      cycle: this.getCycle(),
      memory: this.serializeMemory(),
      registers: this.serializeRegisters(0),
      fpRegisters: [],
      fetchPc: [this.getPC(0), this.getPC(1)],
      counters: this.cpu.getCounters(),
    };

    const json = JSON.stringify(state, (_, value) =>
      typeof value === 'bigint' ? value.toString() + 'n' : value
    );

    return new Blob([json], { type: 'application/json' });
  }

  /**
   * Load simulator state from a blob
   */
  async loadState(blob: Blob): Promise<void> {
    const text = await blob.text();
    const state = JSON.parse(text, (_, value) => {
      if (typeof value === 'string' && value.endsWith('n')) {
        return BigInt(value.slice(0, -1));
      }
      return value;
    }) as SimulatorState;

    this.reset();

    // Restore memory
    for (const [addrStr, byte] of state.memory) {
      const addr = BigInt(addrStr);
      this.cpu.writeMemory(addr, 1, BigInt(byte));
    }

    // Restore registers
    for (const [reg, value] of state.registers) {
      this.setRegister(0, reg, value);
    }

    // Restore fetch PCs
    const pc0 = state.fetchPc[0];
    const pc1 = state.fetchPc[1];
    if (pc0 !== undefined) this.setPC(0, pc0);
    if (pc1 !== undefined) this.setPC(1, pc1);
  }

  // ========== Configuration ==========

  /**
   * Set maximum cycles per execution step
   */
  setMaxCyclesPerStep(cycles: number): void {
    this.maxCyclesPerStep = cycles;
  }

  /**
   * Set target cycles per second for run loop
   */
  setTargetCyclesPerSecond(cps: number): void {
    this.targetCyclesPerSecond = cps;
  }

  /**
   * Set stack pointer initial value
   */
  setStackPointer(sp: bigint): void {
    this.stackPointer = sp;
    this.setRegister(0, 2, sp); // x2 = sp
    this.setRegister(1, 2, sp);
  }

  // ========== Internal Methods ==========

  private initializeEventHandlers(): void {
    const events: SimulatorEventType[] = [
      'cycle', 'instruction', 'breakpoint', 'exception',
      'halt', 'branch_mispredict', 'cache_miss', 'commit', 'flush'
    ];
    for (const event of events) {
      this.eventHandlers.set(event, []);
    }
  }

  private emit(event: SimulatorEvent): void {
    const handlers = this.eventHandlers.get(event.type);
    if (handlers) {
      for (const handler of handlers) {
        try {
          handler(event);
        } catch (e) {
          console.error(`Event handler error for ${event.type}:`, e);
        }
      }
    }
  }

  private executeCycle(): boolean {
    const prevInstructions = this.cpu.getCounters().instructions;

    try {
      this.cpu.cycle();
    } catch (e) {
      this.halted = true;
      this.haltReason = `Exception: ${e}`;
      this.emit({
        type: 'exception',
        cycle: this.getCycle(),
        data: { error: e },
      });
      return false;
    }

    const counters = this.cpu.getCounters();

    // Emit cycle event
    this.emit({
      type: 'cycle',
      cycle: counters.cycles,
    });

    // Emit instruction events for committed instructions
    if (counters.instructions > prevInstructions) {
      const committed = counters.instructions - prevInstructions;
      this.emit({
        type: 'commit',
        cycle: counters.cycles,
        data: { count: Number(committed) },
      });
    }

    return true;
  }

  private runLoop(): void {
    if (!this.running || this.paused || this.halted) {
      return;
    }

    const startTime = performance.now();
    let cyclesThisStep = 0;

    while (cyclesThisStep < this.maxCyclesPerStep) {
      if (!this.executeCycle()) {
        this.running = false;
        return;
      }

      cyclesThisStep++;

      if (this.checkBreakpoints()) {
        this.paused = true;
        return;
      }
    }

    // Schedule next step
    const elapsed = performance.now() - startTime;
    const targetTime = (cyclesThisStep / this.targetCyclesPerSecond) * 1000;
    const delay = Math.max(0, targetTime - elapsed);

    setTimeout(() => this.runLoop(), delay);
  }

  private checkBreakpoints(): boolean {
    const cycle = this.getCycle();
    const instructions = this.getInstructionCount();

    for (const bp of this.breakpoints.values()) {
      if (!bp.enabled) continue;

      let hit = false;

      switch (bp.type) {
        case BreakpointType.INSTRUCTION: {
          const pc = this.getPC(bp.threadId ?? 0);
          if (bp.address !== undefined && pc === bp.address) {
            hit = true;
          }
          break;
        }

        case BreakpointType.REGISTER: {
          if (bp.register !== undefined && bp.value !== undefined) {
            const value = this.getRegister(bp.threadId ?? 0, bp.register);
            if (value === bp.value) {
              hit = true;
            }
          }
          break;
        }

        case BreakpointType.CYCLE: {
          if (bp.cycleCount !== undefined && cycle >= bp.cycleCount) {
            hit = true;
          }
          break;
        }

        case BreakpointType.INSTRUCTION_COUNT: {
          if (bp.instructionCount !== undefined && instructions >= bp.instructionCount) {
            hit = true;
          }
          break;
        }

        // READ and WRITE breakpoints would require memory access tracking
        // which is not implemented in this version
      }

      if (hit) {
        this.emit({
          type: 'breakpoint',
          cycle,
          data: { breakpoint: bp },
        });
        return true;
      }
    }

    return false;
  }

  private serializeMemory(): [string, number][] {
    // This would need access to the internal memory map
    // For now, serialize the program region
    const entries: [string, number][] = [];
    for (let addr = this.programStart; addr < this.programEnd; addr++) {
      const byte = Number(this.cpu.readMemory(addr, 1));
      if (byte !== 0) {
        entries.push([addr.toString(), byte]);
      }
    }
    return entries;
  }

  private serializeRegisters(threadId: number): [number, bigint][] {
    const entries: [number, bigint][] = [];
    for (let reg = 0; reg < 32; reg++) {
      const value = this.getRegister(threadId, reg);
      if (value !== 0n) {
        entries.push([reg, value]);
      }
    }
    return entries;
  }
}

/**
 * Create a new InceptionSimulator instance
 */
export function createInceptionSimulator(): InceptionSimulator {
  return new InceptionSimulator();
}
