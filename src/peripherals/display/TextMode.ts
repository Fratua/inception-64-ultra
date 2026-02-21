// ABOUTME: VGA-style text mode display implementation.
// ABOUTME: Provides 80x30 character grid with 16-color palette and cursor support.

import { Framebuffer, PixelFormat, Color, createFramebuffer } from './Framebuffer';
import { FONT_WIDTH, FONT_HEIGHT, isPixelSet } from './Font8x16';

/**
 * Default text mode dimensions (80x30 with 8x16 font = 640x480).
 */
export const DEFAULT_TEXT_COLS = 80;
export const DEFAULT_TEXT_ROWS = 30;

/**
 * VGA/CGA 16-color palette.
 * Index maps to standard VGA color codes.
 */
export const VGA_PALETTE: Color[] = [
  { r: 0, g: 0, b: 0, a: 255 },       // 0: Black
  { r: 0, g: 0, b: 170, a: 255 },     // 1: Blue
  { r: 0, g: 170, b: 0, a: 255 },     // 2: Green
  { r: 0, g: 170, b: 170, a: 255 },   // 3: Cyan
  { r: 170, g: 0, b: 0, a: 255 },     // 4: Red
  { r: 170, g: 0, b: 170, a: 255 },   // 5: Magenta
  { r: 170, g: 85, b: 0, a: 255 },    // 6: Brown
  { r: 170, g: 170, b: 170, a: 255 }, // 7: Light Gray
  { r: 85, g: 85, b: 85, a: 255 },    // 8: Dark Gray
  { r: 85, g: 85, b: 255, a: 255 },   // 9: Light Blue
  { r: 85, g: 255, b: 85, a: 255 },   // 10: Light Green
  { r: 85, g: 255, b: 255, a: 255 },  // 11: Light Cyan
  { r: 255, g: 85, b: 85, a: 255 },   // 12: Light Red
  { r: 255, g: 85, b: 255, a: 255 },  // 13: Light Magenta
  { r: 255, g: 255, b: 85, a: 255 },  // 14: Yellow
  { r: 255, g: 255, b: 255, a: 255 }, // 15: White
];

/**
 * Character attribute byte layout:
 * Bits 0-3: Foreground color (0-15)
 * Bits 4-6: Background color (0-7)
 * Bit 7: Blink flag
 */
export function makeAttribute(fg: number, bg: number, blink: boolean = false): number {
  return ((fg & 0x0F) | ((bg & 0x07) << 4) | (blink ? 0x80 : 0x00));
}

export function getForegroundColor(attr: number): number {
  return attr & 0x0F;
}

export function getBackgroundColor(attr: number): number {
  return (attr >> 4) & 0x07;
}

export function getBlinkFlag(attr: number): boolean {
  return (attr & 0x80) !== 0;
}

/**
 * Text mode configuration.
 */
export interface TextModeConfig {
  cols?: number;
  rows?: number;
  palette?: Color[];
}

/**
 * VGA-style text mode display.
 * Each cell is 2 bytes: character code (byte 0) + attribute (byte 1).
 */
export class TextMode {
  readonly cols: number;
  readonly rows: number;
  readonly pixelWidth: number;
  readonly pixelHeight: number;
  readonly palette: Color[];

  // Character RAM: 2 bytes per cell (char + attribute)
  readonly charRam: Uint8Array;
  readonly charRamSize: number;

  // Cursor state
  private cursorCol: number = 0;
  private cursorRow: number = 0;
  private cursorVisible: boolean = true;
  private cursorBlinkState: boolean = true;
  private blinkCounter: number = 0;

  // Default colors
  private defaultFg: number = 7;  // Light gray
  private defaultBg: number = 0;  // Black

  // Framebuffer for rendering
  private framebuffer: Framebuffer;
  private dirty: boolean = true;

  constructor(config: TextModeConfig = {}) {
    this.cols = config.cols ?? DEFAULT_TEXT_COLS;
    this.rows = config.rows ?? DEFAULT_TEXT_ROWS;
    this.palette = config.palette ?? [...VGA_PALETTE];

    this.pixelWidth = this.cols * FONT_WIDTH;
    this.pixelHeight = this.rows * FONT_HEIGHT;

    // Allocate character RAM (2 bytes per cell)
    this.charRamSize = this.cols * this.rows * 2;
    this.charRam = new Uint8Array(this.charRamSize);

    // Initialize with spaces and default attribute
    this.clear();

    // Create internal framebuffer
    this.framebuffer = createFramebuffer(this.pixelWidth, this.pixelHeight, PixelFormat.RGBA8888);
  }

  /**
   * Clear the screen with spaces and default attribute.
   */
  clear(): void {
    const attr = makeAttribute(this.defaultFg, this.defaultBg);
    for (let i = 0; i < this.charRamSize; i += 2) {
      this.charRam[i] = 0x20;     // Space character
      this.charRam[i + 1] = attr; // Default attribute
    }
    this.cursorCol = 0;
    this.cursorRow = 0;
    this.dirty = true;
  }

  /**
   * Set default foreground and background colors.
   */
  setDefaultColors(fg: number, bg: number): void {
    this.defaultFg = fg & 0x0F;
    this.defaultBg = bg & 0x07;
  }

  /**
   * Get default attribute.
   */
  getDefaultAttribute(): number {
    return makeAttribute(this.defaultFg, this.defaultBg);
  }

  /**
   * Get character at position.
   */
  getChar(col: number, row: number): number {
    if (col < 0 || col >= this.cols || row < 0 || row >= this.rows) {
      return 0;
    }
    const offset = (row * this.cols + col) * 2;
    return this.charRam[offset]!;
  }

  /**
   * Get attribute at position.
   */
  getAttribute(col: number, row: number): number {
    if (col < 0 || col >= this.cols || row < 0 || row >= this.rows) {
      return 0;
    }
    const offset = (row * this.cols + col) * 2;
    return this.charRam[offset + 1]!;
  }

  /**
   * Set character and attribute at position.
   */
  setCell(col: number, row: number, char: number, attr?: number): void {
    if (col < 0 || col >= this.cols || row < 0 || row >= this.rows) {
      return;
    }
    const offset = (row * this.cols + col) * 2;
    this.charRam[offset] = char & 0xFF;
    if (attr !== undefined) {
      this.charRam[offset + 1] = attr & 0xFF;
    }
    this.dirty = true;
  }

  /**
   * Set character at position (preserve attribute).
   */
  setChar(col: number, row: number, char: number): void {
    if (col < 0 || col >= this.cols || row < 0 || row >= this.rows) {
      return;
    }
    const offset = (row * this.cols + col) * 2;
    this.charRam[offset] = char & 0xFF;
    this.dirty = true;
  }

  /**
   * Set attribute at position (preserve character).
   */
  setAttribute(col: number, row: number, attr: number): void {
    if (col < 0 || col >= this.cols || row < 0 || row >= this.rows) {
      return;
    }
    const offset = (row * this.cols + col) * 2 + 1;
    this.charRam[offset] = attr & 0xFF;
    this.dirty = true;
  }

  /**
   * Read raw byte from character RAM.
   */
  readCharRam(offset: number): number {
    if (offset < 0 || offset >= this.charRamSize) {
      return 0;
    }
    return this.charRam[offset]!;
  }

  /**
   * Write raw byte to character RAM.
   */
  writeCharRam(offset: number, value: number): void {
    if (offset >= 0 && offset < this.charRamSize) {
      this.charRam[offset] = value & 0xFF;
      this.dirty = true;
    }
  }

  /**
   * Read 16-bit value from character RAM (little-endian).
   * This reads char+attr as a single 16-bit value.
   */
  readCharRam16(offset: number): number {
    if (offset < 0 || offset + 1 >= this.charRamSize) {
      return 0;
    }
    return this.charRam[offset]! | (this.charRam[offset + 1]! << 8);
  }

  /**
   * Write 16-bit value to character RAM (little-endian).
   * Format: low byte = character, high byte = attribute.
   */
  writeCharRam16(offset: number, value: number): void {
    if (offset >= 0 && offset + 1 < this.charRamSize) {
      this.charRam[offset] = value & 0xFF;
      this.charRam[offset + 1] = (value >> 8) & 0xFF;
      this.dirty = true;
    }
  }

  /**
   * Write a string at position with current colors.
   */
  writeString(col: number, row: number, str: string, fg?: number, bg?: number): void {
    const attr = makeAttribute(fg ?? this.defaultFg, bg ?? this.defaultBg);
    let c = col;
    for (const char of str) {
      if (c >= this.cols) break;
      this.setCell(c, row, char.charCodeAt(0), attr);
      c++;
    }
  }

  /**
   * Print a character at cursor position and advance cursor.
   */
  printChar(char: number): void {
    if (char === 0x0A) { // Newline
      this.cursorCol = 0;
      this.cursorRow++;
    } else if (char === 0x0D) { // Carriage return
      this.cursorCol = 0;
    } else if (char === 0x08) { // Backspace
      if (this.cursorCol > 0) {
        this.cursorCol--;
      }
    } else if (char === 0x09) { // Tab
      this.cursorCol = (Math.floor(this.cursorCol / 8) + 1) * 8;
    } else {
      this.setCell(this.cursorCol, this.cursorRow, char, this.getDefaultAttribute());
      this.cursorCol++;
    }

    // Handle line wrap
    if (this.cursorCol >= this.cols) {
      this.cursorCol = 0;
      this.cursorRow++;
    }

    // Handle scroll
    if (this.cursorRow >= this.rows) {
      this.scroll();
      this.cursorRow = this.rows - 1;
    }
  }

  /**
   * Print a string at cursor position.
   */
  print(str: string): void {
    for (const char of str) {
      this.printChar(char.charCodeAt(0));
    }
  }

  /**
   * Print a string followed by newline.
   */
  println(str: string): void {
    this.print(str);
    this.printChar(0x0A);
  }

  /**
   * Scroll the screen up by one line.
   */
  scroll(): void {
    // Move all rows up by one
    const rowSize = this.cols * 2;
    for (let row = 0; row < this.rows - 1; row++) {
      const srcOffset = (row + 1) * rowSize;
      const dstOffset = row * rowSize;
      this.charRam.copyWithin(dstOffset, srcOffset, srcOffset + rowSize);
    }

    // Clear the last row
    const lastRowOffset = (this.rows - 1) * rowSize;
    const attr = this.getDefaultAttribute();
    for (let i = 0; i < rowSize; i += 2) {
      this.charRam[lastRowOffset + i] = 0x20; // Space
      this.charRam[lastRowOffset + i + 1] = attr;
    }

    this.dirty = true;
  }

  /**
   * Set cursor position.
   */
  setCursor(col: number, row: number): void {
    this.cursorCol = Math.max(0, Math.min(this.cols - 1, col));
    this.cursorRow = Math.max(0, Math.min(this.rows - 1, row));
  }

  /**
   * Get cursor position.
   */
  getCursor(): { col: number; row: number } {
    return { col: this.cursorCol, row: this.cursorRow };
  }

  /**
   * Set cursor visibility.
   */
  setCursorVisible(visible: boolean): void {
    this.cursorVisible = visible;
    this.dirty = true;
  }

  /**
   * Update blink state (call periodically, e.g., every 500ms).
   */
  updateBlink(): void {
    this.blinkCounter++;
    if (this.blinkCounter >= 30) { // ~500ms at 60fps
      this.blinkCounter = 0;
      this.cursorBlinkState = !this.cursorBlinkState;
      this.dirty = true;
    }
  }

  /**
   * Render text mode to framebuffer.
   */
  render(): Framebuffer {
    if (!this.dirty) {
      return this.framebuffer;
    }

    // Clear framebuffer
    this.framebuffer.clear({ r: 0, g: 0, b: 0, a: 255 });

    // Render each character cell
    for (let row = 0; row < this.rows; row++) {
      for (let col = 0; col < this.cols; col++) {
        const offset = (row * this.cols + col) * 2;
        const charCode = this.charRam[offset]!;
        const attr = this.charRam[offset + 1]!;

        const fgIndex = getForegroundColor(attr);
        const bgIndex = getBackgroundColor(attr);
        const blink = getBlinkFlag(attr);

        const fgColor = this.palette[fgIndex]!;
        const bgColor = this.palette[bgIndex]!;

        // Pixel position
        const px = col * FONT_WIDTH;
        const py = row * FONT_HEIGHT;

        // Render character
        for (let cy = 0; cy < FONT_HEIGHT; cy++) {
          for (let cx = 0; cx < FONT_WIDTH; cx++) {
            // Check if this pixel should blink off
            const blinkOff = blink && !this.cursorBlinkState;

            // Check if pixel is set in font
            const pixelSet = isPixelSet(charCode, cx, cy);

            // Use foreground if pixel is set (and not blinking off), else background
            const color = (pixelSet && !blinkOff) ? fgColor : bgColor;
            this.framebuffer.setPixel(px + cx, py + cy, color);
          }
        }
      }
    }

    // Render cursor
    if (this.cursorVisible && this.cursorBlinkState) {
      const cx = this.cursorCol * FONT_WIDTH;
      const cy = this.cursorRow * FONT_HEIGHT + FONT_HEIGHT - 2;
      const attr = this.getAttribute(this.cursorCol, this.cursorRow);
      const fgColor = this.palette[getForegroundColor(attr)]!;

      // Draw cursor as underline (last 2 rows of character cell)
      for (let x = 0; x < FONT_WIDTH; x++) {
        this.framebuffer.setPixel(cx + x, cy, fgColor);
        this.framebuffer.setPixel(cx + x, cy + 1, fgColor);
      }
    }

    this.dirty = false;
    return this.framebuffer;
  }

  /**
   * Get the underlying framebuffer.
   */
  getFramebuffer(): Framebuffer {
    return this.framebuffer;
  }

  /**
   * Mark as dirty to force re-render.
   */
  markDirty(): void {
    this.dirty = true;
  }
}

/**
 * Create a new text mode display.
 */
export function createTextMode(config?: TextModeConfig): TextMode {
  return new TextMode(config);
}
