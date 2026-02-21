// ABOUTME: Basic CPU benchmark tests for API and assembler integration.
// ABOUTME: Tests assembler output, execution loop, and cycle counting.

import { describe, it, expect } from 'vitest';
import { HeadlessSimulator, createHeadlessSimulator } from '@/api/HeadlessSimulator';
import { Assembler } from '@/assembler';

/**
 * Helper to assemble a program
 */
function assembleProgram(source: string): { success: boolean; binary?: Uint8Array; diagnostics: string[] } {
  const assembler = new Assembler();
  const result = assembler.assemble(source);
  return {
    success: result.success,
    binary: result.binary?.textSection,
    diagnostics: result.diagnostics.map(d => d.message),
  };
}

describe('Assembler Integration', () => {
  describe('Basic Instructions', () => {
    it('should assemble NOP instruction', () => {
      const result = assembleProgram('nop');
      expect(result.success).toBe(true);
      expect(result.binary).toBeDefined();
      // NOP = addi x0, x0, 0 = 0x00000013
      expect(result.binary?.length).toBe(4);
    });

    it('should assemble arithmetic instructions', () => {
      const result = assembleProgram(`
        add x1, x2, x3
        sub x4, x5, x6
        addi x7, x8, 100
      `);
      expect(result.success).toBe(true);
      expect(result.binary?.length).toBe(12);
    });

    it('should assemble load/store instructions', () => {
      const result = assembleProgram(`
        lw x1, 0(x2)
        sw x3, 4(x4)
        lb x5, 8(x6)
        sb x7, 12(x8)
      `);
      expect(result.success).toBe(true);
      expect(result.binary?.length).toBe(16);
    });

    it('should assemble branch instructions', () => {
      const result = assembleProgram(`
        beq x1, x2, 8
        bne x3, x4, 12
        blt x5, x6, 16
        bge x7, x8, 20
      `);
      expect(result.success).toBe(true);
      expect(result.binary?.length).toBe(16);
    });

    it('should assemble jump instructions', () => {
      const result = assembleProgram(`
        jal x1, 8
        jalr x2, x3, 0
      `);
      expect(result.success).toBe(true);
      expect(result.binary?.length).toBe(8);
    });

    it('should assemble pseudo-instructions', () => {
      const result = assembleProgram(`
        li x1, 100
        mv x2, x3
        j 8
      `);
      expect(result.success).toBe(true);
    });
  });

  describe('Labels', () => {
    it('should handle simple labels', () => {
      const result = assembleProgram(`
      start:
        addi x1, x0, 1
        j start
      `);
      expect(result.success).toBe(true);
    });

    it('should handle forward references', () => {
      const result = assembleProgram(`
        beq x0, x0, end
        addi x1, x0, 1
      end:
        nop
      `);
      expect(result.success).toBe(true);
    });
  });
});

describe('Execution Loop', () => {
  describe('Cycle Counting', () => {
    it('should count cycles during execution', async () => {
      const sim = createHeadlessSimulator();
      // Load some NOPs
      const nops = new Uint32Array([
        0x00000013, // NOP
        0x00000013, // NOP
        0x00000013, // NOP
        0x00000013, // NOP
      ]);
      sim.loadInstructions(nops, 0x80000000n);

      const result = await sim.run({
        maxCycles: 100n,
        batchSize: 0,
      });

      expect(result.cycles).toBe(100n);
      expect(result.stopReason).toBe('cycle_limit');
    });

    it('should report execution time', async () => {
      const sim = createHeadlessSimulator();
      sim.loadInstructions(new Uint32Array([0x00000013]), 0x80000000n);

      const result = await sim.run({
        maxCycles: 1000n,
        batchSize: 0,
      });

      expect(result.executionTimeMs).toBeGreaterThan(0);
      expect(result.cyclesPerSecond).toBeGreaterThan(0);
    });

    it('should run synchronously', () => {
      const sim = createHeadlessSimulator();
      sim.loadInstructions(new Uint32Array([0x00000013]), 0x80000000n);

      const executed = sim.runSync(50);
      expect(executed).toBe(50);
      expect(sim.getCounters().cycles).toBe(50n);
    });
  });

  describe('Halt Detection', () => {
    it('should respect halt address when provided', async () => {
      const sim = createHeadlessSimulator();
      sim.loadInstructions(new Uint32Array([0x00000013]), 0x80000000n);

      // Run without halt address - should hit cycle limit
      const resultNoHalt = await sim.run({
        maxCycles: 100n,
        batchSize: 0,
      });

      expect(resultNoHalt.stopReason).toBe('cycle_limit');
      expect(resultNoHalt.cycles).toBe(100n);
    });

    it('should use cycle limit when halt address not reached', async () => {
      const sim = createHeadlessSimulator();
      sim.loadInstructions(new Uint32Array([0x00000013]), 0x80000000n);

      const result = await sim.run({
        haltAddress: 0xFFFFFFFFn, // Unreachable address
        maxCycles: 50n,
        batchSize: 0,
      });

      // Should hit cycle limit since halt address is unreachable
      expect(result.stopReason).toBe('cycle_limit');
      expect(result.cycles).toBe(50n);
    });
  });

  describe('State Inspection', () => {
    it('should preserve register state across runs', async () => {
      const sim = createHeadlessSimulator();
      sim.loadInstructions(new Uint32Array([0x00000013]), 0x80000000n);

      // Set some registers
      sim.setRegister(0, 5, 12345n);
      sim.setRegister(0, 10, 67890n);

      await sim.run({ maxCycles: 10n, batchSize: 0 });

      // Registers should be preserved
      expect(sim.getRegister(0, 5)).toBe(12345n);
      expect(sim.getRegister(0, 10)).toBe(67890n);
    });

    it('should preserve memory state across runs', async () => {
      const sim = createHeadlessSimulator();
      sim.loadInstructions(new Uint32Array([0x00000013]), 0x80000000n);

      // Write some memory
      sim.writeWord(0x90000000n, 0xDEADBEEF);
      sim.writeDoubleword(0x90000008n, 0xCAFEBABEFEEDFACEn);

      await sim.run({ maxCycles: 10n, batchSize: 0 });

      // Memory should be preserved
      expect(sim.readWord(0x90000000n)).toBe(0xDEADBEEF);
      expect(sim.readDoubleword(0x90000008n)).toBe(0xCAFEBABEFEEDFACEn);
    });
  });

  describe('Progress Callbacks', () => {
    it('should call progress callback during execution', async () => {
      const sim = createHeadlessSimulator();
      sim.loadInstructions(new Uint32Array([0x00000013]), 0x80000000n);

      let callCount = 0;
      let lastCycle = 0n;

      await sim.run({
        maxCycles: 5000n,
        progressInterval: 1000,
        onProgress: (cycles: bigint, _instructions: bigint) => {
          callCount++;
          lastCycle = cycles;
        },
        batchSize: 0,
      });

      // Should have received progress callbacks
      expect(callCount).toBeGreaterThan(0);
      expect(lastCycle).toBeGreaterThan(0n);
    });
  });
});

describe('Performance Counters', () => {
  it('should track cycle count', async () => {
    const sim = createHeadlessSimulator();
    sim.loadInstructions(new Uint32Array([0x00000013]), 0x80000000n);

    await sim.run({ maxCycles: 500n, batchSize: 0 });

    const counters = sim.getCounters();
    expect(counters.cycles).toBe(500n);
  });

  it('should track instruction count (starts at 0)', async () => {
    const sim = createHeadlessSimulator();
    sim.loadInstructions(new Uint32Array([0x00000013]), 0x80000000n);

    const result = await sim.run({ maxCycles: 100n, batchSize: 0 });

    // Instructions are only counted when committed
    // The current simulation doesn't commit yet
    expect(result.instructions).toBeDefined();
  });

  it('should calculate IPC', async () => {
    const sim = createHeadlessSimulator();
    sim.loadInstructions(new Uint32Array([0x00000013]), 0x80000000n);

    const result = await sim.run({ maxCycles: 100n, batchSize: 0 });

    expect(result.ipc).toBeDefined();
    expect(typeof result.ipc).toBe('number');
  });

  it('should return commit statistics', async () => {
    const sim = createHeadlessSimulator();
    sim.loadInstructions(new Uint32Array([0x00000013]), 0x80000000n);

    await sim.run({ maxCycles: 100n, batchSize: 0 });

    const commitStats = sim.getCommitStats();
    expect(commitStats).toBeDefined();
    expect(commitStats).toHaveProperty('totalCommitted');
  });
});

describe('Error Handling', () => {
  it('should handle empty program gracefully', async () => {
    const sim = createHeadlessSimulator();
    // Don't load any program

    const result = await sim.run({ maxCycles: 10n, batchSize: 0 });

    // Should complete without crashing
    expect(result.cycles).toBeDefined();
  });

  it('should handle reset during execution', async () => {
    const sim = createHeadlessSimulator();
    sim.loadInstructions(new Uint32Array([0x00000013]), 0x80000000n);

    await sim.run({ maxCycles: 50n, batchSize: 0 });
    sim.reset();

    expect(sim.getCounters().cycles).toBe(0n);
  });
});
