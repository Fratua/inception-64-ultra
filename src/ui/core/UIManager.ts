// ABOUTME: Main UI orchestration class that coordinates all UI components.
// ABOUTME: Manages simulation controls, selection, panels, and keyboard shortcuts.

import * as THREE from 'three/webgpu';
import { EventBus, SimulationMode, getEventBus } from './EventBus';
import { SimulationToolbar } from '../controls/SimulationToolbar';
import { SpeedSlider } from '../controls/SpeedSlider';
import { CircuitSelector } from '../controls/CircuitSelector';
import { SelectionManager } from '../selection/SelectionManager';
import { InspectorPanel } from '../panels/InspectorPanel';
import { HierarchyBrowser } from '../panels/HierarchyBrowser';
import { PerformancePanel } from '../panels/PerformancePanel';
import { ContextMenu } from '../panels/ContextMenu';
import { WaveformPanel } from '../panels/WaveformPanel';
import { GateRenderer } from '../../visualization/rendering/GateRenderer';
import { CameraController } from '../../visualization/camera/CameraController';
import { Netlist } from '../../core/simulation/Netlist';
import { GateDefinition } from '../../core/simulation/GateTypes';

export interface UIManagerConfig {
  gateRenderer: GateRenderer;
  cameraController: CameraController;
  camera: THREE.PerspectiveCamera;
  canvas: HTMLElement;
  netlist: Netlist;
}

export class UIManager {
  private eventBus: EventBus;
  private config: UIManagerConfig;

  private toolbar: SimulationToolbar | null = null;
  private speedSlider: SpeedSlider | null = null;
  private circuitSelector: CircuitSelector | null = null;
  private selectionManager: SelectionManager | null = null;
  private inspectorPanel: InspectorPanel | null = null;
  private hierarchyBrowser: HierarchyBrowser | null = null;
  private performancePanel: PerformancePanel | null = null;
  private contextMenu: ContextMenu | null = null;
  private waveformPanel: WaveformPanel | null = null;

  private disposed: boolean = false;

  constructor(config: UIManagerConfig) {
    this.eventBus = getEventBus();
    this.config = config;
  }

  init(): void {
    // Create toolbar controls
    this.toolbar = new SimulationToolbar(this.eventBus);
    this.speedSlider = new SpeedSlider(this.eventBus);
    this.circuitSelector = new CircuitSelector(this.eventBus);

    // Create selection manager
    this.selectionManager = new SelectionManager(
      this.eventBus,
      this.config.gateRenderer,
      this.config.camera,
      this.config.canvas
    );

    // Create panels
    this.inspectorPanel = new InspectorPanel(this.eventBus, this.config.netlist);
    this.hierarchyBrowser = new HierarchyBrowser(this.eventBus, this.config.netlist);
    this.performancePanel = new PerformancePanel(this.eventBus, this.config.netlist);
    this.contextMenu = new ContextMenu(this.eventBus);
    this.waveformPanel = new WaveformPanel(this.eventBus, this.config.netlist);

    // Set up keyboard shortcuts
    this.setupKeyboardShortcuts();

    // Set up hierarchy focus
    this.setupHierarchyFocus();

    // Set up panel collapse toggles
    this.setupPanelToggles();

    // Set up selection highlighting
    this.setupSelectionHighlighting();

    // Set up context menu actions
    this.setupContextActions();
  }

  private setupContextActions(): void {
    this.eventBus.on('context:action', (data: { action: string; target: GateDefinition | null }) => {
      if (!data.target) return;

      switch (data.action) {
        case 'trace-back':
          this.handleTraceBack(data.target);
          break;
        case 'trace-forward':
          this.handleTraceForward(data.target);
          break;
      }
    });
  }

  private handleTraceBack(gate: GateDefinition): void {
    // Get full input cone using Netlist method
    const inputCone = this.config.netlist.getInputCone(gate.id, 10);
    const gateIds = Array.from(inputCone);

    if (gateIds.length > 0) {
      this.eventBus.emit('hierarchy:focusRequested', { gateIds });
    }
  }

  private handleTraceForward(gate: GateDefinition): void {
    // Get full output cone using Netlist method
    const outputCone = this.config.netlist.getOutputCone(gate.id, 10);
    const gateIds = Array.from(outputCone);

    if (gateIds.length > 0) {
      this.eventBus.emit('hierarchy:focusRequested', { gateIds });
    }
  }

  private setupSelectionHighlighting(): void {
    this.eventBus.on('selection:gateSelected', (data: { gate: GateDefinition | null }) => {
      const gateId = data.gate?.id ?? null;
      this.config.gateRenderer.setSelectedGate(gateId);
    });

    this.eventBus.on('selection:gateHovered', (data: { gate: GateDefinition | null }) => {
      const gateId = data.gate?.id ?? null;
      this.config.gateRenderer.setHoveredGate(gateId);
    });
  }

  private setupKeyboardShortcuts(): void {
    document.addEventListener('keydown', this.handleKeyDown);
  }

  private handleKeyDown = (event: KeyboardEvent): void => {
    if (this.disposed) return;

    // Ignore if typing in an input
    if (
      event.target instanceof HTMLInputElement ||
      event.target instanceof HTMLTextAreaElement
    ) {
      return;
    }

    switch (event.key) {
      case ' ': // Space - Play/Pause or Step
        event.preventDefault();
        if (this.toolbar?.getMode() === 'running') {
          this.eventBus.emit('simulation:pause');
        } else {
          this.eventBus.emit('simulation:step');
        }
        break;

      case 'r':
      case 'R':
        if (!event.ctrlKey && !event.metaKey) {
          event.preventDefault();
          this.eventBus.emit('simulation:reset');
        }
        break;

      case 'Escape':
        event.preventDefault();
        this.eventBus.emit('selection:clearSelection');
        this.eventBus.emit('context:hide');
        break;

      case 'p':
      case 'P':
        if (!event.ctrlKey && !event.metaKey) {
          event.preventDefault();
          if (this.toolbar?.getMode() === 'running') {
            this.eventBus.emit('simulation:pause');
          } else {
            this.eventBus.emit('simulation:play');
          }
        }
        break;

      case 's':
      case 'S':
        if (!event.ctrlKey && !event.metaKey) {
          event.preventDefault();
          this.eventBus.emit('simulation:step');
        }
        break;
    }
  };

  private setupHierarchyFocus(): void {
    this.eventBus.on('hierarchy:focusRequested', (data: { gateIds: number[] }) => {
      if (data.gateIds.length === 0) return;

      // Calculate bounding box of requested gates
      const layout = this.config.gateRenderer.getLayout();
      const bounds = new THREE.Box3();

      for (const gateId of data.gateIds) {
        const position = layout.positions.get(gateId);
        if (position) {
          bounds.expandByPoint(position);
        }
      }

      if (!bounds.isEmpty()) {
        bounds.expandByScalar(2); // Add padding
        this.config.cameraController.focusOnBounds(bounds);
      }
    });
  }

  private setupPanelToggles(): void {
    // Set up collapse toggles for sidebar sections
    const sections = document.querySelectorAll('.sidebar-section');
    sections.forEach((section) => {
      const header = section.querySelector('.panel-header');
      const collapseBtn = header?.querySelector('.collapse-btn');

      if (header && collapseBtn) {
        header.addEventListener('click', () => {
          section.classList.toggle('collapsed');
          collapseBtn.classList.toggle('collapsed');
          collapseBtn.textContent = section.classList.contains('collapsed') ? '▶' : '▼';
        });
      }
    });
  }

  /**
   * Called each frame to update performance stats.
   */
  tick(): void {
    if (this.disposed) return;
    this.performancePanel?.tick();
  }

  /**
   * Update visualization state (for inspector panel and waveform).
   */
  updateStates(states: Uint32Array, cycle?: number): void {
    if (this.disposed) return;
    this.eventBus.emit('simulation:stateUpdate', { states, cycle });
  }

  /**
   * Emit simulation cycle complete event.
   */
  notifyCycleComplete(cycle: number, stats: { gateEvaluations: number; settlingIterations: number; simulationTimeMs: number }): void {
    if (this.disposed) return;
    this.eventBus.emit('simulation:cycleComplete', { cycle, stats });
  }

  /**
   * Emit simulation mode change event.
   */
  notifyModeChange(mode: SimulationMode): void {
    if (this.disposed) return;
    this.eventBus.emit('simulation:modeChange', { mode });
  }

  getEventBus(): EventBus {
    return this.eventBus;
  }

  getSelectionManager(): SelectionManager | null {
    return this.selectionManager;
  }

  getSpeedSlider(): SpeedSlider | null {
    return this.speedSlider;
  }

  dispose(): void {
    this.disposed = true;

    document.removeEventListener('keydown', this.handleKeyDown);

    this.toolbar?.dispose();
    this.speedSlider?.dispose();
    this.circuitSelector?.dispose();
    this.selectionManager?.dispose();
    this.inspectorPanel?.dispose();
    this.hierarchyBrowser?.dispose();
    this.performancePanel?.dispose();
    this.contextMenu?.dispose();
    this.waveformPanel?.dispose();
  }

  getCircuitSelector(): CircuitSelector | null {
    return this.circuitSelector;
  }
}
