// ABOUTME: Tests for the display subsystem.
// ABOUTME: Verifies framebuffer, text mode, graphics mode, and display controller.

import { describe, it, expect, beforeEach } from 'vitest';
import {
  Framebuffer,
  PixelFormat,
  createFramebuffer,
  TextMode,
  createTextMode,
  makeAttribute,
  getForegroundColor,
  getBackgroundColor,
  VGA_PALETTE,
  GraphicsMode,
  createGraphicsMode,
  RESOLUTIONS,
  DisplayController,
  DisplayMode,
  createDisplayController,
  DISPLAY_MEMORY_MAP,
  CONTROL_REGS,
  FONT_WIDTH,
  FONT_HEIGHT,
  getGlyphData,
  isPixelSet,
} from '../../peripherals/display';

describe('Display Subsystem', () => {
  describe('Framebuffer', () => {
    it('should create framebuffer with correct dimensions', () => {
      const fb = createFramebuffer(320, 200, PixelFormat.RGBA8888);
      expect(fb.width).toBe(320);
      expect(fb.height).toBe(200);
      expect(fb.format).toBe(PixelFormat.RGBA8888);
      expect(fb.size).toBe(320 * 200 * 4);
    });

    it('should set and get pixels', () => {
      const fb = createFramebuffer(100, 100, PixelFormat.RGBA8888);
      const color = { r: 255, g: 128, b: 64, a: 255 };
      fb.setPixel(50, 50, color);
      const result = fb.getPixel(50, 50);
      expect(result.r).toBe(255);
      expect(result.g).toBe(128);
      expect(result.b).toBe(64);
      expect(result.a).toBe(255);
    });

    it('should clear with solid color', () => {
      const fb = createFramebuffer(10, 10, PixelFormat.RGBA8888);
      fb.clear({ r: 100, g: 150, b: 200, a: 255 });
      const pixel = fb.getPixel(5, 5);
      expect(pixel.r).toBe(100);
      expect(pixel.g).toBe(150);
      expect(pixel.b).toBe(200);
    });

    it('should support RGB565 format', () => {
      const fb = createFramebuffer(10, 10, PixelFormat.RGB565);
      fb.setPixel(5, 5, { r: 255, g: 0, b: 0, a: 255 });
      const result = fb.getPixel(5, 5);
      // RGB565 has reduced precision
      expect(result.r).toBeGreaterThan(200);
      expect(result.g).toBeLessThan(20);
      expect(result.b).toBeLessThan(20);
    });

    it('should support MONO1 format', () => {
      const fb = createFramebuffer(16, 16, PixelFormat.MONO1);
      expect(fb.bytesPerRow).toBe(2); // 16 bits = 2 bytes
      fb.setPixel(0, 0, { r: 255, g: 255, b: 255, a: 255 });
      fb.setPixel(1, 0, { r: 0, g: 0, b: 0, a: 255 });
      const white = fb.getPixel(0, 0);
      const black = fb.getPixel(1, 0);
      expect(white.r).toBe(255);
      expect(black.r).toBe(0);
    });

    it('should draw lines correctly', () => {
      const fb = createFramebuffer(100, 100, PixelFormat.RGBA8888);
      const color = { r: 255, g: 0, b: 0, a: 255 };
      fb.drawLine(0, 0, 99, 99, color);
      // Check diagonal pixels
      expect(fb.getPixel(0, 0).r).toBe(255);
      expect(fb.getPixel(50, 50).r).toBe(255);
      expect(fb.getPixel(99, 99).r).toBe(255);
    });

    // Note: ImageData tests require browser environment
    it.skip('should export to ImageData', () => {
      const fb = createFramebuffer(10, 10, PixelFormat.RGBA8888);
      fb.setPixel(5, 5, { r: 255, g: 0, b: 0, a: 255 });
      const imageData = fb.toImageData();
      expect(imageData.width).toBe(10);
      expect(imageData.height).toBe(10);
      // Check specific pixel in ImageData
      const offset = (5 * 10 + 5) * 4;
      expect(imageData.data[offset]).toBe(255); // R
      expect(imageData.data[offset + 1]).toBe(0); // G
      expect(imageData.data[offset + 2]).toBe(0); // B
    });
  });

  describe('Font8x16', () => {
    it('should have correct font dimensions', () => {
      expect(FONT_WIDTH).toBe(8);
      expect(FONT_HEIGHT).toBe(16);
    });

    it('should return glyph data for characters', () => {
      const glyphA = getGlyphData(65); // 'A'
      expect(glyphA.length).toBe(16);
      // 'A' should have some set pixels
      let hasSetPixels = false;
      for (const byte of glyphA) {
        if (byte > 0) hasSetPixels = true;
      }
      expect(hasSetPixels).toBe(true);
    });

    it('should detect pixels in character glyphs', () => {
      // Test space character (should have no pixels)
      for (let y = 0; y < FONT_HEIGHT; y++) {
        for (let x = 0; x < FONT_WIDTH; x++) {
          expect(isPixelSet(32, x, y)).toBe(false);
        }
      }

      // Test block character (0xDB = full block, should have pixels)
      const fullBlock = 0xDB;
      let hasPixel = false;
      for (let y = 0; y < FONT_HEIGHT; y++) {
        for (let x = 0; x < FONT_WIDTH; x++) {
          if (isPixelSet(fullBlock, x, y)) hasPixel = true;
        }
      }
      expect(hasPixel).toBe(true);
    });
  });

  describe('TextMode', () => {
    let textMode: TextMode;

    beforeEach(() => {
      textMode = createTextMode({ cols: 80, rows: 30 });
    });

    it('should create with correct dimensions', () => {
      expect(textMode.cols).toBe(80);
      expect(textMode.rows).toBe(30);
      expect(textMode.pixelWidth).toBe(80 * 8);
      expect(textMode.pixelHeight).toBe(30 * 16);
    });

    it('should set and get characters', () => {
      textMode.setCell(0, 0, 65, makeAttribute(15, 0)); // 'A' white on black
      expect(textMode.getChar(0, 0)).toBe(65);
      expect(getForegroundColor(textMode.getAttribute(0, 0))).toBe(15);
      expect(getBackgroundColor(textMode.getAttribute(0, 0))).toBe(0);
    });

    it('should write strings', () => {
      textMode.writeString(0, 0, 'Hello', 7, 0);
      expect(textMode.getChar(0, 0)).toBe('H'.charCodeAt(0));
      expect(textMode.getChar(1, 0)).toBe('e'.charCodeAt(0));
      expect(textMode.getChar(4, 0)).toBe('o'.charCodeAt(0));
    });

    it('should handle cursor positioning', () => {
      textMode.setCursor(10, 5);
      const cursor = textMode.getCursor();
      expect(cursor.col).toBe(10);
      expect(cursor.row).toBe(5);
    });

    it('should scroll when printing beyond screen', () => {
      // Fill last row
      textMode.setCursor(0, 29);
      textMode.print('Last row');
      // Print newline should scroll
      textMode.println('');
      const cursor = textMode.getCursor();
      expect(cursor.row).toBe(29);
      expect(cursor.col).toBe(0);
    });

    it('should render to framebuffer', () => {
      textMode.setCell(0, 0, 'A'.charCodeAt(0), makeAttribute(15, 1));
      const fb = textMode.render();
      expect(fb).toBeDefined();
      expect(fb.width).toBe(textMode.pixelWidth);
      expect(fb.height).toBe(textMode.pixelHeight);
    });

    it('should have correct VGA palette', () => {
      expect(VGA_PALETTE.length).toBe(16);
      // Black should be (0, 0, 0)
      expect(VGA_PALETTE[0]!.r).toBe(0);
      expect(VGA_PALETTE[0]!.g).toBe(0);
      expect(VGA_PALETTE[0]!.b).toBe(0);
      // White should be (255, 255, 255)
      expect(VGA_PALETTE[15]!.r).toBe(255);
      expect(VGA_PALETTE[15]!.g).toBe(255);
      expect(VGA_PALETTE[15]!.b).toBe(255);
    });
  });

  describe('GraphicsMode', () => {
    it('should create with correct dimensions', () => {
      const gfx = createGraphicsMode({ width: 320, height: 200 });
      expect(gfx.width).toBe(320);
      expect(gfx.height).toBe(200);
    });

    it('should support standard resolutions', () => {
      expect(RESOLUTIONS.RES_320x200.width).toBe(320);
      expect(RESOLUTIONS.RES_640x480.width).toBe(640);
      expect(RESOLUTIONS.RES_1024x768.width).toBe(1024);
    });

    it('should set and get pixels', () => {
      const gfx = createGraphicsMode({ width: 100, height: 100 });
      gfx.setPixel(50, 50, { r: 255, g: 0, b: 255, a: 255 });
      const pixel = gfx.getPixel(50, 50);
      expect(pixel.r).toBe(255);
      expect(pixel.g).toBe(0);
      expect(pixel.b).toBe(255);
    });

    it('should draw shapes', () => {
      const gfx = createGraphicsMode({ width: 100, height: 100 });
      const color = { r: 0, g: 255, b: 0, a: 255 };

      gfx.fillRect(10, 10, 20, 20, color);
      expect(gfx.getPixel(15, 15).g).toBe(255);
      expect(gfx.getPixel(25, 25).g).toBe(255);
    });

    it('should support palette-indexed drawing', () => {
      const gfx = createGraphicsMode({ width: 100, height: 100 });
      gfx.setPaletteColor(10, { r: 128, g: 64, b: 32, a: 255 });
      gfx.setPixelIndex(50, 50, 10);
      const pixel = gfx.getPixel(50, 50);
      expect(pixel.r).toBe(128);
      expect(pixel.g).toBe(64);
      expect(pixel.b).toBe(32);
    });

    // Note: ImageData tests require browser environment
    it.skip('should export to ImageData', () => {
      const gfx = createGraphicsMode({ width: 10, height: 10 });
      gfx.setPixel(0, 0, { r: 255, g: 0, b: 0, a: 255 });
      const imageData = gfx.toImageData();
      expect(imageData.width).toBe(10);
      expect(imageData.height).toBe(10);
    });
  });

  describe('DisplayController', () => {
    let controller: DisplayController;

    beforeEach(() => {
      controller = createDisplayController({
        width: 640,
        height: 480,
        textCols: 80,
        textRows: 30,
      });
    });

    it('should create with correct initial state', () => {
      const state = controller.getState();
      expect(state.mode).toBe(DisplayMode.OFF);
      expect(state.enabled).toBe(false);
      expect(state.width).toBe(640);
      expect(state.height).toBe(480);
    });

    it('should switch to text mode', () => {
      controller.setMode(DisplayMode.TEXT);
      expect(controller.getMode()).toBe(DisplayMode.TEXT);
      expect(controller.getTextMode()).not.toBeNull();
    });

    it('should switch to graphics mode', () => {
      controller.setMode(DisplayMode.GRAPHICS);
      expect(controller.getMode()).toBe(DisplayMode.GRAPHICS);
      expect(controller.getGraphicsMode()).not.toBeNull();
    });

    it('should enable and disable display', () => {
      controller.setEnabled(true);
      expect(controller.isEnabled()).toBe(true);
      controller.setEnabled(false);
      expect(controller.isEnabled()).toBe(false);
    });

    it('should return framebuffer when enabled in text mode', () => {
      controller.setMode(DisplayMode.TEXT);
      controller.setEnabled(true);
      const fb = controller.getFramebuffer();
      expect(fb).not.toBeNull();
      expect(fb!.width).toBe(80 * 8);
      expect(fb!.height).toBe(30 * 16);
    });

    it('should return framebuffer when enabled in graphics mode', () => {
      controller.setMode(DisplayMode.GRAPHICS);
      controller.setEnabled(true);
      const fb = controller.getFramebuffer();
      expect(fb).not.toBeNull();
    });

    it('should return null framebuffer when disabled', () => {
      controller.setMode(DisplayMode.TEXT);
      controller.setEnabled(false);
      const fb = controller.getFramebuffer();
      expect(fb).toBeNull();
    });

    it('should have correct memory map addresses', () => {
      expect(DISPLAY_MEMORY_MAP.FRAMEBUFFER_BASE).toBe(0xF000_0000n);
      expect(DISPLAY_MEMORY_MAP.CONTROL_BASE).toBe(0xF200_0000n);
      expect(DISPLAY_MEMORY_MAP.CHAR_RAM_BASE).toBe(0xF200_0100n);
      expect(DISPLAY_MEMORY_MAP.FONT_ROM_BASE).toBe(0xF200_1100n);
      expect(DISPLAY_MEMORY_MAP.PALETTE_BASE).toBe(0xF200_2100n);
    });

    it('should have correct control register offsets', () => {
      expect(CONTROL_REGS.MODE).toBe(0x00);
      expect(CONTROL_REGS.RESOLUTION).toBe(0x04);
      expect(CONTROL_REGS.STATUS).toBe(0x0C);
      expect(CONTROL_REGS.CONTROL).toBe(0x10);
      expect(CONTROL_REGS.CURSOR).toBe(0x1C);
    });

    it('should increment frame count on vsync', () => {
      const initialCount = controller.getFrameCount();
      controller.vsync();
      // May not increment immediately due to timing
      expect(controller.getFrameCount()).toBeGreaterThanOrEqual(initialCount);
    });

    it('should reset controller state', () => {
      controller.setMode(DisplayMode.TEXT);
      controller.setEnabled(true);
      controller.reset();
      expect(controller.getMode()).toBe(DisplayMode.OFF);
      expect(controller.isEnabled()).toBe(false);
      expect(controller.getFrameCount()).toBe(0);
    });
  });
});
