// ABOUTME: Individual tween animation for interpolating values over time.
// ABOUTME: Supports position, color, opacity, scale with configurable easing.

import * as THREE from 'three/webgpu';
import { EasingFunction, Easing } from './EasingFunctions';

/**
 * State of a tween animation.
 */
export type TweenState = 'pending' | 'running' | 'paused' | 'completed' | 'cancelled';

/**
 * Priority levels for animations.
 * Higher priority animations can interrupt lower priority ones on the same target.
 */
export enum AnimationPriority {
  LOW = 0,
  NORMAL = 1,
  HIGH = 2,
  CRITICAL = 3,
}

/**
 * Configuration for creating a tween.
 */
export interface TweenConfig<T> {
  /** Starting value */
  from: T;
  /** Ending value */
  to: T;
  /** Duration in seconds */
  duration: number;
  /** Delay before starting in seconds */
  delay?: number;
  /** Easing function */
  easing?: EasingFunction;
  /** Animation priority */
  priority?: AnimationPriority;
  /** Callback on each update */
  onUpdate?: (value: T, progress: number) => void;
  /** Callback when animation completes */
  onComplete?: () => void;
  /** Callback when animation starts */
  onStart?: () => void;
  /** Callback when animation is cancelled */
  onCancel?: () => void;
  /** Optional identifier for this tween */
  id?: string;
  /** Target object this tween affects (for conflict resolution) */
  target?: unknown;
  /** Property being animated (for conflict resolution) */
  property?: string;
}

/**
 * A keyframe in a keyframe animation.
 */
export interface Keyframe<T> {
  /** Time offset from animation start in seconds */
  time: number;
  /** Value at this keyframe */
  value: T;
  /** Easing to use UNTIL the next keyframe */
  easing?: EasingFunction;
}

/**
 * Configuration for keyframe animation.
 */
export interface KeyframeConfig<T> {
  keyframes: Keyframe<T>[];
  onUpdate?: (value: T, progress: number) => void;
  onComplete?: () => void;
  onStart?: () => void;
  onCancel?: () => void;
  priority?: AnimationPriority;
  id?: string;
  target?: unknown;
  property?: string;
}

/**
 * Base class for all tween animations.
 */
export abstract class BaseTween {
  readonly id: string;
  readonly priority: AnimationPriority;
  readonly target: unknown;
  readonly property: string | undefined;

  protected state: TweenState = 'pending';
  protected elapsedTime: number = 0;
  protected totalDuration: number;
  protected delay: number;

  protected onCompleteCallback?: () => void;
  protected onStartCallback?: () => void;
  protected onCancelCallback?: () => void;

  constructor(config: {
    duration: number;
    delay?: number;
    priority?: AnimationPriority;
    id?: string;
    target?: unknown;
    property?: string;
    onComplete?: () => void;
    onStart?: () => void;
    onCancel?: () => void;
  }) {
    this.totalDuration = config.duration;
    this.delay = config.delay ?? 0;
    this.priority = config.priority ?? AnimationPriority.NORMAL;
    this.id = config.id ?? `tween_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    this.target = config.target;
    this.property = config.property;
    this.onCompleteCallback = config.onComplete;
    this.onStartCallback = config.onStart;
    this.onCancelCallback = config.onCancel;
  }

  /**
   * Get the current state of this tween.
   */
  getState(): TweenState {
    return this.state;
  }

  /**
   * Get the total duration including delay.
   */
  getTotalDuration(): number {
    return this.delay + this.totalDuration;
  }

  /**
   * Get the current progress (0-1).
   */
  getProgress(): number {
    if (this.elapsedTime <= this.delay) return 0;
    const activeTime = this.elapsedTime - this.delay;
    return Math.min(1, activeTime / this.totalDuration);
  }

  /**
   * Update the tween with delta time.
   * @returns true if animation is still running, false if completed/cancelled
   */
  abstract update(deltaTime: number): boolean;

  /**
   * Pause the tween.
   */
  pause(): void {
    if (this.state === 'running') {
      this.state = 'paused';
    }
  }

  /**
   * Resume a paused tween.
   */
  resume(): void {
    if (this.state === 'paused') {
      this.state = 'running';
    }
  }

  /**
   * Cancel the tween.
   */
  cancel(): void {
    if (this.state !== 'completed' && this.state !== 'cancelled') {
      this.state = 'cancelled';
      this.onCancelCallback?.();
    }
  }

  /**
   * Set the delay for this tween.
   * Can only be set before the tween starts.
   */
  setDelay(delay: number): void {
    if (this.state === 'pending') {
      this.delay = delay;
    }
  }

  /**
   * Get the current delay.
   */
  getDelay(): number {
    return this.delay;
  }

  /**
   * Check if this tween conflicts with another (same target + property).
   */
  conflictsWith(other: BaseTween): boolean {
    if (this.target === undefined || other.target === undefined) return false;
    if (this.target !== other.target) return false;
    if (this.property === undefined || other.property === undefined) return false;
    return this.property === other.property;
  }
}

/**
 * Tween for numeric values.
 */
export class NumberTween extends BaseTween {
  private from: number;
  private to: number;
  private current: number;
  private easing: EasingFunction;
  private onUpdateCallback?: (value: number, progress: number) => void;

  constructor(config: TweenConfig<number>) {
    super(config);
    this.from = config.from;
    this.to = config.to;
    this.current = config.from;
    this.easing = config.easing ?? Easing.linear;
    this.onUpdateCallback = config.onUpdate;
  }

  update(deltaTime: number): boolean {
    if (this.state === 'completed' || this.state === 'cancelled') {
      return false;
    }

    if (this.state === 'paused') {
      return true;
    }

    // Handle delay
    if (this.state === 'pending') {
      this.elapsedTime += deltaTime;
      if (this.elapsedTime >= this.delay) {
        this.state = 'running';
        this.onStartCallback?.();
      } else {
        return true;
      }
    } else {
      this.elapsedTime += deltaTime;
    }

    // Calculate progress
    const activeTime = this.elapsedTime - this.delay;
    const rawProgress = Math.min(1, activeTime / this.totalDuration);
    const easedProgress = this.easing(rawProgress);

    // Interpolate value
    this.current = this.from + (this.to - this.from) * easedProgress;
    this.onUpdateCallback?.(this.current, rawProgress);

    // Check completion
    if (rawProgress >= 1) {
      this.state = 'completed';
      this.onCompleteCallback?.();
      return false;
    }

    return true;
  }

  getValue(): number {
    return this.current;
  }
}

/**
 * Tween for THREE.Vector3 values (positions, scales).
 */
export class Vector3Tween extends BaseTween {
  private from: THREE.Vector3;
  private to: THREE.Vector3;
  private current: THREE.Vector3;
  private easing: EasingFunction;
  private onUpdateCallback?: (value: THREE.Vector3, progress: number) => void;

  constructor(config: TweenConfig<THREE.Vector3>) {
    super(config);
    this.from = config.from.clone();
    this.to = config.to.clone();
    this.current = config.from.clone();
    this.easing = config.easing ?? Easing.linear;
    this.onUpdateCallback = config.onUpdate;
  }

  update(deltaTime: number): boolean {
    if (this.state === 'completed' || this.state === 'cancelled') {
      return false;
    }

    if (this.state === 'paused') {
      return true;
    }

    if (this.state === 'pending') {
      this.elapsedTime += deltaTime;
      if (this.elapsedTime >= this.delay) {
        this.state = 'running';
        this.onStartCallback?.();
      } else {
        return true;
      }
    } else {
      this.elapsedTime += deltaTime;
    }

    const activeTime = this.elapsedTime - this.delay;
    const rawProgress = Math.min(1, activeTime / this.totalDuration);
    const easedProgress = this.easing(rawProgress);

    this.current.lerpVectors(this.from, this.to, easedProgress);
    this.onUpdateCallback?.(this.current, rawProgress);

    if (rawProgress >= 1) {
      this.state = 'completed';
      this.onCompleteCallback?.();
      return false;
    }

    return true;
  }

  getValue(): THREE.Vector3 {
    return this.current;
  }
}

/**
 * Tween for THREE.Color values.
 */
export class ColorTween extends BaseTween {
  private from: THREE.Color;
  private to: THREE.Color;
  private current: THREE.Color;
  private easing: EasingFunction;
  private onUpdateCallback?: (value: THREE.Color, progress: number) => void;

  constructor(config: TweenConfig<THREE.Color>) {
    super(config);
    this.from = config.from.clone();
    this.to = config.to.clone();
    this.current = config.from.clone();
    this.easing = config.easing ?? Easing.linear;
    this.onUpdateCallback = config.onUpdate;
  }

  update(deltaTime: number): boolean {
    if (this.state === 'completed' || this.state === 'cancelled') {
      return false;
    }

    if (this.state === 'paused') {
      return true;
    }

    if (this.state === 'pending') {
      this.elapsedTime += deltaTime;
      if (this.elapsedTime >= this.delay) {
        this.state = 'running';
        this.onStartCallback?.();
      } else {
        return true;
      }
    } else {
      this.elapsedTime += deltaTime;
    }

    const activeTime = this.elapsedTime - this.delay;
    const rawProgress = Math.min(1, activeTime / this.totalDuration);
    const easedProgress = this.easing(rawProgress);

    this.current.lerpColors(this.from, this.to, easedProgress);
    this.onUpdateCallback?.(this.current, rawProgress);

    if (rawProgress >= 1) {
      this.state = 'completed';
      this.onCompleteCallback?.();
      return false;
    }

    return true;
  }

  getValue(): THREE.Color {
    return this.current;
  }
}

/**
 * Keyframe animation supporting multiple keyframes with per-segment easing.
 */
export class KeyframeTween<T> extends BaseTween {
  private keyframes: Keyframe<T>[];
  private current: T;
  private interpolate: (a: T, b: T, t: number) => T;
  private clone: (value: T) => T;
  private onUpdateCallback?: (value: T, progress: number) => void;

  constructor(
    config: KeyframeConfig<T>,
    interpolate: (a: T, b: T, t: number) => T,
    clone: (value: T) => T
  ) {
    // Calculate total duration from last keyframe
    const lastKeyframe = config.keyframes[config.keyframes.length - 1];
    if (!lastKeyframe) {
      throw new Error('KeyframeTween requires at least one keyframe');
    }

    super({
      duration: lastKeyframe.time,
      priority: config.priority,
      id: config.id,
      target: config.target,
      property: config.property,
      onComplete: config.onComplete,
      onStart: config.onStart,
      onCancel: config.onCancel,
    });

    this.keyframes = [...config.keyframes].sort((a, b) => a.time - b.time);
    this.current = clone(this.keyframes[0]!.value);
    this.interpolate = interpolate;
    this.clone = clone;
    this.onUpdateCallback = config.onUpdate;
  }

  update(deltaTime: number): boolean {
    if (this.state === 'completed' || this.state === 'cancelled') {
      return false;
    }

    if (this.state === 'paused') {
      return true;
    }

    if (this.state === 'pending') {
      this.state = 'running';
      this.onStartCallback?.();
    }

    this.elapsedTime += deltaTime;
    const currentTime = Math.min(this.elapsedTime, this.totalDuration);

    // Find the two keyframes we're between
    let startKeyframe = this.keyframes[0]!;
    let endKeyframe = this.keyframes[0]!;

    for (let i = 0; i < this.keyframes.length - 1; i++) {
      const kf = this.keyframes[i]!;
      const nextKf = this.keyframes[i + 1]!;
      if (currentTime >= kf.time && currentTime <= nextKf.time) {
        startKeyframe = kf;
        endKeyframe = nextKf;
        break;
      }
    }

    // If we're past all keyframes, use the last one
    if (currentTime >= this.keyframes[this.keyframes.length - 1]!.time) {
      this.current = this.clone(this.keyframes[this.keyframes.length - 1]!.value);
    } else {
      // Calculate local progress between these two keyframes
      const segmentDuration = endKeyframe.time - startKeyframe.time;
      const segmentProgress = segmentDuration > 0
        ? (currentTime - startKeyframe.time) / segmentDuration
        : 1;

      // Apply easing for this segment
      const easing = startKeyframe.easing ?? Easing.linear;
      const easedProgress = easing(segmentProgress);

      // Interpolate
      this.current = this.interpolate(startKeyframe.value, endKeyframe.value, easedProgress);
    }

    const overallProgress = this.totalDuration > 0 ? currentTime / this.totalDuration : 1;
    this.onUpdateCallback?.(this.current, overallProgress);

    if (currentTime >= this.totalDuration) {
      this.state = 'completed';
      this.onCompleteCallback?.();
      return false;
    }

    return true;
  }

  getValue(): T {
    return this.current;
  }
}

/**
 * Factory for creating common keyframe animations.
 */
export const KeyframeFactory = {
  /**
   * Create a number keyframe animation.
   */
  number(config: KeyframeConfig<number>): KeyframeTween<number> {
    return new KeyframeTween(
      config,
      (a, b, t) => a + (b - a) * t,
      (v) => v
    );
  },

  /**
   * Create a Vector3 keyframe animation.
   */
  vector3(config: KeyframeConfig<THREE.Vector3>): KeyframeTween<THREE.Vector3> {
    return new KeyframeTween(
      config,
      (a, b, t) => new THREE.Vector3().lerpVectors(a, b, t),
      (v) => v.clone()
    );
  },

  /**
   * Create a Color keyframe animation.
   */
  color(config: KeyframeConfig<THREE.Color>): KeyframeTween<THREE.Color> {
    return new KeyframeTween(
      config,
      (a, b, t) => new THREE.Color().lerpColors(a, b, t),
      (v) => v.clone()
    );
  },
};

/**
 * Helper to create a sequence of tweens that play one after another.
 */
export function createSequence(tweens: BaseTween[]): BaseTween[] {
  let accumulatedDelay = 0;

  for (const tween of tweens) {
    tween.setDelay(accumulatedDelay + tween.getDelay());
    accumulatedDelay += tween.getTotalDuration();
  }

  return tweens;
}
