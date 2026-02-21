# INCEPTION 64 ULTRA

## 8-Wide Superscalar • SMT • Vector Extensions • 5M Gates
## Out-of-Order 64-bit RISC-V Browser CPU Visualization Engine

### Technical Design Document v4.0
### WebGPU Compute • Emscripten • Three.js

---

## Table of Contents

1. [Executive Summary](#1-executive-summary)
2. [Technology Stack](#2-technology-stack)
3. [RISC-V RV64GCV Instruction Set](#3-risc-v-rv64gcv-instruction-set)
4. [Microarchitecture](#4-microarchitecture)
5. [Memory Subsystem](#5-memory-subsystem)
6. [Gate-Level Implementation](#6-gate-level-implementation)
7. [Simulation Engine](#7-simulation-engine)
8. [Visualization Engine](#8-visualization-engine)
9. [User Interface](#9-user-interface)
10. [Integrated Development Environment](#10-integrated-development-environment)
11. [Audio Engine](#11-audio-engine)
12. [Programmatic API](#12-programmatic-api)
13. [Testing and Validation](#13-testing-and-validation)
14. [Deployment](#14-deployment)

---

## 1. Executive Summary

INCEPTION 64 ULTRA represents the pinnacle of browser-based CPU simulation: a fully functional, gate-level accurate, 64-bit superscalar out-of-order RISC-V processor with simultaneous multithreading (SMT) and vector extensions, visualized in real-time 3D. With approximately 5.2 million logic gates, it rivals the complexity of commercial processor designs from the early 2000s while running entirely in a web browser.

The processor implements the complete RV64GCV instruction set—the full general-purpose computing profile with vector extensions. An 8-wide superscalar frontend feeds a 10-wide out-of-order execution engine with 256-entry reorder buffer, 384 physical registers, and 2-way SMT. A perceptron-augmented TAGE branch predictor achieves >97% accuracy. The three-level cache hierarchy provides the memory bandwidth needed for sustained high performance.

WebGPU compute shaders accelerate simulation to over 500 million gate evaluations per second, while the rendering engine maintains 60+ FPS visualization of the complete design. Users can watch individual bits flow through the processor, observe speculative execution and branch misprediction recovery, visualize cache behavior, and understand how modern CPUs extract instruction-level parallelism.

### 1.1 Architecture Specifications

| Parameter | Specification |
|-----------|---------------|
| ISA | RV64GCV (RV64IMAFDC + Vector 1.0) |
| Pipeline Depth | 18 stages |
| Decode Width | 8 instructions/cycle |
| Issue Width | 10 micro-ops/cycle |
| Execution Units | 6 ALU, 2 FPU, 2 Vector, 3 Load/Store, 2 Branch |
| Reorder Buffer | 256 entries |
| Physical Registers | 384 integer + 256 FP + 128 vector (64-bit) |
| Load Queue | 72 entries |
| Store Queue | 56 entries |
| SMT | 2-way simultaneous multithreading |
| L1I Cache | 64 KB, 8-way, 64B lines, 3-cycle |
| L1D Cache | 64 KB, 8-way, 64B lines, 4-cycle, VIPT |
| L2 Cache | 512 KB, 16-way, non-inclusive, 12-cycle |
| L3 Cache | 4 MB, 16-way, shared, 36-cycle |
| Branch Predictor | Perceptron + TAGE hybrid, 97%+ accuracy |
| Vector Unit | 256-bit VLEN, 4 lanes, chained execution |
| Gate Count | ~5,200,000 |
| Transistor Equivalent | ~20,000,000 |
| Simulation Speed | 500M+ gates/sec (WebGPU compute) |
| Visualization FPS | 60 FPS with full CPU visible |

---

## 2. Technology Stack

### 2.1 Core Technologies

| Component | Technology | Purpose |
|-----------|------------|---------|
| Simulation Core | Gate-level simulation logic, compiled to WASM |
| Rendering Engine | Three.js WebGPU | 3D visualization with unified GPU context |
| Compute Shaders | WebGPU WGSL | Parallel gate evaluation on GPU |
| UI Layer | JavaScript | Application logic, user interaction |
| Target Browser | Chrome (only) | WebGPU required, no fallback |

### 2.2 Architecture Overview

```
┌─────────────────────────────────────────────────────────────────────┐
│                        Browser (Chrome)                              │
├─────────────────────────────────────────────────────────────────────┤
│  ┌─────────────────┐  ┌─────────────────┐  ┌─────────────────────┐ │
│  │   JavaScript    │  │   Three.js      │  │   WebGPU Compute    │ │
│  │   Application   │◄─►   WebGPU        │◄─►   Shaders (WGSL)    │ │
│  │   Logic         │  │   Renderer      │  │   Gate Evaluation   │ │
│  └────────┬────────┘  └────────┬────────┘  └──────────┬──────────┘ │
│           │                    │                      │             │
│           │         ┌─────────▼─────────────────────▼─┐            │
│           │         │      Shared WebGPU Context       │            │
│           │         │   (Unified Compute + Render)     │            │
│           │         └─────────────────┬───────────────┘            │
│           │                           │                             │
│  ┌────────▼───────────────────────────▼────────────────────────┐   │
│  │              Simulation Core (Emscripten WASM)           │   │
│  │  ┌──────────────┐  ┌──────────────┐  ┌──────────────────┐   │   │
│  │  │ Gate Netlist │  │ Simulation   │  │ State Management │   │   │
│  │  │ DSL Parser   │  │ Controller   │  │ CPU↔GPU Sync     │   │   │
│  │  └──────────────┘  └──────────────┘  └──────────────────┘   │   │
│  └──────────────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────────────┘
```

### 2.3 State Ownership Model

The simulation state is split between CPU (WASM) and GPU for optimal performance:

| State Type | Owner | Rationale |
|------------|-------|-----------|
| Gate states (5.2M values) | GPU | Fast parallel evaluation |
| Signal transition history | GPU | Computed during simulation |
| Configuration/metadata | CPU | Slow-changing, easy access |
| Netlist structure | CPU | Read-only after load |
| UI state | CPU | Interactive responsiveness |
| Waveform samples | CPU | Compressed storage, sparse sampling |

### 2.4 WebGPU Requirements

INCEPTION 64 ULTRA requires WebGPU and will not provide fallback modes:

- **No WebGL fallback**: WebGL lacks compute shaders needed for gate simulation
- **No CPU fallback**: 5.2M gates cannot be simulated at interactive rates on CPU alone
- **Browser requirement**: Chrome with WebGPU enabled
- **Error handling**: If WebGPU unavailable, display clear error with browser requirements

---

## 3. RISC-V RV64GCV Instruction Set

INCEPTION 64 ULTRA implements the complete RV64GCV instruction set architecture, representing the full general-purpose computing profile plus the ratified Vector extension. This provides compatibility with mainstream RISC-V software stacks including Linux, compilers, and standard libraries.

### 3.1 Extension Summary

| Extension | Instructions | Description |
|-----------|--------------|-------------|
| RV64I | 52 | Base 64-bit integer ISA |
| M | 13 | Integer multiply/divide |
| A | 22 | Atomic operations (word and doubleword) |
| F | 30 | Single-precision floating-point |
| D | 32 | Double-precision floating-point |
| C | 49 | Compressed 16-bit instructions |
| Zicsr | 6 | Control/status register access |
| Zifencei | 1 | Instruction-fetch fence |
| V (RVV 1.0) | ~300 | Vector operations (VLEN=256) |
| **Total** | **~505** | Complete instruction count |

### 3.2 Register Architecture

#### 3.2.1 Architectural State per Hardware Thread

| Register Class | Count | Width | Description |
|----------------|-------|-------|-------------|
| Integer (x0-x31) | 32 | 64-bit | General purpose, x0 hardwired to zero |
| Floating-Point (f0-f31) | 32 | 64-bit | IEEE 754 double-precision |
| Vector (v0-v31) | 32 | 256-bit | Vector registers (VLEN=256) |
| PC | 1 | 64-bit | Program counter |
| CSRs | ~50 | 64-bit | Control/status registers |
| Vector CSRs | 7 | varies | vstart, vxsat, vxrm, vl, vtype, vlenb, vcsr |

#### 3.2.2 Physical Register Files (Shared by SMT Threads)

| Register File | Entries | Width | Read Ports | Write Ports | Gate Count |
|---------------|---------|-------|------------|-------------|------------|
| Integer PRF | 384 | 64-bit | 20 | 10 | ~450,000 |
| Floating-Point PRF | 256 | 64-bit | 12 | 6 | ~280,000 |
| Vector PRF | 128 | 256-bit | 8 | 4 | ~520,000 |
| **Total** | **768** | varies | 40 | 20 | **~1,250,000** |

### 3.3 Vector Extension (RVV 1.0)

The vector extension enables SIMD parallelism with a flexible vector-length agnostic programming model. INCEPTION 64 ULTRA implements VLEN=256 (256-bit vector registers) with 4 parallel lanes.

#### 3.3.1 Vector Configuration

| Parameter | Value | Description |
|-----------|-------|-------------|
| VLEN | 256 bits | Vector register length |
| ELEN | 64 bits | Maximum element width |
| SLEN | 256 bits | Striping distance (VLEN) |
| Lanes | 4 | Parallel execution lanes |
| LMUL Range | 1/8 to 8 | Register grouping factor |
| SEW Range | 8 to 64 bits | Supported element widths |
| Chaining | Full | All vector operations chain |

#### 3.3.2 Vector Instruction Categories

| Category | Instructions | Examples |
|----------|--------------|----------|
| Configuration | 2 | vsetvli, vsetivli |
| Load/Store Unit-Stride | ~24 | vle8.v, vse16.v, vlm.v |
| Load/Store Strided | ~24 | vlse32.v, vsse64.v |
| Load/Store Indexed | ~24 | vluxei8.v, vsoxei16.v |
| Load/Store Segment | ~96 | vlseg2e8.v, vsseg4e32.v |
| Integer Arithmetic | ~60 | vadd.vv, vmul.vx, vdiv.vv |
| Fixed-Point | ~20 | vsadd.vv, vsmul.vx |
| Floating-Point | ~40 | vfadd.vv, vfmul.vf, vfsqrt.v |
| Reduction | ~20 | vredsum.vs, vfredmax.vs |
| Mask Operations | ~15 | vmand.mm, vpopc.m |
| Permutation | ~20 | vrgather.vv, vslide1up.vx |

---

## 4. Microarchitecture

### 4.1 Pipeline Overview

18-Stage Pipeline with 2-Way SMT:

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                           FRONTEND (In-Order)                                │
├─────────────────────────────────────────────────────────────────────────────┤
│  F1    │  F2     │  F3     │  F4     │  F5     │  F6      │  F7            │
│ Branch │ I-Cache │ I-Cache │ Instr   │ Pre-    │ Decode   │ Decode         │
│ Predict│ Tag     │ Data    │ Buffer  │ Decode  │ Stage 1  │ Stage 2        │
│ (TAGE) │ Lookup  │ Access  │ Fill    │ + Steer │ (4-wide) │ (4-wide)       │
├────────┴─────────┴─────────┴─────────┴─────────┴──────────┴────────────────┤
│  F8      │  F9       │                                                      │
│  Rename  │  Dispatch │  → To Out-of-Order Backend                           │
│  (8-wide)│  (10-wide)│                                                      │
└──────────┴───────────┴──────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────────────┐
│                          BACKEND (Out-of-Order)                              │
├─────────────────────────────────────────────────────────────────────────────┤
│                      Reorder Buffer (256 entries)                            │
│  ┌────────────────────────────────────────────────────────────────────────┐ │
│  │               Unified Issue Queue (80 entries)                          │ │
│  │  ┌──────┐┌──────┐┌──────┐┌──────┐┌──────┐┌──────┐┌──────┐┌──────┐     │ │
│  │  │ ALU0 ││ ALU1 ││ ALU2 ││ ALU3 ││ ALU4 ││ ALU5 ││Branch││Branch│     │ │
│  │  │Simple││Simple││Simple││Complex│Complex││Crypto││ Unit0││ Unit1│     │ │
│  │  └──────┘└──────┘└──────┘└──────┘└──────┘└──────┘└──────┘└──────┘     │ │
│  │  ┌──────┐┌──────┐┌──────┐┌──────┐┌──────┐                             │ │
│  │  │ FPU0 ││ FPU1 ││ LSU0 ││ LSU1 ││ LSU2 │                             │ │
│  │  │FMAC  ││FMAC+ ││ Load ││ Load ││Store │                             │ │
│  │  │      ││DIV   ││ AGU  ││ AGU  ││ AGU  │                             │ │
│  │  └──────┘└──────┘└──────┘└──────┘└──────┘                             │ │
│  │  ┌──────────────┐┌──────────────┐                                     │ │
│  │  │   Vector 0   ││   Vector 1   │                                     │ │
│  │  │  4-lane ALU  ││  4-lane FMA  │                                     │ │
│  │  └──────────────┘└──────────────┘                                     │ │
│  └────────────────────────────────────────────────────────────────────────┘ │
├─────────────────────────────────────────────────────────────────────────────┤
│  B1: Issue   │ B2: RF Read  │ B3: Execute │ B4: Execute  │ B5: Writeback  │
│  Wakeup+     │ PRF Access   │ Stage 1     │ Stage 2      │ Result         │
│  Select      │ + Bypass     │             │ (multi-cyc)  │ Broadcast      │
└──────────────┴──────────────┴─────────────┴──────────────┴────────────────┘

┌─────────────────────────────────────────────────────────────────────────────┐
│                            COMMIT (In-Order)                                 │
├─────────────────────────────────────────────────────────────────────────────┤
│  C1: Retire Head   │  C2: Arch State Update   │  C3: Store Buffer Drain    │
│  (8-wide)          │  RAT Commit, Free PRF    │  Commit stores to cache    │
└────────────────────┴──────────────────────────┴────────────────────────────┘
```

### 4.2 Simultaneous Multithreading (SMT)

INCEPTION 64 ULTRA supports 2-way SMT, allowing two hardware threads to share execution resources. This improves throughput by filling pipeline bubbles from one thread with instructions from another.

#### 4.2.1 Resource Partitioning

| Resource | Partitioning | Per-Thread Allocation |
|----------|--------------|----------------------|
| ROB Entries | Static | 128 entries each |
| Load Queue | Dynamic | 36-72 entries |
| Store Queue | Dynamic | 28-56 entries |
| Issue Queue | Competitive | Shared 80 entries |
| Physical Registers | Competitive | Shared pools |
| Branch Predictor | Shared | Tagged by thread ID |
| L1I Cache | Shared | Fully shared |
| L1D Cache | Shared | Fully shared |
| Fetch Bandwidth | Alternating | 4 instr/thread/cycle |
| Decode Bandwidth | Interleaved | 8 total, ~4 each |
| Commit Bandwidth | Interleaved | 8 total, ~4 each |

#### 4.2.2 Thread Scheduling

| Policy | Mechanism | Visualization |
|--------|-----------|---------------|
| ICOUNT | Prioritize thread with fewer in-flight instructions | Bar graph comparison |
| Stall-based | Deprioritize stalled threads (cache miss) | Thread state indicators |
| Flush Recovery | Give recovering thread priority | Flash effect on flush |
| Fair Share | Long-term balance between threads | Rolling average display |

#### 4.2.3 SMT Visualization Layout

The visualization uses spatial separation for SMT threads:
- **Left region**: Thread 0 instructions and per-thread state
- **Center region**: Shared resources (caches, execution units, predictors)
- **Right region**: Thread 1 instructions and per-thread state

### 4.3 Branch Prediction

The branch predictor combines a perceptron predictor with TAGE for hybrid prediction, achieving >97% accuracy on SPEC benchmarks.

#### 4.3.1 Predictor Components

| Component | Size | Description |
|-----------|------|-------------|
| Perceptron Table | 512 × 64 weights | Neural prediction based on history |
| TAGE Base | 8K × 2-bit | Bimodal fallback predictor |
| TAGE Tables | 6 × 2K entries | Tagged geometric history (4-128 bits) |
| Loop Predictor | 128 entries | Counted loop detection |
| Statistical Corrector | 4K entries | Corrects systematic mispredictions |
| BTB | 8K entries, 4-way | Branch target buffer |
| RAS | 48 entries × 2 | Per-thread return address stack |
| Indirect Predictor | 1K entries | ITTAGE for indirect branches |

#### 4.3.2 Perceptron Predictor Algorithm

```
Perceptron Prediction Algorithm:

For each branch:
  1. Hash PC → perceptron index
  2. Load weight vector W[0..63]
  3. Compute dot product: y = W[0] + Σ(W[i] × history[i])
  4. Prediction = (y ≥ 0) ? TAKEN : NOT_TAKEN
  5. Confidence = |y|

Training on misprediction:
  t = (actual == TAKEN) ? +1 : -1
  if (misprediction OR |y| < threshold):
    W[0] += t
    for i in 1..63:
      W[i] += t × history[i]

Weight representation: 8-bit signed integers
History: 64-bit global branch history
Threshold: 1.93 × 64 + 14 ≈ 137
```

#### 4.3.3 Branch Predictor Visualization

The branch predictor visualization shows the **full internal data structures**:
- TAGE tables with tagged entries, useful bits, and prediction counters
- Perceptron weight vectors (512 × 64 grid)
- BTB entries with target addresses
- RAS stack contents per thread
- History register visualization (64-bit shift register)

### 4.4 Execution Units

| Unit | Count | Operations | Latency | Throughput |
|------|-------|------------|---------|------------|
| Simple ALU | 3 | add, sub, logic, shift, compare | 1 cycle | 1/cycle each |
| Complex ALU | 2 | multiply, clz, popc, crypto | 3-4 cycles | 1/cycle |
| Crypto ALU | 1 | AES, SHA, SM3/SM4 | 3-6 cycles | 1/cycle |
| FPU FMAC | 1 | FP add, mul, fma | 4 cycles | 1/cycle |
| FPU DIV | 1 | FP div, sqrt, convert | 12-24 cycles | 1/12-24 |
| Load AGU | 2 | Address generation, TLB lookup | 1 cycle | 1/cycle each |
| Store AGU | 1 | Address generation, TLB lookup | 1 cycle | 1/cycle |
| Branch | 2 | Branch resolution, redirect | 1 cycle | 1/cycle each |
| Vector ALU | 1 | Vector int arithmetic | 4 cycles | 1/cycle |
| Vector FMA | 1 | Vector FP, reductions | 6 cycles | 1/cycle |

All execution units are **fully gate-modeled**, including multi-cycle operations like FP divide (24-cycle pipeline).

---

## 5. Memory Subsystem

### 5.1 Cache Hierarchy

```
Three-Level Cache Hierarchy:

           Thread 0                    Thread 1
               │                           │
               └───────────┬───────────────┘
                           │
               ┌───────────▼───────────┐
               │   Instruction TLB     │
               │   64 entries, FA      │
               └───────────┬───────────┘
                           │
┌──────────────────────────▼───────────────────────────────┐
│              L1 Instruction Cache                         │
│              64 KB, 8-way, 64B lines, PIPT               │
│              3-cycle hit latency                          │
│              Fetch: 32 bytes/cycle                        │
└──────────────────────────┬───────────────────────────────┘
                           │
┌──────────────────────────▼───────────────────────────────┐
│              L1 Data Cache                                │
│              64 KB, 8-way, 64B lines, VIPT               │
│              4-cycle hit latency                          │
│              2 load + 1 store ports per cycle            │
│              16 MSHRs, 8 WB buffer                        │
└──────────────────────────┬───────────────────────────────┘
                           │
               ┌───────────▼───────────┐
               │    Data TLB L1        │
               │    64 entries, FA     │
               └───────────┬───────────┘
                           │
               ┌───────────▼───────────┐
               │    Data TLB L2        │
               │    512 entries, 4-way │
               └───────────┬───────────┘
                           │
┌──────────────────────────▼───────────────────────────────┐
│              L2 Unified Cache                             │
│              512 KB, 16-way, 64B lines, PIPT             │
│              12-cycle hit latency                         │
│              Non-inclusive, non-exclusive                 │
│              32 MSHRs, stream prefetch                    │
└──────────────────────────┬───────────────────────────────┘
                           │
┌──────────────────────────▼───────────────────────────────┐
│              L3 Unified Cache                             │
│              4 MB, 16-way, 64B lines, PIPT               │
│              36-cycle hit latency                         │
│              Shared, inclusive of L1+L2                   │
│              64 MSHRs, stride prefetch                    │
└──────────────────────────┬───────────────────────────────┘
                           │
┌──────────────────────────▼───────────────────────────────┐
│              Main Memory                                  │
│              4 GB DDR4-3200 Model                        │
│              Cycle-accurate DRAM timing                   │
│              ~80ns (200 cycle) base latency              │
│              25.6 GB/s peak bandwidth                     │
└──────────────────────────────────────────────────────────┘
```

### 5.2 Cache Visualization

The 4MB L3 cache (65,536 cache lines) is visualized as a **3D physical structure**:
- 3D array of cache lines arranged in a cube/block formation
- Color coding by cache line state:
  - **Blue**: Invalid
  - **Green**: Valid, clean
  - **Orange**: Valid, dirty
  - **Red**: Recently accessed (fading over time)
  - **Yellow**: Being evicted
  - **Purple**: Prefetched
- Way selection visible as depth layers
- Tag/data split shown when zoomed in
- Click any line to see full tag, data, and state

### 5.3 Cycle-Accurate DRAM Model

The memory controller implements **cycle-accurate DDR4-3200 timing**:

| Parameter | Value | Description |
|-----------|-------|-------------|
| tRCD | 14 cycles | Row-to-column delay |
| tCAS (CL) | 14 cycles | Column access strobe latency |
| tRP | 14 cycles | Row precharge time |
| tRAS | 32 cycles | Row active time |
| tRC | 46 cycles | Row cycle time |
| tRFC | 350 cycles | Refresh cycle time |
| Row buffer | 8 KB | Per-bank row buffer |
| Banks | 16 | Bank-level parallelism |
| Ranks | 2 | Rank-level parallelism |

Row buffer hits, row misses, and bank conflicts are all modeled and visualized.

### 5.4 Load/Store Unit

| Parameter | Value |
|-----------|-------|
| Load Queue Entries | 72 |
| Store Queue Entries | 56 |
| Load Ports | 2 per cycle |
| Store Ports | 1 per cycle |
| Store-to-Load Forwarding | Full (8-byte aligned) |
| Memory Disambiguation | Speculative, age-ordered |
| Address Speculation | Store address prediction |
| Prefetch Streams | 16 concurrent |

#### 5.4.1 Memory Ordering (RVWMO)

INCEPTION 64 ULTRA implements the RISC-V RVWMO (Weak Memory Ordering) model:

- **Preserved Program Order**: Dependencies through registers and addresses
- **Store Buffer**: Stores retire in-order to cache
- **Load Forwarding**: Loads can forward from older stores to same address
- **Speculation**: Loads can execute before older stores with unknown addresses
- **Recovery**: Memory order violations detected and flushed

#### 5.4.2 Store-to-Load Forwarding Visualization

Forwarding is visualized with **both wire and color**:
- Animated arc from store queue entry to load
- Load turns special color when receiving forwarded data
- Byte-enable visualization for partial forwards

#### 5.4.3 Memory Order Violation Recovery

When a memory order violation is detected, the visualization shows **step-by-step recovery**:
1. Detection phase: Highlight conflicting load/store pair
2. Flush phase: Red flash on all younger instructions
3. Re-execution phase: Pipeline refills with correct data

### 5.5 Hardware Prefetcher

| Parameter | Value |
|-----------|-------|
| Stream detector | 16 concurrent streams |
| Stride prefetch | Next-line and stride patterns |
| Prefetch distance | Adaptive based on latency |
| Prefetch queue | 32 entries |

#### 5.5.1 Prefetch Visualization

Prefetch requests are visually **distinct from demand fetches**:
- **Dashed lines** for prefetch request paths
- **Different color** (cyan vs white for demand)
- Prefetch hit/miss tracking with per-stream stats

### 5.6 Translation Lookaside Buffers

| TLB | Entries | Associativity | Page Sizes | Latency |
|-----|---------|---------------|------------|---------|
| I-TLB L1 | 64 | Fully Assoc | 4KB, 2MB, 1GB | 0 cycles (parallel) |
| D-TLB L1 | 64 | Fully Assoc | 4KB, 2MB, 1GB | 0 cycles (parallel) |
| D-TLB L2 | 512 | 4-way | 4KB, 2MB, 1GB | 2 cycles |
| Shared TLB L2 | 2048 | 8-way | 4KB, 2MB, 1GB | 4 cycles |

#### 5.6.1 Page Table Walker

Hardware page table walker supports Sv48 (4-level, 48-bit VA) with 4 concurrent walks.

| Feature | Specification |
|---------|---------------|
| Concurrent Walks | 4 (2 per thread) |
| Walker Latency | L2 hit: ~50 cycles, Memory: ~300 cycles |
| PTE Cache | 32 entries for intermediate levels |
| Huge Pages | 2MB (leaf at level 2), 1GB (leaf at level 3) |

#### 5.6.2 Page Table Walk Visualization

Page table walks are **fully animated**:
- Show each level of the 4-level walk
- Animate memory accesses for each PTE fetch
- Show cache hits/misses at each level
- Highlight TLB fill at completion
- Visualize huge page detection (short-circuit walk)

---

## 6. Gate-Level Implementation

### 6.1 Gate Definition Language

Gates are defined using a **custom DSL with Verilog-like syntax**:

```verilog
// INCEPTION Gate Definition Language (IGDL)
// Verilog-like syntax with hierarchical modules

module half_adder(
    input a,
    input b,
    output sum,
    output carry
);
    wire sum = a ^ b;
    wire carry = a & b;
endmodule

module full_adder(
    input a,
    input b,
    input cin,
    output sum,
    output cout
);
    wire p = a ^ b;
    wire g = a & b;
    wire sum = p ^ cin;
    wire cout = g | (p & cin);
endmodule

module ripple_adder_64(
    input [63:0] a,
    input [63:0] b,
    input cin,
    output [63:0] sum,
    output cout
);
    wire [64:0] c;
    assign c[0] = cin;

    generate
        for (i = 0; i < 64; i = i + 1) begin
            full_adder fa(
                .a(a[i]),
                .b(b[i]),
                .cin(c[i]),
                .sum(sum[i]),
                .cout(c[i+1])
            );
        end
    endgenerate

    assign cout = c[64];
endmodule
```

### 6.2 Gate Authoring with Tooling Assistance

While gates are hand-written, **tooling assists** with expansion from higher-level descriptions:

| Level | Description | Example |
|-------|-------------|---------|
| Behavioral | High-level algorithm | `sum = a + b` |
| RTL | Register-transfer level | `wire [63:0] sum = adder.result` |
| Structural | Gate instantiations | `and_gate g1(.a(x), .b(y), .out(z))` |
| Netlist | Flattened connections | Gate indices and wire indices |

The tooling chain:
1. **IGDL Parser**: Parse Verilog-like DSL into AST
2. **Elaborator**: Expand generate blocks, resolve parameters
3. **Technology Mapper**: Map to primitive gate library
4. **Netlist Flattener**: Create flat gate array for simulation
5. **Layout Generator**: Assign 3D coordinates for visualization

### 6.3 Hierarchical Module Structure

The gate representation maintains **hierarchy for navigation** while being flattened for simulation:

```
CPU
├── Frontend
│   ├── BranchPredictor
│   │   ├── PerceptronTable
│   │   ├── TAGETables[6]
│   │   ├── BTB
│   │   └── RAS[2]
│   ├── ICache
│   │   ├── TagArray
│   │   ├── DataArray
│   │   └── MSHRs
│   ├── Decoder[2]
│   │   ├── PreDecoder
│   │   └── MainDecoder
│   └── RenameUnit
│       ├── RAT[2]
│       └── FreeList[3]
├── Backend
│   ├── IssueQueue
│   │   ├── Entries[80]
│   │   └── WakeupLogic
│   ├── ROB
│   │   ├── Entries[256]
│   │   └── CommitLogic
│   ├── ExecutionUnits
│   │   ├── ALU[6]
│   │   ├── FPU[2]
│   │   ├── Vector[2]
│   │   ├── LSU[3]
│   │   └── Branch[2]
│   └── RegisterFiles
│       ├── IntegerPRF
│       ├── FPPRF
│       └── VectorPRF
└── MemorySubsystem
    ├── DCache
    ├── L2Cache
    ├── L3Cache
    ├── LoadQueue
    ├── StoreQueue
    └── Prefetcher
```

### 6.4 Gate Count Breakdown

| Subsystem | Gate Count | Percentage |
|-----------|------------|------------|
| Integer Physical Register File (384×64) | 450,000 | 8.7% |
| FP Physical Register File (256×64) | 280,000 | 5.4% |
| Vector Physical Register File (128×256) | 520,000 | 10.0% |
| Reorder Buffer (256 entries) | 340,000 | 6.5% |
| Issue Queue + Wakeup Logic | 280,000 | 5.4% |
| Load Queue (72 entries) | 180,000 | 3.5% |
| Store Queue (56 entries) | 160,000 | 3.1% |
| ALUs (6 units) | 120,000 | 2.3% |
| FPUs (2 units, full pipeline) | 180,000 | 3.5% |
| Vector Units (2 units) | 320,000 | 6.2% |
| Branch Predictor (TAGE+Perceptron) | 240,000 | 4.6% |
| Instruction Decoder (8-wide) | 160,000 | 3.1% |
| Rename Unit + RAT | 140,000 | 2.7% |
| L1 Instruction Cache (64KB) | 280,000 | 5.4% |
| L1 Data Cache (64KB) | 340,000 | 6.5% |
| L2 Cache (512KB) | 480,000 | 9.2% |
| L3 Cache (4MB) | 420,000 | 8.1% |
| TLBs + Page Walker | 120,000 | 2.3% |
| Control Logic + FSMs | 90,000 | 1.7% |
| Interconnect + Routing | 100,000 | 1.9% |
| **Total** | **~5,200,000** | **100%** |

### 6.5 Primitive Gate Library

| Gate | Inputs | Function | Propagation Delay |
|------|--------|----------|-------------------|
| NOT | 1 | ~A | 1 unit |
| AND2-8 | 2-8 | A & B & ... | 1 unit |
| OR2-8 | 2-8 | A | B | ... | 1 unit |
| NAND2-8 | 2-8 | ~(A & B & ...) | 1 unit |
| NOR2-8 | 2-8 | ~(A | B | ...) | 1 unit |
| XOR2 | 2 | A ^ B | 1 unit |
| XNOR2 | 2 | ~(A ^ B) | 1 unit |
| MUX2 | 3 | S ? B : A | 2 units |
| DFF | 2 | D flip-flop | N/A (sequential) |
| LATCH | 2 | Transparent latch | N/A (sequential) |

### 6.6 64-bit Parallel Prefix Adder

```
Hybrid Kogge-Stone/Brent-Kung 64-bit Adder:

Level 0: Generate/Propagate computation (64 cells)
         G[i] = A[i] & B[i]
         P[i] = A[i] ^ B[i]
         Gates: 64 AND + 64 XOR = 128 gates

Levels 1-3: Kogge-Stone (full parallelism, high area)
         Level 1: span=1,  64 black cells, 192 gates
         Level 2: span=2,  64 black cells, 192 gates
         Level 3: span=4,  64 black cells, 192 gates

Levels 4-6: Brent-Kung (reduced parallelism, lower area)
         Level 4: span=8,  32 black cells, 96 gates
         Level 5: span=16, 16 black cells, 48 gates
         Level 6: span=32,  8 black cells, 24 gates

Inverse Brent-Kung: Fill in missing carries
         Levels 7-9: 56 gray cells total, 112 gates

Level 10: Final sum computation
         S[i] = P[i] ^ C[i-1]
         Gates: 64 XOR = 64 gates

Total: ~1,048 gates, 10 gate delays
Compared to: Ripple carry = 320 gates, 128 delays
```

---

## 7. Simulation Engine

### 7.1 Wave-Based Gate Evaluation

The simulation uses **wave-based evaluation** with **realistic glitch simulation**:

```
GPU Simulation Pipeline (Per Clock Cycle):

┌─────────────────────────────────────────────────────────────┐
│                  Per-Cycle Simulation                        │
├─────────────────────────────────────────────────────────────┤
│                                                              │
│  1. Clock Edge Detection                                     │
│     ├─ Update clock signals                                  │
│     └─ Schedule sequential element evaluations               │
│                                                              │
│  2. Combinational Wave Evaluation (with glitch settling)     │
│     ├─ Wave 0: Gates with 0 logic depth                     │
│     ├─ Wave 1: Gates with 1 logic depth                     │
│     ├─ ...                                                   │
│     ├─ Wave N: Maximum logic depth gates                     │
│     └─ Repeat until settled (max iterations with cap)        │
│                                                              │
│  3. Sequential Element Capture                               │
│     ├─ D-FF capture on rising edge                          │
│     └─ Latch capture during active clock                     │
│                                                              │
│  4. Signal State Update                                      │
│     ├─ Copy new states to current state buffer              │
│     └─ Record transitions for animation                      │
│                                                              │
└─────────────────────────────────────────────────────────────┘
```

### 7.2 Realistic Glitch Simulation

Gates exhibit realistic **settling behavior with potential oscillation**:

| Setting | Value | Description |
|---------|-------|-------------|
| Settling mode | Hybrid threshold | Delta detection with max iteration cap |
| Max iterations | 8 | Cap to prevent unbounded evaluation |
| Delta threshold | 0 changed gates | Settled when no gates change |
| Warning | Logged | If max iterations reached without settling |

The settling algorithm:
1. Evaluate all gates in current wave
2. Check if any outputs changed
3. If changes detected, re-evaluate dependent gates
4. Repeat until no changes OR max iterations reached
5. If max iterations hit, log warning (indicates potential oscillation)

### 7.3 Hierarchical GPU Memory Organization

Memory is organized by **logical subsystem** (not spatial) for debugging ease:

```
GPU Storage Buffers (Hierarchical):

┌─────────────────────────────────────────────────────────────┐
│  Block 0: Frontend (~800K gates)                             │
│  ├─ Branch Predictor: 240K gates                            │
│  ├─ I-Cache: 280K gates                                     │
│  ├─ Decoder: 160K gates                                     │
│  └─ Rename: 140K gates                                      │
├─────────────────────────────────────────────────────────────┤
│  Block 1: Execution (~900K gates)                            │
│  ├─ Issue Queue: 280K gates                                 │
│  ├─ ALUs: 120K gates                                        │
│  ├─ FPUs: 180K gates                                        │
│  └─ Vector Units: 320K gates                                │
├─────────────────────────────────────────────────────────────┤
│  Block 2: Register Files (~1.25M gates)                      │
│  ├─ Integer PRF: 450K gates                                 │
│  ├─ FP PRF: 280K gates                                      │
│  └─ Vector PRF: 520K gates                                  │
├─────────────────────────────────────────────────────────────┤
│  Block 3: Memory Subsystem (~1.5M gates)                     │
│  ├─ D-Cache: 340K gates                                     │
│  ├─ L2 Cache: 480K gates                                    │
│  ├─ L3 Cache: 420K gates                                    │
│  └─ LSU Queues: 340K gates                                  │
├─────────────────────────────────────────────────────────────┤
│  Block 4: Control (~350K gates)                              │
│  ├─ ROB: 340K gates                                         │
│  └─ Control FSMs: 90K gates                                 │
└─────────────────────────────────────────────────────────────┘
```

### 7.4 WebGPU Compute Shader

```wgsl
// Gate evaluation compute shader (WGSL)

struct GateData {
    gate_type: u32,
    input_count: u32,
    inputs: array<u32, 8>,  // Input gate indices
    output_state: atomic<u32>,
}

@group(0) @binding(0) var<storage, read> gates: array<GateData>;
@group(0) @binding(1) var<storage, read_write> state: array<atomic<u32>>;
@group(0) @binding(2) var<storage, read> wave_gates: array<u32>;
@group(0) @binding(3) var<storage, read_write> changed: atomic<u32>;

@compute @workgroup_size(256)
fn evaluate_wave(@builtin(global_invocation_id) id: vec3<u32>) {
    let gate_idx = wave_gates[id.x];
    if (gate_idx == 0xFFFFFFFF) { return; }

    let gate = gates[gate_idx];
    var result: u32 = 0u;

    // Gather inputs
    var inputs: u32 = 0u;
    for (var i = 0u; i < gate.input_count; i++) {
        let input_state = atomicLoad(&state[gate.inputs[i]]);
        inputs |= (input_state & 1u) << i;
    }

    // Evaluate based on gate type
    switch (gate.gate_type) {
        case 0u: { result = ~inputs & 1u; }  // NOT
        case 1u: { result = u32(inputs == (1u << gate.input_count) - 1u); }  // AND
        case 2u: { result = u32(inputs != 0u); }  // OR
        case 3u: { result = ~u32(inputs == (1u << gate.input_count) - 1u) & 1u; }  // NAND
        case 4u: { result = ~u32(inputs != 0u) & 1u; }  // NOR
        case 5u: { result = u32(countOneBits(inputs) & 1u); }  // XOR
        default: { result = 0u; }
    }

    let old_state = atomicLoad(&state[gate_idx]);
    if (result != old_state) {
        atomicStore(&state[gate_idx], result);
        atomicAdd(&changed, 1u);  // Signal that we need another iteration
    }
}
```

### 7.5 Simulation Modes and Frame Timing

| Mode | Gate Evaluations/sec | Instructions/sec | Frame Update |
|------|---------------------|------------------|--------------|
| Full Visualization | 500M | 50-500 | Every cycle |
| Fast Visualization | 500M | 5K-50K | Every cycle |
| Headless Fast | 2B | 500K-5M | None |
| Headless Turbo | 10B | 10M-100M | None |

### 7.6 Adaptive Frame Timing

When simulation falls behind real-time, the system uses **adaptive timing**:

| Condition | Action |
|-----------|--------|
| GPU load < 80% | Full speed, all cycles visualized |
| GPU load 80-95% | Maintain frame rate, simulation may slow |
| GPU load > 95% | Reduce visualization detail, warn user |
| Sustained overload | Auto-reduce simulation speed to maintain smoothness |

The system auto-profiles at startup to determine sustainable limits.

### 7.7 Power Estimation

The simulation includes **power estimation based on gate switching activity**:

| Metric | Calculation |
|--------|-------------|
| Dynamic power | Σ(switching_activity × gate_capacitance × V²) |
| Per-subsystem | Aggregate switching activity per logical block |
| Thermal map | 3D heatmap overlay showing power density |

Power visualization is shown as a **thermal heatmap overlay** on the 3D view.

### 7.8 Background Tab Behavior

When the browser tab is backgrounded or loses focus:
- **Simulation continues at full speed**
- Rendering is suspended to save GPU cycles
- State is buffered for immediate display when tab regains focus
- No frame drops in simulation accuracy

---

## 8. Visualization Engine

### 8.1 Rendering Pipeline

| Pass | Description | GPU Time |
|------|-------------|----------|
| Instance Cull | Frustum + occlusion culling | 0.3ms |
| LOD Select | Per-instance LOD selection | 0.2ms |
| Instance Sort | Front-to-back for alpha | 0.2ms |
| Shadow Map | Directional light shadows | 0.5ms |
| G-Buffer | Deferred geometry pass | 1.5ms |
| Lighting | Deferred lighting calculation | 0.5ms |
| Wire Render | Signal-animated wires | 1.0ms |
| Bloom | Glow effect for signals | 0.4ms |
| TAA | Temporal anti-aliasing | 0.3ms |
| UI Overlay | HUD and inspector panels | 0.3ms |
| **Total** | 60 FPS target: 16.7ms | **5.2ms** |

### 8.2 Level of Detail

| LOD | Distance | Representation | Gates/Draw |
|-----|----------|----------------|------------|
| LOD0 | < 15 units | Full geometry + labels | ~5,000 |
| LOD1 | 15-60 units | Simplified mesh | ~20,000 |
| LOD2 | 60-300 units | Low-poly icons | ~80,000 |
| LOD3 | 300-1500 units | Colored cubes | ~300,000 |
| LOD4 | 1500-8000 units | Instanced points | ~1,000,000 |
| LOD5 | > 8000 units | Heat map blocks | ~5,000,000 |

**Important**: Full-chip simulation always runs regardless of LOD. LOD only affects rendering, not simulation accuracy.

### 8.3 Gate Visual Style

Gates are visualized with **abstract geometric style**:

| Element | Visual |
|---------|--------|
| Gate body | Cube or sphere depending on type |
| Inputs | Colored faces/ports on one side |
| Outputs | Colored faces/ports on opposite side |
| State indicator | Internal glow color |
| Selection | Outline highlight |
| Labels | Floating text (LOD0-1 only) |

### 8.4 Wire Visualization

Wires use **adaptive display** based on zoom level:

| Zoom Level | Wire Display |
|------------|--------------|
| LOD0-2 (close) | Individual bits visible as parallel thin wires |
| LOD3+ (far) | Single thick wire with floating hex value label |

Wire characteristics:
- **Manhattan routing**: Right-angle paths only (like PCB traces)
- **Signal color**: Blue (0), Red (1), Gray (Z), Yellow (X)
- **Glitch activity**: Wire glow intensity indicates switching activity
- **Bus hover**: Shows all 64 bit values in a grid popup

### 8.5 Signal Color Palette

| State | Color | Hex |
|-------|-------|-----|
| Logic 0 | Blue | #0066FF |
| Logic 1 | Red | #FF3333 |
| High-Z | Gray | #888888 |
| Unknown/X | Yellow | #FFCC00 |

### 8.6 Speculative State Visualization

Speculative vs committed state is **always visually distinct**:

| State Type | Visual Treatment |
|------------|------------------|
| Committed | Solid, full opacity |
| Speculative | Translucent (50% opacity) or outline-only |

This applies to:
- RAT entries (speculative vs committed mappings)
- Cache lines (speculatively modified)
- Store buffer entries (not yet committed)
- ROB entries (speculative instructions)

### 8.7 Pipeline Flow Visualization

Instructions flow through the pipeline as **moving tokens**:

| Element | Visual |
|---------|--------|
| Instruction token | Colored capsule/pill shape |
| Color coding | By instruction type (ALU, FP, Memory, Branch) |
| Thread indicator | Thread 0 vs Thread 1 distinguished by shape/border |
| Movement | Smooth animation between pipeline stages |
| Stall | Token pulses/dims when stalled |

### 8.8 Branch Misprediction Flush Animation

When a branch mispredicts:
1. **Red flash** on all speculatively executed instructions
2. Brief pause (configurable)
3. Instructions removed from visualization
4. Pipeline refill begins with correct path

### 8.9 Vector Unit Visualization

The 4 vector lanes are shown **side-by-side** as complete parallel structures:

```
┌─────────────┬─────────────┬─────────────┬─────────────┐
│   Lane 0    │   Lane 1    │   Lane 2    │   Lane 3    │
│   (64-bit)  │   (64-bit)  │   (64-bit)  │   (64-bit)  │
├─────────────┼─────────────┼─────────────┼─────────────┤
│  ALU ops    │  ALU ops    │  ALU ops    │  ALU ops    │
│  FMA ops    │  FMA ops    │  FMA ops    │  FMA ops    │
└─────────────┴─────────────┴─────────────┴─────────────┘
```

Vector chaining is shown as **special bypass paths** connecting vector operations.

### 8.10 Cache Latency Animation

Cache access latency is visualized with **animated time**:
- Data packet moves from CPU toward cache
- Speed slows to show latency (4 cycles feels longer than 1 cycle)
- Visual clock indicator shows cycles passing
- Smooth acceleration back to normal when data returns

### 8.11 Wakeup/Select Broadcast Network

The issue queue wakeup logic shows **explicit broadcast wires**:
- Wires fan out from each execution unit writeback port
- Connect to all issue queue entries monitoring that register
- Light up when tag matches (entry becomes ready)
- Animate the tag comparison and ready signal propagation

---

## 9. User Interface

### 9.1 Fixed Layout Structure

The UI uses a **fixed layout** (VS Code style):

```
┌─────────────────────────────────────────────────────────────────────────────┐
│  File  Edit  View  Simulation  Debug  Window  Help                          │
├──────────────────────┬──────────────────────────────────────────────────────┤
│  ■ Project Explorer  │                                                      │
│  ─────────────────── │                    3D Visualization                  │
│  ▼ ■ my_project      │                         Area                         │
│    ├─ src/           │                                                      │
│    │  ├─ main.s      │                                                      │
│    │  └─ kernel.c    │                                                      │
│    └─ Makefile       │                                                      │
│                      │  ┌─────────────────────────────────────────────────┐ │
│  ■ CPU State         │  │              Picture-in-Picture                 │ │
│  ─────────────────── │  │           (breakpoint location view)            │ │
│  Thread 0 | Thread 1 │  └─────────────────────────────────────────────────┘ │
│  ─────────────────── │                                                      │
│  PC: 0x10234         ├──────────────────────────────────────────────────────┤
│  Cycle: 1,247,891    │  Instruction Trace (scrollable)                      │
│  IPC: 3.21           │  ─────────────────────────────────────────────────── │
│                      │  [0x10230] addi x1, x0, 5     | IF ID RN IQ EX WB CM │
│  ■ Registers         │  [0x10234] add  x2, x1, x3   | IF ID RN IQ -- -- -- │
│  ─────────────────── │  [0x10238] sw   x2, 0(x4)    | IF ID RN -- -- -- -- │
│  x0-x31 (grid)       │  ...                                                 │
│                      ├──────────────────────────────────────────────────────┤
│  ■ Performance       │  Waveform Viewer                                     │
│  ─────────────────── │  ─────────────────────────────────────────────────── │
│  IPC: 3.21           │  clk     ┌─┐ ┌─┐ ┌─┐ ┌─┐ ┌─┐ ┌─┐ ┌─┐ ┌─┐          │
│  Branch Miss: 1.2%   │          │ └─┘ └─┘ └─┘ └─┘ └─┘ └─┘ └─┘ └─          │
│  L1D Hit: 94.7%      │  x1      ────┬───────────────────────────            │
│  Power: 12.3W        │              │ 0x0005                                │
└──────────────────────┴──────────────────────────────────────────────────────┘
```

### 9.2 Navigation Controls (CAD Style)

| Action | Control |
|--------|---------|
| Orbit | Middle mouse button drag |
| Pan | Right mouse button drag |
| Zoom | Scroll wheel |
| Fly forward | W key (when in fly mode) |
| Quick zoom to selection | Double-click on element |
| Reset view | Home key |
| Focus on subsystem | Click subsystem in hierarchy panel |

### 9.3 Click Interaction

Clicking on a gate or signal shows a **full inspector panel** with all details:

| Field | Description |
|-------|-------------|
| Name | Hierarchical path (e.g., `cpu.backend.alu0.adder.fa32.carry`) |
| Type | Gate type (AND, OR, DFF, etc.) |
| Inputs | List of input signals with current values |
| Output | Current output value |
| Fanout | Number and list of gates driven |
| Timing | Propagation delay, last transition time |
| Statistics | Toggle count, duty cycle |

**Context menu** (right-click) provides:
- Add to watchlist
- Trace backwards (show all gates feeding this one)
- Trace forwards (show all gates this one feeds)
- Set breakpoint (pause when value changes)
- Inject fault (stuck-at-0, stuck-at-1)
- Copy hierarchical path

### 9.4 Dependency Tracing

Dependency tracing is **full transitive**:
- Traces all the way back through rename, decode, fetch
- Shows complete causality chain
- Each level of dependency shown in different color/brightness
- Interactive: click any node in trace to center on it

### 9.5 Register File Display

All **384 physical integer registers visible simultaneously**:

```
┌─────────────────────────────────────────────────────────────┐
│  Physical Register File (384 × 64-bit)                      │
├─────────────────────────────────────────────────────────────┤
│  ┌───┬───┬───┬───┬───┬───┬───┬───┬───┬───┬───┬───┬───┐    │
│  │ 0 │ 1 │ 2 │ 3 │ 4 │ 5 │ 6 │ 7 │ 8 │ 9 │...│382│383│    │
│  ├───┼───┼───┼───┼───┼───┼───┼───┼───┼───┼───┼───┼───┤    │
│  │ ■ │ □ │ ■ │ ■ │ □ │ ■ │ □ │ □ │ ■ │ ■ │...│ □ │ ■ │    │
│  └───┴───┴───┴───┴───┴───┴───┴───┴───┴───┴───┴───┴───┘    │
│                                                             │
│  ■ = Allocated    □ = Free                                  │
│  Hover for value, click for details                         │
│                                                             │
│  Free List (Queue View):                                    │
│  Head → [47] [203] [89] [156] [12] ... [341] ← Tail        │
└─────────────────────────────────────────────────────────────┘
```

### 9.6 ROB Visualization

The ROB is shown as a **dependency graph**:

```
┌─────────────────────────────────────────────────────────────┐
│  Reorder Buffer (Dependency Graph View)                     │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│    ┌─────┐      ┌─────┐      ┌─────┐                       │
│    │ ADD │─────►│ MUL │─────►│ SW  │  ← Commit             │
│    │ x1  │      │ x2  │      │ mem │     Head              │
│    └─────┘      └──┬──┘      └─────┘                       │
│                    │                                        │
│                    ▼                                        │
│    ┌─────┐      ┌─────┐      ┌─────┐                       │
│    │ LW  │─────►│ ADD │─────►│ BEQ │                       │
│    │ x3  │      │ x4  │      │     │                       │
│    └─────┘      └─────┘      └─────┘                       │
│                                           Dispatch ←        │
│                                             Tail            │
│  Visual Markers: ● = Head    ○ = Tail                      │
│  Edge colors: Blue = RAW, Green = WAW, Yellow = WAR        │
└─────────────────────────────────────────────────────────────┘
```

### 9.7 Simulation Control

| Control | Action |
|---------|--------|
| Play/Pause | Toggle simulation |
| Step (Space) | Advance one cycle (when paused) |
| Speed slider | Continuous speed control |
| Run to breakpoint | Execute until condition met |
| Reset | Restart simulation from beginning |

### 9.8 Breakpoint System with Picture-in-Picture

When a breakpoint is hit:
- Main 3D view **stays where user positioned it**
- **Picture-in-picture inset** (bottom-right) shows breakpoint location
- Click PiP to fly camera to that location
- Dismiss PiP to continue viewing current location

---

## 10. Integrated Development Environment

### 10.1 IDE Features

| Feature | Description |
|---------|-------------|
| Syntax highlighting | Full RISC-V assembly and C/C++ highlighting |
| Autocomplete | Instruction mnemonics, register names, labels |
| Inline documentation | Hover for instruction encoding, semantics, latency |
| Register tracking | Shows which registers are live/dead at cursor |
| Error markers | Syntax errors, undefined labels, etc. |
| Go to definition | Jump to label/function definition |
| Find references | Find all uses of a label/register |

### 10.2 In-Browser Toolchain

The compiler toolchain runs **entirely in-browser via WASM**:

| Component | Implementation |
|-----------|----------------|
| Assembler | Custom RISC-V assembler (RV64GCV) |
| C Compiler | LLVM/Clang compiled to WASM |
| Linker | lld compiled to WASM |
| Debugger | Custom debug info parser |

**Zero local installation required.**

### 10.3 Hot Reload

Code changes trigger **automatic recompilation and hot reload**:

1. User edits source code
2. Incremental recompilation (if possible)
3. Simulation restarts from beginning with new binary
4. Previous breakpoints and watchlist preserved
5. View position maintained

### 10.4 Decoder Visualization

The 8-wide decoder shows **full pre-decode detail**:

- Instruction boundary detection (for compressed C extension)
- 16-bit vs 32-bit instruction classification
- Expansion of compressed instructions to full form
- Decode output: micro-ops with source/destination mappings

### 10.5 Performance Counters

All counters are **gate-derived** (measured from actual simulation):

| Counter | Description |
|---------|-------------|
| Cycles | Total clock cycles |
| Instructions | Retired instructions |
| IPC | Instructions per cycle |
| Branch MPKI | Branch mispredictions per 1K instructions |
| L1I MPKI | L1 instruction cache misses per 1K instructions |
| L1D MPKI | L1 data cache misses per 1K instructions |
| L2 MPKI | L2 cache misses per 1K instructions |
| L3 MPKI | L3 cache misses per 1K instructions |
| ROB Full | Cycles ROB was full (stall) |
| IQ Full | Cycles issue queue was full |
| LSQ Full | Cycles load/store queue was full |
| Vector Util | Percentage of vector lane utilization |

---

## 11. Audio Engine

### 11.1 Audio Sonification

The visualization includes **full audio feedback** for CPU events:

| Event | Sound |
|-------|-------|
| Clock tick | Soft click (adjustable rate) |
| Cache hit | Pleasant chime |
| Cache miss | Low thud |
| Branch taken | Rising tone |
| Branch not-taken | Falling tone |
| Branch mispredict | Error buzz |
| Exception/trap | Alert tone |
| Store commit | Soft pop |
| Pipeline flush | Swoosh sound |
| Vector operation | Chord (richer sound) |

### 11.2 Audio Controls

| Control | Function |
|---------|----------|
| Master volume | Overall audio level |
| Category mute | Mute specific event categories |
| Rate limiting | Max sounds per second (prevent cacophony) |
| Pitch by value | Option to pitch-shift based on data values |

---

## 12. Programmatic API

### 12.1 JavaScript API

```javascript
// Initialize simulation
const sim = new InceptionSimulator();
await sim.loadBinary('/path/to/program.elf');

// Control simulation
sim.run();                    // Start running
sim.pause();                  // Pause execution
sim.step();                   // Single cycle step
sim.stepN(100);               // Step N cycles
sim.reset();                  // Reset to initial state

// Query state
const pc = sim.getPC(threadId);
const reg = sim.getRegister(threadId, regNum);
const mem = sim.readMemory(address, length);
const cycle = sim.getCycle();

// Breakpoints
sim.setBreakpoint({ type: 'pc', address: 0x1000 });
sim.setBreakpoint({ type: 'register', reg: 'x1', condition: '== 0x42' });
sim.setBreakpoint({ type: 'memory', address: 0x2000, access: 'write' });
sim.clearBreakpoint(id);

// Watchlist
sim.addWatch('cpu.backend.alu0.result');
const history = sim.getWatchHistory('cpu.backend.alu0.result');

// Fault injection
sim.injectFault({ gate: 'cpu.cache.line[42].valid', type: 'stuck-at-0' });
sim.clearFault(id);

// Statistics
const stats = sim.getStatistics();  // IPC, cache rates, etc.
const power = sim.getPowerEstimate();

// Event callbacks
sim.on('breakpoint', (info) => { ... });
sim.on('exception', (info) => { ... });
sim.on('cycle', (cycle) => { ... });  // Called every N cycles

// Save/Load
const state = await sim.saveState();  // Returns binary blob
await sim.loadState(state);
```

### 12.2 Headless Mode

For automated testing and benchmarking:

```javascript
const sim = new InceptionSimulator({ headless: true });
await sim.loadBinary('/path/to/benchmark.elf');

sim.setMaxCycles(1000000);
sim.on('halt', (stats) => {
    console.log(`IPC: ${stats.ipc}`);
    console.log(`Cycles: ${stats.cycles}`);
    console.log(`Branch MPKI: ${stats.branchMPKI}`);
});

sim.runToCompletion();
```

---

## 13. Testing and Validation

### 13.1 Comprehensive Test Suite

| Category | Description | Tests |
|----------|-------------|-------|
| RISC-V Compliance | Official RV64GCV test vectors | ~2000 |
| Micro-benchmarks | IPC, cache, branch predictor tests | ~200 |
| Demo programs | Matrix multiply, sort, raytracer | ~20 |
| Stress tests | Corner cases, race conditions | ~100 |
| Gate-level | Individual gate/module tests | ~5000 |

### 13.2 Validation Strategy

Validation uses **test programs with known-good outputs**:

1. Run program on INCEPTION simulator
2. Compare final architectural state (registers, memory) against expected
3. Report any differences

### 13.3 Interactive Debug Mode

When validation mismatch is detected:

1. Simulation pauses automatically
2. **Dual visualization** enabled:
   - Left: INCEPTION gate-level state
   - Right: Expected/reference state
3. User can step through to find divergence point
4. Diff highlighting on mismatched values

### 13.4 Error Handling

When simulation error occurs (illegal instruction, assertion failure):

1. Simulation pauses automatically
2. **Debug mode** entered at point of failure
3. Error details displayed:
   - Error type and message
   - PC and instruction at fault
   - Relevant state (registers, memory)
4. User can inspect state, step backwards (via waveform), or resume

---

## 14. Deployment

### 14.1 Static Site Deployment

INCEPTION 64 ULTRA deploys as a **fully static site**:

- No server backend required
- All assets served as static files
- Compatible with GitHub Pages, Netlify, Vercel, S3, etc.
- Offline capable (PWA service worker)

### 14.2 Build Artifacts

| File | Size (approx) | Description |
|------|---------------|-------------|
| index.html | 5 KB | Entry point |
| app.js | 2 MB | JavaScript application bundle |
| sim.wasm | 8 MB | simulation core (Emscripten) |
| toolchain.wasm | 15 MB | In-browser compiler toolchain |
| three.module.js | 600 KB | Three.js WebGPU renderer |
| gates.igdl | 50 MB | Gate netlist definition |
| assets/ | 10 MB | Textures, audio, fonts |
| **Total** | **~85 MB** | Complete deployment |

### 14.3 Loading Strategy

1. Initial load: Core app + minimal visualization (< 5MB)
2. Progressive: Gate netlist streams in background
3. On-demand: Toolchain loaded when user compiles code
4. Cached: Service worker caches all assets for offline use

### 14.4 Browser Requirements

| Requirement | Minimum |
|-------------|---------|
| Browser | Chrome (WebGPU required) |
| WebGPU | Enabled (chrome://flags) |
| Memory | 4 GB available to browser |
| GPU | WebGPU-capable (most 2020+ GPUs) |

---

## 15. Feature Summary

### 15.1 Simulation Features

- ✅ Full RV64GCV instruction set (505 instructions)
- ✅ Gate-level accurate (5.2M gates)
- ✅ Realistic glitch simulation with settling
- ✅ 2-way SMT
- ✅ 18-stage out-of-order pipeline
- ✅ Perceptron + TAGE branch predictor
- ✅ 3-level cache hierarchy
- ✅ Cycle-accurate DRAM timing
- ✅ Hardware prefetcher
- ✅ Power estimation
- ✅ Full-chip simulation regardless of view

### 15.2 Visualization Features

- ✅ Abstract geometric gate style
- ✅ Adaptive wire display (bits vs aggregate)
- ✅ Manhattan wire routing
- ✅ Moving instruction tokens
- ✅ Red flash on pipeline flush
- ✅ Animated cache latency
- ✅ Step-by-step exception handling
- ✅ Side-by-side vector lanes
- ✅ Explicit wakeup broadcast wires
- ✅ Distinct speculative state (translucent)
- ✅ Full predictor structure visibility
- ✅ Animated page table walks
- ✅ 3D cache structure
- ✅ ROB dependency graph
- ✅ Visual ROB head/tail markers
- ✅ Thermal power heatmap

### 15.3 UI/UX Features

- ✅ Fixed VS Code-style layout
- ✅ CAD-style navigation (orbit/pan/zoom)
- ✅ Full inspector + context menu
- ✅ Picture-in-picture breakpoints
- ✅ Full transitive dependency tracing
- ✅ Manual clock key (spacebar)
- ✅ Continuous speed slider
- ✅ All 384 PRF registers visible
- ✅ Separate scrollable trace panel
- ✅ Queue-based free list display
- ✅ Discovery-based learning (no guided tours)

### 15.4 IDE Features

- ✅ In-browser WASM toolchain
- ✅ Full autocomplete and inline docs
- ✅ Hot reload on code changes
- ✅ Full pre-decode visualization

### 15.5 Audio Features

- ✅ Full CPU event sonification
- ✅ Clock ticks, cache hits/misses
- ✅ Branch sounds, exception alerts

### 15.6 Developer Features

- ✅ Runtime fault injection
- ✅ Binary blob save/load
- ✅ Full programmatic API
- ✅ Headless mode for automation
- ✅ Interactive validation debug

---

## Appendix A: Visual Style Reference

The visual style is **original design** - not copying existing tools like gem5 visualizer, ChipWhisperer, or academic CPU simulators.

Design principles:
- Modern, clean aesthetic
- Information density without clutter
- Consistent color language
- Smooth animations
- Professional but approachable

---

## Appendix B: Glossary

| Term | Definition |
|------|------------|
| AGU | Address Generation Unit |
| BTB | Branch Target Buffer |
| CSR | Control and Status Register |
| FMAC | Fused Multiply-Accumulate |
| ILP | Instruction-Level Parallelism |
| IPC | Instructions Per Cycle |
| LSU | Load/Store Unit |
| MSHR | Miss Status Handling Register |
| OoO | Out-of-Order |
| PRF | Physical Register File |
| RAS | Return Address Stack |
| RAT | Register Alias Table |
| ROB | Reorder Buffer |
| SMT | Simultaneous Multithreading |
| TAGE | TAgged GEometric history predictor |
| TLB | Translation Lookaside Buffer |
| VLEN | Vector register Length |
| WGSL | WebGPU Shading Language |

---

**INCEPTION 64 ULTRA v4.0**
**Technical Design Document**
**8-Wide Superscalar • SMT • RV64GCV • 5M Gates**

*The most advanced CPU ever simulated in a web browser.*
