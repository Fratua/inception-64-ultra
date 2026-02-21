// ABOUTME: CAD-style camera controls for circuit navigation.
// ABOUTME: Provides orbit (middle mouse), pan (right mouse), and zoom (scroll).

import * as THREE from 'three/webgpu';

export interface CameraControllerConfig {
  minDistance: number;
  maxDistance: number;
  panSpeed: number;
  rotateSpeed: number;
  zoomSpeed: number;
  enableDamping: boolean;
  dampingFactor: number;
}

const DEFAULT_CONFIG: CameraControllerConfig = {
  minDistance: 5,
  maxDistance: 1000,
  panSpeed: 1.0,
  rotateSpeed: 1.0,
  zoomSpeed: 1.0,
  enableDamping: true,
  dampingFactor: 0.1,
};

export class CameraController {
  private camera: THREE.PerspectiveCamera;
  private domElement: HTMLElement;
  private config: CameraControllerConfig;

  private target: THREE.Vector3 = new THREE.Vector3();
  private spherical: THREE.Spherical = new THREE.Spherical();
  private sphericalDelta: THREE.Spherical = new THREE.Spherical();
  private panOffset: THREE.Vector3 = new THREE.Vector3();

  private isOrbiting: boolean = false;
  private isPanning: boolean = false;
  private previousMousePosition: THREE.Vector2 = new THREE.Vector2();

  private enabled: boolean = true;

  constructor(
    camera: THREE.PerspectiveCamera,
    domElement: HTMLElement,
    config: Partial<CameraControllerConfig> = {}
  ) {
    this.camera = camera;
    this.domElement = domElement;
    this.config = { ...DEFAULT_CONFIG, ...config };

    // Initialize spherical coordinates from camera position
    this.updateSphericalFromCamera();

    // Bind event handlers
    this.onMouseDown = this.onMouseDown.bind(this);
    this.onMouseMove = this.onMouseMove.bind(this);
    this.onMouseUp = this.onMouseUp.bind(this);
    this.onWheel = this.onWheel.bind(this);
    this.onContextMenu = this.onContextMenu.bind(this);

    this.addEventListeners();
  }

  private addEventListeners(): void {
    this.domElement.addEventListener('mousedown', this.onMouseDown);
    this.domElement.addEventListener('mousemove', this.onMouseMove);
    this.domElement.addEventListener('mouseup', this.onMouseUp);
    this.domElement.addEventListener('mouseleave', this.onMouseUp);
    this.domElement.addEventListener('wheel', this.onWheel);
    this.domElement.addEventListener('contextmenu', this.onContextMenu);
  }

  private removeEventListeners(): void {
    this.domElement.removeEventListener('mousedown', this.onMouseDown);
    this.domElement.removeEventListener('mousemove', this.onMouseMove);
    this.domElement.removeEventListener('mouseup', this.onMouseUp);
    this.domElement.removeEventListener('mouseleave', this.onMouseUp);
    this.domElement.removeEventListener('wheel', this.onWheel);
    this.domElement.removeEventListener('contextmenu', this.onContextMenu);
  }

  private onMouseDown(event: MouseEvent): void {
    if (!this.enabled) return;

    event.preventDefault();

    // Middle mouse = orbit
    if (event.button === 1) {
      this.isOrbiting = true;
    }
    // Right mouse = pan
    else if (event.button === 2) {
      this.isPanning = true;
    }

    this.previousMousePosition.set(event.clientX, event.clientY);
  }

  private onMouseMove(event: MouseEvent): void {
    if (!this.enabled) return;

    const deltaX = event.clientX - this.previousMousePosition.x;
    const deltaY = event.clientY - this.previousMousePosition.y;

    if (this.isOrbiting) {
      this.handleOrbit(deltaX, deltaY);
    } else if (this.isPanning) {
      this.handlePan(deltaX, deltaY);
    }

    this.previousMousePosition.set(event.clientX, event.clientY);
  }

  private onMouseUp(event: MouseEvent): void {
    this.isOrbiting = false;
    this.isPanning = false;
  }

  private onWheel(event: WheelEvent): void {
    if (!this.enabled) return;

    event.preventDefault();

    const delta = event.deltaY > 0 ? 1.1 : 0.9;
    this.handleZoom(delta);
  }

  private onContextMenu(event: Event): void {
    event.preventDefault();
  }

  private handleOrbit(deltaX: number, deltaY: number): void {
    const factor = 0.005 * this.config.rotateSpeed;

    this.sphericalDelta.theta -= deltaX * factor;
    this.sphericalDelta.phi -= deltaY * factor;
  }

  private handlePan(deltaX: number, deltaY: number): void {
    const distance = this.spherical.radius;
    const factor = distance * 0.001 * this.config.panSpeed;

    // Get camera right and up vectors
    const right = new THREE.Vector3();
    const up = new THREE.Vector3();

    right.setFromMatrixColumn(this.camera.matrix, 0);
    up.setFromMatrixColumn(this.camera.matrix, 1);

    // Calculate pan offset
    const panX = right.multiplyScalar(-deltaX * factor);
    const panY = up.multiplyScalar(deltaY * factor);

    this.panOffset.add(panX).add(panY);
  }

  private handleZoom(factor: number): void {
    this.spherical.radius *= factor;
    this.spherical.radius = Math.max(
      this.config.minDistance,
      Math.min(this.config.maxDistance, this.spherical.radius)
    );
  }

  private updateSphericalFromCamera(): void {
    const offset = new THREE.Vector3();
    offset.copy(this.camera.position).sub(this.target);
    this.spherical.setFromVector3(offset);
  }

  update(): void {
    if (!this.enabled) return;

    // Apply damping to deltas
    if (this.config.enableDamping) {
      this.spherical.theta += this.sphericalDelta.theta * this.config.dampingFactor;
      this.spherical.phi += this.sphericalDelta.phi * this.config.dampingFactor;

      this.sphericalDelta.theta *= 1 - this.config.dampingFactor;
      this.sphericalDelta.phi *= 1 - this.config.dampingFactor;
    } else {
      this.spherical.theta += this.sphericalDelta.theta;
      this.spherical.phi += this.sphericalDelta.phi;

      this.sphericalDelta.set(0, 0, 0);
    }

    // Clamp phi to prevent flipping
    this.spherical.phi = Math.max(0.01, Math.min(Math.PI - 0.01, this.spherical.phi));

    // Apply pan offset
    this.target.add(this.panOffset);
    this.panOffset.set(0, 0, 0);

    // Update camera position from spherical
    const offset = new THREE.Vector3();
    offset.setFromSpherical(this.spherical);
    this.camera.position.copy(this.target).add(offset);
    this.camera.lookAt(this.target);
  }

  setTarget(target: THREE.Vector3): void {
    this.target.copy(target);
    this.updateSphericalFromCamera();
  }

  getTarget(): THREE.Vector3 {
    return this.target.clone();
  }

  setPosition(position: THREE.Vector3): void {
    this.camera.position.copy(position);
    this.updateSphericalFromCamera();
  }

  focusOnBounds(bounds: THREE.Box3): void {
    const center = new THREE.Vector3();
    bounds.getCenter(center);

    const size = new THREE.Vector3();
    bounds.getSize(size);
    const maxDim = Math.max(size.x, size.y, size.z);

    // Calculate distance to fit bounds in view
    const fov = this.camera.fov * (Math.PI / 180);
    const distance = maxDim / (2 * Math.tan(fov / 2)) * 1.5;

    this.setTarget(center);
    this.spherical.radius = distance;
    this.update();
  }

  /**
   * Focus camera on a set of gates by their positions.
   * Used for hierarchy navigation.
   */
  focusOnGates(positions: THREE.Vector3[]): void {
    if (positions.length === 0) return;

    const bounds = new THREE.Box3();
    for (const position of positions) {
      bounds.expandByPoint(position);
    }

    // Add padding
    bounds.expandByScalar(2);

    this.focusOnBounds(bounds);
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  dispose(): void {
    this.removeEventListeners();
  }
}
