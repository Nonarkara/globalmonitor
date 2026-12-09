/**
 * Service Worker — Offline/PWA support for Global Political Dashboard.
 * Caches the app shell and last-known API responses.
 * Government offices may have restricted or intermittent connectivity.
 */

const CACHE_NAME = 'asiawatch-v8-20261209-axiom-icon';
const PRIOR_APP_CACHES = new Set(['gpd-v8-20261019-non-slop', 'asiawatch-v8-20261207-offline-provenance', 'asiawatch-v8-20261207-cache-ownership']);
const PUBLIC_OFFLINE_READS = new Set([
    '/api/ticker', '/api/regional-news', '/api/firms', '/api/wind', '/api/air-quality',
    '/api/humanitarian', '/api/nga-warnings', '/api/quakes', '/api/sentiment',
    '/api/flights', '/api/vessels', '/api/acled', '/api/oil-prices', '/api/markets',
]);
const STATIC_ASSETS = [
    '/',
    '/index.html',
    '/pmua-logo.webp',
    '/depa-logo.png',
    '/smart-city-thailand-logo.svg',
    '/axiom-logo.png',
    '/retl-logo.svg'
];

// Cache static assets on install
self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then(cache => cache.addAll(STATIC_ASSETS))
            .then(() => self.skipWaiting())
    );
});

// Clean old caches on activate
self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then(keys =>
            Promise.all(keys.filter(k => PRIOR_APP_CACHES.has(k)).map(k => caches.delete(k)))
        ).then(() => self.clients.claim())
    );
});

const cacheResponse = async (request, response) => {
    if (!response || !response.ok) return response;
    try {
        const cache = await caches.open(CACHE_NAME);
        if (/\b(?:private|no-store)\b/i.test(response.headers.get('Cache-Control') || '')
            || response.headers.get('Vary') === '*') {
            await cache.delete(request);
        } else {
            await cache.put(request, response.clone());
        }
    } catch {
        // A storage failure must not hide a successful network response.
    }
    return response;
};

const matchOwned = (request) => caches.open(CACHE_NAME).then(cache => cache.match(request)).catch(() => undefined);

const offlineUnavailable = () => new Response(JSON.stringify({ ok: false, error: 'Offline; no reading available' }), {
    status: 503,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Tech-Status': 'unavailable' }
});

const offlineReading = async (request) => {
    const cached = await matchOwned(request);
    if (!cached) return offlineUnavailable();
    const headers = new Headers(cached.headers);
    const status = headers.get('X-Tech-Status');
    // Preserve explicit non-observation tiers; never replay as live.
    if (!status) headers.set('X-Tech-Status', 'unknown');
    else if (/^(live|cached|stale)$/i.test(status)) headers.set('X-Tech-Status', 'stale');
    headers.set('X-Tech-Cache', 'offline');
    headers.set('Cache-Control', 'no-store');
    return new Response(cached.body, { status: cached.status, statusText: cached.statusText, headers });
};

// Network-first for API and navigations; cache fallback only when offline.
self.addEventListener('fetch', (event) => {
    const { request } = event;
    const url = new URL(request.url);

    // Skip non-GET and all cross-origin requests. API routes are same-origin
    // via Pages Functions; only third-party fetches should bypass this worker.
    if (request.method !== 'GET') return;
    if (url.origin !== self.location.origin) return;

    // A health check is evidence of current reachability, never an offline reading.
    if (url.pathname === '/api/health' || url.pathname === '/api/health/') {
        event.respondWith(fetch(request, { cache: 'no-store' }).catch(offlineUnavailable));
        return;
    }

    // API requests: network-first with explicitly qualified offline cache fallback.
    if (url.pathname.startsWith('/api/')) {
        const publicRead = PUBLIC_OFFLINE_READS.has(url.pathname)
            && !request.headers.has('Authorization') && request.cache !== 'no-store';
        if (!publicRead) {
            event.respondWith(fetch(request).catch(offlineUnavailable));
            return;
        }
        event.respondWith(
            fetch(request)
                .then(response => cacheResponse(request, response))
                .catch(() => offlineReading(request))
        );
        return;
    }

    // Handle navigations after API routes so opening /api/health in a tab
    // remains a health probe rather than returning an offline HTML shell.
    if (request.mode === 'navigate' || url.pathname === '/' || url.pathname === '/index.html') {
        event.respondWith(
            fetch(request)
                .then(response => cacheResponse(request, response))
                .catch(() => matchOwned(request).then(cached => cached || matchOwned('/index.html')))
        );
        return;
    }

    // Hashed build assets (/assets/*): network-first so deploys never trap users on stale JS/CSS.
    if (url.pathname.startsWith('/assets/')) {
        event.respondWith(
            fetch(request)
                .then(response => cacheResponse(request, response))
                .catch(() => matchOwned(request))
        );
        return;
    }

    // Other static assets: cache-first with network fallback
    event.respondWith(
        matchOwned(request)
            .then(cached => cached || fetch(request).then(response => cacheResponse(request, response)))
    );
});
