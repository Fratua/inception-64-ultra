// ABOUTME: CPU event sonification mapping specific sounds to CPU events.
// ABOUTME: Provides audio feedback for cache, branch, memory, and pipeline events.

import { AudioEngine, SoundCategory } from './AudioEngine';

/**
 * CPU event types for audio feedback.
 */
export enum CPUEventType {
  // Clock events
  CLOCK_TICK = 'clock_tick',

  // Cache events
  CACHE_L1_HIT = 'cache_l1_hit',
  CACHE_L1_MISS = 'cache_l1_miss',
  CACHE_L2_HIT = 'cache_l2_hit',
  CACHE_L2_MISS = 'cache_l2_miss',
  CACHE_L3_HIT = 'cache_l3_hit',
  CACHE_L3_MISS = 'cache_l3_miss',
  CACHE_EVICTION = 'cache_eviction',
  CACHE_WRITEBACK = 'cache_writeback',

  // Branch events
  BRANCH_TAKEN = 'branch_taken',
  BRANCH_NOT_TAKEN = 'branch_not_taken',
  BRANCH_MISPREDICT = 'branch_mispredict',
  BRANCH_CORRECT = 'branch_correct',

  // Memory events
  MEMORY_LOAD = 'memory_load',
  MEMORY_STORE = 'memory_store',
  MEMORY_DRAM_ACCESS = 'memory_dram_access',
  TLB_HIT = 'tlb_hit',
  TLB_MISS = 'tlb_miss',
  PAGE_WALK = 'page_walk',

  // Pipeline events
  PIPELINE_STALL = 'pipeline_stall',
  PIPELINE_FLUSH = 'pipeline_flush',
  INSTRUCTION_ISSUE = 'instruction_issue',
  INSTRUCTION_COMMIT = 'instruction_commit',
  ROB_FULL = 'rob_full',
  IQ_FULL = 'iq_full',

  // Exception events
  EXCEPTION_TRAP = 'exception_trap',
  EXCEPTION_INTERRUPT = 'exception_interrupt',
  EXCEPTION_PAGE_FAULT = 'exception_page_fault',

  // Vector events
  VECTOR_OP = 'vector_op',
  VECTOR_LOAD = 'vector_load',
  VECTOR_STORE = 'vector_store',

  // Atomic events
  ATOMIC_SUCCESS = 'atomic_success',
  ATOMIC_FAIL = 'atomic_fail',
}

/**
 * Sound definition for a CPU event.
 */
interface SoundDefinition {
  /** Sound category */
  category: SoundCategory;
  /** Sound type */
  type: 'tone' | 'noise' | 'chord';
  /** Base frequency (for tone) or frequencies (for chord) */
  frequency?: number;
  frequencies?: number[];
  /** Duration in seconds */
  duration: number;
  /** Oscillator type */
  oscType?: OscillatorType;
  /** Volume (0-1) */
  volume: number;
  /** Attack time in seconds */
  attack?: number;
  /** Decay time in seconds */
  decay?: number;
  /** Noise highpass filter */
  highpass?: number;
  /** Noise lowpass filter */
  lowpass?: number;
  /** Pitch variation by value */
  pitchByValue?: boolean;
}

/**
 * Sound definitions for each CPU event.
 */
const SOUND_DEFINITIONS: Record<CPUEventType, SoundDefinition> = {
  // Clock tick - soft click
  [CPUEventType.CLOCK_TICK]: {
    category: SoundCategory.CLOCK,
    type: 'noise',
    duration: 0.02,
    volume: 0.1,
    highpass: 4000,
    lowpass: 8000,
    attack: 0.001,
    decay: 0.01,
  },

  // Cache L1 hit - pleasant high chime
  [CPUEventType.CACHE_L1_HIT]: {
    category: SoundCategory.CACHE,
    type: 'tone',
    frequency: 880, // A5
    duration: 0.08,
    oscType: 'sine',
    volume: 0.25,
    attack: 0.005,
    decay: 0.05,
  },

  // Cache L1 miss - lower tone
  [CPUEventType.CACHE_L1_MISS]: {
    category: SoundCategory.CACHE,
    type: 'tone',
    frequency: 330, // E4
    duration: 0.1,
    oscType: 'triangle',
    volume: 0.3,
    attack: 0.01,
    decay: 0.06,
  },

  // Cache L2 hit - medium chime
  [CPUEventType.CACHE_L2_HIT]: {
    category: SoundCategory.CACHE,
    type: 'tone',
    frequency: 660, // E5
    duration: 0.1,
    oscType: 'sine',
    volume: 0.2,
    attack: 0.01,
    decay: 0.06,
  },

  // Cache L2 miss - low tone
  [CPUEventType.CACHE_L2_MISS]: {
    category: SoundCategory.CACHE,
    type: 'tone',
    frequency: 220, // A3
    duration: 0.12,
    oscType: 'triangle',
    volume: 0.3,
    attack: 0.01,
    decay: 0.08,
  },

  // Cache L3 hit - medium-low chime
  [CPUEventType.CACHE_L3_HIT]: {
    category: SoundCategory.CACHE,
    type: 'tone',
    frequency: 440, // A4
    duration: 0.12,
    oscType: 'sine',
    volume: 0.2,
    attack: 0.01,
    decay: 0.08,
  },

  // Cache L3 miss - low thud
  [CPUEventType.CACHE_L3_MISS]: {
    category: SoundCategory.CACHE,
    type: 'tone',
    frequency: 110, // A2
    duration: 0.15,
    oscType: 'sine',
    volume: 0.4,
    attack: 0.01,
    decay: 0.1,
  },

  // Cache eviction - soft descending tone
  [CPUEventType.CACHE_EVICTION]: {
    category: SoundCategory.CACHE,
    type: 'tone',
    frequency: 400,
    duration: 0.1,
    oscType: 'triangle',
    volume: 0.2,
    attack: 0.01,
    decay: 0.08,
  },

  // Cache writeback - soft pop
  [CPUEventType.CACHE_WRITEBACK]: {
    category: SoundCategory.CACHE,
    type: 'noise',
    duration: 0.05,
    volume: 0.2,
    highpass: 2000,
    lowpass: 6000,
    attack: 0.001,
    decay: 0.03,
  },

  // Branch taken - rising tone
  [CPUEventType.BRANCH_TAKEN]: {
    category: SoundCategory.BRANCH,
    type: 'tone',
    frequency: 523, // C5
    duration: 0.06,
    oscType: 'sine',
    volume: 0.2,
    attack: 0.005,
    decay: 0.04,
  },

  // Branch not taken - falling tone
  [CPUEventType.BRANCH_NOT_TAKEN]: {
    category: SoundCategory.BRANCH,
    type: 'tone',
    frequency: 392, // G4
    duration: 0.06,
    oscType: 'sine',
    volume: 0.2,
    attack: 0.005,
    decay: 0.04,
  },

  // Branch mispredict - error buzz
  [CPUEventType.BRANCH_MISPREDICT]: {
    category: SoundCategory.BRANCH,
    type: 'tone',
    frequency: 150,
    duration: 0.15,
    oscType: 'sawtooth',
    volume: 0.35,
    attack: 0.01,
    decay: 0.1,
  },

  // Branch correct prediction - subtle positive tone
  [CPUEventType.BRANCH_CORRECT]: {
    category: SoundCategory.BRANCH,
    type: 'tone',
    frequency: 698, // F5
    duration: 0.04,
    oscType: 'sine',
    volume: 0.1,
    attack: 0.005,
    decay: 0.02,
  },

  // Memory load - soft click
  [CPUEventType.MEMORY_LOAD]: {
    category: SoundCategory.MEMORY,
    type: 'noise',
    duration: 0.03,
    volume: 0.15,
    highpass: 3000,
    lowpass: 7000,
    attack: 0.001,
    decay: 0.02,
  },

  // Memory store - slightly lower click
  [CPUEventType.MEMORY_STORE]: {
    category: SoundCategory.MEMORY,
    type: 'noise',
    duration: 0.04,
    volume: 0.15,
    highpass: 2000,
    lowpass: 5000,
    attack: 0.001,
    decay: 0.025,
  },

  // DRAM access - deeper rumble
  [CPUEventType.MEMORY_DRAM_ACCESS]: {
    category: SoundCategory.MEMORY,
    type: 'noise',
    duration: 0.1,
    volume: 0.25,
    highpass: 100,
    lowpass: 800,
    attack: 0.02,
    decay: 0.06,
  },

  // TLB hit - quick blip
  [CPUEventType.TLB_HIT]: {
    category: SoundCategory.MEMORY,
    type: 'tone',
    frequency: 1200,
    duration: 0.03,
    oscType: 'sine',
    volume: 0.1,
    attack: 0.002,
    decay: 0.02,
  },

  // TLB miss - lower blip
  [CPUEventType.TLB_MISS]: {
    category: SoundCategory.MEMORY,
    type: 'tone',
    frequency: 600,
    duration: 0.05,
    oscType: 'triangle',
    volume: 0.2,
    attack: 0.005,
    decay: 0.03,
  },

  // Page walk - descending tones
  [CPUEventType.PAGE_WALK]: {
    category: SoundCategory.MEMORY,
    type: 'chord',
    frequencies: [400, 350, 300, 250],
    duration: 0.2,
    oscType: 'sine',
    volume: 0.2,
    attack: 0.01,
    decay: 0.15,
  },

  // Pipeline stall - pulse/dim sound
  [CPUEventType.PIPELINE_STALL]: {
    category: SoundCategory.PIPELINE,
    type: 'tone',
    frequency: 200,
    duration: 0.08,
    oscType: 'sine',
    volume: 0.2,
    attack: 0.01,
    decay: 0.05,
  },

  // Pipeline flush - swoosh
  [CPUEventType.PIPELINE_FLUSH]: {
    category: SoundCategory.PIPELINE,
    type: 'noise',
    duration: 0.2,
    volume: 0.4,
    highpass: 500,
    lowpass: 4000,
    attack: 0.01,
    decay: 0.15,
  },

  // Instruction issue - subtle tick
  [CPUEventType.INSTRUCTION_ISSUE]: {
    category: SoundCategory.PIPELINE,
    type: 'tone',
    frequency: 1000,
    duration: 0.02,
    oscType: 'sine',
    volume: 0.05,
    attack: 0.002,
    decay: 0.015,
  },

  // Instruction commit - soft pop
  [CPUEventType.INSTRUCTION_COMMIT]: {
    category: SoundCategory.PIPELINE,
    type: 'noise',
    duration: 0.025,
    volume: 0.1,
    highpass: 4000,
    lowpass: 10000,
    attack: 0.001,
    decay: 0.015,
  },

  // ROB full - warning tone
  [CPUEventType.ROB_FULL]: {
    category: SoundCategory.PIPELINE,
    type: 'tone',
    frequency: 300,
    duration: 0.1,
    oscType: 'square',
    volume: 0.25,
    attack: 0.01,
    decay: 0.06,
  },

  // IQ full - warning tone (slightly different)
  [CPUEventType.IQ_FULL]: {
    category: SoundCategory.PIPELINE,
    type: 'tone',
    frequency: 350,
    duration: 0.1,
    oscType: 'square',
    volume: 0.25,
    attack: 0.01,
    decay: 0.06,
  },

  // Exception trap - alert tone
  [CPUEventType.EXCEPTION_TRAP]: {
    category: SoundCategory.EXCEPTION,
    type: 'chord',
    frequencies: [440, 554, 659], // A minor chord
    duration: 0.3,
    oscType: 'triangle',
    volume: 0.4,
    attack: 0.01,
    decay: 0.2,
  },

  // Exception interrupt - different alert
  [CPUEventType.EXCEPTION_INTERRUPT]: {
    category: SoundCategory.EXCEPTION,
    type: 'tone',
    frequency: 800,
    duration: 0.15,
    oscType: 'square',
    volume: 0.35,
    attack: 0.005,
    decay: 0.1,
  },

  // Page fault - low warning
  [CPUEventType.EXCEPTION_PAGE_FAULT]: {
    category: SoundCategory.EXCEPTION,
    type: 'tone',
    frequency: 180,
    duration: 0.25,
    oscType: 'sawtooth',
    volume: 0.4,
    attack: 0.02,
    decay: 0.15,
  },

  // Vector operation - chord
  [CPUEventType.VECTOR_OP]: {
    category: SoundCategory.VECTOR,
    type: 'chord',
    frequencies: [523, 659, 784], // C major chord
    duration: 0.08,
    oscType: 'sine',
    volume: 0.25,
    attack: 0.005,
    decay: 0.05,
  },

  // Vector load - wide sound
  [CPUEventType.VECTOR_LOAD]: {
    category: SoundCategory.VECTOR,
    type: 'chord',
    frequencies: [440, 550, 660, 770],
    duration: 0.1,
    oscType: 'sine',
    volume: 0.2,
    attack: 0.01,
    decay: 0.07,
  },

  // Vector store - wide descending
  [CPUEventType.VECTOR_STORE]: {
    category: SoundCategory.VECTOR,
    type: 'chord',
    frequencies: [770, 660, 550, 440],
    duration: 0.1,
    oscType: 'sine',
    volume: 0.2,
    attack: 0.01,
    decay: 0.07,
  },

  // Atomic success - positive confirmation
  [CPUEventType.ATOMIC_SUCCESS]: {
    category: SoundCategory.MEMORY,
    type: 'chord',
    frequencies: [523, 659], // C5, E5
    duration: 0.08,
    oscType: 'sine',
    volume: 0.25,
    attack: 0.005,
    decay: 0.05,
  },

  // Atomic fail - negative tone
  [CPUEventType.ATOMIC_FAIL]: {
    category: SoundCategory.MEMORY,
    type: 'tone',
    frequency: 250,
    duration: 0.1,
    oscType: 'triangle',
    volume: 0.3,
    attack: 0.01,
    decay: 0.07,
  },
};

/**
 * CPU Event Sound Manager.
 *
 * Provides high-level interface for playing CPU event sounds.
 */
export class CPUEventSounds {
  private engine: AudioEngine;

  constructor(engine: AudioEngine) {
    this.engine = engine;
  }

  /**
   * Play sound for a CPU event.
   */
  play(event: CPUEventType, value?: number): void {
    const def = SOUND_DEFINITIONS[event];
    if (!def) {
      return;
    }

    const soundId = event;

    switch (def.type) {
      case 'tone':
        if (def.frequency !== undefined) {
          // Optionally modify pitch based on value
          let freq = def.frequency;
          if (def.pitchByValue && value !== undefined) {
            // Scale frequency based on value (e.g., address)
            freq = def.frequency * (1 + (value % 100) / 200);
          }

          this.engine.playTone(soundId, def.category, freq, def.duration, {
            type: def.oscType,
            attack: def.attack,
            decay: def.decay,
            volume: def.volume,
          });
        }
        break;

      case 'noise':
        this.engine.playNoise(soundId, def.category, def.duration, {
          highpass: def.highpass,
          lowpass: def.lowpass,
          volume: def.volume,
          attack: def.attack,
          decay: def.decay,
        });
        break;

      case 'chord':
        if (def.frequencies) {
          this.engine.playChord(
            soundId,
            def.category,
            def.frequencies,
            def.duration,
            {
              type: def.oscType,
              attack: def.attack,
              decay: def.decay,
              volume: def.volume,
            }
          );
        }
        break;
    }
  }

  /**
   * Convenience methods for common events.
   */
  clockTick(): void {
    this.play(CPUEventType.CLOCK_TICK);
  }

  cacheHit(level: 1 | 2 | 3): void {
    switch (level) {
      case 1:
        this.play(CPUEventType.CACHE_L1_HIT);
        break;
      case 2:
        this.play(CPUEventType.CACHE_L2_HIT);
        break;
      case 3:
        this.play(CPUEventType.CACHE_L3_HIT);
        break;
    }
  }

  cacheMiss(level: 1 | 2 | 3): void {
    switch (level) {
      case 1:
        this.play(CPUEventType.CACHE_L1_MISS);
        break;
      case 2:
        this.play(CPUEventType.CACHE_L2_MISS);
        break;
      case 3:
        this.play(CPUEventType.CACHE_L3_MISS);
        break;
    }
  }

  branchTaken(): void {
    this.play(CPUEventType.BRANCH_TAKEN);
  }

  branchNotTaken(): void {
    this.play(CPUEventType.BRANCH_NOT_TAKEN);
  }

  branchMispredict(): void {
    this.play(CPUEventType.BRANCH_MISPREDICT);
  }

  pipelineFlush(): void {
    this.play(CPUEventType.PIPELINE_FLUSH);
  }

  exception(): void {
    this.play(CPUEventType.EXCEPTION_TRAP);
  }

  vectorOp(): void {
    this.play(CPUEventType.VECTOR_OP);
  }
}

/**
 * Create CPU event sounds manager.
 */
export function createCPUEventSounds(engine: AudioEngine): CPUEventSounds {
  return new CPUEventSounds(engine);
}
