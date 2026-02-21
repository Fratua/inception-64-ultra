// ABOUTME: Elaborates IGDL AST by expanding generate blocks and for loops.
// ABOUTME: Converts parameterized descriptions into fully instantiated modules.

import {
  ModuleNode,
  AssignNode,
  InstanceNode,
  GenerateNode,
  ForLoopNode,
  ExpressionNode,
  WireNode,
  createAssign,
  createInstance,
  createWire,
  createIdentifier,
  createNumber,
} from '../ast/ASTNodes';

export interface ElaborationContext {
  variables: Map<string, bigint>;
  generatedWires: WireNode[];
  generatedAssigns: AssignNode[];
  generatedInstances: InstanceNode[];
}

export class Elaborator {
  private moduleMap: Map<string, ModuleNode>;

  constructor(modules: ModuleNode[]) {
    this.moduleMap = new Map();
    for (const module of modules) {
      this.moduleMap.set(module.name, module);
    }
  }

  elaborate(moduleName: string): ModuleNode {
    const module = this.moduleMap.get(moduleName);
    if (!module) {
      throw new Error(`Module '${moduleName}' not found`);
    }

    const ctx: ElaborationContext = {
      variables: new Map(),
      generatedWires: [],
      generatedAssigns: [],
      generatedInstances: [],
    };

    // Load module parameters into variables map for use in generate loops
    for (const param of module.parameters) {
      ctx.variables.set(param.name, param.value);
    }

    // Elaborate generate blocks
    for (const gen of module.generates) {
      this.elaborateGenerate(gen, ctx);
    }

    // Process inline wire assignments
    for (const wire of module.wires) {
      if (wire.initialValue) {
        const target = createIdentifier(wire.name);
        const value = this.substituteExpression(wire.initialValue, ctx.variables);
        ctx.generatedAssigns.push(createAssign(target, value));
      }
    }

    // Create elaborated module
    return {
      kind: 'module',
      name: module.name,
      parameters: module.parameters,
      ports: module.ports,
      wires: [...module.wires, ...ctx.generatedWires],
      assigns: [...module.assigns, ...ctx.generatedAssigns],
      instances: [...module.instances, ...ctx.generatedInstances],
      generates: [], // All generates have been expanded
    };
  }

  private elaborateGenerate(gen: GenerateNode, ctx: ElaborationContext): void {
    for (const item of gen.body) {
      this.elaborateGenerateItem(item, ctx);
    }
  }

  private elaborateGenerateItem(
    item: AssignNode | InstanceNode | ForLoopNode | GenerateNode | WireNode,
    ctx: ElaborationContext
  ): void {
    switch (item.kind) {
      case 'assign':
        ctx.generatedAssigns.push(this.substituteAssign(item, ctx.variables));
        break;
      case 'instance':
        ctx.generatedInstances.push(this.substituteInstance(item, ctx.variables));
        break;
      case 'for':
        this.elaborateForLoop(item, ctx);
        break;
      case 'generate':
        this.elaborateGenerate(item, ctx);
        break;
      case 'wire':
        // Wire declarations inside generate blocks - substitute variables in name and initial value
        ctx.generatedWires.push(this.substituteWire(item, ctx.variables));
        break;
    }
  }

  private elaborateForLoop(loop: ForLoopNode, ctx: ElaborationContext): void {
    const variable = loop.variable;
    let current = BigInt(loop.init);

    // Evaluate loop
    const maxIterations = 10000; // Safety limit
    let iterations = 0;

    while (iterations < maxIterations) {
      // Set loop variable
      ctx.variables.set(variable, current);

      // Check condition
      const condValue = this.evaluateExpression(loop.condition, ctx.variables);
      if (condValue === 0n) {
        break;
      }

      // Process loop body
      for (const item of loop.body) {
        this.elaborateGenerateItem(item, ctx);
      }

      // Evaluate increment
      const incrementValue = this.evaluateIncrementExpression(loop.increment, variable, ctx.variables);
      current = incrementValue;
      iterations++;
    }

    if (iterations >= maxIterations) {
      throw new Error(`For loop exceeded maximum iterations (${maxIterations})`);
    }

    // Remove loop variable from context
    ctx.variables.delete(variable);
  }

  private evaluateIncrementExpression(
    expr: ExpressionNode,
    variable: string,
    variables: Map<string, bigint>
  ): bigint {
    // Handle common patterns like i = i + 1
    if (expr.kind === 'binary' && expr.op === '+') {
      if (expr.left.kind === 'identifier' && expr.left.name === variable) {
        const rightValue = this.evaluateExpression(expr.right, variables);
        const currentValue = variables.get(variable) ?? 0n;
        return currentValue + rightValue;
      }
    }

    // General case - evaluate as assignment target
    return this.evaluateExpression(expr, variables);
  }

  private evaluateExpression(expr: ExpressionNode, variables: Map<string, bigint>): bigint {
    switch (expr.kind) {
      case 'number':
        return expr.value;

      case 'identifier': {
        const value = variables.get(expr.name);
        if (value !== undefined) {
          return value;
        }
        // If not in variables, it's a wire name - can't evaluate
        throw new Error(`Cannot evaluate identifier '${expr.name}' - not a loop variable`);
      }

      case 'binary': {
        const left = this.evaluateExpression(expr.left, variables);
        const right = this.evaluateExpression(expr.right, variables);

        switch (expr.op) {
          case '+': return left + right;
          case '-': return left - right;
          case '*': return left * right;
          case '/': return right === 0n ? 0n : left / right;
          case '%': return right === 0n ? 0n : left % right;
          case '<': return left < right ? 1n : 0n;
          case '>': return left > right ? 1n : 0n;
          case '<=': return left <= right ? 1n : 0n;
          case '>=': return left >= right ? 1n : 0n;
          case '==': return left === right ? 1n : 0n;
          case '!=': return left !== right ? 1n : 0n;
          case '&': return left & right;
          case '|': return left | right;
          case '^': return left ^ right;
          case '<<': return left << right;
          case '>>': return left >> right;
          case '>>>': return left >> right; // Arithmetic shift - same behavior for bigint
          case '&&': return (left !== 0n && right !== 0n) ? 1n : 0n;
          case '||': return (left !== 0n || right !== 0n) ? 1n : 0n;
        }
        // Should never reach here, but satisfies TypeScript
        throw new Error(`Unsupported binary operator: ${(expr as { op: string }).op}`);
      }

      case 'unary': {
        const operand = this.evaluateExpression(expr.operand, variables);
        switch (expr.op) {
          case '-': return -operand;
          case '~': return ~operand;
          case '!': return operand === 0n ? 1n : 0n;
          default:
            throw new Error(`Unsupported unary operator: ${expr.op}`);
        }
      }

      default:
        throw new Error(`Cannot evaluate expression of kind: ${expr.kind}`);
    }
  }

  private substituteExpression(
    expr: ExpressionNode,
    variables: Map<string, bigint>
  ): ExpressionNode {
    switch (expr.kind) {
      case 'number':
        return expr;

      case 'identifier': {
        const value = variables.get(expr.name);
        if (value !== undefined) {
          // Replace variable with its value
          return createNumber(value);
        }
        return expr;
      }

      case 'binary':
        return {
          kind: 'binary',
          op: expr.op,
          left: this.substituteExpression(expr.left, variables),
          right: this.substituteExpression(expr.right, variables),
        };

      case 'unary':
        return {
          kind: 'unary',
          op: expr.op,
          operand: this.substituteExpression(expr.operand, variables),
        };

      case 'index': {
        const base = this.substituteExpression(expr.base, variables);
        let index = this.substituteExpression(expr.index, variables);

        // Try to evaluate index to a constant
        try {
          const indexValue = this.evaluateExpression(index, variables);
          index = createNumber(indexValue);
        } catch {
          // Index couldn't be evaluated to a constant
        }

        // If index is now a constant, we can simplify
        if (index.kind === 'number' && base.kind === 'identifier') {
          return createIdentifier(`${base.name}[${index.value}]`);
        }

        return { kind: 'index', base, index };
      }

      case 'range': {
        const base = this.substituteExpression(expr.base, variables);
        const msb = this.substituteExpression(expr.msb, variables);
        const lsb = this.substituteExpression(expr.lsb, variables);
        return { kind: 'range', base, msb, lsb };
      }

      case 'concat': {
        const elements = expr.elements.map((e) => this.substituteExpression(e, variables));
        return { kind: 'concat', elements };
      }

      case 'replicate': {
        const count = this.substituteExpression(expr.count, variables);
        const value = this.substituteExpression(expr.value, variables);
        return { kind: 'replicate', count, value };
      }

      case 'ternary': {
        const condition = this.substituteExpression(expr.condition, variables);
        const trueExpr = this.substituteExpression(expr.trueExpr, variables);
        const falseExpr = this.substituteExpression(expr.falseExpr, variables);
        return { kind: 'ternary', condition, trueExpr, falseExpr };
      }

      default:
        return expr;
    }
  }

  private substituteAssign(assign: AssignNode, variables: Map<string, bigint>): AssignNode {
    return createAssign(
      this.substituteExpression(assign.target, variables),
      this.substituteExpression(assign.value, variables)
    );
  }

  private substituteInstance(instance: InstanceNode, variables: Map<string, bigint>): InstanceNode {
    // Substitute variables in instance name (for generated instances)
    let instanceName = instance.instanceName;
    for (const [varName, value] of variables) {
      instanceName = instanceName.replace(
        new RegExp(`\\$${varName}|${varName}`, 'g'),
        value.toString()
      );
    }

    // Substitute in connections
    const connections = instance.connections.map((conn) => ({
      portName: conn.portName,
      expression: this.substituteExpression(conn.expression, variables),
    }));

    return createInstance(instance.moduleName, instanceName, connections);
  }

  private substituteWire(wire: WireNode, variables: Map<string, bigint>): WireNode {
    // Substitute variables in wire name (for generated wires like temp_$i)
    let wireName = wire.name;
    for (const [varName, value] of variables) {
      wireName = wireName.replace(
        new RegExp(`\\$${varName}|${varName}`, 'g'),
        value.toString()
      );
    }

    // Substitute variables in initial value if present
    const initialValue = wire.initialValue
      ? this.substituteExpression(wire.initialValue, variables)
      : undefined;

    // Create new wire with substituted values
    const newWire = createWire(wireName, wire.width, wire.msb, wire.lsb);
    if (initialValue) {
      newWire.initialValue = initialValue;
    }
    return newWire;
  }
}
