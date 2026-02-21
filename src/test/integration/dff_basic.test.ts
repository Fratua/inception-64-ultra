// ABOUTME: Integration tests for DFF (D flip-flop) primitive handling.
// ABOUTME: Validates that the Flattener correctly creates DFF gates from instances.

import { describe, it, expect, beforeAll } from 'vitest';
import { Lexer } from '../../igdl/lexer/Lexer';
import { Parser } from '../../igdl/parser/Parser';
import { Elaborator } from '../../igdl/elaborator/Elaborator';
import { Flattener } from '../../igdl/flattener/Flattener';
import { Netlist } from '../../core/simulation/Netlist';
import { GateType } from '../../core/simulation/GateTypes';
import { ClockManager } from '../../core/simulation/ClockManager';

// Simple D flip-flop test circuit
const DFF_SIMPLE_SOURCE = `
module test_dff(
    input clk,
    input d,
    output q
);
    dff ff(.d(d), .clk(clk), .q(q), .qn());
endmodule
`;

// D flip-flop with both outputs used
const DFF_BOTH_OUTPUTS_SOURCE = `
module test_dff_both(
    input clk,
    input d,
    output q,
    output qn
);
    dff ff(.d(d), .clk(clk), .q(q), .qn(qn));
endmodule
`;

// Simple 4-bit register using DFFs
const REGISTER_4BIT_SOURCE = `
module register_4bit(
    input clk,
    input [3:0] d,
    output [3:0] q
);
    generate for (i = 0; i < 4; i = i + 1) begin
        dff ff(.d(d[i]), .clk(clk), .q(q[i]), .qn());
    end endgenerate
endmodule
`;

// D latch test circuit
const LATCH_SIMPLE_SOURCE = `
module test_latch(
    input en,
    input d,
    output q
);
    latch l(.d(d), .en(en), .q(q), .qn());
endmodule
`;

// Counter-like circuit with feedback
// Uses gate logic instead of ternary: d_in = ~rst & qn_wire
const DFF_FEEDBACK_SOURCE = `
module toggle_ff(
    input clk,
    input rst,
    output q
);
    wire qn_wire;
    wire rst_n = ~rst;
    wire d_in = rst_n & qn_wire;
    dff ff(.d(d_in), .clk(clk), .q(q), .qn(qn_wire));
endmodule
`;

describe('DFF Primitive Handling', () => {
  describe('Simple DFF', () => {
    let netlist: Netlist;

    beforeAll(() => {
      const lexer = new Lexer(DFF_SIMPLE_SOURCE);
      const tokens = lexer.tokenize();
      const parser = new Parser(tokens);
      const modules = parser.parse();
      const flattener = new Flattener(modules);
      netlist = flattener.flatten('test_dff');
    });

    it('should parse and flatten without errors', () => {
      expect(netlist).toBeDefined();
      expect(netlist.getGateCount()).toBeGreaterThan(0);
    });

    it('should have correct input count', () => {
      // clk and d inputs
      expect(netlist.getInputCount()).toBe(2);
    });

    it('should have correct output count', () => {
      // q output
      expect(netlist.getOutputCount()).toBe(1);
    });

    it('should have clk input', () => {
      const idx = netlist.getInputIndex('clk');
      expect(idx).toBeDefined();
    });

    it('should have d input', () => {
      const idx = netlist.getInputIndex('d');
      expect(idx).toBeDefined();
    });

    it('should have q output', () => {
      const idx = netlist.getOutputIndex('q');
      expect(idx).toBeDefined();
    });

    it('should create a DFF gate', () => {
      const gates = netlist.getGates();
      const dffGates = gates.filter(g => g.type === GateType.DFF);
      expect(dffGates.length).toBe(1);
    });

    it('should mark DFF as sequential', () => {
      const gates = netlist.getGates();
      const dffGate = gates.find(g => g.type === GateType.DFF);
      expect(dffGate).toBeDefined();
      expect(dffGate!.flags.isSequential).toBe(true);
    });

    it('should connect DFF inputs correctly', () => {
      const gates = netlist.getGates();
      const dffGate = gates.find(g => g.type === GateType.DFF);
      expect(dffGate).toBeDefined();
      // DFF should have 2 inputs: data and clock
      expect(dffGate!.inputs.length).toBe(2);
    });
  });

  describe('DFF with Both Outputs', () => {
    let netlist: Netlist;

    beforeAll(() => {
      const lexer = new Lexer(DFF_BOTH_OUTPUTS_SOURCE);
      const tokens = lexer.tokenize();
      const parser = new Parser(tokens);
      const modules = parser.parse();
      const flattener = new Flattener(modules);
      netlist = flattener.flatten('test_dff_both');
    });

    it('should have 2 outputs (q and qn)', () => {
      expect(netlist.getOutputCount()).toBe(2);
    });

    it('should have q output', () => {
      const idx = netlist.getOutputIndex('q');
      expect(idx).toBeDefined();
    });

    it('should have qn output', () => {
      const idx = netlist.getOutputIndex('qn');
      expect(idx).toBeDefined();
    });

    it('should create DFF and NOT gate for qn', () => {
      const gates = netlist.getGates();
      const dffGates = gates.filter(g => g.type === GateType.DFF);
      const notGates = gates.filter(g => g.type === GateType.NOT);

      expect(dffGates.length).toBe(1);
      // qn is created via a NOT gate inverting q
      expect(notGates.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('4-bit Register', () => {
    let netlist: Netlist;

    beforeAll(() => {
      const lexer = new Lexer(REGISTER_4BIT_SOURCE);
      const tokens = lexer.tokenize();
      const parser = new Parser(tokens);
      const modules = parser.parse();
      const elaborator = new Elaborator(modules);
      const elaborated = elaborator.elaborate('register_4bit');
      const flattener = new Flattener([...modules, elaborated]);
      netlist = flattener.flatten('register_4bit');
    });

    it('should have correct input count', () => {
      // clk + d[0..3] = 5 inputs
      expect(netlist.getInputCount()).toBe(5);
    });

    it('should have correct output count', () => {
      // q[0..3] = 4 outputs
      expect(netlist.getOutputCount()).toBe(4);
    });

    it('should create 4 DFF gates', () => {
      const gates = netlist.getGates();
      const dffGates = gates.filter(g => g.type === GateType.DFF);
      expect(dffGates.length).toBe(4);
    });

    it('should mark all DFFs as sequential', () => {
      const gates = netlist.getGates();
      const dffGates = gates.filter(g => g.type === GateType.DFF);
      for (const dff of dffGates) {
        expect(dff.flags.isSequential).toBe(true);
      }
    });

    it('should have inputs for d[0] through d[3]', () => {
      for (let i = 0; i < 4; i++) {
        const idx = netlist.getInputIndex(`d[${i}]`);
        expect(idx).toBeDefined();
      }
    });

    it('should have outputs for q[0] through q[3]', () => {
      for (let i = 0; i < 4; i++) {
        const idx = netlist.getOutputIndex(`q[${i}]`);
        expect(idx).toBeDefined();
      }
    });
  });
});

describe('LATCH Primitive Handling', () => {
  describe('Simple Latch', () => {
    let netlist: Netlist;

    beforeAll(() => {
      const lexer = new Lexer(LATCH_SIMPLE_SOURCE);
      const tokens = lexer.tokenize();
      const parser = new Parser(tokens);
      const modules = parser.parse();
      const flattener = new Flattener(modules);
      netlist = flattener.flatten('test_latch');
    });

    it('should parse and flatten without errors', () => {
      expect(netlist).toBeDefined();
      expect(netlist.getGateCount()).toBeGreaterThan(0);
    });

    it('should have correct input count', () => {
      // en and d inputs
      expect(netlist.getInputCount()).toBe(2);
    });

    it('should have correct output count', () => {
      // q output
      expect(netlist.getOutputCount()).toBe(1);
    });

    it('should create a LATCH gate', () => {
      const gates = netlist.getGates();
      const latchGates = gates.filter(g => g.type === GateType.LATCH);
      expect(latchGates.length).toBe(1);
    });

    it('should mark LATCH as sequential', () => {
      const gates = netlist.getGates();
      const latchGate = gates.find(g => g.type === GateType.LATCH);
      expect(latchGate).toBeDefined();
      expect(latchGate!.flags.isSequential).toBe(true);
    });
  });
});

describe('ClockManager', () => {
  let clockManager: ClockManager;

  beforeAll(() => {
    clockManager = new ClockManager();
  });

  it('should start with clock low', () => {
    clockManager.reset();
    expect(clockManager.getCurrentValue()).toBe(0);
  });

  it('should toggle clock on tick', () => {
    clockManager.reset();
    expect(clockManager.getCurrentValue()).toBe(0);

    clockManager.tick();
    expect(clockManager.getCurrentValue()).toBe(1);

    clockManager.tick();
    expect(clockManager.getCurrentValue()).toBe(0);
  });

  it('should detect rising edge correctly', () => {
    clockManager.reset();

    const edge1 = clockManager.tick();
    expect(edge1).toBe('rising');
    expect(clockManager.isRisingEdge()).toBe(true);
    expect(clockManager.isFallingEdge()).toBe(false);

    const edge2 = clockManager.tick();
    expect(edge2).toBe('falling');
    expect(clockManager.isRisingEdge()).toBe(false);
    expect(clockManager.isFallingEdge()).toBe(true);
  });

  it('should count cycles correctly', () => {
    clockManager.reset();
    expect(clockManager.getCycleCount()).toBe(0);

    clockManager.tick(); // Rising edge = cycle 1
    expect(clockManager.getCycleCount()).toBe(1);

    clockManager.tick(); // Falling edge
    expect(clockManager.getCycleCount()).toBe(1);

    clockManager.tick(); // Rising edge = cycle 2
    expect(clockManager.getCycleCount()).toBe(2);
  });

  it('should generate correct clock info buffer', () => {
    clockManager.reset();

    let info = clockManager.getClockInfo();
    expect(info[0]).toBe(0); // current = 0
    expect(info[1]).toBe(0); // previous = 0

    clockManager.tick();
    info = clockManager.getClockInfo();
    expect(info[0]).toBe(1); // current = 1
    expect(info[1]).toBe(0); // previous = 0

    clockManager.tick();
    info = clockManager.getClockInfo();
    expect(info[0]).toBe(0); // current = 0
    expect(info[1]).toBe(1); // previous = 1
  });

  it('should reset correctly', () => {
    clockManager.tick();
    clockManager.tick();
    clockManager.tick();

    clockManager.reset();

    expect(clockManager.getCurrentValue()).toBe(0);
    expect(clockManager.getPreviousValue()).toBe(0);
    expect(clockManager.getCycleCount()).toBe(0);
  });

  it('should force state correctly', () => {
    clockManager.reset();
    clockManager.forceState(1, 0);

    expect(clockManager.getCurrentValue()).toBe(1);
    expect(clockManager.getPreviousValue()).toBe(0);
    expect(clockManager.isRisingEdge()).toBe(true);
  });
});

describe('DFF with Feedback (Toggle)', () => {
  let netlist: Netlist;

  beforeAll(() => {
    const lexer = new Lexer(DFF_FEEDBACK_SOURCE);
    const tokens = lexer.tokenize();
    const parser = new Parser(tokens);
    const modules = parser.parse();
    const flattener = new Flattener(modules);
    netlist = flattener.flatten('toggle_ff');
  });

  it('should parse and flatten circuit with feedback', () => {
    expect(netlist).toBeDefined();
    expect(netlist.getGateCount()).toBeGreaterThan(0);
  });

  it('should create DFF gate', () => {
    const gates = netlist.getGates();
    const dffGates = gates.filter(g => g.type === GateType.DFF);
    expect(dffGates.length).toBe(1);
  });

  it('should have clk and rst inputs', () => {
    const clkIdx = netlist.getInputIndex('clk');
    const rstIdx = netlist.getInputIndex('rst');
    expect(clkIdx).toBeDefined();
    expect(rstIdx).toBeDefined();
  });

  it('should have q output', () => {
    const qIdx = netlist.getOutputIndex('q');
    expect(qIdx).toBeDefined();
  });
});

describe('Gate Data Serialization with Sequential', () => {
  it('should serialize DFF gates with correct type', () => {
    const lexer = new Lexer(DFF_SIMPLE_SOURCE);
    const tokens = lexer.tokenize();
    const parser = new Parser(tokens);
    const modules = parser.parse();
    const flattener = new Flattener(modules);
    const netlist = flattener.flatten('test_dff');

    const buffer = netlist.serializeGateData();
    const view = new Uint32Array(buffer); // buffer is already an ArrayBuffer

    // Find the DFF gate in the serialized data
    let foundDff = false;
    const gateCount = netlist.getGateCount();

    for (let i = 0; i < gateCount; i++) {
      const offset = i * 12; // 48 bytes / 4 = 12 u32s per gate
      const gateType = view[offset];

      if (gateType === GateType.DFF) {
        foundDff = true;
        const flags = view[offset + 3]!;
        // Check isSequential flag (bit 0)
        expect(flags & 1).toBe(1);
        break;
      }
    }

    expect(foundDff).toBe(true);
  });
});
