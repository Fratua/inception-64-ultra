// ABOUTME: Renders gate instances using Three.js instanced meshes.
// ABOUTME: Updates gate colors based on signal state and selection for visualization.

import * as THREE from 'three/webgpu';
import { GateDefinition, GateType, SignalState } from '../../core/simulation/GateTypes';
import { Netlist } from '../../core/simulation/Netlist';

// Signal state colors
const SIGNAL_COLORS = {
  [SignalState.LOW]: new THREE.Color(0x2233ff),     // Blue
  [SignalState.HIGH]: new THREE.Color(0xff3322),    // Red
  [SignalState.HIGH_Z]: new THREE.Color(0x888888),  // Gray
  [SignalState.UNKNOWN]: new THREE.Color(0xffff00), // Yellow
};

// Selection highlight colors
const SELECTION_COLOR = new THREE.Color(0xf0a000);  // Orange/amber for selection
const HOVER_COLOR = new THREE.Color(0x66ccff);      // Light blue for hover

// Gate type geometry sizes
const GATE_SIZES: Partial<Record<GateType, { width: number; height: number; depth: number }>> = {
  [GateType.INPUT]: { width: 0.6, height: 0.6, depth: 0.6 },
  [GateType.OUTPUT]: { width: 0.6, height: 0.6, depth: 0.6 },
  [GateType.NOT]: { width: 0.8, height: 0.8, depth: 0.8 },
  [GateType.AND]: { width: 1.0, height: 1.0, depth: 1.0 },
  [GateType.OR]: { width: 1.0, height: 1.0, depth: 1.0 },
  [GateType.XOR]: { width: 1.0, height: 1.0, depth: 1.0 },
};

// Scale multiplier for selected/hovered gates
const SELECTION_SCALE = 1.3;
const HOVER_SCALE = 1.15;

export interface GateLayout {
  positions: Map<number, THREE.Vector3>;
}

export class GateRenderer {
  private netlist: Netlist;
  private instancedMesh: THREE.InstancedMesh;
  private layout: GateLayout;

  private colorAttribute: THREE.InstancedBufferAttribute;
  private tempMatrix: THREE.Matrix4;
  private tempColor: THREE.Color;

  // Selection state
  private selectedGateId: number | null = null;
  private hoveredGateId: number | null = null;
  private currentStates: Uint32Array | null = null;

  constructor(netlist: Netlist, layout?: GateLayout) {
    this.netlist = netlist;
    this.layout = layout ?? this.createDefaultLayout();

    this.tempMatrix = new THREE.Matrix4();
    this.tempColor = new THREE.Color();

    // Create geometry (box for now, can be improved later)
    const geometry = new THREE.BoxGeometry(0.8, 0.8, 0.8);

    // Create material with proper shading
    const material = new THREE.MeshStandardMaterial({
      vertexColors: false,
      metalness: 0.3,
      roughness: 0.7,
    });

    // Create instanced mesh
    const gateCount = netlist.getGateCount();
    this.instancedMesh = new THREE.InstancedMesh(geometry, material, gateCount);

    // Create color buffer attribute - initialize to yellow (UNKNOWN state)
    const colors = new Float32Array(gateCount * 3);
    const unknownColor = SIGNAL_COLORS[SignalState.UNKNOWN];
    for (let i = 0; i < gateCount; i++) {
      colors[i * 3] = unknownColor.r;
      colors[i * 3 + 1] = unknownColor.g;
      colors[i * 3 + 2] = unknownColor.b;
    }
    this.colorAttribute = new THREE.InstancedBufferAttribute(colors, 3);
    this.instancedMesh.instanceColor = this.colorAttribute;

    // Set initial transforms
    this.updateTransforms();

    console.log(`GateRenderer: Created ${gateCount} gate instances`);
  }

  private createDefaultLayout(): GateLayout {
    const positions = new Map<number, THREE.Vector3>();
    const gates = this.netlist.gates;

    // Group gates by wave level
    const waveGroups = new Map<number, GateDefinition[]>();
    for (const gate of gates) {
      const level = gate.waveLevel;
      if (!waveGroups.has(level)) {
        waveGroups.set(level, []);
      }
      waveGroups.get(level)!.push(gate);
    }

    // Layout gates in a grid per wave level
    const spacing = 2.0;
    const levelSpacing = 4.0;

    for (const [level, gatesAtLevel] of waveGroups) {
      const countAtLevel = gatesAtLevel.length;
      const cols = Math.ceil(Math.sqrt(countAtLevel));

      for (let i = 0; i < gatesAtLevel.length; i++) {
        const gate = gatesAtLevel[i]!;
        const row = Math.floor(i / cols);
        const col = i % cols;

        const x = col * spacing - (cols * spacing) / 2;
        const y = 0;
        const z = level * levelSpacing;

        positions.set(gate.id, new THREE.Vector3(x, y, z));
      }
    }

    return { positions };
  }

  private updateTransforms(): void {
    const gates = this.netlist.gates;
    const tempPosition = new THREE.Vector3();
    const tempQuaternion = new THREE.Quaternion();
    const tempScale = new THREE.Vector3();

    for (let i = 0; i < gates.length; i++) {
      const gate = gates[i]!;
      const position = this.layout.positions.get(gate.id) ?? new THREE.Vector3();

      // Get size based on gate type
      const size = GATE_SIZES[gate.type] ?? { width: 0.8, height: 0.8, depth: 0.8 };

      tempPosition.copy(position);
      tempQuaternion.identity();
      tempScale.set(size.width, size.height, size.depth);

      this.tempMatrix.compose(tempPosition, tempQuaternion, tempScale);
      this.instancedMesh.setMatrixAt(i, this.tempMatrix);
    }

    this.instancedMesh.instanceMatrix.needsUpdate = true;
  }

  updateColors(signalStates: Uint32Array): void {
    this.currentStates = signalStates;
    this.applyColors();
  }

  private applyColors(): void {
    if (!this.currentStates) return;

    for (let i = 0; i < this.currentStates.length; i++) {
      const state = this.currentStates[i] as SignalState;
      let color = SIGNAL_COLORS[state] ?? SIGNAL_COLORS[SignalState.UNKNOWN];

      // Apply selection/hover highlighting
      if (i === this.selectedGateId) {
        // Blend selection color with signal color
        color = this.blendColors(color, SELECTION_COLOR, 0.6);
      } else if (i === this.hoveredGateId) {
        // Blend hover color with signal color
        color = this.blendColors(color, HOVER_COLOR, 0.4);
      }

      this.colorAttribute.setXYZ(i, color.r, color.g, color.b);
    }

    this.colorAttribute.needsUpdate = true;

    // Update transforms for selected/hovered gates (scale effect)
    this.updateSelectionTransforms();
  }

  private blendColors(base: THREE.Color, highlight: THREE.Color, factor: number): THREE.Color {
    return new THREE.Color(
      base.r * (1 - factor) + highlight.r * factor,
      base.g * (1 - factor) + highlight.g * factor,
      base.b * (1 - factor) + highlight.b * factor
    );
  }

  private updateSelectionTransforms(): void {
    const gates = this.netlist.gates;
    const tempPosition = new THREE.Vector3();
    const tempQuaternion = new THREE.Quaternion();
    const tempScale = new THREE.Vector3();

    for (let i = 0; i < gates.length; i++) {
      const gate = gates[i]!;
      const position = this.layout.positions.get(gate.id) ?? new THREE.Vector3();
      const baseSize = GATE_SIZES[gate.type] ?? { width: 0.8, height: 0.8, depth: 0.8 };

      let scaleFactor = 1.0;
      if (i === this.selectedGateId) {
        scaleFactor = SELECTION_SCALE;
      } else if (i === this.hoveredGateId) {
        scaleFactor = HOVER_SCALE;
      }

      tempPosition.copy(position);
      tempQuaternion.identity();
      tempScale.set(
        baseSize.width * scaleFactor,
        baseSize.height * scaleFactor,
        baseSize.depth * scaleFactor
      );

      this.tempMatrix.compose(tempPosition, tempQuaternion, tempScale);
      this.instancedMesh.setMatrixAt(i, this.tempMatrix);
    }

    this.instancedMesh.instanceMatrix.needsUpdate = true;
  }

  setSelectedGate(gateId: number | null): void {
    if (this.selectedGateId === gateId) return;
    this.selectedGateId = gateId;
    this.applyColors();
  }

  setHoveredGate(gateId: number | null): void {
    if (this.hoveredGateId === gateId) return;
    this.hoveredGateId = gateId;
    this.applyColors();
  }

  getSelectedGateId(): number | null {
    return this.selectedGateId;
  }

  getHoveredGateId(): number | null {
    return this.hoveredGateId;
  }

  getMesh(): THREE.InstancedMesh {
    return this.instancedMesh;
  }

  getLayout(): GateLayout {
    return this.layout;
  }

  setLayout(layout: GateLayout): void {
    this.layout = layout;
    this.updateTransforms();
  }

  getGateAtPosition(raycaster: THREE.Raycaster): GateDefinition | null {
    const intersects = raycaster.intersectObject(this.instancedMesh);
    if (intersects.length > 0 && intersects[0]!.instanceId !== undefined) {
      return this.netlist.gates[intersects[0]!.instanceId] ?? null;
    }
    return null;
  }

  dispose(): void {
    this.instancedMesh.geometry.dispose();
    (this.instancedMesh.material as THREE.Material).dispose();
  }
}
