// ABOUTME: Animates memory access latency with visual data packets.
// ABOUTME: Shows speed difference between L1, L2, L3, and DRAM accesses.

import * as THREE from 'three/webgpu';
import { Easing } from '../animation/EasingFunctions';

/**
 * Memory hierarchy levels.
 */
export enum MemoryLevel {
  L1_CACHE = 'l1',
  L2_CACHE = 'l2',
  L3_CACHE = 'l3',
  DRAM = 'dram',
}

/**
 * Memory access type.
 */
export enum MemoryAccessType {
  LOAD = 'load',
  STORE = 'store',
  PREFETCH = 'prefetch',
  WRITEBACK = 'writeback',
}

/**
 * Latency configuration for each memory level (in cycles).
 */
export const MEMORY_LATENCIES: Record<MemoryLevel, number> = {
  [MemoryLevel.L1_CACHE]: 4,
  [MemoryLevel.L2_CACHE]: 12,
  [MemoryLevel.L3_CACHE]: 40,
  [MemoryLevel.DRAM]: 200,
};

/**
 * Colors for each memory level.
 */
export const MEMORY_LEVEL_COLORS: Record<MemoryLevel, number> = {
  [MemoryLevel.L1_CACHE]: 0x44ff44,  // Green - fastest
  [MemoryLevel.L2_CACHE]: 0xffff44,  // Yellow
  [MemoryLevel.L3_CACHE]: 0xff8844,  // Orange
  [MemoryLevel.DRAM]: 0xff4444,      // Red - slowest
};

/**
 * Colors for access types.
 */
export const ACCESS_TYPE_COLORS: Record<MemoryAccessType, number> = {
  [MemoryAccessType.LOAD]: 0x4488ff,      // Blue
  [MemoryAccessType.STORE]: 0xff8844,     // Orange
  [MemoryAccessType.PREFETCH]: 0xaa44ff,  // Purple
  [MemoryAccessType.WRITEBACK]: 0x44ffaa, // Teal
};

/**
 * Configuration for cache latency animation.
 */
export interface CacheLatencyConfig {
  /** Base speed multiplier for animations */
  speedMultiplier?: number;
  /** Size of data packet geometry */
  packetSize?: number;
  /** Whether to show clock indicator during wait */
  showClockIndicator?: boolean;
  /** Clock indicator rotation speed (radians per cycle) */
  clockSpeed?: number;
  /** Trail length for moving packets */
  trailLength?: number;
  /** Whether to show latency label */
  showLatencyLabel?: boolean;
  /** Maximum concurrent animations */
  maxConcurrent?: number;
}

const DEFAULT_CONFIG: Required<CacheLatencyConfig> = {
  speedMultiplier: 1.0,
  packetSize: 0.5,
  showClockIndicator: true,
  clockSpeed: Math.PI / 10,
  trailLength: 5,
  showLatencyLabel: true,
  maxConcurrent: 64,
};

/**
 * Animation phase for a memory access.
 */
export enum AccessAnimationPhase {
  OUTBOUND = 'outbound',     // Request traveling to memory
  WAITING = 'waiting',       // Waiting for data (shows clock)
  INBOUND = 'inbound',       // Data returning to CPU
  COMPLETE = 'complete',     // Animation finished
}

/**
 * Data for an active memory access animation.
 */
interface MemoryAccessAnimation {
  /** Unique animation ID */
  id: number;
  /** Memory level being accessed */
  level: MemoryLevel;
  /** Type of access */
  accessType: MemoryAccessType;
  /** Current animation phase */
  phase: AccessAnimationPhase;
  /** Start position (CPU/core) */
  startPosition: THREE.Vector3;
  /** End position (memory level) */
  endPosition: THREE.Vector3;
  /** Current position */
  currentPosition: THREE.Vector3;
  /** Total latency in cycles */
  totalLatency: number;
  /** Elapsed cycles */
  elapsedCycles: number;
  /** Progress within current phase (0-1) */
  phaseProgress: number;
  /** Data packet mesh */
  packetMesh: THREE.Mesh;
  /** Trail meshes */
  trailMeshes: THREE.Mesh[];
  /** Clock indicator mesh (for waiting phase) */
  clockMesh: THREE.Group | null;
  /** Callback when complete */
  onComplete?: (id: number) => void;
  /** Address being accessed (for display) */
  address: bigint;
  /** Size in bytes */
  size: number;
}

/**
 * Clock indicator visual component.
 */
function createClockIndicator(color: number, radius: number): THREE.Group {
  const group = new THREE.Group();

  // Clock face (ring)
  const ringGeometry = new THREE.RingGeometry(radius * 0.8, radius, 32);
  const ringMaterial = new THREE.MeshBasicMaterial({
    color: 0x444444,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.5,
  });
  const ring = new THREE.Mesh(ringGeometry, ringMaterial);
  group.add(ring);

  // Clock hand
  const handGeometry = new THREE.PlaneGeometry(radius * 0.1, radius * 0.7);
  handGeometry.translate(0, radius * 0.35, 0);
  const handMaterial = new THREE.MeshBasicMaterial({
    color: color,
    side: THREE.DoubleSide,
  });
  const hand = new THREE.Mesh(handGeometry, handMaterial);
  hand.name = 'clock_hand';
  group.add(hand);

  // Progress arc
  const arcGeometry = new THREE.RingGeometry(radius * 0.6, radius * 0.75, 32, 1, 0, 0);
  const arcMaterial = new THREE.MeshBasicMaterial({
    color: color,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.7,
  });
  const arc = new THREE.Mesh(arcGeometry, arcMaterial);
  arc.name = 'progress_arc';
  group.add(arc);

  return group;
}

/**
 * Animates memory access latency with visual data packets.
 */
export class CacheLatencyAnimator {
  private config: Required<CacheLatencyConfig>;

  // Active animations
  private animations: Map<number, MemoryAccessAnimation> = new Map();
  private nextId: number = 0;

  // Geometry and materials (shared)
  private packetGeometry: THREE.BufferGeometry | null = null;
  private trailGeometry: THREE.BufferGeometry | null = null;
  private levelMaterials: Map<MemoryLevel, THREE.MeshStandardMaterial> = new Map();
  private accessMaterials: Map<MemoryAccessType, THREE.MeshStandardMaterial> = new Map();

  // Container for all animation objects
  private container: THREE.Group;

  // Memory level positions (set by user)
  private levelPositions: Map<MemoryLevel, THREE.Vector3> = new Map();
  private cpuPosition: THREE.Vector3 = new THREE.Vector3(0, 0, 0);

  // Statistics
  private stats = {
    totalAccesses: 0,
    hitsByLevel: new Map<MemoryLevel, number>(),
    totalCyclesWaited: 0,
  };

  constructor(config: CacheLatencyConfig = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.container = new THREE.Group();
    this.container.name = 'CacheLatencyAnimations';

    this.initializeGeometry();
    this.initializeMaterials();
    this.initializeDefaultPositions();
    this.initializeStats();
  }

  /**
   * Initialize shared geometry.
   */
  private initializeGeometry(): void {
    const { packetSize } = this.config;

    // Data packet - rounded box shape
    this.packetGeometry = new THREE.BoxGeometry(
      packetSize,
      packetSize * 0.6,
      packetSize * 0.6,
      2, 2, 2
    );

    // Trail - smaller elongated box
    this.trailGeometry = new THREE.BoxGeometry(
      packetSize * 0.3,
      packetSize * 0.2,
      packetSize * 0.2
    );
  }

  /**
   * Initialize shared materials.
   */
  private initializeMaterials(): void {
    // Materials for each memory level
    for (const level of Object.values(MemoryLevel)) {
      const material = new THREE.MeshStandardMaterial({
        color: MEMORY_LEVEL_COLORS[level],
        emissive: MEMORY_LEVEL_COLORS[level],
        emissiveIntensity: 0.3,
        metalness: 0.5,
        roughness: 0.3,
      });
      this.levelMaterials.set(level, material);
    }

    // Materials for each access type
    for (const accessType of Object.values(MemoryAccessType)) {
      const material = new THREE.MeshStandardMaterial({
        color: ACCESS_TYPE_COLORS[accessType],
        emissive: ACCESS_TYPE_COLORS[accessType],
        emissiveIntensity: 0.2,
        metalness: 0.4,
        roughness: 0.4,
        transparent: true,
        opacity: 0.9,
      });
      this.accessMaterials.set(accessType, material);
    }
  }

  /**
   * Initialize default memory level positions.
   */
  private initializeDefaultPositions(): void {
    // Default layout: CPU at center, memory levels spread out along X axis
    this.cpuPosition.set(0, 0, 0);
    this.levelPositions.set(MemoryLevel.L1_CACHE, new THREE.Vector3(10, 0, 0));
    this.levelPositions.set(MemoryLevel.L2_CACHE, new THREE.Vector3(25, 0, 0));
    this.levelPositions.set(MemoryLevel.L3_CACHE, new THREE.Vector3(45, 0, 0));
    this.levelPositions.set(MemoryLevel.DRAM, new THREE.Vector3(80, 0, 0));
  }

  /**
   * Initialize statistics.
   */
  private initializeStats(): void {
    for (const level of Object.values(MemoryLevel)) {
      this.stats.hitsByLevel.set(level, 0);
    }
  }

  /**
   * Set the position for a memory level.
   */
  setLevelPosition(level: MemoryLevel, position: THREE.Vector3): void {
    this.levelPositions.set(level, position.clone());
  }

  /**
   * Set the CPU position (start point for memory accesses).
   */
  setCPUPosition(position: THREE.Vector3): void {
    this.cpuPosition.copy(position);
  }

  /**
   * Get the container group for adding to scene.
   */
  getContainer(): THREE.Group {
    return this.container;
  }

  /**
   * Start a memory access animation.
   */
  startAccess(params: {
    level: MemoryLevel;
    accessType: MemoryAccessType;
    address: bigint;
    size?: number;
    startPosition?: THREE.Vector3;
    onComplete?: (id: number) => void;
  }): number {
    if (this.animations.size >= this.config.maxConcurrent) {
      console.warn('CacheLatencyAnimator: Max concurrent animations reached');
      return -1;
    }

    const id = this.nextId++;
    const { level, accessType, address, size = 64, startPosition, onComplete } = params;

    const start = startPosition?.clone() ?? this.cpuPosition.clone();
    const end = this.levelPositions.get(level)?.clone() ?? new THREE.Vector3(10, 0, 0);
    const latency = MEMORY_LATENCIES[level];

    // Create packet mesh
    const packetMaterial = this.accessMaterials.get(accessType)!.clone();
    const packetMesh = new THREE.Mesh(this.packetGeometry!, packetMaterial);
    packetMesh.position.copy(start);
    this.container.add(packetMesh);

    // Create trail meshes
    const trailMeshes: THREE.Mesh[] = [];
    const trailMaterial = packetMaterial.clone();
    trailMaterial.transparent = true;

    for (let i = 0; i < this.config.trailLength; i++) {
      const trailMesh = new THREE.Mesh(this.trailGeometry!, trailMaterial.clone());
      trailMesh.visible = false;
      this.container.add(trailMesh);
      trailMeshes.push(trailMesh);
    }

    // Create clock indicator (initially hidden)
    let clockMesh: THREE.Group | null = null;
    if (this.config.showClockIndicator) {
      clockMesh = createClockIndicator(MEMORY_LEVEL_COLORS[level], 1.5);
      clockMesh.visible = false;
      this.container.add(clockMesh);
    }

    const animation: MemoryAccessAnimation = {
      id,
      level,
      accessType,
      phase: AccessAnimationPhase.OUTBOUND,
      startPosition: start,
      endPosition: end,
      currentPosition: start.clone(),
      totalLatency: latency,
      elapsedCycles: 0,
      phaseProgress: 0,
      packetMesh,
      trailMeshes,
      clockMesh,
      onComplete,
      address,
      size,
    };

    this.animations.set(id, animation);

    // Update statistics
    this.stats.totalAccesses++;
    const levelHits = this.stats.hitsByLevel.get(level) ?? 0;
    this.stats.hitsByLevel.set(level, levelHits + 1);

    return id;
  }

  /**
   * Update all active animations.
   * @param deltaCycles Number of CPU cycles elapsed
   */
  update(deltaCycles: number): void {
    const toRemove: number[] = [];

    for (const [id, anim] of this.animations) {
      anim.elapsedCycles += deltaCycles * this.config.speedMultiplier;

      switch (anim.phase) {
        case AccessAnimationPhase.OUTBOUND:
          this.updateOutbound(anim);
          break;
        case AccessAnimationPhase.WAITING:
          this.updateWaiting(anim);
          break;
        case AccessAnimationPhase.INBOUND:
          this.updateInbound(anim);
          break;
        case AccessAnimationPhase.COMPLETE:
          toRemove.push(id);
          break;
      }

      // Update trail positions
      this.updateTrail(anim);
    }

    // Remove completed animations
    for (const id of toRemove) {
      this.removeAnimation(id);
    }
  }

  /**
   * Update outbound phase (request traveling to memory).
   */
  private updateOutbound(anim: MemoryAccessAnimation): void {
    // Outbound takes ~20% of total latency
    const outboundDuration = anim.totalLatency * 0.2;
    anim.phaseProgress = Math.min(1, anim.elapsedCycles / outboundDuration);

    // Ease out for smooth deceleration at destination
    const easedProgress = Easing.easeOutQuad(anim.phaseProgress);

    // Interpolate position
    anim.currentPosition.lerpVectors(
      anim.startPosition,
      anim.endPosition,
      easedProgress
    );
    anim.packetMesh.position.copy(anim.currentPosition);

    // Scale packet based on speed (stretch in direction of travel)
    const speed = 1 + (1 - anim.phaseProgress) * 0.5;
    anim.packetMesh.scale.set(speed, 1, 1);

    // Transition to waiting phase
    if (anim.phaseProgress >= 1) {
      anim.phase = AccessAnimationPhase.WAITING;
      anim.phaseProgress = 0;
      anim.elapsedCycles = 0;

      // Show clock indicator
      if (anim.clockMesh) {
        anim.clockMesh.visible = true;
        anim.clockMesh.position.copy(anim.endPosition);
        anim.clockMesh.position.y += 2;
      }

      // Reset packet scale
      anim.packetMesh.scale.set(1, 1, 1);
    }
  }

  /**
   * Update waiting phase (latency wait with clock indicator).
   */
  private updateWaiting(anim: MemoryAccessAnimation): void {
    // Waiting takes ~60% of total latency
    const waitDuration = anim.totalLatency * 0.6;
    anim.phaseProgress = Math.min(1, anim.elapsedCycles / waitDuration);

    // Update clock indicator
    if (anim.clockMesh) {
      // Rotate clock hand
      const hand = anim.clockMesh.getObjectByName('clock_hand');
      if (hand) {
        hand.rotation.z = -anim.phaseProgress * Math.PI * 2;
      }

      // Update progress arc
      const arc = anim.clockMesh.getObjectByName('progress_arc') as THREE.Mesh | undefined;
      if (arc) {
        const arcGeometry = new THREE.RingGeometry(
          0.6 * 1.5,
          0.75 * 1.5,
          32,
          1,
          Math.PI / 2,
          -anim.phaseProgress * Math.PI * 2
        );
        arc.geometry.dispose();
        arc.geometry = arcGeometry;
      }
    }

    // Pulse the packet while waiting
    const pulse = Math.sin(anim.elapsedCycles * 0.5) * 0.1 + 1;
    anim.packetMesh.scale.setScalar(pulse);

    // Update statistics
    this.stats.totalCyclesWaited += 1;

    // Transition to inbound phase
    if (anim.phaseProgress >= 1) {
      anim.phase = AccessAnimationPhase.INBOUND;
      anim.phaseProgress = 0;
      anim.elapsedCycles = 0;

      // Hide clock indicator
      if (anim.clockMesh) {
        anim.clockMesh.visible = false;
      }

      // Reset packet scale
      anim.packetMesh.scale.set(1, 1, 1);

      // Change packet color for return (data loaded)
      if (anim.accessType === MemoryAccessType.LOAD) {
        const material = anim.packetMesh.material as THREE.MeshStandardMaterial;
        material.color.setHex(MEMORY_LEVEL_COLORS[anim.level]);
        material.emissive.setHex(MEMORY_LEVEL_COLORS[anim.level]);
      }
    }
  }

  /**
   * Update inbound phase (data returning to CPU).
   */
  private updateInbound(anim: MemoryAccessAnimation): void {
    // Inbound takes ~20% of total latency
    const inboundDuration = anim.totalLatency * 0.2;
    anim.phaseProgress = Math.min(1, anim.elapsedCycles / inboundDuration);

    // Ease in for smooth acceleration from memory
    const easedProgress = Easing.easeInQuad(anim.phaseProgress);

    // Interpolate position (reverse direction)
    anim.currentPosition.lerpVectors(
      anim.endPosition,
      anim.startPosition,
      easedProgress
    );
    anim.packetMesh.position.copy(anim.currentPosition);

    // Scale packet based on speed
    const speed = 1 + anim.phaseProgress * 0.5;
    anim.packetMesh.scale.set(speed, 1, 1);

    // Complete animation
    if (anim.phaseProgress >= 1) {
      anim.phase = AccessAnimationPhase.COMPLETE;

      // Notify callback
      if (anim.onComplete) {
        anim.onComplete(anim.id);
      }
    }
  }

  /**
   * Update trail effect for moving packets.
   */
  private updateTrail(anim: MemoryAccessAnimation): void {
    if (anim.phase === AccessAnimationPhase.WAITING) {
      // Hide trail while waiting
      for (const trail of anim.trailMeshes) {
        trail.visible = false;
      }
      return;
    }

    const direction = new THREE.Vector3();
    if (anim.phase === AccessAnimationPhase.OUTBOUND) {
      direction.subVectors(anim.endPosition, anim.startPosition).normalize();
    } else if (anim.phase === AccessAnimationPhase.INBOUND) {
      direction.subVectors(anim.startPosition, anim.endPosition).normalize();
    }

    // Position trail segments behind the packet
    for (let i = 0; i < anim.trailMeshes.length; i++) {
      const trail = anim.trailMeshes[i]!;
      const offset = (i + 1) * 0.3;
      trail.position.copy(anim.currentPosition);
      trail.position.addScaledVector(direction, -offset);
      trail.visible = true;

      // Fade trail based on distance from packet
      const material = trail.material as THREE.MeshStandardMaterial;
      material.opacity = 0.5 * (1 - (i / anim.trailMeshes.length));
    }
  }

  /**
   * Remove a completed animation.
   */
  private removeAnimation(id: number): void {
    const anim = this.animations.get(id);
    if (!anim) {
      return;
    }

    // Remove meshes from container
    this.container.remove(anim.packetMesh);
    (anim.packetMesh.material as THREE.Material).dispose();

    for (const trail of anim.trailMeshes) {
      this.container.remove(trail);
      (trail.material as THREE.Material).dispose();
    }

    if (anim.clockMesh) {
      this.container.remove(anim.clockMesh);
      anim.clockMesh.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          child.geometry.dispose();
          (child.material as THREE.Material).dispose();
        }
      });
    }

    this.animations.delete(id);
  }

  /**
   * Get current animation count.
   */
  getActiveCount(): number {
    return this.animations.size;
  }

  /**
   * Get animation by ID.
   */
  getAnimation(id: number): MemoryAccessAnimation | undefined {
    return this.animations.get(id);
  }

  /**
   * Check if an animation is active.
   */
  isActive(id: number): boolean {
    return this.animations.has(id);
  }

  /**
   * Get statistics.
   */
  getStats(): {
    totalAccesses: number;
    hitsByLevel: Map<MemoryLevel, number>;
    totalCyclesWaited: number;
    averageLatency: number;
  } {
    const avgLatency = this.stats.totalAccesses > 0
      ? this.stats.totalCyclesWaited / this.stats.totalAccesses
      : 0;

    return {
      ...this.stats,
      hitsByLevel: new Map(this.stats.hitsByLevel),
      averageLatency: avgLatency,
    };
  }

  /**
   * Reset statistics.
   */
  resetStats(): void {
    this.stats.totalAccesses = 0;
    this.stats.totalCyclesWaited = 0;
    for (const level of Object.values(MemoryLevel)) {
      this.stats.hitsByLevel.set(level, 0);
    }
  }

  /**
   * Cancel all active animations.
   */
  cancelAll(): void {
    for (const id of this.animations.keys()) {
      this.removeAnimation(id);
    }
  }

  /**
   * Cancel a specific animation.
   */
  cancel(id: number): void {
    this.removeAnimation(id);
  }

  /**
   * Update configuration.
   */
  updateConfig(config: Partial<CacheLatencyConfig>): void {
    this.config = { ...this.config, ...config };
  }

  /**
   * Dispose of all resources.
   */
  dispose(): void {
    this.cancelAll();

    if (this.packetGeometry) {
      this.packetGeometry.dispose();
      this.packetGeometry = null;
    }

    if (this.trailGeometry) {
      this.trailGeometry.dispose();
      this.trailGeometry = null;
    }

    for (const material of this.levelMaterials.values()) {
      material.dispose();
    }
    this.levelMaterials.clear();

    for (const material of this.accessMaterials.values()) {
      material.dispose();
    }
    this.accessMaterials.clear();
  }
}

/**
 * Singleton instance for global cache latency animator.
 */
let globalCacheLatencyAnimator: CacheLatencyAnimator | null = null;

/**
 * Get the global cache latency animator instance.
 */
export function getCacheLatencyAnimator(): CacheLatencyAnimator {
  if (!globalCacheLatencyAnimator) {
    globalCacheLatencyAnimator = new CacheLatencyAnimator();
  }
  return globalCacheLatencyAnimator;
}

/**
 * Reset the global cache latency animator.
 */
export function resetCacheLatencyAnimator(): void {
  if (globalCacheLatencyAnimator) {
    globalCacheLatencyAnimator.dispose();
    globalCacheLatencyAnimator = null;
  }
}
