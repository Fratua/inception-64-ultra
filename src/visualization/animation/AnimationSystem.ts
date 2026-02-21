// ABOUTME: Central animation management system for coordinating all visual animations.
// ABOUTME: Handles animation queue, priority, conflict resolution, and frame-rate independent updates.

import * as THREE from 'three/webgpu';
import {
  BaseTween,
  NumberTween,
  Vector3Tween,
  ColorTween,
  TweenConfig,
  AnimationPriority,
  KeyframeTween,
  KeyframeConfig,
  KeyframeFactory,
} from './Tween';
import { EasingFunction, Easing } from './EasingFunctions';

/**
 * Statistics about the animation system.
 */
export interface AnimationStats {
  /** Number of active animations */
  activeCount: number;
  /** Total animations processed this session */
  totalProcessed: number;
  /** Animations completed this session */
  completedCount: number;
  /** Animations cancelled this session */
  cancelledCount: number;
  /** Time spent updating animations (ms) */
  updateTimeMs: number;
}

/**
 * Options for the animation system.
 */
export interface AnimationSystemOptions {
  /** Maximum concurrent animations (default: 256) */
  maxConcurrent?: number;
  /** Enable priority-based conflict resolution (default: true) */
  enableConflictResolution?: boolean;
  /** Log debug info (default: false) */
  debug?: boolean;
}

const DEFAULT_OPTIONS: Required<AnimationSystemOptions> = {
  maxConcurrent: 256,
  enableConflictResolution: true,
  debug: false,
};

/**
 * Central system for managing all animations in the visualization.
 * Provides frame-rate independent updates, priority handling, and conflict resolution.
 */
export class AnimationSystem {
  private animations: Set<BaseTween> = new Set();
  private animationById: Map<string, BaseTween> = new Map();
  private options: Required<AnimationSystemOptions>;

  private stats: AnimationStats = {
    activeCount: 0,
    totalProcessed: 0,
    completedCount: 0,
    cancelledCount: 0,
    updateTimeMs: 0,
  };

  constructor(options: AnimationSystemOptions = {}) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
  }

  /**
   * Add a tween to the animation system.
   * Handles conflict resolution based on priority.
   */
  add(tween: BaseTween): void {
    // Check max concurrent limit
    if (this.animations.size >= this.options.maxConcurrent) {
      if (this.options.debug) {
        console.warn(`AnimationSystem: Max concurrent animations (${this.options.maxConcurrent}) reached`);
      }
      // Cancel lowest priority animation
      this.cancelLowestPriority();
    }

    // Handle conflicts
    if (this.options.enableConflictResolution) {
      this.resolveConflicts(tween);
    }

    this.animations.add(tween);
    this.animationById.set(tween.id, tween);
    this.stats.totalProcessed++;

    if (this.options.debug) {
      console.log(`AnimationSystem: Added tween ${tween.id} (${this.animations.size} active)`);
    }
  }

  /**
   * Remove and cancel a specific tween by ID.
   */
  cancel(id: string): boolean {
    const tween = this.animationById.get(id);
    if (tween) {
      tween.cancel();
      this.animations.delete(tween);
      this.animationById.delete(id);
      this.stats.cancelledCount++;
      return true;
    }
    return false;
  }

  /**
   * Cancel all animations for a specific target.
   */
  cancelForTarget(target: unknown): number {
    let cancelled = 0;
    for (const tween of this.animations) {
      if (tween.target === target) {
        tween.cancel();
        this.animations.delete(tween);
        this.animationById.delete(tween.id);
        this.stats.cancelledCount++;
        cancelled++;
      }
    }
    return cancelled;
  }

  /**
   * Cancel all animations for a specific target and property.
   */
  cancelForTargetProperty(target: unknown, property: string): number {
    let cancelled = 0;
    for (const tween of this.animations) {
      if (tween.target === target && tween.property === property) {
        tween.cancel();
        this.animations.delete(tween);
        this.animationById.delete(tween.id);
        this.stats.cancelledCount++;
        cancelled++;
      }
    }
    return cancelled;
  }

  /**
   * Cancel all active animations.
   */
  cancelAll(): void {
    for (const tween of this.animations) {
      tween.cancel();
      this.stats.cancelledCount++;
    }
    this.animations.clear();
    this.animationById.clear();
  }

  /**
   * Pause all animations.
   */
  pauseAll(): void {
    for (const tween of this.animations) {
      tween.pause();
    }
  }

  /**
   * Resume all paused animations.
   */
  resumeAll(): void {
    for (const tween of this.animations) {
      tween.resume();
    }
  }

  /**
   * Update all animations. Call this once per frame.
   * @param deltaTime Time since last frame in seconds
   */
  update(deltaTime: number): void {
    const startTime = performance.now();
    const toRemove: BaseTween[] = [];

    for (const tween of this.animations) {
      const stillRunning = tween.update(deltaTime);
      if (!stillRunning) {
        toRemove.push(tween);
        const state = tween.getState();
        if (state === 'completed') {
          this.stats.completedCount++;
        } else if (state === 'cancelled') {
          this.stats.cancelledCount++;
        }
      }
    }

    for (const tween of toRemove) {
      this.animations.delete(tween);
      this.animationById.delete(tween.id);
    }

    this.stats.activeCount = this.animations.size;
    this.stats.updateTimeMs = performance.now() - startTime;
  }

  /**
   * Get a tween by ID.
   */
  get(id: string): BaseTween | undefined {
    return this.animationById.get(id);
  }

  /**
   * Check if there are any active animations.
   */
  hasActiveAnimations(): boolean {
    return this.animations.size > 0;
  }

  /**
   * Get current animation statistics.
   */
  getStats(): AnimationStats {
    return { ...this.stats };
  }

  /**
   * Get the number of active animations.
   */
  getActiveCount(): number {
    return this.animations.size;
  }

  // ==================== Convenience Factory Methods ====================

  /**
   * Create and add a number tween.
   */
  tweenNumber(config: TweenConfig<number>): NumberTween {
    const tween = new NumberTween(config);
    this.add(tween);
    return tween;
  }

  /**
   * Create and add a Vector3 tween.
   */
  tweenVector3(config: TweenConfig<THREE.Vector3>): Vector3Tween {
    const tween = new Vector3Tween(config);
    this.add(tween);
    return tween;
  }

  /**
   * Create and add a Color tween.
   */
  tweenColor(config: TweenConfig<THREE.Color>): ColorTween {
    const tween = new ColorTween(config);
    this.add(tween);
    return tween;
  }

  /**
   * Create and add a number keyframe animation.
   */
  keyframeNumber(config: KeyframeConfig<number>): KeyframeTween<number> {
    const tween = KeyframeFactory.number(config);
    this.add(tween);
    return tween;
  }

  /**
   * Create and add a Vector3 keyframe animation.
   */
  keyframeVector3(config: KeyframeConfig<THREE.Vector3>): KeyframeTween<THREE.Vector3> {
    const tween = KeyframeFactory.vector3(config);
    this.add(tween);
    return tween;
  }

  /**
   * Create and add a Color keyframe animation.
   */
  keyframeColor(config: KeyframeConfig<THREE.Color>): KeyframeTween<THREE.Color> {
    const tween = KeyframeFactory.color(config);
    this.add(tween);
    return tween;
  }

  // ==================== High-Level Animation Helpers ====================

  /**
   * Flash a color on a target (ramps up then down).
   * Useful for branch misprediction visualization.
   */
  flash(config: {
    target: unknown;
    property: string;
    baseColor: THREE.Color;
    flashColor: THREE.Color;
    duration: number;
    onUpdate: (color: THREE.Color) => void;
    onComplete?: () => void;
    priority?: AnimationPriority;
  }): ColorTween {
    const tween = new ColorTween({
      from: config.baseColor,
      to: config.flashColor,
      duration: config.duration,
      easing: Easing.flash,
      target: config.target,
      property: config.property,
      priority: config.priority ?? AnimationPriority.HIGH,
      onUpdate: config.onUpdate,
      onComplete: config.onComplete,
    });
    this.add(tween);
    return tween;
  }

  /**
   * Pulse scale on an object (grows then shrinks).
   */
  pulse(config: {
    target: THREE.Object3D;
    maxScale: number;
    duration: number;
    priority?: AnimationPriority;
  }): NumberTween {
    const originalScale = config.target.scale.x;
    const tween = new NumberTween({
      from: originalScale,
      to: config.maxScale,
      duration: config.duration,
      easing: Easing.flash,
      target: config.target,
      property: 'scale',
      priority: config.priority ?? AnimationPriority.NORMAL,
      onUpdate: (value) => {
        config.target.scale.setScalar(value);
      },
    });
    this.add(tween);
    return tween;
  }

  /**
   * Fade opacity from one value to another.
   */
  fadeOpacity(config: {
    target: THREE.Material;
    from: number;
    to: number;
    duration: number;
    priority?: AnimationPriority;
    onComplete?: () => void;
  }): NumberTween {
    const tween = new NumberTween({
      from: config.from,
      to: config.to,
      duration: config.duration,
      easing: Easing.easeOutQuad,
      target: config.target,
      property: 'opacity',
      priority: config.priority ?? AnimationPriority.NORMAL,
      onUpdate: (value) => {
        config.target.opacity = value;
        config.target.transparent = value < 1;
      },
      onComplete: config.onComplete,
    });
    this.add(tween);
    return tween;
  }

  /**
   * Move an object from one position to another.
   */
  moveTo(config: {
    target: THREE.Object3D;
    to: THREE.Vector3;
    duration: number;
    easing?: EasingFunction;
    priority?: AnimationPriority;
    onComplete?: () => void;
  }): Vector3Tween {
    const tween = new Vector3Tween({
      from: config.target.position.clone(),
      to: config.to,
      duration: config.duration,
      easing: config.easing ?? Easing.easeInOutCubic,
      target: config.target,
      property: 'position',
      priority: config.priority ?? AnimationPriority.NORMAL,
      onUpdate: (value) => {
        config.target.position.copy(value);
      },
      onComplete: config.onComplete,
    });
    this.add(tween);
    return tween;
  }

  /**
   * Scale an object uniformly.
   */
  scaleTo(config: {
    target: THREE.Object3D;
    to: number;
    duration: number;
    easing?: EasingFunction;
    priority?: AnimationPriority;
    onComplete?: () => void;
  }): NumberTween {
    const tween = new NumberTween({
      from: config.target.scale.x,
      to: config.to,
      duration: config.duration,
      easing: config.easing ?? Easing.easeOutElastic,
      target: config.target,
      property: 'scale',
      priority: config.priority ?? AnimationPriority.NORMAL,
      onUpdate: (value) => {
        config.target.scale.setScalar(value);
      },
      onComplete: config.onComplete,
    });
    this.add(tween);
    return tween;
  }

  // ==================== Private Methods ====================

  private resolveConflicts(newTween: BaseTween): void {
    const toCancel: BaseTween[] = [];

    for (const existing of this.animations) {
      if (existing.conflictsWith(newTween)) {
        // Higher priority wins
        if (newTween.priority >= existing.priority) {
          toCancel.push(existing);
        } else {
          // New tween has lower priority, don't add it
          if (this.options.debug) {
            console.log(`AnimationSystem: Tween ${newTween.id} blocked by higher priority ${existing.id}`);
          }
          newTween.cancel();
          return;
        }
      }
    }

    for (const tween of toCancel) {
      if (this.options.debug) {
        console.log(`AnimationSystem: Cancelling ${tween.id} due to conflict with ${newTween.id}`);
      }
      tween.cancel();
      this.animations.delete(tween);
      this.animationById.delete(tween.id);
      this.stats.cancelledCount++;
    }
  }

  private cancelLowestPriority(): void {
    let lowestPriority = AnimationPriority.CRITICAL;
    let lowestTween: BaseTween | null = null;

    for (const tween of this.animations) {
      if (tween.priority < lowestPriority) {
        lowestPriority = tween.priority;
        lowestTween = tween;
      }
    }

    if (lowestTween) {
      if (this.options.debug) {
        console.log(`AnimationSystem: Cancelling lowest priority tween ${lowestTween.id}`);
      }
      lowestTween.cancel();
      this.animations.delete(lowestTween);
      this.animationById.delete(lowestTween.id);
      this.stats.cancelledCount++;
    }
  }
}

/**
 * Singleton instance for global animation system.
 */
let globalAnimationSystem: AnimationSystem | null = null;

/**
 * Get the global animation system instance.
 */
export function getAnimationSystem(): AnimationSystem {
  if (!globalAnimationSystem) {
    globalAnimationSystem = new AnimationSystem();
  }
  return globalAnimationSystem;
}

/**
 * Reset the global animation system.
 */
export function resetAnimationSystem(): void {
  if (globalAnimationSystem) {
    globalAnimationSystem.cancelAll();
    globalAnimationSystem = null;
  }
}
