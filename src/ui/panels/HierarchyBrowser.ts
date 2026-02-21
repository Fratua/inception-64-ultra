// ABOUTME: Hierarchical tree view for navigating circuit structure.
// ABOUTME: Displays module hierarchy with collapsible nodes and navigation.

import { EventBus } from '../core/EventBus';
import { GateDefinition, GateType, GATE_TYPE_NAMES } from '../../core/simulation/GateTypes';
import { Netlist } from '../../core/simulation/Netlist';

interface HierarchyNode {
  name: string;
  path: string;
  children: Map<string, HierarchyNode>;
  gates: GateDefinition[];
  isExpanded: boolean;
}

export class HierarchyBrowser {
  private eventBus: EventBus;
  private netlist: Netlist;
  private container: HTMLElement | null;

  private root: HierarchyNode;
  private expandedPaths: Set<string> = new Set();
  private selectedPath: string | null = null;
  private disposed: boolean = false;

  constructor(eventBus: EventBus, netlist: Netlist) {
    this.eventBus = eventBus;
    this.netlist = netlist;
    this.container = document.getElementById('hierarchy-tree');

    this.root = this.buildHierarchy();
    this.subscribeToEvents();

    // Expand root by default
    this.expandedPaths.add(this.root.path);
    this.render();
  }

  private buildHierarchy(): HierarchyNode {
    const root: HierarchyNode = {
      name: 'ripple_adder_64',
      path: 'ripple_adder_64',
      children: new Map(),
      gates: [],
      isExpanded: true,
    };

    // Build hierarchy from gate names
    for (const gate of this.netlist.gates) {
      const parts = gate.name.split('.');
      let current = root;

      // Navigate/create path to parent
      for (let i = 0; i < parts.length - 1; i++) {
        const part = parts[i]!;
        if (!current.children.has(part)) {
          const newPath = i === 0 ? part : `${current.path}.${part}`;
          current.children.set(part, {
            name: part,
            path: newPath,
            children: new Map(),
            gates: [],
            isExpanded: false,
          });
        }
        current = current.children.get(part)!;
      }

      // Add gate to current node
      current.gates.push(gate);
    }

    return root;
  }

  private subscribeToEvents(): void {
    this.eventBus.on('selection:gateSelected', this.handleGateSelected);
  }

  private handleGateSelected = (data: { gate: GateDefinition | null }): void => {
    if (data.gate) {
      // Find and select the path containing this gate
      const parts = data.gate.name.split('.');
      if (parts.length > 1) {
        parts.pop(); // Remove the gate name itself
        const path = parts.join('.');
        this.selectedPath = path;

        // Expand all parent paths
        let currentPath = '';
        for (const part of parts) {
          currentPath = currentPath ? `${currentPath}.${part}` : part;
          this.expandedPaths.add(currentPath);
        }

        this.render();
      }
    }
  };

  private render(): void {
    if (this.disposed || !this.container) return;

    this.container.innerHTML = this.renderNode(this.root, 0);
    this.bindTreeEvents();
  }

  private renderNode(node: HierarchyNode, depth: number): string {
    const isExpanded = this.expandedPaths.has(node.path);
    const isSelected = this.selectedPath === node.path;
    const hasChildren = node.children.size > 0 || node.gates.length > 0;
    const indent = depth * 16;

    const expandIcon = hasChildren
      ? `<span class="expand-icon"><svg viewBox="0 0 10 10"><path d="M3 1l4 4-4 4"/></svg></span>`
      : `<span class="expand-icon"></span>`;

    const nodeIcon = this.getNodeIcon(node);
    const childCount = node.children.size + node.gates.length;
    const countBadge = childCount > 0 ? `<span class="count">(${childCount})</span>` : '';

    let html = `
      <div class="tree-item ${isExpanded ? 'expanded' : ''} ${isSelected ? 'selected' : ''}"
           data-path="${this.escapeAttr(node.path)}"
           data-type="node"
           style="padding-left: ${indent}px">
        ${expandIcon}
        <span class="icon">${nodeIcon}</span>
        <span class="label">${this.escapeHtml(node.name)}</span>
        ${countBadge}
      </div>
    `;

    // Render children if expanded
    if (isExpanded && hasChildren) {
      html += '<div class="tree-children">';

      // Render child nodes first
      const sortedChildren = Array.from(node.children.values()).sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { numeric: true })
      );
      for (const child of sortedChildren) {
        html += this.renderNode(child, depth + 1);
      }

      // Then render gates
      for (const gate of node.gates) {
        html += this.renderGateItem(gate, depth + 1);
      }

      html += '</div>';
    }

    return html;
  }

  private renderGateItem(gate: GateDefinition, depth: number): string {
    const indent = depth * 16;
    const icon = this.getGateIcon(gate.type);
    const shortName = gate.name.split('.').pop() ?? gate.name;

    return `
      <div class="tree-item"
           data-path="${this.escapeAttr(gate.name)}"
           data-type="gate"
           data-gate-id="${gate.id}"
           style="padding-left: ${indent}px">
        <span class="expand-icon"></span>
        <span class="icon">${icon}</span>
        <span class="label">${this.escapeHtml(shortName)}</span>
      </div>
    `;
  }

  private getNodeIcon(node: HierarchyNode): string {
    // Determine icon based on name pattern
    if (node.name.startsWith('fa')) {
      return '📦'; // Full adder module
    }
    return '📁'; // Generic module
  }

  private getGateIcon(type: GateType): string {
    switch (type) {
      case GateType.INPUT:
        return '▶️';
      case GateType.OUTPUT:
        return '◀️';
      case GateType.AND:
        return '∧';
      case GateType.OR:
        return '∨';
      case GateType.XOR:
        return '⊕';
      case GateType.NOT:
        return '¬';
      case GateType.NAND:
        return '⊼';
      case GateType.NOR:
        return '⊽';
      case GateType.BUF:
        return '▷';
      default:
        return '◆';
    }
  }

  private bindTreeEvents(): void {
    if (!this.container) return;

    const items = this.container.querySelectorAll('.tree-item');
    items.forEach((item) => {
      item.addEventListener('click', this.handleItemClick);
      item.addEventListener('dblclick', this.handleItemDoubleClick);
    });
  }

  private handleItemClick = (event: Event): void => {
    const target = event.currentTarget as HTMLElement;
    const path = target.dataset.path;
    const type = target.dataset.type;

    if (!path) return;

    if (type === 'node') {
      // Toggle expansion
      if (this.expandedPaths.has(path)) {
        this.expandedPaths.delete(path);
        this.eventBus.emit('hierarchy:nodeCollapsed', { path });
      } else {
        this.expandedPaths.add(path);
        this.eventBus.emit('hierarchy:nodeExpanded', { path });
      }
      this.render();
    } else if (type === 'gate') {
      // Select the gate
      const gateId = parseInt(target.dataset.gateId ?? '0', 10);
      const gate = this.netlist.getGateById(gateId);
      if (gate) {
        this.eventBus.emit('selection:gateSelected', { gate });
      }
    }
  };

  private handleItemDoubleClick = (event: Event): void => {
    const target = event.currentTarget as HTMLElement;
    const path = target.dataset.path;
    const type = target.dataset.type;

    if (!path) return;

    // Request camera focus on this node/gate
    if (type === 'node') {
      const gateIds = this.collectGateIds(path);
      this.eventBus.emit('hierarchy:focusRequested', { gateIds });
    } else if (type === 'gate') {
      const gateId = parseInt(target.dataset.gateId ?? '0', 10);
      this.eventBus.emit('hierarchy:focusRequested', { gateIds: [gateId] });
    }
  };

  private collectGateIds(path: string): number[] {
    const ids: number[] = [];
    const collect = (node: HierarchyNode): void => {
      for (const gate of node.gates) {
        ids.push(gate.id);
      }
      for (const child of node.children.values()) {
        collect(child);
      }
    };

    const node = this.findNode(path);
    if (node) {
      collect(node);
    }
    return ids;
  }

  private findNode(path: string): HierarchyNode | null {
    const parts = path.split('.');
    let current: HierarchyNode | null = this.root;

    // Handle root path
    if (parts[0] === this.root.name) {
      parts.shift();
    }

    for (const part of parts) {
      if (!current) return null;
      current = current.children.get(part) ?? null;
    }

    return current;
  }

  private escapeHtml(text: string): string {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  private escapeAttr(text: string): string {
    return text.replace(/"/g, '&quot;');
  }

  expandAll(): void {
    const expand = (node: HierarchyNode): void => {
      this.expandedPaths.add(node.path);
      for (const child of node.children.values()) {
        expand(child);
      }
    };
    expand(this.root);
    this.render();
  }

  collapseAll(): void {
    this.expandedPaths.clear();
    this.expandedPaths.add(this.root.path); // Keep root expanded
    this.render();
  }

  dispose(): void {
    this.disposed = true;
    this.eventBus.off('selection:gateSelected', this.handleGateSelected);
  }
}
