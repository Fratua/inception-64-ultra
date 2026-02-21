// ABOUTME: Main display controller with memory-mapped I/O register handling.
// ABOUTME: Manages text/graphics modes, VSync timing, and memory region integration.

import { MemorySimulator, MemoryRegion } from '../../cpu/MemorySimulator';
import { Framebuffer, PixelFormat, Color } from './Framebuffer';
import { TextMode, createTextMode, DEFAULT_TEXT_COLS, DEFAULT_TEXT_ROWS } from './TextMode';
import { GraphicsMode, createGraphicsMode } from './GraphicsMode';

/**
 * Display mode enumeration.
 */
export enum DisplayMode {
  OFF = 0,
  TEXT = 1,
  GRAPHICS = 2,
}

/**
 * Memory map addresses for display subsystem.
 */
export const DISPLAY_MEMORY_MAP = {
  /** Framebuffer base (4MB max) */
  FRAMEBUFFER_BASE: 0xF000_0000n,
  FRAMEBUFFER_SIZE: 0x0040_0000n, // 4MB

  /** Display control registers (256 bytes) */
  CONTROL_BASE: 0xF200_0000n,
  CONTROL_SIZE: 0x100n,

  /** Text mode character RAM (4KB) */
  CHAR_RAM_BASE: 0xF200_0100n,
  CHAR_RAM_SIZE: 0x1000n,

  /** Font ROM (4KB, read-only) */
  FONT_ROM_BASE: 0xF200_1100n,
  FONT_ROM_SIZE: 0x1000n,

  /** Color palette (512 bytes = 256 × 2) */
  PALETTE_BASE: 0xF200_2100n,
  PALETTE_SIZE: 0x200n,
} as const;

/**
 * Control register offsets.
 */
export const CONTROL_REGS = {
  /** Mode register: [1:0] = mode (0=off, 1=text, 2=graphics) */
  MODE: 0x00,
  /** Resolution: [15:0] = width, [31:16] = height */
  RESOLUTION: 0x04,
  /** Pixel format: [3:0] = format enum */
  FORMAT: 0x08,
  /** Status: [0] = vsync, [1] = ready, [7:4] = error code */
  STATUS: 0x0C,
  /** Control: [0] = enable, [1] = clear request */
  CONTROL: 0x10,
  /** Background color (24-bit RGB) */
  BG_COLOR: 0x14,
  /** Foreground color for text mode (24-bit RGB) */
  FG_COLOR: 0x18,
  /** Cursor: [7:0] = col, [15:8] = row, [16] = visible, [17] = blink */
  CURSOR: 0x1C,
  /** Frame counter (increments on each vsync) */
  FRAME_COUNT: 0x20,
  /** Text columns and rows: [7:0] = cols, [15:8] = rows */
  TEXT_SIZE: 0x24,
} as const;

/**
 * Display controller configuration.
 */
export interface DisplayControllerConfig {
  /** Initial resolution width (default: 640) */
  width?: number;
  /** Initial resolution height (default: 480) */
  height?: number;
  /** Initial pixel format (default: RGB565) */
  format?: PixelFormat;
  /** Text mode columns (default: 80) */
  textCols?: number;
  /** Text mode rows (default: 30) */
  textRows?: number;
  /** Enable VSync callback (default: true) */
  enableVSync?: boolean;
  /** Target refresh rate in Hz (default: 60) */
  refreshRate?: number;
}

/**
 * Display controller state snapshot.
 */
export interface DisplayState {
  mode: DisplayMode;
  width: number;
  height: number;
  format: PixelFormat;
  enabled: boolean;
  vsync: boolean;
  frameCount: number;
  cursorCol: number;
  cursorRow: number;
  cursorVisible: boolean;
}

/**
 * Main display controller.
 * Handles memory-mapped registers, mode switching, and framebuffer management.
 */
export class DisplayController {
  // Configuration
  private config: Required<DisplayControllerConfig>;

  // Current mode and state
  private mode: DisplayMode = DisplayMode.OFF;
  private enabled: boolean = false;
  private vsyncFlag: boolean = false;
  private frameCount: number = 0;

  // Resolution and format
  private width: number;
  private height: number;
  private format: PixelFormat;

  // Colors
  private bgColor: Color = { r: 0, g: 0, b: 0, a: 255 };
  private fgColor: Color = { r: 170, g: 170, b: 170, a: 255 };

  // Mode implementations
  private textMode: TextMode | null = null;
  private graphicsMode: GraphicsMode | null = null;

  // Memory regions
  private memory: MemorySimulator | null = null;
  private framebufferRegion: MemoryRegion | null = null;
  private controlRegion: MemoryRegion | null = null;
  private charRamRegion: MemoryRegion | null = null;
  private fontRomRegion: MemoryRegion | null = null;
  private paletteRegion: MemoryRegion | null = null;

  // Control register cache
  private controlRegs: Uint8Array;

  // VSync callback
  private onVSync: (() => void) | null = null;

  // Timing
  private lastVSyncTime: number = 0;
  private vsyncIntervalMs: number;

  constructor(config: DisplayControllerConfig = {}) {
    this.config = {
      width: config.width ?? 640,
      height: config.height ?? 480,
      format: config.format ?? PixelFormat.RGB565,
      textCols: config.textCols ?? DEFAULT_TEXT_COLS,
      textRows: config.textRows ?? DEFAULT_TEXT_ROWS,
      enableVSync: config.enableVSync ?? true,
      refreshRate: config.refreshRate ?? 60,
    };

    this.width = this.config.width;
    this.height = this.config.height;
    this.format = this.config.format;
    this.vsyncIntervalMs = 1000 / this.config.refreshRate;

    // Initialize control registers
    this.controlRegs = new Uint8Array(Number(DISPLAY_MEMORY_MAP.CONTROL_SIZE));
    this.writeControlRegister(CONTROL_REGS.RESOLUTION, (this.height << 16) | this.width);
    this.writeControlRegister(CONTROL_REGS.FORMAT, this.format);
    this.writeControlRegister(CONTROL_REGS.TEXT_SIZE, (this.config.textRows << 8) | this.config.textCols);
  }

  /**
   * Initialize and attach to a memory simulator.
   */
  attachMemory(memory: MemorySimulator): void {
    this.memory = memory;

    // Create framebuffer region
    this.framebufferRegion = memory.addRegion(
      'display_framebuffer',
      DISPLAY_MEMORY_MAP.FRAMEBUFFER_BASE,
      DISPLAY_MEMORY_MAP.FRAMEBUFFER_SIZE,
      { readable: true, writable: true, executable: false }
    );

    // Create control register region
    this.controlRegion = memory.addRegion(
      'display_control',
      DISPLAY_MEMORY_MAP.CONTROL_BASE,
      DISPLAY_MEMORY_MAP.CONTROL_SIZE,
      { readable: true, writable: true, executable: false }
    );

    // Create character RAM region
    this.charRamRegion = memory.addRegion(
      'display_char_ram',
      DISPLAY_MEMORY_MAP.CHAR_RAM_BASE,
      DISPLAY_MEMORY_MAP.CHAR_RAM_SIZE,
      { readable: true, writable: true, executable: false }
    );

    // Create font ROM region (read-only)
    this.fontRomRegion = memory.addRegion(
      'display_font_rom',
      DISPLAY_MEMORY_MAP.FONT_ROM_BASE,
      DISPLAY_MEMORY_MAP.FONT_ROM_SIZE,
      { readable: true, writable: false, executable: false }
    );

    // Create palette region
    this.paletteRegion = memory.addRegion(
      'display_palette',
      DISPLAY_MEMORY_MAP.PALETTE_BASE,
      DISPLAY_MEMORY_MAP.PALETTE_SIZE,
      { readable: true, writable: true, executable: false }
    );

    // Copy control registers to memory region
    this.controlRegion.data.set(this.controlRegs);

    // Initialize font ROM with font data
    this.initializeFontRom();
  }

  /**
   * Initialize font ROM with built-in font data.
   */
  private initializeFontRom(): void {
    if (!this.fontRomRegion) return;

    // Import font data dynamically to avoid circular dependencies
    import('./Font8x16').then(({ FONT_DATA }) => {
      this.fontRomRegion!.data.set(FONT_DATA);
    });
  }

  /**
   * Set the display mode.
   */
  setMode(mode: DisplayMode): void {
    if (mode === this.mode) return;

    this.mode = mode;
    this.writeControlRegister(CONTROL_REGS.MODE, mode);

    switch (mode) {
      case DisplayMode.TEXT:
        if (!this.textMode) {
          this.textMode = createTextMode({
            cols: this.config.textCols,
            rows: this.config.textRows,
          });
        }
        break;

      case DisplayMode.GRAPHICS:
        if (!this.graphicsMode) {
          this.graphicsMode = createGraphicsMode({
            width: this.width,
            height: this.height,
            format: this.format,
          });
        }
        break;
    }
  }

  /**
   * Get the current display mode.
   */
  getMode(): DisplayMode {
    return this.mode;
  }

  /**
   * Enable or disable the display.
   */
  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    const ctrl = this.readControlRegister(CONTROL_REGS.CONTROL);
    this.writeControlRegister(CONTROL_REGS.CONTROL, enabled ? (ctrl | 1) : (ctrl & ~1));
  }

  /**
   * Check if display is enabled.
   */
  isEnabled(): boolean {
    return this.enabled;
  }

  /**
   * Set resolution (graphics mode).
   */
  setResolution(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.writeControlRegister(CONTROL_REGS.RESOLUTION, (height << 16) | width);

    // Recreate graphics mode if active
    if (this.mode === DisplayMode.GRAPHICS) {
      this.graphicsMode = createGraphicsMode({
        width: this.width,
        height: this.height,
        format: this.format,
      });
    }
  }

  /**
   * Set pixel format (graphics mode).
   */
  setFormat(format: PixelFormat): void {
    this.format = format;
    this.writeControlRegister(CONTROL_REGS.FORMAT, format);

    // Recreate graphics mode if active
    if (this.mode === DisplayMode.GRAPHICS) {
      this.graphicsMode = createGraphicsMode({
        width: this.width,
        height: this.height,
        format: this.format,
      });
    }
  }

  /**
   * Set background color.
   */
  setBackgroundColor(color: Color): void {
    this.bgColor = { ...color };
    const rgb = (color.r << 16) | (color.g << 8) | color.b;
    this.writeControlRegister(CONTROL_REGS.BG_COLOR, rgb);
  }

  /**
   * Set foreground color (text mode).
   */
  setForegroundColor(color: Color): void {
    this.fgColor = { ...color };
    const rgb = (color.r << 16) | (color.g << 8) | color.b;
    this.writeControlRegister(CONTROL_REGS.FG_COLOR, rgb);
  }

  /**
   * Process a VSync event (call at refresh rate).
   */
  vsync(): void {
    const now = performance.now();
    if (now - this.lastVSyncTime < this.vsyncIntervalMs * 0.9) {
      return; // Too soon
    }
    this.lastVSyncTime = now;

    this.vsyncFlag = true;
    this.frameCount++;
    this.writeControlRegister(CONTROL_REGS.FRAME_COUNT, this.frameCount);

    // Update status register
    const status = this.readControlRegister(CONTROL_REGS.STATUS);
    this.writeControlRegister(CONTROL_REGS.STATUS, (status & ~1) | 1);

    // Sync memory regions
    this.syncFromMemory();

    // Update text mode blink
    if (this.mode === DisplayMode.TEXT && this.textMode) {
      this.textMode.updateBlink();
    }

    // Call VSync callback
    if (this.onVSync) {
      this.onVSync();
    }

    // Clear vsync flag after a short delay (next cycle)
    this.vsyncFlag = false;
    this.writeControlRegister(CONTROL_REGS.STATUS, status & ~1);
  }

  /**
   * Set VSync callback.
   */
  setOnVSync(callback: (() => void) | null): void {
    this.onVSync = callback;
  }

  /**
   * Sync state from memory regions (for CPU writes).
   */
  private syncFromMemory(): void {
    if (!this.controlRegion) return;

    // Read control registers from memory
    this.controlRegs.set(this.controlRegion.data);

    // Check for mode change
    const newMode = this.readControlRegister(CONTROL_REGS.MODE) & 0x03;
    if (newMode !== this.mode) {
      this.setMode(newMode as DisplayMode);
    }

    // Check for enable/disable
    const ctrl = this.readControlRegister(CONTROL_REGS.CONTROL);
    this.enabled = (ctrl & 1) !== 0;

    // Check for clear request
    if (ctrl & 2) {
      this.clearDisplay();
      this.writeControlRegister(CONTROL_REGS.CONTROL, ctrl & ~2);
      if (this.controlRegion) {
        this.controlRegion.data.set(this.controlRegs);
      }
    }

    // Sync text mode from character RAM
    if (this.mode === DisplayMode.TEXT && this.textMode && this.charRamRegion) {
      const charRamSize = Math.min(
        this.textMode.charRamSize,
        this.charRamRegion.data.length
      );
      for (let i = 0; i < charRamSize; i++) {
        const memValue = this.charRamRegion.data[i]!;
        if (memValue !== this.textMode.charRam[i]) {
          this.textMode.charRam[i] = memValue;
          this.textMode.markDirty();
        }
      }

      // Sync cursor from control register
      const cursor = this.readControlRegister(CONTROL_REGS.CURSOR);
      const cursorCol = cursor & 0xFF;
      const cursorRow = (cursor >> 8) & 0xFF;
      const cursorVisible = (cursor & 0x10000) !== 0;
      this.textMode.setCursor(cursorCol, cursorRow);
      this.textMode.setCursorVisible(cursorVisible);
    }

    // Sync graphics mode from framebuffer
    if (this.mode === DisplayMode.GRAPHICS && this.graphicsMode && this.framebufferRegion) {
      const fb = this.graphicsMode.getFramebuffer();
      const copySize = Math.min(fb.size, this.framebufferRegion.data.length);
      let changed = false;
      for (let i = 0; i < copySize; i++) {
        if (fb.data[i] !== this.framebufferRegion.data[i]) {
          fb.data[i] = this.framebufferRegion.data[i]!;
          changed = true;
        }
      }
      if (changed) {
        fb.markDirty();
      }
    }
  }

  /**
   * Clear the display.
   */
  clearDisplay(): void {
    if (this.mode === DisplayMode.TEXT && this.textMode) {
      this.textMode.clear();
      if (this.charRamRegion) {
        this.charRamRegion.data.set(this.textMode.charRam);
      }
    } else if (this.mode === DisplayMode.GRAPHICS && this.graphicsMode) {
      this.graphicsMode.clear(this.bgColor);
      if (this.framebufferRegion) {
        this.framebufferRegion.data.set(this.graphicsMode.getData());
      }
    }
  }

  /**
   * Read a control register.
   */
  readControlRegister(offset: number): number {
    if (offset < 0 || offset + 3 >= this.controlRegs.length) {
      return 0;
    }
    return (
      this.controlRegs[offset]! |
      (this.controlRegs[offset + 1]! << 8) |
      (this.controlRegs[offset + 2]! << 16) |
      (this.controlRegs[offset + 3]! << 24)
    ) >>> 0;
  }

  /**
   * Write a control register.
   */
  writeControlRegister(offset: number, value: number): void {
    if (offset < 0 || offset + 3 >= this.controlRegs.length) {
      return;
    }
    this.controlRegs[offset] = value & 0xFF;
    this.controlRegs[offset + 1] = (value >> 8) & 0xFF;
    this.controlRegs[offset + 2] = (value >> 16) & 0xFF;
    this.controlRegs[offset + 3] = (value >> 24) & 0xFF;

    // Sync to memory region
    if (this.controlRegion) {
      this.controlRegion.data.set(this.controlRegs);
    }
  }

  /**
   * Get the current framebuffer for rendering.
   */
  getFramebuffer(): Framebuffer | null {
    if (!this.enabled) return null;

    switch (this.mode) {
      case DisplayMode.TEXT:
        return this.textMode?.render() ?? null;
      case DisplayMode.GRAPHICS:
        return this.graphicsMode?.getFramebuffer() ?? null;
      default:
        return null;
    }
  }

  /**
   * Get the text mode instance (for direct access).
   */
  getTextMode(): TextMode | null {
    return this.textMode;
  }

  /**
   * Get the graphics mode instance (for direct access).
   */
  getGraphicsMode(): GraphicsMode | null {
    return this.graphicsMode;
  }

  /**
   * Get the current display state.
   */
  getState(): DisplayState {
    const cursor = this.textMode?.getCursor() ?? { col: 0, row: 0 };
    return {
      mode: this.mode,
      width: this.width,
      height: this.height,
      format: this.format,
      enabled: this.enabled,
      vsync: this.vsyncFlag,
      frameCount: this.frameCount,
      cursorCol: cursor.col,
      cursorRow: cursor.row,
      cursorVisible: this.textMode !== null,
    };
  }

  /**
   * Get pixel dimensions for current mode.
   */
  getPixelDimensions(): { width: number; height: number } {
    switch (this.mode) {
      case DisplayMode.TEXT:
        return this.textMode
          ? { width: this.textMode.pixelWidth, height: this.textMode.pixelHeight }
          : { width: 0, height: 0 };
      case DisplayMode.GRAPHICS:
        return { width: this.width, height: this.height };
      default:
        return { width: 0, height: 0 };
    }
  }

  /**
   * Get the frame count.
   */
  getFrameCount(): number {
    return this.frameCount;
  }

  /**
   * Reset the display controller.
   */
  reset(): void {
    this.mode = DisplayMode.OFF;
    this.enabled = false;
    this.frameCount = 0;
    this.vsyncFlag = false;

    if (this.textMode) {
      this.textMode.clear();
    }
    if (this.graphicsMode) {
      this.graphicsMode.clear();
    }

    // Reset control registers
    this.controlRegs.fill(0);
    this.writeControlRegister(CONTROL_REGS.RESOLUTION, (this.height << 16) | this.width);
    this.writeControlRegister(CONTROL_REGS.FORMAT, this.format);
    this.writeControlRegister(CONTROL_REGS.TEXT_SIZE, (this.config.textRows << 8) | this.config.textCols);
  }
}

/**
 * Create a new display controller.
 */
export function createDisplayController(config?: DisplayControllerConfig): DisplayController {
  return new DisplayController(config);
}
