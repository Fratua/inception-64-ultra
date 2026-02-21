// ABOUTME: Inspector panel displaying selected gate details.
// ABOUTME: Shows gate name, type, inputs, outputs, and fanout information.

import { EventBus } from '../core/EventBus';
import {
  GateDefinition,
  GateType,
  GATE_TYPE_NAMES,
  SignalState,
} from '../../core/simulation/GateTypes';
import { Netlist } from '../../core/simulation/Netlist';

export class InspectorPanel {
  private eventBus: EventBus;
  private netlist: Netlist;
  private container: HTMLElement | null;

  private selectedGate: GateDefinition | null = null;
  private currentStates: Uint32Array | null = null;
  private disposed: boolean = false;

  constructor(eventBus: EventBus, netlist: Netlist) {
    this.eventBus = eventBus;
    this.netlist = netlist;
    this.container = document.getElementById('inspector-content');

    this.subscribeToEvents();
  }

  private subscribeToEvents(): void {
    this.eventBus.on('selection:gateSelected', this.handleGateSelected);
    this.eventBus.on('simulation:stateUpdate', this.handleStateUpdate);
  }

  private handleGateSelected = (data: { gate: GateDefinition | null }): void => {
    this.selectedGate = data.gate;
    this.render();
  };

  private handleStateUpdate = (data: { states: Uint32Array }): void => {
    this.currentStates = data.states;
    if (this.selectedGate) {
      this.render();
    }
  };

  private render(): void {
    if (this.disposed || !this.container) return;

    if (!this.selectedGate) {
      this.container.innerHTML = `
        <div class="empty-state">
          <div class="icon">📍</div>
          <div class="message">Click a gate to inspect</div>
        </div>
      `;
      return;
    }

    const gate = this.selectedGate;
    const fanout = this.netlist.getFanout(gate.id);
    const outputState = this.getSignalState(gate.id);

    this.container.innerHTML = `
      <div class="inspector-section">
        <div class="inspector-section-title">Identity</div>
        <div class="inspector-row">
          <span class="inspector-label">Name</span>
          <span class="inspector-value">${this.escapeHtml(gate.name)}</span>
        </div>
        <div class="inspector-row">
          <span class="inspector-label">Type</span>
          <span class="inspector-value">${GATE_TYPE_NAMES[gate.type] ?? 'UNKNOWN'}</span>
        </div>
        <div class="inspector-row">
          <span class="inspector-label">ID</span>
          <span class="inspector-value">${gate.id}</span>
        </div>
        <div class="inspector-row">
          <span class="inspector-label">Wave Level</span>
          <span class="inspector-value">${gate.waveLevel}</span>
        </div>
      </div>

      <div class="inspector-section">
        <div class="inspector-section-title">Output</div>
        <div class="inspector-row">
          <span class="inspector-label">Value</span>
          <span class="inspector-value ${this.getSignalClass(outputState)}">${this.formatSignalState(outputState)}</span>
        </div>
      </div>

      ${gate.inputs.length > 0 ? this.renderInputs(gate) : ''}

      <div class="inspector-section">
        <div class="inspector-section-title">Fanout (${fanout.length})</div>
        ${this.renderFanout(fanout)}
      </div>
    `;
  }

  private renderInputs(gate: GateDefinition): string {
    const inputsList = gate.inputs.map((inputId, index) => {
      const inputGate = this.netlist.getGateById(inputId);
      const state = this.getSignalState(inputId);
      const name = inputGate?.name ?? `Gate ${inputId}`;

      return `
        <div class="signal-item">
          <span class="signal-name">[${index}] ${this.truncateName(name)}</span>
          <div class="signal-state ${this.getSignalClass(state).replace('signal-', '')}" title="${this.formatSignalState(state)}"></div>
        </div>
      `;
    }).join('');

    return `
      <div class="inspector-section">
        <div class="inspector-section-title">Inputs (${gate.inputs.length})</div>
        <div class="signal-list">
          ${inputsList}
        </div>
      </div>
    `;
  }

  private renderFanout(fanout: number[]): string {
    if (fanout.length === 0) {
      return '<div class="inspector-row"><span class="inspector-value" style="color: var(--text-muted);">No fanout</span></div>';
    }

    const maxDisplay = 10;
    const displayFanout = fanout.slice(0, maxDisplay);
    const remaining = fanout.length - maxDisplay;

    const fanoutList = displayFanout.map((gateId) => {
      const gate = this.netlist.getGateById(gateId);
      const name = gate?.name ?? `Gate ${gateId}`;
      return `
        <div class="signal-item">
          <span class="signal-name">${this.truncateName(name)}</span>
        </div>
      `;
    }).join('');

    const moreText = remaining > 0
      ? `<div class="inspector-row"><span class="inspector-value" style="color: var(--text-muted);">... and ${remaining} more</span></div>`
      : '';

    return `
      <div class="signal-list">
        ${fanoutList}
      </div>
      ${moreText}
    `;
  }

  private getSignalState(gateId: number): SignalState {
    if (this.currentStates && gateId < this.currentStates.length) {
      return this.currentStates[gateId] as SignalState;
    }
    return SignalState.UNKNOWN;
  }

  private getSignalClass(state: SignalState): string {
    switch (state) {
      case SignalState.LOW:
        return 'signal-low';
      case SignalState.HIGH:
        return 'signal-high';
      case SignalState.HIGH_Z:
        return 'signal-highz';
      default:
        return 'signal-unknown';
    }
  }

  private formatSignalState(state: SignalState): string {
    switch (state) {
      case SignalState.LOW:
        return '0 (LOW)';
      case SignalState.HIGH:
        return '1 (HIGH)';
      case SignalState.HIGH_Z:
        return 'Z (HIGH-Z)';
      default:
        return 'X (UNKNOWN)';
    }
  }

  private truncateName(name: string, maxLength: number = 30): string {
    if (name.length <= maxLength) return name;
    return '...' + name.slice(-(maxLength - 3));
  }

  private escapeHtml(text: string): string {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  updateStates(states: Uint32Array): void {
    this.currentStates = states;
    if (this.selectedGate) {
      this.render();
    }
  }

  dispose(): void {
    this.disposed = true;
    this.eventBus.off('selection:gateSelected', this.handleGateSelected);
    this.eventBus.off('simulation:stateUpdate', this.handleStateUpdate);
  }
}
