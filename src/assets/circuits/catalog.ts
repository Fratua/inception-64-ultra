// ABOUTME: Circuit catalog defining all available circuits for testing.
// ABOUTME: Provides metadata including estimated gate counts and paths.

/**
 * Metadata for a loadable circuit.
 */
export interface CircuitMetadata {
  id: string;
  name: string;
  path: string;
  estimatedGates: number;
  topModule: string;
  description: string;
  category: CircuitCategory;
  dependencies?: string[];
}

/**
 * Categories for organizing circuits.
 */
export type CircuitCategory =
  | 'arithmetic'
  | 'memory'
  | 'execution'
  | 'pipeline'
  | 'ooo'
  | 'branch'
  | 'cache'
  | 'smt'
  | 'full';

/**
 * All available circuits organized by complexity level.
 */
export const CIRCUIT_CATALOG: CircuitMetadata[] = [
  // Level 1: Basic combinational (< 500 gates)
  {
    id: 'ripple_adder_64',
    name: 'Ripple Adder (64-bit)',
    path: '/src/assets/circuits/ripple_adder_64.igdl',
    estimatedGates: 320,
    topModule: 'ripple_adder_64',
    description: 'Simple 64-bit ripple carry adder - baseline test',
    category: 'arithmetic',
  },
  {
    id: 'decoder',
    name: 'Decoder (9-to-512)',
    path: '/src/assets/circuits/decoder.igdl',
    estimatedGates: 100,
    topModule: 'decoder_9to512',
    description: 'Address decoder with enable logic',
    category: 'memory',
  },

  // Level 2: Medium complexity (500-2000 gates)
  {
    id: 'register_64',
    name: 'Register File (64-bit)',
    path: '/src/assets/circuits/register_64.igdl',
    estimatedGates: 800,
    topModule: 'register_64',
    description: '64-bit register with parallel load',
    category: 'memory',
    dependencies: ['/src/assets/circuits/register_cell.igdl'],
  },
  {
    id: 'kogge_stone_64',
    name: 'Kogge-Stone Adder (64-bit)',
    path: '/src/assets/circuits/kogge_stone_64.igdl',
    estimatedGates: 1400,
    topModule: 'kogge_stone_64',
    description: 'Fast parallel prefix adder with O(log n) delay',
    category: 'arithmetic',
  },
  {
    id: 'integer_prf',
    name: 'Integer PRF',
    path: '/src/assets/circuits/integer_prf.igdl',
    estimatedGates: 1500,
    topModule: 'integer_prf',
    description: 'Physical register file for integer values',
    category: 'memory',
  },

  // Level 3: Execution units (2000-10000 gates)
  {
    id: 'simple_alu',
    name: 'Simple ALU',
    path: '/src/assets/circuits/microarch/execution/simple_alu.igdl',
    estimatedGates: 5000,
    topModule: 'simple_alu',
    description: 'Basic integer ALU with add/sub/logic operations',
    category: 'execution',
  },
  {
    id: 'complex_alu',
    name: 'Complex ALU',
    path: '/src/assets/circuits/microarch/execution/complex_alu.igdl',
    estimatedGates: 8000,
    topModule: 'complex_alu',
    description: 'ALU with multiply, divide, shift operations',
    category: 'execution',
  },
  {
    id: 'branch_unit',
    name: 'Branch Unit',
    path: '/src/assets/circuits/microarch/execution/branch_unit.igdl',
    estimatedGates: 3000,
    topModule: 'branch_unit',
    description: 'Branch target computation and resolution',
    category: 'execution',
  },

  // Level 4: Pipeline stages (10000-20000 gates)
  {
    id: 'fetch_stage',
    name: 'Fetch Stage',
    path: '/src/assets/circuits/microarch/pipeline/fetch_stage.igdl',
    estimatedGates: 15000,
    topModule: 'fetch_stage',
    description: 'Instruction fetch with branch prediction interface',
    category: 'pipeline',
  },
  {
    id: 'decode_stage',
    name: 'Decode Stage',
    path: '/src/assets/circuits/microarch/pipeline/decode_stage.igdl',
    estimatedGates: 12000,
    topModule: 'decode_stage',
    description: 'Instruction decode and micro-op generation',
    category: 'pipeline',
  },
  {
    id: 'rename_stage',
    name: 'Rename Stage',
    path: '/src/assets/circuits/microarch/pipeline/rename_stage.igdl',
    estimatedGates: 10000,
    topModule: 'rename_stage',
    description: 'Register renaming with RAT',
    category: 'pipeline',
  },

  // Level 5: Out-of-order structures (20000-30000 gates)
  {
    id: 'issue_queue',
    name: 'Issue Queue',
    path: '/src/assets/circuits/microarch/ooo/issue_queue.igdl',
    estimatedGates: 20000,
    topModule: 'issue_queue',
    description: 'Instruction scheduling with wakeup logic',
    category: 'ooo',
  },
  {
    id: 'rob',
    name: 'Reorder Buffer',
    path: '/src/assets/circuits/microarch/ooo/rob.igdl',
    estimatedGates: 25000,
    topModule: 'rob',
    description: '256-entry reorder buffer for in-order commit',
    category: 'ooo',
  },
  {
    id: 'load_queue',
    name: 'Load Queue',
    path: '/src/assets/circuits/microarch/ooo/load_queue.igdl',
    estimatedGates: 15000,
    topModule: 'load_queue',
    description: 'Load speculation and disambiguation',
    category: 'ooo',
  },
  {
    id: 'store_queue',
    name: 'Store Queue',
    path: '/src/assets/circuits/microarch/ooo/store_queue.igdl',
    estimatedGates: 18000,
    topModule: 'store_queue',
    description: 'Store buffer with forwarding',
    category: 'ooo',
  },

  // Level 6: Branch prediction (~15000 gates)
  {
    id: 'branch_predictor',
    name: 'Branch Predictor',
    path: '/src/assets/circuits/microarch/branch-predictor/branch_predictor_top.igdl',
    estimatedGates: 15000,
    topModule: 'branch_predictor_top',
    description: 'Hybrid TAGE + perceptron predictor',
    category: 'branch',
    dependencies: [
      '/src/assets/circuits/microarch/branch-predictor/tage_base.igdl',
      '/src/assets/circuits/microarch/branch-predictor/tage_table.igdl',
      '/src/assets/circuits/microarch/branch-predictor/perceptron.igdl',
      '/src/assets/circuits/microarch/branch-predictor/btb.igdl',
      '/src/assets/circuits/microarch/branch-predictor/ras.igdl',
    ],
  },

  // Level 7: Cache subsystem (varies)
  {
    id: 'l1i_cache',
    name: 'L1 I-Cache',
    path: '/src/assets/circuits/memory/cache/l1i_cache.igdl',
    estimatedGates: 30000,
    topModule: 'l1i_cache',
    description: '32KB 8-way L1 instruction cache',
    category: 'cache',
    dependencies: [
      '/src/assets/circuits/memory/cache/l1i_tag_array.igdl',
      '/src/assets/circuits/memory/cache/l1i_data_array.igdl',
      '/src/assets/circuits/memory/cache/l1i_mshr.igdl',
    ],
  },
  {
    id: 'l1d_cache',
    name: 'L1 D-Cache',
    path: '/src/assets/circuits/memory/cache/l1d_cache.igdl',
    estimatedGates: 40000,
    topModule: 'l1d_cache',
    description: '48KB 12-way L1 data cache with store buffer',
    category: 'cache',
    dependencies: [
      '/src/assets/circuits/memory/cache/l1d_tag_array.igdl',
      '/src/assets/circuits/memory/cache/l1d_data_array.igdl',
      '/src/assets/circuits/memory/cache/l1d_mshr.igdl',
      '/src/assets/circuits/memory/cache/l1d_write_buffer.igdl',
      '/src/assets/circuits/memory/cache/l1d_store_forward.igdl',
    ],
  },

  // Level 8: Full CPU (very large)
  {
    id: 'cpu_core',
    name: 'CPU Core',
    path: '/src/assets/circuits/cpu_core.igdl',
    estimatedGates: 500000,
    topModule: 'cpu_core',
    description: 'Complete 8-wide superscalar core',
    category: 'full',
    dependencies: [
      // Pipeline stages
      '/src/assets/circuits/microarch/pipeline/fetch_stage.igdl',
      '/src/assets/circuits/microarch/pipeline/decode_stage.igdl',
      '/src/assets/circuits/microarch/pipeline/rename_stage.igdl',
      '/src/assets/circuits/microarch/pipeline/dispatch_stage.igdl',
      '/src/assets/circuits/microarch/pipeline/issue_stage.igdl',
      '/src/assets/circuits/microarch/pipeline/execute_stage.igdl',
      '/src/assets/circuits/microarch/pipeline/writeback_stage.igdl',
      '/src/assets/circuits/microarch/pipeline/commit_stage.igdl',
      // OoO structures
      '/src/assets/circuits/microarch/ooo/rob.igdl',
      '/src/assets/circuits/microarch/ooo/issue_queue.igdl',
      '/src/assets/circuits/microarch/ooo/wakeup_logic.igdl',
      '/src/assets/circuits/microarch/ooo/load_queue.igdl',
      '/src/assets/circuits/microarch/ooo/store_queue.igdl',
      '/src/assets/circuits/microarch/ooo/rat.igdl',
      '/src/assets/circuits/microarch/ooo/free_list.igdl',
      // Register files
      '/src/assets/circuits/integer_prf.igdl',
      '/src/assets/circuits/fp_prf.igdl',
      '/src/assets/circuits/vector_prf.igdl',
      '/src/assets/circuits/register_cell.igdl',
      '/src/assets/circuits/register_64.igdl',
      // Branch predictor
      '/src/assets/circuits/microarch/branch-predictor/branch_predictor_top.igdl',
      '/src/assets/circuits/microarch/branch-predictor/tage_base.igdl',
      '/src/assets/circuits/microarch/branch-predictor/tage_table.igdl',
      '/src/assets/circuits/microarch/branch-predictor/perceptron.igdl',
      '/src/assets/circuits/microarch/branch-predictor/btb.igdl',
      '/src/assets/circuits/microarch/branch-predictor/ras.igdl',
      '/src/assets/circuits/microarch/branch-predictor/loop_predictor.igdl',
      // Execution units
      '/src/assets/circuits/microarch/execution/simple_alu.igdl',
      '/src/assets/circuits/microarch/execution/complex_alu.igdl',
      '/src/assets/circuits/microarch/execution/branch_unit.igdl',
      '/src/assets/circuits/microarch/execution/load_agu.igdl',
      '/src/assets/circuits/microarch/execution/store_agu.igdl',
      '/src/assets/circuits/microarch/execution/fpu_fmac.igdl',
      '/src/assets/circuits/microarch/execution/fpu_div.igdl',
      '/src/assets/circuits/microarch/execution/crypto_alu.igdl',
      '/src/assets/circuits/microarch/execution/vector_alu.igdl',
      '/src/assets/circuits/microarch/execution/vector_fma.igdl',
      // Other
      '/src/assets/circuits/kogge_stone_64.igdl',
      '/src/assets/circuits/decoder.igdl',
    ],
  },
  {
    id: 'cpu_top',
    name: 'Full CPU (2-way SMT)',
    path: '/src/assets/circuits/cpu_top.igdl',
    estimatedGates: 5200000,
    topModule: 'cpu_top',
    description: 'Complete INCEPTION 64 ULTRA - 2-way SMT with memory hierarchy',
    category: 'full',
    dependencies: [
      // Core
      '/src/assets/circuits/cpu_core.igdl',
      '/src/assets/circuits/memory_hierarchy.igdl',
      // SMT
      '/src/assets/circuits/microarch/smt/thread_scheduler.igdl',
      '/src/assets/circuits/microarch/smt/resource_partitioner.igdl',
      '/src/assets/circuits/microarch/smt/thread_state.igdl',
      // Pipeline stages
      '/src/assets/circuits/microarch/pipeline/fetch_stage.igdl',
      '/src/assets/circuits/microarch/pipeline/decode_stage.igdl',
      '/src/assets/circuits/microarch/pipeline/rename_stage.igdl',
      '/src/assets/circuits/microarch/pipeline/dispatch_stage.igdl',
      '/src/assets/circuits/microarch/pipeline/issue_stage.igdl',
      '/src/assets/circuits/microarch/pipeline/execute_stage.igdl',
      '/src/assets/circuits/microarch/pipeline/writeback_stage.igdl',
      '/src/assets/circuits/microarch/pipeline/commit_stage.igdl',
      // OoO structures
      '/src/assets/circuits/microarch/ooo/rob.igdl',
      '/src/assets/circuits/microarch/ooo/issue_queue.igdl',
      '/src/assets/circuits/microarch/ooo/wakeup_logic.igdl',
      '/src/assets/circuits/microarch/ooo/load_queue.igdl',
      '/src/assets/circuits/microarch/ooo/store_queue.igdl',
      '/src/assets/circuits/microarch/ooo/rat.igdl',
      '/src/assets/circuits/microarch/ooo/free_list.igdl',
      // Register files
      '/src/assets/circuits/integer_prf.igdl',
      '/src/assets/circuits/fp_prf.igdl',
      '/src/assets/circuits/vector_prf.igdl',
      '/src/assets/circuits/register_cell.igdl',
      '/src/assets/circuits/register_64.igdl',
      // Branch predictor
      '/src/assets/circuits/microarch/branch-predictor/branch_predictor_top.igdl',
      '/src/assets/circuits/microarch/branch-predictor/tage_base.igdl',
      '/src/assets/circuits/microarch/branch-predictor/tage_table.igdl',
      '/src/assets/circuits/microarch/branch-predictor/perceptron.igdl',
      '/src/assets/circuits/microarch/branch-predictor/btb.igdl',
      '/src/assets/circuits/microarch/branch-predictor/ras.igdl',
      '/src/assets/circuits/microarch/branch-predictor/loop_predictor.igdl',
      // Execution units
      '/src/assets/circuits/microarch/execution/simple_alu.igdl',
      '/src/assets/circuits/microarch/execution/complex_alu.igdl',
      '/src/assets/circuits/microarch/execution/branch_unit.igdl',
      '/src/assets/circuits/microarch/execution/load_agu.igdl',
      '/src/assets/circuits/microarch/execution/store_agu.igdl',
      '/src/assets/circuits/microarch/execution/fpu_fmac.igdl',
      '/src/assets/circuits/microarch/execution/fpu_div.igdl',
      '/src/assets/circuits/microarch/execution/crypto_alu.igdl',
      '/src/assets/circuits/microarch/execution/vector_alu.igdl',
      '/src/assets/circuits/microarch/execution/vector_fma.igdl',
      // Cache hierarchy
      '/src/assets/circuits/memory/cache/l1i_cache.igdl',
      '/src/assets/circuits/memory/cache/l1i_tag_array.igdl',
      '/src/assets/circuits/memory/cache/l1i_data_array.igdl',
      '/src/assets/circuits/memory/cache/l1i_mshr.igdl',
      '/src/assets/circuits/memory/cache/l1d_cache.igdl',
      '/src/assets/circuits/memory/cache/l1d_tag_array.igdl',
      '/src/assets/circuits/memory/cache/l1d_data_array.igdl',
      '/src/assets/circuits/memory/cache/l1d_mshr.igdl',
      '/src/assets/circuits/memory/cache/l1d_write_buffer.igdl',
      '/src/assets/circuits/memory/cache/l1d_store_forward.igdl',
      '/src/assets/circuits/memory/cache/l2_cache.igdl',
      '/src/assets/circuits/memory/cache/l2_tag_array.igdl',
      '/src/assets/circuits/memory/cache/l2_data_array.igdl',
      '/src/assets/circuits/memory/cache/l2_mshr.igdl',
      '/src/assets/circuits/memory/cache/l2_arbiter.igdl',
      '/src/assets/circuits/memory/cache/l3_cache.igdl',
      '/src/assets/circuits/memory/cache/l3_tag_array.igdl',
      '/src/assets/circuits/memory/cache/l3_data_array.igdl',
      '/src/assets/circuits/memory/cache/l3_mshr.igdl',
      '/src/assets/circuits/memory/cache/l3_inclusion.igdl',
      // TLBs
      '/src/assets/circuits/memory/tlb/tlb_entry.igdl',
      '/src/assets/circuits/memory/tlb/tlb_cam.igdl',
      '/src/assets/circuits/memory/tlb/itlb_l1.igdl',
      '/src/assets/circuits/memory/tlb/dtlb_l1.igdl',
      '/src/assets/circuits/memory/tlb/dtlb_l2.igdl',
      '/src/assets/circuits/memory/tlb/stlb.igdl',
      '/src/assets/circuits/memory/tlb/page_walker.igdl',
      // Memory controller
      '/src/assets/circuits/memory/controller/bank_state.igdl',
      '/src/assets/circuits/memory/controller/timing_checker.igdl',
      '/src/assets/circuits/memory/controller/request_scheduler.igdl',
      '/src/assets/circuits/memory/controller/memory_controller.igdl',
      // Prefetcher
      '/src/assets/circuits/memory/prefetch/stream_detector.igdl',
      '/src/assets/circuits/memory/prefetch/stride_predictor.igdl',
      '/src/assets/circuits/memory/prefetch/prefetch_queue.igdl',
      '/src/assets/circuits/memory/prefetch/prefetcher.igdl',
      // Other
      '/src/assets/circuits/kogge_stone_64.igdl',
      '/src/assets/circuits/decoder.igdl',
    ],
  },
];

/**
 * Get circuit metadata by ID.
 */
export function getCircuitById(id: string): CircuitMetadata | undefined {
  return CIRCUIT_CATALOG.find(c => c.id === id);
}

/**
 * Get circuits by category.
 */
export function getCircuitsByCategory(category: CircuitCategory): CircuitMetadata[] {
  return CIRCUIT_CATALOG.filter(c => c.category === category);
}

/**
 * Get circuits sorted by estimated gate count.
 */
export function getCircuitsByComplexity(): CircuitMetadata[] {
  return [...CIRCUIT_CATALOG].sort((a, b) => a.estimatedGates - b.estimatedGates);
}

/**
 * Default circuit to load on startup.
 */
export const DEFAULT_CIRCUIT_ID = 'cpu_top';

/**
 * Category display names.
 */
export const CATEGORY_NAMES: Record<CircuitCategory, string> = {
  arithmetic: 'Arithmetic',
  memory: 'Memory',
  execution: 'Execution Units',
  pipeline: 'Pipeline Stages',
  ooo: 'Out-of-Order',
  branch: 'Branch Prediction',
  cache: 'Cache',
  smt: 'SMT',
  full: 'Full CPU',
};
