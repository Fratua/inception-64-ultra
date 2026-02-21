// ABOUTME: Recursive descent parser for IGDL (Inception Gate Description Language).
// ABOUTME: Converts token stream into abstract syntax tree for elaboration.

import { Token, TokenType } from '../lexer/Token';
import {
  ModuleNode,
  PortNode,
  WireNode,
  ParameterNode,
  AssignNode,
  InstanceNode,
  GenerateNode,
  ForLoopNode,
  ExpressionNode,
  ConnectionNode,
  PortDirection,
  BinaryOp,
  UnaryOp,
  createModule,
  createParameter,
  createPort,
  createWire,
  createAssign,
  createInstance,
  createIdentifier,
  createNumber,
  createBinary,
  createUnary,
  createIndex,
} from '../ast/ASTNodes';

export class ParserError extends Error {
  constructor(
    message: string,
    public token: Token
  ) {
    super(`Parser error at ${token.line}:${token.column}: ${message}`);
    this.name = 'ParserError';
  }
}

export class Parser {
  private tokens: Token[];
  private pos: number = 0;

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  parse(): ModuleNode[] {
    const modules: ModuleNode[] = [];

    while (!this.isAtEnd()) {
      if (this.check(TokenType.MODULE)) {
        modules.push(this.parseModule());
      } else {
        throw this.error(this.peek(), 'Expected module declaration');
      }
    }

    return modules;
  }

  private parseModule(): ModuleNode {
    this.consume(TokenType.MODULE, 'Expected "module"');
    const name = this.consume(TokenType.IDENTIFIER, 'Expected module name').value;

    // Parse port list
    const ports: PortNode[] = [];
    this.consume(TokenType.LPAREN, 'Expected "(" after module name');

    if (!this.check(TokenType.RPAREN)) {
      ports.push(...this.parsePortList());
    }

    this.consume(TokenType.RPAREN, 'Expected ")" after port list');
    this.consume(TokenType.SEMICOLON, 'Expected ";" after port list');

    // Parse module body
    const parameters: ParameterNode[] = [];
    const wires: WireNode[] = [];
    const assigns: AssignNode[] = [];
    const instances: InstanceNode[] = [];
    const generates: GenerateNode[] = [];

    while (!this.check(TokenType.ENDMODULE) && !this.isAtEnd()) {
      if (this.check(TokenType.WIRE)) {
        wires.push(...this.parseWireDeclaration());
      } else if (this.check(TokenType.ASSIGN)) {
        assigns.push(this.parseAssign());
      } else if (this.check(TokenType.GENERATE)) {
        generates.push(this.parseGenerate());
      } else if (this.check(TokenType.PARAMETER) || this.check(TokenType.LOCALPARAM)) {
        // Parse and store parameter declarations for use in generate loops
        parameters.push(...this.parseParameterDeclaration());
      } else if (this.check(TokenType.IDENTIFIER)) {
        instances.push(this.parseInstance());
      } else {
        throw this.error(this.peek(), 'Unexpected token in module body');
      }
    }

    this.consume(TokenType.ENDMODULE, 'Expected "endmodule"');

    return createModule(name, parameters, ports, wires, assigns, instances, generates);
  }

  private parsePortList(): PortNode[] {
    const ports: PortNode[] = [];
    let currentDirection: PortDirection = 'input';
    let currentWidth = 1;
    let currentMsb: number | undefined;
    let currentLsb: number | undefined;

    do {
      // Check if there's a new direction specifier
      if (this.check(TokenType.INPUT) || this.check(TokenType.OUTPUT) || this.check(TokenType.INOUT)) {
        if (this.match(TokenType.INPUT)) {
          currentDirection = 'input';
        } else if (this.match(TokenType.OUTPUT)) {
          currentDirection = 'output';
        } else if (this.match(TokenType.INOUT)) {
          currentDirection = 'inout';
        }

        // Skip optional 'reg' or 'signed' keywords (treat as wire for simulation)
        this.match(TokenType.REG);
        this.match(TokenType.SIGNED);

        // Parse optional bit range after direction
        currentWidth = 1;
        currentMsb = undefined;
        currentLsb = undefined;

        if (this.match(TokenType.LBRACKET)) {
          const firstNum = this.parseNumberValue();
          if (this.match(TokenType.COLON)) {
            // [msb:lsb] format
            currentMsb = firstNum;
            currentLsb = this.parseNumberValue();
            currentWidth = Math.abs(currentMsb - currentLsb) + 1;
          } else {
            // [width] format - single value means width (e.g., [thread_id] or [32])
            currentWidth = firstNum;
            currentMsb = firstNum - 1;
            currentLsb = 0;
          }
          this.consume(TokenType.RBRACKET, 'Expected "]" after bit range');
        }
      }

      // Parse port name
      const name = this.consume(TokenType.IDENTIFIER, 'Expected port name').value;

      // Skip optional array dimensions after port name (e.g., [63:0] for array ports)
      while (this.match(TokenType.LBRACKET)) {
        this.parseNumberValue();
        if (this.match(TokenType.COLON)) {
          this.parseNumberValue();
        }
        this.consume(TokenType.RBRACKET, 'Expected "]" after array dimension');
      }

      ports.push(createPort(name, currentDirection, currentWidth, currentMsb, currentLsb));

    } while (this.match(TokenType.COMMA));

    return ports;
  }

  private parsePort(): PortNode {
    let direction: PortDirection = 'input';
    if (this.match(TokenType.INPUT)) {
      direction = 'input';
    } else if (this.match(TokenType.OUTPUT)) {
      direction = 'output';
    } else if (this.match(TokenType.INOUT)) {
      direction = 'inout';
    } else {
      throw this.error(this.peek(), 'Expected port direction (input/output/inout)');
    }

    // Skip optional 'reg' or 'signed' keywords (treat as wire for simulation)
    this.match(TokenType.REG);
    this.match(TokenType.SIGNED);

    // Parse optional bit range [msb:lsb]
    let width = 1;
    let msb: number | undefined;
    let lsb: number | undefined;

    if (this.match(TokenType.LBRACKET)) {
      const firstNum = this.parseNumberValue();
      if (this.match(TokenType.COLON)) {
        // [msb:lsb] format
        msb = firstNum;
        lsb = this.parseNumberValue();
        width = Math.abs(msb - lsb) + 1;
      } else {
        // [width] format
        width = firstNum;
        msb = firstNum - 1;
        lsb = 0;
      }
      this.consume(TokenType.RBRACKET, 'Expected "]" after bit range');
    }

    const name = this.consume(TokenType.IDENTIFIER, 'Expected port name').value;

    // Skip optional array dimensions after port name
    while (this.match(TokenType.LBRACKET)) {
      this.parseNumberValue();
      if (this.match(TokenType.COLON)) {
        this.parseNumberValue();
      }
      this.consume(TokenType.RBRACKET, 'Expected "]" after array dimension');
    }

    return createPort(name, direction, width, msb, lsb);
  }

  private parseWireDeclaration(): WireNode[] {
    this.consume(TokenType.WIRE, 'Expected "wire"');

    // Skip optional 'signed' keyword
    this.match(TokenType.SIGNED);

    // Parse optional bit range
    let width = 1;
    let msb: number | undefined;
    let lsb: number | undefined;

    if (this.match(TokenType.LBRACKET)) {
      const firstNum = this.parseNumberValue();
      if (this.match(TokenType.COLON)) {
        // [msb:lsb] format
        msb = firstNum;
        lsb = this.parseNumberValue();
        width = Math.abs(msb - lsb) + 1;
      } else {
        // [width] format
        width = firstNum;
        msb = firstNum - 1;
        lsb = 0;
      }
      this.consume(TokenType.RBRACKET, 'Expected "]" after bit range');
    }

    const wires: WireNode[] = [];

    // Parse wire names (comma separated)
    do {
      const name = this.consume(TokenType.IDENTIFIER, 'Expected wire name').value;

      // Skip optional array dimensions (e.g., [511:0] or [127:0][3:0] after name for arrays)
      // We treat arrays as single wires for simulation purposes
      while (this.match(TokenType.LBRACKET)) {
        // Parse array dimensions - could be [size] or [msb:lsb]
        this.parseNumberValue();
        if (this.match(TokenType.COLON)) {
          this.parseNumberValue();
        }
        this.consume(TokenType.RBRACKET, 'Expected "]" after array dimension');
      }

      // Check for inline assignment
      let initialValue: ExpressionNode | undefined;
      if (this.match(TokenType.ASSIGN)) {
        initialValue = this.parseExpression();
      }

      const wire = createWire(name, width, msb, lsb);
      wire.initialValue = initialValue;
      wires.push(wire);
    } while (this.match(TokenType.COMMA));

    this.consume(TokenType.SEMICOLON, 'Expected ";" after wire declaration');

    return wires;
  }

  private parseParameterDeclaration(): ParameterNode[] {
    const params: ParameterNode[] = [];

    // Consume parameter/localparam keyword
    if (this.match(TokenType.PARAMETER) || this.match(TokenType.LOCALPARAM)) {
      // Skip optional bit range [msb:lsb]
      if (this.match(TokenType.LBRACKET)) {
        this.parseNumberValue();
        this.consume(TokenType.COLON, 'Expected ":" in bit range');
        this.parseNumberValue();
        this.consume(TokenType.RBRACKET, 'Expected "]" after bit range');
      }

      // Parse parameter name
      const name = this.consume(TokenType.IDENTIFIER, 'Expected parameter name').value;

      // Parse = and value
      this.consume(TokenType.ASSIGN, 'Expected "=" in parameter');

      // Parse value - evaluate constant expression
      const value = this.parseConstantExpression();

      params.push(createParameter(name, value));

      this.consume(TokenType.SEMICOLON, 'Expected ";" after parameter');
    }

    return params;
  }

  /**
   * Parse a constant expression that can be evaluated at parse time.
   * Supports numbers and simple arithmetic (+, -, *, /, %).
   */
  private parseConstantExpression(): bigint {
    return this.parseConstantAdditive();
  }

  private parseConstantAdditive(): bigint {
    let value = this.parseConstantMultiplicative();

    while (this.check(TokenType.PLUS) || this.check(TokenType.MINUS)) {
      if (this.match(TokenType.PLUS)) {
        value = value + this.parseConstantMultiplicative();
      } else if (this.match(TokenType.MINUS)) {
        value = value - this.parseConstantMultiplicative();
      }
    }

    return value;
  }

  private parseConstantMultiplicative(): bigint {
    let value = this.parseConstantUnary();

    while (this.check(TokenType.STAR) || this.check(TokenType.SLASH) || this.check(TokenType.PERCENT)) {
      if (this.match(TokenType.STAR)) {
        value = value * this.parseConstantUnary();
      } else if (this.match(TokenType.SLASH)) {
        const divisor = this.parseConstantUnary();
        value = divisor === 0n ? 0n : value / divisor;
      } else if (this.match(TokenType.PERCENT)) {
        const divisor = this.parseConstantUnary();
        value = divisor === 0n ? 0n : value % divisor;
      }
    }

    return value;
  }

  private parseConstantUnary(): bigint {
    if (this.match(TokenType.MINUS)) {
      return -this.parseConstantPrimary();
    }
    if (this.match(TokenType.TILDE) || this.match(TokenType.BANG)) {
      return ~this.parseConstantPrimary();
    }
    return this.parseConstantPrimary();
  }

  private parseConstantPrimary(): bigint {
    // Parenthesized expression
    if (this.match(TokenType.LPAREN)) {
      const value = this.parseConstantExpression();
      this.consume(TokenType.RPAREN, 'Expected ")" after expression');
      return value;
    }

    // Number literal
    if (this.check(TokenType.NUMBER)) {
      const token = this.advance();
      return this.parseNumberToBigInt(token.value);
    }

    throw this.error(this.peek(), 'Expected constant expression');
  }

  private parseNumberToBigInt(str: string): bigint {
    // Handle Verilog-style numbers like 8'hFF, 10'd42, 16'b1010
    const match = str.match(/^(\d+)?'([bodh])([0-9a-fA-F_]+)$/);
    if (match) {
      const base = match[2];
      const digits = match[3];
      if (base !== undefined && digits !== undefined) {
        const cleanDigits = digits.replace(/_/g, '');
        switch (base) {
          case 'b': return BigInt('0b' + cleanDigits);
          case 'o': return BigInt('0o' + cleanDigits);
          case 'd': return BigInt(cleanDigits);
          case 'h': return BigInt('0x' + cleanDigits);
        }
      }
    }

    // Handle hex format 0x...
    if (str.startsWith('0x') || str.startsWith('0X')) {
      return BigInt(str);
    }

    // Handle plain decimal
    return BigInt(str);
  }

  private parseAssign(): AssignNode {
    this.consume(TokenType.ASSIGN, 'Expected "assign"');

    const target = this.parseExpression();
    this.consume(TokenType.ASSIGN, 'Expected "=" in assignment');
    const value = this.parseExpression();

    this.consume(TokenType.SEMICOLON, 'Expected ";" after assignment');

    return createAssign(target, value);
  }

  private parseInstance(): InstanceNode {
    const moduleName = this.consume(TokenType.IDENTIFIER, 'Expected module name').value;
    const instanceName = this.consume(TokenType.IDENTIFIER, 'Expected instance name').value;

    this.consume(TokenType.LPAREN, 'Expected "(" for port connections');

    const connections: ConnectionNode[] = [];

    if (!this.check(TokenType.RPAREN)) {
      do {
        this.consume(TokenType.DOT, 'Expected "." for named connection');
        const portName = this.consume(TokenType.IDENTIFIER, 'Expected port name').value;
        this.consume(TokenType.LPAREN, 'Expected "(" after port name');

        // Check for empty connection like .qn() - port is unconnected
        if (!this.check(TokenType.RPAREN)) {
          const expression = this.parseExpression();
          this.consume(TokenType.RPAREN, 'Expected ")" after connection expression');
          connections.push({ portName, expression });
        } else {
          // Empty connection - skip this port (it's unconnected)
          this.consume(TokenType.RPAREN, 'Expected ")" after port name');
        }
      } while (this.match(TokenType.COMMA));
    }

    this.consume(TokenType.RPAREN, 'Expected ")" after port connections');
    this.consume(TokenType.SEMICOLON, 'Expected ";" after instance');

    return createInstance(moduleName, instanceName, connections);
  }

  private parseGenerate(): GenerateNode {
    this.consume(TokenType.GENERATE, 'Expected "generate"');

    const body = this.parseGenerateBody();

    this.consume(TokenType.ENDGENERATE, 'Expected "endgenerate"');

    return { kind: 'generate', body };
  }

  private parseGenerateBody(): (AssignNode | InstanceNode | ForLoopNode | GenerateNode | WireNode)[] {
    const body: (AssignNode | InstanceNode | ForLoopNode | GenerateNode | WireNode)[] = [];

    while (!this.check(TokenType.ENDGENERATE) && !this.check(TokenType.END) && !this.isAtEnd()) {
      if (this.check(TokenType.FOR)) {
        body.push(this.parseForLoop());
      } else if (this.check(TokenType.ASSIGN)) {
        body.push(this.parseAssign());
      } else if (this.check(TokenType.WIRE)) {
        // Wire declarations inside generate blocks
        body.push(...this.parseWireDeclaration());
      } else if (this.check(TokenType.IDENTIFIER)) {
        body.push(this.parseInstance());
      } else if (this.check(TokenType.GENERATE)) {
        body.push(this.parseGenerate());
      } else {
        break;
      }
    }

    return body;
  }

  private parseForLoop(): ForLoopNode {
    this.consume(TokenType.FOR, 'Expected "for"');
    this.consume(TokenType.LPAREN, 'Expected "(" after for');

    // Skip optional type specifier (genvar, integer)
    this.match(TokenType.GENVAR);
    this.match(TokenType.INTEGER);

    // Parse initialization: variable = init_value
    const variable = this.consume(TokenType.IDENTIFIER, 'Expected loop variable').value;
    this.consume(TokenType.ASSIGN, 'Expected "=" in for init');
    const init = this.parseNumberValue();

    this.consume(TokenType.SEMICOLON, 'Expected ";" after for init');

    // Parse condition
    const condition = this.parseExpression();

    this.consume(TokenType.SEMICOLON, 'Expected ";" after for condition');

    // Parse increment: variable = expression
    // This handles patterns like: i = i + 1
    const incrementVar = this.consume(TokenType.IDENTIFIER, 'Expected increment variable').value;
    this.consume(TokenType.ASSIGN, 'Expected "=" in increment');
    const incrementExpr = this.parseExpression();

    // Create an assignment-like expression for the increment
    const increment: ExpressionNode = {
      kind: 'binary',
      op: '+',
      left: createIdentifier(incrementVar),
      right: incrementExpr.kind === 'binary' && incrementExpr.op === '+' &&
             incrementExpr.left.kind === 'identifier' && incrementExpr.left.name === incrementVar
        ? incrementExpr.right
        : incrementExpr,
    };

    this.consume(TokenType.RPAREN, 'Expected ")" after for');

    // Parse optional begin/end block
    let label: string | undefined;
    this.consume(TokenType.BEGIN, 'Expected "begin" in for loop');

    // Check for optional label
    if (this.match(TokenType.COLON)) {
      label = this.consume(TokenType.IDENTIFIER, 'Expected block label').value;
    }

    const body = this.parseGenerateBody();

    this.consume(TokenType.END, 'Expected "end" after for body');

    return { kind: 'for', variable, init, condition, increment, label, body };
  }

  private parseExpression(): ExpressionNode {
    return this.parseTernary();
  }

  private parseTernary(): ExpressionNode {
    let expr = this.parseOr();

    // Ternary operator: condition ? trueExpr : falseExpr
    if (this.match(TokenType.QUESTION)) {
      const trueExpr = this.parseExpression();
      this.consume(TokenType.COLON, 'Expected ":" in ternary expression');
      const falseExpr = this.parseTernary();
      return { kind: 'ternary', condition: expr, trueExpr, falseExpr };
    }

    return expr;
  }

  private parseOr(): ExpressionNode {
    let left = this.parseAnd();

    while (this.match(TokenType.LOR)) {
      const right = this.parseAnd();
      left = createBinary('||', left, right);
    }

    return left;
  }

  private parseAnd(): ExpressionNode {
    let left = this.parseBitwiseOr();

    while (this.match(TokenType.LAND)) {
      const right = this.parseBitwiseOr();
      left = createBinary('&&', left, right);
    }

    return left;
  }

  private parseBitwiseOr(): ExpressionNode {
    let left = this.parseBitwiseXor();

    while (this.match(TokenType.PIPE)) {
      const right = this.parseBitwiseXor();
      left = createBinary('|', left, right);
    }

    return left;
  }

  private parseBitwiseXor(): ExpressionNode {
    let left = this.parseBitwiseAnd();

    while (this.match(TokenType.CARET)) {
      const right = this.parseBitwiseAnd();
      left = createBinary('^', left, right);
    }

    return left;
  }

  private parseBitwiseAnd(): ExpressionNode {
    let left = this.parseEquality();

    while (this.match(TokenType.AMPERSAND)) {
      const right = this.parseEquality();
      left = createBinary('&', left, right);
    }

    return left;
  }

  private parseEquality(): ExpressionNode {
    let left = this.parseComparison();

    while (true) {
      if (this.match(TokenType.EQ)) {
        const right = this.parseComparison();
        left = createBinary('==', left, right);
      } else if (this.match(TokenType.NE)) {
        const right = this.parseComparison();
        left = createBinary('!=', left, right);
      } else {
        break;
      }
    }

    return left;
  }

  private parseComparison(): ExpressionNode {
    let left = this.parseShift();

    while (true) {
      if (this.match(TokenType.LT)) {
        const right = this.parseShift();
        left = createBinary('<', left, right);
      } else if (this.match(TokenType.GT)) {
        const right = this.parseShift();
        left = createBinary('>', left, right);
      } else if (this.match(TokenType.LE)) {
        const right = this.parseShift();
        left = createBinary('<=', left, right);
      } else if (this.match(TokenType.GE)) {
        const right = this.parseShift();
        left = createBinary('>=', left, right);
      } else {
        break;
      }
    }

    return left;
  }

  private parseShift(): ExpressionNode {
    let left = this.parseAdditive();

    while (true) {
      if (this.match(TokenType.SHL)) {
        const right = this.parseAdditive();
        left = createBinary('<<', left, right);
      } else if (this.match(TokenType.SHR)) {
        const right = this.parseAdditive();
        left = createBinary('>>', left, right);
      } else if (this.match(TokenType.ASHR)) {
        const right = this.parseAdditive();
        left = createBinary('>>>', left, right);
      } else {
        break;
      }
    }

    return left;
  }

  private parseAdditive(): ExpressionNode {
    let left = this.parseMultiplicative();

    while (true) {
      if (this.match(TokenType.PLUS)) {
        const right = this.parseMultiplicative();
        left = createBinary('+', left, right);
      } else if (this.match(TokenType.MINUS)) {
        const right = this.parseMultiplicative();
        left = createBinary('-', left, right);
      } else {
        break;
      }
    }

    return left;
  }

  private parseMultiplicative(): ExpressionNode {
    let left = this.parseUnary();

    while (true) {
      if (this.match(TokenType.STAR)) {
        const right = this.parseUnary();
        left = createBinary('*', left, right);
      } else if (this.match(TokenType.SLASH)) {
        const right = this.parseUnary();
        left = createBinary('/', left, right);
      } else if (this.match(TokenType.PERCENT)) {
        const right = this.parseUnary();
        left = createBinary('%', left, right);
      } else {
        break;
      }
    }

    return left;
  }

  private parseUnary(): ExpressionNode {
    if (this.match(TokenType.TILDE)) {
      return createUnary('~', this.parseUnary());
    }
    if (this.match(TokenType.BANG)) {
      return createUnary('!', this.parseUnary());
    }
    if (this.match(TokenType.MINUS)) {
      return createUnary('-', this.parseUnary());
    }
    // Reduction operators: |expr, &expr, ^expr
    if (this.match(TokenType.PIPE)) {
      return createUnary('|', this.parseUnary());
    }
    if (this.match(TokenType.AMPERSAND)) {
      return createUnary('&', this.parseUnary());
    }
    if (this.match(TokenType.CARET)) {
      return createUnary('^', this.parseUnary());
    }

    return this.parsePostfix();
  }

  private parsePostfix(): ExpressionNode {
    let expr = this.parsePrimary();

    while (this.match(TokenType.LBRACKET)) {
      const index = this.parseExpression();

      // Check for part-select expressions [base +: width] or [base -: width]
      if (this.match(TokenType.PLUS_COLON)) {
        const width = this.parseExpression();
        this.consume(TokenType.RBRACKET, 'Expected "]" after part-select');
        // Convert part-select to range: [base +: width] becomes [base+width-1 : base]
        const msb: ExpressionNode = {
          kind: 'binary',
          op: '-',
          left: { kind: 'binary', op: '+', left: index, right: width },
          right: createNumber(1n),
        };
        expr = { kind: 'range', base: expr, msb, lsb: index };
      } else if (this.match(TokenType.MINUS_COLON)) {
        const width = this.parseExpression();
        this.consume(TokenType.RBRACKET, 'Expected "]" after part-select');
        // Convert part-select to range: [base -: width] becomes [base : base-width+1]
        const lsb: ExpressionNode = {
          kind: 'binary',
          op: '+',
          left: { kind: 'binary', op: '-', left: index, right: width },
          right: createNumber(1n),
        };
        expr = { kind: 'range', base: expr, msb: index, lsb };
      } else if (this.match(TokenType.COLON)) {
        // Regular range expression [msb:lsb]
        const lsb = this.parseExpression();
        this.consume(TokenType.RBRACKET, 'Expected "]" after range');
        expr = { kind: 'range', base: expr, msb: index, lsb };
      } else {
        this.consume(TokenType.RBRACKET, 'Expected "]" after index');
        expr = createIndex(expr, index);
      }
    }

    return expr;
  }

  private parsePrimary(): ExpressionNode {
    // Number literal
    if (this.check(TokenType.NUMBER)) {
      const token = this.advance();
      return this.parseNumberLiteral(token.value);
    }

    // Identifier
    if (this.check(TokenType.IDENTIFIER)) {
      const name = this.advance().value;
      return createIdentifier(name);
    }

    // Concatenation { a, b, c }
    if (this.match(TokenType.LBRACE)) {
      const elements: ExpressionNode[] = [];

      // Check for replication {n{expr}}
      const first = this.parseExpression();
      if (this.match(TokenType.LBRACE)) {
        // Replication
        const value = this.parseExpression();
        this.consume(TokenType.RBRACE, 'Expected "}" in replication');
        this.consume(TokenType.RBRACE, 'Expected "}" after replication');
        return { kind: 'replicate', count: first, value };
      }

      elements.push(first);
      while (this.match(TokenType.COMMA)) {
        elements.push(this.parseExpression());
      }
      this.consume(TokenType.RBRACE, 'Expected "}" after concatenation');
      return { kind: 'concat', elements };
    }

    // Parenthesized expression
    if (this.match(TokenType.LPAREN)) {
      const expr = this.parseExpression();
      this.consume(TokenType.RPAREN, 'Expected ")" after expression');
      return expr;
    }

    throw this.error(this.peek(), 'Expected expression');
  }

  private parseNumberLiteral(value: string): ExpressionNode {
    // Check for sized literal (e.g., 64'b0, 8'hFF)
    const sizedMatch = value.match(/^(\d+)'([bodh])(.+)$/i);
    if (sizedMatch) {
      const width = parseInt(sizedMatch[1]!, 10);
      const base = sizedMatch[2]!.toLowerCase() as 'b' | 'o' | 'd' | 'h';
      const digits = sizedMatch[3]!.replace(/_/g, '');

      let numValue: bigint;
      switch (base) {
        case 'b': numValue = BigInt('0b' + digits.replace(/[xz]/gi, '0')); break;
        case 'o': numValue = BigInt('0o' + digits); break;
        case 'd': numValue = BigInt(digits); break;
        case 'h': numValue = BigInt('0x' + digits.replace(/[xz]/gi, '0')); break;
      }

      return createNumber(numValue, width, base);
    }

    // Plain decimal number
    return createNumber(BigInt(value));
  }

  private parseNumberValue(): number {
    // Accept either a number or an identifier (for parameter-based widths)
    if (this.check(TokenType.NUMBER)) {
      const token = this.advance();
      // Handle sized literals like 64'b0 - extract just the number part
      const numPart = token.value.split("'")[0];
      return parseInt(numPart!, 10);
    }

    if (this.check(TokenType.IDENTIFIER)) {
      // Parameter or constant name - use a default value for simulation
      // These are typically things like ADDR_WIDTH, DATA_WIDTH, etc.
      this.advance();
      return 64; // Default width for unknown parameters
    }

    throw this.error(this.peek(), 'Expected number or parameter name');
  }

  // Helper methods

  private match(...types: TokenType[]): boolean {
    for (const type of types) {
      if (this.check(type)) {
        this.advance();
        return true;
      }
    }
    return false;
  }

  private check(type: TokenType): boolean {
    if (this.isAtEnd()) return false;
    return this.peek().type === type;
  }

  private advance(): Token {
    if (!this.isAtEnd()) this.pos++;
    return this.previous();
  }

  private consume(type: TokenType, message: string): Token {
    if (this.check(type)) return this.advance();
    throw this.error(this.peek(), message);
  }

  private peek(): Token {
    return this.tokens[this.pos]!;
  }

  private previous(): Token {
    return this.tokens[this.pos - 1]!;
  }

  private isAtEnd(): boolean {
    return this.peek().type === TokenType.EOF;
  }

  private error(token: Token, message: string): ParserError {
    return new ParserError(message, token);
  }
}
