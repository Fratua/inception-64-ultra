// ABOUTME: Probes architectural register values from the gate-level CPU simulation.
// ABOUTME: Maps physical registers back to architectural state via RAT.

import { StateManager } from '../core/simulation/StateManager';
import { SignalState } from '../core/simulation/GateTypes';

/**
 * Register names for RISC-V.
 */
export const REGISTER_NAMES = [
  'zero', 'ra', 'sp', 'gp', 'tp', 't0', 't1', 't2',
  's0', 's1', 'a0', 'a1', 'a2', 'a3', 'a4', 'a5',
  'a6', 'a7', 's2', 's3', 's4', 's5', 's6', 's7',
  's8', 's9', 's10', 's11', 't3', 't4', 't5', 't6',
] as const;

/**
 * FP register names.
 */
export const FP_REGISTER_NAMES = [
  'ft0', 'ft1', 'ft2', 'ft3', 'ft4', 'ft5', 'ft6', 'ft7',
  'fs0', 'fs1', 'fa0', 'fa1', 'fa2', 'fa3', 'fa4', 'fa5',
  'fa6', 'fa7', 'fs2', 'fs3', 'fs4', 'fs5', 'fs6', 'fs7',
  'fs8', 'fs9', 'fs10', 'fs11', 'ft8', 'ft9', 'ft10', 'ft11',
] as const;

/**
 * Snapshot of architectural register state.
 */
export interface RegisterSnapshot {
  /** Integer registers x0-x31 */
  integer: bigint[];
  /** Floating-point registers f0-f31 */
  fp: bigint[];
  /** Program counter */
  pc: bigint;
  /** Thread ID this snapshot belongs to */
  threadId: number;
}

/**
 * Probes for reading register values from the CPU simulation.
 * The CPU uses a physical register file with a register alias table (RAT)
 * to map architectural registers to physical registers.
 */
export class RegisterProbe {
  private stateManager: StateManager;

  // Signal name patterns for the register file
  // These match the hierarchy in cpu_core.igdl
  private readonly PRF_BASE = 'core.prf.int_prf';
  private readonly RAT_BASE = 'core.rename.rat';
  private readonly PC_BASE = 'pc_thread_';

  constructor(stateManager: StateManager) {
    this.stateManager = stateManager;
  }

  /**
   * Read integer register values for a thread.
   */
  async readIntegerRegisters(threadId: number = 0): Promise<bigint[]> {
    const registers: bigint[] = new Array(32).fill(0n);

    // x0 is always zero
    registers[0] = 0n;

    // For each architectural register, look up physical register via RAT
    // then read from PRF
    for (let arch = 1; arch < 32; arch++) {
      try {
        registers[arch] = await this.readArchitecturalRegister(arch, threadId);
      } catch {
        // If we can't read, leave as 0
        registers[arch] = 0n;
      }
    }

    return registers;
  }

  /**
   * Read a single architectural register.
   */
  async readArchitecturalRegister(archReg: number, threadId: number = 0): Promise<bigint> {
    if (archReg === 0) return 0n;

    // Try to read via RAT -> PRF mapping
    try {
      const physReg = await this.readRATEntry(archReg, threadId);
      return await this.readPhysicalRegister(physReg);
    } catch {
      // Fallback: try direct architectural register read if available
      return await this.readDirectRegister(archReg, threadId);
    }
  }

  /**
   * Read the RAT entry for an architectural register.
   */
  private async readRATEntry(archReg: number, threadId: number): Promise<number> {
    // RAT entry format: rat_entry_t<thread>_x<arch>[bits]
    // Physical register index is typically 7 bits (for 128 physical registers)
    const baseName = `${this.RAT_BASE}.rat_t${threadId}_x${archReg}`;
    return await this.readBusValue(baseName, 7);
  }

  /**
   * Read a physical register from the PRF.
   */
  private async readPhysicalRegister(physReg: number): Promise<bigint> {
    // PRF entry format: prf_data_p<phys>[bit]
    const baseName = `${this.PRF_BASE}.prf_data_p${physReg}`;
    return await this.readBusValue64(baseName, 64);
  }

  /**
   * Fallback: read register value directly from architectural state.
   * Some designs expose architectural registers directly.
   */
  private async readDirectRegister(archReg: number, threadId: number): Promise<bigint> {
    // Try various naming conventions
    const patterns = [
      `core.arch_regs_t${threadId}.x${archReg}`,
      `core.thread_state_t${threadId}.x${archReg}`,
      `x${archReg}_t${threadId}`,
    ];

    for (const pattern of patterns) {
      try {
        return await this.readBusValue64(pattern, 64);
      } catch {
        continue;
      }
    }

    throw new Error(`Cannot read architectural register x${archReg} for thread ${threadId}`);
  }

  /**
   * Read the program counter for a thread.
   */
  async readPC(threadId: number = 0): Promise<bigint> {
    const baseName = `${this.PC_BASE}${threadId}`;
    return await this.readBusValue64(baseName, 64);
  }

  /**
   * Read floating-point registers for a thread.
   */
  async readFPRegisters(threadId: number = 0): Promise<bigint[]> {
    const registers: bigint[] = new Array(32).fill(0n);

    for (let i = 0; i < 32; i++) {
      try {
        registers[i] = await this.readFPRegister(i, threadId);
      } catch {
        registers[i] = 0n;
      }
    }

    return registers;
  }

  /**
   * Read a single FP register.
   */
  async readFPRegister(fpReg: number, threadId: number = 0): Promise<bigint> {
    // Try RAT -> PRF mapping for FP
    try {
      const baseName = `core.prf.fp_prf.prf_data_f${fpReg}`;
      return await this.readBusValue64(baseName, 64);
    } catch {
      return 0n;
    }
  }

  /**
   * Get a complete register snapshot.
   */
  async snapshot(threadId: number = 0): Promise<RegisterSnapshot> {
    const [integer, fp, pc] = await Promise.all([
      this.readIntegerRegisters(threadId),
      this.readFPRegisters(threadId),
      this.readPC(threadId),
    ]);

    return { integer, fp, pc, threadId };
  }

  /**
   * Format a register snapshot as a string.
   */
  formatSnapshot(snapshot: RegisterSnapshot): string {
    const lines: string[] = [];
    lines.push(`Thread ${snapshot.threadId} Registers:`);
    lines.push(`PC: 0x${snapshot.pc.toString(16).padStart(16, '0')}`);
    lines.push('');
    lines.push('Integer Registers:');

    for (let i = 0; i < 32; i += 4) {
      const row = [];
      for (let j = 0; j < 4 && i + j < 32; j++) {
        const reg = i + j;
        const name = REGISTER_NAMES[reg]!.padEnd(4);
        const value = snapshot.integer[reg]!.toString(16).padStart(16, '0');
        row.push(`${name}(x${reg.toString().padStart(2)}): 0x${value}`);
      }
      lines.push(row.join('  '));
    }

    return lines.join('\n');
  }

  /**
   * Read a multi-bit bus value as number.
   */
  private async readBusValue(baseName: string, bitWidth: number): Promise<number> {
    let value = 0;
    for (let i = 0; i < bitWidth; i++) {
      const signalName = `${baseName}[${i}]`;
      try {
        const state = await this.stateManager.getOutput(signalName);
        if (state === SignalState.HIGH) {
          value |= 1 << i;
        }
      } catch {
        // Signal not found, treat as 0
      }
    }
    return value;
  }

  /**
   * Read a 64-bit bus value as bigint.
   */
  private async readBusValue64(baseName: string, bitWidth: number): Promise<bigint> {
    let value = 0n;
    for (let i = 0; i < bitWidth; i++) {
      const signalName = `${baseName}[${i}]`;
      try {
        const state = await this.stateManager.getOutput(signalName);
        if (state === SignalState.HIGH) {
          value |= 1n << BigInt(i);
        }
      } catch {
        // Signal not found, treat as 0
      }
    }
    return value;
  }
}

/**
 * Pipeline state for debugging.
 */
export interface PipelineState {
  /** Number of instructions in fetch stage */
  fetchOccupancy: number;
  /** Number of instructions in decode stage */
  decodeOccupancy: number;
  /** Number of instructions in rename stage */
  renameOccupancy: number;
  /** Number of instructions in issue queues */
  issueQueueOccupancy: number;
  /** Number of instructions in ROB */
  robOccupancy: number;
  /** Current stall reasons */
  stallReasons: string[];
}

/**
 * Probes for monitoring pipeline state.
 */
export class PipelineProbe {
  private stateManager: StateManager;

  constructor(stateManager: StateManager) {
    this.stateManager = stateManager;
  }

  /**
   * Get the current pipeline state.
   */
  async getState(): Promise<PipelineState> {
    // Read various occupancy counters from the pipeline stages
    const [
      fetchOccupancy,
      decodeOccupancy,
      renameOccupancy,
      issueQueueOccupancy,
      robOccupancy,
    ] = await Promise.all([
      this.readOccupancy('core.fetch.occupancy', 4),
      this.readOccupancy('core.decode.occupancy', 4),
      this.readOccupancy('core.rename.occupancy', 4),
      this.readOccupancy('core.issue.occupancy', 8),
      this.readOccupancy('core.rob.count', 8),
    ]);

    const stallReasons = await this.readStallReasons();

    return {
      fetchOccupancy,
      decodeOccupancy,
      renameOccupancy,
      issueQueueOccupancy,
      robOccupancy,
      stallReasons,
    };
  }

  /**
   * Read an occupancy counter.
   */
  private async readOccupancy(baseName: string, bitWidth: number): Promise<number> {
    let value = 0;
    for (let i = 0; i < bitWidth; i++) {
      const signalName = `${baseName}[${i}]`;
      try {
        const state = await this.stateManager.getOutput(signalName);
        if (state === SignalState.HIGH) {
          value |= 1 << i;
        }
      } catch {
        // Signal not found, treat as 0
      }
    }
    return value;
  }

  /**
   * Read current stall reasons.
   */
  private async readStallReasons(): Promise<string[]> {
    const reasons: string[] = [];

    const stallSignals = [
      { signal: 'core.stall_icache_miss', reason: 'I-Cache Miss' },
      { signal: 'core.stall_dcache_miss', reason: 'D-Cache Miss' },
      { signal: 'core.stall_rob_full', reason: 'ROB Full' },
      { signal: 'core.stall_iq_full', reason: 'Issue Queue Full' },
      { signal: 'core.stall_lq_full', reason: 'Load Queue Full' },
      { signal: 'core.stall_sq_full', reason: 'Store Queue Full' },
      { signal: 'core.stall_branch_mispred', reason: 'Branch Misprediction' },
    ];

    for (const { signal, reason } of stallSignals) {
      try {
        const state = await this.stateManager.getOutput(signal);
        if (state === SignalState.HIGH) {
          reasons.push(reason);
        }
      } catch {
        // Signal not found, ignore
      }
    }

    return reasons;
  }

  /**
   * Format pipeline state as a string.
   */
  formatState(state: PipelineState): string {
    const lines: string[] = [];
    lines.push('Pipeline State:');
    lines.push(`  Fetch:       ${state.fetchOccupancy} instructions`);
    lines.push(`  Decode:      ${state.decodeOccupancy} instructions`);
    lines.push(`  Rename:      ${state.renameOccupancy} instructions`);
    lines.push(`  Issue Queue: ${state.issueQueueOccupancy} entries`);
    lines.push(`  ROB:         ${state.robOccupancy} entries`);

    if (state.stallReasons.length > 0) {
      lines.push(`  Stalls: ${state.stallReasons.join(', ')}`);
    } else {
      lines.push('  Stalls: None');
    }

    return lines.join('\n');
  }
}
