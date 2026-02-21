// ABOUTME: Standalone script to test cpu_top flattening with configurable memory.
// ABOUTME: Run with: npx tsx --max-old-space-size=14336 scripts/run-flatten-test.ts

import { Lexer } from '../src/igdl/lexer/Lexer';
import { Parser } from '../src/igdl/parser/Parser';
import { CompactFlattener } from '../src/igdl/flattener/CompactFlattener';
import { ModuleNode } from '../src/igdl/ast/ASTNodes';
import * as fs from 'fs';
import * as path from 'path';
import { getCircuitById } from '../src/assets/circuits/catalog';

async function main() {
  console.log('=== CPU Top Flattening Test ===');
  console.log(`Heap limit: ${Math.round((process as any).memoryUsage?.().heapTotal / 1024 / 1024) || 'unknown'} MB`);
  console.log(`Node version: ${process.version}`);
  console.log(`Platform: ${process.platform}`);
  console.log('');

  const allModules: ModuleNode[] = [];

  // Load cpu_top and dependencies
  const cpuTopMetadata = getCircuitById('cpu_top');
  if (!cpuTopMetadata) {
    throw new Error('cpu_top not found in catalog');
  }

  console.log('Loading main file:', cpuTopMetadata.path);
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
      console.log(`Loaded ${depPath}: ${modules.length} modules`);
      allModules.push(...modules);
    } catch (e) {
      console.error(`Failed to parse ${depPath}:`, e);
      throw e;
    }
  }

  console.log(`Total modules loaded: ${allModules.length}`);
  console.log('');

  // Flatten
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

  console.log('');
  console.log('=== Results ===');
  console.log(`Flattened cpu_top: ${gateCount.toLocaleString()} gates`);
  console.log(`Time: ${timeSec}s`);
  console.log(`Memory delta: ${memUsedMB} MB`);
  console.log(`Final heap used: ${Math.round(process.memoryUsage().heapUsed / 1024 / 1024)} MB`);
  console.log(`Netlist memory: ${Math.round(netlist.getMemoryUsage() / 1024 / 1024)} MB`);

  if (gateCount > 1000000) {
    console.log('\n✅ SUCCESS: Generated over 1M gates!');
  } else {
    console.log('\n❌ FAILED: Expected over 1M gates');
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
