// ABOUTME: Vector unit lane visualization for SIMD operations.
// ABOUTME: Shows 4 parallel 64-bit lanes with ALU/FMA ops, chaining, and utilization.

import * as THREE from 'three/webgpu';

/**
 * Vector operation types
 */
export enum VectorOpType {
  NONE = 'none',
  ALU = 'alu',
  FMA = 'fma',
  LOAD = 'load',
  STORE = 'store',
  PERMUTE = 'permute',
  COMPARE = 'compare',
  CONVERT = 'convert',
}

/**
 * Lane state
 */
export enum LaneState {
  IDLE = 'idle',
  ACTIVE = 'active',
  STALLED = 'stalled',
  CHAINING = 'chaining',
}

/**
 * Data for a single vector lane
 */
export interface VectorLaneData {
  /** Lane index (0-3) */
  index: number;
  /** Current operation type */
  opType: VectorOpType;
  /** Lane state */
  state: LaneState;
  /** 64-bit value in lane (as bigint or hex string) */
  value: bigint | string;
  /** Source register */
  srcReg: number | null;
  /** Destination register */
  destReg: number | null;
  /** Is this lane part of a chained operation? */
  chained: boolean;
  /** Chain source lane (if chained) */
  chainSource: number | null;
}

/**
 * Vector register file entry
 */
export interface VectorRegister {
  /** Register number */
  regNum: number;
  /** 256-bit value split into 4 lanes */
  lanes: bigint[];
  /** Is this register dirty? */
  dirty: boolean;
  /** Last writer (execution unit) */
  lastWriter: string | null;
}

/**
 * Configuration for vector lane renderer
 */
export interface VectorLaneRendererConfig {
  /** Number of lanes (typically 4 for 256-bit) */
  laneCount: number;
  /** Lane width in units */
  laneWidth: number;
  /** Lane height in units */
  laneHeight: number;
  /** Gap between lanes */
  laneGap: number;
  /** Show lane values */
  showValues: boolean;
  /** Show utilization bars */
  showUtilization: boolean;
  /** Show chaining arrows */
  showChaining: boolean;
  /** Animation speed */
  animationSpeed: number;
}

/**
 * Default configuration
 */
const DEFAULT_CONFIG: VectorLaneRendererConfig = {
  laneCount: 4,
  laneWidth: 2.0,
  laneHeight: 6.0,
  laneGap: 0.3,
  showValues: true,
  showUtilization: true,
  showChaining: true,
  animationSpeed: 1.0,
};

/**
 * Colors for different states and operations
 */
const COLORS = {
  // Lane states
  state: {
    [LaneState.IDLE]: new THREE.Color(0x333333),
    [LaneState.ACTIVE]: new THREE.Color(0x4a90d9),
    [LaneState.STALLED]: new THREE.Color(0xff6b6b),
    [LaneState.CHAINING]: new THREE.Color(0xffa500),
  },
  // Operation types
  opType: {
    [VectorOpType.NONE]: new THREE.Color(0x444444),
    [VectorOpType.ALU]: new THREE.Color(0x32cd32),
    [VectorOpType.FMA]: new THREE.Color(0xff8c00),
    [VectorOpType.LOAD]: new THREE.Color(0x4169e1),
    [VectorOpType.STORE]: new THREE.Color(0x9370db),
    [VectorOpType.PERMUTE]: new THREE.Color(0x20b2aa),
    [VectorOpType.COMPARE]: new THREE.Color(0xdaa520),
    [VectorOpType.CONVERT]: new THREE.Color(0xcd5c5c),
  },
  // UI elements
  utilBar: new THREE.Color(0x00ff00),
  utilBarBg: new THREE.Color(0x222222),
  chainArrow: new THREE.Color(0xffff00),
  border: new THREE.Color(0x666666),
  text: new THREE.Color(0xffffff),
};

/**
 * Internal lane rendering data
 */
interface LaneRenderData {
  data: VectorLaneData;
  container: THREE.Group;
  background: THREE.Mesh;
  opIndicator: THREE.Mesh;
  utilBar: THREE.Mesh;
  utilBarBg: THREE.Mesh;
  chainArrow: THREE.Line | null;
  pulsePhase: number;
}

/**
 * Utilization history for smoothing
 */
interface UtilizationHistory {
  samples: number[];
  maxSamples: number;
  sum: number;
}

/**
 * Vector Lane Renderer
 * Visualizes SIMD vector unit lanes with operations and chaining
 */
export class VectorLaneRenderer {
  private config: VectorLaneRendererConfig;
  private container: THREE.Group;

  // Lane rendering
  private lanes: LaneRenderData[];
  private laneMaterials: Map<LaneState, THREE.MeshBasicMaterial>;
  private opMaterials: Map<VectorOpType, THREE.MeshBasicMaterial>;

  // Utilization tracking
  private utilizationHistory: UtilizationHistory[];
  private overallUtilization: number = 0;

  // Chain visualization
  private chainGroup: THREE.Group;
  private chainMaterial: THREE.LineBasicMaterial;

  // Animation
  private animationTime: number = 0;

  // Statistics
  private totalOps: number = 0;
  private opCounts: Map<VectorOpType, number>;
  private chainedOps: number = 0;

  // Callbacks
  private onLaneClick: ((laneIndex: number, data: VectorLaneData) => void) | null = null;

  constructor(config: Partial<VectorLaneRendererConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.container = new THREE.Group();
    this.container.name = 'VectorLaneRenderer';

    this.lanes = [];
    this.laneMaterials = new Map();
    this.opMaterials = new Map();
    this.utilizationHistory = [];
    this.opCounts = new Map();

    // Initialize materials
    this.initializeMaterials();

    // Create lane structures
    this.createLanes();

    // Create chain visualization group
    this.chainGroup = new THREE.Group();
    this.chainGroup.name = 'ChainArrows';
    this.container.add(this.chainGroup);

    this.chainMaterial = new THREE.LineBasicMaterial({
      color: COLORS.chainArrow,
      transparent: true,
      opacity: 0.8,
    });

    // Initialize op counts
    for (const opType of Object.values(VectorOpType)) {
      this.opCounts.set(opType, 0);
    }
  }

  /**
   * Get the container group for adding to scene
   */
  getObject3D(): THREE.Group {
    return this.container;
  }

  /**
   * Initialize materials for different states
   */
  private initializeMaterials(): void {
    // Lane state materials
    for (const state of Object.values(LaneState)) {
      this.laneMaterials.set(state, new THREE.MeshBasicMaterial({
        color: COLORS.state[state],
        transparent: true,
        opacity: 0.6,
      }));
    }

    // Operation type materials
    for (const opType of Object.values(VectorOpType)) {
      this.opMaterials.set(opType, new THREE.MeshBasicMaterial({
        color: COLORS.opType[opType],
      }));
    }
  }

  /**
   * Create lane visual structures
   */
  private createLanes(): void {
    const totalWidth = this.config.laneCount * this.config.laneWidth +
      (this.config.laneCount - 1) * this.config.laneGap;
    const startX = -totalWidth / 2 + this.config.laneWidth / 2;

    for (let i = 0; i < this.config.laneCount; i++) {
      const x = startX + i * (this.config.laneWidth + this.config.laneGap);

      const laneContainer = new THREE.Group();
      laneContainer.position.set(x, 0, 0);
      laneContainer.name = `Lane_${i}`;

      // Background box
      const bgGeom = new THREE.BoxGeometry(
        this.config.laneWidth,
        this.config.laneHeight,
        0.1
      );
      const bgMat = this.laneMaterials.get(LaneState.IDLE)!.clone();
      const background = new THREE.Mesh(bgGeom, bgMat);
      background.name = `Lane_${i}_Background`;
      laneContainer.add(background);

      // Border
      const borderGeom = new THREE.EdgesGeometry(bgGeom);
      const borderMat = new THREE.LineBasicMaterial({ color: COLORS.border });
      const border = new THREE.LineSegments(borderGeom, borderMat);
      border.name = `Lane_${i}_Border`;
      laneContainer.add(border);

      // Operation type indicator (small box at top)
      const opGeom = new THREE.BoxGeometry(
        this.config.laneWidth * 0.8,
        this.config.laneHeight * 0.15,
        0.15
      );
      const opMat = this.opMaterials.get(VectorOpType.NONE)!.clone();
      const opIndicator = new THREE.Mesh(opGeom, opMat);
      opIndicator.position.set(0, this.config.laneHeight * 0.4, 0.1);
      opIndicator.name = `Lane_${i}_OpIndicator`;
      laneContainer.add(opIndicator);

      // Utilization bar background
      const utilBgGeom = new THREE.BoxGeometry(
        this.config.laneWidth * 0.1,
        this.config.laneHeight * 0.7,
        0.05
      );
      const utilBgMat = new THREE.MeshBasicMaterial({ color: COLORS.utilBarBg });
      const utilBarBg = new THREE.Mesh(utilBgGeom, utilBgMat);
      utilBarBg.position.set(this.config.laneWidth * 0.4, -this.config.laneHeight * 0.1, 0.1);
      utilBarBg.visible = this.config.showUtilization;
      utilBarBg.name = `Lane_${i}_UtilBarBg`;
      laneContainer.add(utilBarBg);

      // Utilization bar fill
      const utilGeom = new THREE.BoxGeometry(
        this.config.laneWidth * 0.08,
        this.config.laneHeight * 0.7,
        0.08
      );
      const utilMat = new THREE.MeshBasicMaterial({ color: COLORS.utilBar });
      const utilBar = new THREE.Mesh(utilGeom, utilMat);
      utilBar.position.set(this.config.laneWidth * 0.4, -this.config.laneHeight * 0.1, 0.12);
      utilBar.scale.y = 0;
      utilBar.visible = this.config.showUtilization;
      utilBar.name = `Lane_${i}_UtilBar`;
      laneContainer.add(utilBar);

      this.container.add(laneContainer);

      // Initialize lane data
      const laneData: LaneRenderData = {
        data: {
          index: i,
          opType: VectorOpType.NONE,
          state: LaneState.IDLE,
          value: BigInt(0),
          srcReg: null,
          destReg: null,
          chained: false,
          chainSource: null,
        },
        container: laneContainer,
        background,
        opIndicator,
        utilBar,
        utilBarBg,
        chainArrow: null,
        pulsePhase: Math.random() * Math.PI * 2,
      };

      this.lanes.push(laneData);

      // Initialize utilization history
      this.utilizationHistory.push({
        samples: [],
        maxSamples: 60,
        sum: 0,
      });
    }
  }

  /**
   * Update lane data
   */
  updateLanes(laneData: VectorLaneData[]): void {
    for (let i = 0; i < this.config.laneCount && i < laneData.length; i++) {
      const data = laneData[i];
      const lane = this.lanes[i];
      if (!data || !lane) continue;

      lane.data = data;

      // Update background color based on state
      const bgMat = lane.background.material as THREE.MeshBasicMaterial;
      bgMat.color.copy(COLORS.state[data.state]);

      // Update operation indicator
      const opMat = lane.opIndicator.material as THREE.MeshBasicMaterial;
      opMat.color.copy(COLORS.opType[data.opType]);

      // Track statistics
      if (data.opType !== VectorOpType.NONE) {
        this.totalOps++;
        const count = this.opCounts.get(data.opType) || 0;
        this.opCounts.set(data.opType, count + 1);
      }
      if (data.chained) {
        this.chainedOps++;
      }

      // Update utilization history
      const isActive = data.state === LaneState.ACTIVE || data.state === LaneState.CHAINING;
      this.updateUtilizationHistory(i, isActive ? 1 : 0);
    }

    // Update chain visualization
    this.updateChainArrows(laneData);

    // Calculate overall utilization
    this.calculateOverallUtilization();
  }

  /**
   * Update utilization history for a lane
   */
  private updateUtilizationHistory(laneIndex: number, value: number): void {
    const history = this.utilizationHistory[laneIndex];
    if (!history) return;

    // Add new sample
    history.samples.push(value);
    history.sum += value;

    // Remove old samples
    while (history.samples.length > history.maxSamples) {
      const removed = history.samples.shift();
      if (removed !== undefined) {
        history.sum -= removed;
      }
    }

    // Update utilization bar
    const utilization = history.samples.length > 0
      ? history.sum / history.samples.length
      : 0;

    const lane = this.lanes[laneIndex];
    if (!lane) return;

    lane.utilBar.scale.y = utilization;

    // Position the bar so it grows from bottom
    const fullHeight = this.config.laneHeight * 0.7;
    const currentHeight = fullHeight * utilization;
    lane.utilBar.position.y = -this.config.laneHeight * 0.1 - (fullHeight - currentHeight) / 2;

    // Color based on utilization
    const utilMat = lane.utilBar.material as THREE.MeshBasicMaterial;
    if (utilization < 0.5) {
      utilMat.color.setHex(0xff0000).lerp(new THREE.Color(0xffff00), utilization * 2);
    } else {
      utilMat.color.setHex(0xffff00).lerp(new THREE.Color(0x00ff00), (utilization - 0.5) * 2);
    }
  }

  /**
   * Calculate overall utilization across all lanes
   */
  private calculateOverallUtilization(): void {
    let totalUtil = 0;
    for (const history of this.utilizationHistory) {
      if (history.samples.length > 0) {
        totalUtil += history.sum / history.samples.length;
      }
    }
    this.overallUtilization = totalUtil / this.config.laneCount;
  }

  /**
   * Update chain arrows between lanes
   */
  private updateChainArrows(laneData: VectorLaneData[]): void {
    if (!this.config.showChaining) return;

    // Clear existing arrows
    while (this.chainGroup.children.length > 0) {
      const child = this.chainGroup.children[0];
      if (child) {
        this.chainGroup.remove(child);
        if (child instanceof THREE.Line) {
          child.geometry.dispose();
        }
      }
    }

    // Create new arrows for chained operations
    for (let i = 0; i < laneData.length; i++) {
      const data = laneData[i];
      const destLane = this.lanes[i];
      if (!data || !destLane) continue;

      if (data.chained && data.chainSource !== null && data.chainSource < this.config.laneCount) {
        const sourceLane = this.lanes[data.chainSource];
        if (!sourceLane) continue;

        // Create arrow from source to destination
        const sourcePos = sourceLane.container.position.clone();
        const destPos = destLane.container.position.clone();

        // Offset to show bypass path
        sourcePos.y -= this.config.laneHeight * 0.2;
        destPos.y -= this.config.laneHeight * 0.2;

        // Create curved arrow
        const midPoint = new THREE.Vector3().addVectors(sourcePos, destPos).multiplyScalar(0.5);
        midPoint.y -= this.config.laneHeight * 0.15;
        midPoint.z = 0.2;

        const curve = new THREE.QuadraticBezierCurve3(sourcePos, midPoint, destPos);
        const points = curve.getPoints(16);

        const geometry = new THREE.BufferGeometry().setFromPoints(points);
        const arrow = new THREE.Line(geometry, this.chainMaterial);
        arrow.name = `Chain_${data.chainSource}_${i}`;

        this.chainGroup.add(arrow);

        // Store reference
        destLane.chainArrow = arrow;
      } else {
        destLane.chainArrow = null;
      }
    }
  }

  /**
   * Update animation (call each frame)
   */
  update(deltaTime: number): void {
    this.animationTime += deltaTime * this.config.animationSpeed;

    for (const lane of this.lanes) {
      // Pulse active/stalled lanes
      if (lane.data.state === LaneState.ACTIVE || lane.data.state === LaneState.STALLED) {
        lane.pulsePhase += deltaTime * 4;
        const pulse = 0.5 + Math.sin(lane.pulsePhase) * 0.1;
        const bgMat = lane.background.material as THREE.MeshBasicMaterial;
        bgMat.opacity = pulse;
      } else if (lane.data.state === LaneState.CHAINING) {
        // Faster pulse for chaining
        lane.pulsePhase += deltaTime * 8;
        const pulse = 0.6 + Math.sin(lane.pulsePhase) * 0.15;
        const bgMat = lane.background.material as THREE.MeshBasicMaterial;
        bgMat.opacity = pulse;
      } else {
        const bgMat = lane.background.material as THREE.MeshBasicMaterial;
        bgMat.opacity = 0.6;
      }

      // Animate chain arrows
      if (lane.chainArrow) {
        const chainMat = lane.chainArrow.material as THREE.LineBasicMaterial;
        const flash = 0.6 + Math.sin(this.animationTime * 6) * 0.4;
        chainMat.opacity = flash;
      }
    }
  }

  /**
   * Get lane at position (for picking)
   */
  getLaneAtPosition(raycaster: THREE.Raycaster): number | null {
    for (let i = 0; i < this.lanes.length; i++) {
      const lane = this.lanes[i];
      if (!lane) continue;
      const intersects = raycaster.intersectObject(lane.background);
      if (intersects.length > 0) {
        return i;
      }
    }
    return null;
  }

  /**
   * Handle click on lane
   */
  handleClick(laneIndex: number): void {
    const lane = this.lanes[laneIndex];
    if (this.onLaneClick && laneIndex >= 0 && laneIndex < this.lanes.length && lane) {
      this.onLaneClick(laneIndex, lane.data);
    }
  }

  /**
   * Set click callback
   */
  setOnLaneClick(callback: (laneIndex: number, data: VectorLaneData) => void): void {
    this.onLaneClick = callback;
  }

  /**
   * Get overall utilization (0-1)
   */
  getUtilization(): number {
    return this.overallUtilization;
  }

  /**
   * Get utilization per lane
   */
  getLaneUtilizations(): number[] {
    return this.utilizationHistory.map(history =>
      history.samples.length > 0 ? history.sum / history.samples.length : 0
    );
  }

  /**
   * Get operation counts
   */
  getOpCounts(): Map<VectorOpType, number> {
    return new Map(this.opCounts);
  }

  /**
   * Get total operations processed
   */
  getTotalOps(): number {
    return this.totalOps;
  }

  /**
   * Get chained operation count
   */
  getChainedOps(): number {
    return this.chainedOps;
  }

  /**
   * Get chaining percentage
   */
  getChainingPercentage(): number {
    return this.totalOps > 0 ? this.chainedOps / this.totalOps : 0;
  }

  /**
   * Reset statistics
   */
  resetStatistics(): void {
    this.totalOps = 0;
    this.chainedOps = 0;
    for (const opType of Object.values(VectorOpType)) {
      this.opCounts.set(opType, 0);
    }

    // Clear utilization history
    for (const history of this.utilizationHistory) {
      history.samples = [];
      history.sum = 0;
    }
  }

  /**
   * Toggle utilization bar visibility
   */
  setShowUtilization(show: boolean): void {
    this.config.showUtilization = show;
    for (const lane of this.lanes) {
      lane.utilBar.visible = show;
      lane.utilBarBg.visible = show;
    }
  }

  /**
   * Toggle chaining arrow visibility
   */
  setShowChaining(show: boolean): void {
    this.config.showChaining = show;
    this.chainGroup.visible = show;
  }

  /**
   * Get configuration
   */
  getConfig(): VectorLaneRendererConfig {
    return { ...this.config };
  }

  /**
   * Get lane data
   */
  getLaneData(index: number): VectorLaneData | null {
    const lane = this.lanes[index];
    if (index >= 0 && index < this.lanes.length && lane) {
      return { ...lane.data };
    }
    return null;
  }

  /**
   * Dispose of resources
   */
  dispose(): void {
    // Dispose lane resources
    for (const lane of this.lanes) {
      (lane.background.geometry as THREE.BufferGeometry).dispose();
      (lane.background.material as THREE.Material).dispose();
      (lane.opIndicator.geometry as THREE.BufferGeometry).dispose();
      (lane.opIndicator.material as THREE.Material).dispose();
      (lane.utilBar.geometry as THREE.BufferGeometry).dispose();
      (lane.utilBar.material as THREE.Material).dispose();
      (lane.utilBarBg.geometry as THREE.BufferGeometry).dispose();
      (lane.utilBarBg.material as THREE.Material).dispose();

      if (lane.chainArrow) {
        lane.chainArrow.geometry.dispose();
      }

      // Dispose container children
      while (lane.container.children.length > 0) {
        const child = lane.container.children[0];
        if (child) {
          lane.container.remove(child);
        }
      }
    }

    // Dispose materials
    for (const material of this.laneMaterials.values()) {
      material.dispose();
    }
    for (const material of this.opMaterials.values()) {
      material.dispose();
    }
    this.chainMaterial.dispose();

    // Clear chain group
    while (this.chainGroup.children.length > 0) {
      const child = this.chainGroup.children[0];
      if (child) {
        this.chainGroup.remove(child);
        if (child instanceof THREE.Line) {
          child.geometry.dispose();
        }
      }
    }

    // Clear arrays
    this.lanes = [];
    this.utilizationHistory = [];
    this.opCounts.clear();
    this.onLaneClick = null;
  }
}

/**
 * Factory for common vector configurations
 */
export const VectorConfigs = {
  /** Standard 256-bit (4 x 64-bit lanes) */
  standard256(): Partial<VectorLaneRendererConfig> {
    return {
      laneCount: 4,
      laneWidth: 2.0,
      laneHeight: 6.0,
      laneGap: 0.3,
    };
  },

  /** 512-bit configuration (8 x 64-bit lanes) */
  wide512(): Partial<VectorLaneRendererConfig> {
    return {
      laneCount: 8,
      laneWidth: 1.5,
      laneHeight: 6.0,
      laneGap: 0.2,
    };
  },

  /** Compact view */
  compact(): Partial<VectorLaneRendererConfig> {
    return {
      laneCount: 4,
      laneWidth: 1.0,
      laneHeight: 3.0,
      laneGap: 0.15,
      showValues: false,
    };
  },
};
