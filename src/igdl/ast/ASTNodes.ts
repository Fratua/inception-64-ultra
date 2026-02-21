// ABOUTME: AST node definitions for IGDL (Inception Gate Description Language).
// ABOUTME: Represents parsed module structure including ports, wires, assignments, and instances.

export type ASTNode =
  | ModuleNode
  | PortNode
  | WireNode
  | ParameterNode
  | AssignNode
  | InstanceNode
  | GenerateNode
  | ForLoopNode
  | ExpressionNode;

export interface ModuleNode {
  kind: 'module';
  name: string;
  parameters: ParameterNode[];
  ports: PortNode[];
  wires: WireNode[];
  assigns: AssignNode[];
  instances: InstanceNode[];
  generates: GenerateNode[];
}

export interface ParameterNode {
  kind: 'parameter';
  name: string;
  value: bigint;
}

export type PortDirection = 'input' | 'output' | 'inout';

export interface PortNode {
  kind: 'port';
  name: string;
  direction: PortDirection;
  width: number;        // Bit width (1 for single bit)
  msb?: number;         // Most significant bit index
  lsb?: number;         // Least significant bit index
}

export interface WireNode {
  kind: 'wire';
  name: string;
  width: number;
  msb?: number;
  lsb?: number;
  initialValue?: ExpressionNode;
}

export interface AssignNode {
  kind: 'assign';
  target: ExpressionNode;
  value: ExpressionNode;
}

export interface InstanceNode {
  kind: 'instance';
  moduleName: string;
  instanceName: string;
  connections: ConnectionNode[];
}

export interface ConnectionNode {
  portName: string;
  expression: ExpressionNode;
}

export interface GenerateNode {
  kind: 'generate';
  body: (AssignNode | InstanceNode | ForLoopNode | GenerateNode | WireNode)[];
}

export interface ForLoopNode {
  kind: 'for';
  variable: string;
  init: number;
  condition: ExpressionNode;
  increment: ExpressionNode;
  label?: string;
  body: (AssignNode | InstanceNode | ForLoopNode | GenerateNode | WireNode)[];
}

export type ExpressionNode =
  | IdentifierExpr
  | NumberExpr
  | BinaryExpr
  | UnaryExpr
  | IndexExpr
  | RangeExpr
  | ConcatExpr
  | ReplicateExpr
  | TernaryExpr;

export interface IdentifierExpr {
  kind: 'identifier';
  name: string;
}

export interface NumberExpr {
  kind: 'number';
  value: bigint;
  width?: number;
  base?: 'b' | 'd' | 'h' | 'o';
}

export type BinaryOp =
  | '+' | '-' | '*' | '/' | '%'   // Arithmetic
  | '&' | '|' | '^'              // Bitwise
  | '<<' | '>>' | '>>>'          // Shift (logical, arithmetic)
  | '&&' | '||'                  // Logical
  | '==' | '!=' | '<' | '>' | '<=' | '>=';  // Comparison

export interface BinaryExpr {
  kind: 'binary';
  op: BinaryOp;
  left: ExpressionNode;
  right: ExpressionNode;
}

export type UnaryOp = '~' | '!' | '-' | '&' | '|' | '^';  // NOT, logical NOT, negate, reduction ops

export interface UnaryExpr {
  kind: 'unary';
  op: UnaryOp;
  operand: ExpressionNode;
}

export interface IndexExpr {
  kind: 'index';
  base: ExpressionNode;
  index: ExpressionNode;
}

export interface RangeExpr {
  kind: 'range';
  base: ExpressionNode;
  msb: ExpressionNode;
  lsb: ExpressionNode;
}

export interface ConcatExpr {
  kind: 'concat';
  elements: ExpressionNode[];
}

export interface ReplicateExpr {
  kind: 'replicate';
  count: ExpressionNode;
  value: ExpressionNode;
}

export interface TernaryExpr {
  kind: 'ternary';
  condition: ExpressionNode;
  trueExpr: ExpressionNode;
  falseExpr: ExpressionNode;
}

// Helper functions for creating AST nodes

export function createModule(
  name: string,
  parameters: ParameterNode[] = [],
  ports: PortNode[] = [],
  wires: WireNode[] = [],
  assigns: AssignNode[] = [],
  instances: InstanceNode[] = [],
  generates: GenerateNode[] = []
): ModuleNode {
  return { kind: 'module', name, parameters, ports, wires, assigns, instances, generates };
}

export function createParameter(name: string, value: bigint): ParameterNode {
  return { kind: 'parameter', name, value };
}

export function createPort(
  name: string,
  direction: PortDirection,
  width = 1,
  msb?: number,
  lsb?: number
): PortNode {
  return { kind: 'port', name, direction, width, msb, lsb };
}

export function createWire(name: string, width = 1, msb?: number, lsb?: number): WireNode {
  return { kind: 'wire', name, width, msb, lsb };
}

export function createAssign(target: ExpressionNode, value: ExpressionNode): AssignNode {
  return { kind: 'assign', target, value };
}

export function createInstance(
  moduleName: string,
  instanceName: string,
  connections: ConnectionNode[]
): InstanceNode {
  return { kind: 'instance', moduleName, instanceName, connections };
}

export function createIdentifier(name: string): IdentifierExpr {
  return { kind: 'identifier', name };
}

export function createNumber(value: bigint, width?: number, base?: 'b' | 'd' | 'h' | 'o'): NumberExpr {
  return { kind: 'number', value, width, base };
}

export function createBinary(op: BinaryOp, left: ExpressionNode, right: ExpressionNode): BinaryExpr {
  return { kind: 'binary', op, left, right };
}

export function createUnary(op: UnaryOp, operand: ExpressionNode): UnaryExpr {
  return { kind: 'unary', op, operand };
}

export function createIndex(base: ExpressionNode, index: ExpressionNode): IndexExpr {
  return { kind: 'index', base, index };
}
