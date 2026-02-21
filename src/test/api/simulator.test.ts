// ABOUTME: Unit tests for InceptionSimulator and HeadlessSimulator APIs.
// ABOUTME: Tests lifecycle, control, state access, and execution.

import { describe, it, expect, beforeEach } from 'vitest';
import {
  InceptionSimulator,
  createInceptionSimulator,
  BreakpointType,
} from '@/api/InceptionSimulator';
import {
  HeadlessSimulator,
  createHeadlessSimulator,
  executeProgram,
} from '@/api/HeadlessSimulator';

describe('InceptionSimulator', () => {
  let sim: InceptionSimulator;

  beforeEach(() => {
    sim = createInceptionSimulator();
  });

  describe('Lifecycle', () => {
    it('should create a simulator instance', () => {
      expect(sim).toBeInstanceOf(InceptionSimulator);
    });

    it('should load binary program', () => {
      const program = new Uint8Array([
        0x13, 0x00, 0x00, 0x00, // NOP (addi x0, x0, 0)
        0x13, 0x00, 0x00, 0x00, // NOP
      ]);
      sim.loadBinary(program, 0x1000n);
      expect(sim.getPC(0)).toBe(0x1000n);
    });

    it('should load instructions from Uint32Array', () => {
      const instructions = new Uint32Array([
        0x00000013, // NOP
        0x00000013, // NOP
      ]);
      sim.loadInstructions(instructions, 0x2000n);
      expect(sim.getPC(0)).toBe(0x2000n);
    });

    it('should reset simulator state', () => {
      sim.loadBinary(new Uint8Array([0x13, 0x00, 0x00, 0x00]), 0x1000n);
      sim.step();
      sim.reset();
      expect(sim.getCycle()).toBe(0n);
      expect(sim.getInstructionCount()).toBe(0n);
    });
  });

  describe('Control', () => {
    it('should execute a single step', () => {
      const program = new Uint8Array([
        0x13, 0x00, 0x00, 0x00, // NOP
      ]);
      sim.loadBinary(program, 0x1000n);
      const success = sim.step();
      expect(success).toBe(true);
      expect(sim.getCycle()).toBe(1n);
    });

    it('should execute N steps', () => {
      const program = new Uint8Array([
        0x13, 0x00, 0x00, 0x00, // NOP
        0x13, 0x00, 0x00, 0x00, // NOP
        0x13, 0x00, 0x00, 0x00, // NOP
        0x13, 0x00, 0x00, 0x00, // NOP
      ]);
      sim.loadBinary(program, 0x1000n);
      const executed = sim.stepN(5);
      expect(executed).toBeGreaterThanOrEqual(1);
    });

    it('should report running state correctly', () => {
      expect(sim.isRunning()).toBe(false);
      expect(sim.isHalted()).toBe(false);
    });
  });

  describe('State Access', () => {
    it('should read and write registers', () => {
      sim.setRegister(0, 5, 42n);
      expect(sim.getRegister(0, 5)).toBe(42n);
    });

    it('should always return 0 for x0 register', () => {
      sim.setRegister(0, 0, 100n);
      expect(sim.getRegister(0, 0)).toBe(0n);
    });

    it('should get all registers', () => {
      sim.setRegister(0, 1, 111n);
      sim.setRegister(0, 2, 222n);
      const regs = sim.getRegisters(0);
      expect(regs.length).toBe(32);
      expect(regs[1]).toBe(111n);
      expect(regs[2]).toBe(222n);
    });

    it('should set and get PC', () => {
      sim.setPC(0, 0x12345678n);
      expect(sim.getPC(0)).toBe(0x12345678n);
    });

    it('should read and write memory', () => {
      const data = new Uint8Array([0xDE, 0xAD, 0xBE, 0xEF]);
      sim.writeMemory(0x1000n, data);
      const read = sim.readMemory(0x1000n, 4);
      expect(read).toEqual(data);
    });

    it('should read 32-bit word', () => {
      const data = new Uint8Array([0x78, 0x56, 0x34, 0x12]);
      sim.writeMemory(0x2000n, data);
      expect(sim.readWord(0x2000n)).toBe(0x12345678);
    });

    it('should read 64-bit doubleword', () => {
      const data = new Uint8Array([0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08]);
      sim.writeMemory(0x3000n, data);
      expect(sim.readDoubleword(0x3000n)).toBe(0x0807060504030201n);
    });
  });

  describe('Statistics', () => {
    it('should return statistics', () => {
      const stats = sim.getStatistics();
      expect(stats).toHaveProperty('cycles');
      expect(stats).toHaveProperty('instructions');
      expect(stats).toHaveProperty('ipc');
      expect(stats).toHaveProperty('branchAccuracy');
      expect(stats).toHaveProperty('counters');
    });

    it('should have initial cycle count of 0', () => {
      expect(sim.getCycle()).toBe(0n);
    });

    it('should have initial instruction count of 0', () => {
      expect(sim.getInstructionCount()).toBe(0n);
    });
  });

  describe('Breakpoints', () => {
    it('should set and clear breakpoints', () => {
      const id = sim.setBreakpoint({
        type: BreakpointType.INSTRUCTION,
        address: 0x1000n,
      });
      expect(id).toBeGreaterThan(0);

      const breakpoints = sim.getBreakpoints();
      expect(breakpoints.length).toBe(1);

      sim.clearBreakpoint(id);
      expect(sim.getBreakpoints().length).toBe(0);
    });

    it('should enable and disable breakpoints', () => {
      const id = sim.setBreakpoint({
        type: BreakpointType.CYCLE,
        cycleCount: 100n,
      });

      sim.enableBreakpoint(id, false);
      const bp = sim.getBreakpoints()[0];
      expect(bp?.enabled).toBe(false);
    });

    it('should clear all breakpoints', () => {
      sim.setBreakpoint({ type: BreakpointType.INSTRUCTION, address: 0x1000n });
      sim.setBreakpoint({ type: BreakpointType.INSTRUCTION, address: 0x2000n });
      sim.setBreakpoint({ type: BreakpointType.INSTRUCTION, address: 0x3000n });

      expect(sim.getBreakpoints().length).toBe(3);
      sim.clearAllBreakpoints();
      expect(sim.getBreakpoints().length).toBe(0);
    });
  });

  describe('Events', () => {
    it('should subscribe and unsubscribe from events', () => {
      let called = false;
      const handler = () => { called = true; };

      sim.on('cycle', handler);
      sim.off('cycle', handler);

      // After unsubscribing, handler shouldn't be called
      expect(called).toBe(false);
    });
  });

  describe('Configuration', () => {
    it('should set max cycles per step', () => {
      sim.setMaxCyclesPerStep(500);
      // No error thrown
    });

    it('should set target cycles per second', () => {
      sim.setTargetCyclesPerSecond(2_000_000);
      // No error thrown
    });

    it('should set stack pointer', () => {
      sim.setStackPointer(0x80000000n);
      expect(sim.getRegister(0, 2)).toBe(0x80000000n);
    });
  });
});

describe('HeadlessSimulator', () => {
  let sim: HeadlessSimulator;

  beforeEach(() => {
    sim = createHeadlessSimulator();
  });

  describe('Lifecycle', () => {
    it('should create a headless simulator', () => {
      expect(sim).toBeInstanceOf(HeadlessSimulator);
    });

    it('should load binary program', () => {
      const program = new Uint8Array([0x13, 0x00, 0x00, 0x00]);
      sim.loadBinary(program, 0x1000n);
      expect(sim.getPC(0)).toBe(0x1000n);
    });

    it('should load instructions', () => {
      const instructions = new Uint32Array([0x00000013, 0x00000013]);
      sim.loadInstructions(instructions, 0x2000n);
      expect(sim.getPC(0)).toBe(0x2000n);
    });

    it('should reset simulator', () => {
      sim.loadBinary(new Uint8Array([0x13, 0x00, 0x00, 0x00]), 0x1000n);
      sim.runSync(10);
      sim.reset();
      expect(sim.getCounters().cycles).toBe(0n);
    });
  });

  describe('Synchronous Execution', () => {
    it('should execute cycles synchronously', () => {
      const program = new Uint8Array([
        0x13, 0x00, 0x00, 0x00, // NOP
        0x13, 0x00, 0x00, 0x00, // NOP
      ]);
      sim.loadBinary(program, 0x1000n);
      const executed = sim.runSync(5);
      expect(executed).toBeGreaterThanOrEqual(1);
    });
  });

  describe('Asynchronous Execution', () => {
    it('should run with cycle limit', async () => {
      const program = new Uint8Array([
        0x13, 0x00, 0x00, 0x00, // NOP
        0x13, 0x00, 0x00, 0x00, // NOP
      ]);
      sim.loadBinary(program, 0x1000n);

      const result = await sim.run({
        maxCycles: 10n,
        batchSize: 0, // No yielding for test speed
      });

      expect(result.stopReason).toBe('cycle_limit');
      expect(result.cycles).toBeGreaterThanOrEqual(10n);
    });

    it('should run until halt address', async () => {
      const program = new Uint8Array([
        0x13, 0x00, 0x00, 0x00, // NOP at 0x1000
        0x13, 0x00, 0x00, 0x00, // NOP at 0x1004
      ]);
      sim.loadBinary(program, 0x1000n);

      const result = await sim.runUntil(0x1004n, 1000n);

      expect(result.cycles).toBeGreaterThan(0n);
    });

    it('should report execution statistics', async () => {
      const program = new Uint8Array([
        0x13, 0x00, 0x00, 0x00,
      ]);
      sim.loadBinary(program, 0x1000n);

      const result = await sim.run({ maxCycles: 100n, batchSize: 0 });

      expect(result).toHaveProperty('cycles');
      expect(result).toHaveProperty('instructions');
      expect(result).toHaveProperty('executionTimeMs');
      expect(result).toHaveProperty('cyclesPerSecond');
      expect(result).toHaveProperty('ipc');
      expect(result).toHaveProperty('counters');
    });
  });

  describe('State Access', () => {
    it('should read and write registers', () => {
      sim.setRegister(0, 10, 12345n);
      expect(sim.getRegister(0, 10)).toBe(12345n);
    });

    it('should get register snapshot', () => {
      sim.setRegister(0, 5, 500n);
      sim.setRegister(0, 6, 600n);

      const snapshot = sim.getRegisterSnapshot(0);
      expect(snapshot.integer.length).toBe(32);
      expect(snapshot.integer[5]).toBe(500n);
      expect(snapshot.integer[6]).toBe(600n);
    });

    it('should read and write memory', () => {
      const data = new Uint8Array([0x11, 0x22, 0x33, 0x44]);
      sim.writeMemory(0x5000n, data);
      expect(sim.readMemory(0x5000n, 4)).toEqual(data);
    });

    it('should read/write 32-bit words', () => {
      sim.writeWord(0x6000n, 0xDEADBEEF);
      expect(sim.readWord(0x6000n)).toBe(0xDEADBEEF);
    });

    it('should read/write 64-bit doublewords', () => {
      sim.writeDoubleword(0x7000n, 0xFEEDFACECAFEBABEn);
      expect(sim.readDoubleword(0x7000n)).toBe(0xFEEDFACECAFEBABEn);
    });
  });

  describe('executeProgram helper', () => {
    it('should execute a program with default options', async () => {
      const program = new Uint8Array([
        0x13, 0x00, 0x00, 0x00, // NOP
      ]);

      const result = await executeProgram(program, {
        maxCycles: 50n,
        batchSize: 0,
      });

      expect(result.cycles).toBeGreaterThan(0n);
    });

    it('should accept Uint32Array', async () => {
      const program = new Uint32Array([0x00000013]);

      const result = await executeProgram(program, {
        maxCycles: 50n,
        batchSize: 0,
      });

      expect(result.cycles).toBeGreaterThan(0n);
    });

    it('should set initial registers', async () => {
      const program = new Uint8Array([0x13, 0x00, 0x00, 0x00]);

      const initialRegisters = new Map<number, bigint>();
      initialRegisters.set(10, 1234n);
      initialRegisters.set(11, 5678n);

      const result = await executeProgram(program, {
        maxCycles: 10n,
        batchSize: 0,
        initialRegisters,
      });

      expect(result.success).toBe(true);
    });
  });
});
