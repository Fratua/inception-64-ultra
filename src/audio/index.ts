// ABOUTME: Audio module exports for CPU event sonification.
// ABOUTME: Provides audio engine, mixer, and CPU event sound mappings.

export {
  AudioEngine,
  createAudioEngine,
  SoundCategory,
  type AudioEngineConfig,
  type CategorySettings,
  DEFAULT_AUDIO_CONFIG,
} from './AudioEngine';

export {
  CPUEventSounds,
  createCPUEventSounds,
  CPUEventType,
} from './CPUEventSounds';

export {
  AudioMixer,
  createAudioMixer,
  type MixerChannelConfig,
} from './AudioMixer';
