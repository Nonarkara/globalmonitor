/**
 * Same-origin feed relay.
 *
 * Replaces the open proxy that the retired Fly app still serves at
 * https://globalmonitor.fly.dev/api/proxy/{get,raw}. fly.toml was removed
 * on 2026-09-03; do not redeploy that app. This module is the contract:
 *
 *   GET /api/proxy/get?url=<encoded>  → { contents, status: { url, content_type } }
 *   GET /api/proxy/raw?url=<encoded>  → upstream body
 *
 * The Fly relay fetched any URL. This one does not. Hosts are the feeds the
 * dashboards actually request (War Monitor RSS/JSON, Yahoo charts, Google
 * News). rsshub.app is pinned to /apnews/ because the rest of that host is
 * itself a proxy.
 */

const MAX_BYTES = 2_000_000;
const TIMEOUT_MS = 12_000;
const MAX_REDIRECTS = 3;
const CACHE_SECONDS = 180;

/** Hosts the relay will fetch. `pathPrefix` when set is required. */
export const FEED_PROXY_RULES = [
    { host: 'feeds.reuters.com' },
    { host: 'rsshub.app', pathPrefix: '/apnews/' },
    { host: 'news.yahoo.com' },
    { host: 'feeds.bbci.co.uk' },
    { host: 'www.aljazeera.com' },
    { host: 'www.theguardian.com' },
    { host: 'rss.cnn.com' },
    { host: 'rss.dw.com' },
    { host: 'www.france24.com' },
    { host: 'www.euronews.com' },
    { host: 'www.trtworld.com' },
    { host: 'news.google.com' },
    { host: 'api.reliefweb.int' },
    { host: 'api.acleddata.com' },
    { host: 'api.unhcr.org' },
    { host: 'query1.finance.yahoo.com' },
    { host: 'query2.finance.yahoo.com' },
    { host: 'opensky-network.org' },
    { host: 'api.hpc.tools' },
];

/**
 * Browsers that call this cross-origin. Same-origin dashboard fetches do not
 * need a CORS header; these are the other dashboards that still request the
 * relay by absolute URL (War Monitor) plus local Vite.
 */
export const FEED_PROXY_ORIGINS = new Set([
    'https://globalmonitor.nonarkara.org',
    'https://globalmonitor.pages.dev',
    'https://asia.nonarkara.org',
    'https://asiawatch.pages.dev',
    'https://global.nonarkara.org',
    'https://globalmonitor-me.pages.dev',
    'https://middleeast.nonarkara.org',
    'https://middleeast-monitor.pages.dev',
    'https://mem.nonarkara.org',
    'http://localhost:5180',
    'http://127.0.0.1:5180',
    'http://localhost:4173',
    'http://127.0.0.1:4173',
]);

const SAFE_TYPES = new Set([
    'text/xml',
    'application/xml',
    'application/rss+xml',
    'application/atom+xml',
    'application/rdf+xml',
    'application/json',
    'text/plain',
    'text/html',
    'application/xhtml+xml',
]);

const ruleFor = (hostname) => FEED_PROXY_RULES.find((rule) => rule.host === hostname);

const isIpLiteral = (hostname) =>
    hostname.includes(':') || /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname);

/**
 * @param {string} raw
 * @returns {{ ok: true, url: URL } | { ok: false, status: number, error: string }}
 */
export const inspectUpstream = (raw) => {
    let url;
    try {
        url = new URL(String(raw));
    } catch {
        return { ok: false, status: 400, error: 'url host not allowed' };
    }
    url.hash = '';
    if (url.username || url.password) {
        return { ok: false, status: 400, error: 'url host not allowed' };
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
        return { ok: false, status: 400, error: 'url host not allowed' };
    }
    const host = url.hostname;
    if (!host || isIpLiteral(host) || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
        return { ok: false, status: 400, error: 'url host not allowed' };
    }
    const rule = ruleFor(host);
    if (!rule) return { ok: false, status: 400, error: 'url host not allowed' };
    if (rule.pathPrefix && !url.pathname.startsWith(rule.pathPrefix)) {
        return { ok: false, status: 400, error: 'url host not allowed' };
    }
    if (url.port) {
        const defaultPort = url.protocol === 'https:' ? '443' : '80';
        if (url.port !== defaultPort) {
            return { ok: false, status: 400, error: 'url host not allowed' };
        }
    }
    return { ok: true, url };
};

export const feedProxyCorsHeaders = (request) => {
    const headers = { Vary: 'Origin' };
    const origin = request.headers.get('origin');
    if (origin && FEED_PROXY_ORIGINS.has(origin)) {
        headers['Access-Control-Allow-Origin'] = origin;
        headers['Access-Control-Allow-Methods'] = 'GET, OPTIONS';
        headers['Access-Control-Allow-Headers'] = 'Content-Type';
    }
    return headers;
};

const sanitizeContentType = (raw) => {
    const type = String(raw || '').split(';')[0].trim().toLowerCase();
    if (!SAFE_TYPES.has(type)) return 'text/plain; charset=utf-8';
    return `${type}; charset=utf-8`;
};

const jsonBody = (payload, status, request, meta = {}) => {
    const headers = {
        ...feedProxyCorsHeaders(request),
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Tech-Status': meta.status || 'offline',
        'X-Tech-Updated-At': meta.updatedAt || '',
        'X-Tech-Cache': meta.cache || 'miss',
        'X-Tech-Source': meta.source || '',
    };
    return new Response(JSON.stringify(payload), { status, headers });
};

const defaultCacheStore = () => {
    try {
        if (typeof caches !== 'undefined' && caches?.default) return caches.default;
    } catch {
        // Cache API is a Workers/Pages global. Node tests pass a store in.
    }
    return null;
};

const cacheRequestFor = (target) =>
    new Request(`https://feed-proxy.internal/v1?u=${encodeURIComponent(target)}`);

const readLimited = async (response) => {
    const declared = Number(response.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > MAX_BYTES) {
        await response.body?.cancel?.();
        return { ok: false, status: 502, error: 'Proxy fetch failed', message: 'upstream response too large' };
    }
    const buf = await response.arrayBuffer();
    if (buf.byteLength > MAX_BYTES) {
        return { ok: false, status: 502, error: 'Proxy fetch failed', message: 'upstream response too large' };
    }
    return {
        ok: true,
        text: new TextDecoder('utf-8').decode(buf),
        contentType: sanitizeContentType(response.headers.get('content-type')),
    };
};

const fetchUpstream = async (startHref, fetchImpl) => {
    let current = startHref;
    const seen = [];
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
        const inspected = inspectUpstream(current);
        if (!inspected.ok) return inspected;
        seen.push(inspected.url.toString());
        const response = await fetchImpl(inspected.url.toString(), {
            method: 'GET',
            redirect: 'manual',
            headers: {
                'user-agent': 'Mozilla/5.0 (compatible; GlobalMonitorFeedProxy/1.0; +https://globalmonitor.nonarkara.org)',
                accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, application/json, text/plain, */*;q=0.8',
                'accept-language': 'en-US,en;q=0.5',
            },
            signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (response.status >= 300 && response.status < 400) {
            const location = response.headers.get('location');
            await response.body?.cancel?.();
            if (!location || hop === MAX_REDIRECTS) {
                return { ok: false, status: 502, error: 'Proxy fetch failed', message: 'upstream redirect not allowed' };
            }
            current = new URL(location, inspected.url).toString();
            continue;
        }
        const body = await readLimited(response);
        if (!body.ok) return body;
        return {
            ok: true,
            text: body.text,
            contentType: body.contentType,
            finalUrl: inspected.url.toString(),
            hops: seen,
        };
    }
    return { ok: false, status: 502, error: 'Proxy fetch failed', message: 'upstream redirect not allowed' };
};

const fromCache = async (store, target) => {
    if (!store) return null;
    try {
        const hit = await store.match(cacheRequestFor(target));
        if (!hit) return null;
        return {
            text: await hit.text(),
            contentType: hit.headers.get('content-type') || 'text/plain; charset=utf-8',
        };
    } catch {
        return null;
    }
};

const storeCache = async (store, target, text, contentType) => {
    if (!store) return;
    try {
        await store.put(cacheRequestFor(target), new Response(text, {
            headers: {
                'content-type': contentType,
                'cache-control': `public, s-maxage=${CACHE_SECONDS}`,
            },
        }));
    } catch {
        // A cache write must not fail the feed.
    }
};

/**
 * @param {Request} request
 * @param {{ fetchImpl?: typeof fetch, cacheStore?: { match: Function, put: Function } | null }} [deps]
 */
export const handleFeedProxyRequest = async (request, deps = {}) => {
    if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: feedProxyCorsHeaders(request) });
    }
    if (request.method !== 'GET') {
        return jsonBody({ error: 'Method not allowed' }, 405, request);
    }

    const url = new URL(request.url);
    const mode = url.pathname === '/api/proxy/raw' ? 'raw' : url.pathname === '/api/proxy/get' ? 'get' : null;
    if (!mode) {
        return jsonBody({ error: 'Not found' }, 404, request);
    }

    const target = url.searchParams.get('url');
    if (!target) {
        return jsonBody({ error: 'Missing ?url= parameter' }, 400, request);
    }

    const inspected = inspectUpstream(target);
    if (!inspected.ok) {
        return jsonBody({ error: inspected.error }, inspected.status, request);
    }

    const fetchImpl = deps.fetchImpl || fetch;
    const store = deps.cacheStore === undefined ? defaultCacheStore() : deps.cacheStore;
    const targetKey = inspected.url.toString();

    let payload = await fromCache(store, targetKey);
    let cache = payload ? 'hit' : 'miss';
    if (!payload) {
        let fetched;
        try {
            fetched = await fetchUpstream(targetKey, fetchImpl);
        } catch (error) {
            const message = error?.name === 'TimeoutError' ? 'upstream timed out' : 'upstream request failed';
            return jsonBody({ error: 'Proxy fetch failed', message }, 502, request);
        }
        if (!fetched.ok) {
            return jsonBody(
                { error: fetched.error || 'Proxy fetch failed', message: fetched.message },
                fetched.status || 502,
                request
            );
        }
        payload = { text: fetched.text, contentType: fetched.contentType };
        await storeCache(store, targetKey, payload.text, payload.contentType);
    }

    const cors = feedProxyCorsHeaders(request);
    if (mode === 'raw') {
        return new Response(payload.text, {
            status: 200,
            headers: {
                ...cors,
                'Content-Type': payload.contentType,
                'Cache-Control': `public, max-age=60, s-maxage=${CACHE_SECONDS}`,
            },
        });
    }

    return new Response(JSON.stringify({
        contents: payload.text,
        status: { url: targetKey, content_type: payload.contentType },
    }), {
        status: 200,
        headers: {
            ...cors,
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': `public, max-age=60, s-maxage=${CACHE_SECONDS}`,
            'X-Tech-Status': 'live',
            'X-Tech-Updated-At': new Date().toISOString(),
            'X-Tech-Cache': cache,
            'X-Tech-Source': 'feed-proxy',
        },
    });
};
