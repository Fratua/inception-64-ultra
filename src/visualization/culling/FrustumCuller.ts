// ABOUTME: Efficient frustum culling using Bounding Volume Hierarchy (BVH).
// ABOUTME: Enables rendering millions of gates by culling non-visible objects.

import * as THREE from 'three/webgpu';

/**
 * A node in the BVH tree.
 */
interface BVHNode {
  /** Bounding box for this node and all children */
  bounds: THREE.Box3;
  /** Left child node (null for leaf nodes) */
  left: BVHNode | null;
  /** Right child node (null for leaf nodes) */
  right: BVHNode | null;
  /** Gate IDs contained in this leaf node (empty for internal nodes) */
  gateIds: number[];
  /** Depth in the tree */
  depth: number;
}

/**
 * Item to be inserted into the BVH.
 */
export interface BVHItem {
  /** Unique identifier */
  id: number;
  /** Position in world space */
  position: THREE.Vector3;
  /** Bounding radius */
  radius: number;
}

/**
 * Result of a culling query.
 */
export interface CullingResult {
  /** IDs of visible items */
  visibleIds: number[];
  /** IDs of culled items */
  culledIds: number[];
  /** Number of BVH nodes tested */
  nodesTested: number;
  /** Time spent culling (ms) */
  cullingTimeMs: number;
}

/**
 * Statistics about the BVH structure.
 */
export interface BVHStats {
  /** Total number of nodes */
  totalNodes: number;
  /** Maximum depth */
  maxDepth: number;
  /** Total number of items */
  totalItems: number;
  /** Average items per leaf */
  avgItemsPerLeaf: number;
  /** Time to build (ms) */
  buildTimeMs: number;
}

/**
 * Options for the frustum culler.
 */
export interface FrustumCullerOptions {
  /** Maximum items per leaf node before splitting */
  maxItemsPerLeaf?: number;
  /** Maximum tree depth */
  maxDepth?: number;
  /** Expansion factor for bounding boxes (safety margin) */
  boundsExpansion?: number;
}

const DEFAULT_OPTIONS: Required<FrustumCullerOptions> = {
  maxItemsPerLeaf: 64,
  maxDepth: 20,
  boundsExpansion: 0.01,
};

/**
 * Frustum culler using Bounding Volume Hierarchy for efficient spatial queries.
 * Supports both frustum culling and general spatial queries.
 */
export class FrustumCuller {
  private options: Required<FrustumCullerOptions>;
  private root: BVHNode | null = null;
  private itemPositions: Map<number, THREE.Vector3> = new Map();
  private itemRadii: Map<number, number> = new Map();

  // Cached frustum for culling
  private frustum: THREE.Frustum = new THREE.Frustum();
  private projScreenMatrix: THREE.Matrix4 = new THREE.Matrix4();

  // Statistics
  private stats: BVHStats = {
    totalNodes: 0,
    maxDepth: 0,
    totalItems: 0,
    avgItemsPerLeaf: 0,
    buildTimeMs: 0,
  };

  // Reusable objects for performance
  private tempBox: THREE.Box3 = new THREE.Box3();
  private tempSphere: THREE.Sphere = new THREE.Sphere();

  constructor(options: FrustumCullerOptions = {}) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
  }

  /**
   * Build the BVH from a list of items.
   */
  build(items: BVHItem[]): void {
    const startTime = performance.now();

    // Store item data
    this.itemPositions.clear();
    this.itemRadii.clear();
    for (const item of items) {
      this.itemPositions.set(item.id, item.position.clone());
      this.itemRadii.set(item.id, item.radius);
    }

    // Build the tree
    this.root = this.buildNode(items, 0);

    // Update stats
    this.stats.buildTimeMs = performance.now() - startTime;
    this.stats.totalItems = items.length;
    this.updateStats();
  }

  /**
   * Recursively build a BVH node.
   */
  private buildNode(items: BVHItem[], depth: number): BVHNode | null {
    if (items.length === 0) {
      return null;
    }

    // Calculate bounding box for all items
    const bounds = new THREE.Box3();
    for (const item of items) {
      this.tempSphere.set(item.position, item.radius);
      this.tempBox.setFromCenterAndSize(
        item.position,
        new THREE.Vector3(item.radius * 2, item.radius * 2, item.radius * 2)
      );
      bounds.union(this.tempBox);
    }

    // Expand bounds slightly for safety
    bounds.expandByScalar(this.options.boundsExpansion);

    // Create leaf node if we've reached limits
    if (items.length <= this.options.maxItemsPerLeaf || depth >= this.options.maxDepth) {
      return {
        bounds,
        left: null,
        right: null,
        gateIds: items.map(item => item.id),
        depth,
      };
    }

    // Find the longest axis to split on
    const size = new THREE.Vector3();
    bounds.getSize(size);
    let splitAxis: 'x' | 'y' | 'z' = 'x';
    if (size.y > size.x && size.y > size.z) splitAxis = 'y';
    else if (size.z > size.x && size.z > size.y) splitAxis = 'z';

    // Sort items by position on split axis
    const sortedItems = [...items].sort((a, b) => {
      const aVal = a.position[splitAxis];
      const bVal = b.position[splitAxis];
      return aVal - bVal;
    });

    // Split at median
    const midIndex = Math.floor(sortedItems.length / 2);
    const leftItems = sortedItems.slice(0, midIndex);
    const rightItems = sortedItems.slice(midIndex);

    // Handle edge case where all items are at the same position
    if (leftItems.length === 0 || rightItems.length === 0) {
      return {
        bounds,
        left: null,
        right: null,
        gateIds: items.map(item => item.id),
        depth,
      };
    }

    // Recursively build children
    return {
      bounds,
      left: this.buildNode(leftItems, depth + 1),
      right: this.buildNode(rightItems, depth + 1),
      gateIds: [],
      depth,
    };
  }

  /**
   * Update BVH statistics.
   */
  private updateStats(): void {
    this.stats.totalNodes = 0;
    this.stats.maxDepth = 0;
    let leafCount = 0;
    let totalLeafItems = 0;

    const countNodes = (node: BVHNode | null): void => {
      if (!node) return;
      this.stats.totalNodes++;
      this.stats.maxDepth = Math.max(this.stats.maxDepth, node.depth);

      if (node.gateIds.length > 0) {
        leafCount++;
        totalLeafItems += node.gateIds.length;
      }

      countNodes(node.left);
      countNodes(node.right);
    };

    countNodes(this.root);
    this.stats.avgItemsPerLeaf = leafCount > 0 ? totalLeafItems / leafCount : 0;
  }

  /**
   * Update the frustum from a camera.
   */
  updateFrustum(camera: THREE.Camera): void {
    camera.updateMatrixWorld();

    if (camera instanceof THREE.PerspectiveCamera || camera instanceof THREE.OrthographicCamera) {
      this.projScreenMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      this.frustum.setFromProjectionMatrix(this.projScreenMatrix);
    }
  }

  /**
   * Perform frustum culling and return visible item IDs.
   */
  cull(camera: THREE.Camera): CullingResult {
    const startTime = performance.now();

    this.updateFrustum(camera);

    const visibleIds: number[] = [];
    const culledIds: number[] = [];
    let nodesTested = 0;

    const cullNode = (node: BVHNode | null): void => {
      if (!node) return;
      nodesTested++;

      // Test node bounds against frustum
      if (!this.frustum.intersectsBox(node.bounds)) {
        // Entire subtree is culled - add all gate IDs to culled list
        this.collectAllIds(node, culledIds);
        return;
      }

      // If leaf node, test individual items
      if (node.gateIds.length > 0) {
        for (const id of node.gateIds) {
          const position = this.itemPositions.get(id);
          const radius = this.itemRadii.get(id) ?? 1;

          if (position) {
            this.tempSphere.set(position, radius);
            if (this.frustum.intersectsSphere(this.tempSphere)) {
              visibleIds.push(id);
            } else {
              culledIds.push(id);
            }
          }
        }
        return;
      }

      // Recurse into children
      cullNode(node.left);
      cullNode(node.right);
    };

    cullNode(this.root);

    return {
      visibleIds,
      culledIds,
      nodesTested,
      cullingTimeMs: performance.now() - startTime,
    };
  }

  /**
   * Collect all IDs from a subtree.
   */
  private collectAllIds(node: BVHNode | null, ids: number[]): void {
    if (!node) return;

    if (node.gateIds.length > 0) {
      ids.push(...node.gateIds);
      return;
    }

    this.collectAllIds(node.left, ids);
    this.collectAllIds(node.right, ids);
  }

  /**
   * Query items within a sphere.
   */
  queryBySphere(center: THREE.Vector3, radius: number): number[] {
    const result: number[] = [];
    const querySphere = new THREE.Sphere(center, radius);

    const queryNode = (node: BVHNode | null): void => {
      if (!node) return;

      // Test node bounds against query sphere
      if (!querySphere.intersectsBox(node.bounds)) {
        return;
      }

      // If leaf node, test individual items
      if (node.gateIds.length > 0) {
        for (const id of node.gateIds) {
          const position = this.itemPositions.get(id);
          const itemRadius = this.itemRadii.get(id) ?? 1;

          if (position) {
            const distance = center.distanceTo(position);
            if (distance <= radius + itemRadius) {
              result.push(id);
            }
          }
        }
        return;
      }

      // Recurse into children
      queryNode(node.left);
      queryNode(node.right);
    };

    queryNode(this.root);
    return result;
  }

  /**
   * Query items within a box.
   */
  queryByBox(box: THREE.Box3): number[] {
    const result: number[] = [];

    const queryNode = (node: BVHNode | null): void => {
      if (!node) return;

      // Test node bounds against query box
      if (!box.intersectsBox(node.bounds)) {
        return;
      }

      // If leaf node, test individual items
      if (node.gateIds.length > 0) {
        for (const id of node.gateIds) {
          const position = this.itemPositions.get(id);
          if (position && box.containsPoint(position)) {
            result.push(id);
          }
        }
        return;
      }

      // Recurse into children
      queryNode(node.left);
      queryNode(node.right);
    };

    queryNode(this.root);
    return result;
  }

  /**
   * Find the nearest item to a point.
   */
  findNearest(point: THREE.Vector3, maxDistance: number = Infinity): { id: number; distance: number } | null {
    let nearestId: number | null = null;
    let nearestDistance = maxDistance;

    const searchNode = (node: BVHNode | null): void => {
      if (!node) return;

      // Check if this node could contain a closer item
      const distToBounds = node.bounds.distanceToPoint(point);
      if (distToBounds >= nearestDistance) {
        return;
      }

      // If leaf node, test individual items
      if (node.gateIds.length > 0) {
        for (const id of node.gateIds) {
          const position = this.itemPositions.get(id);
          if (position) {
            const distance = point.distanceTo(position);
            if (distance < nearestDistance) {
              nearestDistance = distance;
              nearestId = id;
            }
          }
        }
        return;
      }

      // Recurse into children, prioritizing the closer one
      if (node.left && node.right) {
        const leftDist = node.left.bounds.distanceToPoint(point);
        const rightDist = node.right.bounds.distanceToPoint(point);

        if (leftDist < rightDist) {
          searchNode(node.left);
          searchNode(node.right);
        } else {
          searchNode(node.right);
          searchNode(node.left);
        }
      } else {
        searchNode(node.left);
        searchNode(node.right);
      }
    };

    searchNode(this.root);

    return nearestId !== null ? { id: nearestId, distance: nearestDistance } : null;
  }

  /**
   * Get items within a distance from a point, sorted by distance.
   */
  findWithinDistance(point: THREE.Vector3, maxDistance: number, maxResults: number = Infinity): Array<{ id: number; distance: number }> {
    const results: Array<{ id: number; distance: number }> = [];

    const searchNode = (node: BVHNode | null): void => {
      if (!node) return;

      // Check if this node could contain items within distance
      const distToBounds = node.bounds.distanceToPoint(point);
      if (distToBounds > maxDistance) {
        return;
      }

      // If leaf node, test individual items
      if (node.gateIds.length > 0) {
        for (const id of node.gateIds) {
          const position = this.itemPositions.get(id);
          if (position) {
            const distance = point.distanceTo(position);
            if (distance <= maxDistance) {
              results.push({ id, distance });
            }
          }
        }
        return;
      }

      // Recurse into children
      searchNode(node.left);
      searchNode(node.right);
    };

    searchNode(this.root);

    // Sort by distance and limit results
    results.sort((a, b) => a.distance - b.distance);
    return results.slice(0, maxResults);
  }

  /**
   * Update a single item's position.
   * Note: For large batch updates, rebuild the entire tree.
   */
  updateItemPosition(id: number, position: THREE.Vector3): void {
    this.itemPositions.set(id, position.clone());
    // Note: This doesn't rebuild the BVH - for frequent updates,
    // consider rebuilding periodically or using a different structure
  }

  /**
   * Get statistics about the BVH.
   */
  getStats(): BVHStats {
    return { ...this.stats };
  }

  /**
   * Check if the BVH has been built.
   */
  isBuilt(): boolean {
    return this.root !== null;
  }

  /**
   * Get the total bounds of all items.
   */
  getTotalBounds(): THREE.Box3 {
    return this.root?.bounds.clone() ?? new THREE.Box3();
  }

  /**
   * Clear the BVH.
   */
  clear(): void {
    this.root = null;
    this.itemPositions.clear();
    this.itemRadii.clear();
    this.stats = {
      totalNodes: 0,
      maxDepth: 0,
      totalItems: 0,
      avgItemsPerLeaf: 0,
      buildTimeMs: 0,
    };
  }

  /**
   * Debug: Get a visualization of the BVH structure as boxes.
   */
  getDebugBoxes(maxDepth: number = 3): THREE.Box3[] {
    const boxes: THREE.Box3[] = [];

    const collectBoxes = (node: BVHNode | null): void => {
      if (!node || node.depth > maxDepth) return;
      boxes.push(node.bounds.clone());
      collectBoxes(node.left);
      collectBoxes(node.right);
    };

    collectBoxes(this.root);
    return boxes;
  }
}

/**
 * Singleton instance for global frustum culler.
 */
let globalFrustumCuller: FrustumCuller | null = null;

/**
 * Get the global frustum culler instance.
 */
export function getFrustumCuller(): FrustumCuller {
  if (!globalFrustumCuller) {
    globalFrustumCuller = new FrustumCuller();
  }
  return globalFrustumCuller;
}

/**
 * Reset the global frustum culler.
 */
export function resetFrustumCuller(): void {
  if (globalFrustumCuller) {
    globalFrustumCuller.clear();
    globalFrustumCuller = null;
  }
}
