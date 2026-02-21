// ABOUTME: Graphics mode display implementation for pixel-based rendering.
// ABOUTME: Supports multiple resolutions and pixel formats with optional primitives.

import { Framebuffer, PixelFormat, Color, createFramebuffer } from './Framebuffer';

/**
 * Standard graphics resolutions.
 */
export const RESOLUTIONS = {
  RES_320x200: { width: 320, height: 200 },
  RES_320x240: { width: 320, height: 240 },
  RES_640x400: { width: 640, height: 400 },
  RES_640x480: { width: 640, height: 480 },
  RES_800x600: { width: 800, height: 600 },
  RES_1024x768: { width: 1024, height: 768 },
} as const;

/**
 * Graphics mode configuration.
 */
export interface GraphicsModeConfig {
  width: number;
  height: number;
  format?: PixelFormat;
  palette?: Color[];
}

/**
 * Default 256-color palette (grayscale ramp + standard colors).
 */
function createDefaultPalette(): Color[] {
  const palette: Color[] = [];

  // First 16 colors: VGA standard
  const vgaColors: Color[] = [
    { r: 0, g: 0, b: 0, a: 255 },
    { r: 0, g: 0, b: 170, a: 255 },
    { r: 0, g: 170, b: 0, a: 255 },
    { r: 0, g: 170, b: 170, a: 255 },
    { r: 170, g: 0, b: 0, a: 255 },
    { r: 170, g: 0, b: 170, a: 255 },
    { r: 170, g: 85, b: 0, a: 255 },
    { r: 170, g: 170, b: 170, a: 255 },
    { r: 85, g: 85, b: 85, a: 255 },
    { r: 85, g: 85, b: 255, a: 255 },
    { r: 85, g: 255, b: 85, a: 255 },
    { r: 85, g: 255, b: 255, a: 255 },
    { r: 255, g: 85, b: 85, a: 255 },
    { r: 255, g: 85, b: 255, a: 255 },
    { r: 255, g: 255, b: 85, a: 255 },
    { r: 255, g: 255, b: 255, a: 255 },
  ];
  palette.push(...vgaColors);

  // Colors 16-231: 6x6x6 RGB color cube
  for (let r = 0; r < 6; r++) {
    for (let g = 0; g < 6; g++) {
      for (let b = 0; b < 6; b++) {
        palette.push({
          r: r > 0 ? r * 40 + 55 : 0,
          g: g > 0 ? g * 40 + 55 : 0,
          b: b > 0 ? b * 40 + 55 : 0,
          a: 255,
        });
      }
    }
  }

  // Colors 232-255: Grayscale ramp
  for (let i = 0; i < 24; i++) {
    const gray = i * 10 + 8;
    palette.push({ r: gray, g: gray, b: gray, a: 255 });
  }

  return palette;
}

/**
 * Graphics mode display.
 * Provides pixel-based graphics with multiple format support.
 */
export class GraphicsMode {
  readonly width: number;
  readonly height: number;
  readonly format: PixelFormat;
  readonly palette: Color[];

  private framebuffer: Framebuffer;

  constructor(config: GraphicsModeConfig) {
    this.width = config.width;
    this.height = config.height;
    this.format = config.format ?? PixelFormat.RGBA8888;
    this.palette = config.palette ?? createDefaultPalette();

    this.framebuffer = createFramebuffer(this.width, this.height, this.format);
  }

  /**
   * Clear the screen with a color.
   */
  clear(color: Color = { r: 0, g: 0, b: 0, a: 255 }): void {
    this.framebuffer.clear(color);
  }

  /**
   * Clear with palette index (for indexed modes).
   */
  clearIndex(index: number): void {
    const color = this.palette[index & 0xFF] ?? { r: 0, g: 0, b: 0, a: 255 };
    this.framebuffer.clear(color);
  }

  /**
   * Get pixel at coordinates.
   */
  getPixel(x: number, y: number): Color {
    return this.framebuffer.getPixel(x, y);
  }

  /**
   * Set pixel at coordinates.
   */
  setPixel(x: number, y: number, color: Color): void {
    this.framebuffer.setPixel(x, y, color);
  }

  /**
   * Set pixel using palette index.
   */
  setPixelIndex(x: number, y: number, index: number): void {
    const color = this.palette[index & 0xFF] ?? { r: 0, g: 0, b: 0, a: 255 };
    this.framebuffer.setPixel(x, y, color);
  }

  /**
   * Read raw byte from framebuffer.
   */
  readByte(offset: number): number {
    return this.framebuffer.readByte(offset);
  }

  /**
   * Write raw byte to framebuffer.
   */
  writeByte(offset: number, value: number): void {
    this.framebuffer.writeByte(offset, value);
  }

  /**
   * Read 16-bit value from framebuffer.
   */
  read16(offset: number): number {
    return this.framebuffer.read16(offset);
  }

  /**
   * Write 16-bit value to framebuffer.
   */
  write16(offset: number, value: number): void {
    this.framebuffer.write16(offset, value);
  }

  /**
   * Read 32-bit value from framebuffer.
   */
  read32(offset: number): number {
    return this.framebuffer.read32(offset);
  }

  /**
   * Write 32-bit value to framebuffer.
   */
  write32(offset: number, value: number): void {
    this.framebuffer.write32(offset, value);
  }

  /**
   * Get the raw framebuffer data.
   */
  getData(): Uint8Array {
    return this.framebuffer.data;
  }

  /**
   * Get framebuffer size in bytes.
   */
  getSize(): number {
    return this.framebuffer.size;
  }

  /**
   * Copy data into framebuffer.
   */
  copyFrom(srcData: Uint8Array, dstOffset: number = 0): void {
    this.framebuffer.copyFrom(srcData, dstOffset);
  }

  /**
   * Set a palette color.
   */
  setPaletteColor(index: number, color: Color): void {
    if (index >= 0 && index < this.palette.length) {
      this.palette[index] = { ...color };
    }
  }

  /**
   * Get a palette color.
   */
  getPaletteColor(index: number): Color {
    return this.palette[index & 0xFF] ?? { r: 0, g: 0, b: 0, a: 255 };
  }

  /**
   * Draw a horizontal line.
   */
  hLine(x: number, y: number, width: number, color: Color): void {
    this.framebuffer.hLine(x, y, width, color);
  }

  /**
   * Draw a vertical line.
   */
  vLine(x: number, y: number, height: number, color: Color): void {
    this.framebuffer.vLine(x, y, height, color);
  }

  /**
   * Draw a line.
   */
  drawLine(x0: number, y0: number, x1: number, y1: number, color: Color): void {
    this.framebuffer.drawLine(x0, y0, x1, y1, color);
  }

  /**
   * Draw a rectangle outline.
   */
  drawRect(x: number, y: number, width: number, height: number, color: Color): void {
    this.framebuffer.drawRect(x, y, width, height, color);
  }

  /**
   * Fill a rectangle.
   */
  fillRect(x: number, y: number, width: number, height: number, color: Color): void {
    this.framebuffer.fillRect(x, y, width, height, color);
  }

  /**
   * Draw a circle outline (Bresenham's algorithm).
   */
  drawCircle(cx: number, cy: number, radius: number, color: Color): void {
    let x = 0;
    let y = radius;
    let d = 3 - 2 * radius;

    while (y >= x) {
      // Draw 8 octants
      this.setPixel(cx + x, cy + y, color);
      this.setPixel(cx - x, cy + y, color);
      this.setPixel(cx + x, cy - y, color);
      this.setPixel(cx - x, cy - y, color);
      this.setPixel(cx + y, cy + x, color);
      this.setPixel(cx - y, cy + x, color);
      this.setPixel(cx + y, cy - x, color);
      this.setPixel(cx - y, cy - x, color);

      if (d < 0) {
        d = d + 4 * x + 6;
      } else {
        d = d + 4 * (x - y) + 10;
        y--;
      }
      x++;
    }
  }

  /**
   * Fill a circle.
   */
  fillCircle(cx: number, cy: number, radius: number, color: Color): void {
    let x = 0;
    let y = radius;
    let d = 3 - 2 * radius;

    while (y >= x) {
      // Draw horizontal lines for each y level
      this.hLine(cx - x, cy + y, 2 * x + 1, color);
      this.hLine(cx - x, cy - y, 2 * x + 1, color);
      this.hLine(cx - y, cy + x, 2 * y + 1, color);
      this.hLine(cx - y, cy - x, 2 * y + 1, color);

      if (d < 0) {
        d = d + 4 * x + 6;
      } else {
        d = d + 4 * (x - y) + 10;
        y--;
      }
      x++;
    }
  }

  /**
   * Draw a triangle outline.
   */
  drawTriangle(
    x0: number, y0: number,
    x1: number, y1: number,
    x2: number, y2: number,
    color: Color
  ): void {
    this.drawLine(x0, y0, x1, y1, color);
    this.drawLine(x1, y1, x2, y2, color);
    this.drawLine(x2, y2, x0, y0, color);
  }

  /**
   * Fill a triangle (scanline algorithm).
   */
  fillTriangle(
    x0: number, y0: number,
    x1: number, y1: number,
    x2: number, y2: number,
    color: Color
  ): void {
    // Sort vertices by y coordinate
    let a = { x: x0, y: y0 };
    let b = { x: x1, y: y1 };
    let c = { x: x2, y: y2 };

    if (a.y > b.y) [a, b] = [b, a];
    if (a.y > c.y) [a, c] = [c, a];
    if (b.y > c.y) [b, c] = [c, b];

    // Calculate slopes
    const dx1 = c.x - a.x;
    const dy1 = c.y - a.y;
    const dx2 = b.x - a.x;
    const dy2 = b.y - a.y;
    const dx3 = c.x - b.x;
    const dy3 = c.y - b.y;

    // Draw top half
    if (dy2 > 0) {
      for (let y = a.y; y <= b.y; y++) {
        const t1 = dy1 > 0 ? (y - a.y) / dy1 : 0;
        const t2 = (y - a.y) / dy2;
        let sx = Math.round(a.x + dx1 * t1);
        let ex = Math.round(a.x + dx2 * t2);
        if (sx > ex) [sx, ex] = [ex, sx];
        this.hLine(sx, y, ex - sx + 1, color);
      }
    }

    // Draw bottom half
    if (dy3 > 0) {
      for (let y = b.y; y <= c.y; y++) {
        const t1 = dy1 > 0 ? (y - a.y) / dy1 : 0;
        const t3 = (y - b.y) / dy3;
        let sx = Math.round(a.x + dx1 * t1);
        let ex = Math.round(b.x + dx3 * t3);
        if (sx > ex) [sx, ex] = [ex, sx];
        this.hLine(sx, y, ex - sx + 1, color);
      }
    }
  }

  /**
   * Blit (copy) a source buffer to the framebuffer.
   */
  blit(
    srcData: Uint8Array,
    srcWidth: number,
    srcHeight: number,
    dstX: number,
    dstY: number,
    srcFormat: PixelFormat = PixelFormat.RGBA8888
  ): void {
    // For simplicity, assume RGBA8888 source format
    if (srcFormat !== PixelFormat.RGBA8888) {
      console.warn('blit: only RGBA8888 source format is currently supported');
      return;
    }

    for (let sy = 0; sy < srcHeight; sy++) {
      const dy = dstY + sy;
      if (dy < 0 || dy >= this.height) continue;

      for (let sx = 0; sx < srcWidth; sx++) {
        const dx = dstX + sx;
        if (dx < 0 || dx >= this.width) continue;

        const srcOffset = (sy * srcWidth + sx) * 4;
        const color: Color = {
          r: srcData[srcOffset]!,
          g: srcData[srcOffset + 1]!,
          b: srcData[srcOffset + 2]!,
          a: srcData[srcOffset + 3]!,
        };

        // Alpha blending
        if (color.a === 255) {
          this.setPixel(dx, dy, color);
        } else if (color.a > 0) {
          const dst = this.getPixel(dx, dy);
          const alpha = color.a / 255;
          const invAlpha = 1 - alpha;
          this.setPixel(dx, dy, {
            r: Math.round(color.r * alpha + dst.r * invAlpha),
            g: Math.round(color.g * alpha + dst.g * invAlpha),
            b: Math.round(color.b * alpha + dst.b * invAlpha),
            a: 255,
          });
        }
      }
    }
  }

  /**
   * Get the underlying framebuffer.
   */
  getFramebuffer(): Framebuffer {
    return this.framebuffer;
  }

  /**
   * Mark framebuffer as dirty.
   */
  markDirty(): void {
    this.framebuffer.markDirty();
  }

  /**
   * Export to ImageData for canvas rendering.
   */
  toImageData(): ImageData {
    return this.framebuffer.toImageData();
  }
}

/**
 * Create a new graphics mode display.
 */
export function createGraphicsMode(config: GraphicsModeConfig): GraphicsMode {
  return new GraphicsMode(config);
}

/**
 * Create a graphics mode with a standard resolution.
 */
export function createStandardGraphicsMode(
  resolution: keyof typeof RESOLUTIONS,
  format: PixelFormat = PixelFormat.RGBA8888
): GraphicsMode {
  const { width, height } = RESOLUTIONS[resolution];
  return new GraphicsMode({ width, height, format });
}
