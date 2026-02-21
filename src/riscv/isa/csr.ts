// ABOUTME: RISC-V Control and Status Register (CSR) definitions per spec Section 3.2.
// ABOUTME: Defines CSR addresses, fields, and access utilities for Zicsr extension.

/**
 * CSR addresses organized by privilege level and function.
 */
export const CSR = {
  // ========== User-level CSRs (0x000-0x0FF) ==========

  // User Floating-Point CSRs
  fflags: 0x001,  // Floating-Point Accrued Exceptions
  frm: 0x002,     // Floating-Point Dynamic Rounding Mode
  fcsr: 0x003,    // Floating-Point Control and Status (fflags + frm)

  // User Counter/Timers
  cycle: 0xC00,   // Cycle counter
  time: 0xC01,    // Timer
  instret: 0xC02, // Instructions-retired counter
  // 0xC03-0xC1F: hpmcounter3-31

  cycleh: 0xC80,  // Upper 32 bits of cycle (RV32 only)
  timeh: 0xC81,   // Upper 32 bits of time (RV32 only)
  instreth: 0xC82, // Upper 32 bits of instret (RV32 only)

  // ========== Supervisor-level CSRs (0x100-0x1FF) ==========

  // Supervisor Trap Setup
  sstatus: 0x100,  // Supervisor status register
  sie: 0x104,      // Supervisor interrupt-enable register
  stvec: 0x105,    // Supervisor trap handler base address
  scounteren: 0x106, // Supervisor counter enable

  // Supervisor Configuration
  senvcfg: 0x10A,  // Supervisor environment configuration

  // Supervisor Trap Handling
  sscratch: 0x140, // Scratch register for supervisor trap handlers
  sepc: 0x141,     // Supervisor exception program counter
  scause: 0x142,   // Supervisor trap cause
  stval: 0x143,    // Supervisor bad address or instruction
  sip: 0x144,      // Supervisor interrupt pending

  // Supervisor Address Translation and Protection
  satp: 0x180,     // Supervisor address translation and protection

  // ========== Machine-level CSRs (0x300-0x3FF, 0x700-0x7FF) ==========

  // Machine Information Registers
  mvendorid: 0xF11, // Vendor ID
  marchid: 0xF12,   // Architecture ID
  mimpid: 0xF13,    // Implementation ID
  mhartid: 0xF14,   // Hardware thread ID
  mconfigptr: 0xF15, // Pointer to configuration data structure

  // Machine Trap Setup
  mstatus: 0x300,   // Machine status register
  misa: 0x301,      // ISA and extensions
  medeleg: 0x302,   // Machine exception delegation register
  mideleg: 0x303,   // Machine interrupt delegation register
  mie: 0x304,       // Machine interrupt-enable register
  mtvec: 0x305,     // Machine trap-handler base address
  mcounteren: 0x306, // Machine counter enable
  mstatush: 0x310,  // Additional machine status (RV32 only)

  // Machine Trap Handling
  mscratch: 0x340,  // Scratch register for machine trap handlers
  mepc: 0x341,      // Machine exception program counter
  mcause: 0x342,    // Machine trap cause
  mtval: 0x343,     // Machine bad address or instruction
  mip: 0x344,       // Machine interrupt pending
  mtinst: 0x34A,    // Machine trap instruction (transformed)
  mtval2: 0x34B,    // Machine second trap value

  // Machine Configuration
  menvcfg: 0x30A,   // Machine environment configuration
  menvcfgh: 0x31A,  // Additional machine environment configuration (RV32)
  mseccfg: 0x747,   // Machine security configuration
  mseccfgh: 0x757,  // Additional machine security configuration (RV32)

  // Machine Memory Protection
  // pmpcfg0-pmpcfg15: 0x3A0-0x3AF
  // pmpaddr0-pmpaddr63: 0x3B0-0x3EF

  // Machine Counter/Timers
  mcycle: 0xB00,    // Machine cycle counter
  minstret: 0xB02,  // Machine instructions-retired counter
  // mhpmcounter3-31: 0xB03-0xB1F

  mcycleh: 0xB80,   // Upper 32 bits of mcycle (RV32)
  minstreth: 0xB82, // Upper 32 bits of minstret (RV32)

  // Machine Counter Setup
  mcountinhibit: 0x320, // Machine counter-inhibit register
  // mhpmevent3-31: 0x323-0x33F

  // Debug/Trace Registers (optional)
  tselect: 0x7A0,   // Debug/Trace trigger register select
  tdata1: 0x7A1,    // First Debug/Trace trigger data register
  tdata2: 0x7A2,    // Second Debug/Trace trigger data register
  tdata3: 0x7A3,    // Third Debug/Trace trigger data register
  mcontext: 0x7A8,  // Machine-mode context register

  // Debug Mode Registers
  dcsr: 0x7B0,      // Debug control and status register
  dpc: 0x7B1,       // Debug PC
  dscratch0: 0x7B2, // Debug scratch register 0
  dscratch1: 0x7B3, // Debug scratch register 1

  // ========== Vector CSRs (V extension) ==========
  vstart: 0x008,    // Vector start position
  vxsat: 0x009,     // Fixed-Point Saturate Flag
  vxrm: 0x00A,      // Fixed-Point Rounding Mode
  vcsr: 0x00F,      // Vector control and status register
  vl: 0xC20,        // Vector length
  vtype: 0xC21,     // Vector data type register
  vlenb: 0xC22,     // VLEN/8 (vector register length in bytes)
} as const;

export type CSRAddress = (typeof CSR)[keyof typeof CSR];

/**
 * Look up CSR address by name.
 * Returns undefined if CSR name is not recognized.
 */
export function lookupCSRAddress(name: string): number | undefined {
  const lowerName = name.toLowerCase();
  const csrEntry = Object.entries(CSR).find(([key]) => key.toLowerCase() === lowerName);
  return csrEntry ? csrEntry[1] : undefined;
}

/**
 * Check if a name is a valid CSR.
 */
export function isCSRName(name: string): boolean {
  return lookupCSRAddress(name) !== undefined;
}

/**
 * Get CSR name from address.
 * Returns undefined if address doesn't match a known CSR.
 */
export function getCSRName(address: number): string | undefined {
  for (const [name, addr] of Object.entries(CSR)) {
    if (addr === address) {
      return name;
    }
  }
  return undefined;
}

/**
 * CSR access permissions.
 */
export const CSRAccess = {
  URW: 0b00, // User Read/Write
  URO: 0b01, // User Read-Only
  SRW: 0b10, // Supervisor Read/Write
  MRW: 0b11, // Machine Read/Write
} as const;

/**
 * Get privilege level required to access a CSR.
 */
export function getCSRPrivilege(addr: number): number {
  return (addr >> 8) & 0x3;
}

/**
 * Check if CSR is read-only.
 */
export function isCSRReadOnly(addr: number): boolean {
  return ((addr >> 10) & 0x3) === 0x3;
}

/**
 * MISA extension bits.
 */
export const MISAExtension = {
  A: 1 << 0,  // Atomic extension
  B: 1 << 1,  // Bit-Manipulation extension
  C: 1 << 2,  // Compressed extension
  D: 1 << 3,  // Double-precision floating-point extension
  E: 1 << 4,  // RV32E base ISA
  F: 1 << 5,  // Single-precision floating-point extension
  G: 1 << 6,  // Reserved
  H: 1 << 7,  // Hypervisor extension
  I: 1 << 8,  // RV32I/64I/128I base ISA
  J: 1 << 9,  // Reserved
  K: 1 << 10, // Reserved
  L: 1 << 11, // Reserved
  M: 1 << 12, // Integer Multiply/Divide extension
  N: 1 << 13, // User-level interrupts
  O: 1 << 14, // Reserved
  P: 1 << 15, // Packed-SIMD extension
  Q: 1 << 16, // Quad-precision floating-point extension
  R: 1 << 17, // Reserved
  S: 1 << 18, // Supervisor mode
  T: 1 << 19, // Reserved
  U: 1 << 20, // User mode
  V: 1 << 21, // Vector extension
  W: 1 << 22, // Reserved
  X: 1 << 23, // Non-standard extensions
  Y: 1 << 24, // Reserved
  Z: 1 << 25, // Reserved
} as const;

/**
 * MISA value for RV64GCV (per spec).
 */
export const MISA_RV64GCV =
  (2n << 62n) |                              // MXL = 2 (64-bit)
  BigInt(MISAExtension.I) |                  // Base integer
  BigInt(MISAExtension.M) |                  // Multiply/Divide
  BigInt(MISAExtension.A) |                  // Atomics
  BigInt(MISAExtension.F) |                  // Single-precision FP
  BigInt(MISAExtension.D) |                  // Double-precision FP
  BigInt(MISAExtension.C) |                  // Compressed
  BigInt(MISAExtension.S) |                  // Supervisor mode
  BigInt(MISAExtension.U) |                  // User mode
  BigInt(MISAExtension.V);                   // Vector

/**
 * MSTATUS fields.
 */
export const MStatusField = {
  SD: 63,     // State Dirty (read-only, set if FS or VS is dirty)
  MBE: 37,    // M-mode Big-Endian
  SBE: 36,    // S-mode Big-Endian
  SXL: 34,    // S-mode XLEN (bits 35:34)
  UXL: 32,    // U-mode XLEN (bits 33:32)
  TSR: 22,    // Trap SRET
  TW: 21,     // Timeout Wait
  TVM: 20,    // Trap Virtual Memory
  MXR: 19,    // Make eXecutable Readable
  SUM: 18,    // Supervisor User Memory access
  MPRV: 17,   // Modify PRiVilege
  XS: 15,     // User eXtension Status (bits 16:15)
  FS: 13,     // Floating-point Status (bits 14:13)
  MPP: 11,    // M-mode Previous Privilege (bits 12:11)
  VS: 9,      // Vector Status (bits 10:9)
  SPP: 8,     // S-mode Previous Privilege
  MPIE: 7,    // M-mode Prior Interrupt Enable
  UBE: 6,     // U-mode Big-Endian
  SPIE: 5,    // S-mode Prior Interrupt Enable
  MIE: 3,     // M-mode Interrupt Enable
  SIE: 1,     // S-mode Interrupt Enable
} as const;

/**
 * Status values for FS, VS, XS fields.
 */
export const StatusValue = {
  OFF: 0,     // All off
  INITIAL: 1, // None dirty or clean, some on
  CLEAN: 2,   // None dirty, some clean
  DIRTY: 3,   // Some dirty
} as const;

/**
 * Privilege levels.
 */
export const PrivilegeLevel = {
  USER: 0,
  SUPERVISOR: 1,
  HYPERVISOR: 2, // Reserved
  MACHINE: 3,
} as const;

/**
 * Trap causes for mcause/scause.
 */
export const TrapCause = {
  // Interrupts (bit 63 set)
  INTERRUPT_BIT: 1n << 63n,

  // Interrupt causes
  S_SOFTWARE_INTERRUPT: 1,
  M_SOFTWARE_INTERRUPT: 3,
  S_TIMER_INTERRUPT: 5,
  M_TIMER_INTERRUPT: 7,
  S_EXTERNAL_INTERRUPT: 9,
  M_EXTERNAL_INTERRUPT: 11,

  // Exception causes
  INSTRUCTION_ADDRESS_MISALIGNED: 0,
  INSTRUCTION_ACCESS_FAULT: 1,
  ILLEGAL_INSTRUCTION: 2,
  BREAKPOINT: 3,
  LOAD_ADDRESS_MISALIGNED: 4,
  LOAD_ACCESS_FAULT: 5,
  STORE_ADDRESS_MISALIGNED: 6,
  STORE_ACCESS_FAULT: 7,
  ECALL_FROM_U_MODE: 8,
  ECALL_FROM_S_MODE: 9,
  ECALL_FROM_M_MODE: 11,
  INSTRUCTION_PAGE_FAULT: 12,
  LOAD_PAGE_FAULT: 13,
  STORE_PAGE_FAULT: 15,
} as const;

/**
 * FCSR (Floating-Point Control and Status Register) fields.
 */
export const FCSRField = {
  NX: 0,  // Inexact
  UF: 1,  // Underflow
  OF: 2,  // Overflow
  DZ: 3,  // Divide by Zero
  NV: 4,  // Invalid Operation
  FRM: 5, // Rounding Mode (bits 7:5)
} as const;

/**
 * Vector vtype fields.
 */
export const VTypeField = {
  vill: 63,      // Illegal value
  vma: 7,        // Vector mask agnostic
  vta: 6,        // Vector tail agnostic
  vsew: 3,       // Selected element width (bits 5:3)
  vlmul: 0,      // Vector register group multiplier (bits 2:0)
} as const;

/**
 * VSEW (vector selected element width) values.
 */
export const VSEW = {
  E8: 0,   // 8-bit elements
  E16: 1,  // 16-bit elements
  E32: 2,  // 32-bit elements
  E64: 3,  // 64-bit elements
} as const;

/**
 * VLMUL (vector length multiplier) values.
 */
export const VLMUL = {
  M1: 0,      // LMUL = 1
  M2: 1,      // LMUL = 2
  M4: 2,      // LMUL = 4
  M8: 3,      // LMUL = 8
  MF8: 5,     // LMUL = 1/8
  MF4: 6,     // LMUL = 1/4
  MF2: 7,     // LMUL = 1/2
} as const;

/**
 * CSR storage for simulation.
 */
export interface CSRState {
  [address: number]: bigint;
}

/**
 * Create initial CSR state with default values.
 */
export function createCSRState(): CSRState {
  const state: CSRState = {};

  // Initialize MISA with RV64GCV
  state[CSR.misa] = MISA_RV64GCV;

  // Initialize MSTATUS with FS and VS enabled
  state[CSR.mstatus] =
    (BigInt(StatusValue.INITIAL) << BigInt(MStatusField.FS)) |
    (BigInt(StatusValue.INITIAL) << BigInt(MStatusField.VS));

  // Initialize vector CSRs
  state[CSR.vlenb] = BigInt(256 / 8); // VLEN/8 = 32 bytes
  state[CSR.vtype] = 0n;
  state[CSR.vl] = 0n;
  state[CSR.vstart] = 0n;

  // Zero-initialize other commonly accessed CSRs
  state[CSR.fcsr] = 0n;
  state[CSR.cycle] = 0n;
  state[CSR.instret] = 0n;
  state[CSR.time] = 0n;

  return state;
}

/**
 * Read a CSR value.
 */
export function readCSR(state: CSRState, addr: number): bigint {
  return state[addr] ?? 0n;
}

/**
 * Write a CSR value.
 */
export function writeCSR(state: CSRState, addr: number, value: bigint): void {
  // Check if read-only
  if (isCSRReadOnly(addr)) {
    return; // Writes to read-only CSRs are ignored (or should raise exception)
  }

  // Handle special CSRs
  switch (addr) {
    case CSR.fflags:
      // Only lower 5 bits
      state[addr] = value & 0x1Fn;
      // Update fcsr
      state[CSR.fcsr] = (state[CSR.fcsr] ?? 0n) & ~0x1Fn | (value & 0x1Fn);
      break;

    case CSR.frm:
      // Only lower 3 bits
      state[addr] = value & 0x7n;
      // Update fcsr
      state[CSR.fcsr] = (state[CSR.fcsr] ?? 0n) & ~0xE0n | ((value & 0x7n) << 5n);
      break;

    case CSR.fcsr:
      // Only lower 8 bits
      state[addr] = value & 0xFFn;
      // Update fflags and frm
      state[CSR.fflags] = value & 0x1Fn;
      state[CSR.frm] = (value >> 5n) & 0x7n;
      break;

    case CSR.vcsr:
      // vxsat (bit 0) and vxrm (bits 2:1)
      state[addr] = value & 0x7n;
      state[CSR.vxsat] = value & 0x1n;
      state[CSR.vxrm] = (value >> 1n) & 0x3n;
      break;

    default:
      state[addr] = value;
  }
}
