// ABOUTME: Wakeup network visualization showing broadcast from writeback ports to IQ entries.
// ABOUTME: Animates tag comparison and ready signal propagation for out-of-order execution.

import * as THREE from 'three/webgpu';

/**
 * Wakeup broadcast event from a writeback port
 */
export interface WakeupBroadcast {
  /** Physical register tag being broadcast */
  tag: number;
  /** Writeback port index (source) */
  portIndex: number;
  /** Result value (for display) */
  value: bigint;
  /** Cycle when broadcast occurred */
  cycle: number;
}

/**
 * IQ entry waiting for operands
 */
export interface IQEntryForWakeup {
  /** IQ slot index */
  index: number;
  /** Physical register tags being waited on */
  waitingTags: number[];
  /** Which tags are now ready */
  readyMask: boolean[];
  /** Is this entry fully ready to issue? */
  fullyReady: boolean;
  /** Position in IQ (for rendering) */
  position: THREE.Vector3;
}

/**
 * Tag match event (broadcast tag matched a waiting entry)
 */
export interface TagMatchEvent {
  /** IQ entry index that matched */
  iqIndex: number;
  /** Which operand slot matched (0, 1, or 2) */
  operandSlot: number;
  /** The matched tag */
  tag: number;
  /** Writeback port that provided the match */
  portIndex: number;
}

/**
 * Configuration for wakeup network visualization
 */
export interface WakeupNetworkConfig {
  /** Number of writeback ports */
  numWritebackPorts: number;
  /** Number of IQ entries to display */
  numIQEntries: number;
  /** Animation duration for broadcast wave (seconds) */
  broadcastDuration: number;
  /** Animation duration for match highlight (seconds) */
  matchHighlightDuration: number;
  /** Wire color */
  wireColor: number;
  /** Broadcast pulse color */
  pulseColor: number;
  /** Match highlight color */
  matchColor: number;
  /** Ready signal color */
  readyColor: number;
  /** Wire opacity */
  wireOpacity: number;
  /** Spacing between writeback ports */
  portSpacing: number;
  /** Spacing between IQ entries */
  iqSpacing: number;
  /** Height of the network (distance from ports to IQ) */
  networkHeight: number;
}

/**
 * Default configuration
 */
const DEFAULT_CONFIG: WakeupNetworkConfig = {
  numWritebackPorts: 10,
  numIQEntries: 80,
  broadcastDuration: 0.3,
  matchHighlightDuration: 0.5,
  wireColor: 0x4a90d9,
  pulseColor: 0xffff00,
  matchColor: 0x00ff00,
  readyColor: 0x32cd32,
  wireOpacity: 0.3,
  portSpacing: 2.0,
  iqSpacing: 0.8,
  networkHeight: 10.0,
};

/**
 * Internal state for an active broadcast animation
 */
interface ActiveBroadcast {
  broadcast: WakeupBroadcast;
  startTime: number;
  progress: number;
  pulseMesh: THREE.Mesh;
  matches: TagMatchEvent[];
}

/**
 * Internal state for a match highlight animation
 */
interface ActiveMatch {
  match: TagMatchEvent;
  startTime: number;
  progress: number;
  highlightMesh: THREE.Mesh;
}

/**
 * Wakeup Network Renderer
 *
 * Visualizes the broadcast network that wakes up IQ entries when their
 * source operands become available from writeback ports.
 *
 * Architecture:
 * - Writeback ports at top broadcast tags downward
 * - IQ entries at bottom have comparators for each source operand
 * - Matching tags trigger ready signals
 * - Fully ready entries can be selected for issue
 */
export class WakeupNetworkRenderer {
  private config: WakeupNetworkConfig;
  private container: THREE.Group;

  // Writeback port rendering
  private portGroup: THREE.Group;
  private portMeshes: THREE.Mesh[];
  private portLabels: THREE.Sprite[];

  // IQ entry rendering
  private iqGroup: THREE.Group;
  private iqMeshes: THREE.Mesh[];
  private iqReadyIndicators: THREE.Mesh[];

  // Wire network (broadcast lines from each port)
  private wireGroup: THREE.Group;
  private wireMeshes: THREE.Line[][];

  // Active animations
  private activeBroadcasts: ActiveBroadcast[] = [];
  private activeMatches: ActiveMatch[] = [];

  // Geometry/material pools
  private pulseGeometry: THREE.SphereGeometry;
  private pulseMaterial: THREE.MeshBasicMaterial;
  private highlightGeometry: THREE.RingGeometry;
  private highlightMaterial: THREE.MeshBasicMaterial;

  // Current IQ state
  private iqEntries: IQEntryForWakeup[] = [];

  // Statistics
  private totalBroadcasts: number = 0;
  private totalMatches: number = 0;
  private matchesPerPort: number[] = [];

  constructor(config: Partial<WakeupNetworkConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.container = new THREE.Group();
    this.container.name = 'WakeupNetwork';

    // Initialize arrays
    this.portMeshes = [];
    this.portLabels = [];
    this.iqMeshes = [];
    this.iqReadyIndicators = [];
    this.wireMeshes = [];
    this.matchesPerPort = new Array(this.config.numWritebackPorts).fill(0);

    // Create groups
    this.portGroup = new THREE.Group();
    this.portGroup.name = 'WritebackPorts';
    this.container.add(this.portGroup);

    this.iqGroup = new THREE.Group();
    this.iqGroup.name = 'IQEntries';
    this.container.add(this.iqGroup);

    this.wireGroup = new THREE.Group();
    this.wireGroup.name = 'BroadcastWires';
    this.container.add(this.wireGroup);

    // Create shared geometries/materials for animations
    this.pulseGeometry = new THREE.SphereGeometry(0.2, 16, 16);
    this.pulseMaterial = new THREE.MeshBasicMaterial({
      color: this.config.pulseColor,
      transparent: true,
      opacity: 0.8,
    });

    this.highlightGeometry = new THREE.RingGeometry(0.3, 0.5, 16);
    this.highlightMaterial = new THREE.MeshBasicMaterial({
      color: this.config.matchColor,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
    });

    // Build the visualization
    this.createWritebackPorts();
    this.createIQEntries();
    this.createWireNetwork();
  }

  /**
   * Get the container group for adding to scene
   */
  getObject3D(): THREE.Group {
    return this.container;
  }

  /**
   * Create writeback port visualizations at the top
   */
  private createWritebackPorts(): void {
    const portGeometry = new THREE.BoxGeometry(1.5, 0.5, 0.5);
    const portMaterial = new THREE.MeshBasicMaterial({
      color: 0x6a5acd,
      transparent: true,
      opacity: 0.8,
    });

    const totalWidth = (this.config.numWritebackPorts - 1) * this.config.portSpacing;
    const startX = -totalWidth / 2;

    for (let i = 0; i < this.config.numWritebackPorts; i++) {
      const mesh = new THREE.Mesh(portGeometry.clone(), portMaterial.clone());
      mesh.position.set(
        startX + i * this.config.portSpacing,
        this.config.networkHeight / 2,
        0
      );
      mesh.name = `WritebackPort_${i}`;
      this.portMeshes.push(mesh);
      this.portGroup.add(mesh);

      // Create label sprite
      const canvas = document.createElement('canvas');
      canvas.width = 64;
      canvas.height = 32;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 20px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`WB${i}`, 32, 16);
      }

      const texture = new THREE.CanvasTexture(canvas);
      const spriteMaterial = new THREE.SpriteMaterial({
        map: texture,
        transparent: true,
      });
      const sprite = new THREE.Sprite(spriteMaterial);
      sprite.position.set(mesh.position.x, mesh.position.y + 0.6, 0);
      sprite.scale.set(1.5, 0.75, 1);
      this.portLabels.push(sprite);
      this.portGroup.add(sprite);
    }
  }

  /**
   * Create IQ entry visualizations at the bottom
   */
  private createIQEntries(): void {
    const iqGeometry = new THREE.CircleGeometry(0.25, 16);
    const iqMaterial = new THREE.MeshBasicMaterial({
      color: 0x444444,
      transparent: true,
      opacity: 0.6,
    });

    const readyGeometry = new THREE.CircleGeometry(0.15, 16);
    const readyMaterial = new THREE.MeshBasicMaterial({
      color: this.config.readyColor,
      transparent: true,
      opacity: 0.0,
    });

    // Arrange IQ entries in rows
    const cols = Math.ceil(Math.sqrt(this.config.numIQEntries * 2));
    const rows = Math.ceil(this.config.numIQEntries / cols);
    const totalWidth = (cols - 1) * this.config.iqSpacing;
    const totalHeight = (rows - 1) * this.config.iqSpacing;
    const startX = -totalWidth / 2;
    const startY = -this.config.networkHeight / 2 - totalHeight / 2;

    for (let i = 0; i < this.config.numIQEntries; i++) {
      const row = Math.floor(i / cols);
      const col = i % cols;

      const mesh = new THREE.Mesh(iqGeometry.clone(), iqMaterial.clone());
      const x = startX + col * this.config.iqSpacing;
      const y = startY + row * this.config.iqSpacing;
      mesh.position.set(x, y, 0);
      mesh.name = `IQEntry_${i}`;
      this.iqMeshes.push(mesh);
      this.iqGroup.add(mesh);

      // Ready indicator (overlays when entry becomes ready)
      const readyMesh = new THREE.Mesh(readyGeometry.clone(), readyMaterial.clone());
      readyMesh.position.set(x, y, 0.1);
      readyMesh.name = `IQReady_${i}`;
      this.iqReadyIndicators.push(readyMesh);
      this.iqGroup.add(readyMesh);

      // Initialize IQ entry state
      this.iqEntries.push({
        index: i,
        waitingTags: [],
        readyMask: [],
        fullyReady: false,
        position: new THREE.Vector3(x, y, 0),
      });
    }
  }

  /**
   * Create the wire network connecting ports to IQ entries
   */
  private createWireNetwork(): void {
    const wireMaterial = new THREE.LineBasicMaterial({
      color: this.config.wireColor,
      transparent: true,
      opacity: this.config.wireOpacity,
    });

    // Create vertical broadcast lines from each port
    for (let p = 0; p < this.config.numWritebackPorts; p++) {
      const portMesh = this.portMeshes[p];
      if (!portMesh) continue;

      const portWires: THREE.Line[] = [];
      const portX = portMesh.position.x;
      const portY = portMesh.position.y - 0.25;

      // Main vertical line
      const mainLinePoints = [
        new THREE.Vector3(portX, portY, 0),
        new THREE.Vector3(portX, -this.config.networkHeight / 2, 0),
      ];
      const mainLineGeom = new THREE.BufferGeometry().setFromPoints(mainLinePoints);
      const mainLine = new THREE.Line(mainLineGeom, wireMaterial.clone());
      mainLine.name = `WireMain_${p}`;
      portWires.push(mainLine);
      this.wireGroup.add(mainLine);

      // Horizontal distribution lines at the bottom
      const bottomY = -this.config.networkHeight / 2;
      const leftX = this.iqMeshes[0]?.position.x ?? -10;
      const rightX = this.iqMeshes[this.iqMeshes.length - 1]?.position.x ?? 10;

      const horizLinePoints = [
        new THREE.Vector3(leftX, bottomY, 0),
        new THREE.Vector3(rightX, bottomY, 0),
      ];
      const horizLineGeom = new THREE.BufferGeometry().setFromPoints(horizLinePoints);
      const horizLine = new THREE.Line(horizLineGeom, wireMaterial.clone());
      horizLine.name = `WireHoriz_${p}`;
      horizLine.visible = false; // Only show during broadcast
      portWires.push(horizLine);
      this.wireGroup.add(horizLine);

      this.wireMeshes.push(portWires);
    }
  }

  /**
   * Update IQ entry states
   */
  updateIQEntries(entries: IQEntryForWakeup[]): void {
    for (let i = 0; i < entries.length && i < this.config.numIQEntries; i++) {
      const entry = entries[i];
      const existing = this.iqEntries[i];
      if (!entry || !existing) continue;

      existing.waitingTags = [...entry.waitingTags];
      existing.readyMask = [...entry.readyMask];
      existing.fullyReady = entry.fullyReady;

      // Update visual state
      const mesh = this.iqMeshes[i];
      const readyIndicator = this.iqReadyIndicators[i];
      if (!mesh || !readyIndicator) continue;

      const material = mesh.material as THREE.MeshBasicMaterial;
      const readyMaterial = readyIndicator.material as THREE.MeshBasicMaterial;

      if (entry.fullyReady) {
        // Fully ready - bright green
        material.color.setHex(this.config.readyColor);
        material.opacity = 0.9;
        readyMaterial.opacity = 0.8;
      } else if (entry.waitingTags.length > 0) {
        // Waiting for operands - show partial readiness
        const readyCount = entry.readyMask.filter(r => r).length;
        const readyRatio = readyCount / entry.waitingTags.length;
        material.color.setHex(0x4a90d9);
        material.opacity = 0.4 + readyRatio * 0.4;
        readyMaterial.opacity = 0;
      } else {
        // Empty or no dependencies
        material.color.setHex(0x444444);
        material.opacity = 0.3;
        readyMaterial.opacity = 0;
      }
    }
  }

  /**
   * Trigger a wakeup broadcast animation
   */
  broadcast(event: WakeupBroadcast, matches: TagMatchEvent[]): void {
    this.totalBroadcasts++;

    // Create pulse mesh for animation
    const pulseMesh = new THREE.Mesh(
      this.pulseGeometry.clone(),
      this.pulseMaterial.clone()
    );

    const portMesh = this.portMeshes[event.portIndex];
    if (portMesh) {
      pulseMesh.position.copy(portMesh.position);
      pulseMesh.position.y -= 0.25;
    }

    this.container.add(pulseMesh);

    // Create active broadcast state
    const activeBroadcast: ActiveBroadcast = {
      broadcast: event,
      startTime: performance.now() / 1000,
      progress: 0,
      pulseMesh,
      matches,
    };

    this.activeBroadcasts.push(activeBroadcast);

    // Highlight the wire
    const portWires = this.wireMeshes[event.portIndex];
    if (portWires) {
      for (const wire of portWires) {
        const material = wire.material as THREE.LineBasicMaterial;
        material.opacity = 0.8;
        material.color.setHex(this.config.pulseColor);
        wire.visible = true;
      }
    }

    // Schedule match animations
    for (const match of matches) {
      this.totalMatches++;
      const portMatches = this.matchesPerPort[match.portIndex];
      if (portMatches !== undefined) {
        this.matchesPerPort[match.portIndex] = portMatches + 1;
      }
    }
  }

  /**
   * Trigger a match highlight animation
   */
  private triggerMatchHighlight(match: TagMatchEvent): void {
    const entry = this.iqEntries[match.iqIndex];
    if (!entry) return;

    const highlightMesh = new THREE.Mesh(
      this.highlightGeometry.clone(),
      this.highlightMaterial.clone()
    );
    highlightMesh.position.copy(entry.position);
    highlightMesh.position.z = 0.2;

    this.container.add(highlightMesh);

    const activeMatch: ActiveMatch = {
      match,
      startTime: performance.now() / 1000,
      progress: 0,
      highlightMesh,
    };

    this.activeMatches.push(activeMatch);
  }

  /**
   * Update animations (call each frame)
   */
  update(deltaTime: number): void {
    const currentTime = performance.now() / 1000;

    // Update broadcast animations
    const completedBroadcasts: number[] = [];
    for (let i = 0; i < this.activeBroadcasts.length; i++) {
      const ab = this.activeBroadcasts[i];
      if (!ab) continue;

      const elapsed = currentTime - ab.startTime;
      ab.progress = elapsed / this.config.broadcastDuration;

      if (ab.progress >= 1.0) {
        // Animation complete
        completedBroadcasts.push(i);

        // Remove pulse mesh
        this.container.remove(ab.pulseMesh);
        ab.pulseMesh.geometry.dispose();
        (ab.pulseMesh.material as THREE.Material).dispose();

        // Reset wire appearance
        const portWires = this.wireMeshes[ab.broadcast.portIndex];
        if (portWires) {
          for (const wire of portWires) {
            const material = wire.material as THREE.LineBasicMaterial;
            material.opacity = this.config.wireOpacity;
            material.color.setHex(this.config.wireColor);
            if (wire.name.includes('Horiz')) {
              wire.visible = false;
            }
          }
        }

        // Trigger match highlights
        for (const match of ab.matches) {
          this.triggerMatchHighlight(match);
        }
      } else {
        // Animate pulse moving down
        const portMesh = this.portMeshes[ab.broadcast.portIndex];
        if (portMesh) {
          const startY = portMesh.position.y - 0.25;
          const endY = -this.config.networkHeight / 2;
          ab.pulseMesh.position.y = startY + (endY - startY) * ab.progress;

          // Pulse size and opacity
          const scale = 1.0 + Math.sin(ab.progress * Math.PI) * 0.5;
          ab.pulseMesh.scale.set(scale, scale, scale);

          const material = ab.pulseMesh.material as THREE.MeshBasicMaterial;
          material.opacity = 0.8 * (1.0 - ab.progress * 0.5);
        }
      }
    }

    // Remove completed broadcasts (in reverse order to maintain indices)
    for (let i = completedBroadcasts.length - 1; i >= 0; i--) {
      const idx = completedBroadcasts[i];
      if (idx !== undefined) {
        this.activeBroadcasts.splice(idx, 1);
      }
    }

    // Update match highlight animations
    const completedMatches: number[] = [];
    for (let i = 0; i < this.activeMatches.length; i++) {
      const am = this.activeMatches[i];
      if (!am) continue;

      const elapsed = currentTime - am.startTime;
      am.progress = elapsed / this.config.matchHighlightDuration;

      if (am.progress >= 1.0) {
        // Animation complete
        completedMatches.push(i);

        // Remove highlight mesh
        this.container.remove(am.highlightMesh);
        am.highlightMesh.geometry.dispose();
        (am.highlightMesh.material as THREE.Material).dispose();
      } else {
        // Animate highlight expanding and fading
        const scale = 1.0 + am.progress * 2.0;
        am.highlightMesh.scale.set(scale, scale, 1);

        const material = am.highlightMesh.material as THREE.MeshBasicMaterial;
        material.opacity = 0.9 * (1.0 - am.progress);
      }
    }

    // Remove completed matches
    for (let i = completedMatches.length - 1; i >= 0; i--) {
      const idx = completedMatches[i];
      if (idx !== undefined) {
        this.activeMatches.splice(idx, 1);
      }
    }

    // Pulse ready indicators
    const pulse = 0.6 + Math.sin(currentTime * 4) * 0.2;
    for (let i = 0; i < this.iqReadyIndicators.length; i++) {
      const indicator = this.iqReadyIndicators[i];
      const entry = this.iqEntries[i];
      if (!indicator || !entry) continue;

      if (entry.fullyReady) {
        const material = indicator.material as THREE.MeshBasicMaterial;
        material.opacity = pulse;
      }
    }
  }

  /**
   * Highlight a specific writeback port
   */
  highlightPort(portIndex: number, highlight: boolean): void {
    const portMesh = this.portMeshes[portIndex];
    if (!portMesh) return;

    const material = portMesh.material as THREE.MeshBasicMaterial;
    if (highlight) {
      material.color.setHex(this.config.pulseColor);
      material.opacity = 1.0;
    } else {
      material.color.setHex(0x6a5acd);
      material.opacity = 0.8;
    }
  }

  /**
   * Highlight a specific IQ entry
   */
  highlightIQEntry(iqIndex: number, highlight: boolean): void {
    const iqMesh = this.iqMeshes[iqIndex];
    if (!iqMesh) return;

    const entry = this.iqEntries[iqIndex];
    const material = iqMesh.material as THREE.MeshBasicMaterial;

    if (highlight) {
      material.color.setHex(this.config.matchColor);
      material.opacity = 1.0;
    } else {
      // Restore based on entry state
      if (entry?.fullyReady) {
        material.color.setHex(this.config.readyColor);
        material.opacity = 0.9;
      } else {
        material.color.setHex(0x444444);
        material.opacity = 0.6;
      }
    }
  }

  /**
   * Set wire visibility
   */
  setWiresVisible(visible: boolean): void {
    this.wireGroup.visible = visible;
  }

  /**
   * Set IQ entry positions (for custom layouts)
   */
  setIQPositions(positions: THREE.Vector3[]): void {
    for (let i = 0; i < positions.length && i < this.config.numIQEntries; i++) {
      const pos = positions[i];
      if (!pos) continue;

      const mesh = this.iqMeshes[i];
      const indicator = this.iqReadyIndicators[i];
      const entry = this.iqEntries[i];

      if (mesh) {
        mesh.position.copy(pos);
      }
      if (indicator) {
        indicator.position.set(pos.x, pos.y, 0.1);
      }
      if (entry) {
        entry.position.copy(pos);
      }
    }
  }

  /**
   * Get statistics
   */
  getStats(): {
    totalBroadcasts: number;
    totalMatches: number;
    matchesPerPort: number[];
    averageMatchRate: number;
  } {
    const averageMatchRate =
      this.totalBroadcasts > 0
        ? this.totalMatches / this.totalBroadcasts
        : 0;

    return {
      totalBroadcasts: this.totalBroadcasts,
      totalMatches: this.totalMatches,
      matchesPerPort: [...this.matchesPerPort],
      averageMatchRate,
    };
  }

  /**
   * Reset statistics
   */
  resetStats(): void {
    this.totalBroadcasts = 0;
    this.totalMatches = 0;
    this.matchesPerPort.fill(0);
  }

  /**
   * Get current configuration
   */
  getConfig(): WakeupNetworkConfig {
    return { ...this.config };
  }

  /**
   * Dispose of all resources
   */
  dispose(): void {
    // Dispose port meshes
    for (const mesh of this.portMeshes) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
    for (const sprite of this.portLabels) {
      (sprite.material as THREE.SpriteMaterial).map?.dispose();
      sprite.material.dispose();
    }

    // Dispose IQ meshes
    for (const mesh of this.iqMeshes) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
    for (const mesh of this.iqReadyIndicators) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }

    // Dispose wire meshes
    for (const portWires of this.wireMeshes) {
      for (const wire of portWires) {
        wire.geometry.dispose();
        (wire.material as THREE.Material).dispose();
      }
    }

    // Dispose shared geometries/materials
    this.pulseGeometry.dispose();
    this.pulseMaterial.dispose();
    this.highlightGeometry.dispose();
    this.highlightMaterial.dispose();

    // Dispose active animations
    for (const ab of this.activeBroadcasts) {
      this.container.remove(ab.pulseMesh);
      ab.pulseMesh.geometry.dispose();
      (ab.pulseMesh.material as THREE.Material).dispose();
    }
    for (const am of this.activeMatches) {
      this.container.remove(am.highlightMesh);
      am.highlightMesh.geometry.dispose();
      (am.highlightMesh.material as THREE.Material).dispose();
    }

    // Clear arrays
    this.portMeshes = [];
    this.portLabels = [];
    this.iqMeshes = [];
    this.iqReadyIndicators = [];
    this.wireMeshes = [];
    this.activeBroadcasts = [];
    this.activeMatches = [];
    this.iqEntries = [];
  }
}

/**
 * Factory function to create a wakeup network renderer
 */
export function createWakeupNetworkRenderer(
  config?: Partial<WakeupNetworkConfig>
): WakeupNetworkRenderer {
  return new WakeupNetworkRenderer(config);
}

/**
 * Preset configurations for common scenarios
 */
export const WakeupNetworkPresets = {
  /** Standard configuration matching spec (10 WB ports, 80 IQ entries) */
  standard(): Partial<WakeupNetworkConfig> {
    return {
      numWritebackPorts: 10,
      numIQEntries: 80,
      networkHeight: 10.0,
    };
  },

  /** Compact view for overview panels */
  compact(): Partial<WakeupNetworkConfig> {
    return {
      numWritebackPorts: 10,
      numIQEntries: 80,
      portSpacing: 1.0,
      iqSpacing: 0.4,
      networkHeight: 5.0,
    };
  },

  /** Integer IQ only (60 entries) */
  integerOnly(): Partial<WakeupNetworkConfig> {
    return {
      numWritebackPorts: 6,
      numIQEntries: 60,
      networkHeight: 8.0,
    };
  },

  /** FP IQ only (36 entries) */
  fpOnly(): Partial<WakeupNetworkConfig> {
    return {
      numWritebackPorts: 4,
      numIQEntries: 36,
      networkHeight: 6.0,
      wireColor: 0x9370db,
      pulseColor: 0xff69b4,
    };
  },
};
