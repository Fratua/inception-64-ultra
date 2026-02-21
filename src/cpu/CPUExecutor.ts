// ABOUTME: High-level API for executing RISC-V programs on the gate-level CPU.
// ABOUTME: Integrates assembler, memory, simulation, and register probing.

import { WebGPUContext } from '../core/gpu/WebGPUContext';
import { SimulationController } from '../core/simulation/SimulationController';
import { Netlist } from '../core/simulation/Netlist';
import { MemorySimulator } from './MemorySimulator';
import { ProgramLoader, LoadedProgram, MEMORY_LAYOUT } from './ProgramLoader';
import { CPUSimulationLoop, CPUState, RunOptions } from './CPUSimulationLoop';
import { RegisterProbe, PipelineProbe, RegisterSnapshot } from './RegisterProbe';
import { Elaborator } from '../igdl/elaborator/Elaborator';
import { Parser as IGDLParser } from '../igdl/parser/Parser';
import { Lexer as IGDLLexer } from '../igdl/lexer/Lexer';
import { Flattener } from '../igdl/flattener/Flattener';

/**
 * Configuration for CPU executor.
 */
export interface CPUExecutorConfig {
  /** Path to CPU IGDL file (default: cpu_top.igdl) */
  cpuCircuitPath?: string;
  /** Use test harness module instead of full CPU */
  useTestHarness?: boolean;
  /** DRAM response latency in cycles */
  dramLatency?: number;
  /** Maximum settling iterations per cycle */
  maxSettlingIterations?: number;
}

/**
 * Execution result with statistics.
 */
export interface ExecutionResult {
  /** Final CPU state */
  state: CPUState;
  /** Register snapshot */
  registers: RegisterSnapshot;
  /** Total cycles executed */
  cycles: number;
  /** Whether execution completed normally */
  success: boolean;
  /** Reason for termination */
  terminationReason: 'ebreak' | 'max_cycles' | 'error';
  /** Error message if terminated due to error */
  errorMessage?: string;
  /** Execution statistics */
  stats: {
    totalGateEvaluations: number;
    averageSettlingIterations: number;
    totalSimulationTimeMs: number;
    cyclesPerSecond: number;
  };
}

/**
 * High-level CPU executor that provides a simple API for running RISC-V programs.
 */
export class CPUExecutor {
  private ctx: WebGPUContext;
  private sim: SimulationController | null = null;
  private netlist: Netlist | null = null;
  private memory: MemorySimulator;
  private loader: ProgramLoader;
  private loop: CPUSimulationLoop | null = null;
  private registerProbe: RegisterProbe | null = null;
  private pipelineProbe: PipelineProbe | null = null;
  private loadedProgram: LoadedProgram | null = null;
  private config: CPUExecutorConfig;
  private initialized: boolean = false;

  // Statistics tracking
  private totalGateEvaluations = 0;
  private totalSettlingIterations = 0;
  private totalSimulationTimeMs = 0;
  private cyclesRun = 0;

  constructor(ctx: WebGPUContext, config: CPUExecutorConfig = {}) {
    this.ctx = ctx;
    this.config = {
      useTestHarness: config.useTestHarness ?? true,
      dramLatency: config.dramLatency ?? 4,
      maxSettlingIterations: config.maxSettlingIterations ?? 400,
      ...config,
    };
    this.memory = new MemorySimulator({ dramLatencyCycles: this.config.dramLatency! });
    this.loader = new ProgramLoader();
  }

  /**
   * Initialize the CPU simulation from IGDL source.
   */
  async initializeFromSource(igdlSource: string, topModule: string = 'cpu_test_harness'): Promise<void> {
    // Parse and elaborate the IGDL circuit
    const lexer = new IGDLLexer(igdlSource);
    const tokens = lexer.tokenize();
    const parser = new IGDLParser(tokens);
    const modules = parser.parse();
    const elaborator = new Elaborator(modules);
    const elaboratedModule = elaborator.elaborate(topModule);

    // Flatten elaborated module to netlist
    if (!elaboratedModule) {
      throw new Error(`Failed to elaborate module: ${topModule}`);
    }
    const flattener = new Flattener([elaboratedModule]);
    this.netlist = flattener.flatten(topModule);

    // Create simulation controller
    this.sim = new SimulationController(this.ctx, this.netlist, {
      maxSettlingIterations: this.config.maxSettlingIterations,
    });

    // Create probes
    this.registerProbe = new RegisterProbe(this.sim.getStateManager());
    this.pipelineProbe = new PipelineProbe(this.sim.getStateManager());

    this.initialized = true;
  }

  /**
   * Initialize with a pre-built netlist.
   */
  initializeFromNetlist(netlist: Netlist): void {
    this.netlist = netlist;
    this.sim = new SimulationController(this.ctx, netlist, {
      maxSettlingIterations: this.config.maxSettlingIterations,
    });
    this.registerProbe = new RegisterProbe(this.sim.getStateManager());
    this.pipelineProbe = new PipelineProbe(this.sim.getStateManager());
    this.initialized = true;
  }

  /**
   * Load and assemble a program from source code.
   */
  loadProgram(source: string): LoadedProgram {
    this.ensureInitialized();
    this.memory.clear();
    this.loadedProgram = this.loader.loadSource(source, this.memory);

    // Create simulation loop
    this.loop = new CPUSimulationLoop(this.sim!, this.memory);

    // Reset statistics
    this.resetStats();

    return this.loadedProgram;
  }

  /**
   * Load raw instruction bytes.
   */
  loadInstructions(instructions: number[]): LoadedProgram {
    this.ensureInitialized();
    this.memory.clear();
    this.loadedProgram = this.loader.loadInstructions(instructions, this.memory);
    this.loop = new CPUSimulationLoop(this.sim!, this.memory);
    this.resetStats();
    return this.loadedProgram;
  }

  /**
   * Reset the CPU to initial state.
   */
  async reset(): Promise<void> {
    this.ensureInitialized();
    if (!this.loop || !this.loadedProgram) {
      throw new Error('No program loaded');
    }

    // Set reset PC
    this.loop.setResetPC(0, this.loadedProgram.entryPoint);

    // Assert reset
    await this.loop.assertReset();

    // Reset loop state
    this.loop.resetCycleCount();
    this.resetStats();
  }

  /**
   * Execute a single clock cycle.
   */
  async step(): Promise<CPUState> {
    this.ensureInitialized();
    if (!this.loop) {
      throw new Error('No program loaded');
    }

    const state = await this.loop.step();
    this.updateStats(state.stats);
    return state;
  }

  /**
   * Run the program until completion or max cycles.
   */
  async run(options: RunOptions = {}): Promise<ExecutionResult> {
    this.ensureInitialized();
    if (!this.loop) {
      throw new Error('No program loaded');
    }

    const startTime = performance.now();
    let lastState: CPUState | null = null;

    const wrappedOptions: RunOptions = {
      ...options,
      onCycle: (state) => {
        this.updateStats(state.stats);
        lastState = state;
        if (options.onCycle) {
          options.onCycle(state);
        }
      },
    };

    try {
      const finalState = await this.loop.run(wrappedOptions);
      const endTime = performance.now();
      const totalTimeMs = endTime - startTime;

      // Get register snapshot
      const registers = await this.registerProbe!.snapshot(0);

      const result: ExecutionResult = {
        state: finalState,
        registers,
        cycles: this.loop.getCycleCount(),
        success: true,
        terminationReason: this.loop.isHalted() ? 'ebreak' : 'max_cycles',
        stats: {
          totalGateEvaluations: this.totalGateEvaluations,
          averageSettlingIterations: this.cyclesRun > 0
            ? this.totalSettlingIterations / this.cyclesRun
            : 0,
          totalSimulationTimeMs: totalTimeMs,
          cyclesPerSecond: totalTimeMs > 0
            ? (this.loop.getCycleCount() / totalTimeMs) * 1000
            : 0,
        },
      };

      return result;

    } catch (error) {
      const registers = await this.registerProbe!.snapshot(0);
      return {
        state: lastState ?? await this.loop.getState(),
        registers,
        cycles: this.loop.getCycleCount(),
        success: false,
        terminationReason: 'error',
        errorMessage: error instanceof Error ? error.message : String(error),
        stats: {
          totalGateEvaluations: this.totalGateEvaluations,
          averageSettlingIterations: this.cyclesRun > 0
            ? this.totalSettlingIterations / this.cyclesRun
            : 0,
          totalSimulationTimeMs: this.totalSimulationTimeMs,
          cyclesPerSecond: 0,
        },
      };
    }
  }

  /**
   * Get integer registers for a thread.
   */
  async getRegisters(thread: number = 0): Promise<bigint[]> {
    this.ensureInitialized();
    return this.registerProbe!.readIntegerRegisters(thread);
  }

  /**
   * Get a single register value.
   */
  async getRegister(reg: number, thread: number = 0): Promise<bigint> {
    this.ensureInitialized();
    return this.registerProbe!.readArchitecturalRegister(reg, thread);
  }

  /**
   * Get program counter for a thread.
   */
  async getPC(thread: number = 0): Promise<bigint> {
    this.ensureInitialized();
    return this.registerProbe!.readPC(thread);
  }

  /**
   * Read memory at an address.
   */
  readMemory(addr: bigint, size: number): Uint8Array | null {
    return this.memory.readBytes(addr, size);
  }

  /**
   * Write memory at an address.
   */
  writeMemory(addr: bigint, data: Uint8Array): boolean {
    return this.memory.writeBytes(addr, data);
  }

  /**
   * Read a 64-bit value from memory.
   */
  read64(addr: bigint): bigint | null {
    return this.memory.read64(addr);
  }

  /**
   * Write a 64-bit value to memory.
   */
  write64(addr: bigint, value: bigint): boolean {
    return this.memory.write64(addr, value);
  }

  /**
   * Get the current cycle count.
   */
  getCycleCount(): number {
    return this.loop?.getCycleCount() ?? 0;
  }

  /**
   * Check if execution is halted.
   */
  isHalted(): boolean {
    return this.loop?.isHalted() ?? false;
  }

  /**
   * Get the loaded program info.
   */
  getProgram(): LoadedProgram | null {
    return this.loadedProgram;
  }

  /**
   * Get the memory simulator.
   */
  getMemory(): MemorySimulator {
    return this.memory;
  }

  /**
   * Get the simulation controller.
   */
  getSimulation(): SimulationController | null {
    return this.sim;
  }

  /**
   * Get the netlist.
   */
  getNetlist(): Netlist | null {
    return this.netlist;
  }

  /**
   * Get a formatted register dump.
   */
  async formatRegisters(thread: number = 0): Promise<string> {
    this.ensureInitialized();
    const snapshot = await this.registerProbe!.snapshot(thread);
    return this.registerProbe!.formatSnapshot(snapshot);
  }

  /**
   * Get pipeline state.
   */
  async getPipelineState() {
    this.ensureInitialized();
    return this.pipelineProbe!.getState();
  }

  /**
   * Disassemble memory region.
   */
  disassemble(start?: bigint, count?: number): string[] {
    const addr = start ?? this.loadedProgram?.entryPoint ?? MEMORY_LAYOUT.TEXT_BASE;
    const bytes = count ?? this.loadedProgram?.textSection.size ?? 64;
    return this.loader.disassemble(this.memory, addr, bytes);
  }

  /**
   * Dump memory contents.
   */
  dumpMemory(addr: bigint, count: number): string {
    return this.memory.dump(addr, count);
  }

  /**
   * Clean up resources.
   */
  destroy(): void {
    this.sim?.destroy();
    this.sim = null;
    this.netlist = null;
    this.loop = null;
    this.registerProbe = null;
    this.pipelineProbe = null;
    this.loadedProgram = null;
    this.initialized = false;
  }

  /**
   * Check if executor is initialized.
   */
  isInitialized(): boolean {
    return this.initialized;
  }

  private ensureInitialized(): void {
    if (!this.initialized) {
      throw new Error('CPUExecutor not initialized. Call initializeFromSource() or initializeFromNetlist() first.');
    }
  }

  private resetStats(): void {
    this.totalGateEvaluations = 0;
    this.totalSettlingIterations = 0;
    this.totalSimulationTimeMs = 0;
    this.cyclesRun = 0;
  }

  private updateStats(stats: CPUState['stats']): void {
    this.totalGateEvaluations += stats.gateEvaluations;
    this.totalSettlingIterations += stats.settlingIterations;
    this.totalSimulationTimeMs += stats.simulationTimeMs;
    this.cyclesRun++;
  }
}

/**
 * Create a CPU executor with WebGPU context.
 */
export async function createCPUExecutor(
  config: CPUExecutorConfig = {}
): Promise<CPUExecutor> {
  const ctx = await WebGPUContext.initialize();
  return new CPUExecutor(ctx, config);
}

/**
 * Simple helper to run a program and get the result.
 */
export async function executeProgram(
  source: string,
  options: RunOptions & { maxCycles?: number } = {}
): Promise<ExecutionResult> {
  const executor = await createCPUExecutor();

  try {
    // For now, we need the IGDL source - this would typically be loaded from file
    throw new Error('IGDL source loading not implemented - use CPUExecutor directly');
  } finally {
    executor.destroy();
  }
}
