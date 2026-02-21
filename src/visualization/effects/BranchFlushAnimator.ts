// ABOUTME: Animates pipeline flushes due to branch mispredictions.
// ABOUTME: Provides dramatic visual feedback with red flash, pause, and fade-out sequence.

import * as THREE from 'three/webgpu';
import { getAnimationSystem, AnimationSystem } from '../animation/AnimationSystem';
import { Easing } from '../animation/EasingFunctions';
import {
  InstructionToken,
  TokenState,
  getTokenPool,
  TokenPool,
} from '../pipeline/TokenPool';
import {
  InstructionTokenRenderer,
  getTokenRenderer,
} from '../pipeline/InstructionTokenRenderer';
import { ColorTween } from '../animation/Tween';

/**
 * Configuration for flush animation.
 */
export interface FlushAnimationConfig {
  /** Duration of initial red flash (ms) */
  flashDuration?: number;
  /** Pause duration after flash before fade (ms) */
  pauseDuration?: number;
  /** Duration of fade out animation (ms) */
  fadeDuration?: number;
  /** Flash color */
  flashColor?: number;
  /** Whether to show shockwave effect */
  showShockwave?: boolean;
  /** Shockwave expansion speed */
  shockwaveSpeed?: number;
  /** Whether to play sound effect (if audio system available) */
  playSound?: boolean;
  /** Stagger delay between tokens (ms) - creates wave effect */
  staggerDelay?: number;
}

const DEFAULT_CONFIG: Required<FlushAnimationConfig> = {
  flashDuration: 100,
  pauseDuration: 100,
  fadeDuration: 150,
  flashColor: 0xff0000,
  showShockwave: true,
  shockwaveSpeed: 50,
  playSound: false,
  staggerDelay: 10,
};

/**
 * Flush animation state for tracking progress.
 */
export enum FlushAnimationState {
  IDLE = 'idle',
  FLASHING = 'flashing',
  PAUSING = 'pausing',
  FADING = 'fading',
  COMPLETE = 'complete',
}

/**
 * Data for a single token being flushed.
 */
interface FlushingTokenData {
  token: InstructionToken;
  originalColor: THREE.Color;
  startTime: number;
  staggerOffset: number;
}

/**
 * Flush event data for callbacks.
 */
export interface FlushEventData {
  /** Program counter of the mispredicting branch */
  branchPC: bigint;
  /** Number of instructions flushed */
  flushedCount: number;
  /** Total cycles lost to misprediction */
  cyclesLost: number;
  /** Thread ID */
  threadId: number;
}

/**
 * Callback type for flush events.
 */
export type FlushCallback = (event: FlushEventData) => void;

/**
 * Shockwave visual effect data.
 */
interface ShockwaveEffect {
  mesh: THREE.Mesh;
  startTime: number;
  origin: THREE.Vector3;
  maxRadius: number;
  duration: number;
}

/**
 * Animates branch misprediction pipeline flushes.
 * Provides coordinated animation of all speculative tokens with dramatic visual feedback.
 */
export class BranchFlushAnimator {
  private config: Required<FlushAnimationConfig>;
  private animationSystem: AnimationSystem;
  private tokenPool: TokenPool;
  private tokenRenderer: InstructionTokenRenderer;

  // Animation state
  private state: FlushAnimationState = FlushAnimationState.IDLE;
  private flushingTokens: FlushingTokenData[] = [];
  private animationStartTime: number = 0;

  // Shockwave effects
  private activeShockwaves: ShockwaveEffect[] = [];
  private shockwaveMaterial: THREE.ShaderMaterial | null = null;

  // Event callbacks
  private onFlushStartCallbacks: FlushCallback[] = [];
  private onFlushCompleteCallbacks: FlushCallback[] = [];

  // Current flush event data
  private currentFlushEvent: FlushEventData | null = null;

  // Temporary objects
  private tempColor: THREE.Color = new THREE.Color();

  constructor(config: FlushAnimationConfig = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.animationSystem = getAnimationSystem();
    this.tokenPool = getTokenPool();
    this.tokenRenderer = getTokenRenderer();

    this.initializeShockwaveMaterial();
  }

  /**
   * Initialize the shockwave shader material.
   */
  private initializeShockwaveMaterial(): void {
    this.shockwaveMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uRadius: { value: 0 },
        uMaxRadius: { value: 1 },
        uColor: { value: new THREE.Color(this.config.flashColor) },
        uOpacity: { value: 1.0 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uRadius;
        uniform float uMaxRadius;
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec2 vUv;

        void main() {
          vec2 center = vec2(0.5, 0.5);
          float dist = distance(vUv, center) * 2.0;

          // Ring shape
          float ringWidth = 0.1;
          float normalizedRadius = uRadius / uMaxRadius;
          float ring = smoothstep(normalizedRadius - ringWidth, normalizedRadius, dist)
                     - smoothstep(normalizedRadius, normalizedRadius + ringWidth, dist);

          // Fade based on expansion
          float fade = 1.0 - normalizedRadius;

          float alpha = ring * fade * uOpacity;
          gl_FragColor = vec4(uColor, alpha);
        }
      `,
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
  }

  /**
   * Trigger a branch flush animation.
   * @param branchPC Program counter of the mispredicting branch
   * @param threadId Thread ID for the flush
   * @param origin Optional origin point for shockwave effect
   */
  triggerFlush(branchPC: bigint, threadId: number, origin?: THREE.Vector3): void {
    if (this.state !== FlushAnimationState.IDLE) {
      console.warn('BranchFlushAnimator: Flush already in progress');
      return;
    }

    // Get all speculative tokens
    const speculativeTokens = this.tokenPool.getSpeculativeTokens();
    const threadTokens = speculativeTokens.filter(t => t.threadId === threadId);

    if (threadTokens.length === 0) {
      return;
    }

    // Calculate stagger based on distance from origin or sequential order
    this.flushingTokens = threadTokens.map((token, index) => {
      let staggerOffset = index * this.config.staggerDelay;

      if (origin) {
        // Stagger based on distance from origin
        const distance = token.position.distanceTo(origin);
        staggerOffset = distance * 2; // 2ms per unit distance
      }

      return {
        token,
        originalColor: token.color.clone(),
        startTime: 0,
        staggerOffset,
      };
    });

    // Sort by stagger offset for proper animation order
    this.flushingTokens.sort((a, b) => a.staggerOffset - b.staggerOffset);

    // Create flush event data
    this.currentFlushEvent = {
      branchPC,
      flushedCount: threadTokens.length,
      cyclesLost: this.estimateCyclesLost(threadTokens),
      threadId,
    };

    // Notify listeners
    this.notifyFlushStart(this.currentFlushEvent);

    // Start animation
    this.state = FlushAnimationState.FLASHING;
    this.animationStartTime = performance.now();

    // Set all tokens to FLUSHED state
    for (const data of this.flushingTokens) {
      data.token.state = TokenState.FLUSHED;
      data.startTime = this.animationStartTime + data.staggerOffset;
    }

    // Create shockwave effect if enabled
    if (this.config.showShockwave && origin) {
      this.createShockwave(origin);
    }
  }

  /**
   * Estimate cycles lost due to misprediction.
   */
  private estimateCyclesLost(tokens: InstructionToken[]): number {
    // Base penalty for branch misprediction
    const basePenalty = 15;

    // Additional cycles for each speculative instruction
    const instructionPenalty = tokens.length * 2;

    return basePenalty + instructionPenalty;
  }

  /**
   * Create a shockwave effect at the given origin.
   */
  private createShockwave(origin: THREE.Vector3): THREE.Mesh {
    const geometry = new THREE.PlaneGeometry(100, 100);
    const material = this.shockwaveMaterial!.clone();

    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.copy(origin);
    mesh.lookAt(origin.x, origin.y + 1, origin.z); // Face upward

    const shockwave: ShockwaveEffect = {
      mesh,
      startTime: performance.now(),
      origin: origin.clone(),
      maxRadius: 50,
      duration: 500,
    };

    this.activeShockwaves.push(shockwave);

    return mesh;
  }

  /**
   * Update the flush animation.
   * @param deltaTime Time since last update in seconds
   */
  update(deltaTime: number): void {
    if (this.state === FlushAnimationState.IDLE || this.state === FlushAnimationState.COMPLETE) {
      this.updateShockwaves(deltaTime);
      return;
    }

    const currentTime = performance.now();
    const { flashDuration, pauseDuration, fadeDuration, flashColor } = this.config;

    let allComplete = true;

    for (const data of this.flushingTokens) {
      const tokenElapsed = currentTime - data.startTime;

      if (tokenElapsed < 0) {
        // Token hasn't started yet (stagger delay)
        allComplete = false;
        continue;
      }

      if (tokenElapsed < flashDuration) {
        // Phase 1: Flash
        this.state = FlushAnimationState.FLASHING;
        const flashProgress = tokenElapsed / flashDuration;
        const flashIntensity = Easing.flash(flashProgress);

        this.tempColor.setHex(flashColor);
        data.token.color.lerpColors(data.originalColor, this.tempColor, flashIntensity);
        allComplete = false;
      } else if (tokenElapsed < flashDuration + pauseDuration) {
        // Phase 2: Pause (hold flash color)
        this.state = FlushAnimationState.PAUSING;
        this.tempColor.setHex(flashColor);
        const pauseProgress = (tokenElapsed - flashDuration) / pauseDuration;
        // Gradually return to original during pause
        data.token.color.lerpColors(this.tempColor, data.originalColor, pauseProgress * 0.5);
        allComplete = false;
      } else if (tokenElapsed < flashDuration + pauseDuration + fadeDuration) {
        // Phase 3: Fade out and shrink
        this.state = FlushAnimationState.FADING;
        const fadeProgress = (tokenElapsed - flashDuration - pauseDuration) / fadeDuration;
        const easedProgress = Easing.easeOutQuad(fadeProgress);

        data.token.opacity = 1 - easedProgress;
        data.token.scale = 1 - easedProgress * 0.5;
        data.token.color.copy(data.originalColor);
        allComplete = false;
      } else {
        // Phase 4: Complete - remove token
        if (data.token.active) {
          this.tokenRenderer.removeToken(data.token.id);
          this.tokenPool.deallocate(data.token);
        }
      }
    }

    // Update shockwaves
    this.updateShockwaves(deltaTime);

    // Check if all animations complete
    if (allComplete) {
      this.completeFlush();
    }
  }

  /**
   * Update active shockwave effects.
   */
  private updateShockwaves(deltaTime: number): void {
    const currentTime = performance.now();
    const toRemove: number[] = [];

    for (let i = 0; i < this.activeShockwaves.length; i++) {
      const shockwave = this.activeShockwaves[i]!;
      const elapsed = currentTime - shockwave.startTime;
      const progress = elapsed / shockwave.duration;

      if (progress >= 1) {
        toRemove.push(i);
        continue;
      }

      // Update shader uniforms
      const material = shockwave.mesh.material as THREE.ShaderMaterial;
      material.uniforms['uTime']!.value = elapsed / 1000;
      material.uniforms['uRadius']!.value = progress * shockwave.maxRadius;
      material.uniforms['uOpacity']!.value = 1 - progress;
    }

    // Remove completed shockwaves (in reverse order to maintain indices)
    for (let i = toRemove.length - 1; i >= 0; i--) {
      const index = toRemove[i]!;
      const shockwave = this.activeShockwaves[index]!;
      shockwave.mesh.geometry.dispose();
      (shockwave.mesh.material as THREE.ShaderMaterial).dispose();
      this.activeShockwaves.splice(index, 1);
    }
  }

  /**
   * Complete the flush animation.
   */
  private completeFlush(): void {
    this.state = FlushAnimationState.COMPLETE;

    // Notify listeners
    if (this.currentFlushEvent) {
      this.notifyFlushComplete(this.currentFlushEvent);
    }

    // Reset state
    this.flushingTokens = [];
    this.currentFlushEvent = null;
    this.state = FlushAnimationState.IDLE;
  }

  /**
   * Get all active shockwave meshes for adding to scene.
   */
  getShockwaveMeshes(): THREE.Mesh[] {
    return this.activeShockwaves.map(s => s.mesh);
  }

  /**
   * Check if a flush animation is in progress.
   */
  isAnimating(): boolean {
    return this.state !== FlushAnimationState.IDLE && this.state !== FlushAnimationState.COMPLETE;
  }

  /**
   * Get current animation state.
   */
  getState(): FlushAnimationState {
    return this.state;
  }

  /**
   * Get the number of tokens currently being flushed.
   */
  getFlushingCount(): number {
    return this.flushingTokens.length;
  }

  /**
   * Register callback for flush start events.
   */
  onFlushStart(callback: FlushCallback): void {
    this.onFlushStartCallbacks.push(callback);
  }

  /**
   * Register callback for flush complete events.
   */
  onFlushComplete(callback: FlushCallback): void {
    this.onFlushCompleteCallbacks.push(callback);
  }

  /**
   * Remove a flush start callback.
   */
  removeFlushStartCallback(callback: FlushCallback): void {
    const index = this.onFlushStartCallbacks.indexOf(callback);
    if (index !== -1) {
      this.onFlushStartCallbacks.splice(index, 1);
    }
  }

  /**
   * Remove a flush complete callback.
   */
  removeFlushCompleteCallback(callback: FlushCallback): void {
    const index = this.onFlushCompleteCallbacks.indexOf(callback);
    if (index !== -1) {
      this.onFlushCompleteCallbacks.splice(index, 1);
    }
  }

  /**
   * Notify all flush start callbacks.
   */
  private notifyFlushStart(event: FlushEventData): void {
    for (const callback of this.onFlushStartCallbacks) {
      try {
        callback(event);
      } catch (error) {
        console.error('BranchFlushAnimator: Error in flush start callback', error);
      }
    }
  }

  /**
   * Notify all flush complete callbacks.
   */
  private notifyFlushComplete(event: FlushEventData): void {
    for (const callback of this.onFlushCompleteCallbacks) {
      try {
        callback(event);
      } catch (error) {
        console.error('BranchFlushAnimator: Error in flush complete callback', error);
      }
    }
  }

  /**
   * Cancel any in-progress flush animation.
   */
  cancel(): void {
    if (this.state === FlushAnimationState.IDLE) {
      return;
    }

    // Restore original token states
    for (const data of this.flushingTokens) {
      if (data.token.active) {
        data.token.color.copy(data.originalColor);
        data.token.opacity = 1;
        data.token.scale = 1;
        data.token.state = TokenState.SPECULATIVE;
      }
    }

    // Clear shockwaves
    for (const shockwave of this.activeShockwaves) {
      shockwave.mesh.geometry.dispose();
      (shockwave.mesh.material as THREE.ShaderMaterial).dispose();
    }
    this.activeShockwaves = [];

    // Reset state
    this.flushingTokens = [];
    this.currentFlushEvent = null;
    this.state = FlushAnimationState.IDLE;
  }

  /**
   * Update configuration.
   */
  updateConfig(config: Partial<FlushAnimationConfig>): void {
    this.config = { ...this.config, ...config };

    // Update shockwave material color if changed
    if (config.flashColor !== undefined && this.shockwaveMaterial) {
      (this.shockwaveMaterial.uniforms['uColor']!.value as THREE.Color).setHex(config.flashColor);
    }
  }

  /**
   * Dispose of all resources.
   */
  dispose(): void {
    this.cancel();

    if (this.shockwaveMaterial) {
      this.shockwaveMaterial.dispose();
      this.shockwaveMaterial = null;
    }

    this.onFlushStartCallbacks = [];
    this.onFlushCompleteCallbacks = [];
  }
}

/**
 * Singleton instance for global branch flush animator.
 */
let globalFlushAnimator: BranchFlushAnimator | null = null;

/**
 * Get the global branch flush animator instance.
 */
export function getBranchFlushAnimator(): BranchFlushAnimator {
  if (!globalFlushAnimator) {
    globalFlushAnimator = new BranchFlushAnimator();
  }
  return globalFlushAnimator;
}

/**
 * Reset the global branch flush animator.
 */
export function resetBranchFlushAnimator(): void {
  if (globalFlushAnimator) {
    globalFlushAnimator.dispose();
    globalFlushAnimator = null;
  }
}
