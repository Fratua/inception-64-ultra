// ABOUTME: Context menu for right-click actions on gates.
// ABOUTME: Provides trace, watchlist, and copy path functionality.

import { EventBus } from '../core/EventBus';
import { GateDefinition } from '../../core/simulation/GateTypes';

export type ContextMenuAction =
  | 'trace-back'
  | 'trace-forward'
  | 'add-watch'
  | 'remove-watch'
  | 'copy-path';

export class ContextMenu {
  private eventBus: EventBus;
  private container: HTMLElement | null;
  private target: GateDefinition | null = null;
  private disposed: boolean = false;

  constructor(eventBus: EventBus) {
    this.eventBus = eventBus;
    this.container = document.getElementById('context-menu');

    this.subscribeToEvents();
    this.bindMenuEvents();
    this.bindGlobalEvents();
  }

  private subscribeToEvents(): void {
    this.eventBus.on('context:show', this.handleShow);
    this.eventBus.on('context:hide', this.handleHide);
  }

  private bindMenuEvents(): void {
    if (!this.container) return;

    const items = this.container.querySelectorAll('.context-menu-item');
    items.forEach((item) => {
      item.addEventListener('click', this.handleItemClick);
    });
  }

  private bindGlobalEvents(): void {
    // Hide menu on click outside
    document.addEventListener('click', this.handleDocumentClick);
    // Hide menu on escape
    document.addEventListener('keydown', this.handleKeyDown);
    // Hide menu on scroll
    document.addEventListener('scroll', this.handleHide, true);
  }

  private handleShow = (data: { x: number; y: number; target: GateDefinition | null }): void => {
    if (this.disposed || !this.container) return;

    this.target = data.target;

    // Position the menu
    const menuWidth = 180;
    const menuHeight = 160;
    const padding = 8;

    let x = data.x;
    let y = data.y;

    // Keep menu within viewport
    if (x + menuWidth > window.innerWidth - padding) {
      x = window.innerWidth - menuWidth - padding;
    }
    if (y + menuHeight > window.innerHeight - padding) {
      y = window.innerHeight - menuHeight - padding;
    }

    this.container.style.left = `${x}px`;
    this.container.style.top = `${y}px`;

    // Update menu items based on target
    this.updateMenuItems();

    // Show menu
    this.container.classList.add('visible');
  };

  private handleHide = (): void => {
    if (this.disposed || !this.container) return;
    this.container.classList.remove('visible');
    this.target = null;
  };

  private handleItemClick = (event: Event): void => {
    event.stopPropagation();

    const item = event.currentTarget as HTMLElement;
    const action = item.dataset.action as ContextMenuAction;

    if (item.classList.contains('disabled')) {
      return;
    }

    this.executeAction(action);
    this.handleHide();
  };

  private handleDocumentClick = (event: Event): void => {
    if (this.disposed || !this.container) return;

    // Don't hide if clicking inside the menu
    if (this.container.contains(event.target as Node)) {
      return;
    }

    // Hide menu
    if (this.container.classList.contains('visible')) {
      this.handleHide();
    }
  };

  private handleKeyDown = (event: KeyboardEvent): void => {
    if (this.disposed) return;

    if (event.key === 'Escape') {
      this.handleHide();
    }
  };

  private updateMenuItems(): void {
    if (!this.container) return;

    const hasTarget = this.target !== null;

    // Enable/disable items based on target
    const items = this.container.querySelectorAll('.context-menu-item');
    items.forEach((item) => {
      const el = item as HTMLElement;
      const action = el.dataset.action;

      if (action === 'trace-back' || action === 'trace-forward' || action === 'add-watch' || action === 'copy-path') {
        if (hasTarget) {
          el.classList.remove('disabled');
        } else {
          el.classList.add('disabled');
        }
      }
    });
  }

  private executeAction(action: ContextMenuAction): void {
    if (!this.target) return;

    this.eventBus.emit('context:action', { action, target: this.target });

    switch (action) {
      case 'trace-back':
        this.traceBack();
        break;
      case 'trace-forward':
        this.traceForward();
        break;
      case 'add-watch':
        this.addToWatchlist();
        break;
      case 'copy-path':
        this.copyPath();
        break;
    }
  }

  private traceBack(): void {
    if (!this.target) return;

    // Highlight input cone
    const inputIds = this.target.inputs;
    if (inputIds.length > 0) {
      this.eventBus.emit('hierarchy:focusRequested', { gateIds: inputIds });
    }
  }

  private traceForward(): void {
    if (!this.target) return;

    // This would need access to netlist to get fanout
    // For now, just emit an action event that UIManager can handle
    console.log('Trace forward:', this.target.name);
  }

  private addToWatchlist(): void {
    if (!this.target) return;
    this.eventBus.emit('selection:watchlistAdd', { gateId: this.target.id });
  }

  private copyPath(): void {
    if (!this.target) return;

    navigator.clipboard.writeText(this.target.name).then(() => {
      console.log('Copied path:', this.target?.name);
    }).catch((err) => {
      console.error('Failed to copy path:', err);
    });
  }

  show(x: number, y: number, target: GateDefinition | null): void {
    this.handleShow({ x, y, target });
  }

  hide(): void {
    this.handleHide();
  }

  dispose(): void {
    this.disposed = true;

    document.removeEventListener('click', this.handleDocumentClick);
    document.removeEventListener('keydown', this.handleKeyDown);
    document.removeEventListener('scroll', this.handleHide, true);

    this.eventBus.off('context:show', this.handleShow);
    this.eventBus.off('context:hide', this.handleHide);

    if (this.container) {
      const items = this.container.querySelectorAll('.context-menu-item');
      items.forEach((item) => {
        item.removeEventListener('click', this.handleItemClick);
      });
    }
  }
}
