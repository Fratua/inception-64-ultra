// ABOUTME: Defines pipeline stage positions and paths for instruction token animation.
// ABOUTME: Provides bezier path interpolation for smooth token movement between stages.

import * as THREE from 'three/webgpu';

/**
 * Pipeline stage identifiers.
 */
export enum PipelineStage {
  FETCH = 'fetch',
  DECODE = 'decode',
  RENAME = 'rename',
  DISPATCH = 'dispatch',
  ISSUE = 'issue',
  EXECUTE = 'execute',
  WRITEBACK = 'writeback',
  COMMIT = 'commit',
}

/**
 * Execution unit types for the execute stage.
 */
export enum ExecutionUnit {
  ALU0 = 'alu0',
  ALU1 = 'alu1',
  FPU = 'fpu',
  LOAD = 'load',
  STORE = 'store',
  BRANCH = 'branch',
  VECTOR = 'vector',
}

/**
 * Stage position configuration.
 */
export interface StageConfig {
  /** Stage identifier */
  stage: PipelineStage;
  /** Center position in 3D space */
  position: THREE.Vector3;
  /** Width of the stage area */
  width: number;
  /** Height of the stage area */
  height: number;
  /** Depth of the stage area */
  depth: number;
  /** Number of slots for parallel instructions */
  slots: number;
  /** Color for stage visualization */
  color: number;
}

/**
 * Execution unit configuration.
 */
export interface ExecutionUnitConfig {
  /** Unit identifier */
  unit: ExecutionUnit;
  /** Center position in 3D space */
  position: THREE.Vector3;
  /** Width of the unit area */
  width: number;
  /** Height of the unit area */
  height: number;
  /** Depth of the unit area */
  depth: number;
  /** Latency in cycles */
  latency: number;
  /** Color for unit visualization */
  color: number;
}

/**
 * Path segment for bezier interpolation.
 */
export interface PathSegment {
  /** Start position */
  start: THREE.Vector3;
  /** Control point 1 (for cubic bezier) */
  control1: THREE.Vector3;
  /** Control point 2 (for cubic bezier) */
  control2: THREE.Vector3;
  /** End position */
  end: THREE.Vector3;
  /** Duration in frames or milliseconds */
  duration: number;
}

/**
 * Complete path from one stage to another.
 */
export interface StagePath {
  /** Source stage */
  from: PipelineStage | ExecutionUnit;
  /** Destination stage */
  to: PipelineStage | ExecutionUnit;
  /** Path segments */
  segments: PathSegment[];
  /** Total duration */
  totalDuration: number;
}

/**
 * Configuration for the pipeline layout.
 */
export interface PipelineLayoutConfig {
  /** Base X offset for the pipeline */
  baseX?: number;
  /** Base Y offset for the pipeline */
  baseY?: number;
  /** Base Z offset for the pipeline */
  baseZ?: number;
  /** Scale factor for all positions */
  scale?: number;
  /** Spacing between stages */
  stageSpacing?: number;
  /** Vertical offset between threads */
  threadOffset?: number;
}

const DEFAULT_CONFIG: Required<PipelineLayoutConfig> = {
  baseX: 0,
  baseY: 10,
  baseZ: 0,
  scale: 1,
  stageSpacing: 15,
  threadOffset: 8,
};

/**
 * Stage colors for visualization.
 */
export const STAGE_COLORS: Record<PipelineStage, number> = {
  [PipelineStage.FETCH]: 0x4488ff,     // Blue
  [PipelineStage.DECODE]: 0x44ff88,    // Teal
  [PipelineStage.RENAME]: 0x88ff44,    // Green
  [PipelineStage.DISPATCH]: 0xffff44,  // Yellow
  [PipelineStage.ISSUE]: 0xff8844,     // Orange
  [PipelineStage.EXECUTE]: 0xff4444,   // Red
  [PipelineStage.WRITEBACK]: 0xff44ff, // Magenta
  [PipelineStage.COMMIT]: 0x8844ff,    // Purple
};

/**
 * Execution unit colors.
 */
export const UNIT_COLORS: Record<ExecutionUnit, number> = {
  [ExecutionUnit.ALU0]: 0x44ff44,   // Green
  [ExecutionUnit.ALU1]: 0x66ff66,   // Light green
  [ExecutionUnit.FPU]: 0xff8844,    // Orange
  [ExecutionUnit.LOAD]: 0x4488ff,   // Blue
  [ExecutionUnit.STORE]: 0x44ffff,  // Cyan
  [ExecutionUnit.BRANCH]: 0xaa44ff, // Purple
  [ExecutionUnit.VECTOR]: 0xff44ff, // Magenta
};

/**
 * Pipeline layout manager.
 * Handles stage positions, execution unit positions, and path calculations.
 */
export class PipelineLayout {
  private config: Required<PipelineLayoutConfig>;
  private stageConfigs: Map<PipelineStage, StageConfig> = new Map();
  private unitConfigs: Map<ExecutionUnit, ExecutionUnitConfig> = new Map();
  private pathCache: Map<string, StagePath> = new Map();

  constructor(config: PipelineLayoutConfig = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.initializeStages();
    this.initializeExecutionUnits();
  }

  /**
   * Initialize stage configurations.
   */
  private initializeStages(): void {
    const { baseX, baseY, baseZ, scale, stageSpacing } = this.config;

    const stages: Array<{
      stage: PipelineStage;
      xOffset: number;
      slots: number;
      width: number;
    }> = [
      { stage: PipelineStage.FETCH, xOffset: 0, slots: 4, width: 12 },
      { stage: PipelineStage.DECODE, xOffset: 1, slots: 4, width: 12 },
      { stage: PipelineStage.RENAME, xOffset: 2, slots: 4, width: 10 },
      { stage: PipelineStage.DISPATCH, xOffset: 3, slots: 6, width: 14 },
      { stage: PipelineStage.ISSUE, xOffset: 4, slots: 8, width: 16 },
      { stage: PipelineStage.EXECUTE, xOffset: 5.5, slots: 7, width: 20 },
      { stage: PipelineStage.WRITEBACK, xOffset: 7, slots: 4, width: 12 },
      { stage: PipelineStage.COMMIT, xOffset: 8, slots: 4, width: 12 },
    ];

    for (const { stage, xOffset, slots, width } of stages) {
      this.stageConfigs.set(stage, {
        stage,
        position: new THREE.Vector3(
          (baseX + xOffset * stageSpacing) * scale,
          baseY * scale,
          baseZ * scale
        ),
        width: width * scale,
        height: 6 * scale,
        depth: 4 * scale,
        slots,
        color: STAGE_COLORS[stage],
      });
    }
  }

  /**
   * Initialize execution unit configurations.
   */
  private initializeExecutionUnits(): void {
    const { baseX, baseY, baseZ, scale, stageSpacing } = this.config;

    // Execute stage X position
    const executeX = baseX + 5.5 * stageSpacing;

    const units: Array<{
      unit: ExecutionUnit;
      zOffset: number;
      latency: number;
    }> = [
      { unit: ExecutionUnit.ALU0, zOffset: -9, latency: 1 },
      { unit: ExecutionUnit.ALU1, zOffset: -6, latency: 1 },
      { unit: ExecutionUnit.FPU, zOffset: -3, latency: 4 },
      { unit: ExecutionUnit.LOAD, zOffset: 0, latency: 3 },
      { unit: ExecutionUnit.STORE, zOffset: 3, latency: 2 },
      { unit: ExecutionUnit.BRANCH, zOffset: 6, latency: 1 },
      { unit: ExecutionUnit.VECTOR, zOffset: 9, latency: 2 },
    ];

    for (const { unit, zOffset, latency } of units) {
      this.unitConfigs.set(unit, {
        unit,
        position: new THREE.Vector3(
          executeX * scale,
          baseY * scale,
          (baseZ + zOffset) * scale
        ),
        width: 8 * scale,
        height: 4 * scale,
        depth: 2.5 * scale,
        latency,
        color: UNIT_COLORS[unit],
      });
    }
  }

  /**
   * Get configuration for a pipeline stage.
   */
  getStageConfig(stage: PipelineStage): StageConfig | undefined {
    return this.stageConfigs.get(stage);
  }

  /**
   * Get configuration for an execution unit.
   */
  getUnitConfig(unit: ExecutionUnit): ExecutionUnitConfig | undefined {
    return this.unitConfigs.get(unit);
  }

  /**
   * Get all stage configurations.
   */
  getAllStageConfigs(): StageConfig[] {
    return Array.from(this.stageConfigs.values());
  }

  /**
   * Get all execution unit configurations.
   */
  getAllUnitConfigs(): ExecutionUnitConfig[] {
    return Array.from(this.unitConfigs.values());
  }

  /**
   * Get the position for a specific slot within a stage.
   * @param stage The pipeline stage
   * @param slot The slot index (0-based)
   * @param threadId Thread ID (0 or 1 for SMT)
   */
  getSlotPosition(stage: PipelineStage, slot: number, threadId: number = 0): THREE.Vector3 {
    const config = this.stageConfigs.get(stage);
    if (!config) {
      return new THREE.Vector3();
    }

    const { position, width, slots } = config;
    const { threadOffset, scale } = this.config;

    // Calculate slot offset within stage
    const slotWidth = width / slots;
    const slotOffset = (slot - (slots - 1) / 2) * slotWidth;

    // Apply thread offset
    const yOffset = threadId * threadOffset * scale;

    return new THREE.Vector3(
      position.x,
      position.y + yOffset,
      position.z + slotOffset
    );
  }

  /**
   * Get the position for a specific execution unit.
   * @param unit The execution unit
   * @param threadId Thread ID (0 or 1 for SMT)
   */
  getUnitPosition(unit: ExecutionUnit, threadId: number = 0): THREE.Vector3 {
    const config = this.unitConfigs.get(unit);
    if (!config) {
      return new THREE.Vector3();
    }

    const { position } = config;
    const { threadOffset, scale } = this.config;

    const yOffset = threadId * threadOffset * scale;

    return new THREE.Vector3(
      position.x,
      position.y + yOffset,
      position.z
    );
  }

  /**
   * Calculate a bezier path between two stages.
   */
  calculatePath(
    from: PipelineStage | ExecutionUnit,
    to: PipelineStage | ExecutionUnit,
    threadId: number = 0
  ): StagePath {
    // Check cache
    const cacheKey = `${from}-${to}-${threadId}`;
    const cached = this.pathCache.get(cacheKey);
    if (cached) {
      return cached;
    }

    // Get start and end positions
    const startPos = this.getPositionForStageOrUnit(from, threadId);
    const endPos = this.getPositionForStageOrUnit(to, threadId);

    // Calculate control points for smooth curve
    const dx = endPos.x - startPos.x;
    const dy = endPos.y - startPos.y;
    const dz = endPos.z - startPos.z;

    // Control points create a smooth S-curve
    const control1 = new THREE.Vector3(
      startPos.x + dx * 0.4,
      startPos.y + dy * 0.1,
      startPos.z + dz * 0.2
    );

    const control2 = new THREE.Vector3(
      startPos.x + dx * 0.6,
      endPos.y - dy * 0.1,
      endPos.z - dz * 0.2
    );

    // Calculate duration based on distance
    const distance = startPos.distanceTo(endPos);
    const baseDuration = 200; // Base duration in ms
    const duration = baseDuration + distance * 5;

    const segment: PathSegment = {
      start: startPos.clone(),
      control1,
      control2,
      end: endPos.clone(),
      duration,
    };

    const path: StagePath = {
      from,
      to,
      segments: [segment],
      totalDuration: duration,
    };

    // Cache the path
    this.pathCache.set(cacheKey, path);

    return path;
  }

  /**
   * Get position for a stage or execution unit.
   */
  private getPositionForStageOrUnit(
    stageOrUnit: PipelineStage | ExecutionUnit,
    threadId: number
  ): THREE.Vector3 {
    // Check if it's a pipeline stage
    if (Object.values(PipelineStage).includes(stageOrUnit as PipelineStage)) {
      const config = this.stageConfigs.get(stageOrUnit as PipelineStage);
      if (config) {
        const { threadOffset, scale } = this.config;
        const yOffset = threadId * threadOffset * scale;
        return new THREE.Vector3(
          config.position.x,
          config.position.y + yOffset,
          config.position.z
        );
      }
    }

    // Check if it's an execution unit
    if (Object.values(ExecutionUnit).includes(stageOrUnit as ExecutionUnit)) {
      return this.getUnitPosition(stageOrUnit as ExecutionUnit, threadId);
    }

    return new THREE.Vector3();
  }

  /**
   * Interpolate position along a path segment using cubic bezier.
   * @param segment The path segment
   * @param t Progress (0-1)
   */
  interpolateSegment(segment: PathSegment, t: number): THREE.Vector3 {
    // Clamp t to [0, 1]
    t = Math.max(0, Math.min(1, t));

    // Cubic bezier formula: B(t) = (1-t)³P0 + 3(1-t)²tP1 + 3(1-t)t²P2 + t³P3
    const t2 = t * t;
    const t3 = t2 * t;
    const mt = 1 - t;
    const mt2 = mt * mt;
    const mt3 = mt2 * mt;

    const result = new THREE.Vector3();

    result.x =
      mt3 * segment.start.x +
      3 * mt2 * t * segment.control1.x +
      3 * mt * t2 * segment.control2.x +
      t3 * segment.end.x;

    result.y =
      mt3 * segment.start.y +
      3 * mt2 * t * segment.control1.y +
      3 * mt * t2 * segment.control2.y +
      t3 * segment.end.y;

    result.z =
      mt3 * segment.start.z +
      3 * mt2 * t * segment.control1.z +
      3 * mt * t2 * segment.control2.z +
      t3 * segment.end.z;

    return result;
  }

  /**
   * Interpolate position along a complete path.
   * @param path The stage path
   * @param t Progress (0-1) along entire path
   */
  interpolatePath(path: StagePath, t: number): THREE.Vector3 {
    if (path.segments.length === 0) {
      return new THREE.Vector3();
    }

    if (path.segments.length === 1) {
      return this.interpolateSegment(path.segments[0]!, t);
    }

    // Multiple segments: calculate which segment and local t
    const totalDuration = path.totalDuration;
    const targetTime = t * totalDuration;

    let accumulatedTime = 0;
    for (const segment of path.segments) {
      if (accumulatedTime + segment.duration >= targetTime) {
        const localT = (targetTime - accumulatedTime) / segment.duration;
        return this.interpolateSegment(segment, localT);
      }
      accumulatedTime += segment.duration;
    }

    // Return end of last segment
    const lastSegment = path.segments[path.segments.length - 1]!;
    return lastSegment.end.clone();
  }

  /**
   * Get the tangent (direction) at a point along a path segment.
   * Useful for orienting tokens along the path.
   */
  getSegmentTangent(segment: PathSegment, t: number): THREE.Vector3 {
    // Derivative of cubic bezier
    // B'(t) = 3(1-t)²(P1-P0) + 6(1-t)t(P2-P1) + 3t²(P3-P2)
    t = Math.max(0, Math.min(1, t));

    const mt = 1 - t;
    const mt2 = mt * mt;
    const t2 = t * t;

    const p0 = segment.start;
    const p1 = segment.control1;
    const p2 = segment.control2;
    const p3 = segment.end;

    const tangent = new THREE.Vector3();

    tangent.x =
      3 * mt2 * (p1.x - p0.x) +
      6 * mt * t * (p2.x - p1.x) +
      3 * t2 * (p3.x - p2.x);

    tangent.y =
      3 * mt2 * (p1.y - p0.y) +
      6 * mt * t * (p2.y - p1.y) +
      3 * t2 * (p3.y - p2.y);

    tangent.z =
      3 * mt2 * (p1.z - p0.z) +
      6 * mt * t * (p2.z - p1.z) +
      3 * t2 * (p3.z - p2.z);

    return tangent.normalize();
  }

  /**
   * Get the next stage in the pipeline.
   */
  getNextStage(stage: PipelineStage): PipelineStage | null {
    const order = [
      PipelineStage.FETCH,
      PipelineStage.DECODE,
      PipelineStage.RENAME,
      PipelineStage.DISPATCH,
      PipelineStage.ISSUE,
      PipelineStage.EXECUTE,
      PipelineStage.WRITEBACK,
      PipelineStage.COMMIT,
    ];

    const index = order.indexOf(stage);
    if (index === -1 || index === order.length - 1) {
      return null;
    }

    return order[index + 1]!;
  }

  /**
   * Get the previous stage in the pipeline.
   */
  getPreviousStage(stage: PipelineStage): PipelineStage | null {
    const order = [
      PipelineStage.FETCH,
      PipelineStage.DECODE,
      PipelineStage.RENAME,
      PipelineStage.DISPATCH,
      PipelineStage.ISSUE,
      PipelineStage.EXECUTE,
      PipelineStage.WRITEBACK,
      PipelineStage.COMMIT,
    ];

    const index = order.indexOf(stage);
    if (index <= 0) {
      return null;
    }

    return order[index - 1]!;
  }

  /**
   * Get execution unit for an instruction type.
   */
  getExecutionUnitForType(instructionType: string): ExecutionUnit {
    switch (instructionType.toLowerCase()) {
      case 'alu':
        return ExecutionUnit.ALU0;
      case 'fp':
        return ExecutionUnit.FPU;
      case 'memory':
        return ExecutionUnit.LOAD;
      case 'branch':
        return ExecutionUnit.BRANCH;
      case 'vector':
        return ExecutionUnit.VECTOR;
      default:
        return ExecutionUnit.ALU0;
    }
  }

  /**
   * Clear the path cache.
   */
  clearPathCache(): void {
    this.pathCache.clear();
  }

  /**
   * Update configuration and recalculate positions.
   */
  updateConfig(config: Partial<PipelineLayoutConfig>): void {
    this.config = { ...this.config, ...config };
    this.stageConfigs.clear();
    this.unitConfigs.clear();
    this.pathCache.clear();
    this.initializeStages();
    this.initializeExecutionUnits();
  }

  /**
   * Get the bounding box for the entire pipeline.
   */
  getPipelineBounds(): THREE.Box3 {
    const bounds = new THREE.Box3();

    for (const config of this.stageConfigs.values()) {
      const halfWidth = config.width / 2;
      const halfHeight = config.height / 2;
      const halfDepth = config.depth / 2;

      bounds.expandByPoint(
        new THREE.Vector3(
          config.position.x - halfWidth,
          config.position.y - halfHeight,
          config.position.z - halfDepth
        )
      );
      bounds.expandByPoint(
        new THREE.Vector3(
          config.position.x + halfWidth,
          config.position.y + halfHeight,
          config.position.z + halfDepth
        )
      );
    }

    for (const config of this.unitConfigs.values()) {
      const halfWidth = config.width / 2;
      const halfHeight = config.height / 2;
      const halfDepth = config.depth / 2;

      bounds.expandByPoint(
        new THREE.Vector3(
          config.position.x - halfWidth,
          config.position.y - halfHeight,
          config.position.z - halfDepth
        )
      );
      bounds.expandByPoint(
        new THREE.Vector3(
          config.position.x + halfWidth,
          config.position.y + halfHeight,
          config.position.z + halfDepth
        )
      );
    }

    return bounds;
  }
}

/**
 * Singleton instance for global pipeline layout.
 */
let globalPipelineLayout: PipelineLayout | null = null;

/**
 * Get the global pipeline layout instance.
 */
export function getPipelineLayout(): PipelineLayout {
  if (!globalPipelineLayout) {
    globalPipelineLayout = new PipelineLayout();
  }
  return globalPipelineLayout;
}

/**
 * Reset the global pipeline layout.
 */
export function resetPipelineLayout(): void {
  if (globalPipelineLayout) {
    globalPipelineLayout.clearPathCache();
    globalPipelineLayout = null;
  }
}
