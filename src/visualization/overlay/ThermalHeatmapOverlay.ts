// ABOUTME: Renders thermal heatmap overlay based on switching activity.
// ABOUTME: Visualizes hot/cold regions with color gradient from blue to red.

import * as THREE from 'three/webgpu';
import { Easing } from '../animation/EasingFunctions';

/**
 * Thermal data point for a region.
 */
export interface ThermalDataPoint {
  /** Region identifier */
  id: string;
  /** Position in 3D space */
  position: THREE.Vector3;
  /** Size of the region */
  size: THREE.Vector3;
  /** Current temperature (normalized 0-1) */
  temperature: number;
  /** Switching activity count */
  switchingActivity: number;
  /** Power consumption estimate (mW) */
  powerEstimate: number;
}

/**
 * Subsystem types for thermal grouping.
 */
export enum ThermalSubsystem {
  FETCH = 'fetch',
  DECODE = 'decode',
  RENAME = 'rename',
  SCHEDULER = 'scheduler',
  ALU = 'alu',
  FPU = 'fpu',
  LOAD_STORE = 'load_store',
  L1_CACHE = 'l1_cache',
  L2_CACHE = 'l2_cache',
  L3_CACHE = 'l3_cache',
  BRANCH_PREDICTOR = 'branch_predictor',
  REGISTER_FILE = 'register_file',
  ROB = 'rob',
  MEMORY_CONTROLLER = 'memory_controller',
}

/**
 * Configuration for thermal heatmap overlay.
 */
export interface ThermalHeatmapConfig {
  /** Minimum temperature color (cold) */
  coldColor?: number;
  /** Medium temperature color */
  warmColor?: number;
  /** Maximum temperature color (hot) */
  hotColor?: number;
  /** Base opacity of the overlay */
  baseOpacity?: number;
  /** Whether to show temperature labels */
  showLabels?: boolean;
  /** Update interval for smoothing (ms) */
  smoothingInterval?: number;
  /** Smoothing factor (0-1, higher = more smoothing) */
  smoothingFactor?: number;
  /** Height offset for overlay above geometry */
  heightOffset?: number;
  /** Resolution of heatmap grid */
  gridResolution?: number;
  /** Whether to use logarithmic scale for activity */
  useLogScale?: boolean;
}

const DEFAULT_CONFIG: Required<ThermalHeatmapConfig> = {
  coldColor: 0x0044ff,    // Blue
  warmColor: 0xffff00,    // Yellow
  hotColor: 0xff0000,     // Red
  baseOpacity: 0.6,
  showLabels: true,
  smoothingInterval: 100,
  smoothingFactor: 0.3,
  heightOffset: 0.5,
  gridResolution: 32,
  useLogScale: true,
};

/**
 * Color stop for gradient interpolation.
 */
interface ColorStop {
  position: number;
  color: THREE.Color;
}

/**
 * Thermal region visual representation.
 */
interface ThermalRegion {
  id: string;
  subsystem: ThermalSubsystem;
  mesh: THREE.Mesh;
  data: ThermalDataPoint;
  smoothedTemperature: number;
  label?: THREE.Sprite;
}

/**
 * Thermal heatmap overlay visualization.
 * Shows CPU hotspots based on switching activity.
 */
export class ThermalHeatmapOverlay {
  private config: Required<ThermalHeatmapConfig>;

  // Visual components
  private container: THREE.Group;
  private regions: Map<string, ThermalRegion> = new Map();

  // Color gradient
  private colorStops: ColorStop[] = [];

  // Shared materials
  private heatmapMaterial: THREE.ShaderMaterial | null = null;

  // State
  private visible: boolean = true;
  private time: number = 0;
  private lastSmoothingTime: number = 0;

  // Activity tracking
  private activityHistory: Map<string, number[]> = new Map();
  private historyLength: number = 60; // Keep 60 samples for averaging

  // Statistics
  private stats = {
    maxTemperature: 0,
    minTemperature: 1,
    averageTemperature: 0,
    totalPower: 0,
  };

  constructor(config: ThermalHeatmapConfig = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };

    this.container = new THREE.Group();
    this.container.name = 'ThermalHeatmapOverlay';

    this.initializeColorGradient();
    this.initializeMaterial();
  }

  /**
   * Initialize the color gradient for temperature mapping.
   */
  private initializeColorGradient(): void {
    this.colorStops = [
      { position: 0.0, color: new THREE.Color(this.config.coldColor) },
      { position: 0.5, color: new THREE.Color(this.config.warmColor) },
      { position: 1.0, color: new THREE.Color(this.config.hotColor) },
    ];
  }

  /**
   * Initialize the heatmap shader material.
   */
  private initializeMaterial(): void {
    this.heatmapMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTemperature: { value: 0.5 },
        uOpacity: { value: this.config.baseOpacity },
        uColdColor: { value: new THREE.Color(this.config.coldColor) },
        uWarmColor: { value: new THREE.Color(this.config.warmColor) },
        uHotColor: { value: new THREE.Color(this.config.hotColor) },
        uTime: { value: 0 },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vPosition;

        void main() {
          vUv = uv;
          vPosition = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTemperature;
        uniform float uOpacity;
        uniform vec3 uColdColor;
        uniform vec3 uWarmColor;
        uniform vec3 uHotColor;
        uniform float uTime;

        varying vec2 vUv;
        varying vec3 vPosition;

        vec3 getTemperatureColor(float t) {
          if (t < 0.5) {
            return mix(uColdColor, uWarmColor, t * 2.0);
          } else {
            return mix(uWarmColor, uHotColor, (t - 0.5) * 2.0);
          }
        }

        void main() {
          vec3 color = getTemperatureColor(uTemperature);

          // Add subtle pulsing for hot regions
          float pulse = 0.0;
          if (uTemperature > 0.7) {
            pulse = sin(uTime * 3.0) * 0.1 * (uTemperature - 0.7) / 0.3;
          }

          // Edge fade for smooth blending
          float edgeFade = smoothstep(0.0, 0.1, vUv.x) * smoothstep(1.0, 0.9, vUv.x) *
                          smoothstep(0.0, 0.1, vUv.y) * smoothstep(1.0, 0.9, vUv.y);

          float alpha = uOpacity * edgeFade * (1.0 + pulse);

          gl_FragColor = vec4(color, alpha);
        }
      `,
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
  }

  /**
   * Get the container group for adding to scene.
   */
  getContainer(): THREE.Group {
    return this.container;
  }

  /**
   * Add a thermal region to track.
   */
  addRegion(
    id: string,
    subsystem: ThermalSubsystem,
    position: THREE.Vector3,
    size: THREE.Vector3
  ): void {
    if (this.regions.has(id)) {
      return;
    }

    // Create geometry for this region
    const geometry = new THREE.PlaneGeometry(size.x, size.z);
    const material = this.heatmapMaterial!.clone();

    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.copy(position);
    mesh.position.y += this.config.heightOffset;
    mesh.rotation.x = -Math.PI / 2; // Face upward
    this.container.add(mesh);

    // Create data point
    const data: ThermalDataPoint = {
      id,
      position: position.clone(),
      size: size.clone(),
      temperature: 0,
      switchingActivity: 0,
      powerEstimate: 0,
    };

    // Create label if enabled
    let label: THREE.Sprite | undefined;
    if (this.config.showLabels) {
      label = this.createTemperatureLabel(id);
      label.position.copy(position);
      label.position.y += this.config.heightOffset + 1;
      this.container.add(label);
    }

    const region: ThermalRegion = {
      id,
      subsystem,
      mesh,
      data,
      smoothedTemperature: 0,
      label,
    };

    this.regions.set(id, region);

    // Initialize activity history
    this.activityHistory.set(id, []);
  }

  /**
   * Remove a thermal region.
   */
  removeRegion(id: string): void {
    const region = this.regions.get(id);
    if (!region) {
      return;
    }

    this.container.remove(region.mesh);
    region.mesh.geometry.dispose();
    (region.mesh.material as THREE.Material).dispose();

    if (region.label) {
      this.container.remove(region.label);
      (region.label.material as THREE.SpriteMaterial).map?.dispose();
      (region.label.material as THREE.SpriteMaterial).dispose();
    }

    this.regions.delete(id);
    this.activityHistory.delete(id);
  }

  /**
   * Create a temperature label sprite.
   */
  private createTemperatureLabel(text: string): THREE.Sprite {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d')!;
    canvas.width = 128;
    canvas.height = 64;

    context.fillStyle = '#ffffff';
    context.font = '24px monospace';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(text, 64, 32);

    const texture = new THREE.CanvasTexture(canvas);
    const material = new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
    });

    const sprite = new THREE.Sprite(material);
    sprite.scale.set(2, 1, 1);
    sprite.userData.canvas = canvas;
    sprite.userData.context = context;
    sprite.userData.texture = texture;

    return sprite;
  }

  /**
   * Update a temperature label with new value.
   */
  private updateTemperatureLabel(region: ThermalRegion): void {
    if (!region.label) {
      return;
    }

    const canvas = region.label.userData.canvas as HTMLCanvasElement;
    const context = region.label.userData.context as CanvasRenderingContext2D;
    const texture = region.label.userData.texture as THREE.CanvasTexture;

    // Clear canvas
    context.clearRect(0, 0, canvas.width, canvas.height);

    // Draw temperature
    const tempPercent = Math.round(region.smoothedTemperature * 100);
    const tempColor = this.getTemperatureColor(region.smoothedTemperature);

    context.fillStyle = `#${tempColor.getHexString()}`;
    context.font = 'bold 28px monospace';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(`${tempPercent}%`, 64, 32);

    texture.needsUpdate = true;
  }

  /**
   * Record switching activity for a region.
   */
  recordActivity(id: string, activity: number): void {
    const region = this.regions.get(id);
    if (!region) {
      return;
    }

    // Add to history
    const history = this.activityHistory.get(id)!;
    history.push(activity);
    if (history.length > this.historyLength) {
      history.shift();
    }

    // Update switching activity
    region.data.switchingActivity = activity;
  }

  /**
   * Update thermal data for a region.
   */
  updateRegion(id: string, data: Partial<ThermalDataPoint>): void {
    const region = this.regions.get(id);
    if (!region) {
      return;
    }

    Object.assign(region.data, data);
  }

  /**
   * Calculate temperature from switching activity.
   */
  private calculateTemperature(activity: number, history: number[]): number {
    if (history.length === 0) {
      return 0;
    }

    // Average activity over history
    const avgActivity = history.reduce((a, b) => a + b, 0) / history.length;

    // Normalize activity to temperature (0-1)
    // Using logarithmic scale if configured
    let temperature: number;
    if (this.config.useLogScale && avgActivity > 0) {
      // Log scale: more sensitive to low activity
      const logActivity = Math.log10(avgActivity + 1);
      const maxLogActivity = Math.log10(1000); // Assume max activity of 1000
      temperature = Math.min(1, logActivity / maxLogActivity);
    } else {
      // Linear scale
      const maxActivity = 1000;
      temperature = Math.min(1, avgActivity / maxActivity);
    }

    return temperature;
  }

  /**
   * Get color for a temperature value.
   */
  getTemperatureColor(temperature: number): THREE.Color {
    const color = new THREE.Color();
    const t = Math.max(0, Math.min(1, temperature));

    if (t < 0.5) {
      color.lerpColors(
        new THREE.Color(this.config.coldColor),
        new THREE.Color(this.config.warmColor),
        t * 2
      );
    } else {
      color.lerpColors(
        new THREE.Color(this.config.warmColor),
        new THREE.Color(this.config.hotColor),
        (t - 0.5) * 2
      );
    }

    return color;
  }

  /**
   * Update the thermal heatmap.
   * @param deltaTime Time since last update in seconds
   */
  update(deltaTime: number): void {
    if (!this.visible) {
      return;
    }

    this.time += deltaTime;
    const currentTime = this.time * 1000;

    // Check if we should update smoothing
    const shouldSmooth = currentTime - this.lastSmoothingTime >= this.config.smoothingInterval;
    if (shouldSmooth) {
      this.lastSmoothingTime = currentTime;
    }

    // Reset stats
    this.stats.maxTemperature = 0;
    this.stats.minTemperature = 1;
    let totalTemp = 0;
    let totalPower = 0;
    let regionCount = 0;

    for (const region of this.regions.values()) {
      const history = this.activityHistory.get(region.id) ?? [];

      // Calculate raw temperature
      const rawTemperature = this.calculateTemperature(
        region.data.switchingActivity,
        history
      );

      // Smooth temperature
      if (shouldSmooth) {
        region.smoothedTemperature = region.smoothedTemperature +
          (rawTemperature - region.smoothedTemperature) * this.config.smoothingFactor;
      }

      // Update mesh material
      const material = region.mesh.material as THREE.ShaderMaterial;
      material.uniforms['uTemperature']!.value = region.smoothedTemperature;
      material.uniforms['uTime']!.value = this.time;
      material.uniforms['uOpacity']!.value = this.config.baseOpacity;

      // Update label
      if (region.label && shouldSmooth) {
        this.updateTemperatureLabel(region);
      }

      // Estimate power (simplified model)
      region.data.powerEstimate = region.smoothedTemperature * 100; // mW
      region.data.temperature = region.smoothedTemperature;

      // Update stats
      this.stats.maxTemperature = Math.max(this.stats.maxTemperature, region.smoothedTemperature);
      this.stats.minTemperature = Math.min(this.stats.minTemperature, region.smoothedTemperature);
      totalTemp += region.smoothedTemperature;
      totalPower += region.data.powerEstimate;
      regionCount++;
    }

    // Finalize stats
    this.stats.averageTemperature = regionCount > 0 ? totalTemp / regionCount : 0;
    this.stats.totalPower = totalPower;
  }

  /**
   * Set visibility of the overlay.
   */
  setVisible(visible: boolean): void {
    this.visible = visible;
    this.container.visible = visible;
  }

  /**
   * Get visibility state.
   */
  isVisible(): boolean {
    return this.visible;
  }

  /**
   * Toggle visibility.
   */
  toggleVisible(): boolean {
    this.setVisible(!this.visible);
    return this.visible;
  }

  /**
   * Set overlay opacity.
   */
  setOpacity(opacity: number): void {
    this.config.baseOpacity = Math.max(0, Math.min(1, opacity));
  }

  /**
   * Get overlay opacity.
   */
  getOpacity(): number {
    return this.config.baseOpacity;
  }

  /**
   * Get thermal statistics.
   */
  getStats(): typeof this.stats {
    return { ...this.stats };
  }

  /**
   * Get all regions by subsystem.
   */
  getRegionsBySubsystem(subsystem: ThermalSubsystem): ThermalRegion[] {
    const result: ThermalRegion[] = [];
    for (const region of this.regions.values()) {
      if (region.subsystem === subsystem) {
        result.push(region);
      }
    }
    return result;
  }

  /**
   * Get hottest regions.
   */
  getHottestRegions(count: number = 5): ThermalDataPoint[] {
    const sorted = Array.from(this.regions.values())
      .map(r => r.data)
      .sort((a, b) => b.temperature - a.temperature);

    return sorted.slice(0, count);
  }

  /**
   * Get coldest regions.
   */
  getColdestRegions(count: number = 5): ThermalDataPoint[] {
    const sorted = Array.from(this.regions.values())
      .map(r => r.data)
      .sort((a, b) => a.temperature - b.temperature);

    return sorted.slice(0, count);
  }

  /**
   * Reset all thermal data.
   */
  reset(): void {
    for (const region of this.regions.values()) {
      region.data.temperature = 0;
      region.data.switchingActivity = 0;
      region.data.powerEstimate = 0;
      region.smoothedTemperature = 0;

      const material = region.mesh.material as THREE.ShaderMaterial;
      material.uniforms['uTemperature']!.value = 0;
    }

    for (const history of this.activityHistory.values()) {
      history.length = 0;
    }

    this.stats = {
      maxTemperature: 0,
      minTemperature: 1,
      averageTemperature: 0,
      totalPower: 0,
    };
  }

  /**
   * Update configuration.
   */
  updateConfig(config: Partial<ThermalHeatmapConfig>): void {
    this.config = { ...this.config, ...config };

    // Update color gradient if colors changed
    if (config.coldColor !== undefined || config.warmColor !== undefined || config.hotColor !== undefined) {
      this.initializeColorGradient();

      // Update all materials
      for (const region of this.regions.values()) {
        const material = region.mesh.material as THREE.ShaderMaterial;
        material.uniforms['uColdColor']!.value.setHex(this.config.coldColor);
        material.uniforms['uWarmColor']!.value.setHex(this.config.warmColor);
        material.uniforms['uHotColor']!.value.setHex(this.config.hotColor);
      }
    }
  }

  /**
   * Dispose of all resources.
   */
  dispose(): void {
    for (const id of this.regions.keys()) {
      this.removeRegion(id);
    }

    if (this.heatmapMaterial) {
      this.heatmapMaterial.dispose();
      this.heatmapMaterial = null;
    }
  }
}

/**
 * Singleton instance for global thermal heatmap overlay.
 */
let globalThermalOverlay: ThermalHeatmapOverlay | null = null;

/**
 * Get the global thermal heatmap overlay instance.
 */
export function getThermalHeatmapOverlay(): ThermalHeatmapOverlay {
  if (!globalThermalOverlay) {
    globalThermalOverlay = new ThermalHeatmapOverlay();
  }
  return globalThermalOverlay;
}

/**
 * Reset the global thermal heatmap overlay.
 */
export function resetThermalHeatmapOverlay(): void {
  if (globalThermalOverlay) {
    globalThermalOverlay.dispose();
    globalThermalOverlay = null;
  }
}
