// ABOUTME: Main application entry point for INCEPTION 64 ULTRA.
// ABOUTME: Initializes WebGPU, loads circuits dynamically, runs simulation, and renders visualization.

import * as THREE from 'three/webgpu';
import { WebGPUContext } from './core/gpu/WebGPUContext';
import { SimulationController } from './core/simulation/SimulationController';
import { SignalState } from './core/simulation/GateTypes';
import { Netlist } from './core/simulation/Netlist';
import { SceneManager } from './visualization/core/SceneManager';
import { RenderManager } from './visualization/core/RenderManager';
import { GateRenderer } from './visualization/rendering/GateRenderer';
import { WireRenderer } from './visualization/rendering/WireRenderer';
import { CameraController } from './visualization/camera/CameraController';
import { UIManager, getEventBus, SimulationMode } from './ui';
import { CircuitLoader, LoadedCircuit, getCircuitLoader } from './core/circuit/CircuitLoader';
import { getPerformanceProfiler, PerformanceProfiler } from './core/simulation/PerformanceProfiler';
import {
  CIRCUIT_CATALOG,
  DEFAULT_CIRCUIT_ID,
  getCircuitById,
  CircuitMetadata,
} from './assets/circuits/catalog';

// CPU subsystem imports
import { MemorySimulator } from './cpu/MemorySimulator';
import { CPUSimulationLoop, createCPULoop } from './cpu/CPUSimulationLoop';
import { ProgramLoader, TEST_PROGRAMS, MEMORY_LAYOUT } from './cpu/ProgramLoader';

// Display subsystem imports
import {
  DisplayController,
  DisplayMode,
  createDisplayController,
} from './peripherals/display/DisplayController';
import { MonitorMesh, MonitorStyle, createMonitorMesh } from './visualization/display/MonitorMesh';

// Fallback embedded circuit for offline/error cases
const FALLBACK_RIPPLE_ADDER_SOURCE = `
module full_adder(input a, b, cin, output sum, cout);
    wire p = a ^ b;
    wire g = a & b;
    wire sum = p ^ cin;
    wire p_cin = p & cin;
    wire cout = g | p_cin;
endmodule

module ripple_adder_64(
    input [63:0] a,
    input [63:0] b,
    input cin,
    output [63:0] sum,
    output cout
);
    wire [64:0] c;
    assign c[0] = cin;
    generate for (i = 0; i < 64; i = i + 1) begin
        full_adder fa(
            .a(a[i]),
            .b(b[i]),
            .cin(c[i]),
            .sum(sum[i]),
            .cout(c[i + 1])
        );
    end endgenerate
    assign cout = c[64];
endmodule
`;

class Application {
  private ctx: WebGPUContext | null = null;
  private simulation: SimulationController | null = null;
  private netlist: Netlist | null = null;
  private sceneManager: SceneManager | null = null;
  private renderManager: RenderManager | null = null;
  private gateRenderer: GateRenderer | null = null;
  private wireRenderer: WireRenderer | null = null;
  private cameraController: CameraController | null = null;
  private uiManager: UIManager | null = null;

  private circuitLoader: CircuitLoader;
  private profiler: PerformanceProfiler;
  private currentCircuitId: string = DEFAULT_CIRCUIT_ID;

  // CPU subsystem
  private memory: MemorySimulator;
  private cpuLoop: CPUSimulationLoop | null = null;
  private programLoader: ProgramLoader;
  private isCPUCircuit: boolean = false;

  // Display subsystem
  private displayController: DisplayController;
  private monitorMesh: MonitorMesh | null = null;

  // Simulation state
  private simulationMode: SimulationMode = 'paused';
  private simulationSpeed: number = 1.0;
  private cycleCount: number = 0;
  private lastSimulationTime: number = 0;
  private isLoading: boolean = false;

  // Base cycles per second at 1.0x speed
  private static readonly BASE_CPS = 10;
  private static readonly MAX_CYCLES_PER_FRAME = 100;

  constructor() {
    this.circuitLoader = getCircuitLoader();
    this.profiler = getPerformanceProfiler();

    // Initialize CPU memory subsystem
    this.memory = new MemorySimulator();
    this.programLoader = new ProgramLoader();

    // Initialize display controller and attach to memory
    this.displayController = createDisplayController({
      width: 640,
      height: 480,
      textCols: 80,
      textRows: 30,
    });
    this.displayController.attachMemory(this.memory);

    // Enable display in text mode by default
    this.displayController.setMode(DisplayMode.TEXT);
    this.displayController.setEnabled(true);
  }

  async initialize(): Promise<void> {
    console.log('INCEPTION 64 ULTRA - Initializing...');

    // Check WebGPU support
    if (!WebGPUContext.isAvailable()) {
      this.showError('WebGPU is not supported in this browser');
      return;
    }

    try {
      // Initialize WebGPU
      this.ctx = await WebGPUContext.initialize();
      console.log('WebGPU initialized');

      // Get circuit from URL or use default
      const circuitId = this.getCircuitIdFromUrl() || DEFAULT_CIRCUIT_ID;
      const circuit = getCircuitById(circuitId);

      if (!circuit) {
        console.warn(`Circuit '${circuitId}' not found, using default`);
        this.currentCircuitId = DEFAULT_CIRCUIT_ID;
      } else {
        this.currentCircuitId = circuitId;
      }

      // Load and initialize circuit
      await this.loadCircuit(this.currentCircuitId);

      console.log('INCEPTION 64 ULTRA - Ready');
    } catch (error) {
      console.error('Initialization failed:', error);
      this.showError(`Initialization failed: ${error}`);
    }
  }

  private getCircuitIdFromUrl(): string | null {
    const params = new URLSearchParams(window.location.search);
    return params.get('circuit');
  }

  private async loadCircuit(circuitId: string): Promise<void> {
    if (this.isLoading) {
      console.warn('Circuit load already in progress');
      return;
    }

    this.isLoading = true;
    const eventBus = getEventBus();

    try {
      const circuit = getCircuitById(circuitId);
      if (!circuit) {
        throw new Error(`Circuit '${circuitId}' not found in catalog`);
      }

      console.log(`Loading circuit: ${circuit.name} (${circuit.path})`);

      let loadedCircuit: LoadedCircuit;

      try {
        // Try to load from file
        if (circuit.dependencies && circuit.dependencies.length > 0) {
          loadedCircuit = await this.circuitLoader.loadCircuitWithDependencies(
            [circuit.path, ...circuit.dependencies],
            circuit.topModule
          );
        } else {
          loadedCircuit = await this.circuitLoader.loadCircuit(circuit.path, circuit.topModule);
        }
      } catch (loadError) {
        // If loading fails and this is the default circuit, use fallback
        if (circuitId === DEFAULT_CIRCUIT_ID) {
          console.warn('Failed to load circuit from file, using embedded fallback');
          loadedCircuit = this.circuitLoader.parseAndElaborate(
            FALLBACK_RIPPLE_ADDER_SOURCE,
            'ripple_adder_64'
          );
        } else {
          throw loadError;
        }
      }

      // Record loading metrics
      this.profiler.recordLoading(loadedCircuit.metrics);

      // Store netlist
      this.netlist = loadedCircuit.netlist;
      this.currentCircuitId = circuitId;

      console.log(`Circuit loaded: ${this.netlist.getGateCount()} gates`);

      // Initialize or reinitialize simulation
      await this.initializeSimulation();

      // Initialize or reinitialize visualization
      await this.initializeVisualization(this.netlist);

      // Initialize or reinitialize UI (only first time)
      if (!this.uiManager) {
        this.initializeUI();
        this.startRenderLoop();
      } else {
        // Update existing UI with new netlist
        this.updateUIForNewCircuit();
      }

      // Run initial simulation
      await this.runInitialSimulation();

      // Check if this is a CPU circuit and auto-initialize CPU subsystem
      this.isCPUCircuit = circuitId === 'cpu_top' || circuitId === 'cpu_core';
      if (this.isCPUCircuit) {
        await this.initializeCPUSubsystem();
      }

      // Notify UI of successful load
      eventBus.emit('circuit:loaded', {
        circuitId,
        gateCount: this.netlist.getGateCount(),
      });

      // Update URL without reloading
      this.updateUrlWithCircuit(circuitId);

    } catch (error) {
      console.error('Failed to load circuit:', error);
      eventBus.emit('circuit:loadError', {
        circuitId,
        error: String(error),
      });
    } finally {
      this.isLoading = false;
    }
  }

  private async initializeSimulation(): Promise<void> {
    if (!this.ctx || !this.netlist) {
      throw new Error('WebGPU and netlist required for simulation');
    }

    // Clean up old simulation
    this.simulation?.destroy?.();

    this.simulation = new SimulationController(this.ctx, this.netlist);
    console.log('Simulation initialized');
  }

  private async initializeVisualization(netlist: Netlist): Promise<void> {
    const container = document.getElementById('canvas-container');
    if (!container) {
      throw new Error('Canvas container not found');
    }

    // Clean up old visualization
    if (this.gateRenderer) {
      this.sceneManager?.remove(this.gateRenderer.getMesh());
    }
    if (this.wireRenderer) {
      this.sceneManager?.remove(this.wireRenderer.getGroup());
    }

    // Create scene if first time
    if (!this.sceneManager) {
      this.sceneManager = new SceneManager(container);
    }

    // Create render manager if first time
    if (!this.renderManager) {
      this.renderManager = new RenderManager(container, this.sceneManager);
      await this.renderManager.initialize();
    }

    // Create gate renderer
    this.gateRenderer = new GateRenderer(netlist);
    this.sceneManager.add(this.gateRenderer.getMesh());

    // Create wire renderer
    this.wireRenderer = new WireRenderer(netlist, this.gateRenderer.getLayout());
    this.sceneManager.add(this.wireRenderer.getGroup());

    // Create camera controller if first time
    if (!this.cameraController) {
      this.cameraController = new CameraController(
        this.sceneManager.camera,
        this.renderManager.getCanvas()
      );

      // Handle resize
      window.addEventListener('resize', () => {
        this.renderManager?.handleResize();
      });
    }

    // Focus camera on circuit
    const bounds = this.calculateBounds();
    this.cameraController.focusOnBounds(bounds);

    // Add 3D monitor mesh for display visualization
    this.initializeMonitorMesh();

    console.log('Visualization initialized');
  }

  /**
   * Initialize the 3D monitor mesh for display output.
   */
  private initializeMonitorMesh(): void {
    if (!this.sceneManager) return;

    // Remove old monitor if exists
    if (this.monitorMesh) {
      this.sceneManager.remove(this.monitorMesh.getObject3D());
      this.monitorMesh.dispose();
    }

    // Create 3D monitor mesh
    this.monitorMesh = createMonitorMesh({
      style: MonitorStyle.CRT,
      screenWidth: 16,
      screenHeight: 12,
      bezelSize: 0.5,
      scanlines: true,
      scanlineIntensity: 0.15,
      curvature: 0.1,
    });

    // Position the monitor in the scene (offset from circuit visualization)
    this.monitorMesh.setPosition(-50, 10, 0);
    this.monitorMesh.setRotation(0, Math.PI / 6, 0); // Slight angle

    // Add to scene
    this.sceneManager.add(this.monitorMesh.getObject3D());

    // Write initial display message
    this.writeDisplayWelcomeMessage();

    console.log('Monitor mesh initialized');
  }

  /**
   * Write welcome message to display.
   */
  private writeDisplayWelcomeMessage(): void {
    const textMode = this.displayController.getTextMode();
    if (!textMode) return;

    textMode.clear();
    textMode.writeString(2, 1, '='.repeat(76), 15, 0);
    textMode.writeString(20, 2, 'INCEPTION 64 ULTRA - RISC-V CPU Simulator', 14, 0);
    textMode.writeString(2, 3, '='.repeat(76), 15, 0);
    textMode.writeString(2, 5, 'Display Controller Active', 10, 0);
    textMode.writeString(2, 6, `Resolution: 640x480 (Text: 80x30)`, 7, 0);
    textMode.writeString(2, 7, `Memory-mapped at: 0xF0000000 - 0xF2002300`, 7, 0);
    textMode.writeString(2, 9, 'Memory Map:', 11, 0);
    textMode.writeString(4, 10, '0xF0000000 - Framebuffer (4MB)', 8, 0);
    textMode.writeString(4, 11, '0xF2000000 - Control Registers', 8, 0);
    textMode.writeString(4, 12, '0xF2000100 - Character RAM', 8, 0);
    textMode.writeString(4, 13, '0xF2001100 - Font ROM', 8, 0);
    textMode.writeString(4, 14, '0xF2002100 - Palette RAM', 8, 0);
  }

  /**
   * Initialize CPU subsystem when a CPU circuit is loaded.
   * Loads a test program and creates the CPU simulation loop.
   */
  private async initializeCPUSubsystem(): Promise<void> {
    if (!this.simulation) {
      console.warn('Cannot initialize CPU subsystem: simulation not ready');
      return;
    }

    try {
      console.log('Initializing CPU subsystem...');

      // Load a test program that writes to display
      const displayTestProgram = `
        .text
        .globl _start
_start:
        # Enable text mode display
        lui t0, 0xF2000         # Display control base
        li t1, 1                # Text mode
        sw t1, 0(t0)            # MODE = text
        li t1, 1                # Enable
        sw t1, 0x10(t0)         # CONTROL = enable

        # Write "CPU RUNNING" to character RAM
        lui t0, 0xF2000         # Char RAM base = 0xF2000100
        addi t0, t0, 0x100

        # Write at row 20, column 30 (offset = (20*80 + 30) * 2 = 3260 = 0xCBC)
        addi t0, t0, 0xCBC

        # 'C' = 0x43, white on blue = 0x1F -> 0x1F43
        li t1, 0x1F43
        sh t1, 0(t0)

        # 'P' = 0x50
        li t1, 0x1F50
        sh t1, 2(t0)

        # 'U' = 0x55
        li t1, 0x1F55
        sh t1, 4(t0)

        # ' ' = 0x20
        li t1, 0x1F20
        sh t1, 6(t0)

        # 'R' = 0x52
        li t1, 0x1F52
        sh t1, 8(t0)

        # 'U' = 0x55
        li t1, 0x1F55
        sh t1, 10(t0)

        # 'N' = 0x4E
        li t1, 0x1F4E
        sh t1, 12(t0)

        # 'N' = 0x4E
        li t1, 0x1F4E
        sh t1, 14(t0)

        # 'I' = 0x49
        li t1, 0x1F49
        sh t1, 16(t0)

        # 'N' = 0x4E
        li t1, 0x1F4E
        sh t1, 18(t0)

        # 'G' = 0x47
        li t1, 0x1F47
        sh t1, 20(t0)

        # Simple counter loop to show activity
        li s0, 0                # counter
loop:
        addi s0, s0, 1          # increment

        # Store counter in data section for visibility
        lui t0, 0x80100         # data address
        sw s0, 0(t0)

        j loop                  # infinite loop

        .data
        .align 4
counter:
        .word 0
      `;

      // Load program into memory
      const loadedProgram = this.programLoader.loadSource(
        displayTestProgram,
        this.memory
      );

      console.log(`Program loaded at 0x${loadedProgram.entryPoint.toString(16)}`);
      console.log(`Text: 0x${loadedProgram.textSection.start.toString(16)} - 0x${loadedProgram.textSection.end.toString(16)}`);

      // Create CPU simulation loop
      this.cpuLoop = await createCPULoop(
        this.simulation,
        this.memory,
        loadedProgram.entryPoint,
        0b01 // Thread 0 enabled
      );

      console.log('CPU simulation loop initialized');

      // Update display to show CPU status
      const textMode = this.displayController.getTextMode();
      if (textMode) {
        textMode.writeString(2, 16, 'CPU Status: INITIALIZED', 10, 0);
        textMode.writeString(2, 17, `Entry Point: 0x${loadedProgram.entryPoint.toString(16).toUpperCase()}`, 7, 0);
        textMode.writeString(2, 18, 'Press PLAY to start execution', 14, 0);
      }

    } catch (error) {
      console.error('Failed to initialize CPU subsystem:', error);

      // Show error on display
      const textMode = this.displayController.getTextMode();
      if (textMode) {
        textMode.writeString(2, 16, 'CPU Status: ERROR', 12, 0);
        textMode.writeString(2, 17, `${error}`, 4, 0);
      }
    }
  }

  private initializeUI(): void {
    if (!this.gateRenderer || !this.cameraController || !this.sceneManager || !this.netlist || !this.renderManager) {
      throw new Error('Visualization must be initialized before UI');
    }

    this.uiManager = new UIManager({
      gateRenderer: this.gateRenderer,
      cameraController: this.cameraController,
      camera: this.sceneManager.camera,
      canvas: this.renderManager.getCanvas(),
      netlist: this.netlist,
    });

    this.uiManager.init();

    // Subscribe to UI events
    const eventBus = getEventBus();

    eventBus.on('simulation:play', () => {
      this.setSimulationMode('running');
    });

    eventBus.on('simulation:pause', () => {
      this.setSimulationMode('paused');
    });

    eventBus.on('simulation:step', () => {
      this.stepSimulation();
    });

    eventBus.on('simulation:reset', () => {
      this.resetSimulation();
    });

    eventBus.on('simulation:speedChange', (data) => {
      this.simulationSpeed = data.speed;
    });

    // Subscribe to circuit load requests
    eventBus.on('circuit:loadRequested', async (data: {
      circuitId: string;
      path: string;
      topModule: string;
      dependencies?: string[];
    }) => {
      // Pause simulation during load
      this.setSimulationMode('paused');
      await this.loadCircuit(data.circuitId);
    });

    console.log('UI initialized');
  }

  private updateUIForNewCircuit(): void {
    // Update circuit selector with new gate count
    const eventBus = getEventBus();
    if (this.netlist) {
      eventBus.emit('circuit:loaded', {
        circuitId: this.currentCircuitId,
        gateCount: this.netlist.getGateCount(),
      });
    }
  }

  private updateUrlWithCircuit(circuitId: string): void {
    const url = new URL(window.location.href);
    url.searchParams.set('circuit', circuitId);
    window.history.replaceState({}, '', url.toString());
  }

  private setSimulationMode(mode: SimulationMode): void {
    if (this.simulationMode === mode) return;

    this.simulationMode = mode;
    this.lastSimulationTime = performance.now();
    this.uiManager?.notifyModeChange(mode);
  }

  private async stepSimulation(): Promise<void> {
    if (!this.simulation || this.isLoading) return;

    this.setSimulationMode('stepping');

    try {
      // Use CPU loop if available (for cpu_top/cpu_core circuits)
      if (this.cpuLoop && this.isCPUCircuit) {
        const cpuState = await this.cpuLoop.step();
        this.cycleCount = cpuState.cycle;

        // Record metrics
        if (this.netlist) {
          this.profiler.recordSimulationStep(
            cpuState.cycle,
            cpuState.stats.gateEvaluations,
            cpuState.stats.settlingIterations,
            cpuState.stats.simulationTimeMs,
            this.netlist.getGateCount()
          );
        }

        this.uiManager?.notifyCycleComplete(cpuState.cycle, cpuState.stats);
        this.updateDisplayWithCPUState(cpuState);
      } else {
        // Standard gate-level simulation
        const stats = await this.simulation.step();
        this.cycleCount = stats.cycle;

        // Record metrics
        if (this.netlist) {
          this.profiler.recordSimulationStep(
            stats.cycle,
            stats.gateEvaluations,
            stats.settlingIterations,
            stats.simulationTimeMs,
            this.netlist.getGateCount()
          );
        }

        this.uiManager?.notifyCycleComplete(stats.cycle, stats);
      }

      await this.updateVisualization();
    } catch (error) {
      console.error('Step failed:', error);
    }

    this.setSimulationMode('paused');
  }

  private async resetSimulation(): Promise<void> {
    if (!this.simulation || this.isLoading) return;

    this.setSimulationMode('paused');
    this.cycleCount = 0;

    // Reset simulation cycle counter
    this.simulation.resetCycleCount();

    // Reset CPU loop if active
    if (this.cpuLoop && this.isCPUCircuit) {
      this.cpuLoop.resetCycleCount();

      // Re-initialize CPU subsystem to reload program and reset state
      await this.initializeCPUSubsystem();

      // Run initial step
      const cpuState = await this.cpuLoop.step();
      this.cycleCount = cpuState.cycle;
      this.uiManager?.notifyCycleComplete(cpuState.cycle, cpuState.stats);
      this.updateDisplayWithCPUState(cpuState);
    } else {
      // Reset state manager - try to set common inputs
      const stateManager = this.simulation.getStateManager();

      // Try common adder inputs
      try {
        stateManager.setInputVector('a', 0n, 64);
        stateManager.setInputVector('b', 0n, 64);
        stateManager.setInput('cin', SignalState.LOW);
      } catch {
        // Circuit may not have these inputs, that's okay
      }

      // Run initial step to settle
      const stats = await this.simulation.step();
      this.cycleCount = stats.cycle;
      this.uiManager?.notifyCycleComplete(stats.cycle, stats);
    }

    await this.updateVisualization();
  }

  private calculateBounds(): THREE.Box3 {
    const bounds = new THREE.Box3();

    if (this.gateRenderer) {
      const layout = this.gateRenderer.getLayout();
      for (const position of layout.positions.values()) {
        bounds.expandByPoint(position);
      }
    }

    // Add some padding
    bounds.expandByScalar(5);

    return bounds;
  }

  private async runInitialSimulation(): Promise<void> {
    if (!this.simulation) return;

    try {
      const stateManager = this.simulation.getStateManager();

      // Try to set common inputs (circuit may not have all of these)
      try {
        stateManager.setInputVector('a', 0n, 64);
        stateManager.setInputVector('b', 0n, 64);
        stateManager.setInput('cin', SignalState.LOW);
      } catch {
        // Inputs don't exist, that's fine
      }

      // Run simulation
      const stats = await this.simulation.step();
      console.log(`Simulation: ${stats.settlingIterations} iterations, ${stats.gateEvaluations} evals, ${stats.simulationTimeMs.toFixed(2)}ms`);

      // Record metrics
      if (this.netlist) {
        this.profiler.recordSimulationStep(
          stats.cycle,
          stats.gateEvaluations,
          stats.settlingIterations,
          stats.simulationTimeMs,
          this.netlist.getGateCount()
        );
      }

      // Notify UI
      this.uiManager?.notifyCycleComplete(0, stats);

      // Update visualization colors
      await this.updateVisualization();
    } catch (error) {
      console.error('Simulation failed:', error);
      // Still show something - use CPU fallback colors
      await this.setFallbackColors();
    }
  }

  private async setFallbackColors(): Promise<void> {
    // If GPU simulation fails, set some test colors to verify rendering works
    if (!this.gateRenderer || !this.wireRenderer || !this.netlist) return;

    const gateCount = this.netlist.getGateCount();
    const testStates = new Uint32Array(gateCount);

    // Set alternating colors for visual verification
    for (let i = 0; i < gateCount; i++) {
      testStates[i] = i % 2 === 0 ? SignalState.LOW : SignalState.HIGH;
    }

    console.log(`Setting fallback colors for ${gateCount} gates`);
    this.gateRenderer.updateColors(testStates);
    this.wireRenderer.updateColors(testStates);
  }

  private async updateVisualization(): Promise<void> {
    if (!this.simulation || !this.gateRenderer || !this.wireRenderer) return;

    try {
      const states = await this.simulation.getVisualizationState();

      this.gateRenderer.updateColors(states);
      this.wireRenderer.updateColors(states);

      // Update UI with states and cycle number
      const cycle = this.simulation.getCycleCount();
      this.uiManager?.updateStates(states, cycle);
    } catch (error) {
      console.error('Failed to update visualization:', error);
      await this.setFallbackColors();
    }
  }

  private startRenderLoop(): void {
    if (!this.renderManager || !this.cameraController) return;

    this.lastSimulationTime = performance.now();

    this.renderManager.onRender(async (deltaTime) => {
      this.cameraController?.update();
      this.uiManager?.tick();

      // Record frame metrics
      this.profiler.recordFrame(deltaTime * 1000);

      // Update display subsystem
      this.updateDisplay();

      // Run simulation if in running mode
      if (this.simulationMode === 'running' && this.simulation && !this.isLoading) {
        await this.runContinuousSimulation(deltaTime);
      }
    });

    this.renderManager.start();
  }

  /**
   * Update the display subsystem (called each frame).
   */
  private updateDisplay(): void {
    // Process display vsync
    this.displayController.vsync();

    // Update monitor mesh with current framebuffer
    if (this.monitorMesh) {
      const framebuffer = this.displayController.getFramebuffer();
      if (framebuffer) {
        this.monitorMesh.updateFromFramebuffer(framebuffer);
      }
    }
  }

  private async runContinuousSimulation(deltaTime: number): Promise<void> {
    if (!this.simulation) return;

    // Calculate how many cycles to run based on speed and delta time
    const targetCycles = this.simulationSpeed * Application.BASE_CPS * deltaTime;
    const cyclesToRun = Math.min(
      Math.floor(targetCycles),
      Application.MAX_CYCLES_PER_FRAME
    );

    if (cyclesToRun <= 0) return;

    try {
      let lastStats = null;

      // Use CPU loop if available (for cpu_top/cpu_core circuits)
      if (this.cpuLoop && this.isCPUCircuit) {
        for (let i = 0; i < cyclesToRun; i++) {
          const cpuState = await this.cpuLoop.step();
          this.cycleCount = cpuState.cycle;

          // Only update UI on last cycle of this batch
          if (i === cyclesToRun - 1) {
            this.uiManager?.notifyCycleComplete(cpuState.cycle, cpuState.stats);

            // Update display with CPU state
            this.updateDisplayWithCPUState(cpuState);

            // Record metrics
            if (this.netlist) {
              this.profiler.recordSimulationStep(
                cpuState.cycle,
                cpuState.stats.gateEvaluations,
                cpuState.stats.settlingIterations,
                cpuState.stats.simulationTimeMs,
                this.netlist.getGateCount()
              );
            }
          }
        }
      } else {
        // Standard gate-level simulation
        for (let i = 0; i < cyclesToRun; i++) {
          const stats = await this.simulation.step();
          this.cycleCount = stats.cycle;
          lastStats = stats;

          // Only update UI on last cycle of this batch
          if (i === cyclesToRun - 1) {
            this.uiManager?.notifyCycleComplete(stats.cycle, stats);

            // Record metrics
            if (this.netlist) {
              this.profiler.recordSimulationStep(
                stats.cycle,
                stats.gateEvaluations,
                stats.settlingIterations,
                stats.simulationTimeMs,
                this.netlist.getGateCount()
              );
            }
          }
        }
      }

      await this.updateVisualization();
    } catch (error) {
      console.error('Continuous simulation error:', error);
      this.setSimulationMode('paused');
    }
  }

  /**
   * Update display with current CPU state.
   */
  private updateDisplayWithCPUState(cpuState: import('./cpu/CPUSimulationLoop').CPUState): void {
    const textMode = this.displayController.getTextMode();
    if (!textMode) return;

    // Update status line at row 28 (near bottom)
    const cycleStr = cpuState.cycle.toString().padStart(10, ' ');
    const pc0Str = cpuState.pc[0]?.toString(16).toUpperCase().padStart(16, '0') ?? '0000000000000000';
    const ipc0Str = cpuState.ipc[0]?.toFixed(2).padStart(5, ' ') ?? ' 0.00';

    textMode.writeString(2, 28, `Cycle: ${cycleStr}  PC: 0x${pc0Str}  IPC: ${ipc0Str}`, 15, 0);

    // Show halted status
    if (cpuState.halted) {
      textMode.writeString(60, 28, 'HALTED', 12, 0);
    } else {
      textMode.writeString(60, 28, 'RUNNING', 10, 0);
    }
  }

  private showError(message: string): void {
    const errorDisplay = document.getElementById('error-display');
    if (errorDisplay) {
      errorDisplay.style.display = 'block';
      const paragraph = errorDisplay.querySelector('p');
      if (paragraph) {
        paragraph.textContent = message;
      }
    }
  }

  // Public methods for testing/demo

  async setInputs(a: bigint, b: bigint, cin: boolean): Promise<{ sum: bigint; cout: boolean }> {
    if (!this.simulation) {
      throw new Error('Simulation not initialized');
    }

    const result = await this.simulation.simulateAdder(a, b, cin);
    await this.updateVisualization();

    return result;
  }

  getStats() {
    return {
      simulation: this.simulation?.getLastStats(),
      render: this.renderManager?.getStats(),
      cycleCount: this.cycleCount,
      simulationMode: this.simulationMode,
      currentCircuitId: this.currentCircuitId,
      loading: this.profiler.getLoadingMetrics(),
    };
  }

  getUIManager(): UIManager | null {
    return this.uiManager;
  }

  getCurrentCircuitId(): string {
    return this.currentCircuitId;
  }

  async switchCircuit(circuitId: string): Promise<void> {
    await this.loadCircuit(circuitId);
  }

  getProfiler(): PerformanceProfiler {
    return this.profiler;
  }

  /**
   * Get the memory simulator for CPU execution.
   */
  getMemory(): MemorySimulator {
    return this.memory;
  }

  /**
   * Get the display controller.
   */
  getDisplayController(): DisplayController {
    return this.displayController;
  }

  /**
   * Get the 3D monitor mesh.
   */
  getMonitorMesh(): MonitorMesh | null {
    return this.monitorMesh;
  }

  /**
   * Get the CPU simulation loop (if initialized).
   */
  getCPULoop(): CPUSimulationLoop | null {
    return this.cpuLoop;
  }

  /**
   * Initialize CPU simulation loop for a loaded circuit.
   * Call this after loading a CPU circuit to enable instruction execution.
   */
  async initializeCPULoop(entryPoint: bigint = 0x8000_0000n, threadMask: number = 0b01): Promise<void> {
    if (!this.simulation) {
      throw new Error('Gate simulation must be initialized first');
    }

    this.cpuLoop = await createCPULoop(
      this.simulation,
      this.memory,
      entryPoint,
      threadMask
    );

    this.isCPUCircuit = true;
    console.log('CPU simulation loop initialized');
  }

  /**
   * Get the program loader.
   */
  getProgramLoader(): ProgramLoader {
    return this.programLoader;
  }

  /**
   * Check if current circuit is a CPU circuit.
   */
  isCPU(): boolean {
    return this.isCPUCircuit;
  }

  /**
   * Write text to the display (helper method).
   */
  writeToDisplay(text: string, col?: number, row?: number): void {
    const textMode = this.displayController.getTextMode();
    if (!textMode) return;

    if (col !== undefined && row !== undefined) {
      textMode.writeString(col, row, text, 7, 0);
    } else {
      textMode.print(text);
    }
  }

  /**
   * Clear the display.
   */
  clearDisplay(): void {
    this.displayController.clearDisplay();
  }
}

// Global application instance
const app = new Application();

// Initialize on DOM ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => app.initialize());
} else {
  app.initialize();
}

// Expose for debugging
(window as unknown as { app: Application }).app = app;
