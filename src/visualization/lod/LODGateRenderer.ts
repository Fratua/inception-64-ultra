// ABOUTME: LOD-aware gate renderer for rendering millions of gates efficiently.
// ABOUTME: Integrates LOD management, mesh generation, and frustum culling.

import * as THREE from 'three/webgpu';
import { Netlist } from '../../core/simulation/Netlist';
import { GateDefinition, GateType, SignalState } from '../../core/simulation/GateTypes';
import { LODLevel, LODManager, getLODManager } from './LODManager';
import { MeshLODGenerator, getMeshLODGenerator } from './MeshLODGenerator';
import { FrustumCuller, BVHItem, getFrustumCuller } from '../culling/FrustumCuller';

/**
 * Signal state colors for gate rendering.
 */
const SIGNAL_COLORS = {
  [SignalState.LOW]: new THREE.Color(0x2233ff),     // Blue
  [SignalState.HIGH]: new THREE.Color(0xff3322),    // Red
  [SignalState.HIGH_Z]: new THREE.Color(0x888888),  // Gray
  [SignalState.UNKNOWN]: new THREE.Color(0xffff00), // Yellow
};

/**
 * Layout information for gates in the LOD renderer.
 */
export interface LODGateLayout {
  positions: Map<number, THREE.Vector3>;
}

/**
 * Statistics about LOD rendering.
 */
export interface LODRenderStats {
  /** Gates rendered at each LOD level */
  gatesPerLevel: Map<LODLevel, number>;
  /** Total gates rendered */
  totalRendered: number;
  /** Total gates culled */
  totalCulled: number;
  /** Draw calls per LOD level */
  drawCallsPerLevel: Map<LODLevel, number>;
  /** Total draw calls */
  totalDrawCalls: number;
  /** Frame time for LOD operations (ms) */
  lodTimeMs: number;
  /** Frame time for culling (ms) */
  cullTimeMs: number;
}

/**
 * Options for the LOD gate renderer.
 */
export interface LODGateRendererOptions {
  /** Maximum instances per LOD level */
  maxInstancesPerLevel?: number;
  /** Enable frustum culling */
  enableCulling?: boolean;
  /** Enable LOD system */
  enableLOD?: boolean;
  /** Default gate size */
  gateSize?: number;
}

const DEFAULT_OPTIONS: Required<LODGateRendererOptions> = {
  maxInstancesPerLevel: 1000000,
  enableCulling: true,
  enableLOD: true,
  gateSize: 1.0,
};

/**
 * LOD-aware gate renderer for rendering millions of gates at 60 FPS.
 * Uses instanced rendering, LOD management, and frustum culling.
 */
export class LODGateRenderer {
  private netlist: Netlist;
  private options: Required<LODGateRendererOptions>;
  private layout: LODGateLayout;

  // Managers
  private lodManager: LODManager;
  private meshGenerator: MeshLODGenerator;
  private frustumCuller: FrustumCuller;

  // Instanced meshes per LOD level
  private instancedMeshes: Map<LODLevel, THREE.InstancedMesh> = new Map();
  private pointCloud: THREE.Points | null = null;
  private heatMapMesh: THREE.InstancedMesh | null = null;

  // Scene container
  private container: THREE.Group;

  // Instance data
  private instanceMatrices: Map<LODLevel, THREE.Matrix4[]> = new Map();
  private instanceColors: Map<LODLevel, THREE.Color[]> = new Map();

  // State tracking
  private currentStates: Uint32Array | null = null;
  private visibleGateIds: Set<number> = new Set();
  private gateToInstanceIndex: Map<LODLevel, Map<number, number>> = new Map();

  // Reusable objects
  private tempMatrix: THREE.Matrix4 = new THREE.Matrix4();
  private tempPosition: THREE.Vector3 = new THREE.Vector3();
  private tempQuaternion: THREE.Quaternion = new THREE.Quaternion();
  private tempScale: THREE.Vector3 = new THREE.Vector3();
  private tempColor: THREE.Color = new THREE.Color();

  // Statistics
  private stats: LODRenderStats = {
    gatesPerLevel: new Map(),
    totalRendered: 0,
    totalCulled: 0,
    drawCallsPerLevel: new Map(),
    totalDrawCalls: 0,
    lodTimeMs: 0,
    cullTimeMs: 0,
  };

  constructor(netlist: Netlist, layout?: LODGateLayout, options: LODGateRendererOptions = {}) {
    this.netlist = netlist;
    this.options = { ...DEFAULT_OPTIONS, ...options };
    this.layout = layout ?? this.createDefaultLayout();

    // Get managers
    this.lodManager = getLODManager();
    this.meshGenerator = getMeshLODGenerator();
    this.frustumCuller = getFrustumCuller();

    // Create container
    this.container = new THREE.Group();
    this.container.name = 'LODGateRenderer';

    // Initialize rendering infrastructure
    this.initializeInstancedMeshes();
    this.buildBVH();

    console.log(`LODGateRenderer: Initialized for ${netlist.getGateCount()} gates`);
  }

  /**
   * Create default grid layout based on wave levels.
   */
  private createDefaultLayout(): LODGateLayout {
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

  /**
   * Initialize instanced meshes for each LOD level.
   */
  private initializeInstancedMeshes(): void {
    const maxInstances = this.options.maxInstancesPerLevel;

    // Create instanced meshes for LOD0-3
    for (let level = LODLevel.LOD0_FULL; level <= LODLevel.LOD3_CUBES; level++) {
      const mesh = this.meshGenerator.createInstancedMesh(level as LODLevel, maxInstances);
      mesh.frustumCulled = false; // We do our own culling
      mesh.visible = true;

      // Add instance color attribute
      const colors = new Float32Array(maxInstances * 3);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(colors, 3);

      this.instancedMeshes.set(level as LODLevel, mesh);
      this.container.add(mesh);

      // Initialize tracking maps
      this.gateToInstanceIndex.set(level as LODLevel, new Map());
      this.instanceMatrices.set(level as LODLevel, []);
      this.instanceColors.set(level as LODLevel, []);
    }

    // Create point cloud for LOD4
    this.pointCloud = this.meshGenerator.createPointCloud(maxInstances);
    this.pointCloud.frustumCulled = false;
    this.container.add(this.pointCloud);
    this.gateToInstanceIndex.set(LODLevel.LOD4_POINTS, new Map());
    this.instanceMatrices.set(LODLevel.LOD4_POINTS, []);
    this.instanceColors.set(LODLevel.LOD4_POINTS, []);

    // Create heat map mesh for LOD5
    this.heatMapMesh = this.meshGenerator.createHeatMapMesh(Math.ceil(maxInstances / 100));
    this.heatMapMesh.frustumCulled = false;
    this.container.add(this.heatMapMesh);
    this.gateToInstanceIndex.set(LODLevel.LOD5_HEATMAP, new Map());
    this.instanceMatrices.set(LODLevel.LOD5_HEATMAP, []);
    this.instanceColors.set(LODLevel.LOD5_HEATMAP, []);
  }

  /**
   * Build the BVH for frustum culling.
   */
  private buildBVH(): void {
    const items: BVHItem[] = [];

    for (const gate of this.netlist.gates) {
      const position = this.layout.positions.get(gate.id);
      if (position) {
        items.push({
          id: gate.id,
          position,
          radius: this.options.gateSize,
        });
      }
    }

    this.frustumCuller.build(items);
    console.log(`LODGateRenderer: BVH built with ${items.length} items`);
  }

  /**
   * Update rendering for a frame.
   * @param camera Camera for LOD and culling calculations
   */
  update(camera: THREE.Camera): void {
    const lodStart = performance.now();

    // Set camera for LOD calculations
    this.lodManager.setCamera(camera);

    // Update LOD assignments
    if (this.options.enableLOD) {
      this.lodManager.updateLODs(this.layout.positions);
    }

    this.stats.lodTimeMs = performance.now() - lodStart;

    // Perform frustum culling
    const cullStart = performance.now();
    if (this.options.enableCulling) {
      const cullResult = this.frustumCuller.cull(camera);
      this.visibleGateIds = new Set(cullResult.visibleIds);
      this.stats.totalCulled = cullResult.culledIds.length;
    } else {
      this.visibleGateIds = new Set(this.layout.positions.keys());
      this.stats.totalCulled = 0;
    }
    this.stats.cullTimeMs = performance.now() - cullStart;

    // Rebuild instance buffers
    this.rebuildInstanceBuffers();

    // Update stats
    this.stats.totalRendered = this.visibleGateIds.size;
  }

  /**
   * Rebuild instance buffers based on current LOD and visibility.
   */
  private rebuildInstanceBuffers(): void {
    // Reset counts
    for (const level of this.instancedMeshes.keys()) {
      this.gateToInstanceIndex.get(level)!.clear();
      this.stats.gatesPerLevel.set(level, 0);
    }
    this.gateToInstanceIndex.get(LODLevel.LOD4_POINTS)!.clear();
    this.gateToInstanceIndex.get(LODLevel.LOD5_HEATMAP)!.clear();
    this.stats.gatesPerLevel.set(LODLevel.LOD4_POINTS, 0);
    this.stats.gatesPerLevel.set(LODLevel.LOD5_HEATMAP, 0);

    // Track instance counts per level
    const instanceCounts = new Map<LODLevel, number>();
    for (let level = LODLevel.LOD0_FULL; level <= LODLevel.LOD5_HEATMAP; level++) {
      instanceCounts.set(level as LODLevel, 0);
    }

    // Assign gates to LOD levels
    for (const gateId of this.visibleGateIds) {
      const level = this.options.enableLOD
        ? this.lodManager.getGateLOD(gateId)
        : LODLevel.LOD0_FULL;

      const count = instanceCounts.get(level)!;
      this.gateToInstanceIndex.get(level)!.set(gateId, count);
      instanceCounts.set(level, count + 1);
    }

    // Update instanced meshes for LOD0-3
    for (let level = LODLevel.LOD0_FULL; level <= LODLevel.LOD3_CUBES; level++) {
      const mesh = this.instancedMeshes.get(level as LODLevel);
      if (!mesh) continue;

      const gateIndexMap = this.gateToInstanceIndex.get(level as LODLevel)!;
      const count = gateIndexMap.size;
      mesh.count = count;
      this.stats.gatesPerLevel.set(level as LODLevel, count);

      if (count === 0) continue;

      // Update transforms and colors
      for (const [gateId, instanceIndex] of gateIndexMap) {
        const position = this.layout.positions.get(gateId);
        if (!position) continue;

        // Set transform
        this.tempPosition.copy(position);
        this.tempQuaternion.identity();
        this.tempScale.setScalar(this.options.gateSize);
        this.tempMatrix.compose(this.tempPosition, this.tempQuaternion, this.tempScale);
        mesh.setMatrixAt(instanceIndex, this.tempMatrix);

        // Set color based on signal state
        const state = this.currentStates ? this.currentStates[gateId] as SignalState : SignalState.UNKNOWN;
        const color = SIGNAL_COLORS[state] ?? SIGNAL_COLORS[SignalState.UNKNOWN];
        mesh.setColorAt(instanceIndex, color);
      }

      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) {
        mesh.instanceColor.needsUpdate = true;
      }
    }

    // Update point cloud for LOD4
    this.updatePointCloud();

    // Update heat map for LOD5
    this.updateHeatMap();

    // Update draw call stats
    this.stats.totalDrawCalls = 0;
    for (let level = LODLevel.LOD0_FULL; level <= LODLevel.LOD5_HEATMAP; level++) {
      const count = this.stats.gatesPerLevel.get(level as LODLevel) ?? 0;
      const drawCalls = count > 0 ? 1 : 0; // Instanced = 1 draw call
      this.stats.drawCallsPerLevel.set(level as LODLevel, drawCalls);
      this.stats.totalDrawCalls += drawCalls;
    }
  }

  /**
   * Update point cloud for LOD4.
   */
  private updatePointCloud(): void {
    if (!this.pointCloud) return;

    const gateIndexMap = this.gateToInstanceIndex.get(LODLevel.LOD4_POINTS)!;
    const count = gateIndexMap.size;
    this.stats.gatesPerLevel.set(LODLevel.LOD4_POINTS, count);

    const geometry = this.pointCloud.geometry;
    const positionAttr = geometry.getAttribute('position') as THREE.BufferAttribute;
    const colorAttr = geometry.getAttribute('color') as THREE.BufferAttribute;

    let index = 0;
    for (const [gateId] of gateIndexMap) {
      const position = this.layout.positions.get(gateId);
      if (!position) continue;

      positionAttr.setXYZ(index, position.x, position.y, position.z);

      const state = this.currentStates ? this.currentStates[gateId] as SignalState : SignalState.UNKNOWN;
      const color = SIGNAL_COLORS[state] ?? SIGNAL_COLORS[SignalState.UNKNOWN];
      colorAttr.setXYZ(index, color.r, color.g, color.b);

      index++;
    }

    geometry.setDrawRange(0, count);
    positionAttr.needsUpdate = true;
    colorAttr.needsUpdate = true;
  }

  /**
   * Update heat map for LOD5.
   */
  private updateHeatMap(): void {
    if (!this.heatMapMesh) return;

    const gateIndexMap = this.gateToInstanceIndex.get(LODLevel.LOD5_HEATMAP)!;
    this.stats.gatesPerLevel.set(LODLevel.LOD5_HEATMAP, gateIndexMap.size);

    // For heat map, we aggregate gates into blocks
    // This is a simplified implementation - in production you'd want spatial hashing
    const blockSize = 10;
    const blocks = new Map<string, { center: THREE.Vector3; count: number; states: number[] }>();

    for (const [gateId] of gateIndexMap) {
      const position = this.layout.positions.get(gateId);
      if (!position) continue;

      // Hash position to block
      const bx = Math.floor(position.x / blockSize);
      const by = Math.floor(position.y / blockSize);
      const bz = Math.floor(position.z / blockSize);
      const key = `${bx},${by},${bz}`;

      if (!blocks.has(key)) {
        blocks.set(key, {
          center: new THREE.Vector3(
            (bx + 0.5) * blockSize,
            (by + 0.5) * blockSize,
            (bz + 0.5) * blockSize
          ),
          count: 0,
          states: [],
        });
      }

      const block = blocks.get(key)!;
      block.count++;
      if (this.currentStates) {
        block.states.push(this.currentStates[gateId]!);
      }
    }

    // Update heat map mesh
    let blockIndex = 0;
    for (const block of blocks.values()) {
      if (blockIndex >= this.heatMapMesh.count) break;

      // Set transform
      this.tempPosition.copy(block.center);
      this.tempQuaternion.identity();
      this.tempScale.setScalar(blockSize * 0.9);
      this.tempMatrix.compose(this.tempPosition, this.tempQuaternion, this.tempScale);
      this.heatMapMesh.setMatrixAt(blockIndex, this.tempMatrix);

      // Calculate heat color based on activity
      const avgState = block.states.length > 0
        ? block.states.reduce((a, b) => a + b, 0) / block.states.length
        : 0;

      // Map state to heat color (blue = inactive, red = active)
      const heat = avgState / 3; // Normalize (states are 0-3)
      this.tempColor.setHSL(0.6 - heat * 0.6, 1, 0.5);
      this.heatMapMesh.setColorAt(blockIndex, this.tempColor);

      blockIndex++;
    }

    this.heatMapMesh.count = blockIndex;
    this.heatMapMesh.instanceMatrix.needsUpdate = true;
    if (this.heatMapMesh.instanceColor) {
      this.heatMapMesh.instanceColor.needsUpdate = true;
    }
  }

  /**
   * Update gate colors based on signal states.
   */
  updateColors(signalStates: Uint32Array): void {
    this.currentStates = signalStates;
    // Colors will be updated in next rebuildInstanceBuffers call
  }

  /**
   * Get the container group for adding to scene.
   */
  getContainer(): THREE.Group {
    return this.container;
  }

  /**
   * Get the current layout.
   */
  getLayout(): LODGateLayout {
    return this.layout;
  }

  /**
   * Set a new layout.
   */
  setLayout(layout: LODGateLayout): void {
    this.layout = layout;
    this.buildBVH();
  }

  /**
   * Get rendering statistics.
   */
  getStats(): LODRenderStats {
    return {
      ...this.stats,
      gatesPerLevel: new Map(this.stats.gatesPerLevel),
      drawCallsPerLevel: new Map(this.stats.drawCallsPerLevel),
    };
  }

  /**
   * Get gate at a raycast position.
   */
  getGateAtPosition(raycaster: THREE.Raycaster): GateDefinition | null {
    // Check each LOD level's instanced mesh
    for (const mesh of this.instancedMeshes.values()) {
      const intersects = raycaster.intersectObject(mesh);
      if (intersects.length > 0 && intersects[0]!.instanceId !== undefined) {
        // Find the gate ID for this instance
        for (const [level, indexMap] of this.gateToInstanceIndex) {
          if (this.instancedMeshes.get(level) === mesh) {
            for (const [gateId, instanceIndex] of indexMap) {
              if (instanceIndex === intersects[0]!.instanceId) {
                return this.netlist.gates[gateId] ?? null;
              }
            }
          }
        }
      }
    }

    return null;
  }

  /**
   * Enable or disable LOD system.
   */
  setLODEnabled(enabled: boolean): void {
    this.options.enableLOD = enabled;
  }

  /**
   * Enable or disable frustum culling.
   */
  setCullingEnabled(enabled: boolean): void {
    this.options.enableCulling = enabled;
  }

  /**
   * Dispose of all resources.
   */
  dispose(): void {
    // Dispose instanced meshes
    for (const mesh of this.instancedMeshes.values()) {
      mesh.geometry.dispose();
      if (mesh.material instanceof THREE.Material) {
        mesh.material.dispose();
      }
    }
    this.instancedMeshes.clear();

    // Dispose point cloud
    if (this.pointCloud) {
      this.pointCloud.geometry.dispose();
      if (this.pointCloud.material instanceof THREE.Material) {
        this.pointCloud.material.dispose();
      }
    }

    // Dispose heat map
    if (this.heatMapMesh) {
      this.heatMapMesh.geometry.dispose();
      if (this.heatMapMesh.material instanceof THREE.Material) {
        this.heatMapMesh.material.dispose();
      }
    }

    // Clear container
    this.container.clear();
  }
}
