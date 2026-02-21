// ABOUTME: Main execution loop for CPU simulation.
// ABOUTME: Coordinates gate-level simulation with memory interface.

import { SimulationController } from '../core/simulation/SimulationController';
import { MemoryInterface } from './MemoryInterface';
import { MemorySimulator } from './MemorySimulator';
import { SignalState } from '../core/simulation/GateTypes';

/**
 * CPU state snapshot for debugging and inspection.
 */
export interface CPUState {
  /** Current program counter for each thread */
  pc: bigint[];
  /** Current cycle count */
  cycle: number;
  /** Instructions per cycle for each thread */
  ipc: number[];
  /** Whether CPU is halted (ebreak encountered) */
  halted: boolean;
  /** Last simulation statistics */
  stats: {
    gateEvaluations: number;
    settlingIterations: number;
    simulationTimeMs: number;
  };
}

/**
 * Options for running the simulation loop.
 */
export interface RunOptions {
  /** Maximum cycles to run (default: 1000) */
  maxCycles?: number;
  /** Stop on ebreak instruction (default: true) */
  stopOnBreak?: boolean;
  /** Callback for each cycle (for progress reporting) */
  onCycle?: (state: CPUState) => void;
  /** Callback when halted (for debugging) */
  onHalt?: (state: CPUState, reason: string) => void;
}

/**
 * CPU signal names from cpu_top.igdl for reading state.
 */
const CPU_SIGNALS = {
  // PC outputs
  pcThread0: 'pc_thread_0',  // [63:0]
  pcThread1: 'pc_thread_1',  // [63:0]

  // IPC counters
  ipcThread0: 'ipc_thread_0', // [7:0]
  ipcThread1: 'ipc_thread_1', // [7:0]
  totalIpc: 'total_ipc',      // [15:0]

  // Control inputs
  resetPcT0: 'reset_pc_t0',   // [63:0]
  resetPcT1: 'reset_pc_t1',   // [63:0]
  threadEnable: 'thread_enable', // [1:0]
  configReg: 'config_reg',    // [31:0]

  // Reset and clock
  rst: 'rst',
  clk: 'clk',
};

/**
 * Main CPU simulation loop.
 * Coordinates gate-level simulation with JavaScript memory.
 */
export class CPUSimulationLoop {
  private sim: SimulationController;
  private memInterface: MemoryInterface;
  private memory: MemorySimulator;
  private cycleCount: number = 0;
  private halted: boolean = false;
  private haltReason: string = '';

  constructor(
    sim: SimulationController,
    memory: MemorySimulator
  ) {
    this.sim = sim;
    this.memory = memory;
    this.memInterface = new MemoryInterface(
      sim.getStateManager(),
      memory,
      4 // Response delay cycles
    );
  }

  /**
   * Set the initial PC for a thread.
   */
  setResetPC(thread: number, pc: bigint): void {
    const baseName = thread === 0 ? CPU_SIGNALS.resetPcT0 : CPU_SIGNALS.resetPcT1;
    const stateManager = this.sim.getStateManager();

    for (let i = 0; i < 64; i++) {
      const signalName = `${baseName}[${i}]`;
      const bitValue = (pc >> BigInt(i)) & 1n;
      try {
        stateManager.setInput(signalName, bitValue ? SignalState.HIGH : SignalState.LOW);
      } catch {
        // Signal may not exist in simplified test harness
      }
    }
  }

  /**
   * Set thread enable mask.
   */
  setThreadEnable(enable: number): void {
    const stateManager = this.sim.getStateManager();
    for (let i = 0; i < 2; i++) {
      const signalName = `${CPU_SIGNALS.threadEnable}[${i}]`;
      const bitValue = (enable >> i) & 1;
      try {
        stateManager.setInput(signalName, bitValue ? SignalState.HIGH : SignalState.LOW);
      } catch {
        // Signal may not exist
      }
    }
  }

  /**
   * Assert reset.
   */
  async assertReset(): Promise<void> {
    const stateManager = this.sim.getStateManager();
    stateManager.setInput(CPU_SIGNALS.rst, SignalState.HIGH);
    await this.sim.step();
    await this.sim.step();
    stateManager.setInput(CPU_SIGNALS.rst, SignalState.LOW);
  }

  /**
   * Run a single clock cycle.
   */
  async step(): Promise<CPUState> {
    // Step the gate simulation
    const simStats = await this.sim.step();

    // Process memory interface
    await this.memInterface.processCycle();

    this.cycleCount++;

    // Get current state
    const state = await this.getState();
    state.stats = {
      gateEvaluations: simStats.gateEvaluations,
      settlingIterations: simStats.settlingIterations,
      simulationTimeMs: simStats.simulationTimeMs,
    };

    return state;
  }

  /**
   * Run multiple cycles until a condition is met.
   */
  async run(options: RunOptions = {}): Promise<CPUState> {
    const maxCycles = options.maxCycles ?? 1000;
    const stopOnBreak = options.stopOnBreak ?? true;

    this.halted = false;
    this.haltReason = '';

    for (let i = 0; i < maxCycles && !this.halted; i++) {
      const state = await this.step();

      // Check for breakpoint/ebreak
      if (stopOnBreak && state.halted) {
        this.halted = true;
        this.haltReason = 'ebreak';
        if (options.onHalt) {
          options.onHalt(state, this.haltReason);
        }
        return state;
      }

      // Callback for progress
      if (options.onCycle) {
        options.onCycle(state);
      }
    }

    const finalState = await this.getState();
    if (!this.halted) {
      this.haltReason = 'max_cycles';
      if (options.onHalt) {
        options.onHalt(finalState, this.haltReason);
      }
    }

    return finalState;
  }

  /**
   * Get the current CPU state.
   */
  async getState(): Promise<CPUState> {
    const stateManager = this.sim.getStateManager();

    // Read PC for both threads
    const pc0 = await this.readBusValue64(CPU_SIGNALS.pcThread0, 64, stateManager);
    const pc1 = await this.readBusValue64(CPU_SIGNALS.pcThread1, 64, stateManager);

    // Read IPC counters
    const ipc0 = await this.readBusValue(CPU_SIGNALS.ipcThread0, 8, stateManager);
    const ipc1 = await this.readBusValue(CPU_SIGNALS.ipcThread1, 8, stateManager);

    return {
      pc: [pc0, pc1],
      cycle: this.cycleCount,
      ipc: [ipc0, ipc1],
      halted: this.halted,
      stats: {
        gateEvaluations: 0,
        settlingIterations: 0,
        simulationTimeMs: 0,
      },
    };
  }

  /**
   * Read a multi-bit bus value.
   */
  private async readBusValue(
    baseName: string,
    bitWidth: number,
    stateManager: { getOutput: (name: string) => Promise<SignalState> }
  ): Promise<number> {
    let value = 0;
    for (let i = 0; i < bitWidth; i++) {
      const signalName = `${baseName}[${i}]`;
      try {
        const state = await stateManager.getOutput(signalName);
        if (state === SignalState.HIGH) {
          value |= 1 << i;
        }
      } catch {
        // Signal not found, treat as 0
      }
    }
    return value;
  }

  /**
   * Read a 64-bit bus value.
   */
  private async readBusValue64(
    baseName: string,
    bitWidth: number,
    stateManager: { getOutput: (name: string) => Promise<SignalState> }
  ): Promise<bigint> {
    let value = 0n;
    for (let i = 0; i < bitWidth; i++) {
      const signalName = `${baseName}[${i}]`;
      try {
        const state = await stateManager.getOutput(signalName);
        if (state === SignalState.HIGH) {
          value |= 1n << BigInt(i);
        }
      } catch {
        // Signal not found, treat as 0
      }
    }
    return value;
  }

  /**
   * Get the current cycle count.
   */
  getCycleCount(): number {
    return this.cycleCount;
  }

  /**
   * Reset the cycle count.
   */
  resetCycleCount(): void {
    this.cycleCount = 0;
    this.halted = false;
    this.haltReason = '';
  }

  /**
   * Check if CPU is halted.
   */
  isHalted(): boolean {
    return this.halted;
  }

  /**
   * Get the halt reason.
   */
  getHaltReason(): string {
    return this.haltReason;
  }

  /**
   * Get the memory interface.
   */
  getMemoryInterface(): MemoryInterface {
    return this.memInterface;
  }

  /**
   * Get the memory simulator.
   */
  getMemory(): MemorySimulator {
    return this.memory;
  }

  /**
   * Get the underlying simulation controller.
   */
  getSimulation(): SimulationController {
    return this.sim;
  }
}

/**
 * Helper function to create and initialize a CPU simulation loop.
 */
export async function createCPULoop(
  sim: SimulationController,
  memory: MemorySimulator,
  entryPoint: bigint,
  threadMask: number = 0b01
): Promise<CPUSimulationLoop> {
  const loop = new CPUSimulationLoop(sim, memory);

  // Set reset PC for enabled threads
  if (threadMask & 0b01) {
    loop.setResetPC(0, entryPoint);
  }
  if (threadMask & 0b10) {
    loop.setResetPC(1, entryPoint);
  }

  // Enable threads
  loop.setThreadEnable(threadMask);

  // Assert reset
  await loop.assertReset();

  return loop;
}
