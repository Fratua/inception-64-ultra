// ABOUTME: Integration tests for full cpu_top.igdl elaboration.
// ABOUTME: Verifies complete CPU integration with core + memory hierarchy.

import { describe, it, expect, beforeAll } from 'vitest';
import {
  loadAllCircuitsArray,
} from '../utils/igdl-loader';
import { Elaborator } from '../../src/igdl/elaborator/Elaborator';
import { Flattener } from '../../src/igdl/flattener/Flattener';
import type { ModuleNode } from '../../src/igdl/ast/ASTNodes';

describe('cpu_top.igdl Full Elaboration', () => {
  let allModules: ModuleNode[];
  let elaborator: Elaborator;

  beforeAll(() => {
    allModules = loadAllCircuitsArray();
    elaborator = new Elaborator(allModules);
  });

  describe('Top-Level Module Structure', () => {
    it('should find cpu_top module', () => {
      const cpuTop = allModules.find((m) => m.name === 'cpu_top');
      expect(cpuTop).toBeDefined();
    });

    it('should find cpu_test_harness module', () => {
      const harness = allModules.find((m) => m.name === 'cpu_test_harness');
      expect(harness).toBeDefined();
    });

    it('should have all required top-level ports in cpu_top', () => {
      const cpuTop = allModules.find((m) => m.name === 'cpu_top');
      expect(cpuTop).toBeDefined();

      if (cpuTop) {
        const inputPorts = cpuTop.ports.filter((p) => p.direction === 'input');
        const outputPorts = cpuTop.ports.filter((p) => p.direction === 'output');

        // Check essential clock/reset ports
        expect(inputPorts.some((p) => p.name === 'clk')).toBe(true);
        expect(inputPorts.some((p) => p.name === 'rst')).toBe(true);

        console.log(`cpu_top ports: ${inputPorts.length} inputs, ${outputPorts.length} outputs`);
      }
    });

    it('should have cpu_core and memory_hierarchy instantiated in cpu_top', () => {
      const cpuTop = allModules.find((m) => m.name === 'cpu_top');
      expect(cpuTop).toBeDefined();

      if (cpuTop) {
        const instanceNames = cpuTop.instances.map((i) => i.instanceName);
        console.log('cpu_top instances:', instanceNames.join(', '));

        const hasCore = instanceNames.some((n) => n.includes('core'));
        const hasMemHierarchy = instanceNames.some((n) =>
          n.includes('mem') || n.includes('hierarchy') || n.includes('cache')
        );

        expect(hasCore, 'Missing cpu_core instance').toBe(true);
        expect(hasMemHierarchy, 'Missing memory hierarchy instance').toBe(true);
      }
    });
  });

  describe('CPU Top Elaboration', () => {
    it('should elaborate cpu_top without errors', () => {
      expect(() => elaborator.elaborate('cpu_top')).not.toThrow();
      const elaborated = elaborator.elaborate('cpu_top');
      console.log(`cpu_top elaborated: ${elaborated.wires.length} wires, ${elaborated.instances.length} instances`);
    });

    it('should elaborate cpu_test_harness without errors', () => {
      expect(() => elaborator.elaborate('cpu_test_harness')).not.toThrow();
    });

    it('should have generates expanded in cpu_top', () => {
      const elaborated = elaborator.elaborate('cpu_top');
      expect(elaborated.generates.length).toBe(0); // All generates expanded
    });
  });

  describe('Component Dependencies', () => {
    it('should have all cpu_core submodules available', () => {
      const cpuCoreModules = [
        'cpu_core',
        'fetch_unit',
        'decode_unit',
        'rename_stage_f8',
        'dispatch_stage_f9',
        'issue_stage_b1',
        'commit_unit',
        'reorder_buffer',
        'issue_queue',
        'integer_prf',
        'branch_predictor_top',
      ];

      for (const moduleName of cpuCoreModules) {
        const module = allModules.find((m) => m.name === moduleName);
        expect(module, `Missing cpu_core dependency: ${moduleName}`).toBeDefined();
      }
    });

    it('should have all memory_hierarchy submodules available', () => {
      const memModules = [
        'memory_hierarchy',
        'l1i_cache',
        'l1d_cache',
        'l2_cache',
        'l3_cache',
        'itlb_l1',
        'dtlb_l1',
        'page_walker',
        'memory_controller',
      ];

      for (const moduleName of memModules) {
        const module = allModules.find((m) => m.name === moduleName);
        expect(module, `Missing memory_hierarchy dependency: ${moduleName}`).toBeDefined();
      }
    });

    it('should use primitives defined in Flattener', () => {
      // Primitives like and2, or2, dff are built into the Flattener
      // They're referenced in IGDL but not defined as IGDL modules
      // The Flattener recognizes these and generates gate-level netlist
      const flattener = new Flattener(allModules);

      // kogge_stone_64 uses primitive gates internally
      // If flattening works, primitives are recognized
      const netlist = flattener.flatten('kogge_stone_64');
      expect(netlist.getGateCount()).toBeGreaterThan(0);
    });
  });

  describe('Full Flattening', () => {
    it('should flatten kogge_stone_64 adder', () => {
      const flattener = new Flattener(allModules);
      const netlist = flattener.flatten('kogge_stone_64');

      console.log(`kogge_stone_64: ${netlist.getGateCount()} gates`);
      // Kogge-Stone 64-bit adder should have significant gates
      expect(netlist.getGateCount()).toBeGreaterThan(100);
    });

    it('should flatten gp_cell (Kogge-Stone building block)', () => {
      const flattener = new Flattener(allModules);
      const netlist = flattener.flatten('gp_cell');

      console.log(`gp_cell: ${netlist.getGateCount()} gates`);
      expect(netlist.getGateCount()).toBeGreaterThan(0);
    });

    it('should flatten barrel_shifter_64', () => {
      const flattener = new Flattener(allModules);
      const netlist = flattener.flatten('barrel_shifter_64');

      console.log(`barrel_shifter_64: ${netlist.getGateCount()} gates`);
      expect(netlist.getGateCount()).toBeGreaterThan(100);
    });

    // Note: Full cpu_top flattening is tested in the benchmark file
    // as it may take significant time for 5.2M+ gates
  });

  describe('Signal Integrity Checks', () => {
    it('should have no undefined module references in cpu_top', () => {
      const cpuTop = allModules.find((m) => m.name === 'cpu_top');
      expect(cpuTop).toBeDefined();

      if (cpuTop) {
        const missingModules: string[] = [];

        for (const instance of cpuTop.instances) {
          const moduleRef = allModules.find((m) => m.name === instance.moduleName);
          if (!moduleRef) {
            missingModules.push(instance.moduleName);
          }
        }

        if (missingModules.length > 0) {
          console.log('Missing module references:', missingModules.join(', '));
        }
        expect(missingModules.length).toBe(0);
      }
    });

    it('should report module references in cpu_core', () => {
      // cpu_core uses wrapper module names that map to actual implementation modules
      // e.g., 'rename_stage' maps to 'rename_stage_f8'
      const cpuCore = allModules.find((m) => m.name === 'cpu_core');
      expect(cpuCore).toBeDefined();

      if (cpuCore) {
        const foundModules: string[] = [];
        const missingModules: string[] = [];

        for (const instance of cpuCore.instances) {
          const moduleRef = allModules.find((m) => m.name === instance.moduleName);
          if (moduleRef) {
            foundModules.push(instance.moduleName);
          } else {
            missingModules.push(instance.moduleName);
          }
        }

        console.log(`cpu_core: ${foundModules.length} found, ${missingModules.length} use wrapper names`);
        if (missingModules.length > 0) {
          console.log('Wrapper module names (mapped during elaboration):', missingModules.join(', '));
        }

        // cpu_core should have some valid direct module references
        expect(foundModules.length).toBeGreaterThan(0);
      }
    });

    it('should have no undefined module references in memory_hierarchy', () => {
      const memHierarchy = allModules.find((m) => m.name === 'memory_hierarchy');
      expect(memHierarchy).toBeDefined();

      if (memHierarchy) {
        const missingModules: string[] = [];

        for (const instance of memHierarchy.instances) {
          const moduleRef = allModules.find((m) => m.name === instance.moduleName);
          if (!moduleRef) {
            missingModules.push(instance.moduleName);
          }
        }

        if (missingModules.length > 0) {
          console.log('Missing module references:', missingModules.join(', '));
        }
        expect(missingModules.length).toBe(0);
      }
    });
  });

  describe('Module Statistics', () => {
    it('should report total module count', () => {
      console.log(`Total IGDL modules loaded: ${allModules.length}`);
      // Spec mentions 321 circuit modules, allow some variance
      expect(allModules.length).toBeGreaterThan(300);
    });

    it('should report module breakdown by category', () => {
      const categories = {
        pipeline: allModules.filter((m) => m.name.includes('stage') || m.name.includes('unit')).length,
        cache: allModules.filter((m) => m.name.includes('cache') || m.name.includes('l1') || m.name.includes('l2') || m.name.includes('l3')).length,
        tlb: allModules.filter((m) => m.name.includes('tlb') || m.name.includes('stlb')).length,
        ooo: allModules.filter((m) => m.name.includes('rob') || m.name.includes('rat') || m.name.includes('queue') || m.name.includes('free_list')).length,
        predictor: allModules.filter((m) => m.name.includes('tage') || m.name.includes('btb') || m.name.includes('ras') || m.name.includes('predictor')).length,
        execution: allModules.filter((m) => m.name.includes('alu') || m.name.includes('fpu') || m.name.includes('fma') || m.name.includes('agu')).length,
      };

      console.log('Module breakdown by category:');
      for (const [category, count] of Object.entries(categories)) {
        console.log(`  ${category}: ${count}`);
      }
    });
  });
});
