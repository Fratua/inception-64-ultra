// ABOUTME: Renders wire connections between gates with LOD-aware detail levels.
// ABOUTME: Features bit-level display, aggregate buses, glitch glow, and hover popups.

import * as THREE from 'three/webgpu';
import { Netlist } from '../../core/simulation/Netlist';
import { SignalState } from '../../core/simulation/GateTypes';
import { GateLayout } from './GateRenderer';
import { LODLevel, LODManager, getLODManager } from '../lod/LODManager';

/**
 * Signal state colors for wires
 */
const WIRE_COLORS = {
  [SignalState.LOW]: new THREE.Color(0x1122aa),     // Dark blue
  [SignalState.HIGH]: new THREE.Color(0xaa2211),    // Dark red
  [SignalState.HIGH_Z]: new THREE.Color(0x666666),  // Dark gray
  [SignalState.UNKNOWN]: new THREE.Color(0xaaaa00), // Dark yellow
};

/**
 * Glow colors for switching activity
 */
const GLOW_COLORS = {
  low: new THREE.Color(0x0000ff),    // Blue glow for low activity
  medium: new THREE.Color(0xffff00), // Yellow glow for medium activity
  high: new THREE.Color(0xff0000),   // Red glow for high activity
};

/**
 * Wire display mode based on LOD
 */
export enum WireDisplayMode {
  /** Individual bit wires (LOD0-2) */
  BIT_LEVEL = 'bit_level',
  /** Aggregate thick wire with hex label (LOD3+) */
  AGGREGATE = 'aggregate',
  /** Hidden (too far) */
  HIDDEN = 'hidden',
}

/**
 * Wire segment data
 */
interface WireSegment {
  /** Source gate ID */
  sourceGateId: number;
  /** Target gate ID */
  targetGateId: number;
  /** Manhattan routed path points */
  points: THREE.Vector3[];
  /** Bus width in bits (1 for single wire) */
  busWidth: number;
  /** Current display mode */
  displayMode: WireDisplayMode;
  /** Switching activity (0-1) for glow intensity */
  switchingActivity: number;
  /** Previous signal values for activity tracking */
  previousValues: bigint;
  /** Current signal values */
  currentValues: bigint;
}

/**
 * Rendered wire objects
 */
interface WireObjects {
  /** Main line(s) for the wire */
  lines: THREE.Line[];
  /** Glow effect mesh (if active) */
  glowMesh: THREE.Mesh | null;
  /** Hex label sprite (for aggregate mode) */
  labelSprite: THREE.Sprite | null;
  /** Bit lines group (for bit-level mode) */
  bitLinesGroup: THREE.Group | null;
}

/**
 * Hover popup data for 64-bit grid display
 */
export interface WireHoverData {
  /** Wire segment index */
  segmentIndex: number;
  /** Source gate ID */
  sourceGateId: number;
  /** Target gate ID */
  targetGateId: number;
  /** Bus width */
  busWidth: number;
  /** Current values as bigint */
  values: bigint;
  /** Hex string representation */
  hexValue: string;
  /** Binary string representation */
  binaryValue: string;
  /** Individual bit states for 64-bit grid */
  bitGrid: SignalState[];
  /** World position for popup placement */
  position: THREE.Vector3;
}

/**
 * Configuration for wire renderer
 */
export interface WireRendererConfig {
  /** Enable bit-level display at LOD0-2 */
  enableBitLevel: boolean;
  /** Enable aggregate display at LOD3+ */
  enableAggregate: boolean;
  /** Enable glow effect for switching activity */
  enableGlow: boolean;
  /** Enable hover popups */
  enableHover: boolean;
  /** Glow intensity multiplier (0-1) */
  glowIntensity: number;
  /** Activity decay rate per frame (0-1) */
  activityDecay: number;
  /** Minimum activity threshold for glow */
  activityThreshold: number;
  /** Bit wire spacing (for parallel wires) */
  bitWireSpacing: number;
  /** Aggregate wire thickness */
  aggregateWireWidth: number;
  /** Label font size */
  labelFontSize: number;
}

/**
 * Default configuration
 */
const DEFAULT_CONFIG: WireRendererConfig = {
  enableBitLevel: true,
  enableAggregate: true,
  enableGlow: true,
  enableHover: true,
  glowIntensity: 0.8,
  activityDecay: 0.95,
  activityThreshold: 0.1,
  bitWireSpacing: 0.05,
  aggregateWireWidth: 0.2,
  labelFontSize: 12,
};

/**
 * Enhanced Wire Renderer with LOD-aware display modes
 */
export class WireRenderer {
  private netlist: Netlist;
  private layout: GateLayout;
  private config: WireRendererConfig;
  private lodManager: LODManager;

  // Main container groups
  private wireGroup: THREE.Group;
  private glowGroup: THREE.Group;
  private labelGroup: THREE.Group;

  // Wire data
  private wireSegments: WireSegment[] = [];
  private wireObjects: Map<number, WireObjects> = new Map();

  // Materials
  private wireMaterials: Map<SignalState, THREE.LineBasicMaterial> = new Map();
  private glowMaterial: THREE.MeshBasicMaterial;
  private aggregateMaterial: THREE.LineBasicMaterial;

  // Hover state
  private hoveredWireIndex: number | null = null;
  private onHoverCallback: ((data: WireHoverData | null) => void) | null = null;

  // Cached geometry for bit-level rendering
  private bitWireGeometryCache: Map<string, THREE.BufferGeometry> = new Map();

  // Label canvas for hex display
  private labelCanvas: HTMLCanvasElement;
  private labelContext: CanvasRenderingContext2D;

  constructor(
    netlist: Netlist,
    layout: GateLayout,
    config: Partial<WireRendererConfig> = {}
  ) {
    this.netlist = netlist;
    this.layout = layout;
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.lodManager = getLODManager();

    // Create container groups
    this.wireGroup = new THREE.Group();
    this.wireGroup.name = 'WireGroup';

    this.glowGroup = new THREE.Group();
    this.glowGroup.name = 'WireGlowGroup';
    this.wireGroup.add(this.glowGroup);

    this.labelGroup = new THREE.Group();
    this.labelGroup.name = 'WireLabelGroup';
    this.wireGroup.add(this.labelGroup);

    // Create materials
    this.createMaterials();

    // Create label canvas
    this.labelCanvas = document.createElement('canvas');
    this.labelCanvas.width = 128;
    this.labelCanvas.height = 32;
    const ctx = this.labelCanvas.getContext('2d');
    if (!ctx) {
      throw new Error('Failed to get 2D context for label canvas');
    }
    this.labelContext = ctx;

    // Initialize glow material
    this.glowMaterial = new THREE.MeshBasicMaterial({
      color: GLOW_COLORS.low,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
    });

    // Initialize aggregate material
    this.aggregateMaterial = new THREE.LineBasicMaterial({
      color: 0xffffff,
      linewidth: 3,
    });

    // Create wires
    this.createWires();
  }

  /**
   * Create wire materials for each signal state
   */
  private createMaterials(): void {
    for (const state of Object.values(SignalState)) {
      if (typeof state === 'number') {
        this.wireMaterials.set(state, new THREE.LineBasicMaterial({
          color: WIRE_COLORS[state] ?? WIRE_COLORS[SignalState.UNKNOWN],
          linewidth: 1,
        }));
      }
    }
  }

  /**
   * Create wire segments and objects
   */
  private createWires(): void {
    for (const gate of this.netlist.gates) {
      const targetPos = this.layout.positions.get(gate.id);
      if (!targetPos) continue;

      for (const inputId of gate.inputs) {
        const sourcePos = this.layout.positions.get(inputId);
        if (!sourcePos) continue;

        // Create Manhattan routed path
        const points = this.createManhattanPath(sourcePos, targetPos);

        // Determine bus width from gate metadata (default to 1)
        const busWidth = this.getBusWidth(inputId, gate.id);

        const segment: WireSegment = {
          sourceGateId: inputId,
          targetGateId: gate.id,
          points,
          busWidth,
          displayMode: WireDisplayMode.BIT_LEVEL,
          switchingActivity: 0,
          previousValues: BigInt(0),
          currentValues: BigInt(0),
        };

        const segmentIndex = this.wireSegments.length;
        this.wireSegments.push(segment);

        // Create initial wire objects
        this.createWireObjects(segmentIndex, segment);
      }
    }
  }

  /**
   * Get bus width for a connection (placeholder - would come from netlist metadata)
   */
  private getBusWidth(sourceId: number, _targetId: number): number {
    // In a full implementation, this would come from the netlist metadata
    // For now, we'll use a simple heuristic based on gate name or default to 1
    const sourceGate = this.netlist.gates.find(g => g.id === sourceId);
    if (sourceGate) {
      const name = sourceGate.name;
      if (name.includes('64') || name.includes('[63:0]')) {
        return 64;
      }
      if (name.includes('32') || name.includes('[31:0]')) {
        return 32;
      }
      if (name.includes('16') || name.includes('[15:0]')) {
        return 16;
      }
      if (name.includes('8') || name.includes('[7:0]')) {
        return 8;
      }
    }
    // Default single bit
    return 1;
  }

  /**
   * Create Manhattan routed path between two points
   */
  private createManhattanPath(source: THREE.Vector3, target: THREE.Vector3): THREE.Vector3[] {
    const points: THREE.Vector3[] = [];

    // Offset points slightly from gate centers
    const sourceOffset = source.clone().add(new THREE.Vector3(0.5, 0, 0));
    const targetOffset = target.clone().add(new THREE.Vector3(-0.5, 0, 0));

    points.push(sourceOffset.clone());

    // Determine routing direction
    const dx = targetOffset.x - sourceOffset.x;
    const dy = targetOffset.y - sourceOffset.y;
    const dz = targetOffset.z - sourceOffset.z;

    // Simple Manhattan routing: go in Z first, then X, then Y
    if (Math.abs(dz) > 0.1) {
      // First segment: move halfway in Z
      const midZ = sourceOffset.z + dz * 0.5;
      points.push(new THREE.Vector3(sourceOffset.x, sourceOffset.y, midZ));

      // Second segment: move in X
      if (Math.abs(dx) > 0.1) {
        points.push(new THREE.Vector3(targetOffset.x, sourceOffset.y, midZ));
      }

      // Third segment: move rest of Z and Y
      if (Math.abs(dy) > 0.1) {
        points.push(new THREE.Vector3(targetOffset.x, targetOffset.y, midZ));
      }

      // Final segment to target
      points.push(targetOffset.clone());
    } else {
      // No Z movement - simpler routing
      if (Math.abs(dx) > 0.1) {
        const midX = sourceOffset.x + dx * 0.5;
        points.push(new THREE.Vector3(midX, sourceOffset.y, sourceOffset.z));

        if (Math.abs(dy) > 0.1) {
          points.push(new THREE.Vector3(midX, targetOffset.y, sourceOffset.z));
        }
      }

      points.push(targetOffset.clone());
    }

    return points;
  }

  /**
   * Create visual objects for a wire segment
   */
  private createWireObjects(index: number, segment: WireSegment): void {
    const objects: WireObjects = {
      lines: [],
      glowMesh: null,
      labelSprite: null,
      bitLinesGroup: null,
    };

    // Create main line
    const geometry = new THREE.BufferGeometry().setFromPoints(segment.points);
    const material = this.wireMaterials.get(SignalState.UNKNOWN)!.clone();
    const line = new THREE.Line(geometry, material);
    line.userData = { segmentIndex: index };
    line.name = `Wire_${index}`;

    objects.lines.push(line);
    this.wireGroup.add(line);

    // Create glow mesh if enabled
    if (this.config.enableGlow) {
      objects.glowMesh = this.createGlowMesh(segment.points);
      if (objects.glowMesh) {
        objects.glowMesh.visible = false;
        this.glowGroup.add(objects.glowMesh);
      }
    }

    this.wireObjects.set(index, objects);
  }

  /**
   * Create glow mesh for a wire path
   */
  private createGlowMesh(points: THREE.Vector3[]): THREE.Mesh | null {
    if (points.length < 2) return null;

    // Create a tube-like mesh around the wire path
    const curve = new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0);
    const tubeGeom = new THREE.TubeGeometry(curve, points.length * 4, 0.15, 8, false);
    const glowMat = this.glowMaterial.clone();

    const mesh = new THREE.Mesh(tubeGeom, glowMat);
    mesh.name = 'WireGlow';

    return mesh;
  }

  /**
   * Create bit-level display (parallel thin wires)
   */
  private createBitLevelDisplay(index: number, segment: WireSegment): void {
    const objects = this.wireObjects.get(index);
    if (!objects || segment.busWidth <= 1) return;

    // Remove existing bit lines group
    if (objects.bitLinesGroup) {
      this.wireGroup.remove(objects.bitLinesGroup);
      objects.bitLinesGroup = null;
    }

    const bitGroup = new THREE.Group();
    bitGroup.name = `BitWires_${index}`;

    const spacing = this.config.bitWireSpacing;
    const totalWidth = (segment.busWidth - 1) * spacing;
    const startOffset = -totalWidth / 2;

    // Create a line for each bit
    for (let bit = 0; bit < segment.busWidth; bit++) {
      const offset = startOffset + bit * spacing;

      // Offset points perpendicular to the wire direction
      const offsetPoints = segment.points.map((p, i) => {
        const next = segment.points[i + 1] || segment.points[i - 1];
        if (!next) return p.clone();

        const dir = new THREE.Vector3().subVectors(next, p).normalize();
        const perpendicular = new THREE.Vector3(-dir.y, dir.x, 0).normalize();

        return p.clone().add(perpendicular.multiplyScalar(offset));
      });

      const geometry = new THREE.BufferGeometry().setFromPoints(offsetPoints);
      const material = this.wireMaterials.get(SignalState.UNKNOWN)!.clone();
      const bitLine = new THREE.Line(geometry, material);
      bitLine.userData = { segmentIndex: index, bitIndex: bit };
      bitLine.name = `BitWire_${index}_${bit}`;

      bitGroup.add(bitLine);
    }

    objects.bitLinesGroup = bitGroup;
    this.wireGroup.add(bitGroup);
  }

  /**
   * Create aggregate display (thick wire + hex label)
   */
  private createAggregateDisplay(index: number, segment: WireSegment): void {
    const objects = this.wireObjects.get(index);
    if (!objects) return;

    // Hide main line, show thick aggregate
    for (const line of objects.lines) {
      line.visible = false;
    }

    // Create thick line for aggregate
    const geometry = new THREE.BufferGeometry().setFromPoints(segment.points);
    const thickLine = new THREE.Line(geometry, this.aggregateMaterial.clone());
    thickLine.userData = { segmentIndex: index, isAggregate: true };
    thickLine.name = `AggregateWire_${index}`;

    objects.lines.push(thickLine);
    this.wireGroup.add(thickLine);

    // Create hex label sprite
    if (segment.busWidth > 1) {
      const labelSprite = this.createHexLabel(segment);
      if (labelSprite) {
        // Position at midpoint of wire
        const midIndex = Math.floor(segment.points.length / 2);
        const midPoint = segment.points[midIndex];
        if (midPoint) {
          labelSprite.position.copy(midPoint);
          labelSprite.position.y += 0.3;
        }

        objects.labelSprite = labelSprite;
        this.labelGroup.add(labelSprite);
      }
    }
  }

  /**
   * Create hex label sprite for aggregate display
   */
  private createHexLabel(segment: WireSegment): THREE.Sprite | null {
    const hexStr = this.formatHexValue(segment.currentValues, segment.busWidth);

    // Draw label to canvas
    this.labelContext.fillStyle = '#000000';
    this.labelContext.fillRect(0, 0, this.labelCanvas.width, this.labelCanvas.height);

    this.labelContext.fillStyle = '#00ff00';
    this.labelContext.font = `${this.config.labelFontSize}px monospace`;
    this.labelContext.textAlign = 'center';
    this.labelContext.textBaseline = 'middle';
    this.labelContext.fillText(hexStr, this.labelCanvas.width / 2, this.labelCanvas.height / 2);

    // Create sprite from canvas
    const texture = new THREE.CanvasTexture(this.labelCanvas);
    const spriteMat = new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
    });

    const sprite = new THREE.Sprite(spriteMat);
    sprite.scale.set(1, 0.25, 1);
    sprite.name = 'HexLabel';

    return sprite;
  }

  /**
   * Format value as hex string
   */
  private formatHexValue(value: bigint, busWidth: number): string {
    const hexDigits = Math.ceil(busWidth / 4);
    const mask = (BigInt(1) << BigInt(busWidth)) - BigInt(1);
    const masked = value & mask;
    return '0x' + masked.toString(16).toUpperCase().padStart(hexDigits, '0');
  }

  /**
   * Update wire colors based on signal states
   */
  updateColors(signalStates: Uint32Array): void {
    for (let i = 0; i < this.wireSegments.length; i++) {
      const segment = this.wireSegments[i];
      if (!segment) continue;

      // Get current signal state
      const state = signalStates[segment.sourceGateId] as SignalState;
      const color = WIRE_COLORS[state] ?? WIRE_COLORS[SignalState.UNKNOWN];

      // Update switching activity
      const newValue = BigInt(signalStates[segment.sourceGateId] ?? 0);
      if (newValue !== segment.currentValues) {
        segment.switchingActivity = Math.min(1, segment.switchingActivity + 0.3);
        segment.previousValues = segment.currentValues;
        segment.currentValues = newValue;
      } else {
        segment.switchingActivity *= this.config.activityDecay;
      }

      // Update wire objects
      const objects = this.wireObjects.get(i);
      if (!objects) continue;

      // Update line colors
      for (const line of objects.lines) {
        const mat = line.material as THREE.LineBasicMaterial;
        mat.color.copy(color);
      }

      // Update bit-level lines if present
      if (objects.bitLinesGroup) {
        for (let bit = 0; bit < objects.bitLinesGroup.children.length; bit++) {
          const bitLine = objects.bitLinesGroup.children[bit] as THREE.Line;
          const bitValue = (segment.currentValues >> BigInt(bit)) & BigInt(1);
          const bitState = bitValue === BigInt(1) ? SignalState.HIGH : SignalState.LOW;
          const bitColor = WIRE_COLORS[bitState];
          (bitLine.material as THREE.LineBasicMaterial).color.copy(bitColor);
        }
      }

      // Update glow
      if (this.config.enableGlow && objects.glowMesh) {
        this.updateGlow(objects.glowMesh, segment.switchingActivity);
      }

      // Update hex label
      if (objects.labelSprite && segment.busWidth > 1) {
        this.updateHexLabel(objects.labelSprite, segment);
      }
    }
  }

  /**
   * Update glow effect based on switching activity
   */
  private updateGlow(mesh: THREE.Mesh, activity: number): void {
    const mat = mesh.material as THREE.MeshBasicMaterial;

    if (activity < this.config.activityThreshold) {
      mesh.visible = false;
      return;
    }

    mesh.visible = true;
    mat.opacity = activity * this.config.glowIntensity;

    // Color based on activity level
    if (activity < 0.3) {
      mat.color.copy(GLOW_COLORS.low);
    } else if (activity < 0.7) {
      mat.color.copy(GLOW_COLORS.medium);
    } else {
      mat.color.copy(GLOW_COLORS.high);
    }
  }

  /**
   * Update hex label text
   */
  private updateHexLabel(sprite: THREE.Sprite, segment: WireSegment): void {
    const hexStr = this.formatHexValue(segment.currentValues, segment.busWidth);

    this.labelContext.fillStyle = '#000000';
    this.labelContext.fillRect(0, 0, this.labelCanvas.width, this.labelCanvas.height);

    this.labelContext.fillStyle = '#00ff00';
    this.labelContext.font = `${this.config.labelFontSize}px monospace`;
    this.labelContext.textAlign = 'center';
    this.labelContext.textBaseline = 'middle';
    this.labelContext.fillText(hexStr, this.labelCanvas.width / 2, this.labelCanvas.height / 2);

    const texture = sprite.material.map;
    if (texture) {
      texture.needsUpdate = true;
    }
  }

  /**
   * Update LOD-based display modes
   */
  updateLOD(cameraPosition: THREE.Vector3): void {
    for (let i = 0; i < this.wireSegments.length; i++) {
      const segment = this.wireSegments[i];
      if (!segment) continue;

      // Calculate distance to wire midpoint
      const midIndex = Math.floor(segment.points.length / 2);
      const midPoint = segment.points[midIndex];
      if (!midPoint) continue;

      const distance = cameraPosition.distanceTo(midPoint);
      const lodResult = this.lodManager.getLODForDistance(distance);

      // Determine display mode based on LOD
      let newMode: WireDisplayMode;
      if (!lodResult.config.showWires) {
        newMode = WireDisplayMode.HIDDEN;
      } else if (lodResult.level <= LODLevel.LOD2_LOWPOLY) {
        newMode = WireDisplayMode.BIT_LEVEL;
      } else {
        newMode = WireDisplayMode.AGGREGATE;
      }

      // Update display if mode changed
      if (newMode !== segment.displayMode) {
        this.setDisplayMode(i, newMode);
        segment.displayMode = newMode;
      }
    }
  }

  /**
   * Set display mode for a wire segment
   */
  private setDisplayMode(index: number, mode: WireDisplayMode): void {
    const segment = this.wireSegments[index];
    const objects = this.wireObjects.get(index);
    if (!segment || !objects) return;

    // Hide everything first
    for (const line of objects.lines) {
      line.visible = false;
    }
    if (objects.glowMesh) {
      objects.glowMesh.visible = false;
    }
    if (objects.labelSprite) {
      objects.labelSprite.visible = false;
    }
    if (objects.bitLinesGroup) {
      objects.bitLinesGroup.visible = false;
    }

    switch (mode) {
      case WireDisplayMode.BIT_LEVEL:
        if (this.config.enableBitLevel && segment.busWidth > 1) {
          // Show bit-level display
          if (!objects.bitLinesGroup) {
            this.createBitLevelDisplay(index, segment);
          }
          if (objects.bitLinesGroup) {
            objects.bitLinesGroup.visible = true;
          }
        } else {
          // Show main line for single-bit wires
          if (objects.lines[0]) {
            objects.lines[0].visible = true;
          }
        }
        if (this.config.enableGlow && objects.glowMesh && segment.switchingActivity > this.config.activityThreshold) {
          objects.glowMesh.visible = true;
        }
        break;

      case WireDisplayMode.AGGREGATE:
        if (this.config.enableAggregate) {
          // Show aggregate display
          const aggregateLine = objects.lines.find(l => l.userData.isAggregate);
          if (aggregateLine) {
            aggregateLine.visible = true;
          } else {
            this.createAggregateDisplay(index, segment);
          }
          if (objects.labelSprite && segment.busWidth > 1) {
            objects.labelSprite.visible = true;
          }
        } else {
          // Fallback to main line
          if (objects.lines[0]) {
            objects.lines[0].visible = true;
          }
        }
        break;

      case WireDisplayMode.HIDDEN:
        // Everything already hidden
        break;
    }
  }

  /**
   * Handle mouse hover for wire popup
   */
  handleHover(raycaster: THREE.Raycaster): WireHoverData | null {
    if (!this.config.enableHover) return null;

    const intersects = raycaster.intersectObjects(this.wireGroup.children, true);

    for (const intersect of intersects) {
      const obj = intersect.object;
      if (obj.userData.segmentIndex !== undefined) {
        const index = obj.userData.segmentIndex;
        const segment = this.wireSegments[index];
        if (!segment) continue;

        this.hoveredWireIndex = index;

        const hoverData = this.createHoverData(index, segment, intersect.point);

        if (this.onHoverCallback) {
          this.onHoverCallback(hoverData);
        }

        return hoverData;
      }
    }

    // No wire hovered
    if (this.hoveredWireIndex !== null) {
      this.hoveredWireIndex = null;
      if (this.onHoverCallback) {
        this.onHoverCallback(null);
      }
    }

    return null;
  }

  /**
   * Create hover data for popup display
   */
  private createHoverData(index: number, segment: WireSegment, position: THREE.Vector3): WireHoverData {
    const bitGrid: SignalState[] = [];
    for (let bit = 0; bit < 64; bit++) {
      if (bit < segment.busWidth) {
        const bitValue = (segment.currentValues >> BigInt(bit)) & BigInt(1);
        bitGrid.push(bitValue === BigInt(1) ? SignalState.HIGH : SignalState.LOW);
      } else {
        bitGrid.push(SignalState.HIGH_Z);
      }
    }

    return {
      segmentIndex: index,
      sourceGateId: segment.sourceGateId,
      targetGateId: segment.targetGateId,
      busWidth: segment.busWidth,
      values: segment.currentValues,
      hexValue: this.formatHexValue(segment.currentValues, segment.busWidth),
      binaryValue: segment.currentValues.toString(2).padStart(segment.busWidth, '0'),
      bitGrid,
      position: position.clone(),
    };
  }

  /**
   * Set hover callback
   */
  setOnHover(callback: (data: WireHoverData | null) => void): void {
    this.onHoverCallback = callback;
  }

  /**
   * Get the wire group for adding to scene
   */
  getGroup(): THREE.Group {
    return this.wireGroup;
  }

  /**
   * Update layout and rebuild wires
   */
  setLayout(layout: GateLayout): void {
    this.layout = layout;

    // Clear existing
    this.dispose();

    // Rebuild
    this.wireSegments = [];
    this.wireObjects.clear();
    this.bitWireGeometryCache.clear();
    this.createWires();
  }

  /**
   * Get wire segment by index
   */
  getSegment(index: number): WireSegment | undefined {
    return this.wireSegments[index];
  }

  /**
   * Get total wire count
   */
  getWireCount(): number {
    return this.wireSegments.length;
  }

  /**
   * Get configuration
   */
  getConfig(): WireRendererConfig {
    return { ...this.config };
  }

  /**
   * Update configuration
   */
  setConfig(config: Partial<WireRendererConfig>): void {
    this.config = { ...this.config, ...config };
  }

  /**
   * Dispose of all resources
   */
  dispose(): void {
    // Dispose wire objects
    for (const objects of this.wireObjects.values()) {
      for (const line of objects.lines) {
        line.geometry.dispose();
        (line.material as THREE.Material).dispose();
      }

      if (objects.glowMesh) {
        objects.glowMesh.geometry.dispose();
        (objects.glowMesh.material as THREE.Material).dispose();
      }

      if (objects.labelSprite) {
        objects.labelSprite.material.map?.dispose();
        objects.labelSprite.material.dispose();
      }

      if (objects.bitLinesGroup) {
        for (const child of objects.bitLinesGroup.children) {
          if (child instanceof THREE.Line) {
            child.geometry.dispose();
            (child.material as THREE.Material).dispose();
          }
        }
      }
    }

    // Dispose cached geometries
    for (const geom of this.bitWireGeometryCache.values()) {
      geom.dispose();
    }

    // Dispose materials
    for (const mat of this.wireMaterials.values()) {
      mat.dispose();
    }
    this.glowMaterial.dispose();
    this.aggregateMaterial.dispose();

    // Clear groups
    this.wireGroup.clear();
    this.glowGroup.clear();
    this.labelGroup.clear();

    // Clear data
    this.wireSegments = [];
    this.wireObjects.clear();
    this.bitWireGeometryCache.clear();
    this.onHoverCallback = null;
  }
}
