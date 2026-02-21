// ABOUTME: Manages WebGPU compute pipeline creation and dispatch for gate simulation.
// ABOUTME: Handles shader compilation, bind group setup, and workgroup dispatching.

import { WebGPUContext } from './WebGPUContext';

export interface ComputePipelineConfig {
  shaderCode: string;
  entryPoint: string;
  bindGroupLayouts: GPUBindGroupLayoutDescriptor[];
  constants?: Record<string, number>;
}

export class ComputePipeline {
  private ctx: WebGPUContext;
  private pipeline: GPUComputePipeline;
  private pipelineLayout: GPUPipelineLayout;
  private bindGroupLayouts: GPUBindGroupLayout[];

  private constructor(
    ctx: WebGPUContext,
    pipeline: GPUComputePipeline,
    pipelineLayout: GPUPipelineLayout,
    bindGroupLayouts: GPUBindGroupLayout[]
  ) {
    this.ctx = ctx;
    this.pipeline = pipeline;
    this.pipelineLayout = pipelineLayout;
    this.bindGroupLayouts = bindGroupLayouts;
  }

  static create(ctx: WebGPUContext, config: ComputePipelineConfig): ComputePipeline {
    const shaderModule = ctx.createShaderModule({
      code: config.shaderCode,
    });

    const bindGroupLayouts = config.bindGroupLayouts.map((desc) =>
      ctx.createBindGroupLayout(desc)
    );

    const pipelineLayout = ctx.device.createPipelineLayout({
      bindGroupLayouts,
    });

    const pipeline = ctx.createComputePipeline({
      layout: pipelineLayout,
      compute: {
        module: shaderModule,
        entryPoint: config.entryPoint,
        constants: config.constants,
      },
    });

    return new ComputePipeline(ctx, pipeline, pipelineLayout, bindGroupLayouts);
  }

  createBindGroup(index: number, entries: GPUBindGroupEntry[]): GPUBindGroup {
    const layout = this.bindGroupLayouts[index];
    if (!layout) {
      throw new Error(`No bind group layout at index ${index}`);
    }

    return this.ctx.createBindGroup({
      layout,
      entries,
    });
  }

  dispatch(
    encoder: GPUCommandEncoder,
    bindGroups: GPUBindGroup[],
    workgroupCountX: number,
    workgroupCountY = 1,
    workgroupCountZ = 1
  ): void {
    const pass = encoder.beginComputePass();
    pass.setPipeline(this.pipeline);

    for (let i = 0; i < bindGroups.length; i++) {
      pass.setBindGroup(i, bindGroups[i]!);
    }

    pass.dispatchWorkgroups(workgroupCountX, workgroupCountY, workgroupCountZ);
    pass.end();
  }

  getBindGroupLayout(index: number): GPUBindGroupLayout {
    const layout = this.bindGroupLayouts[index];
    if (!layout) {
      throw new Error(`No bind group layout at index ${index}`);
    }
    return layout;
  }

  getPipeline(): GPUComputePipeline {
    return this.pipeline;
  }
}
