// ABOUTME: Generates mesh geometries for different LOD levels.
// ABOUTME: Creates optimized geometries from full detail to instanced points.

import * as THREE from 'three/webgpu';
import { LODLevel, LODLevelConfig } from './LODManager';
import { GateType } from '../../core/simulation/GateTypes';

/**
 * Geometry set for a specific gate type at all LOD levels.
 */
export interface GateLODGeometries {
  /** Gate type these geometries represent */
  gateType: GateType;
  /** Geometries for each LOD level */
  geometries: Map<LODLevel, THREE.BufferGeometry>;
  /** Materials for each LOD level */
  materials: Map<LODLevel, THREE.Material>;
}

/**
 * Options for mesh generation.
 */
export interface MeshLODGeneratorOptions {
  /** Base size for gates */
  baseSize?: number;
  /** Enable flat shading at lower LOD levels */
  flatShadingAtLowLOD?: boolean;
  /** Point size for LOD4 */
  pointSize?: number;
  /** Heat map block size for LOD5 */
  heatMapBlockSize?: number;
}

const DEFAULT_OPTIONS: Required<MeshLODGeneratorOptions> = {
  baseSize: 1.0,
  flatShadingAtLowLOD: true,
  pointSize: 2.0,
  heatMapBlockSize: 10.0,
};

/**
 * Gate type to visual representation mapping.
 */
interface GateVisualConfig {
  /** Number of segments for detailed geometry */
  segments: number;
  /** Base color */
  color: number;
  /** Shape type */
  shape: 'box' | 'cylinder' | 'sphere' | 'cone' | 'wedge';
}

const GATE_VISUAL_CONFIGS: Partial<Record<GateType, GateVisualConfig>> = {
  [GateType.INPUT]: { segments: 8, color: 0x4488ff, shape: 'sphere' },
  [GateType.OUTPUT]: { segments: 8, color: 0xff8844, shape: 'sphere' },
  [GateType.NOT]: { segments: 8, color: 0xff4444, shape: 'cone' },
  [GateType.AND]: { segments: 6, color: 0x44ff44, shape: 'box' },
  [GateType.NAND]: { segments: 6, color: 0x88ff44, shape: 'box' },
  [GateType.OR]: { segments: 8, color: 0x4444ff, shape: 'wedge' },
  [GateType.NOR]: { segments: 8, color: 0x8844ff, shape: 'wedge' },
  [GateType.XOR]: { segments: 8, color: 0xff44ff, shape: 'wedge' },
  [GateType.XNOR]: { segments: 8, color: 0xff88ff, shape: 'wedge' },
  [GateType.BUF]: { segments: 4, color: 0x888888, shape: 'cylinder' },
  [GateType.DFF]: { segments: 6, color: 0xffff44, shape: 'box' },
  [GateType.LATCH]: { segments: 6, color: 0xffcc44, shape: 'box' },
  [GateType.MUX]: { segments: 8, color: 0x44ffff, shape: 'cylinder' },
  [GateType.TRI]: { segments: 4, color: 0xaaaaaa, shape: 'cone' },
};

const DEFAULT_VISUAL_CONFIG: GateVisualConfig = {
  segments: 4,
  color: 0x888888,
  shape: 'box',
};

/**
 * Generates mesh geometries optimized for each LOD level.
 * Pre-generates all geometries at initialization for fast runtime switching.
 */
export class MeshLODGenerator {
  private options: Required<MeshLODGeneratorOptions>;
  private geometryCache: Map<string, GateLODGeometries> = new Map();

  // Shared geometries for instancing
  private sharedGeometries: Map<LODLevel, THREE.BufferGeometry> = new Map();
  private sharedMaterials: Map<LODLevel, THREE.Material> = new Map();

  constructor(options: MeshLODGeneratorOptions = {}) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
    this.initializeSharedGeometries();
  }

  /**
   * Initialize shared geometries used across all gate types at each LOD level.
   */
  private initializeSharedGeometries(): void {
    const size = this.options.baseSize;

    // LOD0: Full detail box (will be differentiated by gate type)
    this.sharedGeometries.set(LODLevel.LOD0_FULL, new THREE.BoxGeometry(size, size, size, 4, 4, 4));

    // LOD1: Simplified box
    this.sharedGeometries.set(LODLevel.LOD1_SIMPLIFIED, new THREE.BoxGeometry(size, size, size, 2, 2, 2));

    // LOD2: Low-poly box
    this.sharedGeometries.set(LODLevel.LOD2_LOWPOLY, new THREE.BoxGeometry(size, size, size, 1, 1, 1));

    // LOD3: Simple cube (1 segment)
    this.sharedGeometries.set(LODLevel.LOD3_CUBES, new THREE.BoxGeometry(size, size, size, 1, 1, 1));

    // LOD4: Point sprite geometry
    const pointGeometry = new THREE.BufferGeometry();
    pointGeometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3));
    this.sharedGeometries.set(LODLevel.LOD4_POINTS, pointGeometry);

    // LOD5: Heat map block (larger, aggregated)
    const blockSize = this.options.heatMapBlockSize;
    this.sharedGeometries.set(LODLevel.LOD5_HEATMAP, new THREE.BoxGeometry(blockSize, blockSize, blockSize, 1, 1, 1));

    // Create shared materials
    this.createSharedMaterials();
  }

  /**
   * Create shared materials for each LOD level.
   */
  private createSharedMaterials(): void {
    // LOD0: Full material with shading
    this.sharedMaterials.set(LODLevel.LOD0_FULL, new THREE.MeshStandardMaterial({
      vertexColors: false,
      metalness: 0.3,
      roughness: 0.7,
    }));

    // LOD1: Standard material, slightly less detailed
    this.sharedMaterials.set(LODLevel.LOD1_SIMPLIFIED, new THREE.MeshStandardMaterial({
      vertexColors: false,
      metalness: 0.2,
      roughness: 0.8,
    }));

    // LOD2: Lambert material (cheaper)
    this.sharedMaterials.set(LODLevel.LOD2_LOWPOLY, new THREE.MeshLambertMaterial({
      vertexColors: false,
      flatShading: this.options.flatShadingAtLowLOD,
    }));

    // LOD3: Basic material (very cheap)
    this.sharedMaterials.set(LODLevel.LOD3_CUBES, new THREE.MeshBasicMaterial({
      vertexColors: false,
    }));

    // LOD4: Point material
    this.sharedMaterials.set(LODLevel.LOD4_POINTS, new THREE.PointsMaterial({
      size: this.options.pointSize,
      vertexColors: true,
      sizeAttenuation: true,
    }));

    // LOD5: Basic material for heat blocks
    this.sharedMaterials.set(LODLevel.LOD5_HEATMAP, new THREE.MeshBasicMaterial({
      vertexColors: false,
      transparent: true,
      opacity: 0.8,
    }));
  }

  /**
   * Get or create LOD geometries for a specific gate type.
   */
  getGeometriesForGateType(gateType: GateType): GateLODGeometries {
    const cacheKey = `gate_${gateType}`;

    if (this.geometryCache.has(cacheKey)) {
      return this.geometryCache.get(cacheKey)!;
    }

    const geometries = this.createGeometriesForGateType(gateType);
    this.geometryCache.set(cacheKey, geometries);
    return geometries;
  }

  /**
   * Create LOD geometries for a specific gate type.
   */
  private createGeometriesForGateType(gateType: GateType): GateLODGeometries {
    const config = GATE_VISUAL_CONFIGS[gateType] ?? DEFAULT_VISUAL_CONFIG;
    const size = this.options.baseSize;

    const geometries = new Map<LODLevel, THREE.BufferGeometry>();
    const materials = new Map<LODLevel, THREE.Material>();

    // LOD0: Full detail, gate-type-specific shape
    geometries.set(LODLevel.LOD0_FULL, this.createDetailedGeometry(config, size));
    materials.set(LODLevel.LOD0_FULL, this.createMaterialWithColor(LODLevel.LOD0_FULL, config.color));

    // LOD1: Simplified version of the shape
    geometries.set(LODLevel.LOD1_SIMPLIFIED, this.createSimplifiedGeometry(config, size));
    materials.set(LODLevel.LOD1_SIMPLIFIED, this.createMaterialWithColor(LODLevel.LOD1_SIMPLIFIED, config.color));

    // LOD2-5: Use shared geometries with colored materials
    for (const level of [LODLevel.LOD2_LOWPOLY, LODLevel.LOD3_CUBES, LODLevel.LOD4_POINTS, LODLevel.LOD5_HEATMAP]) {
      geometries.set(level, this.sharedGeometries.get(level)!);
      materials.set(level, this.createMaterialWithColor(level, config.color));
    }

    return {
      gateType,
      geometries,
      materials,
    };
  }

  /**
   * Create detailed geometry based on gate visual config.
   */
  private createDetailedGeometry(config: GateVisualConfig, size: number): THREE.BufferGeometry {
    const segments = config.segments;

    switch (config.shape) {
      case 'box':
        return new THREE.BoxGeometry(size, size, size, segments, segments, segments);

      case 'cylinder':
        return new THREE.CylinderGeometry(size / 2, size / 2, size, segments, 2);

      case 'sphere':
        return new THREE.SphereGeometry(size / 2, segments, segments);

      case 'cone':
        return new THREE.ConeGeometry(size / 2, size, segments);

      case 'wedge':
        return this.createWedgeGeometry(size, segments);

      default:
        return new THREE.BoxGeometry(size, size, size, segments, segments, segments);
    }
  }

  /**
   * Create simplified geometry (fewer segments).
   */
  private createSimplifiedGeometry(config: GateVisualConfig, size: number): THREE.BufferGeometry {
    const segments = Math.max(2, Math.floor(config.segments / 2));

    switch (config.shape) {
      case 'box':
        return new THREE.BoxGeometry(size, size, size, 2, 2, 2);

      case 'cylinder':
        return new THREE.CylinderGeometry(size / 2, size / 2, size, segments, 1);

      case 'sphere':
        return new THREE.SphereGeometry(size / 2, segments, segments);

      case 'cone':
        return new THREE.ConeGeometry(size / 2, size, segments);

      case 'wedge':
        return this.createWedgeGeometry(size, 2);

      default:
        return new THREE.BoxGeometry(size, size, size, 2, 2, 2);
    }
  }

  /**
   * Create a wedge-shaped geometry for OR/XOR gates.
   */
  private createWedgeGeometry(size: number, _segments: number): THREE.BufferGeometry {
    // Create a custom wedge shape
    const shape = new THREE.Shape();
    const half = size / 2;

    shape.moveTo(-half, -half);
    shape.lineTo(half, 0);
    shape.lineTo(-half, half);
    shape.lineTo(-half, -half);

    const extrudeSettings = {
      steps: 1,
      depth: size,
      bevelEnabled: false,
    };

    const geometry = new THREE.ExtrudeGeometry(shape, extrudeSettings);
    geometry.center();

    return geometry;
  }

  /**
   * Create a material with a specific color for a LOD level.
   */
  private createMaterialWithColor(level: LODLevel, color: number): THREE.Material {
    const baseMaterial = this.sharedMaterials.get(level)!;

    // Clone the material and set the color
    const material = baseMaterial.clone();

    if (material instanceof THREE.MeshStandardMaterial ||
        material instanceof THREE.MeshLambertMaterial ||
        material instanceof THREE.MeshBasicMaterial) {
      material.color.setHex(color);
    }

    return material;
  }

  /**
   * Get the shared geometry for a LOD level.
   */
  getSharedGeometry(level: LODLevel): THREE.BufferGeometry {
    return this.sharedGeometries.get(level)!;
  }

  /**
   * Get the shared material for a LOD level.
   */
  getSharedMaterial(level: LODLevel): THREE.Material {
    return this.sharedMaterials.get(level)!;
  }

  /**
   * Create an instanced mesh for a specific LOD level.
   * @param level LOD level
   * @param maxInstances Maximum number of instances
   * @param gateType Optional gate type for type-specific geometry
   */
  createInstancedMesh(level: LODLevel, maxInstances: number, gateType?: GateType): THREE.InstancedMesh {
    let geometry: THREE.BufferGeometry;
    let material: THREE.Material;

    if (gateType !== undefined) {
      const lodGeometries = this.getGeometriesForGateType(gateType);
      geometry = lodGeometries.geometries.get(level)!;
      material = lodGeometries.materials.get(level)!;
    } else {
      geometry = this.getSharedGeometry(level);
      material = this.getSharedMaterial(level);
    }

    const mesh = new THREE.InstancedMesh(geometry, material, maxInstances);
    mesh.count = 0; // Start with no visible instances
    mesh.frustumCulled = false; // We do our own culling

    return mesh;
  }

  /**
   * Create point cloud for LOD4 rendering.
   */
  createPointCloud(maxPoints: number): THREE.Points {
    const geometry = new THREE.BufferGeometry();

    // Pre-allocate buffers
    const positions = new Float32Array(maxPoints * 3);
    const colors = new Float32Array(maxPoints * 3);

    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.setDrawRange(0, 0);

    const material = this.sharedMaterials.get(LODLevel.LOD4_POINTS)! as THREE.PointsMaterial;

    return new THREE.Points(geometry, material.clone());
  }

  /**
   * Create heat map mesh for LOD5 rendering.
   * Uses larger blocks to represent aggregated gate activity.
   */
  createHeatMapMesh(maxBlocks: number): THREE.InstancedMesh {
    const geometry = this.getSharedGeometry(LODLevel.LOD5_HEATMAP);
    const material = this.getSharedMaterial(LODLevel.LOD5_HEATMAP).clone();

    const mesh = new THREE.InstancedMesh(geometry, material, maxBlocks);
    mesh.count = 0;
    mesh.frustumCulled = false;

    // Add instance color attribute
    const colors = new Float32Array(maxBlocks * 3);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(colors, 3);

    return mesh;
  }

  /**
   * Get vertex count for a specific LOD level geometry.
   */
  getVertexCount(level: LODLevel): number {
    const geometry = this.sharedGeometries.get(level);
    if (!geometry) return 0;

    const position = geometry.getAttribute('position');
    return position ? position.count : 0;
  }

  /**
   * Get triangle count for a specific LOD level geometry.
   */
  getTriangleCount(level: LODLevel): number {
    const geometry = this.sharedGeometries.get(level);
    if (!geometry) return 0;

    const index = geometry.getIndex();
    if (index) {
      return index.count / 3;
    }

    const position = geometry.getAttribute('position');
    return position ? position.count / 3 : 0;
  }

  /**
   * Dispose of all cached geometries and materials.
   */
  dispose(): void {
    // Dispose cached geometries
    for (const lodGeometries of this.geometryCache.values()) {
      for (const geometry of lodGeometries.geometries.values()) {
        geometry.dispose();
      }
      for (const material of lodGeometries.materials.values()) {
        material.dispose();
      }
    }
    this.geometryCache.clear();

    // Dispose shared geometries
    for (const geometry of this.sharedGeometries.values()) {
      geometry.dispose();
    }
    this.sharedGeometries.clear();

    // Dispose shared materials
    for (const material of this.sharedMaterials.values()) {
      material.dispose();
    }
    this.sharedMaterials.clear();
  }
}

/**
 * Singleton instance for global mesh LOD generator.
 */
let globalMeshLODGenerator: MeshLODGenerator | null = null;

/**
 * Get the global mesh LOD generator instance.
 */
export function getMeshLODGenerator(): MeshLODGenerator {
  if (!globalMeshLODGenerator) {
    globalMeshLODGenerator = new MeshLODGenerator();
  }
  return globalMeshLODGenerator;
}

/**
 * Reset the global mesh LOD generator.
 */
export function resetMeshLODGenerator(): void {
  if (globalMeshLODGenerator) {
    globalMeshLODGenerator.dispose();
    globalMeshLODGenerator = null;
  }
}
