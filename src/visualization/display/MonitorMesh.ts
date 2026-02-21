// ABOUTME: Three.js 3D monitor mesh for display visualization.
// ABOUTME: Renders framebuffer as dynamic texture on a CRT/LCD-style monitor model.

import * as THREE from 'three/webgpu';
import { Framebuffer } from '../../peripherals/display/Framebuffer';

/**
 * Monitor style options.
 */
export enum MonitorStyle {
  /** Classic CRT monitor with curved screen */
  CRT = 'crt',
  /** Flat LCD panel */
  LCD = 'lcd',
  /** Minimal frame (just screen) */
  MINIMAL = 'minimal',
}

/**
 * Monitor mesh configuration.
 */
export interface MonitorMeshConfig {
  /** Monitor style (default: LCD) */
  style?: MonitorStyle;
  /** Screen width in 3D units (default: 16) */
  screenWidth?: number;
  /** Screen height in 3D units (default: 12) */
  screenHeight?: number;
  /** Bezel thickness (default: 0.5) */
  bezelSize?: number;
  /** Monitor depth (default: 1) */
  depth?: number;
  /** Enable scanline effect (default: false) */
  scanlines?: boolean;
  /** Scanline intensity (0-1, default: 0.2) */
  scanlineIntensity?: number;
  /** Screen curvature for CRT (0-1, default: 0.1) */
  curvature?: number;
  /** Screen glow intensity (default: 0) */
  glowIntensity?: number;
  /** Frame color (default: dark gray) */
  frameColor?: number;
  /** Screen off color (default: very dark gray) */
  offColor?: number;
}

/**
 * 3D monitor mesh for display visualization.
 */
export class MonitorMesh {
  readonly group: THREE.Group;
  readonly screenMesh: THREE.Mesh;
  readonly frameMesh: THREE.Mesh | null;

  private screenTexture: THREE.DataTexture;
  private textureData: Uint8Array;
  private screenMaterial: THREE.MeshStandardMaterial;

  private config: Required<MonitorMeshConfig>;
  private screenWidth: number;
  private screenHeight: number;
  private pixelWidth: number = 640;
  private pixelHeight: number = 480;

  private scanlineOverlay: THREE.Mesh | null = null;
  private glowMesh: THREE.Mesh | null = null;

  constructor(config: MonitorMeshConfig = {}) {
    this.config = {
      style: config.style ?? MonitorStyle.LCD,
      screenWidth: config.screenWidth ?? 16,
      screenHeight: config.screenHeight ?? 12,
      bezelSize: config.bezelSize ?? 0.5,
      depth: config.depth ?? 1,
      scanlines: config.scanlines ?? false,
      scanlineIntensity: config.scanlineIntensity ?? 0.2,
      curvature: config.curvature ?? 0.1,
      glowIntensity: config.glowIntensity ?? 0,
      frameColor: config.frameColor ?? 0x222222,
      offColor: config.offColor ?? 0x0a0a0a,
    };

    this.screenWidth = this.config.screenWidth;
    this.screenHeight = this.config.screenHeight;

    this.group = new THREE.Group();
    this.group.name = 'MonitorMesh';

    // Create initial texture data
    this.textureData = new Uint8Array(this.pixelWidth * this.pixelHeight * 4);
    this.fillWithOffColor();

    // Create texture
    this.screenTexture = new THREE.DataTexture(
      this.textureData as unknown as BufferSource,
      this.pixelWidth,
      this.pixelHeight,
      THREE.RGBAFormat
    );
    this.screenTexture.minFilter = THREE.NearestFilter;
    this.screenTexture.magFilter = THREE.NearestFilter;
    this.screenTexture.needsUpdate = true;

    // Create screen material
    this.screenMaterial = new THREE.MeshStandardMaterial({
      map: this.screenTexture,
      emissive: new THREE.Color(0x111111),
      emissiveIntensity: 0.5,
      roughness: 0.1,
      metalness: 0,
    });

    // Create screen geometry based on style
    const screenGeometry = this.createScreenGeometry();
    this.screenMesh = new THREE.Mesh(screenGeometry, this.screenMaterial);
    this.screenMesh.name = 'Screen';
    this.group.add(this.screenMesh);

    // Create frame mesh
    this.frameMesh = this.createFrameMesh();
    if (this.frameMesh) {
      this.group.add(this.frameMesh);
    }

    // Add scanline overlay if enabled
    if (this.config.scanlines) {
      this.scanlineOverlay = this.createScanlineOverlay();
      if (this.scanlineOverlay) {
        this.group.add(this.scanlineOverlay);
      }
    }

    // Add glow effect if enabled
    if (this.config.glowIntensity > 0) {
      this.glowMesh = this.createGlowMesh();
      if (this.glowMesh) {
        this.group.add(this.glowMesh);
      }
    }
  }

  /**
   * Create screen geometry based on monitor style.
   */
  private createScreenGeometry(): THREE.BufferGeometry {
    if (this.config.style === MonitorStyle.CRT && this.config.curvature > 0) {
      return this.createCurvedScreenGeometry();
    }
    return new THREE.PlaneGeometry(this.screenWidth, this.screenHeight, 1, 1);
  }

  /**
   * Create curved screen geometry for CRT style.
   */
  private createCurvedScreenGeometry(): THREE.BufferGeometry {
    const segments = 32;
    const geometry = new THREE.PlaneGeometry(
      this.screenWidth,
      this.screenHeight,
      segments,
      segments
    );

    const positions = geometry.attributes.position;
    const curvature = this.config.curvature;

    for (let i = 0; i < positions!.count; i++) {
      const x = positions!.getX(i);
      const y = positions!.getY(i);

      // Apply spherical curvature
      const normalizedX = x / (this.screenWidth / 2);
      const normalizedY = y / (this.screenHeight / 2);
      const distanceFromCenter = Math.sqrt(normalizedX * normalizedX + normalizedY * normalizedY);
      const z = curvature * (1 - Math.cos(distanceFromCenter * Math.PI / 4));

      positions!.setZ(i, z);
    }

    geometry.computeVertexNormals();
    return geometry;
  }

  /**
   * Create frame mesh around the screen.
   */
  private createFrameMesh(): THREE.Mesh | null {
    if (this.config.style === MonitorStyle.MINIMAL) {
      return null;
    }

    const bezel = this.config.bezelSize;
    const depth = this.config.depth;

    // Create frame shape
    const outerWidth = this.screenWidth + bezel * 2;
    const outerHeight = this.screenHeight + bezel * 2;

    const frameMaterial = new THREE.MeshStandardMaterial({
      color: this.config.frameColor,
      roughness: 0.8,
      metalness: 0.2,
    });

    // Create outer box
    const outerGeometry = new THREE.BoxGeometry(outerWidth, outerHeight, depth);

    // Create frame mesh
    const frame = new THREE.Mesh(outerGeometry, frameMaterial);
    frame.position.z = -depth / 2;
    frame.name = 'Frame';

    return frame;
  }

  /**
   * Create scanline overlay mesh.
   */
  private createScanlineOverlay(): THREE.Mesh {
    // Create scanline texture
    const height = 256; // Repeat pattern
    const scanlineData = new Uint8Array(4 * height);

    for (let y = 0; y < height; y++) {
      const alpha = (y % 2 === 0) ? 0 : Math.floor(this.config.scanlineIntensity * 255);
      scanlineData[y * 4] = 0;
      scanlineData[y * 4 + 1] = 0;
      scanlineData[y * 4 + 2] = 0;
      scanlineData[y * 4 + 3] = alpha;
    }

    const scanlineTexture = new THREE.DataTexture(scanlineData, 1, height, THREE.RGBAFormat);
    scanlineTexture.wrapS = THREE.RepeatWrapping;
    scanlineTexture.wrapT = THREE.RepeatWrapping;
    scanlineTexture.repeat.set(1, this.pixelHeight / 2);
    scanlineTexture.needsUpdate = true;

    const scanlineMaterial = new THREE.MeshBasicMaterial({
      map: scanlineTexture,
      transparent: true,
      blending: THREE.MultiplyBlending,
      depthWrite: false,
    });

    const scanlineGeometry = new THREE.PlaneGeometry(this.screenWidth, this.screenHeight);
    const scanlineMesh = new THREE.Mesh(scanlineGeometry, scanlineMaterial);
    scanlineMesh.position.z = 0.01; // Slightly in front of screen
    scanlineMesh.name = 'ScanlineOverlay';

    return scanlineMesh;
  }

  /**
   * Create glow effect mesh.
   */
  private createGlowMesh(): THREE.Mesh {
    const glowGeometry = new THREE.PlaneGeometry(
      this.screenWidth * 1.1,
      this.screenHeight * 1.1
    );

    const glowMaterial = new THREE.MeshBasicMaterial({
      color: 0x4488ff,
      transparent: true,
      opacity: this.config.glowIntensity * 0.3,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    const glowMesh = new THREE.Mesh(glowGeometry, glowMaterial);
    glowMesh.position.z = -0.01; // Slightly behind screen
    glowMesh.name = 'ScreenGlow';

    return glowMesh;
  }

  /**
   * Fill texture data with off color.
   */
  private fillWithOffColor(): void {
    const color = new THREE.Color(this.config.offColor);
    const r = Math.floor(color.r * 255);
    const g = Math.floor(color.g * 255);
    const b = Math.floor(color.b * 255);

    for (let i = 0; i < this.textureData.length; i += 4) {
      this.textureData[i] = r;
      this.textureData[i + 1] = g;
      this.textureData[i + 2] = b;
      this.textureData[i + 3] = 255;
    }
  }

  /**
   * Update the screen with new framebuffer data.
   */
  updateFromFramebuffer(framebuffer: Framebuffer): void {
    // Check if we need to resize the texture
    if (framebuffer.width !== this.pixelWidth || framebuffer.height !== this.pixelHeight) {
      this.resizeTexture(framebuffer.width, framebuffer.height);
    }

    // Get ImageData from framebuffer
    const imageData = framebuffer.toImageData();

    // Copy to texture data
    this.textureData.set(imageData.data);
    this.screenTexture.needsUpdate = true;

    // Update emissive based on average brightness
    const avgBrightness = this.calculateAverageBrightness();
    this.screenMaterial.emissiveIntensity = 0.3 + avgBrightness * 0.7;
  }

  /**
   * Update the screen with raw ImageData.
   */
  updateFromImageData(imageData: ImageData): void {
    // Check if we need to resize the texture
    if (imageData.width !== this.pixelWidth || imageData.height !== this.pixelHeight) {
      this.resizeTexture(imageData.width, imageData.height);
    }

    // Copy to texture data
    this.textureData.set(imageData.data);
    this.screenTexture.needsUpdate = true;
  }

  /**
   * Resize the screen texture.
   */
  private resizeTexture(width: number, height: number): void {
    this.pixelWidth = width;
    this.pixelHeight = height;

    // Create new texture data
    this.textureData = new Uint8Array(width * height * 4);
    this.fillWithOffColor();

    // Recreate texture
    this.screenTexture.dispose();
    this.screenTexture = new THREE.DataTexture(
      this.textureData as unknown as BufferSource,
      width,
      height,
      THREE.RGBAFormat
    );
    this.screenTexture.minFilter = THREE.NearestFilter;
    this.screenTexture.magFilter = THREE.NearestFilter;
    this.screenTexture.needsUpdate = true;

    // Update material
    this.screenMaterial.map = this.screenTexture;
    this.screenMaterial.needsUpdate = true;

    // Update scanline overlay if present
    if (this.scanlineOverlay) {
      const material = this.scanlineOverlay.material as THREE.MeshBasicMaterial;
      if (material.map) {
        material.map.repeat.set(1, height / 2);
        material.map.needsUpdate = true;
      }
    }
  }

  /**
   * Calculate average brightness of the screen.
   */
  private calculateAverageBrightness(): number {
    // Sample every 16th pixel for performance
    let totalBrightness = 0;
    let sampleCount = 0;

    for (let i = 0; i < this.textureData.length; i += 64) { // Every 16 pixels
      const r = this.textureData[i]!;
      const g = this.textureData[i + 1]!;
      const b = this.textureData[i + 2]!;
      totalBrightness += (r + g + b) / 3;
      sampleCount++;
    }

    return sampleCount > 0 ? (totalBrightness / sampleCount) / 255 : 0;
  }

  /**
   * Turn the screen off (show off color).
   */
  turnOff(): void {
    this.fillWithOffColor();
    this.screenTexture.needsUpdate = true;
    this.screenMaterial.emissiveIntensity = 0.1;
  }

  /**
   * Set screen position.
   */
  setPosition(x: number, y: number, z: number): void {
    this.group.position.set(x, y, z);
  }

  /**
   * Set screen rotation.
   */
  setRotation(x: number, y: number, z: number): void {
    this.group.rotation.set(x, y, z);
  }

  /**
   * Set screen scale.
   */
  setScale(scale: number): void {
    this.group.scale.setScalar(scale);
  }

  /**
   * Enable/disable scanlines.
   */
  setScanlines(enabled: boolean): void {
    if (this.scanlineOverlay) {
      this.scanlineOverlay.visible = enabled;
    } else if (enabled) {
      this.scanlineOverlay = this.createScanlineOverlay();
      this.group.add(this.scanlineOverlay);
    }
  }

  /**
   * Set scanline intensity.
   */
  setScanlineIntensity(intensity: number): void {
    this.config.scanlineIntensity = Math.max(0, Math.min(1, intensity));
    if (this.scanlineOverlay) {
      // Recreate scanline overlay with new intensity
      this.group.remove(this.scanlineOverlay);
      this.scanlineOverlay = this.createScanlineOverlay();
      this.group.add(this.scanlineOverlay);
    }
  }

  /**
   * Get the Three.js group containing all monitor elements.
   */
  getObject3D(): THREE.Group {
    return this.group;
  }

  /**
   * Dispose of all resources.
   */
  dispose(): void {
    this.screenTexture.dispose();
    this.screenMaterial.dispose();
    this.screenMesh.geometry.dispose();

    if (this.frameMesh) {
      (this.frameMesh.material as THREE.Material).dispose();
      this.frameMesh.geometry.dispose();
    }

    if (this.scanlineOverlay) {
      const material = this.scanlineOverlay.material as THREE.MeshBasicMaterial;
      if (material.map) material.map.dispose();
      material.dispose();
      this.scanlineOverlay.geometry.dispose();
    }

    if (this.glowMesh) {
      (this.glowMesh.material as THREE.Material).dispose();
      this.glowMesh.geometry.dispose();
    }
  }
}

/**
 * Create a new monitor mesh.
 */
export function createMonitorMesh(config?: MonitorMeshConfig): MonitorMesh {
  return new MonitorMesh(config);
}
