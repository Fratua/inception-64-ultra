// ABOUTME: Main orchestration for gate-level simulation using WebGPU compute.
// ABOUTME: Manages wave-based dispatch, settling loops, and state synchronization.

import { WebGPUContext } from '../gpu/WebGPUContext';
import { BufferManager, SimulationBuffers } from '../gpu/BufferManager';
import { ComputePipeline } from '../gpu/ComputePipeline';
import { Netlist } from './Netlist';
import { WaveScheduler, WaveSchedule } from './WaveScheduler';
import { StateManager } from './StateManager';
import { SignalState } from './GateTypes';
import { ClockManager, ClockEdge } from './ClockManager';
import { GATE_EVALUATE_SHADER } from '../../shaders/gate_evaluate';
import { STATE_COPY_SHADER } from '../../shaders/state_copy';
import { TRANSITION_DETECT_SHADER } from '../../shaders/transition_detect';
import { SEQUENTIAL_CAPTURE_SHADER } from '../../shaders/sequential_capture';

export interface SimulationConfig {
  maxSettlingIterations: number;
  workgroupSize: number;
}

const DEFAULT_CONFIG: SimulationConfig = {
  maxSettlingIterations: 400,  // Needs to exceed max wave depth (324 for 64-bit ripple adder)
  workgroupSize: 64,
};

export interface SimulationStats {
  gateEvaluations: number;
  settlingIterations: number;
  simulationTimeMs: number;
  transitionCount: number;
  cycle: number;
}

export class SimulationController {
  private ctx: WebGPUContext;
  private bufferManager: BufferManager;
  private buffers: SimulationBuffers;
  private netlist: Netlist;
  private schedule: WaveSchedule;
  private stateManager: StateManager;
  private config: SimulationConfig;

  private evaluatePipeline: ComputePipeline | null = null;
  private copyPipeline: ComputePipeline | null = null;
  private transitionPipeline: ComputePipeline | null = null;
  private sequentialPipeline: ComputePipeline | null = null;
  private clockManager: ClockManager;
  private bindGroups: GPUBindGroup[] = [];
  private cycleCount: number = 0;

  private lastStats: SimulationStats = {
    gateEvaluations: 0,
    settlingIterations: 0,
    simulationTimeMs: 0,
    transitionCount: 0,
    cycle: 0,
  };

  constructor(
    ctx: WebGPUContext,
    netlist: Netlist,
    config: Partial<SimulationConfig> = {}
  ) {
    this.ctx = ctx;
    this.netlist = netlist;
    this.config = { ...DEFAULT_CONFIG, ...config };

    this.bufferManager = new BufferManager(ctx);
    this.buffers = this.bufferManager.createSimulationBuffers(
      netlist.getGateCount(),
      netlist.getInputCount(),
      netlist.getOutputCount()
    );

    this.schedule = WaveScheduler.createSchedule(netlist);
    this.stateManager = new StateManager(ctx, this.buffers, netlist);
    this.clockManager = new ClockManager();

    this.initializeBuffers();
    this.createPipelines();
  }

  private initializeBuffers(): void {
    // Upload gate data to GPU
    const gateData = this.netlist.serializeGateData();
    this.ctx.writeBuffer(this.buffers.gateData, gateData);

    // Initialize state
    this.stateManager.initializeState();
  }

  private createPipelines(): void {
    // Create bind group layout for gate evaluation
    const evaluateLayout: GPUBindGroupLayoutDescriptor = {
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },  // gateData
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },  // currentState
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },            // nextState
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },            // changeCount
      ],
    };

    this.evaluatePipeline = ComputePipeline.create(this.ctx, {
      shaderCode: GATE_EVALUATE_SHADER,
      entryPoint: 'main',
      bindGroupLayouts: [evaluateLayout],
    });

    // Create bind groups
    this.bindGroups = [
      this.evaluatePipeline.createBindGroup(0, [
        { binding: 0, resource: { buffer: this.buffers.gateData } },
        { binding: 1, resource: { buffer: this.buffers.currentState } },
        { binding: 2, resource: { buffer: this.buffers.nextState } },
        { binding: 3, resource: { buffer: this.buffers.changeCount } },
      ]),
    ];

    // Create state copy pipeline
    const copyLayout: GPUBindGroupLayoutDescriptor = {
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      ],
    };

    this.copyPipeline = ComputePipeline.create(this.ctx, {
      shaderCode: STATE_COPY_SHADER,
      entryPoint: 'main',
      bindGroupLayouts: [copyLayout],
    });

    // Create transition detection pipeline (per spec 2.3)
    const transitionLayout: GPUBindGroupLayoutDescriptor = {
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },  // previousState
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },  // currentState
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },            // transitions
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },            // transitionCount
      ],
    };

    this.transitionPipeline = ComputePipeline.create(this.ctx, {
      shaderCode: TRANSITION_DETECT_SHADER,
      entryPoint: 'main',
      bindGroupLayouts: [transitionLayout],
    });

    // Create sequential capture pipeline for DFF/LATCH elements
    const sequentialLayout: GPUBindGroupLayoutDescriptor = {
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },  // gateData
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },  // currentState
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },            // nextState
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },            // clockInfo
      ],
    };

    this.sequentialPipeline = ComputePipeline.create(this.ctx, {
      shaderCode: SEQUENTIAL_CAPTURE_SHADER,
      entryPoint: 'main',
      bindGroupLayouts: [sequentialLayout],
    });
  }

  getStateManager(): StateManager {
    return this.stateManager;
  }

  getNetlist(): Netlist {
    return this.netlist;
  }

  getLastStats(): SimulationStats {
    return this.lastStats;
  }

  /**
   * Run a single simulation step (one clock cycle for sequential circuits).
   * Evaluates all waves and settles combinational logic.
   * Detects signal transitions (per spec 2.3 - computed on GPU).
   */
  async step(): Promise<SimulationStats> {
    const startTime = performance.now();
    let totalEvaluations = 0;
    let iterations = 0;

    const gateCount = this.netlist.getGateCount();
    const workgroups = Math.ceil(gateCount / this.config.workgroupSize);

    // Save current state to previousState for transition detection
    const saveEncoder = this.ctx.createCommandEncoder();
    const savePrevBindGroup = this.copyPipeline!.createBindGroup(0, [
      { binding: 0, resource: { buffer: this.buffers.currentState } },
      { binding: 1, resource: { buffer: this.buffers.previousState } },
    ]);
    this.copyPipeline!.dispatch(saveEncoder, [savePrevBindGroup], workgroups);
    this.ctx.submitCommands([saveEncoder.finish()]);

    // Reset change counter
    this.stateManager.resetChangeCount();

    // Settling loop
    for (iterations = 0; iterations < this.config.maxSettlingIterations; iterations++) {
      const encoder = this.ctx.createCommandEncoder();

      // Evaluate all gates (wave by wave for correctness)
      this.evaluatePipeline!.dispatch(encoder, this.bindGroups, workgroups);
      totalEvaluations += gateCount;

      // Copy nextState to currentState for next iteration
      const copyBindGroup = this.copyPipeline!.createBindGroup(0, [
        { binding: 0, resource: { buffer: this.buffers.nextState } },
        { binding: 1, resource: { buffer: this.buffers.currentState } },
      ]);
      this.copyPipeline!.dispatch(encoder, [copyBindGroup], workgroups);

      this.ctx.submitCommands([encoder.finish()]);

      // Check for convergence
      const changes = await this.stateManager.getChangeCount();
      if (changes === 0 && iterations > 0) {
        break;
      }

      // Reset change counter for next iteration
      this.stateManager.resetChangeCount();
    }

    if (iterations >= this.config.maxSettlingIterations) {
      console.warn(`Simulation did not settle within ${this.config.maxSettlingIterations} iterations`);
    }

    // Toggle clock and capture sequential elements (DFF/LATCH)
    const clockEdge = this.clockManager.tick();
    await this.captureSequentialElements();

    // Re-settle after sequential capture to propagate new values
    if (clockEdge === 'rising') {
      this.stateManager.resetChangeCount();
      for (let i = 0; i < this.config.maxSettlingIterations; i++) {
        const encoder = this.ctx.createCommandEncoder();
        this.evaluatePipeline!.dispatch(encoder, this.bindGroups, workgroups);
        totalEvaluations += gateCount;

        const copyBindGroup = this.copyPipeline!.createBindGroup(0, [
          { binding: 0, resource: { buffer: this.buffers.nextState } },
          { binding: 1, resource: { buffer: this.buffers.currentState } },
        ]);
        this.copyPipeline!.dispatch(encoder, [copyBindGroup], workgroups);
        this.ctx.submitCommands([encoder.finish()]);

        const changes = await this.stateManager.getChangeCount();
        if (changes === 0 && i > 0) break;
        this.stateManager.resetChangeCount();
      }
    }

    // Run transition detection (per spec 2.3 - GPU-computed)
    const transitionCount = await this.detectTransitions();

    // Increment cycle count
    this.cycleCount++;

    const endTime = performance.now();

    this.lastStats = {
      gateEvaluations: totalEvaluations,
      settlingIterations: iterations,
      simulationTimeMs: endTime - startTime,
      transitionCount,
      cycle: this.cycleCount,
    };

    return this.lastStats;
  }

  /**
   * Detect signal transitions using GPU compute shader.
   * Compares previousState to currentState and records changes.
   */
  private async detectTransitions(): Promise<number> {
    const gateCount = this.netlist.getGateCount();
    const workgroups = Math.ceil(gateCount / this.config.workgroupSize);

    // Reset transition counter
    const zero = new Uint32Array([0]);
    this.ctx.writeBuffer(this.buffers.transitionCount, zero);

    // Run transition detection shader
    const encoder = this.ctx.createCommandEncoder();
    const transitionBindGroup = this.transitionPipeline!.createBindGroup(0, [
      { binding: 0, resource: { buffer: this.buffers.previousState } },
      { binding: 1, resource: { buffer: this.buffers.currentState } },
      { binding: 2, resource: { buffer: this.buffers.transitions } },
      { binding: 3, resource: { buffer: this.buffers.transitionCount } },
    ]);
    this.transitionPipeline!.dispatch(encoder, [transitionBindGroup], workgroups);
    this.ctx.submitCommands([encoder.finish()]);

    // Read transition count
    const countData = await this.ctx.readBuffer(this.buffers.transitionCount);
    return new Uint32Array(countData)[0]!;
  }

  /**
   * Capture sequential elements (DFF/LATCH) based on clock state.
   * DFFs capture on rising edge, LATCHes are transparent when clock is high.
   */
  private async captureSequentialElements(): Promise<void> {
    const gateCount = this.netlist.getGateCount();
    const workgroups = Math.ceil(gateCount / this.config.workgroupSize);

    // Write clock info to GPU buffer
    const clockData = this.clockManager.getClockInfo();
    this.ctx.writeBuffer(this.buffers.clockInfo, clockData as unknown as BufferSource);

    // Run sequential capture shader
    const encoder = this.ctx.createCommandEncoder();
    const sequentialBindGroup = this.sequentialPipeline!.createBindGroup(0, [
      { binding: 0, resource: { buffer: this.buffers.gateData } },
      { binding: 1, resource: { buffer: this.buffers.currentState } },
      { binding: 2, resource: { buffer: this.buffers.nextState } },
      { binding: 3, resource: { buffer: this.buffers.clockInfo } },
    ]);
    this.sequentialPipeline!.dispatch(encoder, [sequentialBindGroup], workgroups);

    // Copy nextState to currentState
    const copyBindGroup = this.copyPipeline!.createBindGroup(0, [
      { binding: 0, resource: { buffer: this.buffers.nextState } },
      { binding: 1, resource: { buffer: this.buffers.currentState } },
    ]);
    this.copyPipeline!.dispatch(encoder, [copyBindGroup], workgroups);

    this.ctx.submitCommands([encoder.finish()]);
  }

  /**
   * Get the transitions buffer data for waveform recording.
   */
  async getTransitions(): Promise<Uint32Array> {
    const data = await this.ctx.readBuffer(this.buffers.transitions);
    return new Uint32Array(data);
  }

  /**
   * Get the clock manager for external clock control.
   */
  getClockManager(): ClockManager {
    return this.clockManager;
  }

  /**
   * Get the current cycle count.
   */
  getCycleCount(): number {
    return this.cycleCount;
  }

  /**
   * Reset the cycle count (used when resetting simulation).
   */
  resetCycleCount(): void {
    this.cycleCount = 0;
  }

  /**
   * Set inputs and run simulation.
   */
  async simulate(inputs: Map<string, SignalState>): Promise<Map<string, SignalState>> {
    this.stateManager.setInputs(inputs);
    await this.step();
    return this.stateManager.getOutputs();
  }

  /**
   * Set 64-bit input vectors and run simulation for adder.
   */
  async simulateAdder(a: bigint, b: bigint, cin: boolean): Promise<{ sum: bigint; cout: boolean }> {
    this.stateManager.setInputVector('a', a, 64);
    this.stateManager.setInputVector('b', b, 64);
    this.stateManager.setInput('cin', cin ? SignalState.HIGH : SignalState.LOW);

    await this.step();

    const sum = await this.stateManager.getOutputVector('sum', 64);
    const cout = await this.stateManager.getOutput('cout');

    return {
      sum,
      cout: cout === SignalState.HIGH,
    };
  }

  /**
   * Get current state for visualization.
   */
  async getVisualizationState(): Promise<Uint32Array> {
    return this.stateManager.getAllStates();
  }

  /**
   * Set CPU reset PC for a thread.
   */
  setCPUResetPC(thread: number, pc: bigint): void {
    const baseName = thread === 0 ? 'reset_pc_t0' : 'reset_pc_t1';
    this.stateManager.setInputVector(baseName, pc, 64);
  }

  /**
   * Set CPU thread enable mask.
   */
  setCPUThreadEnable(enableMask: number): void {
    this.stateManager.setInput(
      'thread_enable[0]',
      (enableMask & 1) ? SignalState.HIGH : SignalState.LOW
    );
    this.stateManager.setInput(
      'thread_enable[1]',
      (enableMask & 2) ? SignalState.HIGH : SignalState.LOW
    );
  }

  /**
   * Get CPU program counter for a thread.
   */
  async getCPUPC(thread: number): Promise<bigint> {
    const baseName = thread === 0 ? 'pc_thread_0' : 'pc_thread_1';
    return this.stateManager.getOutputVector(baseName, 64);
  }

  /**
   * Get CPU IPC counter for a thread.
   */
  async getCPUIPC(thread: number): Promise<number> {
    const baseName = thread === 0 ? 'ipc_thread_0' : 'ipc_thread_1';
    const value = await this.stateManager.getOutputVector(baseName, 8);
    return Number(value);
  }

  /**
   * Set DRAM response signals.
   */
  setCPUDramResponse(valid: boolean, data: Uint8Array): void {
    this.stateManager.setInput(
      'dram_resp_valid',
      valid ? SignalState.HIGH : SignalState.LOW
    );
    if (valid && data.length > 0) {
      this.stateManager.setInputBusBytes('dram_resp_data', data, 512);
    }
  }

  /**
   * Set DRAM command ready signal.
   */
  setCPUDramReady(ready: boolean): void {
    this.stateManager.setInput(
      'dram_cmd_ready',
      ready ? SignalState.HIGH : SignalState.LOW
    );
  }

  /**
   * Get DRAM request from CPU.
   */
  async getCPUDramRequest(): Promise<{
    valid: boolean;
    cmdType: number;
    addr: bigint;
    writeData: Uint8Array;
  }> {
    const validState = await this.stateManager.getOutput('dram_cmd_valid');
    const valid = validState === SignalState.HIGH;

    if (!valid) {
      return {
        valid: false,
        cmdType: 0,
        addr: 0n,
        writeData: new Uint8Array(64),
      };
    }

    const cmdType = Number(await this.stateManager.getOutputVector('dram_cmd_type', 3));
    const addr = await this.stateManager.getOutputVector('dram_addr', 64);
    const writeData = await this.stateManager.getOutputBusBytes('dram_write_data', 512);

    return { valid, cmdType, addr, writeData };
  }

  /**
   * Assert CPU reset.
   */
  async assertCPUReset(): Promise<void> {
    this.stateManager.setInput('rst', SignalState.HIGH);
    await this.step();
    await this.step();
    this.stateManager.setInput('rst', SignalState.LOW);
  }

  /**
   * Get CPU thread idle status.
   */
  async getCPUThreadIdle(): Promise<number> {
    const idle0 = await this.stateManager.getOutput('thread_idle[0]');
    const idle1 = await this.stateManager.getOutput('thread_idle[1]');
    return (idle0 === SignalState.HIGH ? 1 : 0) | (idle1 === SignalState.HIGH ? 2 : 0);
  }

  destroy(): void {
    this.bufferManager.destroyAll();
  }
}
