// ABOUTME: Service worker for PWA offline support.
// ABOUTME: Caches assets and enables offline operation.

/// <reference lib="webworker" />

const SW_VERSION = '1.0.0';
const CACHE_NAME = `inception-64-ultra-v${SW_VERSION}`;

/**
 * Assets to cache immediately on install.
 */
const PRECACHE_ASSETS = [
  '/',
  '/index.html',
  '/manifest.json',
];

/**
 * Cache strategies.
 */
enum CacheStrategy {
  /** Cache first, fall back to network */
  CACHE_FIRST = 'cache-first',
  /** Network first, fall back to cache */
  NETWORK_FIRST = 'network-first',
  /** Network only (no caching) */
  NETWORK_ONLY = 'network-only',
  /** Cache only (no network) */
  CACHE_ONLY = 'cache-only',
  /** Stale while revalidate */
  STALE_WHILE_REVALIDATE = 'stale-while-revalidate',
}

/**
 * Route patterns and their cache strategies.
 */
const ROUTE_STRATEGIES: Array<{ pattern: RegExp; strategy: CacheStrategy }> = [
  // HTML pages - network first
  { pattern: /\.html$/, strategy: CacheStrategy.NETWORK_FIRST },
  // JavaScript and CSS - stale while revalidate
  { pattern: /\.(js|css)$/, strategy: CacheStrategy.STALE_WHILE_REVALIDATE },
  // Images and fonts - cache first
  { pattern: /\.(png|jpg|jpeg|gif|webp|svg|woff|woff2|ttf|eot)$/, strategy: CacheStrategy.CACHE_FIRST },
  // WASM modules - cache first (large, stable)
  { pattern: /\.wasm$/, strategy: CacheStrategy.CACHE_FIRST },
  // JSON - stale while revalidate
  { pattern: /\.json$/, strategy: CacheStrategy.STALE_WHILE_REVALIDATE },
];

declare const self: ServiceWorkerGlobalScope;

/**
 * Get cache strategy for a request.
 */
function getStrategy(request: Request): CacheStrategy {
  const url = new URL(request.url);

  for (const route of ROUTE_STRATEGIES) {
    if (route.pattern.test(url.pathname)) {
      return route.strategy;
    }
  }

  // Default to network first
  return CacheStrategy.NETWORK_FIRST;
}

/**
 * Cache-first strategy.
 */
async function cacheFirst(request: Request): Promise<Response> {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);

  if (cached) {
    return cached;
  }

  const response = await fetch(request);
  if (response.ok) {
    cache.put(request, response.clone());
  }
  return response;
}

/**
 * Network-first strategy.
 */
async function networkFirst(request: Request): Promise<Response> {
  const cache = await caches.open(CACHE_NAME);

  try {
    const response = await fetch(request);
    if (response.ok) {
      cache.put(request, response.clone());
    }
    return response;
  } catch {
    const cached = await cache.match(request);
    if (cached) {
      return cached;
    }
    throw new Error('Network error and no cache available');
  }
}

/**
 * Stale-while-revalidate strategy.
 */
async function staleWhileRevalidate(request: Request): Promise<Response> {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);

  // Revalidate in background
  const fetchPromise = fetch(request).then((response) => {
    if (response.ok) {
      cache.put(request, response.clone());
    }
    return response;
  });

  // Return cached if available, otherwise wait for network
  return cached ?? fetchPromise;
}

/**
 * Handle fetch with appropriate strategy.
 */
async function handleFetch(request: Request): Promise<Response> {
  const strategy = getStrategy(request);

  switch (strategy) {
    case CacheStrategy.CACHE_FIRST:
      return cacheFirst(request);
    case CacheStrategy.NETWORK_FIRST:
      return networkFirst(request);
    case CacheStrategy.STALE_WHILE_REVALIDATE:
      return staleWhileRevalidate(request);
    case CacheStrategy.CACHE_ONLY: {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(request);
      if (cached) return cached;
      throw new Error('Not in cache');
    }
    case CacheStrategy.NETWORK_ONLY:
      return fetch(request);
    default:
      return fetch(request);
  }
}

// Install event - precache assets
self.addEventListener('install', (event) => {
  console.log('[SW] Installing version', SW_VERSION);

  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      console.log('[SW] Precaching assets');
      return cache.addAll(PRECACHE_ASSETS);
    })
  );

  // Activate immediately
  self.skipWaiting();
});

// Activate event - clean up old caches
self.addEventListener('activate', (event) => {
  console.log('[SW] Activating version', SW_VERSION);

  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames
          .filter((name) => name.startsWith('inception-64-ultra-') && name !== CACHE_NAME)
          .map((name) => {
            console.log('[SW] Deleting old cache:', name);
            return caches.delete(name);
          })
      );
    })
  );

  // Take control of all pages
  self.clients.claim();
});

// Fetch event - serve from cache or network
self.addEventListener('fetch', (event) => {
  // Only handle GET requests
  if (event.request.method !== 'GET') {
    return;
  }

  // Skip cross-origin requests
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) {
    return;
  }

  event.respondWith(handleFetch(event.request));
});

// Message event - handle commands from main thread
self.addEventListener('message', (event) => {
  const data = event.data as { type: string; [key: string]: unknown };

  switch (data.type) {
    case 'SKIP_WAITING':
      self.skipWaiting();
      break;

    case 'GET_VERSION':
      event.ports[0]?.postMessage({ version: SW_VERSION });
      break;

    case 'CLEAR_CACHE':
      caches.delete(CACHE_NAME).then(() => {
        event.ports[0]?.postMessage({ success: true });
      });
      break;

    case 'CACHE_ASSETS':
      if (Array.isArray(data.assets)) {
        caches.open(CACHE_NAME).then((cache) => {
          return cache.addAll(data.assets as string[]);
        }).then(() => {
          event.ports[0]?.postMessage({ success: true });
        });
      }
      break;
  }
});

export {};
