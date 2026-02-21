// ABOUTME: Circuit selector dropdown for choosing which circuit to simulate.
// ABOUTME: Shows available circuits with gate counts and triggers circuit reloads.

import { EventBus } from '../core/EventBus';
import {
  CIRCUIT_CATALOG,
  CircuitMetadata,
  CircuitCategory,
  CATEGORY_NAMES,
  DEFAULT_CIRCUIT_ID,
  getCircuitById,
} from '../../assets/circuits/catalog';

/**
 * Circuit selector UI component.
 */
export class CircuitSelector {
  private eventBus: EventBus;
  private container: HTMLElement | null = null;
  private select: HTMLSelectElement | null = null;
  private loadingIndicator: HTMLElement | null = null;
  private gateCountLabel: HTMLElement | null = null;
  private currentCircuitId: string = DEFAULT_CIRCUIT_ID;
  private isLoading: boolean = false;

  constructor(eventBus: EventBus) {
    this.eventBus = eventBus;
    this.init();
  }

  private init(): void {
    this.container = document.getElementById('circuit-selector-container');
    if (!this.container) {
      console.warn('CircuitSelector: container not found');
      return;
    }

    this.createUI();
    this.setupEventListeners();
  }

  private createUI(): void {
    if (!this.container) return;

    // Create label
    const label = document.createElement('span');
    label.className = 'toolbar-label';
    label.textContent = 'Circuit:';
    this.container.appendChild(label);

    // Create select dropdown
    this.select = document.createElement('select');
    this.select.className = 'circuit-select';
    this.select.id = 'circuit-select';

    // Group circuits by category
    const categories = this.groupByCategory();
    for (const [category, circuits] of categories) {
      const optgroup = document.createElement('optgroup');
      optgroup.label = CATEGORY_NAMES[category];

      for (const circuit of circuits) {
        const option = document.createElement('option');
        option.value = circuit.id;
        option.textContent = `${circuit.name} (${this.formatGateCount(circuit.estimatedGates)})`;
        option.title = circuit.description;

        if (circuit.id === DEFAULT_CIRCUIT_ID) {
          option.selected = true;
        }

        optgroup.appendChild(option);
      }

      this.select.appendChild(optgroup);
    }

    this.container.appendChild(this.select);

    // Create gate count label
    this.gateCountLabel = document.createElement('span');
    this.gateCountLabel.className = 'gate-count-label';
    this.gateCountLabel.id = 'gate-count-label';
    const defaultCircuit = getCircuitById(DEFAULT_CIRCUIT_ID);
    if (defaultCircuit) {
      this.gateCountLabel.textContent = `~${this.formatGateCount(defaultCircuit.estimatedGates)} gates`;
    }
    this.container.appendChild(this.gateCountLabel);

    // Create loading indicator (hidden by default)
    this.loadingIndicator = document.createElement('span');
    this.loadingIndicator.className = 'loading-indicator';
    this.loadingIndicator.id = 'circuit-loading';
    this.loadingIndicator.textContent = 'Loading...';
    this.loadingIndicator.style.display = 'none';
    this.container.appendChild(this.loadingIndicator);
  }

  private groupByCategory(): Map<CircuitCategory, CircuitMetadata[]> {
    const groups = new Map<CircuitCategory, CircuitMetadata[]>();

    // Define category order
    const categoryOrder: CircuitCategory[] = [
      'arithmetic',
      'memory',
      'execution',
      'pipeline',
      'ooo',
      'branch',
      'cache',
      'smt',
      'full',
    ];

    // Initialize groups
    for (const category of categoryOrder) {
      groups.set(category, []);
    }

    // Sort circuits into groups
    for (const circuit of CIRCUIT_CATALOG) {
      const group = groups.get(circuit.category);
      if (group) {
        group.push(circuit);
      }
    }

    // Remove empty groups
    for (const [category, circuits] of groups) {
      if (circuits.length === 0) {
        groups.delete(category);
      }
    }

    return groups;
  }

  private formatGateCount(count: number): string {
    if (count >= 1_000_000) {
      return `${(count / 1_000_000).toFixed(1)}M`;
    } else if (count >= 1000) {
      return `${(count / 1000).toFixed(1)}K`;
    }
    return count.toString();
  }

  private setupEventListeners(): void {
    if (!this.select) return;

    this.select.addEventListener('change', () => {
      const circuitId = this.select?.value;
      if (circuitId && circuitId !== this.currentCircuitId) {
        this.loadCircuit(circuitId);
      }
    });

    // Listen for circuit load complete events
    this.eventBus.on('circuit:loaded', (data: { circuitId: string; gateCount: number }) => {
      this.setLoading(false);
      this.currentCircuitId = data.circuitId;
      if (this.gateCountLabel) {
        this.gateCountLabel.textContent = `${data.gateCount.toLocaleString()} gates`;
      }
    });

    // Listen for circuit load errors
    this.eventBus.on('circuit:loadError', (data: { circuitId: string; error: string }) => {
      this.setLoading(false);
      console.error(`Failed to load circuit ${data.circuitId}: ${data.error}`);

      // Revert selection
      if (this.select) {
        this.select.value = this.currentCircuitId;
      }
    });
  }

  private loadCircuit(circuitId: string): void {
    const circuit = getCircuitById(circuitId);
    if (!circuit) {
      console.error(`Circuit not found: ${circuitId}`);
      return;
    }

    this.setLoading(true);

    // Update estimated gate count while loading
    if (this.gateCountLabel) {
      this.gateCountLabel.textContent = `~${this.formatGateCount(circuit.estimatedGates)} gates`;
    }

    // Emit event for application to handle
    this.eventBus.emit('circuit:loadRequested', {
      circuitId: circuit.id,
      path: circuit.path,
      topModule: circuit.topModule,
      dependencies: circuit.dependencies,
    });
  }

  private setLoading(loading: boolean): void {
    this.isLoading = loading;

    if (this.select) {
      this.select.disabled = loading;
    }

    if (this.loadingIndicator) {
      this.loadingIndicator.style.display = loading ? 'inline' : 'none';
    }

    if (this.gateCountLabel) {
      this.gateCountLabel.style.display = loading ? 'none' : 'inline';
    }
  }

  /**
   * Get currently selected circuit ID.
   */
  getCurrentCircuitId(): string {
    return this.currentCircuitId;
  }

  /**
   * Programmatically select a circuit.
   */
  selectCircuit(circuitId: string): void {
    if (this.select && circuitId !== this.currentCircuitId) {
      this.select.value = circuitId;
      this.loadCircuit(circuitId);
    }
  }

  /**
   * Update the gate count display with actual value after loading.
   */
  updateGateCount(count: number): void {
    if (this.gateCountLabel) {
      this.gateCountLabel.textContent = `${count.toLocaleString()} gates`;
    }
  }

  dispose(): void {
    // Nothing to clean up
  }
}
