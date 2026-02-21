// ABOUTME: Manages Level of Detail (LOD) for circuit visualization at scale.
// ABOUTME: Defines 6 LOD levels for rendering up to 5M gates at 60 FPS.

import * as THREE from 'three/webgpu';
import { EventBus, getEventBus } from '../../ui/core/EventBus';

/**
 * LOD level enumeration.
 * Each level corresponds to a camera distance range and rendering detail.
 */
export enum LODLevel {
  /** Full geometry + labels, <15 units, ~5K gates visible */
  LOD0_FULL = 0,
  /** Simplified mesh, 15-60 units, ~20K gates */
  LOD1_SIMPLIFIED = 1,
  /** Low-poly icons, 60-300 units, ~80K gates */
  LOD2_LOWPOLY = 2,
  /** Colored cubes, 300-1500 units, ~300K gates */
  LOD3_CUBES = 3,
  /** Instanced points, 1500-8000 units, ~1M gates */
  LOD4_POINTS = 4,
  /** Heat map blocks, >8000 units, ~5M gates */
  LOD5_HEATMAP = 5,
}

/**
 * Configuration for a single LOD level.
 */
export interface LODLevelConfig {
  /** LOD level identifier */
  level: LODLevel;
  /** Minimum distance from camera (inclusive) */
  minDistance: number;
  /** Maximum distance from camera (exclusive, Infinity for last level) */
  maxDistance: number;
  /** Target gates per draw call for this level */
  gatesPerDraw: number;
  /** Whether to show labels at this level */
  showLabels: boolean;
  /** Whether to show wire connections */
  showWires: boolean;
  /** Geometry complexity factor (0-1) */
  geometryDetail: number;
  /** Description for debugging */
  description: string;
}

/**
 * Default LOD level configurations per specification.
 */
export const DEFAULT_LOD_CONFIGS: LODLevelConfig[] = [
  {
    level: LODLevel.LOD0_FULL,
    minDistance: 0,
    maxDistance: 15,
    gatesPerDraw: 5000,
    showLabels: true,
    showWires: true,
    geometryDetail: 1.0,
    description: 'Full detail with labels',
  },
  {
    level: LODLevel.LOD1_SIMPLIFIED,
    minDistance: 15,
    maxDistance: 60,
    gatesPerDraw: 20000,
    showLabels: false,
    showWires: true,
    geometryDetail: 0.7,
    description: 'Simplified mesh',
  },
  {
    level: LODLevel.LOD2_LOWPOLY,
    minDistance: 60,
    maxDistance: 300,
    gatesPerDraw: 80000,
    showLabels: false,
    showWires: true,
    geometryDetail: 0.4,
    description: 'Low-poly icons',
  },
  {
    level: LODLevel.LOD3_CUBES,
    minDistance: 300,
    maxDistance: 1500,
    gatesPerDraw: 300000,
    showLabels: false,
    showWires: false,
    geometryDetail: 0.2,
    description: 'Colored cubes',
  },
  {
    level: LODLevel.LOD4_POINTS,
    minDistance: 1500,
    maxDistance: 8000,
    gatesPerDraw: 1000000,
    showLabels: false,
    showWires: false,
    geometryDetail: 0.05,
    description: 'Instanced points',
  },
  {
    level: LODLevel.LOD5_HEATMAP,
    minDistance: 8000,
    maxDistance: Infinity,
    gatesPerDraw: 5000000,
    showLabels: false,
    showWires: false,
    geometryDetail: 0.01,
    description: 'Heat map blocks',
  },
];

/**
 * Result of LOD calculation for a gate or group.
 */
export interface LODResult {
  /** Determined LOD level */
  level: LODLevel;
  /** Configuration for this level */
  config: LODLevelConfig;
  /** Distance from camera */
  distance: number;
  /** Blend factor for smooth transitions (0-1) */
  blendFactor: number;
}

/**
 * Statistics about current LOD distribution.
 */
export interface LODStats {
  /** Gates visible at each LOD level */
  gatesPerLevel: Map<LODLevel, number>;
  /** Total visible gates */
  totalVisible: number;
  /** Total culled gates */
  totalCulled: number;
  /** Current dominant LOD level */
  dominantLevel: LODLevel;
  /** Time spent on LOD calculations (ms) */
  calculationTimeMs: number;
}

/**
 * Group of gates at the same LOD level.
 */
export interface LODGroup {
  /** LOD level for this group */
  level: LODLevel;
  /** Gate IDs in this group */
  gateIds: number[];
  /** Bounding box for the group */
  boundingBox: THREE.Box3;
  /** Center point of the group */
  center: THREE.Vector3;
  /** Maximum distance from center to any gate */
  radius: number;
}

/**
 * Options for LOD manager configuration.
 */
export interface LODManagerOptions {
  /** Custom LOD level configurations */
  lodConfigs?: LODLevelConfig[];
  /** Enable smooth LOD transitions */
  smoothTransitions?: boolean;
  /** Transition blend distance (in units) */
  transitionBlendDistance?: number;
  /** Hysteresis factor to prevent flickering (0-1) */
  hysteresis?: number;
  /** Enable LOD statistics tracking */
  trackStats?: boolean;
}

const DEFAULT_OPTIONS: Required<LODManagerOptions> = {
  lodConfigs: DEFAULT_LOD_CONFIGS,
  smoothTransitions: true,
  transitionBlendDistance: 5,
  hysteresis: 0.1,
  trackStats: true,
};

/**
 * Manages Level of Detail for large-scale circuit visualization.
 * Determines appropriate detail levels based on camera distance and viewport.
 */
export class LODManager {
  private options: Required<LODManagerOptions>;
  private eventBus: EventBus;
  private camera: THREE.Camera | null = null;

  // LOD group management
  private lodGroups: Map<LODLevel, LODGroup[]> = new Map();
  private gateToLOD: Map<number, LODLevel> = new Map();
  private previousGateToLOD: Map<number, LODLevel> = new Map();

  // Statistics
  private stats: LODStats = {
    gatesPerLevel: new Map(),
    totalVisible: 0,
    totalCulled: 0,
    dominantLevel: LODLevel.LOD0_FULL,
    calculationTimeMs: 0,
  };

  // Cached camera position for calculations
  private cameraPosition: THREE.Vector3 = new THREE.Vector3();
  private cameraDirection: THREE.Vector3 = new THREE.Vector3();

  constructor(options: LODManagerOptions = {}) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
    this.eventBus = getEventBus();

    // Initialize LOD groups
    for (let i = 0; i <= LODLevel.LOD5_HEATMAP; i++) {
      this.lodGroups.set(i as LODLevel, []);
      this.stats.gatesPerLevel.set(i as LODLevel, 0);
    }
  }

  /**
   * Set the camera for LOD calculations.
   */
  setCamera(camera: THREE.Camera): void {
    this.camera = camera;
  }

  /**
   * Get the LOD configuration for a specific level.
   */
  getLODConfig(level: LODLevel): LODLevelConfig {
    return this.options.lodConfigs[level]!;
  }

  /**
   * Get all LOD configurations.
   */
  getAllConfigs(): LODLevelConfig[] {
    return this.options.lodConfigs;
  }

  /**
   * Calculate the LOD level for a given distance from camera.
   */
  getLODForDistance(distance: number): LODResult {
    const configs = this.options.lodConfigs;
    let selectedConfig = configs[0]!;
    let blendFactor = 0;

    for (const config of configs) {
      if (distance >= config.minDistance && distance < config.maxDistance) {
        selectedConfig = config;

        // Calculate blend factor for smooth transitions
        if (this.options.smoothTransitions && config.maxDistance !== Infinity) {
          const transitionStart = config.maxDistance - this.options.transitionBlendDistance;
          if (distance > transitionStart) {
            blendFactor = (distance - transitionStart) / this.options.transitionBlendDistance;
          }
        }
        break;
      }
    }

    return {
      level: selectedConfig.level,
      config: selectedConfig,
      distance,
      blendFactor: Math.min(1, Math.max(0, blendFactor)),
    };
  }

  /**
   * Calculate LOD for a specific position in world space.
   */
  getLODForPosition(position: THREE.Vector3): LODResult {
    if (!this.camera) {
      return this.getLODForDistance(0);
    }

    this.camera.getWorldPosition(this.cameraPosition);
    const distance = this.cameraPosition.distanceTo(position);

    return this.getLODForDistance(distance);
  }

  /**
   * Calculate LOD for a gate by ID.
   * Requires gate positions to be registered first.
   */
  getLODForGate(gateId: number, gatePosition: THREE.Vector3): LODResult {
    const result = this.getLODForPosition(gatePosition);

    // Apply hysteresis to prevent flickering
    const previousLOD = this.previousGateToLOD.get(gateId);
    if (previousLOD !== undefined && this.options.hysteresis > 0) {
      const previousConfig = this.getLODConfig(previousLOD);
      const hysteresisDistance = this.options.hysteresis * (previousConfig.maxDistance - previousConfig.minDistance);

      // If we're within hysteresis range of previous level, keep it
      if (Math.abs(result.distance - previousConfig.minDistance) < hysteresisDistance ||
          Math.abs(result.distance - previousConfig.maxDistance) < hysteresisDistance) {
        if (previousLOD !== result.level) {
          // Check if we're at a boundary
          const distFromMin = Math.abs(result.distance - previousConfig.minDistance);
          const distFromMax = Math.abs(result.distance - previousConfig.maxDistance);
          if (Math.min(distFromMin, distFromMax) < hysteresisDistance) {
            return {
              level: previousLOD,
              config: previousConfig,
              distance: result.distance,
              blendFactor: result.blendFactor,
            };
          }
        }
      }
    }

    return result;
  }

  /**
   * Update LOD assignments for all gates.
   * Call this once per frame before rendering.
   * @param gatePositions Map of gate ID to world position
   */
  updateLODs(gatePositions: Map<number, THREE.Vector3>): void {
    const startTime = performance.now();

    // Save previous assignments for hysteresis
    this.previousGateToLOD = new Map(this.gateToLOD);
    this.gateToLOD.clear();

    // Reset stats
    for (let i = 0; i <= LODLevel.LOD5_HEATMAP; i++) {
      this.stats.gatesPerLevel.set(i as LODLevel, 0);
    }

    // Calculate LOD for each gate
    for (const [gateId, position] of gatePositions) {
      const result = this.getLODForGate(gateId, position);
      this.gateToLOD.set(gateId, result.level);

      const count = this.stats.gatesPerLevel.get(result.level) ?? 0;
      this.stats.gatesPerLevel.set(result.level, count + 1);
    }

    // Update stats
    this.stats.totalVisible = gatePositions.size;
    this.stats.calculationTimeMs = performance.now() - startTime;

    // Find dominant level
    let maxCount = 0;
    for (const [level, count] of this.stats.gatesPerLevel) {
      if (count > maxCount) {
        maxCount = count;
        this.stats.dominantLevel = level;
      }
    }

    // Emit LOD change event
    if (this.options.trackStats) {
      this.eventBus.emit('visualization:lodChange', {
        level: this.stats.dominantLevel,
        visibleGates: this.stats.totalVisible,
      });
    }
  }

  /**
   * Get the current LOD level for a gate.
   */
  getGateLOD(gateId: number): LODLevel {
    return this.gateToLOD.get(gateId) ?? LODLevel.LOD0_FULL;
  }

  /**
   * Get all gates at a specific LOD level.
   */
  getGatesAtLevel(level: LODLevel): number[] {
    const gates: number[] = [];
    for (const [gateId, lodLevel] of this.gateToLOD) {
      if (lodLevel === level) {
        gates.push(gateId);
      }
    }
    return gates;
  }

  /**
   * Get current LOD statistics.
   */
  getStats(): LODStats {
    return {
      ...this.stats,
      gatesPerLevel: new Map(this.stats.gatesPerLevel),
    };
  }

  /**
   * Check if a gate should show labels at its current LOD.
   */
  shouldShowLabels(gateId: number): boolean {
    const level = this.getGateLOD(gateId);
    return this.getLODConfig(level).showLabels;
  }

  /**
   * Check if wires should be shown for a gate at its current LOD.
   */
  shouldShowWires(gateId: number): boolean {
    const level = this.getGateLOD(gateId);
    return this.getLODConfig(level).showWires;
  }

  /**
   * Get the geometry detail factor for a gate (0-1).
   */
  getGeometryDetail(gateId: number): number {
    const level = this.getGateLOD(gateId);
    return this.getLODConfig(level).geometryDetail;
  }

  /**
   * Create LOD groups for batch rendering.
   * Groups nearby gates at the same LOD level.
   */
  createLODGroups(gatePositions: Map<number, THREE.Vector3>, groupSize: number = 1000): void {
    // Clear existing groups
    for (const level of this.lodGroups.keys()) {
      this.lodGroups.set(level, []);
    }

    // Group gates by LOD level first
    const gatesByLevel: Map<LODLevel, Array<{ id: number; position: THREE.Vector3 }>> = new Map();
    for (let i = 0; i <= LODLevel.LOD5_HEATMAP; i++) {
      gatesByLevel.set(i as LODLevel, []);
    }

    for (const [gateId, position] of gatePositions) {
      const level = this.getGateLOD(gateId);
      gatesByLevel.get(level)!.push({ id: gateId, position });
    }

    // Create groups for each LOD level
    for (const [level, gates] of gatesByLevel) {
      if (gates.length === 0) continue;

      // Simple spatial grouping (could be improved with k-d tree or octree)
      const groups: LODGroup[] = [];
      let currentGroup: LODGroup | null = null;

      for (const gate of gates) {
        if (!currentGroup || currentGroup.gateIds.length >= groupSize) {
          // Start new group
          currentGroup = {
            level,
            gateIds: [],
            boundingBox: new THREE.Box3(),
            center: new THREE.Vector3(),
            radius: 0,
          };
          groups.push(currentGroup);
        }

        currentGroup.gateIds.push(gate.id);
        currentGroup.boundingBox.expandByPoint(gate.position);
      }

      // Calculate center and radius for each group
      for (const group of groups) {
        group.boundingBox.getCenter(group.center);
        const size = new THREE.Vector3();
        group.boundingBox.getSize(size);
        group.radius = size.length() / 2;
      }

      this.lodGroups.set(level, groups);
    }
  }

  /**
   * Get all LOD groups for a specific level.
   */
  getLODGroups(level: LODLevel): LODGroup[] {
    return this.lodGroups.get(level) ?? [];
  }

  /**
   * Get all LOD groups across all levels.
   */
  getAllLODGroups(): Map<LODLevel, LODGroup[]> {
    return new Map(this.lodGroups);
  }

  /**
   * Calculate screen-space size for a gate to determine if it's worth rendering.
   * Returns approximate pixel size.
   */
  calculateScreenSize(position: THREE.Vector3, size: number, viewportHeight: number, fov: number): number {
    if (!this.camera) return 0;

    this.camera.getWorldPosition(this.cameraPosition);
    const distance = this.cameraPosition.distanceTo(position);

    if (distance === 0) return viewportHeight;

    // Calculate apparent size based on perspective
    const fovRadians = (fov * Math.PI) / 180;
    const screenHeight = (size / distance) * viewportHeight / (2 * Math.tan(fovRadians / 2));

    return screenHeight;
  }

  /**
   * Check if a gate is worth rendering (screen size > threshold).
   */
  isWorthRendering(position: THREE.Vector3, size: number, viewportHeight: number, fov: number, minPixels: number = 1): boolean {
    const screenSize = this.calculateScreenSize(position, size, viewportHeight, fov);
    return screenSize >= minPixels;
  }

  /**
   * Reset the LOD manager state.
   */
  reset(): void {
    this.gateToLOD.clear();
    this.previousGateToLOD.clear();

    for (const level of this.lodGroups.keys()) {
      this.lodGroups.set(level, []);
      this.stats.gatesPerLevel.set(level, 0);
    }

    this.stats.totalVisible = 0;
    this.stats.totalCulled = 0;
    this.stats.dominantLevel = LODLevel.LOD0_FULL;
    this.stats.calculationTimeMs = 0;
  }
}

/**
 * Singleton instance for global LOD manager.
 */
let globalLODManager: LODManager | null = null;

/**
 * Get the global LOD manager instance.
 */
export function getLODManager(): LODManager {
  if (!globalLODManager) {
    globalLODManager = new LODManager();
  }
  return globalLODManager;
}

/**
 * Reset the global LOD manager.
 */
export function resetLODManager(): void {
  if (globalLODManager) {
    globalLODManager.reset();
    globalLODManager = null;
  }
}
