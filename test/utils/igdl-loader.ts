// ABOUTME: Test utilities for loading and parsing IGDL circuit files.
// ABOUTME: Provides helpers for elaboration and flattening in integration tests.

import { readFileSync, readdirSync, statSync } from 'fs';
import { join, resolve } from 'path';
import { Lexer } from '../../src/igdl/lexer/Lexer';
import { Parser } from '../../src/igdl/parser/Parser';
import { Elaborator } from '../../src/igdl/elaborator/Elaborator';
import { Flattener } from '../../src/igdl/flattener/Flattener';
import type { ModuleNode } from '../../src/igdl/ast/ASTNodes';
import type { Netlist } from '../../src/core/simulation/Netlist';

const CIRCUITS_DIR = resolve(__dirname, '../../src/assets/circuits');

/**
 * Recursively find all .igdl files in a directory.
 */
export function findIGDLFiles(dir: string = CIRCUITS_DIR): string[] {
  const files: string[] = [];

  function walk(currentDir: string): void {
    const entries = readdirSync(currentDir);
    for (const entry of entries) {
      const fullPath = join(currentDir, entry);
      const stat = statSync(fullPath);
      if (stat.isDirectory()) {
        walk(fullPath);
      } else if (entry.endsWith('.igdl')) {
        files.push(fullPath);
      }
    }
  }

  walk(dir);
  return files;
}

/**
 * Load and parse a single IGDL file.
 */
export function parseIGDLFile(filePath: string): ModuleNode[] {
  const source = readFileSync(filePath, 'utf-8');
  const lexer = new Lexer(source);
  const tokens = lexer.tokenize();
  const parser = new Parser(tokens);
  return parser.parse();
}

/**
 * Load and parse all IGDL files in the circuits directory.
 * Returns a map of module name to ModuleNode.
 */
export function loadAllCircuits(): Map<string, ModuleNode> {
  const moduleMap = new Map<string, ModuleNode>();
  const files = findIGDLFiles();

  for (const file of files) {
    try {
      const modules = parseIGDLFile(file);
      for (const module of modules) {
        if (moduleMap.has(module.name)) {
          console.warn(`Duplicate module definition: ${module.name}`);
        }
        moduleMap.set(module.name, module);
      }
    } catch (error) {
      console.error(`Error parsing ${file}:`, error);
      throw error;
    }
  }

  return moduleMap;
}

/**
 * Load all circuits and return as an array for Elaborator/Flattener.
 */
export function loadAllCircuitsArray(): ModuleNode[] {
  const moduleMap = loadAllCircuits();
  return Array.from(moduleMap.values());
}

/**
 * Elaborate a specific module by name.
 */
export function elaborateModule(moduleName: string): ModuleNode {
  const modules = loadAllCircuitsArray();
  const elaborator = new Elaborator(modules);
  return elaborator.elaborate(moduleName);
}

/**
 * Flatten a specific module to a gate-level netlist.
 */
export function flattenModule(moduleName: string): Netlist {
  const modules = loadAllCircuitsArray();

  // First elaborate all modules
  const elaborator = new Elaborator(modules);
  const elaboratedModules: ModuleNode[] = [];

  for (const module of modules) {
    try {
      const elaborated = elaborator.elaborate(module.name);
      elaboratedModules.push(elaborated);
    } catch {
      // Some modules may not need elaboration
      elaboratedModules.push(module);
    }
  }

  // Then flatten the target module
  const flattener = new Flattener(elaboratedModules);
  return flattener.flatten(moduleName);
}

/**
 * Count gates by type in a netlist.
 */
export function countGatesByType(netlist: Netlist): Map<string, number> {
  const counts = new Map<string, number>();

  for (const gate of netlist.gates) {
    const typeName = gate.type.toString();
    counts.set(typeName, (counts.get(typeName) ?? 0) + 1);
  }

  return counts;
}

/**
 * Get a summary of the netlist for reporting.
 */
export function getNetlistSummary(netlist: Netlist): {
  totalGates: number;
  inputs: number;
  outputs: number;
  maxWaveLevel: number;
  gatesByType: Map<string, number>;
} {
  return {
    totalGates: netlist.getGateCount(),
    inputs: netlist.getInputCount(),
    outputs: netlist.getOutputCount(),
    maxWaveLevel: netlist.maxWaveLevel,
    gatesByType: countGatesByType(netlist),
  };
}

/**
 * Verify module port connectivity.
 * Returns a list of unconnected ports.
 */
export function findUnconnectedPorts(module: ModuleNode): string[] {
  const unconnected: string[] = [];
  const connectedWires = new Set<string>();

  // Collect all wire names mentioned in assigns
  for (const assign of module.assigns) {
    if (assign.target.kind === 'identifier') {
      connectedWires.add(assign.target.name);
    }
  }

  // Collect all wire names mentioned in instances
  for (const instance of module.instances) {
    for (const conn of instance.connections) {
      if (conn.expression.kind === 'identifier') {
        connectedWires.add(conn.expression.name);
      }
    }
  }

  // Check each port
  for (const port of module.ports) {
    if (port.direction === 'output' && !connectedWires.has(port.name)) {
      unconnected.push(port.name);
    }
  }

  return unconnected;
}
