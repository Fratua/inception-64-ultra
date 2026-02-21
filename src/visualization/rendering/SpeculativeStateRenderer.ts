// ABOUTME: Renders speculative state with visual distinction from committed state.
// ABOUTME: Provides translucent rendering and outline modes for RAT, cache, store buffer, and ROB.

import * as THREE from 'three/webgpu';

/**
 * Types of speculative structures that can be visualized.
 */
export enum SpeculativeStructureType {
  RAT_ENTRY = 'rat_entry',           // Register Alias Table entry
  CACHE_LINE = 'cache_line',         // Speculative cache line
  STORE_BUFFER = 'store_buffer',     // Store buffer entry
  ROB_ENTRY = 'rob_entry',           // Reorder buffer entry
  LOAD_QUEUE = 'load_queue',         // Load queue entry
  BRANCH_CHECKPOINT = 'branch_checkpoint', // Branch checkpoint
}

/**
 * Visual style for speculative rendering.
 */
export enum SpeculativeRenderMode {
  TRANSLUCENT = 'translucent',   // Semi-transparent fill
  OUTLINE = 'outline',           // Outline only (wireframe)
  DASHED = 'dashed',             // Dashed outline
  PULSING = 'pulsing',           // Pulsing opacity
}

/**
 * Configuration for speculative state rendering.
 */
export interface SpeculativeRenderConfig {
  /** Base opacity for translucent mode (0-1) */
  baseOpacity?: number;
  /** Outline color */
  outlineColor?: number;
  /** Outline width */
  outlineWidth?: number;
  /** Pulse speed (cycles per second) */
  pulseSpeed?: number;
  /** Pulse amplitude (0-1) */
  pulseAmplitude?: number;
  /** Whether to show speculation depth indicator */
  showDepthIndicator?: boolean;
  /** Maximum speculation depth to visualize */
  maxSpeculationDepth?: number;
}

const DEFAULT_CONFIG: Required<SpeculativeRenderConfig> = {
  baseOpacity: 0.5,
  outlineColor: 0xffaa00,
  outlineWidth: 2,
  pulseSpeed: 1.5,
  pulseAmplitude: 0.3,
  showDepthIndicator: true,
  maxSpeculationDepth: 8,
};

/**
 * Colors for different speculation depths.
 * Deeper speculation = warmer colors (more risk).
 */
export const SPECULATION_DEPTH_COLORS: number[] = [
  0x44ff44,  // Depth 0: Green (safe)
  0x88ff44,  // Depth 1: Yellow-green
  0xccff44,  // Depth 2: Yellow
  0xffff44,  // Depth 3: Bright yellow
  0xffcc44,  // Depth 4: Orange-yellow
  0xff8844,  // Depth 5: Orange
  0xff4444,  // Depth 6: Red-orange
  0xff0044,  // Depth 7+: Red (high risk)
];

/**
 * Data for a speculative structure instance.
 */
export interface SpeculativeStructure {
  /** Unique identifier */
  id: number;
  /** Structure type */
  type: SpeculativeStructureType;
  /** Speculation depth (branch nesting level) */
  speculationDepth: number;
  /** Branch checkpoint this depends on */
  checkpointId: number;
  /** Whether currently active */
  active: boolean;
  /** Associated 3D object */
  object: THREE.Object3D;
  /** Original material (for restoration) */
  originalMaterial?: THREE.Material | THREE.Material[];
  /** Speculative material */
  speculativeMaterial?: THREE.Material;
}

/**
 * Outline pass material for speculative structures.
 */
function createOutlineMaterial(color: number, width: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uOpacity: { value: 1.0 },
      uTime: { value: 0 },
    },
    vertexShader: `
      uniform float uTime;
      varying vec3 vNormal;

      void main() {
        vNormal = normalize(normalMatrix * normal);
        vec3 pos = position + normal * 0.05; // Slight expansion for outline
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec3 vNormal;

      void main() {
        // Edge detection based on normal angle to camera
        float edge = 1.0 - abs(dot(vNormal, vec3(0.0, 0.0, 1.0)));
        edge = smoothstep(0.4, 0.8, edge);
        gl_FragColor = vec4(uColor, edge * uOpacity);
      }
    `,
    transparent: true,
    side: THREE.BackSide,
    depthWrite: false,
  });
}

/**
 * Creates a translucent material for speculative rendering.
 */
function createTranslucentMaterial(baseColor: number, opacity: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: baseColor,
    transparent: true,
    opacity: opacity,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

/**
 * Creates a dashed line material for speculative outlines.
 */
function createDashedMaterial(color: number): THREE.LineDashedMaterial {
  return new THREE.LineDashedMaterial({
    color: color,
    dashSize: 0.5,
    gapSize: 0.25,
    transparent: true,
    opacity: 0.8,
  });
}

/**
 * Renderer for speculative CPU state visualization.
 * Applies visual distinction to structures that depend on unresolved branches.
 */
export class SpeculativeStateRenderer {
  private config: Required<SpeculativeRenderConfig>;
  private renderMode: SpeculativeRenderMode = SpeculativeRenderMode.TRANSLUCENT;

  // Tracked speculative structures
  private structures: Map<number, SpeculativeStructure> = new Map();
  private nextId: number = 0;

  // Shared materials
  private outlineMaterial: THREE.ShaderMaterial | null = null;
  private dashedMaterial: THREE.LineDashedMaterial | null = null;
  private translucentMaterials: Map<number, THREE.MeshStandardMaterial> = new Map();

  // Animation state
  private time: number = 0;

  // Depth color cache
  private depthColors: THREE.Color[] = [];

  constructor(config: SpeculativeRenderConfig = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.initializeMaterials();
    this.initializeDepthColors();
  }

  /**
   * Initialize shared materials.
   */
  private initializeMaterials(): void {
    this.outlineMaterial = createOutlineMaterial(
      this.config.outlineColor,
      this.config.outlineWidth
    );

    this.dashedMaterial = createDashedMaterial(this.config.outlineColor);
  }

  /**
   * Initialize depth color cache.
   */
  private initializeDepthColors(): void {
    this.depthColors = SPECULATION_DEPTH_COLORS.map(hex => new THREE.Color(hex));
  }

  /**
   * Get color for a given speculation depth.
   */
  getDepthColor(depth: number): THREE.Color {
    const clampedDepth = Math.min(depth, this.depthColors.length - 1);
    return this.depthColors[clampedDepth]!;
  }

  /**
   * Set the render mode for speculative structures.
   */
  setRenderMode(mode: SpeculativeRenderMode): void {
    this.renderMode = mode;

    // Update all active structures
    for (const structure of this.structures.values()) {
      if (structure.active) {
        this.applySpeculativeRendering(structure);
      }
    }
  }

  /**
   * Get the current render mode.
   */
  getRenderMode(): SpeculativeRenderMode {
    return this.renderMode;
  }

  /**
   * Register a structure as speculative.
   */
  registerSpeculative(
    object: THREE.Object3D,
    type: SpeculativeStructureType,
    speculationDepth: number,
    checkpointId: number
  ): number {
    const id = this.nextId++;

    // Store original material if it's a mesh
    let originalMaterial: THREE.Material | THREE.Material[] | undefined;
    if (object instanceof THREE.Mesh) {
      originalMaterial = object.material;
    }

    const structure: SpeculativeStructure = {
      id,
      type,
      speculationDepth,
      checkpointId,
      active: true,
      object,
      originalMaterial,
    };

    this.structures.set(id, structure);

    // Apply speculative rendering
    this.applySpeculativeRendering(structure);

    return id;
  }

  /**
   * Unregister a structure from speculative rendering.
   */
  unregisterSpeculative(id: number): void {
    const structure = this.structures.get(id);
    if (!structure) {
      return;
    }

    // Restore original material
    this.restoreOriginalRendering(structure);

    this.structures.delete(id);
  }

  /**
   * Mark a structure as committed (no longer speculative).
   */
  markCommitted(id: number): void {
    const structure = this.structures.get(id);
    if (!structure) {
      return;
    }

    structure.active = false;
    this.restoreOriginalRendering(structure);
  }

  /**
   * Mark all structures depending on a checkpoint as flushed.
   */
  flushByCheckpoint(checkpointId: number): SpeculativeStructure[] {
    const flushed: SpeculativeStructure[] = [];

    for (const structure of this.structures.values()) {
      if (structure.checkpointId === checkpointId && structure.active) {
        flushed.push(structure);
        this.restoreOriginalRendering(structure);
        structure.active = false;
      }
    }

    return flushed;
  }

  /**
   * Apply speculative rendering to a structure.
   */
  private applySpeculativeRendering(structure: SpeculativeStructure): void {
    if (!(structure.object instanceof THREE.Mesh)) {
      return;
    }

    const mesh = structure.object as THREE.Mesh;
    const depthColor = this.getDepthColor(structure.speculationDepth);

    switch (this.renderMode) {
      case SpeculativeRenderMode.TRANSLUCENT: {
        // Get or create translucent material for this depth
        const colorHex = depthColor.getHex();
        let material = this.translucentMaterials.get(colorHex);
        if (!material) {
          material = createTranslucentMaterial(colorHex, this.config.baseOpacity);
          this.translucentMaterials.set(colorHex, material);
        }
        structure.speculativeMaterial = material;
        mesh.material = material;
        break;
      }

      case SpeculativeRenderMode.OUTLINE: {
        // Create outline by adding a second mesh with outline material
        const outlineMesh = new THREE.Mesh(mesh.geometry, this.outlineMaterial!.clone());
        outlineMesh.name = 'speculative_outline';
        outlineMesh.scale.setScalar(1.05);
        mesh.add(outlineMesh);

        // Also make the base mesh slightly translucent
        if (mesh.material instanceof THREE.MeshStandardMaterial) {
          mesh.material = mesh.material.clone();
          mesh.material.transparent = true;
          mesh.material.opacity = 0.7;
        }
        break;
      }

      case SpeculativeRenderMode.DASHED: {
        // Create wireframe edges with dashed material
        const edges = new THREE.EdgesGeometry(mesh.geometry);
        const line = new THREE.LineSegments(edges, this.dashedMaterial!.clone());
        line.name = 'speculative_dashed';
        line.computeLineDistances();
        mesh.add(line);

        // Make base mesh translucent
        if (mesh.material instanceof THREE.MeshStandardMaterial) {
          mesh.material = mesh.material.clone();
          mesh.material.transparent = true;
          mesh.material.opacity = 0.5;
        }
        break;
      }

      case SpeculativeRenderMode.PULSING: {
        // Use translucent material that will be animated
        const colorHex = depthColor.getHex();
        const material = createTranslucentMaterial(colorHex, this.config.baseOpacity);
        structure.speculativeMaterial = material;
        mesh.material = material;
        break;
      }
    }
  }

  /**
   * Restore original rendering for a structure.
   */
  private restoreOriginalRendering(structure: SpeculativeStructure): void {
    if (!(structure.object instanceof THREE.Mesh)) {
      return;
    }

    const mesh = structure.object as THREE.Mesh;

    // Remove outline/dashed children
    const toRemove: THREE.Object3D[] = [];
    mesh.traverse((child) => {
      if (child.name === 'speculative_outline' || child.name === 'speculative_dashed') {
        toRemove.push(child);
      }
    });
    for (const child of toRemove) {
      mesh.remove(child);
      if (child instanceof THREE.Mesh || child instanceof THREE.LineSegments) {
        child.geometry.dispose();
        if (child.material instanceof THREE.Material) {
          child.material.dispose();
        }
      }
    }

    // Restore original material
    if (structure.originalMaterial) {
      mesh.material = structure.originalMaterial;
    }

    // Dispose speculative material
    if (structure.speculativeMaterial) {
      structure.speculativeMaterial.dispose();
      structure.speculativeMaterial = undefined;
    }
  }

  /**
   * Update animation (for pulsing mode).
   * @param deltaTime Time since last update in seconds
   */
  update(deltaTime: number): void {
    this.time += deltaTime;

    if (this.renderMode !== SpeculativeRenderMode.PULSING) {
      return;
    }

    // Update pulsing opacity
    const { pulseSpeed, pulseAmplitude, baseOpacity } = this.config;
    const pulse = Math.sin(this.time * Math.PI * 2 * pulseSpeed);
    const opacity = baseOpacity + pulse * pulseAmplitude;

    for (const structure of this.structures.values()) {
      if (!structure.active || !structure.speculativeMaterial) {
        continue;
      }

      if (structure.speculativeMaterial instanceof THREE.MeshStandardMaterial) {
        structure.speculativeMaterial.opacity = Math.max(0.2, Math.min(1.0, opacity));
      }
    }
  }

  /**
   * Get all structures of a specific type.
   */
  getStructuresByType(type: SpeculativeStructureType): SpeculativeStructure[] {
    const result: SpeculativeStructure[] = [];
    for (const structure of this.structures.values()) {
      if (structure.type === type && structure.active) {
        result.push(structure);
      }
    }
    return result;
  }

  /**
   * Get all structures at a specific speculation depth.
   */
  getStructuresByDepth(depth: number): SpeculativeStructure[] {
    const result: SpeculativeStructure[] = [];
    for (const structure of this.structures.values()) {
      if (structure.speculationDepth === depth && structure.active) {
        result.push(structure);
      }
    }
    return result;
  }

  /**
   * Get the count of active speculative structures.
   */
  getActiveCount(): number {
    let count = 0;
    for (const structure of this.structures.values()) {
      if (structure.active) {
        count++;
      }
    }
    return count;
  }

  /**
   * Get the maximum speculation depth among active structures.
   */
  getMaxActiveDepth(): number {
    let maxDepth = 0;
    for (const structure of this.structures.values()) {
      if (structure.active && structure.speculationDepth > maxDepth) {
        maxDepth = structure.speculationDepth;
      }
    }
    return maxDepth;
  }

  /**
   * Update speculation depth for a structure.
   */
  updateSpeculationDepth(id: number, newDepth: number): void {
    const structure = this.structures.get(id);
    if (!structure || !structure.active) {
      return;
    }

    structure.speculationDepth = newDepth;

    // Re-apply rendering with new depth color
    if (this.renderMode === SpeculativeRenderMode.TRANSLUCENT ||
        this.renderMode === SpeculativeRenderMode.PULSING) {
      this.applySpeculativeRendering(structure);
    }
  }

  /**
   * Update configuration.
   */
  updateConfig(config: Partial<SpeculativeRenderConfig>): void {
    this.config = { ...this.config, ...config };

    // Update shared materials
    if (config.outlineColor !== undefined && this.outlineMaterial) {
      (this.outlineMaterial.uniforms['uColor']!.value as THREE.Color).setHex(config.outlineColor);
    }

    if (config.outlineColor !== undefined && this.dashedMaterial) {
      this.dashedMaterial.color.setHex(config.outlineColor);
    }
  }

  /**
   * Clear all speculative structures.
   */
  clear(): void {
    for (const structure of this.structures.values()) {
      this.restoreOriginalRendering(structure);
    }
    this.structures.clear();
  }

  /**
   * Dispose of all resources.
   */
  dispose(): void {
    this.clear();

    if (this.outlineMaterial) {
      this.outlineMaterial.dispose();
      this.outlineMaterial = null;
    }

    if (this.dashedMaterial) {
      this.dashedMaterial.dispose();
      this.dashedMaterial = null;
    }

    for (const material of this.translucentMaterials.values()) {
      material.dispose();
    }
    this.translucentMaterials.clear();
  }
}

/**
 * Singleton instance for global speculative state renderer.
 */
let globalSpeculativeRenderer: SpeculativeStateRenderer | null = null;

/**
 * Get the global speculative state renderer instance.
 */
export function getSpeculativeStateRenderer(): SpeculativeStateRenderer {
  if (!globalSpeculativeRenderer) {
    globalSpeculativeRenderer = new SpeculativeStateRenderer();
  }
  return globalSpeculativeRenderer;
}

/**
 * Reset the global speculative state renderer.
 */
export function resetSpeculativeStateRenderer(): void {
  if (globalSpeculativeRenderer) {
    globalSpeculativeRenderer.dispose();
    globalSpeculativeRenderer = null;
  }
}
