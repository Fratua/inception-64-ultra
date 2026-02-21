// ABOUTME: Manages Three.js scene graph for circuit visualization.
// ABOUTME: Handles scene setup, lighting, LOD groups, and render targets.

import * as THREE from 'three/webgpu';
import { LODLevel } from '../lod/LODManager';

/**
 * Named scene layers for organization.
 */
export enum SceneLayer {
  DEFAULT = 0,
  GATES = 1,
  WIRES = 2,
  LABELS = 3,
  OVERLAY = 4,
  DEBUG = 5,
}

export class SceneManager {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  private ambientLight: THREE.AmbientLight;
  private directionalLight: THREE.DirectionalLight;

  // LOD group containers
  private lodGroups: Map<LODLevel, THREE.Group> = new Map();
  private layerGroups: Map<SceneLayer, THREE.Group> = new Map();

  constructor(container: HTMLElement) {
    // Create scene
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0a0a0f);

    // Create camera
    const aspect = container.clientWidth / container.clientHeight;
    this.camera = new THREE.PerspectiveCamera(60, aspect, 0.1, 10000);
    this.camera.position.set(50, 50, 100);
    this.camera.lookAt(0, 0, 0);

    // Setup lighting - using standard Three.js lights
    // Note: WebGPU renderer may show warnings but lighting still works
    this.ambientLight = new THREE.AmbientLight(0x404040, 0.5);
    this.scene.add(this.ambientLight);

    this.directionalLight = new THREE.DirectionalLight(0xffffff, 1.0);
    this.directionalLight.position.set(100, 100, 50);
    this.scene.add(this.directionalLight);

    // Add hemisphere light for better ambient
    const hemiLight = new THREE.HemisphereLight(0x8080ff, 0x404040, 0.4);
    this.scene.add(hemiLight);

    // Add grid helper for reference
    const gridHelper = new THREE.GridHelper(200, 50, 0x222233, 0x111122);
    gridHelper.position.y = -0.1;
    this.scene.add(gridHelper);

    // Initialize LOD groups
    this.initializeLODGroups();

    // Initialize layer groups
    this.initializeLayerGroups();
  }

  /**
   * Initialize LOD level groups.
   */
  private initializeLODGroups(): void {
    for (let level = LODLevel.LOD0_FULL; level <= LODLevel.LOD5_HEATMAP; level++) {
      const group = new THREE.Group();
      group.name = `LOD_${level}`;
      this.lodGroups.set(level as LODLevel, group);
      this.scene.add(group);
    }
  }

  /**
   * Initialize scene layer groups.
   */
  private initializeLayerGroups(): void {
    const layers = [
      SceneLayer.DEFAULT,
      SceneLayer.GATES,
      SceneLayer.WIRES,
      SceneLayer.LABELS,
      SceneLayer.OVERLAY,
      SceneLayer.DEBUG,
    ];

    for (const layer of layers) {
      const group = new THREE.Group();
      group.name = `Layer_${SceneLayer[layer]}`;
      group.layers.set(layer);
      this.layerGroups.set(layer, group);
      this.scene.add(group);
    }
  }

  /**
   * Get the group for a specific LOD level.
   */
  getLODGroup(level: LODLevel): THREE.Group {
    return this.lodGroups.get(level)!;
  }

  /**
   * Get the group for a specific scene layer.
   */
  getLayerGroup(layer: SceneLayer): THREE.Group {
    return this.layerGroups.get(layer)!;
  }

  /**
   * Add an object to a specific LOD group.
   */
  addToLOD(object: THREE.Object3D, level: LODLevel): void {
    const group = this.lodGroups.get(level);
    if (group) {
      group.add(object);
    }
  }

  /**
   * Remove an object from a LOD group.
   */
  removeFromLOD(object: THREE.Object3D, level: LODLevel): void {
    const group = this.lodGroups.get(level);
    if (group) {
      group.remove(object);
    }
  }

  /**
   * Add an object to a specific scene layer.
   */
  addToLayer(object: THREE.Object3D, layer: SceneLayer): void {
    const group = this.layerGroups.get(layer);
    if (group) {
      group.add(object);
      object.layers.set(layer);
    }
  }

  /**
   * Remove an object from a scene layer.
   */
  removeFromLayer(object: THREE.Object3D, layer: SceneLayer): void {
    const group = this.layerGroups.get(layer);
    if (group) {
      group.remove(object);
    }
  }

  /**
   * Set visibility of a LOD level.
   */
  setLODVisible(level: LODLevel, visible: boolean): void {
    const group = this.lodGroups.get(level);
    if (group) {
      group.visible = visible;
    }
  }

  /**
   * Set visibility of a scene layer.
   */
  setLayerVisible(layer: SceneLayer, visible: boolean): void {
    const group = this.layerGroups.get(layer);
    if (group) {
      group.visible = visible;
    }

    // Also update camera layers
    if (visible) {
      this.camera.layers.enable(layer);
    } else {
      this.camera.layers.disable(layer);
    }
  }

  /**
   * Enable all layers on the camera.
   */
  enableAllLayers(): void {
    this.camera.layers.enableAll();
  }

  /**
   * Get all objects in a LOD group.
   */
  getLODObjects(level: LODLevel): THREE.Object3D[] {
    const group = this.lodGroups.get(level);
    return group ? [...group.children] : [];
  }

  /**
   * Clear all objects from a LOD group.
   */
  clearLODGroup(level: LODLevel): void {
    const group = this.lodGroups.get(level);
    if (group) {
      while (group.children.length > 0) {
        group.remove(group.children[0]!);
      }
    }
  }

  /**
   * Clear all LOD groups.
   */
  clearAllLODGroups(): void {
    for (let level = LODLevel.LOD0_FULL; level <= LODLevel.LOD5_HEATMAP; level++) {
      this.clearLODGroup(level as LODLevel);
    }
  }

  handleResize(width: number, height: number): void {
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  add(object: THREE.Object3D): void {
    this.scene.add(object);
  }

  remove(object: THREE.Object3D): void {
    this.scene.remove(object);
  }

  clear(): void {
    // Remove all objects except lights and helpers
    const toRemove: THREE.Object3D[] = [];
    this.scene.traverse((object) => {
      if (
        !(object instanceof THREE.Light) &&
        !(object instanceof THREE.GridHelper) &&
        object !== this.scene
      ) {
        toRemove.push(object);
      }
    });

    for (const object of toRemove) {
      this.scene.remove(object);
    }
  }

  getWorldPosition(screenX: number, screenY: number, depth: number): THREE.Vector3 {
    const ndc = new THREE.Vector3(
      screenX * 2 - 1,
      -(screenY * 2 - 1),
      depth
    );
    ndc.unproject(this.camera);
    return ndc;
  }

  getScreenPosition(worldPosition: THREE.Vector3): THREE.Vector2 {
    const projected = worldPosition.clone().project(this.camera);
    return new THREE.Vector2(
      (projected.x + 1) / 2,
      (1 - projected.y) / 2
    );
  }
}
