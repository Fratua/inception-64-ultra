// ABOUTME: Manages WebGPU-based Three.js rendering pipeline for circuit visualization.
// ABOUTME: Handles render loop, frame timing, animation updates, and performance monitoring.

import * as THREE from 'three/webgpu';
import { SceneManager } from './SceneManager';
import { AnimationSystem, getAnimationSystem } from '../animation/AnimationSystem';

export interface RenderStats {
  fps: number;
  frameTimeMs: number;
  triangles: number;
  drawCalls: number;
  activeAnimations: number;
  animationTimeMs: number;
}

export class RenderManager {
  private renderer: THREE.WebGPURenderer;
  private sceneManager: SceneManager;
  private container: HTMLElement;
  private animationFrameId: number | null = null;
  private lastFrameTime: number = 0;
  private frameCount: number = 0;
  private fpsUpdateTime: number = 0;
  private currentFps: number = 0;

  private onRenderCallbacks: Array<(deltaTime: number) => void> = [];

  // Animation system integration
  private animationSystem: AnimationSystem;
  private lastAnimationTimeMs: number = 0;

  constructor(container: HTMLElement, sceneManager: SceneManager, animationSystem?: AnimationSystem) {
    this.container = container;
    this.sceneManager = sceneManager;
    this.animationSystem = animationSystem ?? getAnimationSystem();

    // Create WebGPU renderer
    this.renderer = new THREE.WebGPURenderer({
      antialias: true,
    });

    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.appendChild(this.renderer.domElement);
  }

  async initialize(): Promise<void> {
    // Initialize WebGPU renderer
    await this.renderer.init();
    console.log('WebGPU Renderer initialized');
  }

  start(): void {
    if (this.animationFrameId !== null) return;

    this.lastFrameTime = performance.now();
    this.fpsUpdateTime = this.lastFrameTime;
    this.frameCount = 0;

    const render = (time: number): void => {
      this.animationFrameId = requestAnimationFrame(render);

      const deltaTime = (time - this.lastFrameTime) / 1000;
      this.lastFrameTime = time;

      // Update FPS counter
      this.frameCount++;
      if (time - this.fpsUpdateTime >= 1000) {
        this.currentFps = this.frameCount;
        this.frameCount = 0;
        this.fpsUpdateTime = time;
        this.updateStatsDisplay();
      }

      // Update animation system
      const animStartTime = performance.now();
      this.animationSystem.update(deltaTime);
      this.lastAnimationTimeMs = performance.now() - animStartTime;

      // Run update callbacks
      for (const callback of this.onRenderCallbacks) {
        callback(deltaTime);
      }

      // Render scene
      this.renderer.render(this.sceneManager.scene, this.sceneManager.camera);
    };

    this.animationFrameId = requestAnimationFrame(render);
  }

  stop(): void {
    if (this.animationFrameId !== null) {
      cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = null;
    }
  }

  onRender(callback: (deltaTime: number) => void): void {
    this.onRenderCallbacks.push(callback);
  }

  handleResize(): void {
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;

    this.renderer.setSize(width, height);
    this.sceneManager.handleResize(width, height);
  }

  getStats(): RenderStats {
    const info = this.renderer.info;
    return {
      fps: this.currentFps,
      frameTimeMs: 1000 / Math.max(this.currentFps, 1),
      triangles: info.render.triangles,
      drawCalls: info.render.calls,
      activeAnimations: this.animationSystem.getActiveCount(),
      animationTimeMs: this.lastAnimationTimeMs,
    };
  }

  /**
   * Get the animation system for external access.
   */
  getAnimationSystem(): AnimationSystem {
    return this.animationSystem;
  }

  private updateStatsDisplay(): void {
    const fpsElement = document.getElementById('fps');
    if (fpsElement) {
      fpsElement.textContent = this.currentFps.toString();
    }
  }

  getRenderer(): THREE.WebGPURenderer {
    return this.renderer;
  }

  getCanvas(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  dispose(): void {
    this.stop();
    this.renderer.dispose();
    this.container.removeChild(this.renderer.domElement);
  }
}
