// ABOUTME: Dynamic IGDL circuit loader for loading circuits at runtime.
// ABOUTME: Supports loading from file paths, URLs, and raw source strings.

import { Lexer } from '../../igdl/lexer/Lexer';
import { Parser } from '../../igdl/parser/Parser';
import { Elaborator } from '../../igdl/elaborator/Elaborator';
import { Flattener } from '../../igdl/flattener/Flattener';
import { Netlist } from '../simulation/Netlist';
import { ModuleNode } from '../../igdl/ast/ASTNodes';

/**
 * Performance metrics collected during circuit loading.
 */
export interface LoadingMetrics {
  fetchTimeMs: number;
  parseTimeMs: number;
  elaborateTimeMs: number;
  flattenTimeMs: number;
  totalTimeMs: number;
  tokenCount: number;
  moduleCount: number;
  gateCount: number;
}

/**
 * Result of loading a circuit.
 */
export interface LoadedCircuit {
  netlist: Netlist;
  metrics: LoadingMetrics;
  source: string;
  topModule: string;
}

/**
 * Loads IGDL circuits from various sources and converts them to netlists.
 */
export class CircuitLoader {
  private moduleCache: Map<string, ModuleNode[]> = new Map();

  /**
   * Load circuit source from a file path (relative to assets).
   */
  async loadFromPath(path: string): Promise<string> {
    const start = performance.now();

    try {
      // In development, Vite serves assets from /src/assets
      // In production, they're in the build output
      const response = await fetch(path);

      if (!response.ok) {
        throw new Error(`Failed to load circuit: ${response.status} ${response.statusText}`);
      }

      const source = await response.text();
      console.log(`Fetched ${path} in ${(performance.now() - start).toFixed(2)}ms (${source.length} bytes)`);

      return source;
    } catch (error) {
      throw new Error(`Failed to load circuit from ${path}: ${error}`);
    }
  }

  /**
   * Load circuit source from an absolute URL.
   */
  async loadFromUrl(url: string): Promise<string> {
    const start = performance.now();

    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Failed to fetch circuit: ${response.status} ${response.statusText}`);
    }

    const source = await response.text();
    console.log(`Fetched ${url} in ${(performance.now() - start).toFixed(2)}ms (${source.length} bytes)`);

    return source;
  }

  /**
   * Parse IGDL source and elaborate into a netlist.
   */
  parseAndElaborate(source: string, topModule: string): LoadedCircuit {
    const metrics: LoadingMetrics = {
      fetchTimeMs: 0,
      parseTimeMs: 0,
      elaborateTimeMs: 0,
      flattenTimeMs: 0,
      totalTimeMs: 0,
      tokenCount: 0,
      moduleCount: 0,
      gateCount: 0,
    };

    const totalStart = performance.now();

    // Tokenize and parse
    const parseStart = performance.now();
    const lexer = new Lexer(source);
    const tokens = lexer.tokenize();
    metrics.tokenCount = tokens.length;

    const parser = new Parser(tokens);
    const modules = parser.parse();
    metrics.moduleCount = modules.length;
    metrics.parseTimeMs = performance.now() - parseStart;

    console.log(`Parsed: ${tokens.length} tokens, ${modules.length} modules in ${metrics.parseTimeMs.toFixed(2)}ms`);

    // Elaborate (expand generate blocks)
    const elaborateStart = performance.now();
    const elaborator = new Elaborator(modules);
    const elaboratedModule = elaborator.elaborate(topModule);
    metrics.elaborateTimeMs = performance.now() - elaborateStart;

    console.log(`Elaborated: ${elaboratedModule.instances.length} instances in ${metrics.elaborateTimeMs.toFixed(2)}ms`);

    // Flatten to gate-level netlist
    const flattenStart = performance.now();
    const flattener = new Flattener([...modules, elaboratedModule]);
    const netlist = flattener.flatten(topModule);
    metrics.flattenTimeMs = performance.now() - flattenStart;
    metrics.gateCount = netlist.getGateCount();

    console.log(`Flattened: ${metrics.gateCount} gates in ${metrics.flattenTimeMs.toFixed(2)}ms`);

    metrics.totalTimeMs = performance.now() - totalStart;
    console.log(`Total loading time: ${metrics.totalTimeMs.toFixed(2)}ms`);

    return {
      netlist,
      metrics,
      source,
      topModule,
    };
  }

  /**
   * Load and elaborate a circuit from a path.
   */
  async loadCircuit(path: string, topModule: string): Promise<LoadedCircuit> {
    const fetchStart = performance.now();
    const source = await this.loadFromPath(path);
    const fetchTime = performance.now() - fetchStart;

    const result = this.parseAndElaborate(source, topModule);
    result.metrics.fetchTimeMs = fetchTime;
    result.metrics.totalTimeMs += fetchTime;

    return result;
  }

  /**
   * Load multiple IGDL files and combine them for hierarchical circuits.
   */
  async loadCircuitWithDependencies(
    paths: string[],
    topModule: string
  ): Promise<LoadedCircuit> {
    const metrics: LoadingMetrics = {
      fetchTimeMs: 0,
      parseTimeMs: 0,
      elaborateTimeMs: 0,
      flattenTimeMs: 0,
      totalTimeMs: 0,
      tokenCount: 0,
      moduleCount: 0,
      gateCount: 0,
    };

    const totalStart = performance.now();
    const allModules: ModuleNode[] = [];

    // Fetch all files in parallel
    const fetchStart = performance.now();
    const sources = await Promise.all(paths.map(p => this.loadFromPath(p)));
    metrics.fetchTimeMs = performance.now() - fetchStart;

    // Parse all sources
    const parseStart = performance.now();
    for (const source of sources) {
      const lexer = new Lexer(source);
      const tokens = lexer.tokenize();
      metrics.tokenCount += tokens.length;

      const parser = new Parser(tokens);
      const modules = parser.parse();
      allModules.push(...modules);
    }
    metrics.moduleCount = allModules.length;
    metrics.parseTimeMs = performance.now() - parseStart;

    console.log(`Parsed ${paths.length} files: ${metrics.tokenCount} tokens, ${metrics.moduleCount} modules`);

    // Elaborate
    const elaborateStart = performance.now();
    const elaborator = new Elaborator(allModules);
    const elaboratedModule = elaborator.elaborate(topModule);
    metrics.elaborateTimeMs = performance.now() - elaborateStart;

    // Flatten
    const flattenStart = performance.now();
    const flattener = new Flattener([...allModules, elaboratedModule]);
    const netlist = flattener.flatten(topModule);
    metrics.flattenTimeMs = performance.now() - flattenStart;
    metrics.gateCount = netlist.getGateCount();

    metrics.totalTimeMs = performance.now() - totalStart;

    console.log(`Loaded circuit with ${paths.length} dependencies: ${metrics.gateCount} gates in ${metrics.totalTimeMs.toFixed(2)}ms`);

    return {
      netlist,
      metrics,
      source: sources.join('\n\n// --- File boundary ---\n\n'),
      topModule,
    };
  }

  /**
   * Clear the module cache.
   */
  clearCache(): void {
    this.moduleCache.clear();
  }
}

// Singleton instance for convenience
let loaderInstance: CircuitLoader | null = null;

export function getCircuitLoader(): CircuitLoader {
  if (!loaderInstance) {
    loaderInstance = new CircuitLoader();
  }
  return loaderInstance;
}
