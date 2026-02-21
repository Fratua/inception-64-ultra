// ABOUTME: Progressive asset loader for optimized initial load.
// ABOUTME: Prioritizes core assets and streams secondary content.

/**
 * Asset priority levels.
 */
export enum AssetPriority {
  /** Critical for initial render */
  CRITICAL = 0,
  /** Required for basic functionality */
  HIGH = 1,
  /** Nice to have but not essential */
  MEDIUM = 2,
  /** Background loading, lowest priority */
  LOW = 3,
}

/**
 * Asset types.
 */
export enum AssetType {
  JAVASCRIPT = 'js',
  CSS = 'css',
  WASM = 'wasm',
  JSON = 'json',
  IMAGE = 'image',
  FONT = 'font',
  BINARY = 'binary',
}

/**
 * Asset definition.
 */
export interface Asset {
  /** Unique identifier */
  id: string;
  /** URL to load from */
  url: string;
  /** Asset type */
  type: AssetType;
  /** Loading priority */
  priority: AssetPriority;
  /** Dependencies (other asset IDs) */
  dependencies?: string[];
  /** Optional size in bytes (for progress calculation) */
  size?: number;
}

/**
 * Loaded asset result.
 */
export interface LoadedAsset {
  /** Asset ID */
  id: string;
  /** Asset type */
  type: AssetType;
  /** Loaded data (type depends on asset type) */
  data: unknown;
  /** Load time in ms */
  loadTime: number;
}

/**
 * Loading progress.
 */
export interface LoadingProgress {
  /** Assets loaded count */
  loaded: number;
  /** Total assets count */
  total: number;
  /** Bytes loaded (if size known) */
  bytesLoaded: number;
  /** Total bytes (if size known) */
  bytesTotal: number;
  /** Current loading asset */
  current?: string;
  /** Percentage (0-100) */
  percentage: number;
}

/**
 * Asset loader events.
 */
export type AssetLoaderEvent =
  | { type: 'progress'; progress: LoadingProgress }
  | { type: 'asset-loaded'; asset: LoadedAsset }
  | { type: 'asset-error'; id: string; error: Error }
  | { type: 'complete'; assets: Map<string, LoadedAsset> }
  | { type: 'error'; error: Error };

/**
 * Asset loader event listener.
 */
export type AssetLoaderListener = (event: AssetLoaderEvent) => void;

/**
 * Asset loader configuration.
 */
export interface AssetLoaderConfig {
  /** Maximum concurrent downloads */
  maxConcurrent: number;
  /** Retry count on failure */
  retryCount: number;
  /** Retry delay in ms */
  retryDelay: number;
  /** Timeout per asset in ms */
  timeout: number;
  /** Use service worker cache */
  useCache: boolean;
}

/**
 * Default configuration.
 */
const DEFAULT_CONFIG: AssetLoaderConfig = {
  maxConcurrent: 4,
  retryCount: 3,
  retryDelay: 1000,
  timeout: 30000,
  useCache: true,
};

/**
 * Progressive Asset Loader.
 *
 * Features:
 * - Priority-based loading
 * - Dependency resolution
 * - Concurrent downloads with limit
 * - Progress reporting
 * - Retry on failure
 * - Service worker integration
 */
export class AssetLoader {
  private config: AssetLoaderConfig;
  private assets: Map<string, Asset> = new Map();
  private loaded: Map<string, LoadedAsset> = new Map();
  private loading: Set<string> = new Set();
  private failed: Set<string> = new Set();
  private listeners: AssetLoaderListener[] = [];
  private queue: Asset[] = [];
  private isLoading: boolean = false;

  constructor(config: Partial<AssetLoaderConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /**
   * Register assets for loading.
   */
  register(assets: Asset[]): void {
    for (const asset of assets) {
      this.assets.set(asset.id, asset);
    }
  }

  /**
   * Start loading all registered assets.
   */
  async loadAll(): Promise<Map<string, LoadedAsset>> {
    if (this.isLoading) {
      throw new Error('Loading already in progress');
    }

    this.isLoading = true;
    this.loaded.clear();
    this.loading.clear();
    this.failed.clear();

    // Sort by priority and build queue
    this.queue = [...this.assets.values()].sort((a, b) => a.priority - b.priority);

    // Load with concurrency limit
    await this.processQueue();

    this.isLoading = false;
    this.emit({ type: 'complete', assets: this.loaded });

    return this.loaded;
  }

  /**
   * Load specific assets by ID.
   */
  async load(ids: string[]): Promise<Map<string, LoadedAsset>> {
    const assets = ids
      .map((id) => this.assets.get(id))
      .filter((a): a is Asset => a !== undefined);

    this.queue = assets.sort((a, b) => a.priority - b.priority);
    await this.processQueue();

    const result = new Map<string, LoadedAsset>();
    for (const id of ids) {
      const loaded = this.loaded.get(id);
      if (loaded) {
        result.set(id, loaded);
      }
    }
    return result;
  }

  /**
   * Process the loading queue.
   */
  private async processQueue(): Promise<void> {
    while (this.queue.length > 0 || this.loading.size > 0) {
      // Fill up concurrent slots
      while (
        this.queue.length > 0 &&
        this.loading.size < this.config.maxConcurrent
      ) {
        const asset = this.findNextLoadable();
        if (!asset) break;

        this.queue = this.queue.filter((a) => a.id !== asset.id);
        this.loadAsset(asset);
      }

      // Wait for at least one to complete
      if (this.loading.size > 0) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    }
  }

  /**
   * Find next asset that can be loaded (dependencies satisfied).
   */
  private findNextLoadable(): Asset | undefined {
    return this.queue.find((asset) => {
      if (this.loading.has(asset.id)) return false;
      if (this.loaded.has(asset.id)) return false;

      // Check dependencies
      if (asset.dependencies) {
        for (const dep of asset.dependencies) {
          if (!this.loaded.has(dep)) {
            return false;
          }
        }
      }

      return true;
    });
  }

  /**
   * Load a single asset.
   */
  private async loadAsset(asset: Asset): Promise<void> {
    this.loading.add(asset.id);
    this.emitProgress();

    let attempt = 0;
    let lastError: Error | undefined;

    while (attempt < this.config.retryCount) {
      try {
        const startTime = performance.now();
        const data = await this.fetchAsset(asset);
        const loadTime = performance.now() - startTime;

        const loadedAsset: LoadedAsset = {
          id: asset.id,
          type: asset.type,
          data,
          loadTime,
        };

        this.loaded.set(asset.id, loadedAsset);
        this.loading.delete(asset.id);
        this.emit({ type: 'asset-loaded', asset: loadedAsset });
        this.emitProgress();
        return;
      } catch (error) {
        attempt++;
        lastError = error instanceof Error ? error : new Error(String(error));

        if (attempt < this.config.retryCount) {
          await new Promise((resolve) =>
            setTimeout(resolve, this.config.retryDelay)
          );
        }
      }
    }

    // All retries failed
    this.loading.delete(asset.id);
    this.failed.add(asset.id);
    this.emit({
      type: 'asset-error',
      id: asset.id,
      error: lastError ?? new Error('Unknown error'),
    });
    this.emitProgress();
  }

  /**
   * Fetch asset data.
   */
  private async fetchAsset(asset: Asset): Promise<unknown> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), this.config.timeout);

    try {
      const response = await fetch(asset.url, {
        signal: controller.signal,
        cache: this.config.useCache ? 'default' : 'no-store',
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      switch (asset.type) {
        case AssetType.JAVASCRIPT:
        case AssetType.CSS:
          return await response.text();

        case AssetType.JSON:
          return await response.json();

        case AssetType.WASM:
          return await response.arrayBuffer();

        case AssetType.IMAGE: {
          const blob = await response.blob();
          return URL.createObjectURL(blob);
        }

        case AssetType.FONT: {
          const buffer = await response.arrayBuffer();
          return buffer;
        }

        case AssetType.BINARY:
          return await response.arrayBuffer();

        default:
          return await response.blob();
      }
    } finally {
      clearTimeout(timeoutId);
    }
  }

  /**
   * Emit progress event.
   */
  private emitProgress(): void {
    let bytesLoaded = 0;
    let bytesTotal = 0;

    for (const asset of this.assets.values()) {
      if (asset.size) {
        bytesTotal += asset.size;
        if (this.loaded.has(asset.id)) {
          bytesLoaded += asset.size;
        }
      }
    }

    const loaded = this.loaded.size;
    const total = this.assets.size;
    const current = [...this.loading][0];

    this.emit({
      type: 'progress',
      progress: {
        loaded,
        total,
        bytesLoaded,
        bytesTotal,
        current,
        percentage: total > 0 ? (loaded / total) * 100 : 0,
      },
    });
  }

  /**
   * Get a loaded asset by ID.
   */
  get(id: string): LoadedAsset | undefined {
    return this.loaded.get(id);
  }

  /**
   * Check if an asset is loaded.
   */
  isLoaded(id: string): boolean {
    return this.loaded.has(id);
  }

  /**
   * Check if an asset failed to load.
   */
  isFailed(id: string): boolean {
    return this.failed.has(id);
  }

  /**
   * Get loading status.
   */
  getStatus(): { loading: boolean; loaded: number; total: number; failed: number } {
    return {
      loading: this.isLoading,
      loaded: this.loaded.size,
      total: this.assets.size,
      failed: this.failed.size,
    };
  }

  /**
   * Add event listener.
   */
  addEventListener(listener: AssetLoaderListener): void {
    this.listeners.push(listener);
  }

  /**
   * Remove event listener.
   */
  removeEventListener(listener: AssetLoaderListener): void {
    const index = this.listeners.indexOf(listener);
    if (index !== -1) {
      this.listeners.splice(index, 1);
    }
  }

  /**
   * Emit event.
   */
  private emit(event: AssetLoaderEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch (error) {
        console.error('Asset loader listener error:', error);
      }
    }
  }

  /**
   * Clear all loaded assets.
   */
  clear(): void {
    // Revoke any object URLs
    for (const asset of this.loaded.values()) {
      if (asset.type === AssetType.IMAGE && typeof asset.data === 'string') {
        URL.revokeObjectURL(asset.data);
      }
    }

    this.loaded.clear();
    this.failed.clear();
    this.loading.clear();
    this.queue = [];
  }

  /**
   * Preload assets for a specific feature.
   */
  async preloadFeature(
    featureId: string,
    assets: Asset[]
  ): Promise<Map<string, LoadedAsset>> {
    // Register with feature prefix
    const prefixedAssets = assets.map((a) => ({
      ...a,
      id: `${featureId}:${a.id}`,
    }));

    this.register(prefixedAssets);
    return this.load(prefixedAssets.map((a) => a.id));
  }
}

/**
 * Create an asset loader.
 */
export function createAssetLoader(
  config: Partial<AssetLoaderConfig> = {}
): AssetLoader {
  return new AssetLoader(config);
}

/**
 * Default asset manifest for the simulator.
 */
export const SIMULATOR_ASSETS: Asset[] = [
  // Critical - needed for initial render
  {
    id: 'main-css',
    url: '/assets/index.css',
    type: AssetType.CSS,
    priority: AssetPriority.CRITICAL,
  },
  {
    id: 'main-js',
    url: '/assets/index.js',
    type: AssetType.JAVASCRIPT,
    priority: AssetPriority.CRITICAL,
  },

  // High - core functionality
  {
    id: 'three-js',
    url: '/assets/three.js',
    type: AssetType.JAVASCRIPT,
    priority: AssetPriority.HIGH,
  },

  // Medium - enhanced features
  {
    id: 'monaco-editor',
    url: '/assets/monaco.js',
    type: AssetType.JAVASCRIPT,
    priority: AssetPriority.MEDIUM,
  },

  // Low - optional/background
  {
    id: 'audio-samples',
    url: '/assets/audio.json',
    type: AssetType.JSON,
    priority: AssetPriority.LOW,
  },
];
