// ABOUTME: Reorder Buffer dependency graph visualization for out-of-order execution.
// ABOUTME: Shows ROB entries as nodes with RAW/WAW/WAR dependency edges and head/tail markers.

import * as THREE from 'three/webgpu';

/**
 * Dependency edge types for data hazards
 */
export enum DependencyType {
  /** Read After Write - true dependency */
  RAW = 'raw',
  /** Write After Write - output dependency */
  WAW = 'waw',
  /** Write After Read - anti dependency */
  WAR = 'war',
}

/**
 * ROB entry state
 */
export enum ROBEntryState {
  /** Entry is empty/available */
  FREE = 'free',
  /** Instruction dispatched, waiting for operands */
  DISPATCHED = 'dispatched',
  /** Instruction issued to execution unit */
  ISSUED = 'issued',
  /** Instruction executing */
  EXECUTING = 'executing',
  /** Execution complete, waiting to commit */
  COMPLETED = 'completed',
  /** Being committed (at head) */
  COMMITTING = 'committing',
}

/**
 * ROB entry data
 */
export interface ROBEntry {
  /** ROB slot index */
  index: number;
  /** Entry state */
  state: ROBEntryState;
  /** Program counter */
  pc: number;
  /** Instruction mnemonic */
  mnemonic: string;
  /** Destination register (if any) */
  destReg: number | null;
  /** Source registers */
  srcRegs: number[];
  /** Is this a speculative instruction? */
  speculative: boolean;
  /** Speculation depth (0 = non-speculative) */
  speculationDepth: number;
}

/**
 * Dependency edge between ROB entries
 */
export interface DependencyEdge {
  /** Source ROB entry index (producer) */
  from: number;
  /** Destination ROB entry index (consumer) */
  to: number;
  /** Type of dependency */
  type: DependencyType;
  /** Register involved in dependency */
  register: number;
}

/**
 * Configuration for ROB dependency graph
 */
export interface ROBDependencyGraphConfig {
  /** Number of ROB entries */
  robSize: number;
  /** Layout mode */
  layoutMode: 'grid' | 'force' | 'circular';
  /** Node radius */
  nodeRadius: number;
  /** Spacing between nodes (for grid/circular) */
  nodeSpacing: number;
  /** Show dependency edges */
  showEdges: boolean;
  /** Animate edge flow */
  animateEdges: boolean;
  /** Edge animation speed */
  edgeAnimationSpeed: number;
  /** Show instruction labels */
  showLabels: boolean;
  /** Enable node selection */
  enableSelection: boolean;
}

/**
 * Default configuration
 */
const DEFAULT_CONFIG: ROBDependencyGraphConfig = {
  robSize: 224,
  layoutMode: 'grid',
  nodeRadius: 0.3,
  nodeSpacing: 1.0,
  showEdges: true,
  animateEdges: true,
  edgeAnimationSpeed: 2.0,
  showLabels: false,
  enableSelection: true,
};

/**
 * Colors for different elements
 */
const COLORS = {
  // Entry states
  state: {
    [ROBEntryState.FREE]: new THREE.Color(0x333333),
    [ROBEntryState.DISPATCHED]: new THREE.Color(0x4a90d9),
    [ROBEntryState.ISSUED]: new THREE.Color(0x7b68ee),
    [ROBEntryState.EXECUTING]: new THREE.Color(0xffa500),
    [ROBEntryState.COMPLETED]: new THREE.Color(0x32cd32),
    [ROBEntryState.COMMITTING]: new THREE.Color(0x00ff00),
  },
  // Dependency edges
  dependency: {
    [DependencyType.RAW]: new THREE.Color(0x4169e1), // Blue
    [DependencyType.WAW]: new THREE.Color(0x32cd32), // Green
    [DependencyType.WAR]: new THREE.Color(0xffd700), // Yellow
  },
  // Special markers
  head: new THREE.Color(0xffffff),
  tail: new THREE.Color(0x888888),
  selected: new THREE.Color(0xff00ff),
  speculative: new THREE.Color(0xff6b6b),
};

/**
 * Internal node data for rendering
 */
interface NodeData {
  entry: ROBEntry | null;
  position: THREE.Vector3;
  color: THREE.Color;
  scale: number;
  isHead: boolean;
  isTail: boolean;
}

/**
 * ROB Dependency Graph visualization
 * Displays reorder buffer entries as nodes with dependency edges
 */
export class ROBDependencyGraph {
  private config: ROBDependencyGraphConfig;
  private container: THREE.Group;

  // Node rendering
  private nodeGeometry: THREE.CircleGeometry;
  private nodeMaterial: THREE.MeshBasicMaterial;
  private instancedNodes: THREE.InstancedMesh;
  private nodeData: NodeData[];

  // Edge rendering
  private edgeGroup: THREE.Group;
  private edgeMaterials: Map<DependencyType, THREE.LineBasicMaterial>;
  private activeEdges: Map<string, THREE.Line>;

  // Head/Tail markers
  private headMarker: THREE.Mesh;
  private tailMarker: THREE.Mesh;
  private headIndex: number = 0;
  private tailIndex: number = 0;

  // Selection
  private selectedIndex: number | null = null;
  private selectionRing: THREE.Mesh;

  // Animation
  private edgeAnimationTime: number = 0;
  private edgeDashMaterials: Map<DependencyType, THREE.LineDashedMaterial>;

  // Callbacks
  private onNodeClick: ((index: number, entry: ROBEntry | null) => void) | null = null;
  private onNodeHover: ((index: number | null, entry: ROBEntry | null) => void) | null = null;

  // Force layout state (for force-directed mode)
  private velocities: THREE.Vector3[] = [];
  private forceLayoutIterations: number = 0;

  constructor(config: Partial<ROBDependencyGraphConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.container = new THREE.Group();
    this.container.name = 'ROBDependencyGraph';

    // Initialize node data
    this.nodeData = [];
    for (let i = 0; i < this.config.robSize; i++) {
      this.nodeData.push({
        entry: null,
        position: new THREE.Vector3(),
        color: COLORS.state[ROBEntryState.FREE].clone(),
        scale: 1.0,
        isHead: false,
        isTail: false,
      });
    }

    // Create node geometry and material
    this.nodeGeometry = new THREE.CircleGeometry(this.config.nodeRadius, 32);
    this.nodeMaterial = new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
    });

    // Create instanced mesh for nodes
    this.instancedNodes = new THREE.InstancedMesh(
      this.nodeGeometry,
      this.nodeMaterial,
      this.config.robSize
    );
    this.instancedNodes.name = 'ROBNodes';
    this.container.add(this.instancedNodes);

    // Create edge materials
    this.edgeMaterials = new Map();
    this.edgeDashMaterials = new Map();
    for (const type of Object.values(DependencyType)) {
      this.edgeMaterials.set(type, new THREE.LineBasicMaterial({
        color: COLORS.dependency[type],
        transparent: true,
        opacity: 0.6,
      }));
      this.edgeDashMaterials.set(type, new THREE.LineDashedMaterial({
        color: COLORS.dependency[type],
        transparent: true,
        opacity: 0.8,
        dashSize: 0.1,
        gapSize: 0.05,
      }));
    }

    // Create edge group
    this.edgeGroup = new THREE.Group();
    this.edgeGroup.name = 'ROBEdges';
    this.container.add(this.edgeGroup);
    this.activeEdges = new Map();

    // Create head marker (filled circle)
    const headGeom = new THREE.CircleGeometry(this.config.nodeRadius * 0.4, 16);
    const headMat = new THREE.MeshBasicMaterial({ color: COLORS.head });
    this.headMarker = new THREE.Mesh(headGeom, headMat);
    this.headMarker.name = 'HeadMarker';
    this.headMarker.position.z = 0.1;
    this.container.add(this.headMarker);

    // Create tail marker (ring)
    const tailGeom = new THREE.RingGeometry(
      this.config.nodeRadius * 0.25,
      this.config.nodeRadius * 0.4,
      16
    );
    const tailMat = new THREE.MeshBasicMaterial({ color: COLORS.tail, side: THREE.DoubleSide });
    this.tailMarker = new THREE.Mesh(tailGeom, tailMat);
    this.tailMarker.name = 'TailMarker';
    this.tailMarker.position.z = 0.1;
    this.container.add(this.tailMarker);

    // Create selection ring
    const selectionGeom = new THREE.RingGeometry(
      this.config.nodeRadius * 1.1,
      this.config.nodeRadius * 1.3,
      32
    );
    const selectionMat = new THREE.MeshBasicMaterial({
      color: COLORS.selected,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.8,
    });
    this.selectionRing = new THREE.Mesh(selectionGeom, selectionMat);
    this.selectionRing.name = 'SelectionRing';
    this.selectionRing.visible = false;
    this.selectionRing.position.z = 0.05;
    this.container.add(this.selectionRing);

    // Initialize velocities for force layout
    for (let i = 0; i < this.config.robSize; i++) {
      this.velocities.push(new THREE.Vector3());
    }

    // Initialize layout
    this.computeLayout();
    this.updateInstancedMesh();
  }

  /**
   * Get the container group for adding to scene
   */
  getObject3D(): THREE.Group {
    return this.container;
  }

  /**
   * Compute node positions based on layout mode
   */
  private computeLayout(): void {
    switch (this.config.layoutMode) {
      case 'grid':
        this.computeGridLayout();
        break;
      case 'circular':
        this.computeCircularLayout();
        break;
      case 'force':
        this.initializeForceLayout();
        break;
    }
  }

  /**
   * Grid layout - rows and columns
   */
  private computeGridLayout(): void {
    const cols = Math.ceil(Math.sqrt(this.config.robSize));
    const spacing = this.config.nodeSpacing;

    for (let i = 0; i < this.config.robSize; i++) {
      const node = this.nodeData[i];
      if (!node) continue;

      const row = Math.floor(i / cols);
      const col = i % cols;

      node.position.set(
        (col - cols / 2) * spacing,
        (row - Math.ceil(this.config.robSize / cols) / 2) * spacing,
        0
      );
    }
  }

  /**
   * Circular layout - nodes in a ring
   */
  private computeCircularLayout(): void {
    const radius = (this.config.robSize * this.config.nodeSpacing) / (2 * Math.PI);

    for (let i = 0; i < this.config.robSize; i++) {
      const node = this.nodeData[i];
      if (!node) continue;

      const angle = (i / this.config.robSize) * Math.PI * 2 - Math.PI / 2;

      node.position.set(
        Math.cos(angle) * radius,
        Math.sin(angle) * radius,
        0
      );
    }
  }

  /**
   * Initialize force-directed layout
   */
  private initializeForceLayout(): void {
    // Start with circular positions
    this.computeCircularLayout();
    this.forceLayoutIterations = 0;

    // Reset velocities
    for (let i = 0; i < this.config.robSize; i++) {
      const vel = this.velocities[i];
      if (vel) {
        vel.set(0, 0, 0);
      }
    }
  }

  /**
   * Step the force-directed layout simulation
   */
  private stepForceLayout(edges: DependencyEdge[]): void {
    const repulsion = 2.0;
    const attraction = 0.1;
    const damping = 0.9;
    const maxIterations = 100;

    if (this.forceLayoutIterations >= maxIterations) return;

    // Reset forces
    const forces: THREE.Vector3[] = [];
    for (let i = 0; i < this.config.robSize; i++) {
      forces.push(new THREE.Vector3());
    }

    // Repulsion between all nodes
    for (let i = 0; i < this.config.robSize; i++) {
      const nodeI = this.nodeData[i];
      const forceI = forces[i];
      if (!nodeI || !forceI) continue;

      for (let j = i + 1; j < this.config.robSize; j++) {
        const nodeJ = this.nodeData[j];
        const forceJ = forces[j];
        if (!nodeJ || !forceJ) continue;

        const delta = new THREE.Vector3().subVectors(
          nodeI.position,
          nodeJ.position
        );
        const dist = Math.max(delta.length(), 0.1);
        const force = delta.normalize().multiplyScalar(repulsion / (dist * dist));

        forceI.add(force);
        forceJ.sub(force);
      }
    }

    // Attraction along edges
    for (const edge of edges) {
      const nodeFrom = this.nodeData[edge.from];
      const nodeTo = this.nodeData[edge.to];
      const forceFrom = forces[edge.from];
      const forceTo = forces[edge.to];
      if (!nodeFrom || !nodeTo || !forceFrom || !forceTo) continue;

      const delta = new THREE.Vector3().subVectors(
        nodeTo.position,
        nodeFrom.position
      );
      const dist = delta.length();
      const force = delta.normalize().multiplyScalar(attraction * dist);

      forceFrom.add(force);
      forceTo.sub(force);
    }

    // Apply forces
    for (let i = 0; i < this.config.robSize; i++) {
      const vel = this.velocities[i];
      const force = forces[i];
      const node = this.nodeData[i];
      if (!vel || !force || !node) continue;

      vel.add(force);
      vel.multiplyScalar(damping);
      node.position.add(vel);
    }

    this.forceLayoutIterations++;
  }

  /**
   * Update the instanced mesh with current node data
   */
  private updateInstancedMesh(): void {
    const matrix = new THREE.Matrix4();
    const color = new THREE.Color();

    for (let i = 0; i < this.config.robSize; i++) {
      const node = this.nodeData[i];
      if (!node) continue;

      // Set transform
      matrix.makeTranslation(node.position.x, node.position.y, node.position.z);
      matrix.scale(new THREE.Vector3(node.scale, node.scale, node.scale));
      this.instancedNodes.setMatrixAt(i, matrix);

      // Set color based on state and speculation
      if (node.entry?.speculative) {
        // Blend with speculative color based on depth
        const blend = Math.min(node.entry.speculationDepth * 0.2, 0.6);
        color.copy(node.color).lerp(COLORS.speculative, blend);
      } else {
        color.copy(node.color);
      }
      this.instancedNodes.setColorAt(i, color);
    }

    this.instancedNodes.instanceMatrix.needsUpdate = true;
    if (this.instancedNodes.instanceColor) {
      this.instancedNodes.instanceColor.needsUpdate = true;
    }
  }

  /**
   * Update ROB entries
   */
  updateEntries(entries: (ROBEntry | null)[]): void {
    for (let i = 0; i < this.config.robSize && i < entries.length; i++) {
      const node = this.nodeData[i];
      if (!node) continue;

      const entry = entries[i];
      node.entry = entry ?? null;

      if (entry) {
        node.color.copy(COLORS.state[entry.state]);
        node.scale = entry.state === ROBEntryState.EXECUTING ? 1.2 : 1.0;
      } else {
        node.color.copy(COLORS.state[ROBEntryState.FREE]);
        node.scale = 1.0;
      }
    }

    this.updateInstancedMesh();
  }

  /**
   * Update head and tail pointers
   */
  updateHeadTail(head: number, tail: number): void {
    this.headIndex = head;
    this.tailIndex = tail;

    // Update markers
    for (let i = 0; i < this.config.robSize; i++) {
      const node = this.nodeData[i];
      if (node) {
        node.isHead = (i === head);
        node.isTail = (i === tail);
      }
    }

    // Position head marker
    if (head >= 0 && head < this.config.robSize) {
      const headNode = this.nodeData[head];
      if (headNode) {
        this.headMarker.position.set(headNode.position.x, headNode.position.y, 0.1);
        this.headMarker.visible = true;
      } else {
        this.headMarker.visible = false;
      }
    } else {
      this.headMarker.visible = false;
    }

    // Position tail marker
    if (tail >= 0 && tail < this.config.robSize) {
      const tailNode = this.nodeData[tail];
      if (tailNode) {
        this.tailMarker.position.set(tailNode.position.x, tailNode.position.y, 0.1);
        this.tailMarker.visible = true;
      } else {
        this.tailMarker.visible = false;
      }
    } else {
      this.tailMarker.visible = false;
    }
  }

  /**
   * Update dependency edges
   */
  updateEdges(edges: DependencyEdge[]): void {
    if (!this.config.showEdges) return;

    // Clear existing edges
    const edgesToRemove: string[] = [];
    for (const key of this.activeEdges.keys()) {
      edgesToRemove.push(key);
    }
    for (const key of edgesToRemove) {
      const edgeLine = this.activeEdges.get(key);
      if (edgeLine) {
        this.edgeGroup.remove(edgeLine);
        edgeLine.geometry.dispose();
      }
      this.activeEdges.delete(key);
    }

    // Create new edges
    for (const edge of edges) {
      const nodeFrom = this.nodeData[edge.from];
      const nodeTo = this.nodeData[edge.to];
      if (!nodeFrom || !nodeTo) continue;

      const key = `${edge.from}-${edge.to}-${edge.type}`;

      const fromPos = nodeFrom.position;
      const toPos = nodeTo.position;

      // Create curved edge using quadratic bezier
      const midPoint = new THREE.Vector3().addVectors(fromPos, toPos).multiplyScalar(0.5);
      const normal = new THREE.Vector3().subVectors(toPos, fromPos).cross(new THREE.Vector3(0, 0, 1)).normalize();
      const curveHeight = fromPos.distanceTo(toPos) * 0.2;
      midPoint.add(normal.multiplyScalar(curveHeight));

      const curve = new THREE.QuadraticBezierCurve3(fromPos, midPoint, toPos);
      const points = curve.getPoints(20);

      const geometry = new THREE.BufferGeometry().setFromPoints(points);
      const material = this.config.animateEdges
        ? this.edgeDashMaterials.get(edge.type)
        : this.edgeMaterials.get(edge.type);

      if (!material) continue;

      const line = new THREE.Line(geometry, material);
      line.computeLineDistances();
      line.name = `Edge_${key}`;

      this.edgeGroup.add(line);
      this.activeEdges.set(key, line);
    }

    // Step force layout if in force mode
    if (this.config.layoutMode === 'force') {
      this.stepForceLayout(edges);
      this.updateInstancedMesh();
    }
  }

  /**
   * Select a node by index
   */
  selectNode(index: number | null): void {
    if (!this.config.enableSelection) return;

    this.selectedIndex = index;

    if (index !== null && index >= 0 && index < this.config.robSize) {
      const node = this.nodeData[index];
      if (node) {
        this.selectionRing.position.set(node.position.x, node.position.y, 0.05);
        this.selectionRing.visible = true;

        if (this.onNodeClick) {
          this.onNodeClick(index, node.entry);
        }
      } else {
        this.selectionRing.visible = false;
      }
    } else {
      this.selectionRing.visible = false;
    }
  }

  /**
   * Get node at screen position (for picking)
   */
  getNodeAtPosition(raycaster: THREE.Raycaster): number | null {
    const intersects = raycaster.intersectObject(this.instancedNodes);
    const firstIntersect = intersects[0];

    if (firstIntersect && firstIntersect.instanceId !== undefined) {
      return firstIntersect.instanceId;
    }

    return null;
  }

  /**
   * Handle hover (call from mouse move handler)
   */
  handleHover(index: number | null): void {
    if (this.onNodeHover) {
      const node = index !== null ? this.nodeData[index] : null;
      const entry = node ? node.entry : null;
      this.onNodeHover(index, entry);
    }
  }

  /**
   * Set click callback
   */
  setOnNodeClick(callback: (index: number, entry: ROBEntry | null) => void): void {
    this.onNodeClick = callback;
  }

  /**
   * Set hover callback
   */
  setOnNodeHover(callback: (index: number | null, entry: ROBEntry | null) => void): void {
    this.onNodeHover = callback;
  }

  /**
   * Update animation (call each frame)
   */
  update(deltaTime: number): void {
    if (!this.config.animateEdges) return;

    this.edgeAnimationTime += deltaTime * this.config.edgeAnimationSpeed;

    // Animate dashed edges by updating dashSize to create movement effect
    for (const material of this.edgeDashMaterials.values()) {
      // Use a workaround since dashOffset might not be in type definitions
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (material as any).dashOffset = -this.edgeAnimationTime;
      material.needsUpdate = true;
    }

    // Pulse selection ring
    if (this.selectionRing.visible) {
      const pulse = 0.8 + Math.sin(this.edgeAnimationTime * 4) * 0.2;
      this.selectionRing.scale.set(pulse, pulse, 1);
    }
  }

  /**
   * Set layout mode
   */
  setLayoutMode(mode: 'grid' | 'force' | 'circular'): void {
    this.config.layoutMode = mode;
    this.computeLayout();
    this.updateInstancedMesh();
    this.updateHeadTail(this.headIndex, this.tailIndex);
  }

  /**
   * Toggle edge visibility
   */
  setShowEdges(show: boolean): void {
    this.config.showEdges = show;
    this.edgeGroup.visible = show;
  }

  /**
   * Toggle edge animation
   */
  setAnimateEdges(animate: boolean): void {
    this.config.animateEdges = animate;
  }

  /**
   * Get current configuration
   */
  getConfig(): ROBDependencyGraphConfig {
    return { ...this.config };
  }

  /**
   * Get selected entry
   */
  getSelectedEntry(): ROBEntry | null {
    if (this.selectedIndex === null) return null;
    const node = this.nodeData[this.selectedIndex];
    return node ? node.entry : null;
  }

  /**
   * Get ROB utilization (percentage of non-free entries)
   */
  getUtilization(): number {
    let used = 0;
    for (const node of this.nodeData) {
      if (node.entry && node.entry.state !== ROBEntryState.FREE) {
        used++;
      }
    }
    return used / this.config.robSize;
  }

  /**
   * Get count by state
   */
  getCountByState(): Map<ROBEntryState, number> {
    const counts = new Map<ROBEntryState, number>();
    for (const state of Object.values(ROBEntryState)) {
      counts.set(state, 0);
    }

    for (const node of this.nodeData) {
      if (node.entry) {
        const current = counts.get(node.entry.state) || 0;
        counts.set(node.entry.state, current + 1);
      } else {
        const current = counts.get(ROBEntryState.FREE) || 0;
        counts.set(ROBEntryState.FREE, current + 1);
      }
    }

    return counts;
  }

  /**
   * Get speculative instruction count
   */
  getSpeculativeCount(): number {
    let count = 0;
    for (const node of this.nodeData) {
      if (node.entry?.speculative) {
        count++;
      }
    }
    return count;
  }

  /**
   * Dispose of resources
   */
  dispose(): void {
    // Dispose geometry
    this.nodeGeometry.dispose();
    this.nodeMaterial.dispose();
    this.instancedNodes.dispose();

    // Dispose markers
    (this.headMarker.geometry as THREE.BufferGeometry).dispose();
    (this.headMarker.material as THREE.Material).dispose();
    (this.tailMarker.geometry as THREE.BufferGeometry).dispose();
    (this.tailMarker.material as THREE.Material).dispose();
    (this.selectionRing.geometry as THREE.BufferGeometry).dispose();
    (this.selectionRing.material as THREE.Material).dispose();

    // Dispose edge materials
    for (const material of this.edgeMaterials.values()) {
      material.dispose();
    }
    for (const material of this.edgeDashMaterials.values()) {
      material.dispose();
    }

    // Dispose edges
    for (const edge of this.activeEdges.values()) {
      edge.geometry.dispose();
    }
    this.activeEdges.clear();

    // Clear references
    this.nodeData = [];
    this.velocities = [];
    this.onNodeClick = null;
    this.onNodeHover = null;
  }
}

/**
 * Factory for common ROB configurations
 */
export const ROBConfigs = {
  /** Standard 224-entry ROB (matching spec) */
  standard(): Partial<ROBDependencyGraphConfig> {
    return {
      robSize: 224,
      layoutMode: 'grid',
      nodeRadius: 0.3,
      nodeSpacing: 1.0,
    };
  },

  /** Compact view for overview panels */
  compact(): Partial<ROBDependencyGraphConfig> {
    return {
      robSize: 224,
      layoutMode: 'grid',
      nodeRadius: 0.15,
      nodeSpacing: 0.5,
      showLabels: false,
    };
  },

  /** Circular view for dependency visualization */
  circular(): Partial<ROBDependencyGraphConfig> {
    return {
      robSize: 224,
      layoutMode: 'circular',
      nodeRadius: 0.25,
      nodeSpacing: 0.8,
      showEdges: true,
      animateEdges: true,
    };
  },

  /** Force-directed for cluster analysis */
  forceDirected(): Partial<ROBDependencyGraphConfig> {
    return {
      robSize: 224,
      layoutMode: 'force',
      nodeRadius: 0.3,
      nodeSpacing: 1.0,
      showEdges: true,
    };
  },
};
