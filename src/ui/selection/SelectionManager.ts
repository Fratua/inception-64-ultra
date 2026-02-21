// ABOUTME: Manages gate selection via Three.js raycasting.
// ABOUTME: Handles click and hover interactions for gate picking.

import * as THREE from 'three/webgpu';
import { EventBus } from '../core/EventBus';
import { GateDefinition } from '../../core/simulation/GateTypes';
import { GateRenderer } from '../../visualization/rendering/GateRenderer';

export interface SelectionState {
  selectedGate: GateDefinition | null;
  hoveredGate: GateDefinition | null;
  watchlist: Set<number>;
}

export class SelectionManager {
  private eventBus: EventBus;
  private gateRenderer: GateRenderer;
  private camera: THREE.PerspectiveCamera;
  private domElement: HTMLElement;

  private raycaster: THREE.Raycaster;
  private mouse: THREE.Vector2;

  private state: SelectionState = {
    selectedGate: null,
    hoveredGate: null,
    watchlist: new Set(),
  };

  private disposed: boolean = false;

  constructor(
    eventBus: EventBus,
    gateRenderer: GateRenderer,
    camera: THREE.PerspectiveCamera,
    domElement: HTMLElement
  ) {
    this.eventBus = eventBus;
    this.gateRenderer = gateRenderer;
    this.camera = camera;
    this.domElement = domElement;

    this.raycaster = new THREE.Raycaster();
    this.mouse = new THREE.Vector2();

    this.bindEvents();
    this.subscribeToEvents();
  }

  private bindEvents(): void {
    this.domElement.addEventListener('click', this.handleClick);
    this.domElement.addEventListener('mousemove', this.handleMouseMove);
    this.domElement.addEventListener('contextmenu', this.handleContextMenu);
  }

  private subscribeToEvents(): void {
    this.eventBus.on('selection:clearSelection', this.handleClearSelection);
    this.eventBus.on('selection:watchlistAdd', this.handleWatchlistAdd);
    this.eventBus.on('selection:watchlistRemove', this.handleWatchlistRemove);
  }

  private handleClick = (event: MouseEvent): void => {
    if (this.disposed) return;

    // Only handle left click (button 0)
    if (event.button !== 0) return;

    // Don't process if clicking on UI elements
    if ((event.target as HTMLElement).closest('#sidebar, #toolbar, #bottom-panel')) {
      return;
    }

    this.updateMouse(event);
    const gate = this.pickGate();

    if (gate !== this.state.selectedGate) {
      this.state.selectedGate = gate;
      this.eventBus.emit('selection:gateSelected', { gate });
    }
  };

  private handleMouseMove = (event: MouseEvent): void => {
    if (this.disposed) return;

    // Don't process if over UI elements
    if ((event.target as HTMLElement).closest('#sidebar, #toolbar, #bottom-panel')) {
      if (this.state.hoveredGate !== null) {
        this.state.hoveredGate = null;
        this.eventBus.emit('selection:gateHovered', { gate: null });
      }
      return;
    }

    this.updateMouse(event);
    const gate = this.pickGate();

    if (gate !== this.state.hoveredGate) {
      this.state.hoveredGate = gate;
      this.eventBus.emit('selection:gateHovered', { gate });
    }
  };

  private handleContextMenu = (event: MouseEvent): void => {
    if (this.disposed) return;

    // Don't process if clicking on UI elements
    if ((event.target as HTMLElement).closest('#sidebar, #toolbar, #bottom-panel')) {
      return;
    }

    event.preventDefault();

    this.updateMouse(event);
    const gate = this.pickGate();

    // Select the gate under context menu
    if (gate !== this.state.selectedGate) {
      this.state.selectedGate = gate;
      this.eventBus.emit('selection:gateSelected', { gate });
    }

    // Show context menu
    this.eventBus.emit('context:show', {
      x: event.clientX,
      y: event.clientY,
      target: gate,
    });
  };

  private handleClearSelection = (): void => {
    if (this.state.selectedGate !== null) {
      this.state.selectedGate = null;
      this.eventBus.emit('selection:gateSelected', { gate: null });
    }
  };

  private handleWatchlistAdd = (data: { gateId: number }): void => {
    this.state.watchlist.add(data.gateId);
  };

  private handleWatchlistRemove = (data: { gateId: number }): void => {
    this.state.watchlist.delete(data.gateId);
  };

  private updateMouse(event: MouseEvent): void {
    const rect = this.domElement.getBoundingClientRect();
    this.mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  }

  private pickGate(): GateDefinition | null {
    this.raycaster.setFromCamera(this.mouse, this.camera);
    return this.gateRenderer.getGateAtPosition(this.raycaster);
  }

  getState(): SelectionState {
    return { ...this.state };
  }

  getSelectedGate(): GateDefinition | null {
    return this.state.selectedGate;
  }

  getHoveredGate(): GateDefinition | null {
    return this.state.hoveredGate;
  }

  isInWatchlist(gateId: number): boolean {
    return this.state.watchlist.has(gateId);
  }

  clearSelection(): void {
    this.handleClearSelection();
  }

  selectGate(gate: GateDefinition | null): void {
    if (gate !== this.state.selectedGate) {
      this.state.selectedGate = gate;
      this.eventBus.emit('selection:gateSelected', { gate });
    }
  }

  dispose(): void {
    this.disposed = true;

    this.domElement.removeEventListener('click', this.handleClick);
    this.domElement.removeEventListener('mousemove', this.handleMouseMove);
    this.domElement.removeEventListener('contextmenu', this.handleContextMenu);

    this.eventBus.off('selection:clearSelection', this.handleClearSelection);
    this.eventBus.off('selection:watchlistAdd', this.handleWatchlistAdd);
    this.eventBus.off('selection:watchlistRemove', this.handleWatchlistRemove);
  }
}
