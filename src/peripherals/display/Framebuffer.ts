// ABOUTME: Framebuffer memory management for display subsystem.
// ABOUTME: Provides pixel operations, format conversion, and ImageData export.

/**
 * Supported pixel formats for the framebuffer.
 */
export enum PixelFormat {
  /** 1-bit monochrome (8 pixels per byte) */
  MONO1 = 0,
  /** 8-bit grayscale */
  GRAY8 = 1,
  /** 16-bit RGB (5-6-5 layout) */
  RGB565 = 2,
  /** 24-bit RGB */
  RGB888 = 3,
  /** 32-bit RGBA */
  RGBA8888 = 4,
}

/**
 * Get bytes per pixel for a format (or fraction for MONO1).
 */
export function getBytesPerPixel(format: PixelFormat): number {
  switch (format) {
    case PixelFormat.MONO1:
      return 0.125; // 1/8
    case PixelFormat.GRAY8:
      return 1;
    case PixelFormat.RGB565:
      return 2;
    case PixelFormat.RGB888:
      return 3;
    case PixelFormat.RGBA8888:
      return 4;
  }
}

/**
 * RGBA color representation.
 */
export interface Color {
  r: number; // 0-255
  g: number; // 0-255
  b: number; // 0-255
  a: number; // 0-255
}

/**
 * Framebuffer configuration.
 */
export interface FramebufferConfig {
  width: number;
  height: number;
  format: PixelFormat;
}

/**
 * Framebuffer for display rendering.
 * Stores pixel data and provides operations for reading, writing, and converting.
 */
export class Framebuffer {
  readonly width: number;
  readonly height: number;
  readonly format: PixelFormat;
  readonly data: Uint8Array;
  readonly bytesPerRow: number;

  private dirty: boolean = true;
  private cachedImageData: ImageData | null = null;

  constructor(config: FramebufferConfig) {
    this.width = config.width;
    this.height = config.height;
    this.format = config.format;

    // Calculate bytes per row (with proper handling for MONO1)
    const bpp = getBytesPerPixel(this.format);
    if (this.format === PixelFormat.MONO1) {
      this.bytesPerRow = Math.ceil(this.width / 8);
    } else {
      this.bytesPerRow = this.width * bpp;
    }

    // Allocate buffer
    this.data = new Uint8Array(this.bytesPerRow * this.height);
  }

  /**
   * Get the total size in bytes.
   */
  get size(): number {
    return this.data.length;
  }

  /**
   * Mark the framebuffer as modified (invalidates cache).
   */
  markDirty(): void {
    this.dirty = true;
    this.cachedImageData = null;
  }

  /**
   * Check if the framebuffer has been modified since last export.
   */
  isDirty(): boolean {
    return this.dirty;
  }

  /**
   * Clear the framebuffer with a solid color.
   */
  clear(color: Color = { r: 0, g: 0, b: 0, a: 255 }): void {
    switch (this.format) {
      case PixelFormat.MONO1: {
        // For monochrome, use brightness threshold
        const brightness = (color.r + color.g + color.b) / 3;
        const fillByte = brightness > 127 ? 0xFF : 0x00;
        this.data.fill(fillByte);
        break;
      }
      case PixelFormat.GRAY8: {
        const gray = Math.round((color.r * 0.299 + color.g * 0.587 + color.b * 0.114));
        this.data.fill(gray);
        break;
      }
      case PixelFormat.RGB565: {
        const rgb565 = this.colorToRGB565(color);
        const view = new DataView(this.data.buffer, this.data.byteOffset, this.data.byteLength);
        for (let i = 0; i < this.data.length; i += 2) {
          view.setUint16(i, rgb565, true); // little-endian
        }
        break;
      }
      case PixelFormat.RGB888: {
        for (let i = 0; i < this.data.length; i += 3) {
          this.data[i] = color.r;
          this.data[i + 1] = color.g;
          this.data[i + 2] = color.b;
        }
        break;
      }
      case PixelFormat.RGBA8888: {
        const view = new DataView(this.data.buffer, this.data.byteOffset, this.data.byteLength);
        const rgba = (color.r) | (color.g << 8) | (color.b << 16) | (color.a << 24);
        for (let i = 0; i < this.data.length; i += 4) {
          view.setUint32(i, rgba, true);
        }
        break;
      }
    }
    this.markDirty();
  }

  /**
   * Get pixel color at coordinates.
   */
  getPixel(x: number, y: number): Color {
    if (x < 0 || x >= this.width || y < 0 || y >= this.height) {
      return { r: 0, g: 0, b: 0, a: 0 };
    }

    switch (this.format) {
      case PixelFormat.MONO1: {
        const byteIndex = y * this.bytesPerRow + Math.floor(x / 8);
        const bitIndex = 7 - (x % 8); // MSB is leftmost
        const value = (this.data[byteIndex]! >> bitIndex) & 1;
        const gray = value ? 255 : 0;
        return { r: gray, g: gray, b: gray, a: 255 };
      }
      case PixelFormat.GRAY8: {
        const offset = y * this.bytesPerRow + x;
        const gray = this.data[offset]!;
        return { r: gray, g: gray, b: gray, a: 255 };
      }
      case PixelFormat.RGB565: {
        const offset = y * this.bytesPerRow + x * 2;
        const view = new DataView(this.data.buffer, this.data.byteOffset + offset, 2);
        const rgb565 = view.getUint16(0, true);
        return this.rgb565ToColor(rgb565);
      }
      case PixelFormat.RGB888: {
        const offset = y * this.bytesPerRow + x * 3;
        return {
          r: this.data[offset]!,
          g: this.data[offset + 1]!,
          b: this.data[offset + 2]!,
          a: 255,
        };
      }
      case PixelFormat.RGBA8888: {
        const offset = y * this.bytesPerRow + x * 4;
        return {
          r: this.data[offset]!,
          g: this.data[offset + 1]!,
          b: this.data[offset + 2]!,
          a: this.data[offset + 3]!,
        };
      }
    }
  }

  /**
   * Set pixel color at coordinates.
   */
  setPixel(x: number, y: number, color: Color): void {
    if (x < 0 || x >= this.width || y < 0 || y >= this.height) {
      return;
    }

    switch (this.format) {
      case PixelFormat.MONO1: {
        const byteIndex = y * this.bytesPerRow + Math.floor(x / 8);
        const bitIndex = 7 - (x % 8);
        const brightness = (color.r + color.g + color.b) / 3;
        const currentByte = this.data[byteIndex] ?? 0;
        if (brightness > 127) {
          this.data[byteIndex] = currentByte | (1 << bitIndex);
        } else {
          this.data[byteIndex] = currentByte & ~(1 << bitIndex);
        }
        break;
      }
      case PixelFormat.GRAY8: {
        const offset = y * this.bytesPerRow + x;
        this.data[offset] = Math.round(color.r * 0.299 + color.g * 0.587 + color.b * 0.114);
        break;
      }
      case PixelFormat.RGB565: {
        const offset = y * this.bytesPerRow + x * 2;
        const rgb565 = this.colorToRGB565(color);
        const view = new DataView(this.data.buffer, this.data.byteOffset + offset, 2);
        view.setUint16(0, rgb565, true);
        break;
      }
      case PixelFormat.RGB888: {
        const offset = y * this.bytesPerRow + x * 3;
        this.data[offset] = color.r;
        this.data[offset + 1] = color.g;
        this.data[offset + 2] = color.b;
        break;
      }
      case PixelFormat.RGBA8888: {
        const offset = y * this.bytesPerRow + x * 4;
        this.data[offset] = color.r;
        this.data[offset + 1] = color.g;
        this.data[offset + 2] = color.b;
        this.data[offset + 3] = color.a;
        break;
      }
    }
    this.markDirty();
  }

  /**
   * Read raw byte at offset.
   */
  readByte(offset: number): number {
    if (offset < 0 || offset >= this.data.length) {
      return 0;
    }
    return this.data[offset]!;
  }

  /**
   * Write raw byte at offset.
   */
  writeByte(offset: number, value: number): void {
    if (offset >= 0 && offset < this.data.length) {
      this.data[offset] = value & 0xFF;
      this.markDirty();
    }
  }

  /**
   * Read 16-bit value at offset (little-endian).
   */
  read16(offset: number): number {
    if (offset < 0 || offset + 1 >= this.data.length) {
      return 0;
    }
    return this.data[offset]! | (this.data[offset + 1]! << 8);
  }

  /**
   * Write 16-bit value at offset (little-endian).
   */
  write16(offset: number, value: number): void {
    if (offset >= 0 && offset + 1 < this.data.length) {
      this.data[offset] = value & 0xFF;
      this.data[offset + 1] = (value >> 8) & 0xFF;
      this.markDirty();
    }
  }

  /**
   * Read 32-bit value at offset (little-endian).
   */
  read32(offset: number): number {
    if (offset < 0 || offset + 3 >= this.data.length) {
      return 0;
    }
    return (
      this.data[offset]! |
      (this.data[offset + 1]! << 8) |
      (this.data[offset + 2]! << 16) |
      (this.data[offset + 3]! << 24)
    ) >>> 0;
  }

  /**
   * Write 32-bit value at offset (little-endian).
   */
  write32(offset: number, value: number): void {
    if (offset >= 0 && offset + 3 < this.data.length) {
      this.data[offset] = value & 0xFF;
      this.data[offset + 1] = (value >> 8) & 0xFF;
      this.data[offset + 2] = (value >> 16) & 0xFF;
      this.data[offset + 3] = (value >> 24) & 0xFF;
      this.markDirty();
    }
  }

  /**
   * Copy bytes into framebuffer.
   */
  copyFrom(srcData: Uint8Array, dstOffset: number = 0): void {
    const copyLen = Math.min(srcData.length, this.data.length - dstOffset);
    if (copyLen > 0) {
      this.data.set(srcData.subarray(0, copyLen), dstOffset);
      this.markDirty();
    }
  }

  /**
   * Export framebuffer to ImageData for canvas rendering.
   */
  toImageData(): ImageData {
    if (!this.dirty && this.cachedImageData) {
      return this.cachedImageData;
    }

    const imageData = new ImageData(this.width, this.height);
    const dst = imageData.data;

    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const color = this.getPixel(x, y);
        const dstOffset = (y * this.width + x) * 4;
        dst[dstOffset] = color.r;
        dst[dstOffset + 1] = color.g;
        dst[dstOffset + 2] = color.b;
        dst[dstOffset + 3] = color.a;
      }
    }

    this.cachedImageData = imageData;
    this.dirty = false;
    return imageData;
  }

  /**
   * Convert Color to RGB565.
   */
  private colorToRGB565(color: Color): number {
    const r5 = (color.r >> 3) & 0x1F;
    const g6 = (color.g >> 2) & 0x3F;
    const b5 = (color.b >> 3) & 0x1F;
    return (r5 << 11) | (g6 << 5) | b5;
  }

  /**
   * Convert RGB565 to Color.
   */
  private rgb565ToColor(rgb565: number): Color {
    const r5 = (rgb565 >> 11) & 0x1F;
    const g6 = (rgb565 >> 5) & 0x3F;
    const b5 = rgb565 & 0x1F;
    return {
      r: (r5 << 3) | (r5 >> 2),
      g: (g6 << 2) | (g6 >> 4),
      b: (b5 << 3) | (b5 >> 2),
      a: 255,
    };
  }

  /**
   * Draw a filled rectangle.
   */
  fillRect(x: number, y: number, width: number, height: number, color: Color): void {
    const x0 = Math.max(0, x);
    const y0 = Math.max(0, y);
    const x1 = Math.min(this.width, x + width);
    const y1 = Math.min(this.height, y + height);

    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        this.setPixel(px, py, color);
      }
    }
  }

  /**
   * Draw a horizontal line.
   */
  hLine(x: number, y: number, width: number, color: Color): void {
    if (y < 0 || y >= this.height) return;
    const x0 = Math.max(0, x);
    const x1 = Math.min(this.width, x + width);
    for (let px = x0; px < x1; px++) {
      this.setPixel(px, y, color);
    }
  }

  /**
   * Draw a vertical line.
   */
  vLine(x: number, y: number, height: number, color: Color): void {
    if (x < 0 || x >= this.width) return;
    const y0 = Math.max(0, y);
    const y1 = Math.min(this.height, y + height);
    for (let py = y0; py < y1; py++) {
      this.setPixel(x, py, color);
    }
  }

  /**
   * Draw a rectangle outline.
   */
  drawRect(x: number, y: number, width: number, height: number, color: Color): void {
    this.hLine(x, y, width, color);
    this.hLine(x, y + height - 1, width, color);
    this.vLine(x, y, height, color);
    this.vLine(x + width - 1, y, height, color);
  }

  /**
   * Draw a line using Bresenham's algorithm.
   */
  drawLine(x0: number, y0: number, x1: number, y1: number, color: Color): void {
    const dx = Math.abs(x1 - x0);
    const dy = Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx - dy;

    let x = x0;
    let y = y0;

    while (true) {
      this.setPixel(x, y, color);
      if (x === x1 && y === y1) break;
      const e2 = 2 * err;
      if (e2 > -dy) {
        err -= dy;
        x += sx;
      }
      if (e2 < dx) {
        err += dx;
        y += sy;
      }
    }
  }
}

/**
 * Create a new framebuffer with the specified dimensions and format.
 */
export function createFramebuffer(
  width: number,
  height: number,
  format: PixelFormat = PixelFormat.RGBA8888
): Framebuffer {
  return new Framebuffer({ width, height, format });
}
