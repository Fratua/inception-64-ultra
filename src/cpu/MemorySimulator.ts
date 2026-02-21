// ABOUTME: JavaScript-backed memory simulator for CPU execution.
// ABOUTME: Provides 4GB addressable memory with configurable DRAM latency.

/**
 * DRAM command types matching the CPU's dram_cmd_type signal.
 */
export enum DramCommandType {
  READ = 0,
  WRITE = 1,
  READ_EXCLUSIVE = 2,
  WRITEBACK = 3,
  PREFETCH = 4,
}

/**
 * Memory region for address mapping.
 */
export interface MemoryRegion {
  name: string;
  baseAddress: bigint;
  size: bigint;
  data: Uint8Array;
  readable: boolean;
  writable: boolean;
  executable: boolean;
}

/**
 * Configuration for memory simulator.
 */
export interface MemorySimulatorConfig {
  /** Number of cycles for DRAM access latency (default: 100) */
  dramLatencyCycles: number;
  /** Size of a cache line in bytes (default: 64) */
  cacheLineSize: number;
  /** Total addressable memory in bytes (default: 4GB) */
  totalMemorySize: bigint;
}

const DEFAULT_CONFIG: MemorySimulatorConfig = {
  dramLatencyCycles: 100,
  cacheLineSize: 64,
  totalMemorySize: 0x1_0000_0000n, // 4GB
};

/**
 * Memory simulator that backs the CPU's DRAM interface.
 * Provides a JavaScript ArrayBuffer for memory storage and
 * responds to DRAM requests from the gate-level simulation.
 */
export class MemorySimulator {
  private config: MemorySimulatorConfig;
  private regions: Map<string, MemoryRegion> = new Map();

  // Track pending requests for latency modeling
  private pendingRequests: Array<{
    addr: bigint;
    cmdType: DramCommandType;
    cyclesRemaining: number;
    data?: Uint8Array;
    mask?: Uint8Array;
  }> = [];

  // Statistics
  private stats = {
    reads: 0,
    writes: 0,
    bytesRead: 0,
    bytesWritten: 0,
  };

  constructor(config: Partial<MemorySimulatorConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /**
   * Add a memory region with specific properties.
   */
  addRegion(
    name: string,
    baseAddress: bigint,
    size: bigint,
    options: { readable?: boolean; writable?: boolean; executable?: boolean } = {}
  ): MemoryRegion {
    const region: MemoryRegion = {
      name,
      baseAddress,
      size,
      data: new Uint8Array(Number(size)),
      readable: options.readable ?? true,
      writable: options.writable ?? true,
      executable: options.executable ?? false,
    };
    this.regions.set(name, region);
    return region;
  }

  /**
   * Load a program's text and data sections into memory.
   * Standard RISC-V convention: text at 0x80000000, data after text.
   */
  loadProgram(
    textSection: Uint8Array,
    dataSection: Uint8Array,
    textBase: bigint = 0x8000_0000n,
    dataBase?: bigint
  ): { textStart: bigint; textEnd: bigint; dataStart: bigint; dataEnd: bigint } {
    // Calculate data base if not provided (aligned after text)
    const textEnd = textBase + BigInt(textSection.length);
    const alignedDataBase = dataBase ?? ((textEnd + 0x1000n - 1n) & ~0xFFFn); // 4KB aligned

    // Create text region
    const textRegion = this.addRegion('text', textBase, BigInt(textSection.length), {
      readable: true,
      writable: false,
      executable: true,
    });
    textRegion.data.set(textSection);

    // Create data region (include some extra space for heap/stack)
    const dataSize = BigInt(Math.max(dataSection.length, 0x10000)); // At least 64KB
    const dataRegion = this.addRegion('data', alignedDataBase, dataSize, {
      readable: true,
      writable: true,
      executable: false,
    });
    dataRegion.data.set(dataSection);

    // Create stack region (typically at high addresses, growing down)
    const stackBase = 0x8010_0000n;
    const stackSize = 0x1_0000n; // 64KB stack
    this.addRegion('stack', stackBase, stackSize, {
      readable: true,
      writable: true,
      executable: false,
    });

    return {
      textStart: textBase,
      textEnd,
      dataStart: alignedDataBase,
      dataEnd: alignedDataBase + BigInt(dataSection.length),
    };
  }

  /**
   * Find the memory region containing an address.
   */
  private findRegion(addr: bigint): MemoryRegion | undefined {
    for (const region of this.regions.values()) {
      if (addr >= region.baseAddress && addr < region.baseAddress + region.size) {
        return region;
      }
    }
    return undefined;
  }

  /**
   * Read bytes from memory.
   */
  readBytes(addr: bigint, count: number): Uint8Array | null {
    const region = this.findRegion(addr);
    if (!region || !region.readable) {
      console.warn(`Memory read fault at 0x${addr.toString(16)}`);
      return null;
    }

    const offset = Number(addr - region.baseAddress);
    if (offset + count > region.data.length) {
      console.warn(`Memory read out of bounds at 0x${addr.toString(16)}`);
      return null;
    }

    this.stats.reads++;
    this.stats.bytesRead += count;

    return region.data.slice(offset, offset + count);
  }

  /**
   * Write bytes to memory.
   */
  writeBytes(addr: bigint, data: Uint8Array, mask?: Uint8Array): boolean {
    const region = this.findRegion(addr);
    if (!region || !region.writable) {
      console.warn(`Memory write fault at 0x${addr.toString(16)}`);
      return false;
    }

    const offset = Number(addr - region.baseAddress);
    if (offset + data.length > region.data.length) {
      console.warn(`Memory write out of bounds at 0x${addr.toString(16)}`);
      return false;
    }

    this.stats.writes++;
    this.stats.bytesWritten += data.length;

    if (mask) {
      // Byte-masked write
      for (let i = 0; i < data.length && i < mask.length; i++) {
        if (mask[i]) {
          region.data[offset + i] = data[i]!;
        }
      }
    } else {
      // Full write
      region.data.set(data, offset);
    }

    return true;
  }

  /**
   * Handle a DRAM request from the CPU.
   * Returns a 512-bit (64-byte) cache line.
   */
  handleDramRequest(addr: bigint, cmdType: DramCommandType): Uint8Array {
    // Align address to cache line boundary
    const alignedAddr = addr & ~BigInt(this.config.cacheLineSize - 1);
    const lineSize = this.config.cacheLineSize;

    switch (cmdType) {
      case DramCommandType.READ:
      case DramCommandType.READ_EXCLUSIVE:
      case DramCommandType.PREFETCH: {
        const data = this.readBytes(alignedAddr, lineSize);
        if (data) {
          return data;
        }
        // Return zeros for unmapped memory
        return new Uint8Array(lineSize);
      }

      default:
        // For other commands, return zeros
        return new Uint8Array(lineSize);
    }
  }

  /**
   * Handle a DRAM write request.
   * Data is 512 bits (64 bytes), mask specifies which bytes are valid.
   */
  handleDramWrite(addr: bigint, data: Uint8Array, mask: Uint8Array): void {
    // Align address to cache line boundary
    const alignedAddr = addr & ~BigInt(this.config.cacheLineSize - 1);
    this.writeBytes(alignedAddr, data, mask);
  }

  /**
   * Read a 64-bit value from memory (little-endian).
   */
  read64(addr: bigint): bigint | null {
    const bytes = this.readBytes(addr, 8);
    if (!bytes) return null;

    let value = 0n;
    for (let i = 0; i < 8; i++) {
      value |= BigInt(bytes[i]!) << BigInt(i * 8);
    }
    return value;
  }

  /**
   * Read a 32-bit value from memory (little-endian).
   */
  read32(addr: bigint): number | null {
    const bytes = this.readBytes(addr, 4);
    if (!bytes) return null;

    return (
      bytes[0]! |
      (bytes[1]! << 8) |
      (bytes[2]! << 16) |
      (bytes[3]! << 24)
    ) >>> 0;
  }

  /**
   * Write a 64-bit value to memory (little-endian).
   */
  write64(addr: bigint, value: bigint): boolean {
    const bytes = new Uint8Array(8);
    for (let i = 0; i < 8; i++) {
      bytes[i] = Number((value >> BigInt(i * 8)) & 0xFFn);
    }
    return this.writeBytes(addr, bytes);
  }

  /**
   * Write a 32-bit value to memory (little-endian).
   */
  write32(addr: bigint, value: number): boolean {
    const bytes = new Uint8Array(4);
    bytes[0] = value & 0xFF;
    bytes[1] = (value >> 8) & 0xFF;
    bytes[2] = (value >> 16) & 0xFF;
    bytes[3] = (value >> 24) & 0xFF;
    return this.writeBytes(addr, bytes);
  }

  /**
   * Get memory statistics.
   */
  getStats(): typeof this.stats {
    return { ...this.stats };
  }

  /**
   * Reset statistics.
   */
  resetStats(): void {
    this.stats = {
      reads: 0,
      writes: 0,
      bytesRead: 0,
      bytesWritten: 0,
    };
  }

  /**
   * Get all memory regions.
   */
  getRegions(): MemoryRegion[] {
    return Array.from(this.regions.values());
  }

  /**
   * Get a specific region by name.
   */
  getRegion(name: string): MemoryRegion | undefined {
    return this.regions.get(name);
  }

  /**
   * Dump memory contents for debugging.
   */
  dump(addr: bigint, count: number): string {
    const bytes = this.readBytes(addr, count);
    if (!bytes) return `<unmapped: 0x${addr.toString(16)}>`;

    const lines: string[] = [];
    for (let i = 0; i < bytes.length; i += 16) {
      const lineAddr = addr + BigInt(i);
      const hex = Array.from(bytes.slice(i, i + 16))
        .map(b => b.toString(16).padStart(2, '0'))
        .join(' ');
      const ascii = Array.from(bytes.slice(i, i + 16))
        .map(b => (b >= 0x20 && b < 0x7f) ? String.fromCharCode(b) : '.')
        .join('');
      lines.push(`${lineAddr.toString(16).padStart(16, '0')}: ${hex.padEnd(48)}  ${ascii}`);
    }
    return lines.join('\n');
  }

  /**
   * Clear all memory regions.
   */
  clear(): void {
    this.regions.clear();
    this.pendingRequests = [];
    this.resetStats();
  }
}
