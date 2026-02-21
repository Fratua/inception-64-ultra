// ABOUTME: Renders instruction tokens flowing through the pipeline.
// ABOUTME: Uses instanced rendering for performance with hundreds of active tokens.

import * as THREE from 'three/webgpu';
import {
  TokenPool,
  InstructionToken,
  InstructionType,
  TokenState,
  INSTRUCTION_TYPE_COLORS,
  getTokenPool,
} from './TokenPool';
import {
  PipelineLayout,
  PipelineStage,
  ExecutionUnit,
  StagePath,
  getPipelineLayout,
} from './PipelineLayout';
import { getAnimationSystem } from '../animation/AnimationSystem';
import { Easing } from '../animation/EasingFunctions';

/**
 * Token rendering configuration.
 */
export interface TokenRendererConfig {
  /** Maximum number of rendered tokens */
  maxTokens?: number;
  /** Token geometry scale */
  tokenScale?: number;
  /** Stall pulse speed (cycles per second) */
  stallPulseSpeed?: number;
  /** Flush fade duration (ms) */
  flushFadeDuration?: number;
  /** Movement animation duration (ms) */
  movementDuration?: number;
  /** Enable speculative opacity */
  speculativeOpacity?: number;
}

const DEFAULT_CONFIG: Required<TokenRendererConfig> = {
  maxTokens: 512,
  tokenScale: 0.8,
  stallPulseSpeed: 2,
  flushFadeDuration: 300,
  movementDuration: 200,
  speculativeOpacity: 0.6,
};

/**
 * Token instance data for instanced rendering.
 */
interface TokenInstanceData {
  /** Position in instance buffer */
  instanceIndex: number;
  /** Associated token */
  token: InstructionToken;
  /** Current animation path */
  currentPath: StagePath | null;
  /** Path progress (0-1) */
  pathProgress: number;
  /** Whether currently animating */
  isAnimating: boolean;
}

/**
 * Renderer for instruction tokens in the pipeline visualization.
 */
export class InstructionTokenRenderer {
  private config: Required<TokenRendererConfig>;
  private tokenPool: TokenPool;
  private layout: PipelineLayout;

  // THREE.js objects
  private instancedMesh: THREE.InstancedMesh | null = null;
  private geometry: THREE.BufferGeometry | null = null;
  private material: THREE.MeshStandardMaterial | null = null;

  // Instance management
  private instanceData: Map<number, TokenInstanceData> = new Map();
  private freeInstanceIndices: number[] = [];
  private instanceColors: THREE.Color[] = [];
  private instanceOpacities: Float32Array | null = null;

  // Temporary objects for calculations
  private tempMatrix: THREE.Matrix4 = new THREE.Matrix4();
  private tempPosition: THREE.Vector3 = new THREE.Vector3();
  private tempScale: THREE.Vector3 = new THREE.Vector3();
  private tempQuaternion: THREE.Quaternion = new THREE.Quaternion();
  private tempColor: THREE.Color = new THREE.Color();

  // State
  private isInitialized: boolean = false;
  private time: number = 0;

  constructor(config: TokenRendererConfig = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.tokenPool = getTokenPool();
    this.layout = getPipelineLayout();
  }

  /**
   * Initialize the renderer.
   */
  initialize(): THREE.Object3D {
    if (this.isInitialized) {
      return this.instancedMesh!;
    }

    // Create capsule-like geometry (cylinder with spheres)
    this.geometry = this.createTokenGeometry();

    // Create material with transparency support
    this.material = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      metalness: 0.3,
      roughness: 0.5,
      transparent: true,
      opacity: 1.0,
    });

    // Create instanced mesh
    this.instancedMesh = new THREE.InstancedMesh(
      this.geometry,
      this.material,
      this.config.maxTokens
    );
    this.instancedMesh.name = 'InstructionTokens';
    this.instancedMesh.frustumCulled = false;

    // Initialize instance colors and opacities
    this.instanceColors = [];
    this.instanceOpacities = new Float32Array(this.config.maxTokens);

    for (let i = 0; i < this.config.maxTokens; i++) {
      // Create color object for each instance
      const color = new THREE.Color(0xffffff);
      this.instanceColors.push(color);
      this.instanceOpacities[i] = 0; // Start invisible

      // Set initial color (white, invisible via scale)
      this.instancedMesh.setColorAt(i, color);

      // Initialize all instances as invisible/at origin
      this.tempMatrix.makeScale(0, 0, 0);
      this.instancedMesh.setMatrixAt(i, this.tempMatrix);

      this.freeInstanceIndices.push(i);
    }

    // Mark color buffer for update
    if (this.instancedMesh.instanceColor) {
      this.instancedMesh.instanceColor.needsUpdate = true;
    }
    this.instancedMesh.instanceMatrix.needsUpdate = true;

    this.isInitialized = true;

    return this.instancedMesh;
  }

  /**
   * Create the token geometry (capsule/pill shape).
   */
  private createTokenGeometry(): THREE.BufferGeometry {
    const { tokenScale } = this.config;

    // Create a capsule-like shape using merged geometries
    const radius = 0.3 * tokenScale;
    const length = 0.8 * tokenScale;

    // Use a rounded box for simplicity (looks like a pill from most angles)
    const geometry = new THREE.CapsuleGeometry(radius, length, 4, 8);

    // Rotate to align with movement direction (X axis)
    geometry.rotateZ(Math.PI / 2);

    return geometry;
  }

  /**
   * Add a new token to the renderer.
   */
  addToken(token: InstructionToken): boolean {
    if (this.freeInstanceIndices.length === 0) {
      console.warn('InstructionTokenRenderer: No free instance slots');
      return false;
    }

    const instanceIndex = this.freeInstanceIndices.pop()!;

    // Create instance data
    const instanceData: TokenInstanceData = {
      instanceIndex,
      token,
      currentPath: null,
      pathProgress: 0,
      isAnimating: false,
    };

    this.instanceData.set(token.id, instanceData);

    // Set initial transform
    this.updateInstanceTransform(instanceData);

    // Set initial color
    this.updateInstanceColor(instanceData);

    return true;
  }

  /**
   * Remove a token from the renderer.
   */
  removeToken(tokenId: number): boolean {
    const data = this.instanceData.get(tokenId);
    if (!data) {
      return false;
    }

    // Hide the instance by scaling to zero
    this.tempMatrix.makeScale(0, 0, 0);
    this.instancedMesh!.setMatrixAt(data.instanceIndex, this.tempMatrix);

    // Reset opacity tracking
    this.instanceOpacities![data.instanceIndex] = 0;

    // Return index to free list
    this.freeInstanceIndices.push(data.instanceIndex);

    // Remove from tracking
    this.instanceData.delete(tokenId);

    this.instancedMesh!.instanceMatrix.needsUpdate = true;

    return true;
  }

  /**
   * Move a token to a new stage.
   */
  moveTokenToStage(
    tokenId: number,
    targetStage: PipelineStage | ExecutionUnit
  ): void {
    const data = this.instanceData.get(tokenId);
    if (!data) {
      return;
    }

    const token = data.token;
    const currentStage = token.currentStage as PipelineStage | ExecutionUnit;

    // Calculate path
    const path = this.layout.calculatePath(
      currentStage,
      targetStage,
      token.threadId
    );

    // Start animation
    data.currentPath = path;
    data.pathProgress = 0;
    data.isAnimating = true;

    token.targetStage = targetStage;
  }

  /**
   * Set token state (stalled, flushed, etc.).
   */
  setTokenState(tokenId: number, state: TokenState): void {
    const data = this.instanceData.get(tokenId);
    if (!data) {
      return;
    }

    const prevState = data.token.state;
    data.token.state = state;
    data.token.stateTime = 0;

    // Handle state transitions
    if (state === TokenState.FLUSHED && prevState !== TokenState.FLUSHED) {
      this.animateFlush(data);
    }
  }

  /**
   * Animate a token being flushed.
   * Two phases: flash red (using AnimationSystem), then fade out while shrinking.
   */
  private animateFlush(data: TokenInstanceData): void {
    const animSystem = getAnimationSystem();
    const token = data.token;

    // Store original color for flash animation
    const baseColor = token.color.clone();
    const flashColor = new THREE.Color(0xff0000);

    // Phase 1: Flash red using AnimationSystem
    animSystem.flash({
      target: token,
      property: 'color',
      baseColor,
      flashColor,
      duration: 100,
      onUpdate: (color: THREE.Color) => {
        token.color.copy(color);
        this.updateInstanceColor(data);
      },
      onComplete: () => {
        // Phase 2: Fade out and shrink
        const startOpacity = token.opacity;
        const fadeStart = performance.now();
        const fadeDuration = this.config.flushFadeDuration;

        const fadeUpdate = () => {
          const elapsed = performance.now() - fadeStart;
          const t = Math.min(1, elapsed / fadeDuration);
          const easedT = Easing.easeOutQuad(t);

          token.opacity = startOpacity * (1 - easedT);
          token.scale = 1 - easedT * 0.5; // Shrink to 50%

          this.updateInstanceTransform(data);
          this.updateInstanceColor(data);

          if (t < 1) {
            requestAnimationFrame(fadeUpdate);
          } else {
            // Animation complete - remove token
            this.removeToken(token.id);
            this.tokenPool.deallocate(token);
          }
        };

        requestAnimationFrame(fadeUpdate);
      },
    });
  }

  /**
   * Update instance transform from token data.
   */
  private updateInstanceTransform(data: TokenInstanceData): void {
    const token = data.token;

    this.tempPosition.copy(token.position);
    this.tempScale.setScalar(token.scale * this.config.tokenScale);
    this.tempQuaternion.identity();

    this.tempMatrix.compose(
      this.tempPosition,
      this.tempQuaternion,
      this.tempScale
    );

    this.instancedMesh!.setMatrixAt(data.instanceIndex, this.tempMatrix);
  }

  /**
   * Update instance color from token data.
   * Note: Opacity is encoded in the alpha channel and used via scale for visibility.
   */
  private updateInstanceColor(data: TokenInstanceData): void {
    const token = data.token;
    const index = data.instanceIndex;

    // Get base color
    this.tempColor.copy(token.color);

    // Apply state modifiers
    let opacity = token.opacity;

    if (token.isSpeculative) {
      opacity *= this.config.speculativeOpacity;
    }

    if (token.state === TokenState.STALLED) {
      // Pulse effect - modulate brightness
      const pulse = Math.sin(this.time * Math.PI * 2 * this.config.stallPulseSpeed);
      const brightness = 0.5 + pulse * 0.3;
      this.tempColor.multiplyScalar(brightness);
    }

    // Store the color in our tracking array
    this.instanceColors[index]!.copy(this.tempColor);

    // Update the instanced mesh color
    this.instancedMesh!.setColorAt(index, this.tempColor);

    // Track opacity (used to determine visibility scaling)
    this.instanceOpacities![index] = opacity;
  }

  /**
   * Update all tokens.
   * @param deltaTime Time since last update in seconds
   */
  update(deltaTime: number): void {
    if (!this.isInitialized) {
      return;
    }

    this.time += deltaTime;

    let needsMatrixUpdate = false;
    let needsColorUpdate = false;

    for (const data of this.instanceData.values()) {
      const token = data.token;

      // Update path animation
      if (data.isAnimating && data.currentPath) {
        // Calculate progress
        const progressDelta = (deltaTime * 1000) / data.currentPath.totalDuration;
        data.pathProgress = Math.min(1, data.pathProgress + progressDelta);

        // Interpolate position
        const newPosition = this.layout.interpolatePath(
          data.currentPath,
          data.pathProgress
        );
        token.position.copy(newPosition);

        // Check if animation complete
        if (data.pathProgress >= 1) {
          data.isAnimating = false;
          data.currentPath = null;
          token.currentStage = token.targetStage;
          token.stageProgress = 0;
        }

        needsMatrixUpdate = true;
      }

      // Update stalled pulse animation
      if (token.state === TokenState.STALLED) {
        needsColorUpdate = true;
      }

      // Update state time
      token.stateTime += deltaTime * 1000;

      // Update instance data
      this.updateInstanceTransform(data);
      this.updateInstanceColor(data);
    }

    // Batch update buffers
    if (needsMatrixUpdate || this.instanceData.size > 0) {
      this.instancedMesh!.instanceMatrix.needsUpdate = true;
    }

    if (needsColorUpdate || this.instanceData.size > 0) {
      if (this.instancedMesh!.instanceColor) {
        this.instancedMesh!.instanceColor.needsUpdate = true;
      }
    }
  }

  /**
   * Flush all speculative tokens.
   * Returns the tokens that were flushed for animation.
   */
  flushSpeculativeTokens(): InstructionToken[] {
    const flushed: InstructionToken[] = [];

    for (const data of this.instanceData.values()) {
      if (data.token.isSpeculative) {
        this.setTokenState(data.token.id, TokenState.FLUSHED);
        flushed.push(data.token);
      }
    }

    return flushed;
  }

  /**
   * Get all active token IDs.
   */
  getActiveTokenIds(): number[] {
    return Array.from(this.instanceData.keys());
  }

  /**
   * Get token instance data by ID.
   */
  getTokenData(tokenId: number): TokenInstanceData | undefined {
    return this.instanceData.get(tokenId);
  }

  /**
   * Get token count.
   */
  getTokenCount(): number {
    return this.instanceData.size;
  }

  /**
   * Check if renderer is at capacity.
   */
  isAtCapacity(): boolean {
    return this.freeInstanceIndices.length === 0;
  }

  /**
   * Get the THREE.js mesh object.
   */
  getMesh(): THREE.InstancedMesh | null {
    return this.instancedMesh;
  }

  /**
   * Clear all tokens.
   */
  clear(): void {
    for (const data of this.instanceData.values()) {
      // Hide instance by scaling to zero
      this.tempMatrix.makeScale(0, 0, 0);
      this.instancedMesh!.setMatrixAt(data.instanceIndex, this.tempMatrix);

      // Reset opacity tracking
      this.instanceOpacities![data.instanceIndex] = 0;

      // Return to free list
      this.freeInstanceIndices.push(data.instanceIndex);
    }

    this.instanceData.clear();
    this.instancedMesh!.instanceMatrix.needsUpdate = true;
  }

  /**
   * Dispose of all resources.
   */
  dispose(): void {
    this.clear();

    if (this.geometry) {
      this.geometry.dispose();
      this.geometry = null;
    }

    if (this.material) {
      this.material.dispose();
      this.material = null;
    }

    this.instancedMesh = null;
    this.instanceColors = [];
    this.instanceOpacities = null;
    this.isInitialized = false;
  }
}

/**
 * Singleton instance for global token renderer.
 */
let globalTokenRenderer: InstructionTokenRenderer | null = null;

/**
 * Get the global token renderer instance.
 */
export function getTokenRenderer(): InstructionTokenRenderer {
  if (!globalTokenRenderer) {
    globalTokenRenderer = new InstructionTokenRenderer();
  }
  return globalTokenRenderer;
}

/**
 * Reset the global token renderer.
 */
export function resetTokenRenderer(): void {
  if (globalTokenRenderer) {
    globalTokenRenderer.dispose();
    globalTokenRenderer = null;
  }
}
