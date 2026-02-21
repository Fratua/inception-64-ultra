// ABOUTME: Core audio engine for CPU event sonification.
// ABOUTME: Manages Web Audio API context, scheduling, and global audio state.

/**
 * Audio engine configuration.
 */
export interface AudioEngineConfig {
  /** Master volume (0.0 - 1.0) */
  masterVolume: number;
  /** Enable/disable audio globally */
  enabled: boolean;
  /** Maximum concurrent sounds */
  maxConcurrentSounds: number;
  /** Rate limiting (min ms between same sound) */
  minSoundInterval: number;
}

/**
 * Default audio engine configuration.
 */
export const DEFAULT_AUDIO_CONFIG: AudioEngineConfig = {
  masterVolume: 0.5,
  enabled: true,
  maxConcurrentSounds: 32,
  minSoundInterval: 10,
};

/**
 * Sound category for volume control and muting.
 */
export enum SoundCategory {
  CLOCK = 'clock',
  CACHE = 'cache',
  BRANCH = 'branch',
  MEMORY = 'memory',
  PIPELINE = 'pipeline',
  EXCEPTION = 'exception',
  VECTOR = 'vector',
  UI = 'ui',
}

/**
 * Category volume settings.
 */
export interface CategorySettings {
  /** Volume multiplier for this category (0.0 - 1.0) */
  volume: number;
  /** Mute this category */
  muted: boolean;
  /** Rate limit override for this category (ms) */
  rateLimit: number;
}

/**
 * Active sound tracking.
 */
interface ActiveSound {
  /** Oscillator or buffer source node */
  source: OscillatorNode | AudioBufferSourceNode;
  /** Gain node for volume control */
  gainNode: GainNode;
  /** When the sound started (for cleanup) */
  startTime: number;
  /** Sound category */
  category: SoundCategory;
}

/**
 * Core Audio Engine.
 *
 * Features:
 * - Web Audio API integration
 * - Category-based volume control
 * - Rate limiting to prevent audio spam
 * - Concurrent sound management
 * - Graceful degradation if audio unavailable
 */
export class AudioEngine {
  private audioContext: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private categoryGains: Map<SoundCategory, GainNode> = new Map();
  private config: AudioEngineConfig;
  private categorySettings: Map<SoundCategory, CategorySettings> = new Map();
  private activeSounds: ActiveSound[] = [];
  private lastSoundTimes: Map<string, number> = new Map();
  private initialized: boolean = false;

  constructor(config: Partial<AudioEngineConfig> = {}) {
    this.config = { ...DEFAULT_AUDIO_CONFIG, ...config };
    this.initializeCategorySettings();
  }

  /**
   * Initialize category settings with defaults.
   */
  private initializeCategorySettings(): void {
    for (const category of Object.values(SoundCategory)) {
      this.categorySettings.set(category, {
        volume: 1.0,
        muted: false,
        rateLimit: this.config.minSoundInterval,
      });
    }

    // Reduce clock ticks by default (they're frequent)
    this.categorySettings.set(SoundCategory.CLOCK, {
      volume: 0.3,
      muted: true, // Muted by default - too frequent
      rateLimit: 100,
    });
  }

  /**
   * Initialize Web Audio API (must be called after user interaction).
   */
  async initialize(): Promise<boolean> {
    if (this.initialized) {
      return true;
    }

    try {
      // Create audio context (requires user interaction in most browsers)
      this.audioContext = new AudioContext();

      // Create master gain node
      this.masterGain = this.audioContext.createGain();
      this.masterGain.gain.value = this.config.masterVolume;
      this.masterGain.connect(this.audioContext.destination);

      // Create category gain nodes
      for (const category of Object.values(SoundCategory)) {
        const gainNode = this.audioContext.createGain();
        const settings = this.categorySettings.get(category)!;
        gainNode.gain.value = settings.muted ? 0 : settings.volume;
        gainNode.connect(this.masterGain);
        this.categoryGains.set(category, gainNode);
      }

      this.initialized = true;
      return true;
    } catch (error) {
      console.warn('Failed to initialize audio engine:', error);
      return false;
    }
  }

  /**
   * Resume audio context if suspended.
   */
  async resume(): Promise<void> {
    if (this.audioContext && this.audioContext.state === 'suspended') {
      await this.audioContext.resume();
    }
  }

  /**
   * Suspend audio context.
   */
  async suspend(): Promise<void> {
    if (this.audioContext && this.audioContext.state === 'running') {
      await this.audioContext.suspend();
    }
  }

  /**
   * Check if we can play a sound (rate limiting).
   */
  private canPlaySound(soundId: string, category: SoundCategory): boolean {
    if (!this.config.enabled || !this.initialized) {
      return false;
    }

    const settings = this.categorySettings.get(category);
    if (!settings || settings.muted) {
      return false;
    }

    // Check rate limiting
    const now = performance.now();
    const lastTime = this.lastSoundTimes.get(soundId) ?? 0;
    const rateLimit = settings.rateLimit;

    if (now - lastTime < rateLimit) {
      return false;
    }

    // Check concurrent sound limit
    this.cleanupFinishedSounds();
    if (this.activeSounds.length >= this.config.maxConcurrentSounds) {
      return false;
    }

    return true;
  }

  /**
   * Clean up finished sounds.
   */
  private cleanupFinishedSounds(): void {
    const now = this.audioContext?.currentTime ?? 0;
    this.activeSounds = this.activeSounds.filter((sound) => {
      // Keep sounds that started less than 2 seconds ago
      return now - sound.startTime < 2;
    });
  }

  /**
   * Play an oscillator-based tone.
   */
  playTone(
    soundId: string,
    category: SoundCategory,
    frequency: number,
    duration: number,
    options: {
      type?: OscillatorType;
      attack?: number;
      decay?: number;
      volume?: number;
      detune?: number;
    } = {}
  ): void {
    if (!this.canPlaySound(soundId, category)) {
      return;
    }

    if (!this.audioContext || !this.masterGain) {
      return;
    }

    const {
      type = 'sine',
      attack = 0.01,
      decay = 0.1,
      volume = 0.5,
      detune = 0,
    } = options;

    const categoryGain = this.categoryGains.get(category);
    if (!categoryGain) {
      return;
    }

    const now = this.audioContext.currentTime;

    // Create oscillator
    const oscillator = this.audioContext.createOscillator();
    oscillator.type = type;
    oscillator.frequency.value = frequency;
    oscillator.detune.value = detune;

    // Create envelope
    const gainNode = this.audioContext.createGain();
    gainNode.gain.setValueAtTime(0, now);
    gainNode.gain.linearRampToValueAtTime(volume, now + attack);
    gainNode.gain.linearRampToValueAtTime(0, now + duration - decay);

    // Connect
    oscillator.connect(gainNode);
    gainNode.connect(categoryGain);

    // Play
    oscillator.start(now);
    oscillator.stop(now + duration);

    // Track
    this.lastSoundTimes.set(soundId, performance.now());
    this.activeSounds.push({
      source: oscillator,
      gainNode,
      startTime: now,
      category,
    });
  }

  /**
   * Play a noise burst (for clicks, impacts).
   */
  playNoise(
    soundId: string,
    category: SoundCategory,
    duration: number,
    options: {
      highpass?: number;
      lowpass?: number;
      volume?: number;
      attack?: number;
      decay?: number;
    } = {}
  ): void {
    if (!this.canPlaySound(soundId, category)) {
      return;
    }

    if (!this.audioContext || !this.masterGain) {
      return;
    }

    const {
      highpass = 1000,
      lowpass = 8000,
      volume = 0.3,
      attack = 0.001,
      decay = 0.05,
    } = options;

    const categoryGain = this.categoryGains.get(category);
    if (!categoryGain) {
      return;
    }

    const now = this.audioContext.currentTime;
    const sampleRate = this.audioContext.sampleRate;
    const bufferSize = Math.floor(sampleRate * duration);

    // Create noise buffer
    const buffer = this.audioContext.createBuffer(1, bufferSize, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    // Create source
    const source = this.audioContext.createBufferSource();
    source.buffer = buffer;

    // Create filters
    const highpassFilter = this.audioContext.createBiquadFilter();
    highpassFilter.type = 'highpass';
    highpassFilter.frequency.value = highpass;

    const lowpassFilter = this.audioContext.createBiquadFilter();
    lowpassFilter.type = 'lowpass';
    lowpassFilter.frequency.value = lowpass;

    // Create envelope
    const gainNode = this.audioContext.createGain();
    gainNode.gain.setValueAtTime(0, now);
    gainNode.gain.linearRampToValueAtTime(volume, now + attack);
    gainNode.gain.exponentialRampToValueAtTime(0.001, now + duration - decay);

    // Connect
    source.connect(highpassFilter);
    highpassFilter.connect(lowpassFilter);
    lowpassFilter.connect(gainNode);
    gainNode.connect(categoryGain);

    // Play
    source.start(now);
    source.stop(now + duration);

    // Track
    this.lastSoundTimes.set(soundId, performance.now());
    this.activeSounds.push({
      source,
      gainNode,
      startTime: now,
      category,
    });
  }

  /**
   * Play a chord (multiple frequencies).
   */
  playChord(
    soundId: string,
    category: SoundCategory,
    frequencies: number[],
    duration: number,
    options: {
      type?: OscillatorType;
      attack?: number;
      decay?: number;
      volume?: number;
    } = {}
  ): void {
    if (!this.canPlaySound(soundId, category)) {
      return;
    }

    // Play each frequency with reduced volume
    const volumePerNote = (options.volume ?? 0.3) / frequencies.length;
    for (const freq of frequencies) {
      this.playTone(soundId, category, freq, duration, {
        ...options,
        volume: volumePerNote,
      });
    }
  }

  /**
   * Set master volume.
   */
  setMasterVolume(volume: number): void {
    this.config.masterVolume = Math.max(0, Math.min(1, volume));
    if (this.masterGain) {
      this.masterGain.gain.value = this.config.masterVolume;
    }
  }

  /**
   * Get master volume.
   */
  getMasterVolume(): number {
    return this.config.masterVolume;
  }

  /**
   * Set category volume.
   */
  setCategoryVolume(category: SoundCategory, volume: number): void {
    const settings = this.categorySettings.get(category);
    if (settings) {
      settings.volume = Math.max(0, Math.min(1, volume));
      const gainNode = this.categoryGains.get(category);
      if (gainNode && !settings.muted) {
        gainNode.gain.value = settings.volume;
      }
    }
  }

  /**
   * Get category volume.
   */
  getCategoryVolume(category: SoundCategory): number {
    return this.categorySettings.get(category)?.volume ?? 1.0;
  }

  /**
   * Mute/unmute category.
   */
  setCategoryMuted(category: SoundCategory, muted: boolean): void {
    const settings = this.categorySettings.get(category);
    if (settings) {
      settings.muted = muted;
      const gainNode = this.categoryGains.get(category);
      if (gainNode) {
        gainNode.gain.value = muted ? 0 : settings.volume;
      }
    }
  }

  /**
   * Check if category is muted.
   */
  isCategoryMuted(category: SoundCategory): boolean {
    return this.categorySettings.get(category)?.muted ?? false;
  }

  /**
   * Set category rate limit.
   */
  setCategoryRateLimit(category: SoundCategory, rateLimit: number): void {
    const settings = this.categorySettings.get(category);
    if (settings) {
      settings.rateLimit = Math.max(0, rateLimit);
    }
  }

  /**
   * Enable/disable audio globally.
   */
  setEnabled(enabled: boolean): void {
    this.config.enabled = enabled;
    if (!enabled && this.audioContext) {
      this.suspend();
    } else if (enabled && this.audioContext) {
      this.resume();
    }
  }

  /**
   * Check if audio is enabled.
   */
  isEnabled(): boolean {
    return this.config.enabled;
  }

  /**
   * Check if audio is initialized.
   */
  isInitialized(): boolean {
    return this.initialized;
  }

  /**
   * Get current audio context state.
   */
  getState(): AudioContextState | 'uninitialized' {
    if (!this.audioContext) {
      return 'uninitialized';
    }
    return this.audioContext.state;
  }

  /**
   * Clean up resources.
   */
  dispose(): void {
    if (this.audioContext) {
      this.audioContext.close();
      this.audioContext = null;
    }
    this.masterGain = null;
    this.categoryGains.clear();
    this.activeSounds = [];
    this.lastSoundTimes.clear();
    this.initialized = false;
  }
}

/**
 * Create a new audio engine.
 */
export function createAudioEngine(
  config: Partial<AudioEngineConfig> = {}
): AudioEngine {
  return new AudioEngine(config);
}
