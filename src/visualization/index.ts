// ABOUTME: Visualization module exports for rendering infrastructure.
// ABOUTME: Re-exports scene, rendering, camera, animation, events, metrics, LOD, and culling components.

// Core visualization
export * from './core/SceneManager';
export * from './core/RenderManager';

// Rendering
export * from './rendering/GateRenderer';
export * from './rendering/WireRenderer';

// Camera
export * from './camera/CameraController';

// Animation system (Phase 1)
export * from './animation/EasingFunctions';
export * from './animation/Tween';
export * from './animation/AnimationSystem';

// Simulation event bridge (Phase 1)
export * from './events/SimulationEventBridge';

// Metrics aggregation (Phase 1)
export * from './metrics/MetricsAggregator';

// LOD system (Phase 2)
export * from './lod/LODManager';
export * from './lod/MeshLODGenerator';
export * from './lod/LODGateRenderer';

// Frustum culling (Phase 2)
export * from './culling/FrustumCuller';

// Pipeline visualization (Phase 3)
export * from './pipeline/TokenPool';
export * from './pipeline/PipelineLayout';
export * from './pipeline/InstructionTokenRenderer';

// Branch misprediction effects (Phase 4)
export * from './effects/BranchFlushAnimator';
export * from './rendering/SpeculativeStateRenderer';

// Cache & memory visualization (Phase 5)
export * from './memory/CacheLatencyAnimator';
export * from './memory/CacheStructureRenderer';

// Advanced visualizations (Phase 6)
export * from './overlay/ThermalHeatmapOverlay';
export * from './ooo/ROBDependencyGraph';
export * from './ooo/WakeupNetworkRenderer';
export * from './vector/VectorLaneRenderer';

// Display visualization
export * from './display/MonitorMesh';
