// ABOUTME: Display subsystem module exports.
// ABOUTME: Provides memory-mapped display for RISC-V CPU simulator.

// Framebuffer and pixel operations
export {
  Framebuffer,
  PixelFormat,
  getBytesPerPixel,
  createFramebuffer,
  type Color,
  type FramebufferConfig,
} from './Framebuffer';

// Text mode display
export {
  TextMode,
  createTextMode,
  VGA_PALETTE,
  makeAttribute,
  getForegroundColor,
  getBackgroundColor,
  getBlinkFlag,
  DEFAULT_TEXT_COLS,
  DEFAULT_TEXT_ROWS,
  type TextModeConfig,
} from './TextMode';

// Graphics mode display
export {
  GraphicsMode,
  createGraphicsMode,
  createStandardGraphicsMode,
  RESOLUTIONS,
  type GraphicsModeConfig,
} from './GraphicsMode';

// Display controller with MMIO
export {
  DisplayController,
  DisplayMode,
  createDisplayController,
  DISPLAY_MEMORY_MAP,
  CONTROL_REGS,
  type DisplayControllerConfig,
  type DisplayState,
} from './DisplayController';

// Canvas 2D rendering
export {
  DisplayRenderer,
  ScalingMode,
  FilterMode,
  createDisplayRenderer,
  createDisplayRendererInContainer,
  type DisplayRendererConfig,
} from './DisplayRenderer';

// Font data
export {
  FONT_DATA,
  FONT_WIDTH,
  FONT_HEIGHT,
  GLYPH_COUNT,
  getGlyphData,
  isPixelSet,
} from './Font8x16';
