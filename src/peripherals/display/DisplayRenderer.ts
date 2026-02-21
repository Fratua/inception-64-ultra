// ABOUTME: Canvas 2D rendering for display output.
// ABOUTME: Handles scaling with nearest-neighbor interpolation and aspect ratio preservation.

import { Framebuffer } from './Framebuffer';

/**
 * Scaling mode for display output.
 */
export enum ScalingMode {
  /** Stretch to fill container (may distort) */
  STRETCH = 'stretch',
  /** Preserve aspect ratio, fit within container */
  FIT = 'fit',
  /** Preserve aspect ratio, fill container (may crop) */
  FILL = 'fill',
  /** Integer scaling only (pixel-perfect) */
  INTEGER = 'integer',
}

/**
 * Filter mode for scaling.
 */
export enum FilterMode {
  /** Nearest-neighbor (crisp pixels) */
  NEAREST = 'nearest',
  /** Bilinear interpolation (smooth) */
  LINEAR = 'linear',
}

/**
 * Display renderer configuration.
 */
export interface DisplayRendererConfig {
  /** Scaling mode (default: FIT) */
  scalingMode?: ScalingMode;
  /** Filter mode (default: NEAREST) */
  filterMode?: FilterMode;
  /** Background color for letterboxing (default: black) */
  backgroundColor?: string;
  /** Target container element (optional, for auto-resize) */
  container?: HTMLElement | null;
}

/**
 * Display renderer for canvas 2D output.
 */
export class DisplayRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private offscreen: HTMLCanvasElement;
  private offscreenCtx: CanvasRenderingContext2D;

  private config: {
    scalingMode: ScalingMode;
    filterMode: FilterMode;
    backgroundColor: string;
    container: HTMLElement | null;
  };
  private sourceWidth: number = 0;
  private sourceHeight: number = 0;
  private destRect: { x: number; y: number; width: number; height: number } = {
    x: 0,
    y: 0,
    width: 0,
    height: 0,
  };

  private resizeObserver: ResizeObserver | null = null;

  constructor(canvas: HTMLCanvasElement, config: DisplayRendererConfig = {}) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Failed to get 2D context from canvas');
    }
    this.ctx = ctx;

    this.config = {
      scalingMode: config.scalingMode ?? ScalingMode.FIT,
      filterMode: config.filterMode ?? FilterMode.NEAREST,
      backgroundColor: config.backgroundColor ?? '#000000',
      container: config.container ?? null,
    };

    // Create offscreen canvas for intermediate rendering
    this.offscreen = document.createElement('canvas');
    const offscreenCtx = this.offscreen.getContext('2d');
    if (!offscreenCtx) {
      throw new Error('Failed to get 2D context for offscreen canvas');
    }
    this.offscreenCtx = offscreenCtx;

    // Apply filter mode
    this.applyFilterMode();

    // Set up resize observer if container provided
    if (this.config.container) {
      this.resizeObserver = new ResizeObserver(() => this.handleResize());
      this.resizeObserver.observe(this.config.container);
      this.handleResize();
    }
  }

  /**
   * Apply the current filter mode to the canvas context.
   */
  private applyFilterMode(): void {
    const smooth = this.config.filterMode === FilterMode.LINEAR;
    this.ctx.imageSmoothingEnabled = smooth;
    this.offscreenCtx.imageSmoothingEnabled = false; // Always nearest for offscreen
  }

  /**
   * Handle container resize.
   */
  private handleResize(): void {
    if (!this.config.container) return;

    const rect = this.config.container.getBoundingClientRect();
    this.canvas.width = rect.width;
    this.canvas.height = rect.height;

    // Recalculate destination rectangle
    this.calculateDestRect();

    // Reapply filter mode (lost on resize)
    this.applyFilterMode();
  }

  /**
   * Set the source dimensions.
   */
  setSourceDimensions(width: number, height: number): void {
    this.sourceWidth = width;
    this.sourceHeight = height;
    this.offscreen.width = width;
    this.offscreen.height = height;
    this.calculateDestRect();
  }

  /**
   * Calculate the destination rectangle based on scaling mode.
   */
  private calculateDestRect(): void {
    if (this.sourceWidth === 0 || this.sourceHeight === 0) {
      this.destRect = { x: 0, y: 0, width: 0, height: 0 };
      return;
    }

    const canvasWidth = this.canvas.width;
    const canvasHeight = this.canvas.height;
    const sourceAspect = this.sourceWidth / this.sourceHeight;
    const canvasAspect = canvasWidth / canvasHeight;

    let destWidth: number;
    let destHeight: number;

    switch (this.config.scalingMode) {
      case ScalingMode.STRETCH:
        destWidth = canvasWidth;
        destHeight = canvasHeight;
        break;

      case ScalingMode.FIT:
        if (sourceAspect > canvasAspect) {
          destWidth = canvasWidth;
          destHeight = canvasWidth / sourceAspect;
        } else {
          destHeight = canvasHeight;
          destWidth = canvasHeight * sourceAspect;
        }
        break;

      case ScalingMode.FILL:
        if (sourceAspect > canvasAspect) {
          destHeight = canvasHeight;
          destWidth = canvasHeight * sourceAspect;
        } else {
          destWidth = canvasWidth;
          destHeight = canvasWidth / sourceAspect;
        }
        break;

      case ScalingMode.INTEGER: {
        const scaleX = Math.floor(canvasWidth / this.sourceWidth);
        const scaleY = Math.floor(canvasHeight / this.sourceHeight);
        const scale = Math.max(1, Math.min(scaleX, scaleY));
        destWidth = this.sourceWidth * scale;
        destHeight = this.sourceHeight * scale;
        break;
      }
    }

    // Center in canvas
    const destX = (canvasWidth - destWidth) / 2;
    const destY = (canvasHeight - destHeight) / 2;

    this.destRect = {
      x: Math.floor(destX),
      y: Math.floor(destY),
      width: Math.floor(destWidth),
      height: Math.floor(destHeight),
    };
  }

  /**
   * Set scaling mode.
   */
  setScalingMode(mode: ScalingMode): void {
    this.config.scalingMode = mode;
    this.calculateDestRect();
  }

  /**
   * Set filter mode.
   */
  setFilterMode(mode: FilterMode): void {
    this.config.filterMode = mode;
    this.applyFilterMode();
  }

  /**
   * Render a framebuffer to the canvas.
   */
  render(framebuffer: Framebuffer): void {
    // Update source dimensions if changed
    if (framebuffer.width !== this.sourceWidth || framebuffer.height !== this.sourceHeight) {
      this.setSourceDimensions(framebuffer.width, framebuffer.height);
    }

    // Get ImageData from framebuffer
    const imageData = framebuffer.toImageData();

    // Draw to offscreen canvas
    this.offscreenCtx.putImageData(imageData, 0, 0);

    // Clear canvas with background color
    this.ctx.fillStyle = this.config.backgroundColor;
    this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    // Draw scaled image to main canvas
    this.ctx.drawImage(
      this.offscreen,
      0, 0, this.sourceWidth, this.sourceHeight,
      this.destRect.x, this.destRect.y, this.destRect.width, this.destRect.height
    );
  }

  /**
   * Render an ImageData directly.
   */
  renderImageData(imageData: ImageData): void {
    // Update source dimensions if changed
    if (imageData.width !== this.sourceWidth || imageData.height !== this.sourceHeight) {
      this.setSourceDimensions(imageData.width, imageData.height);
    }

    // Draw to offscreen canvas
    this.offscreenCtx.putImageData(imageData, 0, 0);

    // Clear canvas with background color
    this.ctx.fillStyle = this.config.backgroundColor;
    this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    // Draw scaled image to main canvas
    this.ctx.drawImage(
      this.offscreen,
      0, 0, this.sourceWidth, this.sourceHeight,
      this.destRect.x, this.destRect.y, this.destRect.width, this.destRect.height
    );
  }

  /**
   * Clear the canvas.
   */
  clear(): void {
    this.ctx.fillStyle = this.config.backgroundColor;
    this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
  }

  /**
   * Get the canvas element.
   */
  getCanvas(): HTMLCanvasElement {
    return this.canvas;
  }

  /**
   * Get the current destination rectangle.
   */
  getDestRect(): { x: number; y: number; width: number; height: number } {
    return { ...this.destRect };
  }

  /**
   * Convert canvas coordinates to source coordinates.
   */
  canvasToSource(canvasX: number, canvasY: number): { x: number; y: number } | null {
    if (this.destRect.width === 0 || this.destRect.height === 0) {
      return null;
    }

    const relX = canvasX - this.destRect.x;
    const relY = canvasY - this.destRect.y;

    if (relX < 0 || relX >= this.destRect.width || relY < 0 || relY >= this.destRect.height) {
      return null; // Outside display area
    }

    const sourceX = Math.floor((relX / this.destRect.width) * this.sourceWidth);
    const sourceY = Math.floor((relY / this.destRect.height) * this.sourceHeight);

    return { x: sourceX, y: sourceY };
  }

  /**
   * Convert source coordinates to canvas coordinates.
   */
  sourceToCanvas(sourceX: number, sourceY: number): { x: number; y: number } {
    const canvasX = this.destRect.x + (sourceX / this.sourceWidth) * this.destRect.width;
    const canvasY = this.destRect.y + (sourceY / this.sourceHeight) * this.destRect.height;
    return { x: canvasX, y: canvasY };
  }

  /**
   * Get the current scaling factor.
   */
  getScale(): { x: number; y: number } {
    if (this.sourceWidth === 0 || this.sourceHeight === 0) {
      return { x: 1, y: 1 };
    }
    return {
      x: this.destRect.width / this.sourceWidth,
      y: this.destRect.height / this.sourceHeight,
    };
  }

  /**
   * Dispose of resources.
   */
  dispose(): void {
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
  }
}

/**
 * Create a new display renderer.
 */
export function createDisplayRenderer(
  canvas: HTMLCanvasElement,
  config?: DisplayRendererConfig
): DisplayRenderer {
  return new DisplayRenderer(canvas, config);
}

/**
 * Create a display renderer with a new canvas in a container.
 */
export function createDisplayRendererInContainer(
  container: HTMLElement,
  config?: DisplayRendererConfig
): DisplayRenderer {
  const canvas = document.createElement('canvas');
  canvas.style.display = 'block';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  container.appendChild(canvas);

  return new DisplayRenderer(canvas, {
    ...config,
    container,
  });
}
