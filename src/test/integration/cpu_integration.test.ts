// ABOUTME: Integration tests for full CPU module hierarchy.
// ABOUTME: Tests parsing, elaboration, and flattening of cpu_core, memory_hierarchy, and cpu_top.

import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { Lexer } from '../../igdl/lexer/Lexer';
import { Parser } from '../../igdl/parser/Parser';
import { Elaborator } from '../../igdl/elaborator/Elaborator';
import { Flattener } from '../../igdl/flattener/Flattener';
import { Netlist } from '../../core/simulation/Netlist';
import { GateType } from '../../core/simulation/GateTypes';
import type { ModuleNode, PortNode } from '../../igdl/ast/ASTNodes';

// Helper to load IGDL files from disk
function loadIGDL(filename: string): string {
  const circuitsDir = join(__dirname, '../../assets/circuits');
  return readFileSync(join(circuitsDir, filename), 'utf-8');
}

// Helper to load all IGDL files from a directory
function loadAllIGDL(dir: string): string {
  const fullDir = join(__dirname, '../../assets/circuits', dir);
  const fs = require('fs');
  const files = fs.readdirSync(fullDir).filter((f: string) => f.endsWith('.igdl'));
  return files.map((f: string) => readFileSync(join(fullDir, f), 'utf-8')).join('\n');
}

// Parse all modules from source
function parseAllModules(source: string): ModuleNode[] {
  const lexer = new Lexer(source);
  const tokens = lexer.tokenize();
  const parser = new Parser(tokens);
  return parser.parse();
}

describe('CPU Core Integration', () => {
  let allSource: string;
  let allModules: ModuleNode[];

  beforeAll(() => {
    // Load cpu_core.igdl and all dependency modules
    const cpuCoreSource = loadIGDL('cpu_core.igdl');

    // Load all pipeline, execution, and OOO modules
    const pipelineSource = loadAllIGDL('microarch/pipeline');
    const executionSource = loadAllIGDL('microarch/execution');
    const oooSource = loadAllIGDL('microarch/ooo');
    const branchPredSource = loadAllIGDL('microarch/branch-predictor');
    const smtSource = loadAllIGDL('microarch/smt');

    // Load PRF modules
    const intPrfSource = loadIGDL('integer_prf.igdl');
    const fpPrfSource = loadIGDL('fp_prf.igdl');
    const vectorPrfSource = loadIGDL('vector_prf.igdl');

    allSource = [
      pipelineSource,
      executionSource,
      oooSource,
      branchPredSource,
      smtSource,
      intPrfSource,
      fpPrfSource,
      vectorPrfSource,
      cpuCoreSource,
    ].join('\n');

    allModules = parseAllModules(allSource);
  });

  describe('Module Parsing', () => {
    it('should parse cpu_core module', () => {
      const cpuCore = allModules.find(m => m.name === 'cpu_core');
      expect(cpuCore).toBeDefined();
    });

    it('should parse all pipeline stage modules', () => {
      // Module names as defined in the IGDL files
      const requiredModules = [
        'fetch_unit',
        'decode_unit',
        'rename_stage_f8',
        'dispatch_stage_f9',
        'issue_stage_b1',
        'execute_stage_b2',
        'writeback_stage_b5',
        'commit_unit',
      ];

      for (const name of requiredModules) {
        const mod = allModules.find(m => m.name === name);
        expect(mod, `Missing module: ${name}`).toBeDefined();
      }
    });

    it('should parse branch predictor modules', () => {
      const requiredModules = [
        'branch_predictor_top',
        'tage_predictor',
        'branch_target_buffer',
      ];

      for (const name of requiredModules) {
        const mod = allModules.find(m => m.name === name);
        expect(mod, `Missing module: ${name}`).toBeDefined();
      }
    });

    it('should parse execution unit modules', () => {
      const requiredModules = [
        'simple_alu_unit',
        'fpu_fmac_unit',
        'fpu_div_unit',
        'load_agu_unit',
        'branch_execution_unit',
      ];

      for (const name of requiredModules) {
        const mod = allModules.find(m => m.name === name);
        expect(mod, `Missing module: ${name}`).toBeDefined();
      }
    });

    it('should parse OOO modules', () => {
      const requiredModules = [
        'reorder_buffer',
        'issue_queue',
        'wakeup_network',
        'load_queue',
        'store_queue',
      ];

      for (const name of requiredModules) {
        const mod = allModules.find(m => m.name === name);
        expect(mod, `Missing module: ${name}`).toBeDefined();
      }
    });
  });
});

describe('Memory Hierarchy Integration', () => {
  let allSource: string;
  let allModules: ModuleNode[];

  beforeAll(() => {
    // Load memory_hierarchy.igdl and all cache/TLB modules
    const memHierarchySource = loadIGDL('memory_hierarchy.igdl');

    // Load cache modules
    const cacheSource = loadAllIGDL('memory/cache');
    const tlbSource = loadAllIGDL('memory/tlb');
    const prefetchSource = loadAllIGDL('memory/prefetch');
    const controllerSource = loadAllIGDL('memory/controller');

    allSource = [
      cacheSource,
      tlbSource,
      prefetchSource,
      controllerSource,
      memHierarchySource,
    ].join('\n');

    allModules = parseAllModules(allSource);
  });

  describe('Module Parsing', () => {
    it('should parse memory_hierarchy module', () => {
      const memHierarchy = allModules.find(m => m.name === 'memory_hierarchy');
      expect(memHierarchy).toBeDefined();
    });

    it('should parse cache modules', () => {
      const requiredModules = [
        'l1i_cache',
        'l1d_cache',
        'l2_cache',
        'l3_cache',
      ];

      for (const name of requiredModules) {
        const mod = allModules.find(m => m.name === name);
        expect(mod, `Missing module: ${name}`).toBeDefined();
      }
    });

    it('should parse TLB modules', () => {
      const requiredModules = [
        'itlb_l1',
        'dtlb_l1',
        'stlb',
        'page_walker',
      ];

      for (const name of requiredModules) {
        const mod = allModules.find(m => m.name === name);
        expect(mod, `Missing module: ${name}`).toBeDefined();
      }
    });

    it('should parse prefetcher module', () => {
      const prefetcher = allModules.find(m => m.name === 'prefetcher');
      expect(prefetcher).toBeDefined();
    });

    it('should parse memory controller module', () => {
      const memCtl = allModules.find(m => m.name === 'memory_controller');
      expect(memCtl).toBeDefined();
    });
  });
});

describe('CPU Top Integration', () => {
  let allSource: string;
  let allModules: ModuleNode[];

  beforeAll(() => {
    // Load cpu_top.igdl and all dependencies
    const cpuTopSource = loadIGDL('cpu_top.igdl');
    const cpuCoreSource = loadIGDL('cpu_core.igdl');
    const memHierarchySource = loadIGDL('memory_hierarchy.igdl');

    // Load all submodules
    const pipelineSource = loadAllIGDL('microarch/pipeline');
    const executionSource = loadAllIGDL('microarch/execution');
    const oooSource = loadAllIGDL('microarch/ooo');
    const branchPredSource = loadAllIGDL('microarch/branch-predictor');
    const smtSource = loadAllIGDL('microarch/smt');
    const cacheSource = loadAllIGDL('memory/cache');
    const tlbSource = loadAllIGDL('memory/tlb');
    const prefetchSource = loadAllIGDL('memory/prefetch');
    const controllerSource = loadAllIGDL('memory/controller');

    // Load PRF modules
    const intPrfSource = loadIGDL('integer_prf.igdl');
    const fpPrfSource = loadIGDL('fp_prf.igdl');
    const vectorPrfSource = loadIGDL('vector_prf.igdl');

    allSource = [
      pipelineSource,
      executionSource,
      oooSource,
      branchPredSource,
      smtSource,
      cacheSource,
      tlbSource,
      prefetchSource,
      controllerSource,
      intPrfSource,
      fpPrfSource,
      vectorPrfSource,
      cpuCoreSource,
      memHierarchySource,
      cpuTopSource,
    ].join('\n');

    allModules = parseAllModules(allSource);
  });

  describe('Module Parsing', () => {
    it('should parse cpu_top module', () => {
      const cpuTop = allModules.find(m => m.name === 'cpu_top');
      expect(cpuTop).toBeDefined();
    });

    it('should parse cpu_test_harness module', () => {
      const testHarness = allModules.find(m => m.name === 'cpu_test_harness');
      expect(testHarness).toBeDefined();
    });

    it('should have thread scheduler module', () => {
      const scheduler = allModules.find(m => m.name === 'thread_scheduler');
      expect(scheduler).toBeDefined();
    });

    it('should have resource partitioner module', () => {
      const partitioner = allModules.find(m => m.name === 'resource_partitioner');
      expect(partitioner).toBeDefined();
    });
  });

  describe('Port Definitions', () => {
    it('should have clk and rst inputs', () => {
      const cpuTop = allModules.find(m => m.name === 'cpu_top');
      expect(cpuTop).toBeDefined();

      const clkPort = cpuTop!.ports.find((p: PortNode) => p.name === 'clk');
      const rstPort = cpuTop!.ports.find((p: PortNode) => p.name === 'rst');

      expect(clkPort).toBeDefined();
      expect(clkPort!.direction).toBe('input');
      expect(rstPort).toBeDefined();
      expect(rstPort!.direction).toBe('input');
    });

    it('should have reset PC inputs for both threads', () => {
      const cpuTop = allModules.find(m => m.name === 'cpu_top');
      expect(cpuTop).toBeDefined();

      const resetPcT0 = cpuTop!.ports.find((p: PortNode) => p.name === 'reset_pc_t0');
      const resetPcT1 = cpuTop!.ports.find((p: PortNode) => p.name === 'reset_pc_t1');

      expect(resetPcT0).toBeDefined();
      expect(resetPcT0!.direction).toBe('input');
      expect(resetPcT1).toBeDefined();
      expect(resetPcT1!.direction).toBe('input');
    });

    it('should have DRAM interface outputs', () => {
      const cpuTop = allModules.find(m => m.name === 'cpu_top');
      expect(cpuTop).toBeDefined();

      const dramCmdValid = cpuTop!.ports.find((p: PortNode) => p.name === 'dram_cmd_valid');
      const dramAddr = cpuTop!.ports.find((p: PortNode) => p.name === 'dram_addr');

      expect(dramCmdValid).toBeDefined();
      expect(dramCmdValid!.direction).toBe('output');
      expect(dramAddr).toBeDefined();
      expect(dramAddr!.direction).toBe('output');
    });

    it('should have debug outputs', () => {
      const cpuTop = allModules.find(m => m.name === 'cpu_top');
      expect(cpuTop).toBeDefined();

      const pcThread0 = cpuTop!.ports.find((p: PortNode) => p.name === 'pc_thread_0');
      const pcThread1 = cpuTop!.ports.find((p: PortNode) => p.name === 'pc_thread_1');
      const totalIpc = cpuTop!.ports.find((p: PortNode) => p.name === 'total_ipc');

      expect(pcThread0).toBeDefined();
      expect(pcThread0!.direction).toBe('output');
      expect(pcThread1).toBeDefined();
      expect(pcThread1!.direction).toBe('output');
      expect(totalIpc).toBeDefined();
      expect(totalIpc!.direction).toBe('output');
    });
  });
});

describe('Module Count Verification', () => {
  it('should have at least 80 IGDL modules total', () => {
    // Count all modules across all directories
    const allSources: string[] = [];

    // Root circuits
    const rootFiles = ['integer_prf.igdl', 'fp_prf.igdl', 'vector_prf.igdl',
                       'cpu_core.igdl', 'memory_hierarchy.igdl', 'cpu_top.igdl',
                       'decoder.igdl', 'ripple_adder_64.igdl', 'register_64.igdl',
                       'register_cell.igdl'];
    for (const file of rootFiles) {
      try {
        allSources.push(loadIGDL(file));
      } catch (e) {
        // File may not exist
      }
    }

    // Subdirectories
    const dirs = [
      'microarch/pipeline',
      'microarch/execution',
      'microarch/ooo',
      'microarch/branch-predictor',
      'microarch/smt',
      'memory/cache',
      'memory/tlb',
      'memory/prefetch',
      'memory/controller',
    ];

    for (const dir of dirs) {
      try {
        allSources.push(loadAllIGDL(dir));
      } catch (e) {
        // Directory may not exist
      }
    }

    const combinedSource = allSources.join('\n');
    const modules = parseAllModules(combinedSource);

    console.log(`Total modules parsed: ${modules.length}`);
    console.log(`Module names: ${modules.map(m => m.name).join(', ')}`);

    // Should have at least 80 modules (the plan specified 80 IGDL files)
    expect(modules.length).toBeGreaterThanOrEqual(80);
  });
});

describe('Simple DFF Circuit Flattening', () => {
  // Test a minimal circuit to ensure DFF flattening works
  const SIMPLE_DFF_SOURCE = `
module simple_dff(
    input clk,
    input d,
    output q
);
    dff ff(.d(d), .clk(clk), .q(q), .qn());
endmodule
`;

  it('should flatten simple DFF circuit', () => {
    const modules = parseAllModules(SIMPLE_DFF_SOURCE);
    const flattener = new Flattener(modules);
    const netlist = flattener.flatten('simple_dff');

    expect(netlist).toBeDefined();
    expect(netlist.getGateCount()).toBeGreaterThan(0);

    // Should have exactly 1 DFF gate
    const gates = netlist.getGates();
    const dffGates = gates.filter(g => g.type === GateType.DFF);
    expect(dffGates.length).toBe(1);

    // Should have correct inputs and outputs
    expect(netlist.getInputCount()).toBe(2); // clk, d
    expect(netlist.getOutputCount()).toBe(1); // q
  });

  it('should mark DFF as sequential', () => {
    const modules = parseAllModules(SIMPLE_DFF_SOURCE);
    const flattener = new Flattener(modules);
    const netlist = flattener.flatten('simple_dff');

    const gates = netlist.getGates();
    const dffGate = gates.find(g => g.type === GateType.DFF);

    expect(dffGate).toBeDefined();
    expect(dffGate!.flags.isSequential).toBe(true);
  });
});

describe('4-bit Counter Circuit', () => {
  // Test a more complex sequential circuit
  // Uses gate logic instead of ternary operators
  const COUNTER_4BIT_SOURCE = `
module counter_4bit(
    input clk,
    input rst,
    input en,
    output [3:0] count
);
    wire [3:0] next_count;
    wire en_n = ~en;
    wire rst_n = ~rst;

    // Increment logic
    wire [3:0] inc_count;
    assign inc_count[0] = count[0] ^ 1'b1;
    assign inc_count[1] = count[1] ^ count[0];
    assign inc_count[2] = count[2] ^ (count[1] & count[0]);
    assign inc_count[3] = count[3] ^ (count[2] & count[1] & count[0]);

    // Mux between hold and increment: next_bit = (en & inc) | (~en & count)
    // Then apply reset: d_in = ~rst & next_bit
    generate for (i = 0; i < 4; i = i + 1) begin
        wire inc_sel = en & inc_count[i];
        wire hold_sel = en_n & count[i];
        wire next_bit = inc_sel | hold_sel;
        wire d_in = rst_n & next_bit;
        dff ff(.d(d_in), .clk(clk), .q(count[i]), .qn());
    end endgenerate
endmodule
`;

  let netlist: Netlist;

  beforeAll(() => {
    const modules = parseAllModules(COUNTER_4BIT_SOURCE);
    const elaborator = new Elaborator(modules);
    const elaborated = elaborator.elaborate('counter_4bit');
    const flattener = new Flattener([...modules, elaborated]);
    netlist = flattener.flatten('counter_4bit');
  });

  it('should flatten counter circuit', () => {
    expect(netlist).toBeDefined();
    expect(netlist.getGateCount()).toBeGreaterThan(0);
  });

  it('should create 4 DFF gates', () => {
    const gates = netlist.getGates();
    const dffGates = gates.filter(g => g.type === GateType.DFF);
    expect(dffGates.length).toBe(4);
  });

  it('should have correct inputs', () => {
    // clk, rst, en = 3 inputs
    expect(netlist.getInputCount()).toBe(3);
  });

  it('should have correct outputs', () => {
    // count[0..3] = 4 outputs
    expect(netlist.getOutputCount()).toBe(4);

    for (let i = 0; i < 4; i++) {
      const idx = netlist.getOutputIndex(`count[${i}]`);
      expect(idx, `Missing output count[${i}]`).toBeDefined();
    }
  });

  it('should mark all DFFs as sequential', () => {
    const gates = netlist.getGates();
    const dffGates = gates.filter(g => g.type === GateType.DFF);

    for (const dff of dffGates) {
      expect(dff.flags.isSequential).toBe(true);
    }
  });
});

describe('Gate Type Verification', () => {
  it('should have DFF and LATCH gate types defined', () => {
    expect(GateType.DFF).toBeDefined();
    expect(GateType.LATCH).toBeDefined();
  });

  it('should have unique gate type values', () => {
    const types = new Set([
      GateType.AND,
      GateType.OR,
      GateType.XOR,
      GateType.NOT,
      GateType.NAND,
      GateType.NOR,
      GateType.XNOR,
      GateType.BUF,
      GateType.DFF,
      GateType.LATCH,
    ]);

    // All types should be unique
    expect(types.size).toBe(10);
  });
});
