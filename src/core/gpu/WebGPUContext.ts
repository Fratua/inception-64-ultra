// ABOUTME: Manages shared WebGPU device for both compute simulation and Three.js rendering.
// ABOUTME: Provides unified GPU resource management and error handling.

export interface WebGPUContextConfig {
  requiredFeatures?: GPUFeatureName[];
  requiredLimits?: Record<string, number>;
}

export class WebGPUContext {
  private static instance: WebGPUContext | null = null;

  readonly adapter: GPUAdapter;
  readonly device: GPUDevice;
  readonly preferredFormat: GPUTextureFormat;

  private constructor(
    adapter: GPUAdapter,
    device: GPUDevice,
    preferredFormat: GPUTextureFormat
  ) {
    this.adapter = adapter;
    this.device = device;
    this.preferredFormat = preferredFormat;
  }

  static async initialize(config: WebGPUContextConfig = {}): Promise<WebGPUContext> {
    if (WebGPUContext.instance) {
      return WebGPUContext.instance;
    }

    if (!navigator.gpu) {
      throw new Error('WebGPU is not supported in this browser');
    }

    // Note: powerPreference is currently ignored on Windows (Chrome bug)
    // Using default adapter selection
    const adapter = await navigator.gpu.requestAdapter();

    if (!adapter) {
      throw new Error('Failed to obtain WebGPU adapter');
    }

    console.log('WebGPU Adapter acquired');

    const requiredFeatures: GPUFeatureName[] = config.requiredFeatures ?? [];
    const requiredLimits: Record<string, number> = {
      maxStorageBufferBindingSize: 256 * 1024 * 1024, // 256 MB
      maxBufferSize: 256 * 1024 * 1024,
      maxComputeWorkgroupSizeX: 256,
      maxComputeWorkgroupSizeY: 256,
      maxComputeWorkgroupsPerDimension: 65535,
      ...config.requiredLimits,
    };

    const device = await adapter.requestDevice({
      requiredFeatures,
      requiredLimits,
    });

    device.lost.then((info) => {
      console.error('WebGPU device lost:', info.message);
      WebGPUContext.instance = null;
    });

    device.onuncapturederror = (event) => {
      console.error('WebGPU uncaptured error:', event.error);
    };

    const preferredFormat = navigator.gpu.getPreferredCanvasFormat();

    WebGPUContext.instance = new WebGPUContext(adapter, device, preferredFormat);
    return WebGPUContext.instance;
  }

  static getInstance(): WebGPUContext {
    if (!WebGPUContext.instance) {
      throw new Error('WebGPUContext not initialized. Call initialize() first.');
    }
    return WebGPUContext.instance;
  }

  static isAvailable(): boolean {
    return !!navigator.gpu;
  }

  createBuffer(descriptor: GPUBufferDescriptor): GPUBuffer {
    return this.device.createBuffer(descriptor);
  }

  createBindGroupLayout(descriptor: GPUBindGroupLayoutDescriptor): GPUBindGroupLayout {
    return this.device.createBindGroupLayout(descriptor);
  }

  createBindGroup(descriptor: GPUBindGroupDescriptor): GPUBindGroup {
    return this.device.createBindGroup(descriptor);
  }

  createShaderModule(descriptor: GPUShaderModuleDescriptor): GPUShaderModule {
    return this.device.createShaderModule(descriptor);
  }

  createComputePipeline(descriptor: GPUComputePipelineDescriptor): GPUComputePipeline {
    return this.device.createComputePipeline(descriptor);
  }

  createCommandEncoder(descriptor?: GPUCommandEncoderDescriptor): GPUCommandEncoder {
    return this.device.createCommandEncoder(descriptor);
  }

  submitCommands(commandBuffers: GPUCommandBuffer[]): void {
    this.device.queue.submit(commandBuffers);
  }

  async readBuffer(buffer: GPUBuffer, offset = 0, size?: number): Promise<ArrayBuffer> {
    const readSize = size ?? buffer.size - offset;

    const stagingBuffer = this.device.createBuffer({
      size: readSize,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });

    const encoder = this.device.createCommandEncoder();
    encoder.copyBufferToBuffer(buffer, offset, stagingBuffer, 0, readSize);
    this.device.queue.submit([encoder.finish()]);

    await stagingBuffer.mapAsync(GPUMapMode.READ);
    const data = stagingBuffer.getMappedRange().slice(0);
    stagingBuffer.unmap();
    stagingBuffer.destroy();

    return data;
  }

  writeBuffer(buffer: GPUBuffer, data: BufferSource | SharedArrayBuffer, offset = 0): void {
    this.device.queue.writeBuffer(buffer, offset, data as BufferSource);
  }

  destroy(): void {
    this.device.destroy();
    WebGPUContext.instance = null;
  }
}
