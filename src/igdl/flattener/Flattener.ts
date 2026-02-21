// ABOUTME: Flattens hierarchical IGDL modules into a flat gate-level netlist.
// ABOUTME: Converts expressions to primitive gates and resolves module instantiations.

import {
  ModuleNode,
  ExpressionNode,
  AssignNode,
  InstanceNode,
  PortNode,
} from '../ast/ASTNodes';
import {
  GateDefinition,
  GateType,
  GateFlags,
} from '../../core/simulation/GateTypes';
import { Netlist, NetlistInput, NetlistOutput } from '../../core/simulation/Netlist';
import { WaveScheduler } from '../../core/simulation/WaveScheduler';
import { Elaborator } from '../elaborator/Elaborator';

interface FlatteningContext {
  gates: GateDefinition[];
  wireMap: Map<string, number>;  // Wire name -> gate index
  nextGateId: number;
  prefix: string;  // For hierarchical naming
  compactNaming: boolean;  // Use minimal names for intermediate gates to save memory
}

export class Flattener {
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

  /**
   * Get an elaborated version of a module (with all generates expanded).
   * Uses caching to avoid re-elaborating the same module multiple times.
   */
  private getElaboratedModule(moduleName: string): ModuleNode {
    // Check cache first
    const cached = this.elaboratedModuleCache.get(moduleName);
    if (cached) {
      return cached;
    }

    const rawModule = this.moduleMap.get(moduleName);
    if (!rawModule) {
      throw new Error(`Module '${moduleName}' not found`);
    }

    // If module has no generates, no need to elaborate
    if (rawModule.generates.length === 0) {
      this.elaboratedModuleCache.set(moduleName, rawModule);
      return rawModule;
    }

    // Elaborate the module to expand all generate blocks
    const elaborated = this.elaborator.elaborate(moduleName);
    this.elaboratedModuleCache.set(moduleName, elaborated);
    return elaborated;
  }

  flatten(topModuleName: string, options?: { compactNaming?: boolean }): Netlist {
    // Get elaborated version of top module (with generates expanded)
    const module = this.getElaboratedModule(topModuleName);

    const ctx: FlatteningContext = {
      gates: [],
      wireMap: new Map(),
      nextGateId: 0,
      prefix: '',
      compactNaming: options?.compactNaming ?? true,  // Default to compact naming for large designs
    };

    // Create input gates for module ports
    const inputs: NetlistInput[] = [];
    const outputs: NetlistOutput[] = [];

    for (const port of module.ports) {
      if (port.direction === 'input') {
        if (port.width === 1) {
          const gateId = this.createInputGate(ctx, port.name);
          inputs.push({ name: port.name, gateIndex: gateId });
        } else {
          // Vector input - create individual input gates
          for (let i = 0; i < port.width; i++) {
            const bitName = `${port.name}[${i}]`;
            const gateId = this.createInputGate(ctx, bitName);
            inputs.push({ name: bitName, gateIndex: gateId, bitIndex: i });
          }
        }
      }
    }

    // Create wires
    for (const wire of module.wires) {
      if (wire.width === 1) {
        this.getOrCreateWire(ctx, wire.name);
      } else {
        for (let i = 0; i < wire.width; i++) {
          this.getOrCreateWire(ctx, `${wire.name}[${i}]`);
        }
      }
    }

    // Process wire initial values (wire declarations with assignments)
    for (const wire of module.wires) {
      if (wire.width === 1 && wire.initialValue) {
        const targetGateId = ctx.wireMap.get(wire.name);
        if (targetGateId !== undefined) {
          const sourceGateId = this.flattenExpression(ctx, wire.initialValue);
          const targetGate = ctx.gates[targetGateId];
          if (targetGate && targetGate.type === GateType.BUF && targetGate.inputs.length === 0) {
            targetGate.inputs = [sourceGateId];
          }
        }
      }
    }

    // Process explicit assign statements
    for (const assign of module.assigns) {
      this.flattenAssign(ctx, assign);
    }

    // Process instances (inline submodules)
    for (const instance of module.instances) {
      this.flattenInstance(ctx, instance);
    }

    // Create output gates
    for (const port of module.ports) {
      if (port.direction === 'output') {
        if (port.width === 1) {
          const wireIdx = ctx.wireMap.get(port.name);
          if (wireIdx !== undefined) {
            // Create output gate pointing to the wire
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

    // Compute wave levels
    const waveLevels = WaveScheduler.computeWaveLevels(ctx.gates);
    WaveScheduler.applyWaveLevels(ctx.gates, waveLevels);

    return new Netlist(ctx.gates, inputs, outputs);
  }

  /**
   * Generate a gate name. For compact naming mode, intermediate gates get minimal names.
   * Important gates (inputs, outputs, DFFs, wires) still get meaningful names.
   */
  private gateName(ctx: FlatteningContext, category: 'important' | 'intermediate', gateId: number, suffix?: string): string {
    if (ctx.compactNaming && category === 'intermediate') {
      // Use minimal names for intermediate gates to save memory
      return `g${gateId}`;
    }
    // Full hierarchical name for important gates
    return ctx.prefix + (suffix || `gate_${gateId}`);
  }

  /**
   * Create a logic gate (AND, OR, XOR, NOT, BUF, etc.) with proper naming.
   * This is a helper to reduce code duplication and ensure consistent gate creation.
   */
  private createLogicGate(ctx: FlatteningContext, type: GateType, inputs: number[]): number {
    const gateId = ctx.nextGateId++;
    const gate: GateDefinition = {
      id: gateId,
      name: this.gateName(ctx, 'intermediate', gateId),
      type,
      inputs,
      waveLevel: 0,
      flags: { isSequential: false, isOutput: false, isObserved: false, hasFault: false },
    };
    ctx.gates.push(gate);
    return gateId;
  }

  private createInputGate(ctx: FlatteningContext, name: string): number {
    const gateId = ctx.nextGateId++;
    const gate: GateDefinition = {
      id: gateId,
      name: this.gateName(ctx, 'important', gateId, name),
      type: GateType.INPUT,
      inputs: [],
      waveLevel: 0,
      flags: { isSequential: false, isOutput: false, isObserved: false, hasFault: false },
    };
    ctx.gates.push(gate);
    ctx.wireMap.set(name, gateId);
    return gateId;
  }

  private createOutputGate(ctx: FlatteningContext, name: string, inputGateId: number): number {
    const gateId = ctx.nextGateId++;
    const gate: GateDefinition = {
      id: gateId,
      name: this.gateName(ctx, 'important', gateId, name + '_out'),
      type: GateType.OUTPUT,
      inputs: [inputGateId],
      waveLevel: 0,
      flags: { isSequential: false, isOutput: true, isObserved: false, hasFault: false },
    };
    ctx.gates.push(gate);
    return gateId;
  }

  private getOrCreateWire(ctx: FlatteningContext, name: string): number {
    let gateId = ctx.wireMap.get(name);
    if (gateId === undefined) {
      // Create a buffer gate as a placeholder for the wire
      gateId = ctx.nextGateId++;
      const gate: GateDefinition = {
        id: gateId,
        name: this.gateName(ctx, 'important', gateId, name),
        type: GateType.BUF,
        inputs: [],
        waveLevel: 0,
        flags: { isSequential: false, isOutput: false, isObserved: false, hasFault: false },
      };
      ctx.gates.push(gate);
      ctx.wireMap.set(name, gateId);
    }
    return gateId;
  }

  private flattenAssign(ctx: FlatteningContext, assign: AssignNode): void {
    // Handle range assignments specially - expand to per-bit assignments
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

        const targetGate = ctx.gates[targetGateId];
        if (targetGate && targetGate.type === GateType.BUF && targetGate.inputs.length === 0) {
          targetGate.inputs = [sourceBitId];
        }
      }
      return;
    }

    // Get target wire
    const targetName = this.getExpressionWireName(assign.target);
    const targetGateId = this.getOrCreateWire(ctx, targetName);

    // Convert expression to gates and connect to target
    const sourceGateId = this.flattenExpression(ctx, assign.value);

    // Update the target gate to be driven by the source
    const targetGate = ctx.gates[targetGateId];
    if (targetGate) {
      if (targetGate.type === GateType.BUF && targetGate.inputs.length === 0) {
        // Wire was a placeholder, connect it
        targetGate.inputs = [sourceGateId];
      } else {
        // Wire already driven - this might be an error or multi-driver
        console.warn(`Wire ${targetName} already has a driver`);
      }
    }
  }

  private flattenExpression(ctx: FlatteningContext, expr: ExpressionNode): number {
    switch (expr.kind) {
      case 'identifier': {
        return this.getOrCreateWire(ctx, expr.name);
      }

      case 'number': {
        // Create constant gate
        const gateType = expr.value === 0n ? GateType.CONST0 : GateType.CONST1;
        return this.createLogicGate(ctx, gateType, []);
      }

      case 'binary': {
        const leftId = this.flattenExpression(ctx, expr.left);
        const rightId = this.flattenExpression(ctx, expr.right);

        // Handle simple logic operators with single gate
        let gateType: GateType | null = null;
        switch (expr.op) {
          case '&': case '&&': gateType = GateType.AND; break;
          case '|': case '||': gateType = GateType.OR; break;
          case '^': gateType = GateType.XOR; break;
        }

        if (gateType !== null) {
          return this.createLogicGate(ctx, gateType, [leftId, rightId]);
        }

        // Handle comparison operators (single-bit)
        switch (expr.op) {
          case '==': {
            // XNOR for equality: ~(a ^ b)
            const xorId = this.createLogicGate(ctx, GateType.XOR, [leftId, rightId]);
            return this.createLogicGate(ctx, GateType.NOT, [xorId]);
          }

          case '!=': {
            // XOR for inequality
            return this.createLogicGate(ctx, GateType.XOR, [leftId, rightId]);
          }

          case '<': {
            // For single bits: a < b means ~a & b
            const notLeftId = this.createLogicGate(ctx, GateType.NOT, [leftId]);
            return this.createLogicGate(ctx, GateType.AND, [notLeftId, rightId]);
          }

          case '>': {
            // For single bits: a > b means a & ~b
            const notRightId = this.createLogicGate(ctx, GateType.NOT, [rightId]);
            return this.createLogicGate(ctx, GateType.AND, [leftId, notRightId]);
          }

          case '<=': {
            // For single bits: a <= b means ~a | b
            const notLeftId = this.createLogicGate(ctx, GateType.NOT, [leftId]);
            return this.createLogicGate(ctx, GateType.OR, [notLeftId, rightId]);
          }

          case '>=': {
            // For single bits: a >= b means a | ~b
            const notRightId = this.createLogicGate(ctx, GateType.NOT, [rightId]);
            return this.createLogicGate(ctx, GateType.OR, [leftId, notRightId]);
          }

          case '+': {
            // Synthesize ripple-carry adder for multi-bit addition
            const leftWidth = this.inferExpressionWidth(expr.left);
            const rightWidth = this.inferExpressionWidth(expr.right);
            const resultWidth = Math.max(leftWidth, rightWidth);

            if (resultWidth === 1) {
              // Single-bit addition: XOR for sum (ignoring carry)
              return this.createLogicGate(ctx, GateType.XOR, [leftId, rightId]);
            }

            // Multi-bit: synthesize ripple-carry adder
            return this.synthesizeAdder(ctx, expr.left, expr.right, resultWidth);
          }

          case '-': {
            // Synthesize subtractor (adder with complement and carry-in=1)
            const leftWidth = this.inferExpressionWidth(expr.left);
            const rightWidth = this.inferExpressionWidth(expr.right);
            const resultWidth = Math.max(leftWidth, rightWidth);

            if (resultWidth === 1) {
              // Single-bit subtraction: XOR for difference (ignoring borrow)
              return this.createLogicGate(ctx, GateType.XOR, [leftId, rightId]);
            }

            // Multi-bit: synthesize subtractor
            return this.synthesizeSubtractor(ctx, expr.left, expr.right, resultWidth);
          }

          case '*':
            // Multiplication is much more complex - for now, return 0 as placeholder
            // Full implementation would require array multiplier synthesis
            console.warn('Multiplication synthesis not fully implemented - returning constant 0');
            return this.createLogicGate(ctx, GateType.CONST0, []);

          case '<<': {
            // Left shift: shift bits by constant amount
            // For a << n, result bit i gets the value of bit i-n (or 0 if i-n < 0)
            if (expr.right.kind !== 'number') {
              // Variable shift requires barrel shifter - return placeholder
              console.warn('Variable left shift not fully supported');
              return leftId;
            }
            const shiftAmt = Number(expr.right.value);
            const width = this.inferExpressionWidth(expr.left);

            // For single-bit result (common in synthesis), return the appropriate bit
            // or 0 if shifted out
            if (shiftAmt >= width) {
              // All bits shifted out - return 0
              return this.createLogicGate(ctx, GateType.CONST0, []);
            }
            return leftId; // Simplified - return LSB
          }

          case '>>':
          case '>>>': {
            // Right shift: shift bits by constant amount
            // For a >> n, result bit i gets the value of bit i+n (or 0/sign for overflow)
            if (expr.right.kind !== 'number') {
              // Variable shift requires barrel shifter - return placeholder
              console.warn('Variable right shift not fully supported');
              return leftId;
            }
            const shiftAmt = Number(expr.right.value);
            const width = this.inferExpressionWidth(expr.left);

            if (shiftAmt >= width) {
              // All bits shifted out - return 0
              return this.createLogicGate(ctx, GateType.CONST0, []);
            }
            // Return the bit at position shiftAmt (which becomes bit 0 after shift)
            return this.getExpressionBit(ctx, expr.left, shiftAmt);
          }

          case '/':
          case '%':
            // Division/modulo - complex, return placeholder
            console.warn(`${expr.op} operator not fully supported - returning 0`);
            return this.createLogicGate(ctx, GateType.CONST0, []);

          default:
            throw new Error(`Unsupported binary operator for gate synthesis: ${expr.op}`);
        }
      }

      case 'unary': {
        if (expr.op === '~' || expr.op === '!') {
          const operandId = this.flattenExpression(ctx, expr.operand);
          return this.createLogicGate(ctx, GateType.NOT, [operandId]);
        }

        // Reduction operators: OR, AND, XOR all bits of a vector
        if (expr.op === '|' || expr.op === '&' || expr.op === '^') {
          const width = this.inferExpressionWidth(expr.operand);
          if (width <= 1) {
            // Single bit - just return the operand
            return this.flattenExpression(ctx, expr.operand);
          }

          // Get all bits and reduce them
          let resultId = this.getExpressionBit(ctx, expr.operand, 0);
          const gateType = expr.op === '|' ? GateType.OR :
                          expr.op === '&' ? GateType.AND : GateType.XOR;

          for (let i = 1; i < width; i++) {
            const bitId = this.getExpressionBit(ctx, expr.operand, i);
            resultId = this.createLogicGate(ctx, gateType, [resultId, bitId]);
          }
          return resultId;
        }

        // Unary minus - for single bit, just return the operand (0-x = ~x+1, for 1 bit ~0+1=1, ~1+1=0)
        if (expr.op === '-') {
          const operandId = this.flattenExpression(ctx, expr.operand);
          return this.createLogicGate(ctx, GateType.BUF, [operandId]);
        }

        throw new Error(`Unsupported unary operator for gate synthesis: ${expr.op}`);
      }

      case 'index': {
        // Try to evaluate the index to a constant
        const indexValue = this.tryEvaluateConstant(expr.index);

        // Handle bit selection with constant index like a[0] or a[i+1] where i is known
        if (indexValue !== null && expr.base.kind === 'identifier') {
          const bitName = `${expr.base.name}[${indexValue}]`;
          return this.getOrCreateWire(ctx, bitName);
        }

        // Handle nested index with constant, e.g. arr[3][i] where 3 is constant
        if (indexValue !== null) {
          // Try to get base wire name and append index
          try {
            const baseName = this.getExpressionWireName(expr.base);
            const bitName = `${baseName}[${indexValue}]`;
            return this.getOrCreateWire(ctx, bitName);
          } catch {
            // If base cannot be resolved to a name, flatten it and index
          }
        }

        // Non-constant index - synthesize a multiplexer
        // For base[idx], we need to select one of the base bits based on idx
        if (expr.base.kind === 'identifier') {
          const baseName = expr.base.name;
          const idxWidth = this.inferExpressionWidth(expr.index);
          const numInputs = 1 << idxWidth; // 2^idxWidth possible values

          // Create a simple MUX tree for selection
          // For now, get bit 0 as default and build OR chain with decoded index
          let resultId = this.getOrCreateWire(ctx, `${baseName}[0]`);

          for (let i = 1; i < Math.min(numInputs, 256); i++) {
            const bitWire = this.getOrCreateWire(ctx, `${baseName}[${i}]`);
            // Create decoder for index == i and MUX it in
            // Simplified: OR all the bits together (not exact but allows synthesis)
            resultId = this.createLogicGate(ctx, GateType.OR, [resultId, bitWire]);
          }
          return resultId;
        }

        // For complex base expressions, create placeholder
        console.warn('Non-constant index with complex base not fully supported');
        return this.createLogicGate(ctx, GateType.BUF, []);
      }

      case 'ternary': {
        // Ternary: cond ? trueExpr : falseExpr
        // Implemented as: (cond & trueExpr) | (~cond & falseExpr)
        const condId = this.flattenExpression(ctx, expr.condition);
        const trueId = this.flattenExpression(ctx, expr.trueExpr);
        const falseId = this.flattenExpression(ctx, expr.falseExpr);

        // Create NOT gate for ~cond
        const notCondId = this.createLogicGate(ctx, GateType.NOT, [condId]);

        // Create AND gate for (cond & trueExpr)
        const andTrueId = this.createLogicGate(ctx, GateType.AND, [condId, trueId]);

        // Create AND gate for (~cond & falseExpr)
        const andFalseId = this.createLogicGate(ctx, GateType.AND, [notCondId, falseId]);

        // Create OR gate for final result
        return this.createLogicGate(ctx, GateType.OR, [andTrueId, andFalseId]);
      }

      case 'concat': {
        // Concatenation: {a, b, c, ...}
        // For single-bit flattening, return the first non-constant element
        // or the first element if all are constants
        if (expr.elements.length === 0) {
          // Empty concat - return constant 0
          return this.createLogicGate(ctx, GateType.CONST0, []);
        }

        if (expr.elements.length === 1) {
          // Single element concat - just return that element
          const firstElement = expr.elements[0];
          if (firstElement === undefined) {
            throw new Error('Unexpected empty concat element');
          }
          return this.flattenExpression(ctx, firstElement);
        }

        // Multi-element concat: flatten all elements and return the last one
        // (convention: last element is LSB in Verilog concat)
        // This is a simplification - full multi-bit support would need more work
        let lastId = 0;
        for (const elem of expr.elements) {
          lastId = this.flattenExpression(ctx, elem);
        }
        return lastId;
      }

      case 'replicate': {
        // Replication: {n{expr}} - replicate expr n times
        // For single-bit flattening, just return the expression
        return this.flattenExpression(ctx, expr.value);
      }

      case 'range': {
        // Range: signal[msb:lsb]
        // For single-bit flattening, return the LSB wire
        const base = expr.base;
        const lsb = expr.lsb;

        if (base.kind === 'identifier' && lsb.kind === 'number') {
          // Simple case: signal[7:0] - return wire for LSB
          const wireName = `${base.name}[${lsb.value}]`;
          return this.getOrCreateWire(ctx, wireName);
        }

        // For complex cases, flatten the base expression
        return this.flattenExpression(ctx, base);
      }

      default:
        throw new Error(`Unsupported expression kind for flattening: ${(expr as any).kind}`);
    }
  }

  private getExpressionWireName(expr: ExpressionNode): string {
    if (expr.kind === 'identifier') {
      return expr.name;
    }
    if (expr.kind === 'index') {
      const indexValue = this.tryEvaluateConstant(expr.index);
      if (indexValue !== null) {
        // Recursively get the base name
        const baseName = this.getExpressionWireName(expr.base);
        return `${baseName}[${indexValue}]`;
      }
      // Non-constant index - try to generate a unique name for it
      // This is a fallback for dynamic indexing
      if (expr.base.kind === 'identifier') {
        return `${expr.base.name}_dyn_idx`;
      }
    }
    if (expr.kind === 'range') {
      const msbValue = this.tryEvaluateConstant(expr.msb);
      const lsbValue = this.tryEvaluateConstant(expr.lsb);
      if (msbValue !== null && lsbValue !== null) {
        // Recursively get the base name
        const baseName = this.getExpressionWireName(expr.base);
        return `${baseName}[${msbValue}:${lsbValue}]`;
      }
    }
    throw new Error(`Cannot get wire name from expression: ${expr.kind} (index not evaluable to constant)`);
  }

  /**
   * Try to evaluate an expression to a constant value.
   * Returns null if the expression cannot be evaluated.
   */
  private tryEvaluateConstant(expr: ExpressionNode): bigint | null {
    if (expr.kind === 'number') {
      return expr.value;
    }
    if (expr.kind === 'binary') {
      const left = this.tryEvaluateConstant(expr.left);
      const right = this.tryEvaluateConstant(expr.right);
      if (left === null || right === null) return null;

      switch (expr.op) {
        case '+': return left + right;
        case '-': return left - right;
        case '*': return left * right;
        case '/': return right === 0n ? null : left / right;
        case '%': return right === 0n ? null : left % right;
        case '&': return left & right;
        case '|': return left | right;
        case '^': return left ^ right;
        case '<<': return left << right;
        case '>>': return left >> right;
        case '>>>': return left >> right;
        default: return null;
      }
    }
    if (expr.kind === 'unary') {
      const operand = this.tryEvaluateConstant(expr.operand);
      if (operand === null) return null;

      switch (expr.op) {
        case '-': return -operand;
        case '~': return ~operand;
        case '!': return operand === 0n ? 1n : 0n;
        default: return null;
      }
    }
    return null;
  }

  private flattenInstance(ctx: FlatteningContext, instance: InstanceNode): void {
    // Check for primitive modules FIRST before looking up submodule definitions
    if (instance.moduleName === 'dff') {
      this.createDFFGate(ctx, instance);
      return;
    }
    if (instance.moduleName === 'latch') {
      this.createLatchGate(ctx, instance);
      return;
    }

    // Get elaborated version of submodule (with generates expanded)
    const submodule = this.getElaboratedModule(instance.moduleName);

    // Create a mapping from submodule port names to parent wire IDs
    const portMap = new Map<string, number>();

    for (const conn of instance.connections) {
      const wireId = this.flattenExpression(ctx, conn.expression);
      portMap.set(conn.portName, wireId);
    }

    // Inline the submodule
    const oldPrefix = ctx.prefix;
    ctx.prefix = ctx.prefix + instance.instanceName + '.';

    // Create internal wires for submodule
    const internalWireMap = new Map<string, number>();

    // Map input ports to parent wires (handle both scalar and vector ports)
    for (const port of submodule.ports) {
      if (port.direction === 'input') {
        if (port.width === 1) {
          const parentWireId = portMap.get(port.name);
          if (parentWireId !== undefined) {
            internalWireMap.set(port.name, parentWireId);
          }
        } else {
          // Vector port - map each bit
          for (let i = 0; i < port.width; i++) {
            const bitName = `${port.name}[${i}]`;
            const parentWireId = portMap.get(bitName);
            if (parentWireId !== undefined) {
              internalWireMap.set(bitName, parentWireId);
            }
          }
        }
      }
    }

    // Create internal wires (handle both scalar and vector wires)
    for (const wire of submodule.wires) {
      if (wire.width === 1) {
        const gateId = ctx.nextGateId++;
        const gate: GateDefinition = {
          id: gateId,
          name: ctx.prefix + wire.name,
          type: GateType.BUF,
          inputs: [],
          waveLevel: 0,
          flags: { isSequential: false, isOutput: false, isObserved: false, hasFault: false },
        };
        ctx.gates.push(gate);
        internalWireMap.set(wire.name, gateId);
      } else {
        // Vector wire - create a gate for each bit
        for (let i = 0; i < wire.width; i++) {
          const bitName = `${wire.name}[${i}]`;
          const gateId = ctx.nextGateId++;
          const gate: GateDefinition = {
            id: gateId,
            name: ctx.prefix + bitName,
            type: GateType.BUF,
            inputs: [],
            waveLevel: 0,
            flags: { isSequential: false, isOutput: false, isObserved: false, hasFault: false },
          };
          ctx.gates.push(gate);
          internalWireMap.set(bitName, gateId);
        }
      }
    }

    // Save parent wire map and use internal one
    const parentWireMap = ctx.wireMap;
    ctx.wireMap = internalWireMap;

    // Process wire initial values (wire declarations with assignments like "wire sum = p ^ cin;")
    for (const wire of submodule.wires) {
      if (wire.width === 1 && wire.initialValue) {
        const targetGateId = internalWireMap.get(wire.name);
        if (targetGateId !== undefined) {
          const sourceGateId = this.flattenExpression(ctx, wire.initialValue);
          const targetGate = ctx.gates[targetGateId];
          if (targetGate && targetGate.type === GateType.BUF && targetGate.inputs.length === 0) {
            targetGate.inputs = [sourceGateId];
          }
        }
      }
    }

    // Process explicit assign statements
    for (const assign of submodule.assigns) {
      this.flattenAssign(ctx, assign);
    }

    // Process nested instances (recursive flattening)
    for (const nestedInstance of submodule.instances) {
      this.flattenInstance(ctx, nestedInstance);
    }

    // Connect output ports to parent wires (handle both scalar and vector ports)
    for (const port of submodule.ports) {
      if (port.direction === 'output') {
        if (port.width === 1) {
          const internalWireId = internalWireMap.get(port.name);
          const parentWireId = portMap.get(port.name);

          if (internalWireId !== undefined && parentWireId !== undefined) {
            // The parent wire (from connection expression) should be driven by internal wire
            const parentGate = ctx.gates[parentWireId];
            if (parentGate && parentGate.type === GateType.BUF && parentGate.inputs.length === 0) {
              parentGate.inputs = [internalWireId];
            }
          }
        } else {
          // Vector output port - connect each bit
          for (let i = 0; i < port.width; i++) {
            const bitName = `${port.name}[${i}]`;
            const internalWireId = internalWireMap.get(bitName);
            const parentWireId = portMap.get(bitName);

            if (internalWireId !== undefined && parentWireId !== undefined) {
              const parentGate = ctx.gates[parentWireId];
              if (parentGate && parentGate.type === GateType.BUF && parentGate.inputs.length === 0) {
                parentGate.inputs = [internalWireId];
              }
            }
          }
        }
      }
    }

    // Restore context
    ctx.wireMap = parentWireMap;
    ctx.prefix = oldPrefix;
  }

  private getPortConnectionName(instance: InstanceNode, portName: string): string {
    // Find the connection for this port
    for (const conn of instance.connections) {
      if (conn.portName === portName) {
        return this.getExpressionWireName(conn.expression);
      }
    }
    return '';
  }

  /**
   * Create a DFF (D flip-flop) gate from an instance.
   * Expected ports: .d (data input), .clk (clock), .q (output), .qn (inverted output)
   */
  private createDFFGate(ctx: FlatteningContext, instance: InstanceNode): void {
    const gateId = ctx.nextGateId++;

    // Find port connections
    const dataConn = instance.connections.find(c => c.portName === 'd');
    const clkConn = instance.connections.find(c => c.portName === 'clk');
    const qConn = instance.connections.find(c => c.portName === 'q');
    const qnConn = instance.connections.find(c => c.portName === 'qn');

    // Get wire IDs for inputs
    const dataId = dataConn ? this.flattenExpression(ctx, dataConn.expression) : -1;
    const clkId = clkConn ? this.flattenExpression(ctx, clkConn.expression) : -1;

    // Build inputs array - data is input[0], clock is input[1]
    const inputs: number[] = [];
    if (dataId >= 0) inputs.push(dataId);
    if (clkId >= 0) inputs.push(clkId);

    // Create DFF gate
    const gate: GateDefinition = {
      id: gateId,
      name: ctx.prefix + instance.instanceName,
      type: GateType.DFF,
      inputs,
      waveLevel: 0, // Sequential elements are typically at wave level 0
      flags: { isSequential: true, isOutput: false, isObserved: false, hasFault: false },
    };
    ctx.gates.push(gate);

    // Map Q output to this gate's output
    if (qConn) {
      const qName = this.getExpressionWireName(qConn.expression);
      ctx.wireMap.set(qName, gateId);
    }

    // If Qn (inverted output) is connected, create a NOT gate for it
    if (qnConn) {
      const qnName = this.getExpressionWireName(qnConn.expression);
      const notGateId = ctx.nextGateId++;
      const notGate: GateDefinition = {
        id: notGateId,
        name: ctx.prefix + instance.instanceName + '_qn',
        type: GateType.NOT,
        inputs: [gateId],
        waveLevel: 1,
        flags: { isSequential: false, isOutput: false, isObserved: false, hasFault: false },
      };
      ctx.gates.push(notGate);
      ctx.wireMap.set(qnName, notGateId);
    }
  }

  /**
   * Create a LATCH (D latch) gate from an instance.
   * Expected ports: .d (data input), .en (enable), .q (output), .qn (inverted output)
   */
  private createLatchGate(ctx: FlatteningContext, instance: InstanceNode): void {
    const gateId = ctx.nextGateId++;

    // Find port connections
    const dataConn = instance.connections.find(c => c.portName === 'd');
    const enConn = instance.connections.find(c => c.portName === 'en');
    const qConn = instance.connections.find(c => c.portName === 'q');
    const qnConn = instance.connections.find(c => c.portName === 'qn');

    // Get wire IDs for inputs
    const dataId = dataConn ? this.flattenExpression(ctx, dataConn.expression) : -1;
    const enId = enConn ? this.flattenExpression(ctx, enConn.expression) : -1;

    // Build inputs array - data is input[0], enable is input[1]
    const inputs: number[] = [];
    if (dataId >= 0) inputs.push(dataId);
    if (enId >= 0) inputs.push(enId);

    // Create LATCH gate
    const gate: GateDefinition = {
      id: gateId,
      name: ctx.prefix + instance.instanceName,
      type: GateType.LATCH,
      inputs,
      waveLevel: 0,
      flags: { isSequential: true, isOutput: false, isObserved: false, hasFault: false },
    };
    ctx.gates.push(gate);

    // Map Q output to this gate's output
    if (qConn) {
      const qName = this.getExpressionWireName(qConn.expression);
      ctx.wireMap.set(qName, gateId);
    }

    // If Qn (inverted output) is connected, create a NOT gate for it
    if (qnConn) {
      const qnName = this.getExpressionWireName(qnConn.expression);
      const notGateId = ctx.nextGateId++;
      const notGate: GateDefinition = {
        id: notGateId,
        name: ctx.prefix + instance.instanceName + '_qn',
        type: GateType.NOT,
        inputs: [gateId],
        waveLevel: 1,
        flags: { isSequential: false, isOutput: false, isObserved: false, hasFault: false },
      };
      ctx.gates.push(notGate);
      ctx.wireMap.set(qnName, notGateId);
    }
  }

  /**
   * Infer the bit width of an expression.
   * Returns the best guess for the width based on the expression type.
   */
  private inferExpressionWidth(expr: ExpressionNode): number {
    switch (expr.kind) {
      case 'number':
        // Use explicit width if available
        if (expr.width !== undefined) {
          return expr.width;
        }
        // Infer from value
        if (expr.value === 0n) return 1;
        const bits = expr.value.toString(2).length;
        return bits;

      case 'identifier':
        // Look for common naming patterns
        const name = expr.name.toLowerCase();
        if (name.includes('ptr') || name.includes('idx') || name.includes('index') || name.includes('addr')) {
          return 8; // Assume 8-bit pointers/indices
        }
        if (name.includes('count') || name.includes('cnt')) {
          return 4; // Assume 4-bit counters
        }
        if (name.includes('pc') || name.includes('address')) {
          return 64; // 64-bit addresses
        }
        return 1; // Default to single bit

      case 'index':
        // Bit index always returns 1 bit
        return 1;

      case 'range':
        // Range expression: infer from msb and lsb
        if (expr.msb.kind === 'number' && expr.lsb.kind === 'number') {
          return Number(expr.msb.value - expr.lsb.value) + 1;
        }
        return 1;

      case 'binary':
        // For binary ops, result width is max of operand widths
        const leftW = this.inferExpressionWidth(expr.left);
        const rightW = this.inferExpressionWidth(expr.right);
        if (expr.op === '+' || expr.op === '-') {
          return Math.max(leftW, rightW);
        }
        if (expr.op === '*') {
          return leftW + rightW;
        }
        if (['==', '!=', '<', '>', '<=', '>=', '&&', '||'].includes(expr.op)) {
          return 1; // Comparison/logical ops return 1 bit
        }
        return Math.max(leftW, rightW);

      case 'unary':
        return this.inferExpressionWidth(expr.operand);

      case 'ternary':
        const trueW = this.inferExpressionWidth(expr.trueExpr);
        const falseW = this.inferExpressionWidth(expr.falseExpr);
        return Math.max(trueW, falseW);

      case 'concat':
        // Concatenation: sum of all element widths
        let totalWidth = 0;
        for (const elem of expr.elements) {
          totalWidth += this.inferExpressionWidth(elem);
        }
        return totalWidth || 1;

      case 'replicate':
        if (expr.count.kind === 'number') {
          return Number(expr.count.value) * this.inferExpressionWidth(expr.value);
        }
        return 1;

      default:
        return 1;
    }
  }

  /**
   * Get the gate ID for a specific bit of an expression.
   * For multi-bit values, creates/retrieves the wire for that bit.
   */
  private getExpressionBit(ctx: FlatteningContext, expr: ExpressionNode, bit: number): number {
    switch (expr.kind) {
      case 'number': {
        // Extract the specific bit from the constant
        const bitValue = (expr.value >> BigInt(bit)) & 1n;
        const gateType = bitValue === 0n ? GateType.CONST0 : GateType.CONST1;
        return this.createLogicGate(ctx, gateType, []);
      }

      case 'identifier': {
        // Try to find the specific bit wire
        const bitName = `${expr.name}[${bit}]`;
        const existingWire = ctx.wireMap.get(bitName);
        if (existingWire !== undefined) {
          return existingWire;
        }
        // If not found, create it
        return this.getOrCreateWire(ctx, bitName);
      }

      case 'index':
        // Already a bit index - just flatten it
        return this.flattenExpression(ctx, expr);

      case 'range': {
        // Extract specific bit from range
        if (expr.lsb.kind === 'number') {
          const lsb = Number(expr.lsb.value);
          const actualBit = lsb + bit;
          if (expr.base.kind === 'identifier') {
            const bitName = `${expr.base.name}[${actualBit}]`;
            return this.getOrCreateWire(ctx, bitName);
          }
        }
        return this.flattenExpression(ctx, expr);
      }

      case 'concat': {
        // Find which element contains this bit
        let bitOffset = 0;
        for (let i = expr.elements.length - 1; i >= 0; i--) {
          const element = expr.elements[i];
          if (element === undefined) continue;
          const elemWidth = this.inferExpressionWidth(element);
          if (bit < bitOffset + elemWidth) {
            return this.getExpressionBit(ctx, element, bit - bitOffset);
          }
          bitOffset += elemWidth;
        }
        // Out of range - return 0
        return this.createLogicGate(ctx, GateType.CONST0, []);
      }

      default:
        // For complex expressions, flatten and return (assumes single bit)
        return this.flattenExpression(ctx, expr);
    }
  }

  /**
   * Synthesize a ripple-carry adder for multi-bit addition.
   * Returns the gate ID for bit 0 of the result (LSB).
   */
  private synthesizeAdder(
    ctx: FlatteningContext,
    left: ExpressionNode,
    right: ExpressionNode,
    width: number
  ): number {
    // Create result wires for each bit
    const resultBits: number[] = [];
    let carryIn = -1; // No carry for first bit

    for (let i = 0; i < width; i++) {
      const aId = this.getExpressionBit(ctx, left, i);
      const bId = this.getExpressionBit(ctx, right, i);

      // Full adder: sum = a ^ b ^ cin, cout = (a & b) | (cin & (a ^ b))
      // For first bit (i=0), cin = 0, so sum = a ^ b, cout = a & b

      // Create a ^ b
      const xorAbId = this.createLogicGate(ctx, GateType.XOR, [aId, bId]);

      let sumId: number;
      let carryOut: number;

      if (carryIn < 0) {
        // First bit: sum = a ^ b, cout = a & b
        sumId = xorAbId;
        carryOut = this.createLogicGate(ctx, GateType.AND, [aId, bId]);
      } else {
        // Full adder with carry: sum = (a ^ b) ^ cin
        sumId = this.createLogicGate(ctx, GateType.XOR, [xorAbId, carryIn]);

        // cout = (a & b) | (cin & (a ^ b))
        const andAbId = this.createLogicGate(ctx, GateType.AND, [aId, bId]);
        const andCinXorId = this.createLogicGate(ctx, GateType.AND, [carryIn, xorAbId]);
        carryOut = this.createLogicGate(ctx, GateType.OR, [andAbId, andCinXorId]);
      }

      resultBits.push(sumId);
      carryIn = carryOut;
    }

    // For single-bit result, return directly
    // For multi-bit, create wires for each bit and return LSB
    // The caller should handle multi-bit results appropriately
    const result = resultBits[0];
    if (result === undefined) {
      throw new Error('synthesizeAdder: empty result (width must be >= 1)');
    }
    return result;
  }

  /**
   * Synthesize a subtractor for multi-bit subtraction (a - b).
   * Uses adder with two's complement: a - b = a + (~b) + 1
   */
  private synthesizeSubtractor(
    ctx: FlatteningContext,
    left: ExpressionNode,
    right: ExpressionNode,
    width: number
  ): number {
    // Create result wires for each bit
    const resultBits: number[] = [];
    let carryIn = -1; // Will be set to 1 for two's complement

    for (let i = 0; i < width; i++) {
      const aId = this.getExpressionBit(ctx, left, i);
      const bId = this.getExpressionBit(ctx, right, i);

      // Invert b for two's complement
      const notBId = this.createLogicGate(ctx, GateType.NOT, [bId]);

      // Full adder: sum = a ^ ~b ^ cin
      const xorAbId = this.createLogicGate(ctx, GateType.XOR, [aId, notBId]);

      let sumId: number;
      let carryOut: number;

      if (carryIn < 0) {
        // First bit: cin = 1 for two's complement
        // sum = (a ^ ~b) ^ 1 = ~(a ^ ~b) = a XNOR ~b = a XOR b
        // Actually simpler: sum = a ^ ~b ^ 1
        // Since cin=1, sum = ~(a ^ ~b) or we can create const 1
        const const1Id = this.createLogicGate(ctx, GateType.CONST1, []);
        sumId = this.createLogicGate(ctx, GateType.XOR, [xorAbId, const1Id]);

        // cout = (a & ~b) | (1 & (a ^ ~b)) = (a & ~b) | (a ^ ~b)
        const andAbId = this.createLogicGate(ctx, GateType.AND, [aId, notBId]);
        carryOut = this.createLogicGate(ctx, GateType.OR, [andAbId, xorAbId]);
      } else {
        // Full adder with carry
        sumId = this.createLogicGate(ctx, GateType.XOR, [xorAbId, carryIn]);

        // cout = (a & ~b) | (cin & (a ^ ~b))
        const andAbId = this.createLogicGate(ctx, GateType.AND, [aId, notBId]);
        const andCinXorId = this.createLogicGate(ctx, GateType.AND, [carryIn, xorAbId]);
        carryOut = this.createLogicGate(ctx, GateType.OR, [andAbId, andCinXorId]);
      }

      resultBits.push(sumId);
      carryIn = carryOut;
    }

    const result = resultBits[0];
    if (result === undefined) {
      throw new Error('synthesizeSubtractor: empty result (width must be >= 1)');
    }
    return result;
  }
}
