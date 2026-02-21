// ABOUTME: Memory-efficient flattener using TypedArrays for large circuits.
// ABOUTME: Can handle 5M+ gates within reasonable memory limits.

import {
  ModuleNode,
  ExpressionNode,
  AssignNode,
  InstanceNode,
} from '../ast/ASTNodes';
import { GateType, encodeGateFlags, MAX_GATE_INPUTS } from '../../core/simulation/GateTypes';
import { CompactNetlist } from '../../core/simulation/CompactNetlist';
import { Elaborator } from '../elaborator/Elaborator';

// Maximum chunk size in entries (not bytes)
// Very small chunks to avoid allocation failures on fragmented heaps
// Trade-off: more overhead per chunk but more resilient allocation
const CHUNK_SIZE_UINT8 = 4 * 1024 * 1024;   // 4M entries = 4MB per chunk
const CHUNK_SIZE_UINT32 = 2 * 1024 * 1024;  // 2M entries = 8MB per chunk

/**
 * Chunked Uint8Array to avoid large contiguous allocations.
 * Stores data in fixed-size chunks, allowing for massive total capacity.
 */
class ChunkedUint8Array {
  private chunks: Uint8Array[] = [];
  private _length: number = 0;
  private readonly chunkSize: number;

  constructor(initialCapacity: number = CHUNK_SIZE_UINT8) {
    this.chunkSize = CHUNK_SIZE_UINT8;
    // Pre-allocate initial chunks based on initialCapacity
    const numChunks = Math.ceil(initialCapacity / this.chunkSize);
    for (let i = 0; i < numChunks; i++) {
      this.chunks.push(new Uint8Array(this.chunkSize));
    }
  }

  push(value: number): void {
    const chunkIndex = Math.floor(this._length / this.chunkSize);
    const offsetInChunk = this._length % this.chunkSize;

    // Add new chunk if needed
    while (chunkIndex >= this.chunks.length) {
      this.chunks.push(new Uint8Array(this.chunkSize));
    }

    this.chunks[chunkIndex]![offsetInChunk] = value;
    this._length++;
  }

  get(index: number): number {
    const chunkIndex = Math.floor(index / this.chunkSize);
    const offsetInChunk = index % this.chunkSize;
    return this.chunks[chunkIndex]![offsetInChunk]!;
  }

  set(index: number, value: number): void {
    const chunkIndex = Math.floor(index / this.chunkSize);
    const offsetInChunk = index % this.chunkSize;

    // Add new chunk if needed
    while (chunkIndex >= this.chunks.length) {
      this.chunks.push(new Uint8Array(this.chunkSize));
    }

    this.chunks[chunkIndex]![offsetInChunk] = value;
  }

  get length(): number {
    return this._length;
  }

  toArray(): Uint8Array {
    if (this._length <= this.chunkSize) {
      return this.chunks[0]!.slice(0, this._length);
    }
    // For multi-chunk case, concatenate
    const result = new Uint8Array(this._length);
    let offset = 0;
    for (let i = 0; i < this.chunks.length && offset < this._length; i++) {
      const toCopy = Math.min(this.chunkSize, this._length - offset);
      result.set(this.chunks[i]!.subarray(0, toCopy), offset);
      offset += toCopy;
    }
    return result;
  }

  getMemoryUsage(): number {
    return this.chunks.length * this.chunkSize;
  }
}

/**
 * Chunked Uint32Array to avoid large contiguous allocations.
 * Stores data in fixed-size chunks, allowing for massive total capacity.
 */
class ChunkedUint32Array {
  private chunks: Uint32Array[] = [];
  private _length: number = 0;
  private readonly chunkSize: number;

  constructor(initialCapacity: number = CHUNK_SIZE_UINT32) {
    this.chunkSize = CHUNK_SIZE_UINT32;
    // Pre-allocate initial chunks based on initialCapacity
    const numChunks = Math.ceil(initialCapacity / this.chunkSize);
    for (let i = 0; i < numChunks; i++) {
      this.chunks.push(new Uint32Array(this.chunkSize));
    }
  }

  push(value: number): void {
    const chunkIndex = Math.floor(this._length / this.chunkSize);
    const offsetInChunk = this._length % this.chunkSize;

    // Add new chunk if needed
    while (chunkIndex >= this.chunks.length) {
      this.chunks.push(new Uint32Array(this.chunkSize));
    }

    this.chunks[chunkIndex]![offsetInChunk] = value;
    this._length++;
  }

  get(index: number): number {
    const chunkIndex = Math.floor(index / this.chunkSize);
    const offsetInChunk = index % this.chunkSize;
    return this.chunks[chunkIndex]![offsetInChunk]!;
  }

  set(index: number, value: number): void {
    const chunkIndex = Math.floor(index / this.chunkSize);
    const offsetInChunk = index % this.chunkSize;

    // Add new chunk if needed
    while (chunkIndex >= this.chunks.length) {
      this.chunks.push(new Uint32Array(this.chunkSize));
    }

    this.chunks[chunkIndex]![offsetInChunk] = value;
  }

  get length(): number {
    return this._length;
  }

  toArray(): Uint32Array {
    if (this._length <= this.chunkSize) {
      return this.chunks[0]!.slice(0, this._length);
    }
    // For multi-chunk case, concatenate
    const result = new Uint32Array(this._length);
    let offset = 0;
    for (let i = 0; i < this.chunks.length && offset < this._length; i++) {
      const toCopy = Math.min(this.chunkSize, this._length - offset);
      result.set(this.chunks[i]!.subarray(0, toCopy), offset);
      offset += toCopy;
    }
    return result;
  }

  getMemoryUsage(): number {
    return this.chunks.length * this.chunkSize * 4;  // 4 bytes per Uint32
  }
}

/**
 * Compact flattening context using typed arrays instead of objects.
 */
interface CompactFlatteningContext {
  // Gate data in chunked typed arrays
  gateTypes: ChunkedUint8Array;
  gateFlags: ChunkedUint8Array;
  inputCounts: ChunkedUint8Array;
  inputIndices: ChunkedUint32Array;  // Flattened, MAX_GATE_INPUTS per gate

  // Wire tracking (still need names for resolution)
  wireMap: Map<string, number>;

  // Counters
  nextGateId: number;

  // Hierarchy prefix
  prefix: string;

  // Named gates (only inputs/outputs/important wires)
  namedGates: Map<number, string>;

  // Gates that need input patching (placeholder wires)
  deferredInputs: Map<number, number>;  // gateId -> source gateId to connect
}

export class CompactFlattener {
  private moduleMap: Map<string, ModuleNode>;
  private elaboratedModuleCache: Map<string, ModuleNode>;
  private elaborator: Elaborator;

  constructor(modules: ModuleNode[]) {
    this.moduleMap = new Map();
    for (const module of modules) {
      this.moduleMap.set(module.name, module);
    }
    this.elaboratedModuleCache = new Map();
    this.elaborator = new Elaborator(modules);
  }

  private getElaboratedModule(moduleName: string): ModuleNode {
    const cached = this.elaboratedModuleCache.get(moduleName);
    if (cached) {
      return cached;
    }

    const rawModule = this.moduleMap.get(moduleName);
    if (!rawModule) {
      throw new Error(`Module '${moduleName}' not found`);
    }

    if (rawModule.generates.length === 0) {
      this.elaboratedModuleCache.set(moduleName, rawModule);
      return rawModule;
    }

    const elaborated = this.elaborator.elaborate(moduleName);
    this.elaboratedModuleCache.set(moduleName, elaborated);
    return elaborated;
  }

  flatten(topModuleName: string): CompactNetlist {
    const module = this.getElaboratedModule(topModuleName);

    // Start with small initial allocation - chunked arrays will grow one chunk
    // at a time (64MB/256MB) as needed, avoiding massive upfront allocation.
    const initialGates = 10_000_000;  // 10M gates initial, grows automatically

    console.log(`Initializing chunked arrays (will grow on demand)...`);
    const ctx: CompactFlatteningContext = {
      gateTypes: new ChunkedUint8Array(initialGates),
      gateFlags: new ChunkedUint8Array(initialGates),
      inputCounts: new ChunkedUint8Array(initialGates),
      inputIndices: new ChunkedUint32Array(initialGates * MAX_GATE_INPUTS),
      wireMap: new Map(),
      nextGateId: 0,
      prefix: '',
      namedGates: new Map(),
      deferredInputs: new Map(),
    };

    const memUsageMB = Math.round(
      (ctx.gateTypes.getMemoryUsage() +
       ctx.gateFlags.getMemoryUsage() +
       ctx.inputCounts.getMemoryUsage() +
       ctx.inputIndices.getMemoryUsage()) / 1024 / 1024
    );
    console.log(`Pre-allocation complete. Memory: ~${memUsageMB} MB for chunked gate arrays`);

    // Track inputs and outputs
    const inputs: { name: string; gateIndex: number; bitIndex?: number }[] = [];
    const outputs: { name: string; gateIndex: number; bitIndex?: number }[] = [];

    console.log(`Module ${topModuleName}: ${module.ports.length} ports, ${module.wires.length} wires, ${module.instances.length} instances`);

    // Create input gates for module ports
    let inputPortCount = 0;
    for (const port of module.ports) {
      if (port.direction === 'input') {
        if (port.width === 1) {
          const gateId = this.createInputGate(ctx, port.name);
          inputs.push({ name: port.name, gateIndex: gateId });
          inputPortCount++;
        } else {
          for (let i = 0; i < port.width; i++) {
            const bitName = `${port.name}[${i}]`;
            const gateId = this.createInputGate(ctx, bitName);
            inputs.push({ name: bitName, gateIndex: gateId, bitIndex: i });
            inputPortCount++;
          }
        }
      }
    }
    console.log(`Created ${inputPortCount} input gates. wireMap size: ${ctx.wireMap.size}`);

    // Create wires
    let wireCount = 0;
    for (const wire of module.wires) {
      if (wire.width === 1) {
        this.getOrCreateWire(ctx, wire.name);
        wireCount++;
      } else {
        for (let i = 0; i < wire.width; i++) {
          this.getOrCreateWire(ctx, `${wire.name}[${i}]`);
          wireCount++;
        }
      }
    }
    console.log(`Created ${wireCount} wires. wireMap size: ${ctx.wireMap.size}`);

    // Process wire initial values
    let initCount = 0;
    for (const wire of module.wires) {
      if (wire.width === 1 && wire.initialValue) {
        const targetGateId = ctx.wireMap.get(wire.name);
        if (targetGateId !== undefined) {
          const sourceGateId = this.flattenExpression(ctx, wire.initialValue);
          // Mark for deferred connection
          if (ctx.inputCounts.get(targetGateId) === 0) {
            ctx.deferredInputs.set(targetGateId, sourceGateId);
          }
          initCount++;
        }
      }
    }
    console.log(`Processed ${initCount} wire initial values. Gates: ${ctx.nextGateId}`);

    // Process explicit assign statements
    console.log(`Processing ${module.assigns.length} assign statements...`);
    for (const assign of module.assigns) {
      this.flattenAssign(ctx, assign);
    }
    console.log(`Processed assigns. Gates: ${ctx.nextGateId}, wireMap size: ${ctx.wireMap.size}`);

    // Process instances (inline submodules)
    let instanceCount = 0;
    const totalInstances = module.instances.length;
    console.log(`Flattening ${totalInstances} instances...`);
    for (const instance of module.instances) {
      this.flattenInstance(ctx, instance);
      instanceCount++;
      if (instanceCount % 10 === 0 || instanceCount === totalInstances) {
        const heapUsed = Math.round(process.memoryUsage().heapUsed / 1024 / 1024);
        console.log(`Instance ${instanceCount}/${totalInstances}: ${instance.instanceName} (${ctx.nextGateId.toLocaleString()} gates, ${ctx.wireMap.size.toLocaleString()} wires, heap: ${heapUsed}MB)`);
      }
    }

    // Apply deferred input connections
    for (const [targetId, sourceId] of ctx.deferredInputs) {
      if (ctx.inputCounts.get(targetId) === 0) {
        const baseIdx = targetId * MAX_GATE_INPUTS;
        ctx.inputIndices.set(baseIdx, sourceId);
        ctx.inputCounts.set(targetId, 1);
      }
    }

    // Create output gates
    for (const port of module.ports) {
      if (port.direction === 'output') {
        if (port.width === 1) {
          const wireIdx = ctx.wireMap.get(port.name);
          if (wireIdx !== undefined) {
            const gateId = this.createOutputGate(ctx, port.name, wireIdx);
            outputs.push({ name: port.name, gateIndex: gateId });
          }
        } else {
          for (let i = 0; i < port.width; i++) {
            const bitName = `${port.name}[${i}]`;
            const wireIdx = ctx.wireMap.get(bitName);
            if (wireIdx !== undefined) {
              const gateId = this.createOutputGate(ctx, bitName, wireIdx);
              outputs.push({ name: bitName, gateIndex: gateId, bitIndex: i });
            }
          }
        }
      }
    }

    // Build final CompactNetlist
    const gateCount = ctx.nextGateId;
    console.log(`Building CompactNetlist with ${gateCount} gates`);

    const netlist = new CompactNetlist(gateCount);

    // Copy gate data to netlist
    for (let i = 0; i < gateCount; i++) {
      const baseIdx = i * MAX_GATE_INPUTS;
      const inputCount = ctx.inputCounts.get(i);
      const gateInputs: number[] = [];
      for (let j = 0; j < inputCount; j++) {
        gateInputs.push(ctx.inputIndices.get(baseIdx + j));
      }

      netlist.setGate(
        i,
        ctx.gateTypes.get(i),
        gateInputs,
        ctx.gateFlags.get(i),
        0  // Wave level computed later
      );

      // Set name if it's a named gate
      const name = ctx.namedGates.get(i);
      if (name) {
        netlist.setGateName(i, name);
      }
    }

    // Add inputs and outputs
    for (const input of inputs) {
      netlist.addInput(input.name, input.gateIndex, input.bitIndex);
    }
    for (const output of outputs) {
      netlist.addOutput(output.name, output.gateIndex, output.bitIndex);
    }

    console.log(`CompactNetlist memory: ${Math.round(netlist.getMemoryUsage() / 1024 / 1024)} MB`);
    return netlist;
  }

  /**
   * Create a logic gate and return its ID.
   */
  private createLogicGate(ctx: CompactFlatteningContext, type: GateType, inputs: number[]): number {
    const gateId = ctx.nextGateId++;

    ctx.gateTypes.push(type);
    ctx.gateFlags.push(0);  // Default flags
    ctx.inputCounts.push(inputs.length);

    // Push inputs (pad to MAX_GATE_INPUTS)
    for (let i = 0; i < MAX_GATE_INPUTS; i++) {
      ctx.inputIndices.push(i < inputs.length ? inputs[i]! : 0xFFFFFFFF);
    }

    return gateId;
  }

  private createInputGate(ctx: CompactFlatteningContext, name: string): number {
    const gateId = this.createLogicGate(ctx, GateType.INPUT, []);
    ctx.wireMap.set(name, gateId);
    ctx.namedGates.set(gateId, name);
    return gateId;
  }

  private createOutputGate(ctx: CompactFlatteningContext, name: string, inputGateId: number): number {
    const gateId = this.createLogicGate(ctx, GateType.OUTPUT, [inputGateId]);
    // Set output flag
    ctx.gateFlags.set(gateId, encodeGateFlags({
      isSequential: false,
      isOutput: true,
      isObserved: false,
      hasFault: false,
    }));
    ctx.namedGates.set(gateId, name + '_out');
    return gateId;
  }

  private getOrCreateWire(ctx: CompactFlatteningContext, name: string): number {
    let gateId = ctx.wireMap.get(name);
    if (gateId === undefined) {
      gateId = this.createLogicGate(ctx, GateType.BUF, []);
      ctx.wireMap.set(name, gateId);
      // Don't store names for internal wires - saves massive memory
      // Only top-level inputs/outputs get named (via createInputGate/createOutputGate)
    }
    return gateId;
  }

  private flattenAssign(ctx: CompactFlatteningContext, assign: AssignNode): void {
    // Handle range assignments
    if (assign.target.kind === 'range' &&
        assign.target.base.kind === 'identifier' &&
        assign.target.msb.kind === 'number' &&
        assign.target.lsb.kind === 'number') {
      const baseName = assign.target.base.name;
      const msb = Number(assign.target.msb.value);
      const lsb = Number(assign.target.lsb.value);
      const width = msb - lsb + 1;

      for (let i = 0; i < width; i++) {
        const targetBitName = `${baseName}[${lsb + i}]`;
        const targetGateId = this.getOrCreateWire(ctx, targetBitName);
        const sourceBitId = this.getExpressionBit(ctx, assign.value, i);

        // Connect placeholder wire to source
        if (ctx.inputCounts.get(targetGateId) === 0) {
          ctx.deferredInputs.set(targetGateId, sourceBitId);
        }
      }
      return;
    }

    // Get target wire
    const targetName = this.getExpressionWireName(assign.target);
    const targetGateId = this.getOrCreateWire(ctx, targetName);

    // Convert expression to gates
    const sourceGateId = this.flattenExpression(ctx, assign.value);

    // Connect
    if (ctx.inputCounts.get(targetGateId) === 0) {
      ctx.deferredInputs.set(targetGateId, sourceGateId);
    }
  }

  private flattenExpression(ctx: CompactFlatteningContext, expr: ExpressionNode): number {
    switch (expr.kind) {
      case 'identifier':
        return this.getOrCreateWire(ctx, expr.name);

      case 'number': {
        const gateType = expr.value === 0n ? GateType.CONST0 : GateType.CONST1;
        return this.createLogicGate(ctx, gateType, []);
      }

      case 'binary': {
        const leftId = this.flattenExpression(ctx, expr.left);
        const rightId = this.flattenExpression(ctx, expr.right);

        let gateType: GateType | null = null;
        switch (expr.op) {
          case '&': case '&&': gateType = GateType.AND; break;
          case '|': case '||': gateType = GateType.OR; break;
          case '^': gateType = GateType.XOR; break;
        }

        if (gateType !== null) {
          return this.createLogicGate(ctx, gateType, [leftId, rightId]);
        }

        switch (expr.op) {
          case '==': {
            const xorId = this.createLogicGate(ctx, GateType.XOR, [leftId, rightId]);
            return this.createLogicGate(ctx, GateType.NOT, [xorId]);
          }
          case '!=':
            return this.createLogicGate(ctx, GateType.XOR, [leftId, rightId]);
          case '<': {
            const notLeftId = this.createLogicGate(ctx, GateType.NOT, [leftId]);
            return this.createLogicGate(ctx, GateType.AND, [notLeftId, rightId]);
          }
          case '>': {
            const notRightId = this.createLogicGate(ctx, GateType.NOT, [rightId]);
            return this.createLogicGate(ctx, GateType.AND, [leftId, notRightId]);
          }
          case '<=': {
            const notLeftId = this.createLogicGate(ctx, GateType.NOT, [leftId]);
            return this.createLogicGate(ctx, GateType.OR, [notLeftId, rightId]);
          }
          case '>=': {
            const notRightId = this.createLogicGate(ctx, GateType.NOT, [rightId]);
            return this.createLogicGate(ctx, GateType.OR, [leftId, notRightId]);
          }
          case '+': {
            const leftWidth = this.inferExpressionWidth(expr.left);
            const rightWidth = this.inferExpressionWidth(expr.right);
            const resultWidth = Math.max(leftWidth, rightWidth);

            if (resultWidth === 1) {
              return this.createLogicGate(ctx, GateType.XOR, [leftId, rightId]);
            }
            return this.synthesizeAdder(ctx, expr.left, expr.right, resultWidth);
          }
          case '-': {
            const leftWidth = this.inferExpressionWidth(expr.left);
            const rightWidth = this.inferExpressionWidth(expr.right);
            const resultWidth = Math.max(leftWidth, rightWidth);

            if (resultWidth === 1) {
              return this.createLogicGate(ctx, GateType.XOR, [leftId, rightId]);
            }
            return this.synthesizeSubtractor(ctx, expr.left, expr.right, resultWidth);
          }
          case '<<': case '>>': case '>>>': {
            if (expr.right.kind !== 'number') {
              return leftId;
            }
            const shiftAmt = Number(expr.right.value);
            const width = this.inferExpressionWidth(expr.left);
            if (shiftAmt >= width) {
              return this.createLogicGate(ctx, GateType.CONST0, []);
            }
            if (expr.op === '<<') {
              return leftId;
            }
            return this.getExpressionBit(ctx, expr.left, shiftAmt);
          }
          case '*': case '/': case '%':
            return this.createLogicGate(ctx, GateType.CONST0, []);
          default:
            throw new Error(`Unsupported binary operator: ${expr.op}`);
        }
      }

      case 'unary': {
        if (expr.op === '~' || expr.op === '!') {
          const operandId = this.flattenExpression(ctx, expr.operand);
          return this.createLogicGate(ctx, GateType.NOT, [operandId]);
        }

        if (expr.op === '|' || expr.op === '&' || expr.op === '^') {
          const width = this.inferExpressionWidth(expr.operand);
          if (width <= 1) {
            return this.flattenExpression(ctx, expr.operand);
          }

          let resultId = this.getExpressionBit(ctx, expr.operand, 0);
          const gateType = expr.op === '|' ? GateType.OR :
                          expr.op === '&' ? GateType.AND : GateType.XOR;

          for (let i = 1; i < width; i++) {
            const bitId = this.getExpressionBit(ctx, expr.operand, i);
            resultId = this.createLogicGate(ctx, gateType, [resultId, bitId]);
          }
          return resultId;
        }

        if (expr.op === '-') {
          const operandId = this.flattenExpression(ctx, expr.operand);
          return this.createLogicGate(ctx, GateType.BUF, [operandId]);
        }

        throw new Error(`Unsupported unary operator: ${expr.op}`);
      }

      case 'index': {
        const indexValue = this.tryEvaluateConstant(expr.index);
        if (indexValue !== null && expr.base.kind === 'identifier') {
          const bitName = `${expr.base.name}[${indexValue}]`;
          return this.getOrCreateWire(ctx, bitName);
        }
        if (indexValue !== null) {
          try {
            const baseName = this.getExpressionWireName(expr.base);
            const bitName = `${baseName}[${indexValue}]`;
            return this.getOrCreateWire(ctx, bitName);
          } catch {
            // Fall through
          }
        }
        // Variable index - synthesize MUX
        return this.synthesizeMux(ctx, expr);
      }

      case 'range': {
        if (expr.base.kind === 'identifier' &&
            expr.msb.kind === 'number' &&
            expr.lsb.kind === 'number') {
          const msb = Number(expr.msb.value);
          const lsb = Number(expr.lsb.value);
          return this.getOrCreateWire(ctx, `${expr.base.name}[${lsb}]`);
        }
        return this.flattenExpression(ctx, expr.base);
      }

      case 'ternary': {
        const condId = this.flattenExpression(ctx, expr.condition);
        const trueId = this.flattenExpression(ctx, expr.trueExpr);
        const falseId = this.flattenExpression(ctx, expr.falseExpr);

        const notCondId = this.createLogicGate(ctx, GateType.NOT, [condId]);
        const trueAndId = this.createLogicGate(ctx, GateType.AND, [condId, trueId]);
        const falseAndId = this.createLogicGate(ctx, GateType.AND, [notCondId, falseId]);
        return this.createLogicGate(ctx, GateType.OR, [trueAndId, falseAndId]);
      }

      case 'concat': {
        if (expr.elements.length === 0) {
          return this.createLogicGate(ctx, GateType.CONST0, []);
        }
        const firstElement = expr.elements[0];
        if (firstElement === undefined) {
          throw new Error('Concat element is undefined');
        }
        return this.flattenExpression(ctx, firstElement);
      }

      case 'replicate': {
        return this.flattenExpression(ctx, expr.value);
      }

      default:
        throw new Error(`Unsupported expression kind: ${(expr as ExpressionNode).kind}`);
    }
  }

  private flattenInstance(ctx: CompactFlatteningContext, instance: InstanceNode): void {
    const subModule = this.getElaboratedModule(instance.moduleName);

    // Save current prefix
    const savedPrefix = ctx.prefix;
    ctx.prefix = ctx.prefix ? `${ctx.prefix}.${instance.instanceName}` : instance.instanceName;

    // Create wires for submodule
    for (const wire of subModule.wires) {
      if (wire.width === 1) {
        this.getOrCreateWire(ctx, `${ctx.prefix}.${wire.name}`);
      } else {
        for (let i = 0; i < wire.width; i++) {
          this.getOrCreateWire(ctx, `${ctx.prefix}.${wire.name}[${i}]`);
        }
      }
    }

    // Map port connections
    const portMap = new Map<string, ExpressionNode>();
    for (const conn of instance.connections) {
      portMap.set(conn.portName, conn.expression);
    }

    // Connect input ports
    for (const port of subModule.ports) {
      const connExpr = portMap.get(port.name);

      if (port.direction === 'input') {
        if (port.width === 1) {
          const subWireName = `${ctx.prefix}.${port.name}`;
          const subWireId = this.getOrCreateWire(ctx, subWireName);

          if (connExpr) {
            const sourceId = this.flattenExpression(ctx, connExpr);
            if (ctx.inputCounts.get(subWireId) === 0) {
              ctx.deferredInputs.set(subWireId, sourceId);
            }
          }
        } else {
          for (let i = 0; i < port.width; i++) {
            const subWireName = `${ctx.prefix}.${port.name}[${i}]`;
            const subWireId = this.getOrCreateWire(ctx, subWireName);

            if (connExpr) {
              const sourceId = this.getExpressionBit(ctx, connExpr, i);
              if (ctx.inputCounts.get(subWireId) === 0) {
                ctx.deferredInputs.set(subWireId, sourceId);
              }
            }
          }
        }
      }
    }

    // Process submodule assigns
    for (const assign of subModule.assigns) {
      this.flattenAssign(ctx, assign);
    }

    // Process nested instances
    for (const subInstance of subModule.instances) {
      this.flattenInstance(ctx, subInstance);
    }

    // Connect output ports
    for (const port of subModule.ports) {
      const connExpr = portMap.get(port.name);

      if (port.direction === 'output' && connExpr) {
        if (port.width === 1) {
          const subWireName = `${ctx.prefix}.${port.name}`;
          const subWireId = ctx.wireMap.get(subWireName);

          if (subWireId !== undefined) {
            const targetName = this.getExpressionWireName(connExpr);
            const targetId = this.getOrCreateWire(ctx, targetName);

            if (ctx.inputCounts.get(targetId) === 0) {
              ctx.deferredInputs.set(targetId, subWireId);
            }
          }
        } else {
          for (let i = 0; i < port.width; i++) {
            const subWireName = `${ctx.prefix}.${port.name}[${i}]`;
            const subWireId = ctx.wireMap.get(subWireName);

            if (subWireId !== undefined) {
              const targetBitName = this.getExpressionBitName(connExpr, i);
              const targetId = this.getOrCreateWire(ctx, targetBitName);

              if (ctx.inputCounts.get(targetId) === 0) {
                ctx.deferredInputs.set(targetId, subWireId);
              }
            }
          }
        }
      }
    }

    // Restore prefix
    ctx.prefix = savedPrefix;
  }

  // Helper methods
  private getExpressionWireName(expr: ExpressionNode): string {
    switch (expr.kind) {
      case 'identifier':
        return expr.name;
      case 'index': {
        const indexVal = this.tryEvaluateConstant(expr.index);
        if (indexVal !== null) {
          const baseName = this.getExpressionWireName(expr.base);
          return `${baseName}[${indexVal}]`;
        }
        // Non-constant index - generate a fallback name
        if (expr.base.kind === 'identifier') {
          return `${expr.base.name}_dyn_idx`;
        }
        throw new Error('Cannot resolve wire name with variable index');
      }
      case 'range': {
        const msbVal = this.tryEvaluateConstant(expr.msb);
        const lsbVal = this.tryEvaluateConstant(expr.lsb);
        if (msbVal !== null && lsbVal !== null) {
          const baseName = this.getExpressionWireName(expr.base);
          return `${baseName}[${msbVal}:${lsbVal}]`;
        }
        throw new Error('Cannot resolve wire name for range with non-constant bounds');
      }
      default:
        throw new Error(`Cannot get wire name for ${expr.kind}`);
    }
  }

  private getExpressionBitName(expr: ExpressionNode, bitIndex: number): string {
    switch (expr.kind) {
      case 'identifier':
        return `${expr.name}[${bitIndex}]`;
      case 'index':
        if (expr.base.kind === 'identifier' && expr.index.kind === 'number') {
          return `${expr.base.name}[${Number(expr.index.value)}]`;
        }
        throw new Error('Cannot get bit name for variable index');
      case 'range':
        if (expr.base.kind === 'identifier' &&
            expr.lsb.kind === 'number') {
          return `${expr.base.name}[${Number(expr.lsb.value) + bitIndex}]`;
        }
        throw new Error('Cannot get bit name for range');
      default:
        throw new Error(`Cannot get bit name for ${expr.kind}`);
    }
  }

  private getExpressionBit(ctx: CompactFlatteningContext, expr: ExpressionNode, bitIndex: number): number {
    switch (expr.kind) {
      case 'identifier':
        return this.getOrCreateWire(ctx, `${expr.name}[${bitIndex}]`);
      case 'number': {
        const bit = (expr.value >> BigInt(bitIndex)) & 1n;
        return this.createLogicGate(ctx, bit === 0n ? GateType.CONST0 : GateType.CONST1, []);
      }
      case 'index':
        if (expr.base.kind === 'identifier' && expr.index.kind === 'number') {
          const baseIdx = Number(expr.index.value);
          return this.getOrCreateWire(ctx, `${expr.base.name}[${baseIdx + bitIndex}]`);
        }
        return this.flattenExpression(ctx, expr);
      case 'range':
        if (expr.base.kind === 'identifier' &&
            expr.lsb.kind === 'number') {
          const lsb = Number(expr.lsb.value);
          return this.getOrCreateWire(ctx, `${expr.base.name}[${lsb + bitIndex}]`);
        }
        return this.flattenExpression(ctx, expr);
      case 'concat': {
        let offset = 0;
        for (let i = expr.elements.length - 1; i >= 0; i--) {
          const elem = expr.elements[i];
          if (elem === undefined) continue;
          const elemWidth = this.inferExpressionWidth(elem);
          if (bitIndex < offset + elemWidth) {
            return this.getExpressionBit(ctx, elem, bitIndex - offset);
          }
          offset += elemWidth;
        }
        return this.createLogicGate(ctx, GateType.CONST0, []);
      }
      case 'binary':
      case 'ternary':
        return this.flattenExpression(ctx, expr);
      default:
        return this.flattenExpression(ctx, expr);
    }
  }

  private inferExpressionWidth(expr: ExpressionNode): number {
    switch (expr.kind) {
      case 'identifier': return 64;
      case 'number': return 64;
      case 'index': return 1;
      case 'range':
        if (expr.msb.kind === 'number' && expr.lsb.kind === 'number') {
          return Number(expr.msb.value) - Number(expr.lsb.value) + 1;
        }
        return 64;
      case 'concat':
        return expr.elements.reduce((sum, elem) => sum + this.inferExpressionWidth(elem), 0);
      case 'binary':
        return Math.max(this.inferExpressionWidth(expr.left), this.inferExpressionWidth(expr.right));
      case 'unary':
        return this.inferExpressionWidth(expr.operand);
      case 'ternary':
        return Math.max(this.inferExpressionWidth(expr.trueExpr), this.inferExpressionWidth(expr.falseExpr));
      default:
        return 64;
    }
  }

  private tryEvaluateConstant(expr: ExpressionNode): number | null {
    if (expr.kind === 'number') {
      return Number(expr.value);
    }
    if (expr.kind === 'binary') {
      const left = this.tryEvaluateConstant(expr.left);
      const right = this.tryEvaluateConstant(expr.right);
      if (left !== null && right !== null) {
        switch (expr.op) {
          case '+': return left + right;
          case '-': return left - right;
          case '*': return left * right;
          case '/': return right !== 0 ? Math.floor(left / right) : null;
          case '%': return right !== 0 ? left % right : null;
          case '<<': return left << right;
          case '>>': return left >> right;
          default: return null;
        }
      }
    }
    if (expr.kind === 'unary' && expr.op === '-') {
      const operand = this.tryEvaluateConstant(expr.operand);
      return operand !== null ? -operand : null;
    }
    return null;
  }

  private synthesizeAdder(ctx: CompactFlatteningContext, left: ExpressionNode, right: ExpressionNode, width: number): number {
    const resultBits: number[] = [];
    let carryId: number = -1;

    for (let i = 0; i < width; i++) {
      const aId = this.getExpressionBit(ctx, left, i);
      const bId = this.getExpressionBit(ctx, right, i);

      let sumId: number;
      let carryOut: number;

      const xorAbId = this.createLogicGate(ctx, GateType.XOR, [aId, bId]);

      if (carryId < 0) {
        sumId = xorAbId;
        carryOut = this.createLogicGate(ctx, GateType.AND, [aId, bId]);
      } else {
        sumId = this.createLogicGate(ctx, GateType.XOR, [xorAbId, carryId]);
        const andAbId = this.createLogicGate(ctx, GateType.AND, [aId, bId]);
        const andCinXorId = this.createLogicGate(ctx, GateType.AND, [carryId, xorAbId]);
        carryOut = this.createLogicGate(ctx, GateType.OR, [andAbId, andCinXorId]);
      }

      resultBits.push(sumId);
      carryId = carryOut;
    }

    const result = resultBits[0];
    if (result === undefined) {
      throw new Error('Adder result is undefined');
    }
    return result;
  }

  private synthesizeSubtractor(ctx: CompactFlatteningContext, left: ExpressionNode, right: ExpressionNode, width: number): number {
    const resultBits: number[] = [];
    let borrowId: number = -1;

    for (let i = 0; i < width; i++) {
      const aId = this.getExpressionBit(ctx, left, i);
      const bId = this.getExpressionBit(ctx, right, i);

      let diffId: number;
      let borrowOut: number;

      const xorAbId = this.createLogicGate(ctx, GateType.XOR, [aId, bId]);

      if (borrowId < 0) {
        diffId = xorAbId;
        const notAId = this.createLogicGate(ctx, GateType.NOT, [aId]);
        borrowOut = this.createLogicGate(ctx, GateType.AND, [notAId, bId]);
      } else {
        diffId = this.createLogicGate(ctx, GateType.XOR, [xorAbId, borrowId]);
        const notAId = this.createLogicGate(ctx, GateType.NOT, [aId]);
        const andNotAbId = this.createLogicGate(ctx, GateType.AND, [notAId, bId]);
        const notXorAbId = this.createLogicGate(ctx, GateType.NOT, [xorAbId]);
        const andBorrowNotXorId = this.createLogicGate(ctx, GateType.AND, [borrowId, notXorAbId]);
        borrowOut = this.createLogicGate(ctx, GateType.OR, [andNotAbId, andBorrowNotXorId]);
      }

      resultBits.push(diffId);
      borrowId = borrowOut;
    }

    const result = resultBits[0];
    if (result === undefined) {
      throw new Error('Subtractor result is undefined');
    }
    return result;
  }

  private synthesizeMux(ctx: CompactFlatteningContext, expr: ExpressionNode & { kind: 'index' }): number {
    if (expr.base.kind !== 'identifier') {
      return this.flattenExpression(ctx, expr.base);
    }

    const baseWidth = 64;
    const resultId = this.createLogicGate(ctx, GateType.BUF, []);
    ctx.deferredInputs.set(resultId, this.getOrCreateWire(ctx, `${expr.base.name}[0]`));
    return resultId;
  }
}
