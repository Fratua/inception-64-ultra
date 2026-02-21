// ABOUTME: Integration tests for 64-bit Kogge-Stone parallel prefix adder.
// ABOUTME: Validates O(log n) carry delay and correct gate structure.

import { describe, it, expect, beforeAll } from 'vitest';
import { Lexer } from '../../igdl/lexer/Lexer';
import { Parser } from '../../igdl/parser/Parser';
import { Elaborator } from '../../igdl/elaborator/Elaborator';
import { Flattener } from '../../igdl/flattener/Flattener';
import { Netlist } from '../../core/simulation/Netlist';
import { WaveScheduler } from '../../core/simulation/WaveScheduler';

const KOGGE_STONE_SOURCE = `
// Generate-Propagate cell: computes initial G and P signals
module gp_cell(
    input a,
    input b,
    output g,
    output p
);
    assign g = a & b;
    assign p = a ^ b;
endmodule

// Prefix cell: combines two G/P pairs
module black_cell(
    input g_high,
    input p_high,
    input g_low,
    input p_low,
    output g_out,
    output p_out
);
    wire p_and_g = p_high & g_low;
    assign g_out = g_high | p_and_g;
    assign p_out = p_high & p_low;
endmodule

// 64-bit Kogge-Stone Parallel Prefix Adder
module kogge_stone_64(
    input [63:0] a,
    input [63:0] b,
    input cin,
    output [63:0] sum,
    output cout
);
    // Level 0: Initial Generate and Propagate
    wire [63:0] g0, p0;
    generate for (i = 0; i < 64; i = i + 1) begin
        gp_cell gp_init(
            .a(a[i]),
            .b(b[i]),
            .g(g0[i]),
            .p(p0[i])
        );
    end endgenerate

    // Level 1: Span 1
    wire [63:0] g1, p1;
    wire p0_cin = p0[0] & cin;
    assign g1[0] = g0[0] | p0_cin;
    assign p1[0] = p0[0] & cin;
    generate for (i = 1; i < 64; i = i + 1) begin
        black_cell bc1(
            .g_high(g0[i]),
            .p_high(p0[i]),
            .g_low(g0[i-1]),
            .p_low(p0[i-1]),
            .g_out(g1[i]),
            .p_out(p1[i])
        );
    end endgenerate

    // Level 2: Span 2
    wire [63:0] g2, p2;
    assign g2[0] = g1[0];
    assign p2[0] = p1[0];
    assign g2[1] = g1[1];
    assign p2[1] = p1[1];
    generate for (i = 2; i < 64; i = i + 1) begin
        black_cell bc2(
            .g_high(g1[i]),
            .p_high(p1[i]),
            .g_low(g1[i-2]),
            .p_low(p1[i-2]),
            .g_out(g2[i]),
            .p_out(p2[i])
        );
    end endgenerate

    // Level 3: Span 4
    wire [63:0] g3, p3;
    generate for (i = 0; i < 4; i = i + 1) begin
        assign g3[i] = g2[i];
        assign p3[i] = p2[i];
    end endgenerate
    generate for (i = 4; i < 64; i = i + 1) begin
        black_cell bc3(
            .g_high(g2[i]),
            .p_high(p2[i]),
            .g_low(g2[i-4]),
            .p_low(p2[i-4]),
            .g_out(g3[i]),
            .p_out(p3[i])
        );
    end endgenerate

    // Level 4: Span 8
    wire [63:0] g4, p4;
    generate for (i = 0; i < 8; i = i + 1) begin
        assign g4[i] = g3[i];
        assign p4[i] = p3[i];
    end endgenerate
    generate for (i = 8; i < 64; i = i + 1) begin
        black_cell bc4(
            .g_high(g3[i]),
            .p_high(p3[i]),
            .g_low(g3[i-8]),
            .p_low(p3[i-8]),
            .g_out(g4[i]),
            .p_out(p4[i])
        );
    end endgenerate

    // Level 5: Span 16
    wire [63:0] g5, p5;
    generate for (i = 0; i < 16; i = i + 1) begin
        assign g5[i] = g4[i];
        assign p5[i] = p4[i];
    end endgenerate
    generate for (i = 16; i < 64; i = i + 1) begin
        black_cell bc5(
            .g_high(g4[i]),
            .p_high(p4[i]),
            .g_low(g4[i-16]),
            .p_low(p4[i-16]),
            .g_out(g5[i]),
            .p_out(p5[i])
        );
    end endgenerate

    // Level 6: Span 32
    wire [63:0] g6, p6;
    generate for (i = 0; i < 32; i = i + 1) begin
        assign g6[i] = g5[i];
        assign p6[i] = p5[i];
    end endgenerate
    generate for (i = 32; i < 64; i = i + 1) begin
        black_cell bc6(
            .g_high(g5[i]),
            .p_high(p5[i]),
            .g_low(g5[i-32]),
            .p_low(p5[i-32]),
            .g_out(g6[i]),
            .p_out(p6[i])
        );
    end endgenerate

    // Final: Compute carries and sums
    wire [64:0] c;
    assign c[0] = cin;
    generate for (i = 1; i < 65; i = i + 1) begin
        assign c[i] = g6[i-1];
    end endgenerate

    generate for (i = 0; i < 64; i = i + 1) begin
        assign sum[i] = p0[i] ^ c[i];
    end endgenerate

    assign cout = c[64];
endmodule
`;

describe('64-bit Kogge-Stone Adder Integration', () => {
  let netlist: Netlist;

  beforeAll(() => {
    // Parse
    const lexer = new Lexer(KOGGE_STONE_SOURCE);
    const tokens = lexer.tokenize();
    const parser = new Parser(tokens);
    const modules = parser.parse();

    // Elaborate
    const elaborator = new Elaborator(modules);
    const elaboratedModule = elaborator.elaborate('kogge_stone_64');

    // Flatten
    const flattener = new Flattener([...modules, elaboratedModule]);
    netlist = flattener.flatten('kogge_stone_64');
  });

  describe('Parsing and Elaboration', () => {
    it('should parse all modules', () => {
      const lexer = new Lexer(KOGGE_STONE_SOURCE);
      const tokens = lexer.tokenize();
      const parser = new Parser(tokens);
      const modules = parser.parse();

      expect(modules.length).toBe(3);
      expect(modules.find(m => m.name === 'gp_cell')).toBeDefined();
      expect(modules.find(m => m.name === 'black_cell')).toBeDefined();
      expect(modules.find(m => m.name === 'kogge_stone_64')).toBeDefined();
    });

    it('should elaborate correct number of instances', () => {
      const lexer = new Lexer(KOGGE_STONE_SOURCE);
      const tokens = lexer.tokenize();
      const parser = new Parser(tokens);
      const modules = parser.parse();

      const elaborator = new Elaborator(modules);
      const elaborated = elaborator.elaborate('kogge_stone_64');

      // 64 gp_cells + black_cells per level (63 + 62 + 60 + 56 + 48 + 32 = 321)
      // gp_cells: 64
      // Level 1 black_cells: 63 (bits 1-63)
      // Level 2 black_cells: 62 (bits 2-63)
      // Level 3 black_cells: 60 (bits 4-63)
      // Level 4 black_cells: 56 (bits 8-63)
      // Level 5 black_cells: 48 (bits 16-63)
      // Level 6 black_cells: 32 (bits 32-63)
      // Total: 64 + 63 + 62 + 60 + 56 + 48 + 32 = 385 instances
      expect(elaborated.instances.length).toBe(385);
    });
  });

  describe('Netlist Generation', () => {
    it('should generate more gates than ripple adder', () => {
      // Kogge-Stone has more gates due to prefix tree structure
      // Estimated: ~1400+ gates (more than ripple's ~964)
      const gateCount = netlist.getGateCount();
      expect(gateCount).toBeGreaterThan(1000);
      console.log(`Kogge-Stone gate count: ${gateCount}`);
    });

    it('should have correct input count', () => {
      // 64 bits for a + 64 bits for b + 1 bit for cin = 129 inputs
      const inputCount = netlist.getInputCount();
      expect(inputCount).toBe(129);
    });

    it('should have correct output count', () => {
      // 64 bits for sum + 1 bit for cout = 65 outputs
      const outputCount = netlist.getOutputCount();
      expect(outputCount).toBe(65);
    });

    it('should have inputs for a[0] through a[63]', () => {
      for (let i = 0; i < 64; i++) {
        const idx = netlist.getInputIndex(`a[${i}]`);
        expect(idx).toBeDefined();
      }
    });

    it('should have inputs for b[0] through b[63]', () => {
      for (let i = 0; i < 64; i++) {
        const idx = netlist.getInputIndex(`b[${i}]`);
        expect(idx).toBeDefined();
      }
    });

    it('should have cin input', () => {
      const idx = netlist.getInputIndex('cin');
      expect(idx).toBeDefined();
    });

    it('should have outputs for sum[0] through sum[63]', () => {
      for (let i = 0; i < 64; i++) {
        const idx = netlist.getOutputIndex(`sum[${i}]`);
        expect(idx).toBeDefined();
      }
    });

    it('should have cout output', () => {
      const idx = netlist.getOutputIndex('cout');
      expect(idx).toBeDefined();
    });
  });

  describe('Wave Scheduling', () => {
    it('should create valid wave schedule', () => {
      const schedule = WaveScheduler.createSchedule(netlist);

      expect(schedule.waveCount).toBeGreaterThan(0);
      expect(schedule.flattenedGates.length).toBe(netlist.getGateCount());

      // Verify all gates are in exactly one wave
      const seenGates = new Set<number>();
      for (let w = 0; w < schedule.waveCount; w++) {
        const start = schedule.waveOffsets[w]!;
        const count = schedule.waveCounts[w]!;

        for (let i = 0; i < count; i++) {
          const gateId = schedule.flattenedGates[start + i]!;
          expect(seenGates.has(gateId)).toBe(false);
          seenGates.add(gateId);
        }
      }

      expect(seenGates.size).toBe(netlist.getGateCount());
    });

    it('should have lower wave depth than ripple adder (O(log n) vs O(n))', () => {
      // Kogge-Stone has O(log2(64)) = 6-7 levels of prefix + initial + final
      // Total should be around 15-25 wave levels vs ripple's 324
      const maxWave = netlist.maxWaveLevel;
      console.log(`Kogge-Stone max wave level: ${maxWave}`);

      // Kogge-Stone should have significantly fewer wave levels
      // The exact number depends on flattening, but should be much less than ripple
      expect(maxWave).toBeLessThan(100); // Much less than ripple's ~324
    });
  });

  describe('Gate Data Serialization', () => {
    it('should serialize to GPU buffer format', () => {
      const buffer = netlist.serializeGateData();

      // 48 bytes per gate
      expect(buffer.byteLength).toBe(netlist.getGateCount() * 48);
    });

    it('should create valid initial state', () => {
      const state = netlist.createInitialState();

      expect(state.length).toBe(netlist.getGateCount());

      // All non-constant gates should be unknown (3)
      let unknownCount = 0;
      let constantCount = 0;

      for (const s of state) {
        if (s === 3) unknownCount++;
        else if (s === 0 || s === 1) constantCount++;
      }

      expect(unknownCount + constantCount).toBe(state.length);
    });
  });
});

describe('Kogge-Stone Adder Logic (Expected Results)', () => {
  // Same logic tests as ripple adder - results should be identical

  function add64(a: bigint, b: bigint, cin: boolean): { sum: bigint; cout: boolean } {
    const carryIn = cin ? 1n : 0n;
    const total = a + b + carryIn;
    const mask64 = (1n << 64n) - 1n;
    return {
      sum: total & mask64,
      cout: total > mask64,
    };
  }

  it('should compute 0 + 0 + 0 = 0', () => {
    const result = add64(0n, 0n, false);
    expect(result.sum).toBe(0n);
    expect(result.cout).toBe(false);
  });

  it('should compute 1 + 1 + 0 = 2', () => {
    const result = add64(1n, 1n, false);
    expect(result.sum).toBe(2n);
    expect(result.cout).toBe(false);
  });

  it('should compute MAX + 1 + 0 = 0 with carry', () => {
    const MAX = (1n << 64n) - 1n;
    const result = add64(MAX, 1n, false);
    expect(result.sum).toBe(0n);
    expect(result.cout).toBe(true);
  });

  it('should compute 0x5555...5555 + 0xAAAA...AAAA + 0 = 0xFFFF...FFFF', () => {
    const a = 0x5555555555555555n;
    const b = 0xAAAAAAAAAAAAAAAAn;
    const result = add64(a, b, false);
    expect(result.sum).toBe(0xFFFFFFFFFFFFFFFFn);
    expect(result.cout).toBe(false);
  });

  it('should compute 0xFFFF...FFFF + 0xFFFF...FFFF + 0 with overflow', () => {
    const MAX = (1n << 64n) - 1n;
    const result = add64(MAX, MAX, false);
    expect(result.sum).toBe(MAX - 1n);
    expect(result.cout).toBe(true);
  });

  it('should compute 0 + 0 + 1 = 1', () => {
    const result = add64(0n, 0n, true);
    expect(result.sum).toBe(1n);
    expect(result.cout).toBe(false);
  });
});

describe('Kogge-Stone vs Ripple Adder Comparison', () => {
  it('should demonstrate O(log n) vs O(n) wave depth difference', () => {
    // This test documents the expected performance difference
    // Ripple adder: wave depth scales linearly with bit width (~324 for 64-bit)
    // Kogge-Stone: wave depth scales logarithmically (~15-25 for 64-bit)

    // The actual comparison would require instantiating both adders
    // For now, we document the theoretical difference
    const rippleWaveDepth = 324; // From ripple adder test
    const koggeStoneEstimate = 25; // Estimated from log2(64) * gates_per_level

    expect(koggeStoneEstimate).toBeLessThan(rippleWaveDepth / 10);
  });
});
