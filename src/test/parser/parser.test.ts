// ABOUTME: Unit tests for IGDL parser AST generation.
// ABOUTME: Validates parsing of modules, ports, wires, and expressions.

import { describe, it, expect } from 'vitest';
import { Lexer } from '../../igdl/lexer/Lexer';
import { Parser, ParserError } from '../../igdl/parser/Parser';

function parse(source: string) {
  const lexer = new Lexer(source);
  const tokens = lexer.tokenize();
  const parser = new Parser(tokens);
  return parser.parse();
}

describe('Parser', () => {
  describe('Module declaration', () => {
    it('should parse empty module', () => {
      const modules = parse('module empty(); endmodule');

      expect(modules.length).toBe(1);
      expect(modules[0]!.kind).toBe('module');
      expect(modules[0]!.name).toBe('empty');
      expect(modules[0]!.ports.length).toBe(0);
    });

    it('should parse module with single port', () => {
      const modules = parse('module test(input a); endmodule');

      expect(modules.length).toBe(1);
      expect(modules[0]!.ports.length).toBe(1);
      expect(modules[0]!.ports[0]!.name).toBe('a');
      expect(modules[0]!.ports[0]!.direction).toBe('input');
      expect(modules[0]!.ports[0]!.width).toBe(1);
    });

    it('should parse module with multiple ports', () => {
      const modules = parse('module test(input a, input b, output y); endmodule');

      expect(modules[0]!.ports.length).toBe(3);
      expect(modules[0]!.ports[0]!.direction).toBe('input');
      expect(modules[0]!.ports[1]!.direction).toBe('input');
      expect(modules[0]!.ports[2]!.direction).toBe('output');
    });

    it('should parse vector ports', () => {
      const modules = parse('module test(input [7:0] data); endmodule');

      expect(modules[0]!.ports[0]!.width).toBe(8);
      expect(modules[0]!.ports[0]!.msb).toBe(7);
      expect(modules[0]!.ports[0]!.lsb).toBe(0);
    });
  });

  describe('Wire declarations', () => {
    it('should parse simple wire', () => {
      const modules = parse('module test(); wire w; endmodule');

      expect(modules[0]!.wires.length).toBe(1);
      expect(modules[0]!.wires[0]!.name).toBe('w');
      expect(modules[0]!.wires[0]!.width).toBe(1);
    });

    it('should parse vector wire', () => {
      const modules = parse('module test(); wire [15:0] data; endmodule');

      expect(modules[0]!.wires[0]!.width).toBe(16);
      expect(modules[0]!.wires[0]!.msb).toBe(15);
      expect(modules[0]!.wires[0]!.lsb).toBe(0);
    });

    it('should parse wire with inline assignment', () => {
      const modules = parse('module test(input a, input b); wire y = a & b; endmodule');

      expect(modules[0]!.wires[0]!.initialValue).toBeDefined();
      expect(modules[0]!.wires[0]!.initialValue!.kind).toBe('binary');
    });
  });

  describe('Assign statements', () => {
    it('should parse simple assignment', () => {
      const modules = parse('module test(input a, output y); assign y = a; endmodule');

      expect(modules[0]!.assigns.length).toBe(1);
      expect(modules[0]!.assigns[0]!.target.kind).toBe('identifier');
      expect(modules[0]!.assigns[0]!.value.kind).toBe('identifier');
    });

    it('should parse binary expression', () => {
      const modules = parse('module test(input a, input b, output y); assign y = a ^ b; endmodule');

      const assign = modules[0]!.assigns[0]!;
      expect(assign.value.kind).toBe('binary');
      if (assign.value.kind === 'binary') {
        expect(assign.value.op).toBe('^');
      }
    });

    it('should parse nested expressions', () => {
      const modules = parse('module test(input a, input b, input c, output y); assign y = (a & b) | c; endmodule');

      const assign = modules[0]!.assigns[0]!;
      expect(assign.value.kind).toBe('binary');
    });

    it('should parse unary NOT', () => {
      const modules = parse('module test(input a, output y); assign y = ~a; endmodule');

      const assign = modules[0]!.assigns[0]!;
      expect(assign.value.kind).toBe('unary');
      if (assign.value.kind === 'unary') {
        expect(assign.value.op).toBe('~');
      }
    });
  });

  describe('Module instantiation', () => {
    it('should parse simple instance', () => {
      const modules = parse(`
        module test(input a, output y);
          inverter inv1(.in(a), .out(y));
        endmodule
      `);

      expect(modules[0]!.instances.length).toBe(1);
      expect(modules[0]!.instances[0]!.moduleName).toBe('inverter');
      expect(modules[0]!.instances[0]!.instanceName).toBe('inv1');
      expect(modules[0]!.instances[0]!.connections.length).toBe(2);
    });

    it('should parse instance with indexed connections', () => {
      const modules = parse(`
        module test(input [1:0] a, output y);
          and_gate g1(.a(a[0]), .b(a[1]), .y(y));
        endmodule
      `);

      const conn = modules[0]!.instances[0]!.connections[0]!;
      expect(conn.expression.kind).toBe('index');
    });
  });

  describe('Generate blocks', () => {
    it('should parse empty generate block', () => {
      const modules = parse('module test(); generate endgenerate endmodule');

      expect(modules[0]!.generates.length).toBe(1);
    });

    it('should parse for loop in generate', () => {
      const modules = parse(`
        module test();
          generate
            for (i = 0; i < 4; i = i + 1) begin
            end
          endgenerate
        endmodule
      `);

      const gen = modules[0]!.generates[0]!;
      expect(gen.body.length).toBe(1);
      expect(gen.body[0]!.kind).toBe('for');
    });

    it('should parse for loop with instances', () => {
      const modules = parse(`
        module test(input [3:0] a, output [3:0] y);
          generate
            for (i = 0; i < 4; i = i + 1) begin
              inverter inv(.in(a[i]), .out(y[i]));
            end
          endgenerate
        endmodule
      `);

      const forLoop = modules[0]!.generates[0]!.body[0]!;
      expect(forLoop.kind).toBe('for');
      if (forLoop.kind === 'for') {
        expect(forLoop.variable).toBe('i');
        expect(forLoop.init).toBe(0);
        expect(forLoop.body.length).toBe(1);
      }
    });
  });

  describe('Expressions', () => {
    it('should parse number literals', () => {
      const modules = parse("module test(output y); assign y = 8'b10101010; endmodule");

      const assign = modules[0]!.assigns[0]!;
      expect(assign.value.kind).toBe('number');
      if (assign.value.kind === 'number') {
        expect(assign.value.value).toBe(0b10101010n);
        expect(assign.value.width).toBe(8);
        expect(assign.value.base).toBe('b');
      }
    });

    it('should respect operator precedence', () => {
      const modules = parse('module test(input a, input b, input c, output y); assign y = a | b & c; endmodule');

      // & has higher precedence than |
      // so this should be a | (b & c)
      const assign = modules[0]!.assigns[0]!;
      expect(assign.value.kind).toBe('binary');
      if (assign.value.kind === 'binary') {
        expect(assign.value.op).toBe('|');
        expect(assign.value.right.kind).toBe('binary');
      }
    });

    it('should parse bit indexing', () => {
      const modules = parse('module test(input [7:0] a, output y); assign y = a[3]; endmodule');

      const assign = modules[0]!.assigns[0]!;
      expect(assign.value.kind).toBe('index');
    });

    it('should parse bit range', () => {
      const modules = parse('module test(input [7:0] a, output [3:0] y); assign y = a[3:0]; endmodule');

      const assign = modules[0]!.assigns[0]!;
      expect(assign.value.kind).toBe('range');
    });
  });

  describe('Full adder parsing', () => {
    it('should parse full adder module', () => {
      const source = `
        module full_adder(input a, b, cin, output sum, cout);
          wire p = a ^ b;
          wire g = a & b;
          wire sum = p ^ cin;
          wire cout = g | (p & cin);
        endmodule
      `;

      const modules = parse(source);

      expect(modules.length).toBe(1);
      expect(modules[0]!.name).toBe('full_adder');
      expect(modules[0]!.ports.length).toBe(5);
      expect(modules[0]!.wires.length).toBe(4);
    });
  });

  describe('Error handling', () => {
    it('should throw on missing endmodule', () => {
      expect(() => parse('module test();')).toThrow(ParserError);
    });

    it('should throw on invalid port direction', () => {
      expect(() => parse('module test(invalid x); endmodule')).toThrow(ParserError);
    });
  });
});
