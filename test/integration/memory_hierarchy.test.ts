// ABOUTME: Integration tests for memory_hierarchy.igdl elaboration.
// ABOUTME: Verifies cache interconnect, TLB integration, and memory controller.

import { describe, it, expect, beforeAll } from 'vitest';
import {
  loadAllCircuitsArray,
} from '../utils/igdl-loader';
import { Elaborator } from '../../src/igdl/elaborator/Elaborator';
import type { ModuleNode } from '../../src/igdl/ast/ASTNodes';

describe('memory_hierarchy.igdl Elaboration', () => {
  let allModules: ModuleNode[];
  let elaborator: Elaborator;

  beforeAll(() => {
    allModules = loadAllCircuitsArray();
    elaborator = new Elaborator(allModules);
  });

  describe('Cache Modules', () => {
    it('should find L1 instruction cache modules', () => {
      const l1iModules = [
        'l1i_cache',
        'l1i_tag_entry',
        'l1i_tag_set',
        'l1i_data_line',
        'l1i_data_set',
        'l1i_data_array',
        'l1i_mshr',
        'l1i_mshr_entry',
      ];

      for (const moduleName of l1iModules) {
        const module = allModules.find((m) => m.name === moduleName);
        expect(module, `Missing module: ${moduleName}`).toBeDefined();
      }
    });

    it('should find L1 data cache modules', () => {
      const l1dModules = [
        'l1d_cache',
        'l1d_tag_entry',
        'l1d_tag_set',
        'l1d_tag_array',
        'l1d_data_line',
        'l1d_data_set',
        'l1d_data_array',
        'l1d_mshr',
        'l1d_mshr_entry',
        'l1d_store_forward',
        'l1d_write_buffer',
      ];

      for (const moduleName of l1dModules) {
        const module = allModules.find((m) => m.name === moduleName);
        expect(module, `Missing module: ${moduleName}`).toBeDefined();
      }
    });

    it('should find L2 cache modules', () => {
      const l2Modules = [
        'l2_cache',
        'l2_tag_array',
        'l2_data_array',
        'l2_mshr',
        'l2_arbiter',
      ];

      for (const moduleName of l2Modules) {
        const module = allModules.find((m) => m.name === moduleName);
        expect(module, `Missing module: ${moduleName}`).toBeDefined();
      }
    });

    it('should find L3 cache modules', () => {
      const l3Modules = [
        'l3_cache',
        'l3_tag_array',
        'l3_data_array',
        'l3_inclusion',
        'l3_mshr',
      ];

      for (const moduleName of l3Modules) {
        const module = allModules.find((m) => m.name === moduleName);
        expect(module, `Missing module: ${moduleName}`).toBeDefined();
      }
    });
  });

  describe('TLB Modules', () => {
    it('should find instruction TLB modules', () => {
      const itlbModules = [
        'itlb_l1',
        'stlb', // Shared TLB serves as L2 for both I and D
      ];

      for (const moduleName of itlbModules) {
        const module = allModules.find((m) => m.name === moduleName);
        expect(module, `Missing module: ${moduleName}`).toBeDefined();
      }
    });

    it('should find data TLB modules', () => {
      const dtlbModules = [
        'dtlb_l1',
        'dtlb_l2',
      ];

      for (const moduleName of dtlbModules) {
        const module = allModules.find((m) => m.name === moduleName);
        expect(module, `Missing module: ${moduleName}`).toBeDefined();
      }
    });

    it('should find page walker module', () => {
      const module = allModules.find((m) => m.name === 'page_walker');
      expect(module, 'Missing page_walker module').toBeDefined();
    });

    it('should find TLB common modules', () => {
      const tlbModules = [
        'tlb_entry',
        'tlb_cam_64',
        'tlb_cam_cell',
      ];

      for (const moduleName of tlbModules) {
        const module = allModules.find((m) => m.name === moduleName);
        expect(module, `Missing module: ${moduleName}`).toBeDefined();
      }
    });
  });

  describe('Memory Controller Modules', () => {
    it('should find memory controller module', () => {
      const module = allModules.find((m) => m.name === 'memory_controller');
      expect(module, 'Missing memory_controller module').toBeDefined();
    });

    it('should find DRAM timing and scheduling modules', () => {
      const dramModules = [
        'dram_timing_checker',
        'dram_frfcfs_scheduler',
        'dram_bank_state',
        'dram_request_queue',
      ];

      for (const moduleName of dramModules) {
        const module = allModules.find((m) => m.name === moduleName);
        expect(module, `Missing module: ${moduleName}`).toBeDefined();
      }
    });
  });

  describe('Cache Elaboration', () => {
    it('should elaborate l1i_cache without errors', () => {
      expect(() => elaborator.elaborate('l1i_cache')).not.toThrow();
    });

    it('should elaborate l1d_cache without errors', () => {
      expect(() => elaborator.elaborate('l1d_cache')).not.toThrow();
    });

    it('should elaborate l2_cache without errors', () => {
      expect(() => elaborator.elaborate('l2_cache')).not.toThrow();
    });

    it('should elaborate l3_cache without errors', () => {
      expect(() => elaborator.elaborate('l3_cache')).not.toThrow();
    });

    it('should elaborate l1d_store_forward without errors', () => {
      expect(() => elaborator.elaborate('l1d_store_forward')).not.toThrow();
    });
  });

  describe('TLB Elaboration', () => {
    it('should elaborate itlb_l1 without errors', () => {
      expect(() => elaborator.elaborate('itlb_l1')).not.toThrow();
    });

    it('should elaborate dtlb_l1 without errors', () => {
      expect(() => elaborator.elaborate('dtlb_l1')).not.toThrow();
    });

    it('should elaborate dtlb_l2 without errors', () => {
      expect(() => elaborator.elaborate('dtlb_l2')).not.toThrow();
    });

    it('should elaborate stlb without errors', () => {
      expect(() => elaborator.elaborate('stlb')).not.toThrow();
    });

    it('should elaborate page_walker without errors', () => {
      expect(() => elaborator.elaborate('page_walker')).not.toThrow();
    });
  });

  describe('Memory Controller Elaboration', () => {
    it('should elaborate memory_controller without errors', () => {
      expect(() => elaborator.elaborate('memory_controller')).not.toThrow();
    });

    it('should elaborate dram_timing_checker without errors', () => {
      expect(() => elaborator.elaborate('dram_timing_checker')).not.toThrow();
    });

    it('should elaborate dram_frfcfs_scheduler without errors', () => {
      expect(() => elaborator.elaborate('dram_frfcfs_scheduler')).not.toThrow();
    });
  });

  describe('Memory Hierarchy Integration', () => {
    it('should elaborate memory_hierarchy without errors', () => {
      expect(() => elaborator.elaborate('memory_hierarchy')).not.toThrow();
      const elaborated = elaborator.elaborate('memory_hierarchy');
      console.log(`memory_hierarchy elaborated: ${elaborated.wires.length} wires, ${elaborated.instances.length} instances`);
    });

    it('should have all required cache levels instantiated in memory_hierarchy', () => {
      const memHierarchy = allModules.find((m) => m.name === 'memory_hierarchy');
      if (memHierarchy) {
        const instanceNames = memHierarchy.instances.map((i) => i.instanceName);
        console.log('memory_hierarchy instances:', instanceNames.join(', '));

        // Check for key components
        const hasL1I = instanceNames.some((n) => n.includes('l1i') || n.includes('icache'));
        const hasL1D = instanceNames.some((n) => n.includes('l1d') || n.includes('dcache'));
        const hasL2 = instanceNames.some((n) => n.includes('l2'));
        const hasL3 = instanceNames.some((n) => n.includes('l3'));
        const hasTLB = instanceNames.some((n) => n.includes('tlb'));

        expect(hasL1I, 'Missing L1 I-cache instance').toBe(true);
        expect(hasL1D, 'Missing L1 D-cache instance').toBe(true);
        expect(hasL2, 'Missing L2 cache instance').toBe(true);
        expect(hasL3, 'Missing L3 cache instance').toBe(true);
        expect(hasTLB, 'Missing TLB instance').toBe(true);
      }
    });
  });

  describe('Cache Parameters', () => {
    it('should have L1I cache with correct port structure', () => {
      const l1i = allModules.find((m) => m.name === 'l1i_cache');
      expect(l1i).toBeDefined();

      if (l1i) {
        const inputPorts = l1i.ports.filter((p) => p.direction === 'input');
        const outputPorts = l1i.ports.filter((p) => p.direction === 'output');

        // Verify essential ports exist
        expect(inputPorts.some((p) => p.name === 'clk')).toBe(true);
        expect(inputPorts.some((p) => p.name === 'rst')).toBe(true);
        expect(inputPorts.some((p) => p.name.includes('addr') || p.name.includes('pc'))).toBe(true);

        console.log(`l1i_cache: ${inputPorts.length} inputs, ${outputPorts.length} outputs`);
      }
    });

    it('should have L1D cache with correct port structure', () => {
      const l1d = allModules.find((m) => m.name === 'l1d_cache');
      expect(l1d).toBeDefined();

      if (l1d) {
        const inputPorts = l1d.ports.filter((p) => p.direction === 'input');
        const outputPorts = l1d.ports.filter((p) => p.direction === 'output');

        // Verify essential ports exist
        expect(inputPorts.some((p) => p.name === 'clk')).toBe(true);
        expect(inputPorts.some((p) => p.name === 'rst')).toBe(true);

        console.log(`l1d_cache: ${inputPorts.length} inputs, ${outputPorts.length} outputs`);
      }
    });
  });
});
