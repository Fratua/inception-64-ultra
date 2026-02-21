// ABOUTME: Bridge between gate-level simulation and JavaScript memory simulator.
// ABOUTME: Monitors DRAM interface signals and drives memory responses.

import { StateManager } from '../core/simulation/StateManager';
import { MemorySimulator, DramCommandType } from './MemorySimulator';
import { SignalState } from '../core/simulation/GateTypes';

/**
 * DRAM request state captured from the simulation.
 */
export interface DramRequest {
  valid: boolean;
  cmdType: DramCommandType;
  addr: bigint;
  writeData?: Uint8Array;
  ready: boolean;
}

/**
 * DRAM response to send to the simulation.
 */
export interface DramResponse {
  valid: boolean;
  data: Uint8Array;
}

/**
 * Signal names for the DRAM interface as defined in cpu_top.igdl.
 */
const DRAM_SIGNALS = {
  // Outputs from CPU (inputs to memory)
  cmdValid: 'dram_cmd_valid',
  cmdType: 'dram_cmd_type',    // [2:0]
  addr: 'dram_addr',           // [63:0]
  writeData: 'dram_write_data', // [511:0]

  // Inputs to CPU (outputs from memory)
  cmdReady: 'dram_cmd_ready',
  respValid: 'dram_resp_valid',
  respData: 'dram_resp_data',   // [511:0]
};

/**
 * Bridge between the gate-level CPU simulation and the JavaScript memory.
 * Monitors DRAM interface signals and provides memory responses.
 */
export class MemoryInterface {
  private stateManager: StateManager;
  private memory: MemorySimulator;

  // Pending response tracking
  private pendingResponse: DramResponse | null = null;
  private responseDelayCycles: number;
  private currentDelay: number = 0;

  // Statistics
  private stats = {
    requestsReceived: 0,
    responsesDelivered: 0,
    reads: 0,
    writes: 0,
  };

  constructor(
    stateManager: StateManager,
    memory: MemorySimulator,
    responseDelayCycles: number = 4
  ) {
    this.stateManager = stateManager;
    this.memory = memory;
    this.responseDelayCycles = responseDelayCycles;
  }

  /**
   * Read the current DRAM request from the CPU.
   */
  async getDramRequest(): Promise<DramRequest> {
    // Read command valid signal
    const cmdValidState = await this.stateManager.getOutput(DRAM_SIGNALS.cmdValid);
    const valid = cmdValidState === SignalState.HIGH;

    if (!valid) {
      return { valid: false, cmdType: 0, addr: 0n, ready: true };
    }

    // Read command type (3 bits)
    const cmdType = await this.readBusValue(DRAM_SIGNALS.cmdType, 3);

    // Read address (64 bits)
    const addr = await this.readBusValue64(DRAM_SIGNALS.addr, 64);

    // Read write data if this is a write command
    let writeData: Uint8Array | undefined;
    if (cmdType === DramCommandType.WRITE || cmdType === DramCommandType.WRITEBACK) {
      writeData = await this.readBusBytes(DRAM_SIGNALS.writeData, 512);
    }

    this.stats.requestsReceived++;

    return {
      valid: true,
      cmdType: cmdType as DramCommandType,
      addr,
      writeData,
      ready: true,
    };
  }

  /**
   * Set the DRAM response signals.
   */
  setDramResponse(response: DramResponse): void {
    // Set response valid
    this.stateManager.setInput(
      DRAM_SIGNALS.respValid,
      response.valid ? SignalState.HIGH : SignalState.LOW
    );

    if (response.valid && response.data) {
      // Set response data (512 bits = 64 bytes)
      this.writeBusBytes(DRAM_SIGNALS.respData, response.data, 512);
    }
  }

  /**
   * Set the command ready signal (backpressure).
   */
  setCommandReady(ready: boolean): void {
    this.stateManager.setInput(
      DRAM_SIGNALS.cmdReady,
      ready ? SignalState.HIGH : SignalState.LOW
    );
  }

  /**
   * Process one cycle of memory interface activity.
   * Returns true if a response was delivered this cycle.
   */
  async processCycle(): Promise<boolean> {
    // Check for pending response
    if (this.pendingResponse) {
      this.currentDelay--;
      if (this.currentDelay <= 0) {
        this.setDramResponse(this.pendingResponse);
        this.pendingResponse = null;
        this.stats.responsesDelivered++;
        return true;
      }
      // Clear response valid while waiting
      this.setDramResponse({ valid: false, data: new Uint8Array(64) });
      return false;
    }

    // Check for new request
    const request = await this.getDramRequest();
    if (request.valid) {
      await this.handleRequest(request);
      return false;
    }

    // No activity - clear response valid
    this.setDramResponse({ valid: false, data: new Uint8Array(64) });
    return false;
  }

  /**
   * Handle a DRAM request from the CPU.
   */
  private async handleRequest(request: DramRequest): Promise<void> {
    switch (request.cmdType) {
      case DramCommandType.READ:
      case DramCommandType.READ_EXCLUSIVE:
      case DramCommandType.PREFETCH: {
        // Read from memory
        const data = this.memory.handleDramRequest(request.addr, request.cmdType);
        this.pendingResponse = { valid: true, data };
        this.currentDelay = this.responseDelayCycles;
        this.stats.reads++;
        break;
      }

      case DramCommandType.WRITE:
      case DramCommandType.WRITEBACK: {
        // Write to memory
        if (request.writeData) {
          // Create a full mask (all bytes valid)
          const mask = new Uint8Array(64).fill(0xFF);
          this.memory.handleDramWrite(request.addr, request.writeData, mask);
        }
        // Writes complete immediately (write-through)
        this.pendingResponse = { valid: true, data: new Uint8Array(64) };
        this.currentDelay = 1;
        this.stats.writes++;
        break;
      }
    }
  }

  /**
   * Read a multi-bit bus value as a number.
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
   * Read a 64-bit bus value as a bigint.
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

  /**
   * Read a wide bus as bytes.
   */
  private async readBusBytes(baseName: string, bitWidth: number): Promise<Uint8Array> {
    const bytes = new Uint8Array(bitWidth / 8);
    for (let byteIdx = 0; byteIdx < bytes.length; byteIdx++) {
      let byteValue = 0;
      for (let bitIdx = 0; bitIdx < 8; bitIdx++) {
        const signalName = `${baseName}[${byteIdx * 8 + bitIdx}]`;
        try {
          const state = await this.stateManager.getOutput(signalName);
          if (state === SignalState.HIGH) {
            byteValue |= 1 << bitIdx;
          }
        } catch {
          // Signal not found, treat as 0
        }
      }
      bytes[byteIdx] = byteValue;
    }
    return bytes;
  }

  /**
   * Write bytes to a wide bus.
   */
  private writeBusBytes(baseName: string, data: Uint8Array, bitWidth: number): void {
    for (let byteIdx = 0; byteIdx < Math.min(data.length, bitWidth / 8); byteIdx++) {
      const byteValue = data[byteIdx]!;
      for (let bitIdx = 0; bitIdx < 8; bitIdx++) {
        const signalName = `${baseName}[${byteIdx * 8 + bitIdx}]`;
        const bitValue = (byteValue >> bitIdx) & 1;
        try {
          this.stateManager.setInput(
            signalName,
            bitValue ? SignalState.HIGH : SignalState.LOW
          );
        } catch {
          // Signal not found, ignore
        }
      }
    }
  }

  /**
   * Get interface statistics.
   */
  getStats(): typeof this.stats {
    return { ...this.stats };
  }

  /**
   * Reset statistics.
   */
  resetStats(): void {
    this.stats = {
      requestsReceived: 0,
      responsesDelivered: 0,
      reads: 0,
      writes: 0,
    };
  }

  /**
   * Check if there's a pending response.
   */
  hasPendingResponse(): boolean {
    return this.pendingResponse !== null;
  }

  /**
   * Get the underlying memory simulator.
   */
  getMemory(): MemorySimulator {
    return this.memory;
  }
}
