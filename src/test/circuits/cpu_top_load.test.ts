// ABOUTME: Test that cpu_top circuit can be loaded with all dependencies.
// ABOUTME: Verifies the complete CPU can be elaborated and flattened.

import { describe, it, expect, beforeAll } from 'vitest';
import { Lexer } from '../../igdl/lexer/Lexer';
import { Parser } from '../../igdl/parser/Parser';
import { Elaborator } from '../../igdl/elaborator/Elaborator';
import { CompactFlattener } from '../../igdl/flattener/CompactFlattener';
import { ModuleNode } from '../../igdl/ast/ASTNodes';
import * as fs from 'fs';
import * as path from 'path';
import { getCircuitById } from '../../assets/circuits/catalog';

describe('CPU Top Loading', () => {
  let allModules: ModuleNode[] = [];

  beforeAll(async () => {
    const cpuTopMetadata = getCircuitById('cpu_top');
    if (!cpuTopMetadata) {
      throw new Error('cpu_top not found in catalog');
    }

    // Load main file
    const mainPath = path.join(process.cwd(), cpuTopMetadata.path.replace(/^\//, ''));
    console.log('Loading main file:', mainPath);

    // Load all dependencies
    const allPaths = [cpuTopMetadata.path, ...(cpuTopMetadata.dependencies || [])];

    for (const depPath of allPaths) {
      const filePath = path.join(process.cwd(), depPath.replace(/^\//, ''));
      if (!fs.existsSync(filePath)) {
        console.warn(`Dependency not found: ${filePath}`);
        continue;
      }

      const source = fs.readFileSync(filePath, 'utf-8');
      try {
        const lexer = new Lexer(source);
        const tokens = lexer.tokenize();
        const parser = new Parser(tokens);
        const modules = parser.parse();
        const moduleNames = modules.map(m => m.name).join(', ');
        console.log(`Loaded ${depPath}: ${modules.length} modules (${moduleNames})`);
        allModules.push(...modules);
      } catch (e) {
        console.error(`Failed to parse ${depPath}:`, e);
        throw e;
      }
    }

    console.log(`Total modules loaded: ${allModules.length}`);
  });

  it('should load all dependencies', () => {
    expect(allModules.length).toBeGreaterThan(50);
  });

  it('should elaborate cpu_top', () => {
    const elaborator = new Elaborator(allModules);
    const elaborated = elaborator.elaborate('cpu_top');
    console.log(`Elaborated cpu_top: ${elaborated.instances.length} instances`);
    expect(elaborated.instances.length).toBeGreaterThan(0);
  });

  it('should flatten cpu_top with compact flattener', () => {
    console.log('Starting compact flattening...');
    const startTime = Date.now();
    const startMem = process.memoryUsage().heapUsed;

    const flattener = new CompactFlattener(allModules);
    const netlist = flattener.flatten('cpu_top');

    const endTime = Date.now();
    const endMem = process.memoryUsage().heapUsed;

    const gateCount = netlist.gateCount;
    const memUsedMB = Math.round((endMem - startMem) / 1024 / 1024);
    const timeSec = Math.round((endTime - startTime) / 1000);

    console.log(`Flattened cpu_top: ${gateCount.toLocaleString()} gates`);
    console.log(`Time: ${timeSec}s, Memory delta: ${memUsedMB} MB`);
    console.log(`Netlist memory: ${Math.round(netlist.getMemoryUsage() / 1024 / 1024)} MB`);

    // Should have millions of gates
    expect(gateCount).toBeGreaterThan(1000000);
  });
});
