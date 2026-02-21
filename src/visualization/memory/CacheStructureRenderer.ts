// ABOUTME: Renders cache structure as 3D array of cache lines.
// ABOUTME: Visualizes cache states with colors and supports interactive inspection.

import * as THREE from 'three/webgpu';
import { Easing } from '../animation/EasingFunctions';

/**
 * Cache line states.
 */
export enum CacheLineState {
  INVALID = 'invalid',
  CLEAN = 'clean',
  DIRTY = 'dirty',
  ACCESSED = 'accessed',
  EVICTING = 'evicting',
  PREFETCHED = 'prefetched',
  EXCLUSIVE = 'exclusive',
  SHARED = 'shared',
  MODIFIED = 'modified',
}

/**
 * Colors for cache line states.
 */
export const CACHE_STATE_COLORS: Record<CacheLineState, number> = {
  [CacheLineState.INVALID]: 0x4444aa,    // Blue
  [CacheLineState.CLEAN]: 0x44aa44,      // Green
  [CacheLineState.DIRTY]: 0xff8844,      // Orange
  [CacheLineState.ACCESSED]: 0xff4444,   // Red (fades)
  [CacheLineState.EVICTING]: 0xffff44,   // Yellow
  [CacheLineState.PREFETCHED]: 0xaa44ff, // Purple
  [CacheLineState.EXCLUSIVE]: 0x44ffaa,  // Teal
  [CacheLineState.SHARED]: 0x88ff88,     // Light green
  [CacheLineState.MODIFIED]: 0xff6644,   // Red-orange
};

/**
 * Cache configuration.
 */
export interface CacheConfig {
  /** Number of sets */
  sets: number;
  /** Number of ways (associativity) */
  ways: number;
  /** Cache line size in bytes */
  lineSize: number;
  /** Cache name (e.g., "L1D", "L2") */
  name: string;
}

/**
 * Visual configuration for cache rendering.
 */
export interface CacheRenderConfig {
  /** Width of a single cache line cell */
  cellWidth?: number;
  /** Height of a single cache line cell */
  cellHeight?: number;
  /** Depth spacing between ways */
  wayDepth?: number;
  /** Gap between cells */
  cellGap?: number;
  /** Whether to show set labels */
  showSetLabels?: boolean;
  /** Whether to show way labels */
  showWayLabels?: boolean;
  /** Access fade duration (ms) */
  accessFadeDuration?: number;
  /** Whether to enable hover highlighting */
  enableHover?: boolean;
  /** Highlight color for hover */
  hoverColor?: number;
}

const DEFAULT_RENDER_CONFIG: Required<CacheRenderConfig> = {
  cellWidth: 2,
  cellHeight: 0.5,
  wayDepth: 1.5,
  cellGap: 0.1,
  showSetLabels: true,
  showWayLabels: true,
  accessFadeDuration: 1000,
  enableHover: true,
  hoverColor: 0xffffff,
};

/**
 * Data for a single cache line.
 */
export interface CacheLineData {
  /** Set index */
  set: number;
  /** Way index */
  way: number;
  /** Current state */
  state: CacheLineState;
  /** Tag bits */
  tag: bigint;
  /** Whether this line is valid */
  valid: boolean;
  /** Whether this line is dirty */
  dirty: boolean;
  /** LRU counter value */
  lruCounter: number;
  /** Time of last access (for fade animation) */
  lastAccessTime: number;
  /** Address range start */
  addressStart: bigint;
  /** Address range end */
  addressEnd: bigint;
}

/**
 * Visual representation of a cache line.
 */
interface CacheLineVisual {
  /** Mesh for the cache line */
  mesh: THREE.Mesh;
  /** Outline mesh for highlighting */
  outlineMesh: THREE.Mesh;
  /** Current color */
  currentColor: THREE.Color;
  /** Target color (for animations) */
  targetColor: THREE.Color;
  /** Associated data */
  data: CacheLineData;
  /** Is currently highlighted */
  isHighlighted: boolean;
}

/**
 * Event data for cache line interactions.
 */
export interface CacheLineEventData {
  set: number;
  way: number;
  state: CacheLineState;
  tag: bigint;
  address: bigint;
}

/**
 * Callback type for cache line events.
 */
export type CacheLineCallback = (event: CacheLineEventData) => void;

/**
 * Renders a cache structure as a 3D visualization.
 */
export class CacheStructureRenderer {
  private cacheConfig: CacheConfig;
  private renderConfig: Required<CacheRenderConfig>;

  // Visual components
  private container: THREE.Group;
  private lineVisuals: CacheLineVisual[][] = []; // [set][way]
  private labelSprites: THREE.Sprite[] = [];

  // Shared geometry and materials
  private cellGeometry: THREE.BoxGeometry | null = null;
  private outlineGeometry: THREE.EdgesGeometry | null = null;
  private stateMaterials: Map<CacheLineState, THREE.MeshStandardMaterial> = new Map();
  private outlineMaterial: THREE.LineBasicMaterial | null = null;
  private highlightMaterial: THREE.MeshBasicMaterial | null = null;

  // State
  private time: number = 0;
  private hoveredLine: CacheLineVisual | null = null;

  // Callbacks
  private onClickCallbacks: CacheLineCallback[] = [];
  private onHoverCallbacks: CacheLineCallback[] = [];

  constructor(cacheConfig: CacheConfig, renderConfig: CacheRenderConfig = {}) {
    this.cacheConfig = cacheConfig;
    this.renderConfig = { ...DEFAULT_RENDER_CONFIG, ...renderConfig };

    this.container = new THREE.Group();
    this.container.name = `Cache_${cacheConfig.name}`;

    this.initializeMaterials();
    this.initializeGeometry();
    this.createCacheVisualization();
  }

  /**
   * Initialize shared materials.
   */
  private initializeMaterials(): void {
    // Materials for each cache state
    for (const state of Object.values(CacheLineState)) {
      const material = new THREE.MeshStandardMaterial({
        color: CACHE_STATE_COLORS[state],
        metalness: 0.3,
        roughness: 0.7,
        transparent: true,
        opacity: 0.9,
      });
      this.stateMaterials.set(state, material);
    }

    // Outline material
    this.outlineMaterial = new THREE.LineBasicMaterial({
      color: 0x888888,
      transparent: true,
      opacity: 0.5,
    });

    // Highlight material
    this.highlightMaterial = new THREE.MeshBasicMaterial({
      color: this.renderConfig.hoverColor,
      transparent: true,
      opacity: 0.3,
      side: THREE.BackSide,
    });
  }

  /**
   * Initialize shared geometry.
   */
  private initializeGeometry(): void {
    const { cellWidth, cellHeight, wayDepth } = this.renderConfig;

    this.cellGeometry = new THREE.BoxGeometry(
      cellWidth,
      cellHeight,
      wayDepth * 0.8
    );

    this.outlineGeometry = new THREE.EdgesGeometry(this.cellGeometry);
  }

  /**
   * Create the complete cache visualization.
   */
  private createCacheVisualization(): void {
    const { sets, ways } = this.cacheConfig;
    const { cellWidth, cellHeight, wayDepth, cellGap } = this.renderConfig;

    // Initialize line visuals array
    this.lineVisuals = [];

    for (let setIdx = 0; setIdx < sets; setIdx++) {
      this.lineVisuals[setIdx] = [];

      for (let wayIdx = 0; wayIdx < ways; wayIdx++) {
        // Calculate position
        const x = 0;
        const y = -setIdx * (cellHeight + cellGap);
        const z = wayIdx * (wayDepth + cellGap);

        // Create initial data
        const data: CacheLineData = {
          set: setIdx,
          way: wayIdx,
          state: CacheLineState.INVALID,
          tag: BigInt(0),
          valid: false,
          dirty: false,
          lruCounter: ways - wayIdx - 1,
          lastAccessTime: 0,
          addressStart: BigInt(0),
          addressEnd: BigInt(0),
        };

        // Create mesh
        const material = this.stateMaterials.get(CacheLineState.INVALID)!.clone();
        const mesh = new THREE.Mesh(this.cellGeometry!, material);
        mesh.position.set(x, y, z);
        mesh.userData = { set: setIdx, way: wayIdx };
        this.container.add(mesh);

        // Create outline
        const outlineMesh = new THREE.LineSegments(
          this.outlineGeometry!,
          this.outlineMaterial!.clone()
        );
        outlineMesh.position.copy(mesh.position);
        this.container.add(outlineMesh);

        // Store visual
        const visual: CacheLineVisual = {
          mesh,
          outlineMesh: outlineMesh as unknown as THREE.Mesh,
          currentColor: new THREE.Color(CACHE_STATE_COLORS[CacheLineState.INVALID]),
          targetColor: new THREE.Color(CACHE_STATE_COLORS[CacheLineState.INVALID]),
          data,
          isHighlighted: false,
        };

        this.lineVisuals[setIdx]![wayIdx] = visual;
      }
    }

    // Create labels if enabled
    if (this.renderConfig.showSetLabels) {
      this.createSetLabels();
    }

    if (this.renderConfig.showWayLabels) {
      this.createWayLabels();
    }
  }

  /**
   * Create set index labels.
   */
  private createSetLabels(): void {
    const { sets } = this.cacheConfig;
    const { cellHeight, cellGap, cellWidth } = this.renderConfig;

    for (let setIdx = 0; setIdx < sets; setIdx++) {
      const y = -setIdx * (cellHeight + cellGap);

      const sprite = this.createTextSprite(`S${setIdx}`, 0x888888);
      sprite.position.set(-cellWidth - 1, y, 0);
      sprite.scale.set(1, 0.5, 1);
      this.container.add(sprite);
      this.labelSprites.push(sprite);
    }
  }

  /**
   * Create way index labels.
   */
  private createWayLabels(): void {
    const { ways } = this.cacheConfig;
    const { cellHeight, cellGap, wayDepth } = this.renderConfig;

    for (let wayIdx = 0; wayIdx < ways; wayIdx++) {
      const z = wayIdx * (wayDepth + cellGap);

      const sprite = this.createTextSprite(`W${wayIdx}`, 0x888888);
      sprite.position.set(0, cellHeight + 0.5, z);
      sprite.scale.set(1, 0.5, 1);
      this.container.add(sprite);
      this.labelSprites.push(sprite);
    }
  }

  /**
   * Create a text sprite for labels.
   */
  private createTextSprite(text: string, color: number): THREE.Sprite {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d')!;
    canvas.width = 128;
    canvas.height = 64;

    context.fillStyle = `#${color.toString(16).padStart(6, '0')}`;
    context.font = '32px monospace';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(text, 64, 32);

    const texture = new THREE.CanvasTexture(canvas);
    const spriteMaterial = new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
    });

    return new THREE.Sprite(spriteMaterial);
  }

  /**
   * Get the container group for adding to scene.
   */
  getContainer(): THREE.Group {
    return this.container;
  }

  /**
   * Update a cache line's state.
   */
  updateLine(set: number, way: number, state: CacheLineState, data?: Partial<CacheLineData>): void {
    if (set < 0 || set >= this.cacheConfig.sets ||
        way < 0 || way >= this.cacheConfig.ways) {
      return;
    }

    const visual = this.lineVisuals[set]![way]!;

    // Update data
    visual.data.state = state;
    if (data) {
      Object.assign(visual.data, data);
    }

    // Update target color
    visual.targetColor.setHex(CACHE_STATE_COLORS[state]);

    // If accessed, record time for fade animation
    if (state === CacheLineState.ACCESSED) {
      visual.data.lastAccessTime = this.time;
    }

    // Immediate color update for non-accessed states
    if (state !== CacheLineState.ACCESSED) {
      visual.currentColor.copy(visual.targetColor);
      (visual.mesh.material as THREE.MeshStandardMaterial).color.copy(visual.currentColor);
    }
  }

  /**
   * Mark a cache line as accessed (triggers fade animation).
   */
  markAccessed(set: number, way: number): void {
    if (set < 0 || set >= this.cacheConfig.sets ||
        way < 0 || way >= this.cacheConfig.ways) {
      return;
    }

    const visual = this.lineVisuals[set]![way]!;
    const previousState = visual.data.state;

    // Flash to accessed color
    visual.data.lastAccessTime = this.time;
    visual.currentColor.setHex(CACHE_STATE_COLORS[CacheLineState.ACCESSED]);
    (visual.mesh.material as THREE.MeshStandardMaterial).color.copy(visual.currentColor);

    // Target color is the previous state (for fade back)
    visual.targetColor.setHex(CACHE_STATE_COLORS[previousState]);
  }

  /**
   * Update animation (access fade effects).
   * @param deltaTime Time since last update in seconds
   */
  update(deltaTime: number): void {
    this.time += deltaTime * 1000; // Convert to ms

    const { accessFadeDuration } = this.renderConfig;

    for (const setVisuals of this.lineVisuals) {
      for (const visual of setVisuals) {
        // Handle access fade animation
        if (visual.data.lastAccessTime > 0) {
          const elapsed = this.time - visual.data.lastAccessTime;

          if (elapsed < accessFadeDuration) {
            // Interpolate color from accessed to target
            const t = elapsed / accessFadeDuration;
            const easedT = Easing.easeOutQuad(t);

            const accessedColor = new THREE.Color(CACHE_STATE_COLORS[CacheLineState.ACCESSED]);
            visual.currentColor.lerpColors(accessedColor, visual.targetColor, easedT);
            (visual.mesh.material as THREE.MeshStandardMaterial).color.copy(visual.currentColor);
          } else {
            // Animation complete
            visual.currentColor.copy(visual.targetColor);
            (visual.mesh.material as THREE.MeshStandardMaterial).color.copy(visual.currentColor);
            visual.data.lastAccessTime = 0;
          }
        }
      }
    }
  }

  /**
   * Handle mouse move for hover effects.
   */
  handleMouseMove(raycaster: THREE.Raycaster): CacheLineData | null {
    if (!this.renderConfig.enableHover) {
      return null;
    }

    // Get all meshes
    const meshes: THREE.Mesh[] = [];
    for (const setVisuals of this.lineVisuals) {
      for (const visual of setVisuals) {
        meshes.push(visual.mesh);
      }
    }

    const intersects = raycaster.intersectObjects(meshes);

    // Clear previous hover
    if (this.hoveredLine) {
      this.hoveredLine.isHighlighted = false;
      (this.hoveredLine.outlineMesh.material as THREE.LineBasicMaterial).color.setHex(0x888888);
      (this.hoveredLine.outlineMesh.material as THREE.LineBasicMaterial).opacity = 0.5;
    }

    if (intersects.length > 0) {
      const intersectedMesh = intersects[0]!.object as THREE.Mesh;
      const { set, way } = intersectedMesh.userData as { set: number; way: number };
      const visual = this.lineVisuals[set]![way]!;

      // Highlight this line
      visual.isHighlighted = true;
      (visual.outlineMesh.material as THREE.LineBasicMaterial).color.setHex(this.renderConfig.hoverColor);
      (visual.outlineMesh.material as THREE.LineBasicMaterial).opacity = 1.0;
      this.hoveredLine = visual;

      // Notify hover callbacks
      this.notifyHover(visual.data);

      return visual.data;
    }

    this.hoveredLine = null;
    return null;
  }

  /**
   * Handle mouse click for selection.
   */
  handleClick(raycaster: THREE.Raycaster): CacheLineData | null {
    // Get all meshes
    const meshes: THREE.Mesh[] = [];
    for (const setVisuals of this.lineVisuals) {
      for (const visual of setVisuals) {
        meshes.push(visual.mesh);
      }
    }

    const intersects = raycaster.intersectObjects(meshes);

    if (intersects.length > 0) {
      const intersectedMesh = intersects[0]!.object as THREE.Mesh;
      const { set, way } = intersectedMesh.userData as { set: number; way: number };
      const visual = this.lineVisuals[set]![way]!;

      // Notify click callbacks
      this.notifyClick(visual.data);

      return visual.data;
    }

    return null;
  }

  /**
   * Register click callback.
   */
  onClick(callback: CacheLineCallback): void {
    this.onClickCallbacks.push(callback);
  }

  /**
   * Register hover callback.
   */
  onHover(callback: CacheLineCallback): void {
    this.onHoverCallbacks.push(callback);
  }

  /**
   * Notify click callbacks.
   */
  private notifyClick(data: CacheLineData): void {
    const event: CacheLineEventData = {
      set: data.set,
      way: data.way,
      state: data.state,
      tag: data.tag,
      address: data.addressStart,
    };

    for (const callback of this.onClickCallbacks) {
      try {
        callback(event);
      } catch (error) {
        console.error('CacheStructureRenderer: Error in click callback', error);
      }
    }
  }

  /**
   * Notify hover callbacks.
   */
  private notifyHover(data: CacheLineData): void {
    const event: CacheLineEventData = {
      set: data.set,
      way: data.way,
      state: data.state,
      tag: data.tag,
      address: data.addressStart,
    };

    for (const callback of this.onHoverCallbacks) {
      try {
        callback(event);
      } catch (error) {
        console.error('CacheStructureRenderer: Error in hover callback', error);
      }
    }
  }

  /**
   * Get cache line data at a specific location.
   */
  getLineData(set: number, way: number): CacheLineData | undefined {
    if (set < 0 || set >= this.cacheConfig.sets ||
        way < 0 || way >= this.cacheConfig.ways) {
      return undefined;
    }

    return this.lineVisuals[set]![way]!.data;
  }

  /**
   * Get all lines in a specific state.
   */
  getLinesByState(state: CacheLineState): CacheLineData[] {
    const result: CacheLineData[] = [];

    for (const setVisuals of this.lineVisuals) {
      for (const visual of setVisuals) {
        if (visual.data.state === state) {
          result.push(visual.data);
        }
      }
    }

    return result;
  }

  /**
   * Get cache statistics.
   */
  getStats(): {
    totalLines: number;
    validLines: number;
    dirtyLines: number;
    stateBreakdown: Map<CacheLineState, number>;
  } {
    let validLines = 0;
    let dirtyLines = 0;
    const stateBreakdown = new Map<CacheLineState, number>();

    // Initialize state breakdown
    for (const state of Object.values(CacheLineState)) {
      stateBreakdown.set(state, 0);
    }

    for (const setVisuals of this.lineVisuals) {
      for (const visual of setVisuals) {
        const data = visual.data;

        if (data.valid) {
          validLines++;
        }

        if (data.dirty) {
          dirtyLines++;
        }

        const count = stateBreakdown.get(data.state) ?? 0;
        stateBreakdown.set(data.state, count + 1);
      }
    }

    return {
      totalLines: this.cacheConfig.sets * this.cacheConfig.ways,
      validLines,
      dirtyLines,
      stateBreakdown,
    };
  }

  /**
   * Invalidate all cache lines.
   */
  invalidateAll(): void {
    for (const setVisuals of this.lineVisuals) {
      for (const visual of setVisuals) {
        this.updateLine(visual.data.set, visual.data.way, CacheLineState.INVALID, {
          valid: false,
          dirty: false,
          tag: BigInt(0),
        });
      }
    }
  }

  /**
   * Invalidate all lines in a specific set.
   */
  invalidateSet(set: number): void {
    if (set < 0 || set >= this.cacheConfig.sets) {
      return;
    }

    const setVisuals = this.lineVisuals[set]!;
    for (const visual of setVisuals) {
      this.updateLine(set, visual.data.way, CacheLineState.INVALID, {
        valid: false,
        dirty: false,
        tag: BigInt(0),
      });
    }
  }

  /**
   * Get cache configuration.
   */
  getCacheConfig(): CacheConfig {
    return { ...this.cacheConfig };
  }

  /**
   * Update render configuration.
   */
  updateRenderConfig(config: Partial<CacheRenderConfig>): void {
    this.renderConfig = { ...this.renderConfig, ...config };

    // Update highlight material color if changed
    if (config.hoverColor !== undefined && this.highlightMaterial) {
      this.highlightMaterial.color.setHex(config.hoverColor);
    }
  }

  /**
   * Dispose of all resources.
   */
  dispose(): void {
    // Dispose materials
    for (const material of this.stateMaterials.values()) {
      material.dispose();
    }
    this.stateMaterials.clear();

    if (this.outlineMaterial) {
      this.outlineMaterial.dispose();
      this.outlineMaterial = null;
    }

    if (this.highlightMaterial) {
      this.highlightMaterial.dispose();
      this.highlightMaterial = null;
    }

    // Dispose geometry
    if (this.cellGeometry) {
      this.cellGeometry.dispose();
      this.cellGeometry = null;
    }

    if (this.outlineGeometry) {
      this.outlineGeometry.dispose();
      this.outlineGeometry = null;
    }

    // Dispose line visuals
    for (const setVisuals of this.lineVisuals) {
      for (const visual of setVisuals) {
        (visual.mesh.material as THREE.Material).dispose();
        (visual.outlineMesh.material as THREE.Material).dispose();
      }
    }
    this.lineVisuals = [];

    // Dispose label sprites
    for (const sprite of this.labelSprites) {
      (sprite.material as THREE.SpriteMaterial).map?.dispose();
      (sprite.material as THREE.SpriteMaterial).dispose();
    }
    this.labelSprites = [];

    // Clear container
    while (this.container.children.length > 0) {
      this.container.remove(this.container.children[0]!);
    }

    // Clear callbacks
    this.onClickCallbacks = [];
    this.onHoverCallbacks = [];
  }
}

/**
 * Factory function to create common cache configurations.
 */
export const CacheConfigs = {
  /**
   * Create L1 data cache configuration (typical: 32KB, 8-way, 64B lines).
   */
  L1D(sets: number = 64, ways: number = 8): CacheConfig {
    return { sets, ways, lineSize: 64, name: 'L1D' };
  },

  /**
   * Create L1 instruction cache configuration.
   */
  L1I(sets: number = 64, ways: number = 8): CacheConfig {
    return { sets, ways, lineSize: 64, name: 'L1I' };
  },

  /**
   * Create L2 cache configuration (typical: 256KB, 8-way, 64B lines).
   */
  L2(sets: number = 512, ways: number = 8): CacheConfig {
    return { sets, ways, lineSize: 64, name: 'L2' };
  },

  /**
   * Create L3 cache configuration (typical: 8MB, 16-way, 64B lines).
   */
  L3(sets: number = 8192, ways: number = 16): CacheConfig {
    return { sets, ways, lineSize: 64, name: 'L3' };
  },

  /**
   * Create a small demo cache for visualization testing.
   */
  Demo(): CacheConfig {
    return { sets: 8, ways: 4, lineSize: 64, name: 'Demo' };
  },
};
