// ABOUTME: Performance benchmarks for circuit flattening and simulation.
// ABOUTME: Tests gate evaluation rate and elaboration performance.

import { describe, it, expect, beforeAll } from 'vitest';
import { loadAllCircuitsArray } from '../utils/igdl-loader';
import { Flattener } from '../../src/igdl/flattener/Flattener';
import { Elaborator } from '../../src/igdl/elaborator/Elaborator';
import { CPUSimulator } from '../utils/cpu-simulator';
import type { ModuleNode } from '../../src/igdl/ast/ASTNodes';
import type { Netlist } from '../../src/core/simulation/Netlist';
import { SignalState } from '../../src/core/simulation/GateTypes';

describe('Performance Benchmarks', () => {
  let allModules: ModuleNode[];
  let flattener: Flattener;
  let elaborator: Elaborator;

  beforeAll(() => {
    allModules = loadAllCircuitsArray();
    flattener = new Flattener(allModules);
    elaborator = new Elaborator(allModules);
  });

  describe('Flattening Performance', () => {
    it('should flatten kogge_stone_64 within reasonable time', () => {
      const iterations = 10;
      const start = performance.now();

      for (let i = 0; i < iterations; i++) {
        const freshFlattener = new Flattener(allModules);
        freshFlattener.flatten('kogge_stone_64');
      }

      const elapsed = performance.now() - start;
      const avgTime = elapsed / iterations;

      console.log(`kogge_stone_64 flattening: ${avgTime.toFixed(2)}ms average (${iterations} iterations)`);
      expect(avgTime).toBeLessThan(500); // Should flatten in under 500ms
    });

    it('should flatten barrel_shifter_64 within reasonable time', () => {
      const iterations = 10;
      const start = performance.now();

      for (let i = 0; i < iterations; i++) {
        const freshFlattener = new Flattener(allModules);
        freshFlattener.flatten('barrel_shifter_64');
      }

      const elapsed = performance.now() - start;
      const avgTime = elapsed / iterations;

      console.log(`barrel_shifter_64 flattening: ${avgTime.toFixed(2)}ms average (${iterations} iterations)`);
      expect(avgTime).toBeLessThan(500);
    });

    it('should report gate counts for key modules', () => {
      const modules = [
        'gp_cell',
        'kogge_stone_64',
        'barrel_shifter_64',
        'register_64',
      ];

      console.log('\nGate counts:');
      for (const moduleName of modules) {
        try {
          const netlist = flattener.flatten(moduleName);
          console.log(`  ${moduleName}: ${netlist.getGateCount()} gates, wave depth ${netlist.maxWaveLevel}`);
        } catch {
          console.log(`  ${moduleName}: failed to flatten`);
        }
      }
    });
  });

  describe('CPU Simulation Performance', () => {
    it('should measure gate evaluation rate on kogge_stone_64', () => {
      const netlist = flattener.flatten('kogge_stone_64');
      const sim = new CPUSimulator(netlist);

      const iterations = 1000;
      const gateCount = netlist.getGateCount();

      // Warm up
      for (let i = 0; i < 10; i++) {
        sim.settle();
      }

      // Benchmark
      const start = performance.now();
      for (let i = 0; i < iterations; i++) {
        // Set random-ish inputs to force re-evaluation
        const bit = i % 64;
        const inputName = `a[${bit}]`;
        try {
          sim.setInput(inputName, i % 2 === 0 ? SignalState.HIGH : SignalState.LOW);
        } catch {
          // Input might not exist
        }
        sim.settle();
      }
      const elapsed = performance.now() - start;

      const totalGateEvals = gateCount * iterations;
      const gatesPerSecond = (totalGateEvals / elapsed) * 1000;

      console.log(`\nKogge-Stone 64-bit Adder Performance:`);
      console.log(`  Gates: ${gateCount}`);
      console.log(`  Iterations: ${iterations}`);
      console.log(`  Total time: ${elapsed.toFixed(2)}ms`);
      console.log(`  Gate evaluations: ${(totalGateEvals / 1e6).toFixed(2)}M`);
      console.log(`  Rate: ${(gatesPerSecond / 1e6).toFixed(2)}M gates/sec`);

      // CPU-based simulation will be slower than GPU target (500M gates/sec)
      // But should still be reasonable for testing
      expect(gatesPerSecond).toBeGreaterThan(1e6); // At least 1M gates/sec on CPU
    });

    it('should measure settle iterations for combinational circuits', () => {
      const netlist = flattener.flatten('kogge_stone_64');
      const sim = new CPUSimulator(netlist);

      // Set specific inputs
      sim.setInputVector('a', 0x123456789ABCDEFn, 64);
      sim.setInputVector('b', 0xFEDCBA9876543210n, 64);
      sim.setInput('cin', SignalState.LOW);

      const settleIterations = sim.settle();

      console.log(`\nKogge-Stone settle iterations: ${settleIterations}`);
      console.log(`  Wave depth: ${netlist.maxWaveLevel}`);

      // Should settle in few iterations for combinational logic
      expect(settleIterations).toBeLessThan(50);
    });

    it('should test sequential circuit stepping', () => {
      // Try to find a circuit with DFFs
      let dffNetlist: Netlist | null = null;
      for (const mod of allModules) {
        if (mod.name.includes('register') && !mod.name.includes('prf')) {
          try {
            dffNetlist = flattener.flatten(mod.name);
            if (dffNetlist && dffNetlist.getGateCount() > 0) {
              console.log(`\nFound sequential circuit: ${mod.name}`);
              break;
            }
          } catch {
            // Module might not flatten
          }
        }
      }

      if (dffNetlist) {
        const sim = new CPUSimulator(dffNetlist);

        // Run multiple clock cycles
        const cycles = 10;
        const start = performance.now();

        for (let i = 0; i < cycles; i++) {
          sim.step();
        }

        const elapsed = performance.now() - start;
        console.log(`  ${cycles} clock cycles in ${elapsed.toFixed(2)}ms`);
        console.log(`  ${(cycles / elapsed * 1000).toFixed(2)} cycles/sec`);
      } else {
        console.log('No suitable sequential circuit found for stepping test');
      }
    });
  });

  describe('Elaboration Performance', () => {
    it('should measure elaboration time for key modules', () => {
      const modules = [
        'fetch_unit',
        'decode_unit',
        'branch_predictor_top',
        'reorder_buffer',
        'issue_queue',
        'l1i_cache',
        'l1d_cache',
        'memory_controller',
      ];

      console.log('\nElaboration times:');
      for (const moduleName of modules) {
        try {
          const start = performance.now();
          elaborator.elaborate(moduleName);
          const elapsed = performance.now() - start;
          console.log(`  ${moduleName}: ${elapsed.toFixed(2)}ms`);
        } catch (e) {
          console.log(`  ${moduleName}: failed - ${(e as Error).message.slice(0, 50)}...`);
        }
      }
    });

    it('should elaborate cpu_core within reasonable time', () => {
      const start = performance.now();
      const elaborated = elaborator.elaborate('cpu_core');
      const elapsed = performance.now() - start;

      console.log(`\ncpu_core elaboration: ${elapsed.toFixed(2)}ms`);
      console.log(`  Wires: ${elaborated.wires.length}`);
      console.log(`  Instances: ${elaborated.instances.length}`);

      expect(elapsed).toBeLessThan(5000); // Should elaborate in under 5 seconds
    });

    it('should elaborate memory_hierarchy within reasonable time', () => {
      const start = performance.now();
      const elaborated = elaborator.elaborate('memory_hierarchy');
      const elapsed = performance.now() - start;

      console.log(`\nmemory_hierarchy elaboration: ${elapsed.toFixed(2)}ms`);
      console.log(`  Wires: ${elaborated.wires.length}`);
      console.log(`  Instances: ${elaborated.instances.length}`);

      expect(elapsed).toBeLessThan(5000);
    });

    it('should elaborate cpu_top within reasonable time', () => {
      const start = performance.now();
      const elaborated = elaborator.elaborate('cpu_top');
      const elapsed = performance.now() - start;

      console.log(`\ncpu_top elaboration: ${elapsed.toFixed(2)}ms`);
      console.log(`  Wires: ${elaborated.wires.length}`);
      console.log(`  Instances: ${elaborated.instances.length}`);

      expect(elapsed).toBeLessThan(10000); // Under 10 seconds for full CPU
    });
  });

  describe('Memory Usage', () => {
    it('should report approximate memory for flattened circuits', () => {
      // Each gate uses roughly:
      // - 4 bytes for type
      // - 4 bytes for id
      // - 32 bytes for inputs array (8 inputs * 4 bytes)
      // - 4 bytes for waveLevel
      // Total: ~44 bytes per gate

      const netlist = flattener.flatten('kogge_stone_64');
      const gateCount = netlist.getGateCount();
      const estimatedBytes = gateCount * 44;

      console.log(`\nMemory estimate for kogge_stone_64:`);
      console.log(`  Gates: ${gateCount}`);
      console.log(`  Estimated: ${(estimatedBytes / 1024).toFixed(2)} KB`);

      // For full CPU (5.2M gates): ~218 MB
      const fullCpuGates = 5_200_000;
      const fullCpuBytes = fullCpuGates * 44;
      console.log(`\nEstimated for full CPU (5.2M gates):`);
      console.log(`  Estimated: ${(fullCpuBytes / 1024 / 1024).toFixed(2)} MB`);
    });
  });
});
