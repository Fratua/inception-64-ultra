// ABOUTME: Audio mixer for advanced sound control and effects.
// ABOUTME: Provides EQ, compression, reverb, and spatial audio features.

import { AudioEngine, SoundCategory } from './AudioEngine';

/**
 * Mixer channel configuration.
 */
export interface MixerChannelConfig {
  /** Channel volume (0-1) */
  volume: number;
  /** Pan position (-1 left, 0 center, 1 right) */
  pan: number;
  /** Muted state */
  muted: boolean;
  /** Solo state */
  solo: boolean;
  /** Low EQ gain in dB (-12 to 12) */
  eqLow: number;
  /** Mid EQ gain in dB (-12 to 12) */
  eqMid: number;
  /** High EQ gain in dB (-12 to 12) */
  eqHigh: number;
}

/**
 * Default mixer channel configuration.
 */
const DEFAULT_CHANNEL_CONFIG: MixerChannelConfig = {
  volume: 1.0,
  pan: 0,
  muted: false,
  solo: false,
  eqLow: 0,
  eqMid: 0,
  eqHigh: 0,
};

/**
 * Mixer channel with audio nodes.
 */
interface MixerChannel {
  config: MixerChannelConfig;
  inputGain: GainNode | null;
  panNode: StereoPannerNode | null;
  lowEQ: BiquadFilterNode | null;
  midEQ: BiquadFilterNode | null;
  highEQ: BiquadFilterNode | null;
  outputGain: GainNode | null;
}

/**
 * Audio Mixer.
 *
 * Provides advanced mixing capabilities:
 * - Per-category EQ
 * - Panning
 * - Solo/mute
 * - Master compression
 * - Optional reverb
 */
export class AudioMixer {
  private audioContext: AudioContext | null = null;
  private channels: Map<SoundCategory, MixerChannel> = new Map();
  private masterCompressor: DynamicsCompressorNode | null = null;
  private masterLimiter: DynamicsCompressorNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private reverbGain: GainNode | null = null;
  private dryGain: GainNode | null = null;
  private masterOutput: GainNode | null = null;
  private reverbEnabled: boolean = false;
  private reverbMix: number = 0.2;
  private initialized: boolean = false;

  /**
   * Initialize the mixer with an audio context.
   */
  async initialize(audioContext: AudioContext): Promise<boolean> {
    if (this.initialized) {
      return true;
    }

    try {
      this.audioContext = audioContext;

      // Create master output chain
      this.masterOutput = audioContext.createGain();
      this.masterOutput.gain.value = 1.0;

      // Create master limiter (prevents clipping)
      this.masterLimiter = audioContext.createDynamicsCompressor();
      this.masterLimiter.threshold.value = -1;
      this.masterLimiter.knee.value = 0;
      this.masterLimiter.ratio.value = 20;
      this.masterLimiter.attack.value = 0.001;
      this.masterLimiter.release.value = 0.1;

      // Create master compressor (gentle bus compression)
      this.masterCompressor = audioContext.createDynamicsCompressor();
      this.masterCompressor.threshold.value = -24;
      this.masterCompressor.knee.value = 30;
      this.masterCompressor.ratio.value = 4;
      this.masterCompressor.attack.value = 0.003;
      this.masterCompressor.release.value = 0.25;

      // Create dry/wet mix for reverb
      this.dryGain = audioContext.createGain();
      this.dryGain.gain.value = 1 - this.reverbMix;

      this.reverbGain = audioContext.createGain();
      this.reverbGain.gain.value = this.reverbEnabled ? this.reverbMix : 0;

      // Connect master chain
      this.masterOutput.connect(this.dryGain);
      this.dryGain.connect(this.masterCompressor);
      this.masterCompressor.connect(this.masterLimiter);
      this.masterLimiter.connect(audioContext.destination);

      // Create reverb (if enabled)
      await this.createReverbNode();

      // Initialize channels for each category
      for (const category of Object.values(SoundCategory)) {
        this.createChannel(category);
      }

      this.initialized = true;
      return true;
    } catch (error) {
      console.warn('Failed to initialize audio mixer:', error);
      return false;
    }
  }

  /**
   * Create a simple impulse response for reverb.
   */
  private async createReverbNode(): Promise<void> {
    if (!this.audioContext) {
      return;
    }

    // Create a simple synthetic impulse response
    const sampleRate = this.audioContext.sampleRate;
    const duration = 1.5; // seconds
    const decay = 2.0;
    const length = sampleRate * duration;

    const impulse = this.audioContext.createBuffer(2, length, sampleRate);
    const leftChannel = impulse.getChannelData(0);
    const rightChannel = impulse.getChannelData(1);

    for (let i = 0; i < length; i++) {
      const t = i / sampleRate;
      const envelope = Math.exp(-decay * t);
      // Random noise with exponential decay
      leftChannel[i] = (Math.random() * 2 - 1) * envelope;
      rightChannel[i] = (Math.random() * 2 - 1) * envelope;
    }

    this.reverbNode = this.audioContext.createConvolver();
    this.reverbNode.buffer = impulse;

    // Connect reverb chain
    if (this.masterOutput && this.reverbGain && this.masterCompressor) {
      this.masterOutput.connect(this.reverbNode);
      this.reverbNode.connect(this.reverbGain);
      this.reverbGain.connect(this.masterCompressor);
    }
  }

  /**
   * Create a mixer channel for a category.
   */
  private createChannel(category: SoundCategory): void {
    if (!this.audioContext || !this.masterOutput) {
      return;
    }

    const channel: MixerChannel = {
      config: { ...DEFAULT_CHANNEL_CONFIG },
      inputGain: this.audioContext.createGain(),
      panNode: this.audioContext.createStereoPanner(),
      lowEQ: this.audioContext.createBiquadFilter(),
      midEQ: this.audioContext.createBiquadFilter(),
      highEQ: this.audioContext.createBiquadFilter(),
      outputGain: this.audioContext.createGain(),
    };

    // Configure EQ bands
    channel.lowEQ!.type = 'lowshelf';
    channel.lowEQ!.frequency.value = 320;
    channel.lowEQ!.gain.value = 0;

    channel.midEQ!.type = 'peaking';
    channel.midEQ!.frequency.value = 1000;
    channel.midEQ!.Q.value = 0.5;
    channel.midEQ!.gain.value = 0;

    channel.highEQ!.type = 'highshelf';
    channel.highEQ!.frequency.value = 3200;
    channel.highEQ!.gain.value = 0;

    // Connect channel chain
    channel.inputGain!.connect(channel.lowEQ!);
    channel.lowEQ!.connect(channel.midEQ!);
    channel.midEQ!.connect(channel.highEQ!);
    channel.highEQ!.connect(channel.panNode!);
    channel.panNode!.connect(channel.outputGain!);
    channel.outputGain!.connect(this.masterOutput);

    this.channels.set(category, channel);
  }

  /**
   * Get the input node for a category (for connecting sounds).
   */
  getChannelInput(category: SoundCategory): GainNode | null {
    const channel = this.channels.get(category);
    return channel?.inputGain ?? null;
  }

  /**
   * Set channel volume.
   */
  setChannelVolume(category: SoundCategory, volume: number): void {
    const channel = this.channels.get(category);
    if (channel) {
      channel.config.volume = Math.max(0, Math.min(1, volume));
      this.updateChannelGain(channel);
    }
  }

  /**
   * Get channel volume.
   */
  getChannelVolume(category: SoundCategory): number {
    return this.channels.get(category)?.config.volume ?? 1.0;
  }

  /**
   * Set channel pan (-1 left, 0 center, 1 right).
   */
  setChannelPan(category: SoundCategory, pan: number): void {
    const channel = this.channels.get(category);
    if (channel && channel.panNode) {
      channel.config.pan = Math.max(-1, Math.min(1, pan));
      channel.panNode.pan.value = channel.config.pan;
    }
  }

  /**
   * Get channel pan.
   */
  getChannelPan(category: SoundCategory): number {
    return this.channels.get(category)?.config.pan ?? 0;
  }

  /**
   * Mute/unmute channel.
   */
  setChannelMuted(category: SoundCategory, muted: boolean): void {
    const channel = this.channels.get(category);
    if (channel) {
      channel.config.muted = muted;
      this.updateChannelGain(channel);
    }
  }

  /**
   * Check if channel is muted.
   */
  isChannelMuted(category: SoundCategory): boolean {
    return this.channels.get(category)?.config.muted ?? false;
  }

  /**
   * Solo a channel (mutes all others unless they're also soloed).
   */
  setChannelSolo(category: SoundCategory, solo: boolean): void {
    const channel = this.channels.get(category);
    if (channel) {
      channel.config.solo = solo;
      this.updateAllChannelGains();
    }
  }

  /**
   * Check if channel is soloed.
   */
  isChannelSolo(category: SoundCategory): boolean {
    return this.channels.get(category)?.config.solo ?? false;
  }

  /**
   * Set channel EQ.
   */
  setChannelEQ(
    category: SoundCategory,
    band: 'low' | 'mid' | 'high',
    gainDb: number
  ): void {
    const channel = this.channels.get(category);
    if (!channel) {
      return;
    }

    const clampedGain = Math.max(-12, Math.min(12, gainDb));

    switch (band) {
      case 'low':
        channel.config.eqLow = clampedGain;
        if (channel.lowEQ) {
          channel.lowEQ.gain.value = clampedGain;
        }
        break;
      case 'mid':
        channel.config.eqMid = clampedGain;
        if (channel.midEQ) {
          channel.midEQ.gain.value = clampedGain;
        }
        break;
      case 'high':
        channel.config.eqHigh = clampedGain;
        if (channel.highEQ) {
          channel.highEQ.gain.value = clampedGain;
        }
        break;
    }
  }

  /**
   * Get channel EQ settings.
   */
  getChannelEQ(category: SoundCategory): { low: number; mid: number; high: number } {
    const channel = this.channels.get(category);
    if (!channel) {
      return { low: 0, mid: 0, high: 0 };
    }
    return {
      low: channel.config.eqLow,
      mid: channel.config.eqMid,
      high: channel.config.eqHigh,
    };
  }

  /**
   * Update a single channel's output gain based on mute/solo state.
   */
  private updateChannelGain(channel: MixerChannel): void {
    if (!channel.outputGain) {
      return;
    }

    // Check if any channel is soloed
    let anySolo = false;
    for (const ch of this.channels.values()) {
      if (ch.config.solo) {
        anySolo = true;
        break;
      }
    }

    let gain = channel.config.volume;

    // Handle mute
    if (channel.config.muted) {
      gain = 0;
    }
    // Handle solo (if any channel is soloed, mute non-soloed channels)
    else if (anySolo && !channel.config.solo) {
      gain = 0;
    }

    channel.outputGain.gain.value = gain;
  }

  /**
   * Update all channel gains (for solo changes).
   */
  private updateAllChannelGains(): void {
    for (const channel of this.channels.values()) {
      this.updateChannelGain(channel);
    }
  }

  /**
   * Enable/disable reverb.
   */
  setReverbEnabled(enabled: boolean): void {
    this.reverbEnabled = enabled;
    this.updateReverbMix();
  }

  /**
   * Check if reverb is enabled.
   */
  isReverbEnabled(): boolean {
    return this.reverbEnabled;
  }

  /**
   * Set reverb mix (0-1).
   */
  setReverbMix(mix: number): void {
    this.reverbMix = Math.max(0, Math.min(1, mix));
    this.updateReverbMix();
  }

  /**
   * Get reverb mix.
   */
  getReverbMix(): number {
    return this.reverbMix;
  }

  /**
   * Update reverb wet/dry mix.
   */
  private updateReverbMix(): void {
    if (this.dryGain) {
      this.dryGain.gain.value = 1 - (this.reverbEnabled ? this.reverbMix : 0);
    }
    if (this.reverbGain) {
      this.reverbGain.gain.value = this.reverbEnabled ? this.reverbMix : 0;
    }
  }

  /**
   * Check if mixer is initialized.
   */
  isInitialized(): boolean {
    return this.initialized;
  }

  /**
   * Get all channel configurations.
   */
  getAllChannelConfigs(): Map<SoundCategory, MixerChannelConfig> {
    const configs = new Map<SoundCategory, MixerChannelConfig>();
    for (const [category, channel] of this.channels) {
      configs.set(category, { ...channel.config });
    }
    return configs;
  }

  /**
   * Apply channel configurations.
   */
  applyChannelConfigs(configs: Map<SoundCategory, MixerChannelConfig>): void {
    for (const [category, config] of configs) {
      const channel = this.channels.get(category);
      if (channel) {
        channel.config = { ...config };
        this.setChannelVolume(category, config.volume);
        this.setChannelPan(category, config.pan);
        this.setChannelMuted(category, config.muted);
        this.setChannelEQ(category, 'low', config.eqLow);
        this.setChannelEQ(category, 'mid', config.eqMid);
        this.setChannelEQ(category, 'high', config.eqHigh);
      }
    }
    // Apply solo states last
    for (const [category, config] of configs) {
      this.setChannelSolo(category, config.solo);
    }
  }

  /**
   * Clean up resources.
   */
  dispose(): void {
    this.channels.clear();
    this.masterCompressor = null;
    this.masterLimiter = null;
    this.reverbNode = null;
    this.reverbGain = null;
    this.dryGain = null;
    this.masterOutput = null;
    this.audioContext = null;
    this.initialized = false;
  }
}

/**
 * Create a new audio mixer.
 */
export function createAudioMixer(): AudioMixer {
  return new AudioMixer();
}
