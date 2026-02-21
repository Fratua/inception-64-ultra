// ABOUTME: JavaScript API module exports for RISC-V CPU simulation.
// ABOUTME: Provides InceptionSimulator and HeadlessSimulator APIs.

export {
  InceptionSimulator,
  createInceptionSimulator,
  BreakpointType,
  type Breakpoint,
  type SimulatorEvent,
  type SimulatorEventType,
  type EventHandler,
  type Statistics,
} from './InceptionSimulator';

export {
  HeadlessSimulator,
  createHeadlessSimulator,
  executeProgram,
  type HeadlessExecutionResult,
  type HeadlessRunOptions,
  type RegisterSnapshot,
} from './HeadlessSimulator';
