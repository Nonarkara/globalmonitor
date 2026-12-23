import { installAxiosWorkerAdapter } from './axiosWorkerAdapter.mjs';
import {
    buildCopernicusUnavailablePayload,
    fetchCopernicusPreview,
    isCopernicusConfigured,
    parseCopernicusPreviewOptions
} from '../../server/lib/copernicus.mjs';
import { fetchBriefingPayload, fetchTickerPayload } from '../../server/lib/intelligence.mjs';
import { fetchMarketPayload } from '../../server/lib/marketData.mjs';
import { fetchFirmsPayload } from '../../server/lib/firms.mjs';
import { fetchWindField } from '../../server/lib/windField.mjs';
import { fetchJmaTyphoon } from '../../server/lib/jmaTyphoon.mjs';
import { fetchCityFeeds, fetchCityImage } from '../../server/lib/cityFeeds.mjs';
import { fetchAirQualityPayload } from '../../server/lib/airQuality.mjs';
import { computeEscalation } from '../../server/lib/escalation.mjs';
import { computeStrikeStats } from '../../server/lib/strikeStats.mjs';
import { fetchHumanitarianPayload } from '../../server/lib/humanitarian.mjs';
import { computeInfrastructureStatus } from '../../server/lib/infrastructure.mjs';
import { fetchGdeltSentiment, GdeltUnavailable } from '../../server/lib/gdelt.mjs';
import { fetchFlightsPayload } from '../../server/lib/flights.mjs';
import { fetchLiveMilitaryFlights, MIL_CACHE_TTL_MS } from '../../server/lib/militaryFlights.mjs';
import { FLIGHTS_CACHE_TTL_MS } from '../../server/lib/airplanesLive.mjs';
import { computeFrontStatus } from '../../server/lib/frontStatus.mjs';
import { fetchNgaWarnings } from '../../server/lib/ngaWarnings.mjs';
import { fetchUsgsQuakes } from '../../server/lib/usgsQuakes.mjs';
import { fetchAcledEvents } from '../../server/lib/acled.mjs';
import { fetchOilPriceTimeline } from '../../server/lib/eia.mjs';
import { searchStacScenes } from '../../server/lib/stacCatalog.mjs';
import { fetchLatestSar } from '../../server/lib/sarScenes.mjs';
import { searchPlanetaryComputer } from '../../server/lib/planetaryComputer.mjs';
import { listPresets as listEvalscriptPresets } from '../../server/lib/evalscripts.mjs';
import { probeCog, isAllowedCogUrl } from '../../server/lib/cogReader.mjs';
import { ingestRegionalNews, fetchArbitraryRssQuery } from '../../server/lib/regionalNewsIngest.mjs';
import { getRainviewerRadarTilesWorker as getRainviewerRadarTiles } from './rainviewerWorker.mjs';
import {
    isSupabaseEnabled,
    getSupabaseStatusMessage,
    upsertAcledEvents,
    upsertFirmsHotspots,
    upsertMarketQuotes,
    upsertSentimentReadings
} from '../../server/lib/supabase.mjs';
import { getSharedCache, recordHealth, useCached, getCacheEntries, getLoaderHealth } from './cache.mjs';
import { fetchVesselsPayload } from './vessels.mjs';
import { jsonResponse, optionsResponse } from './response.mjs';

// Must run before any loader calls axios (see axiosWorkerAdapter.mjs).
installAxiosWorkerAdapter();

const applyEnv = (env = {}) => {
    for (const [key, value] of Object.entries(env)) {
        if (value != null && value !== '') {
            process.env[key] = String(value);
        }
    }
};

const parseSourceIds = (searchParams) => {
    const raw = searchParams.get('sourceIds');
    if (!raw) return null;
    return raw.split(',').map((value) => value.trim()).filter(Boolean);
};

export const fetchFlightSnapshot = async (request, livePayload, next) => {
    const snapshotUrl = new URL('/data/flights/opensky-snapshot.geojson', request.url);
    const snapshotRequest = new Request(snapshotUrl, {
        headers: { accept: 'application/geo+json, application/json' },
    });
    const response = next
        ? await next(snapshotRequest)
        : await fetch(snapshotRequest, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) return livePayload;
    const snapshot = await response.json();
    if (!Array.isArray(snapshot?.features) || snapshot.features.length < 50) return livePayload;
    return {
        ...snapshot,
        meta: {
            ...snapshot.meta,
            source: 'opensky-snapshot',
            stale: true,
            liveError: livePayload?.meta?.error || 'Live flight providers unavailable',
        },
    };
};

export async function handleApiRequest(request, env, next) {
    applyEnv(env);

    if (request.method === 'OPTIONS') {
        return optionsResponse();
    }

    if (request.method !== 'GET') {
        return jsonResponse({ error: 'Method not allowed' }, 405, { status: 'offline' });
    }

    const url = new URL(request.url);
    const sourceIds = parseSourceIds(url.searchParams);
    const cache = getSharedCache();

    try {
        if (url.pathname === '/api/health') {
            return jsonResponse({
                ok: true,
                now: new Date().toISOString(),
                runtime: 'cloudflare-pages',
                cacheEntries: getCacheEntries(),
                loaderHealth: Object.fromEntries(getLoaderHealth().entries())
            });
        }

        if (url.pathname === '/api/supabase-health') {
            return jsonResponse({
                enabled: isSupabaseEnabled(),
                message: getSupabaseStatusMessage()
            });
        }

        if (url.pathname === '/api/ticker') {
            const result = await useCached(
                `ticker:${sourceIds?.join(',') || 'default'}`,
                180000,
                () => fetchTickerPayload(sourceIds),
                (payload) => Array.isArray(payload) && payload.length > 0
            );
            return jsonResponse(result.payload, 200, result.meta);
        }

        if (url.pathname.startsWith('/api/briefings/')) {
            const briefingId = decodeURIComponent(url.pathname.replace('/api/briefings/', ''));
            const result = await useCached(
                `briefing:${briefingId}:${sourceIds?.join(',') || 'default'}`,
                120000,
                () => fetchBriefingPayload(briefingId, sourceIds),
                (payload) => Array.isArray(payload?.items) && payload.items.length > 0
            );
            return jsonResponse(result.payload, 200, result.meta);
        }

        if (url.pathname === '/api/news-rss') {
            const q = url.searchParams.get('q');
            const hl = url.searchParams.get('hl') || 'en-US';
            if (!q) {
                return jsonResponse({ error: 'Missing required ?q param' }, 400);
            }
            try {
                const result = await useCached(
                    `news-rss:${q}:${hl}`,
                    5 * 60 * 1000,
                    () => fetchArbitraryRssQuery(q, hl),
                    (items) => Array.isArray(items) && items.length > 0
                );
                recordHealth('news-rss', !!result.payload?.length, result.payload?.length ? null : 'empty RSS result');
                return jsonResponse(result.payload, 200, result.meta);
            } catch (error) {
                recordHealth('news-rss', false, error.message);
                return jsonResponse([], 200, { status: 'error', updatedAt: new Date().toISOString(), cache: 'miss' });
            }
        }

        if (url.pathname === '/api/regional-news') {
            const region = url.searchParams.get('region') || 'indopacific';
            const code = (url.searchParams.get('code') || '').toUpperCase();
            if (!code) {
                return jsonResponse({ error: 'Missing required ?code param' }, 400);
            }
            // An empty items array is a real answer during a quiet news cycle,
            // not a 500.  The loader always returns { items, status } so we
            // accept any well-shaped payload and let the panel decide whether
            // the count is meaningful — keeps the UI live during fast-breaking
            // events (Houthi strikes, etc.) even when feeds throttled.
            const result = await useCached(
                `regional-news:${region}:${code}`,
                5 * 60 * 1000,
                () => ingestRegionalNews(region, code),
                (payload) => payload && Array.isArray(payload.items) && typeof payload.status === 'string'
            );
            recordHealth('regional-news', !!result.payload?.items?.length, result.payload?.status || null);
            const meta = {
                ...result.meta,
                status: result.payload?.items?.length ? 'live' : 'stale'
            };
            return jsonResponse(result.payload, 200, meta);
        }

        if (url.pathname === '/api/firms') {
            const theater = url.searchParams.get('theater') || 'middleeast';
            const result = await useCached(
                `firms:${theater}`,
                10 * 60 * 1000,
                () => fetchFirmsPayload(theater),
                (payload) => payload?.type === 'FeatureCollection'
            );
            if (result.meta.cache !== 'hit' && result.payload?.meta?.source === 'nasa-firms-live') upsertFirmsHotspots(result.payload, theater).catch(() => {});
            return jsonResponse(result.payload, 200, result.meta);
        }

        if (url.pathname === '/api/wind') {
            const theater = url.searchParams.get('theater') || 'indopacific';
            // Two levels, one shape. 10 m is the surface field the haze legend
            // already names; 850 hPa (~1500 m) is the transport level, which is
            // the air that actually carries the smoke. The 10 m cache key is
            // left exactly as it was so the live layer keeps its warm entry
            // across a deploy.
            const level = String(url.searchParams.get('level') || '10m').toLowerCase() === '850hpa'
                ? '850hPa'
                : '10m';
            const cacheKey = level === '10m' ? `wind:${theater}` : `wind:${theater}:${level}`;
            // Fifteen minutes: the model's own `current` block is a 900-second
            // interval, so a longer cache only ever serves a field that has
            // already been superseded by the next cycle. It also means a
            // throttled fetch — the one that comes back with holes in it —
            // heals on its own within a quarter of an hour instead of sitting
            // on the map for an hour.
            const result = await useCached(
                cacheKey,
                15 * 60 * 1000,
                () => fetchWindField(theater, { level }),
                (p) => Array.isArray(p?.features) && p.features.length > 0
            );
            recordHealth(level === '10m' ? 'wind' : `wind:${level}`, Boolean(result.payload?.features?.length), null);
            return jsonResponse(result.payload, 200, {
                ...result.meta,
                updatedAt: result.payload?.meta?.observedAt || result.meta.updatedAt
            });
        }

        if (url.pathname === '/api/city-feeds') {
            // ONE route, TWO behaviours: JSON by default, and the camera
            // frame's bytes when `image=` is present. The proxy exists because
            // one source sends `Cross-Origin-Resource-Policy: same-origin`
            // and a browser then refuses the image outright; the server can
            // fetch it. The host list is closed — a proxy that fetches any URL
            // is a request-forger.
            const image = url.searchParams.get('image');
            if (image) {
                const frame = await fetchCityImage(image);
                if (!frame.ok) {
                    return jsonResponse(
                        { error: frame.error || 'the camera did not answer' },
                        frame.status || 502,
                        { source: 'city-image', cache: 'miss' }
                    );
                }
                return new Response(frame.body, {
                    status: 200,
                    headers: {
                        'content-type': frame.contentType,
                        'cache-control': 'public, max-age=20',
                        'x-tech-status': 'live',
                        'x-tech-source': 'city-image'
                    }
                });
            }
            const result = await useCached(
                'city-feeds',
                5 * 60 * 1000,
                () => fetchCityFeeds(),
                (p) => Array.isArray(p?.cities) && p.cities.length > 0
            );
            recordHealth('city-feeds', true, null);
            return jsonResponse(result.payload, 200, {
                ...result.meta,
                updatedAt: result.payload?.meta?.probedAt || result.meta.updatedAt
            });
        }

        if (url.pathname === '/api/typhoon') {
            try {
                // JMA issues its analysis about four times a day, so half an
                // hour is well inside the gap between bulletins.
                const result = await useCached(
                    'jma-typhoon',
                    30 * 60 * 1000,
                    () => fetchJmaTyphoon(),
                    (p) => p?.type === 'FeatureCollection'
                );
                recordHealth('jma-typhoon', Boolean(result.payload?.features?.length), null);
                return jsonResponse(result.payload, 200, {
                    ...result.meta,
                    updatedAt: result.payload?.meta?.observedAt || result.meta.updatedAt
                });
            } catch (error) {
                // An unreachable bulletin is an outage, not an absence of
                // storms. Say so and draw nothing — a 500 would read as a
                // crash, and a quiet sky would read as "no storm today".
                recordHealth('jma-typhoon', false, error.message);
                return jsonResponse(
                    {
                        type: 'FeatureCollection',
                        features: [],
                        meta: {
                            source: 'JMA',
                            stormId: null,
                            stormName: null,
                            category: null,
                            maxWindMs: null,
                            maxWindKt: null,
                            gustMs: null,
                            pressureHpa: null,
                            observedAt: null,
                            fetchedAt: new Date().toISOString(),
                            isForecast: false,
                            quadrantRadii: true,
                            storms: [],
                            note: 'JMA typhoon bulletin unavailable — the upstream feed could not be read. No storm is drawn.'
                        }
                    },
                    200,
                    { status: 'error', source: 'JMA', updatedAt: new Date().toISOString(), cache: 'miss' }
                );
            }
        }

        if (url.pathname === '/api/air-quality') {
            // AQI changes over minutes; the map doesn't care. Cache 30 min so
            // a single dashboard session doesn't repeat 11 upstream calls.
            const result = await useCached(
                'air-quality',
                30 * 60 * 1000,
                () => fetchAirQualityPayload(),
                (p) => Array.isArray(p?.features) && p.features.length > 0
            );
            recordHealth('air-quality', (result.payload?.meta?.live ?? 0) > 0, null);
            return jsonResponse(result.payload, 200, {
                ...result.meta,
                updatedAt: result.payload?.meta?.observedAt || result.meta.updatedAt
            });
        }

        if (url.pathname === '/api/escalation') {
            // The FIRMS band follows the theater on screen; it used to be pinned
            // to the Middle East regardless of what the client asked for.
            const theater = url.searchParams.get('theater') || 'middleeast';
            // The index reads the ticker and markets caches. A cold isolate has
            // neither, which reported "NO DATA" for a system that was fine:
            // warm them first (cache hits when the client already did).
            await Promise.allSettled([
                useCached('ticker:default', 180000, () => fetchTickerPayload(null), (p) => Array.isArray(p) && p.length > 0),
                useCached('markets', 60000, () => fetchMarketPayload(), (p) => Array.isArray(p) && p.length > 0),
            ]);
            const payload = computeEscalation(cache, theater);
            // A null score means every upstream was silent — don't stamp that 'live'.
            return jsonResponse(payload, 200, {
                status: payload.score === null ? 'stale' : 'live',
                source: 'composite_index',
                updatedAt: payload.updatedAt,
                cache: 'miss'
            });
        }

        if (url.pathname === '/api/strike-stats') {
            const payload = computeStrikeStats(cache);
            // Zero headlines in cache is silence, not a week with zero strikes.
            return jsonResponse(payload, 200, {
                status: payload.headlineCount > 0 ? 'live' : 'stale',
                source: payload.source,
                updatedAt: new Date().toISOString(),
                cache: 'miss'
            });
        }

        if (url.pathname === '/api/humanitarian') {
            const theater = url.searchParams.get('theater') || 'middleeast';
            const result = await useCached(
                `humanitarian:${theater}`,
                60 * 60 * 1000,
                () => fetchHumanitarianPayload(theater),
                (p) => p?.geojson?.type === 'FeatureCollection'
            );
            return jsonResponse(result.payload, 200, result.meta);
        }


        if (url.pathname === '/api/sar') {
            const theater = url.searchParams.get('theater') || 'indopacific';
            // Sentinel-1 repeats every 6-12 days, so a 30 minute cache is generous;
            // the answer genuinely does not change faster than that.
            const result = await useCached(
                `sar:${theater}`,
                30 * 60 * 1000,
                () => fetchLatestSar(theater),
                (payload) => Boolean(payload?.latest?.id)
            );
            recordHealth('sar', Boolean(result.payload?.latest), null);
            if (!result.payload?.latest) {
                // No pass in the window is a real answer, not a failure.
                return jsonResponse({ theater, latest: null, available: 0 }, 200, { ...result.meta, status: 'stale' });
            }
            return jsonResponse(result.payload, 200, {
                ...result.meta,
                updatedAt: result.payload.latest.acquiredAt || result.meta.updatedAt
            });
        }

        if (url.pathname === '/api/infrastructure') {
            const payload = computeInfrastructureStatus(cache);
            // A hand-maintained registry is not a live feed: badge it and
            // carry the registry's own date, never now().
            return jsonResponse(payload, 200, { status: 'sample', source: payload.source, updatedAt: payload.updatedAt, cache: 'miss' });
        }

        if (url.pathname === '/api/fronts') {
            const theater = url.searchParams.get('theater') || 'middleeast';
            const payload = computeFrontStatus(cache, theater);
            // An empty cache is silence, not seven STABLE fronts.
            return jsonResponse(payload, 200, {
                status: payload.fronts?.length ? 'live' : 'stale',
                source: payload.reason || 'composite_index',
                updatedAt: payload.updatedAt,
                cache: 'miss'
            });
        }

        if (url.pathname === '/api/nga-warnings') {
            try {
                const result = await useCached(
                    'nga-warnings',
                    30 * 60 * 1000,
                    () => fetchNgaWarnings(),
                    (p) => Array.isArray(p?.warnings)
                );
                return jsonResponse(result.payload, 200, result.meta);
            } catch (error) {
                recordHealth('nga-warnings', false, error.message);
                return jsonResponse(
                    { warnings: [], total: 0, highThreat: 0, elevatedThreat: 0, updatedAt: null, error: error.message },
                    200,
                    { status: 'error', updatedAt: new Date().toISOString(), cache: 'miss' }
                );
            }
        }

        if (url.pathname === '/api/quakes') {
            const theater = url.searchParams.get('theater') || 'middleeast';
            const result = await useCached(
                `quakes:${theater}`,
                10 * 60 * 1000,
                () => fetchUsgsQuakes(theater),
                (p) => p?.summary != null
            );
            return jsonResponse(result.payload, 200, result.meta);
        }

        if (url.pathname === '/api/sentiment') {
            const theater = url.searchParams.get('theater') || 'middleeast';
            let result;
            try {
                result = await useCached(
                    `gdelt:${theater}`,
                    30 * 60 * 1000,
                    () => fetchGdeltSentiment(theater),
                    (p) => Array.isArray(p?.timeline) && p.timeline.length > 0
                );
            } catch (err) {
                const reason = err instanceof GdeltUnavailable ? err.reason : 'unavailable';
                const retryAfter = err instanceof GdeltUnavailable ? err.retryAfter : 30;
                console.error('sentiment unavailable:', err.message);
                return jsonResponse(
                    {
                        timeline: [],
                        query: null,
                        fetchedAt: null,
                        reason,
                        retry_after: retryAfter,
                        note: 'GDELT tone timeline unavailable — upstream rate limit or timeout.'
                    },
                    503,
                    {
                        status: 'unavailable',
                        source: 'gdelt',
                        updatedAt: '',
                        cache: 'miss'
                    }
                );
            }
            if (result.meta.cache !== 'hit') upsertSentimentReadings(result.payload).catch(() => {});
            return jsonResponse(result.payload, 200, result.meta);
        }

        if (url.pathname === '/api/flights') {
            const theater = url.searchParams.get('theater') || 'global';
            const minCount = theater === 'global' ? 50 : 3;
            const result = await useCached(
                `flights:v3:${theater}`,
                FLIGHTS_CACHE_TTL_MS,
                async () => {
                    const livePayload = await fetchFlightsPayload(theater);
                    if ((livePayload.features?.length ?? 0) >= minCount || theater !== 'global') {
                        return livePayload;
                    }
                    return fetchFlightSnapshot(request, livePayload, next);
                },
                (p) => p?.type === 'FeatureCollection' && (p.features?.length ?? 0) >= minCount
            );
            // A committed snapshot served in place of live ADS-B is stale by
            // definition — never stamp it live with a fresh timestamp (ported
            // from the classic branch, which already refused to).
            return jsonResponse(result.payload, 200, {
                ...result.meta,
                status: result.payload?.meta?.stale ? 'stale' : (result.meta?.status || 'live'),
                updatedAt: result.payload?.meta?.source === 'opensky-snapshot'
                    ? result.payload.meta.collectedAt || null
                    : result.meta.updatedAt,
            });
        }

        if (url.pathname === '/api/military-flights') {
            const theater = url.searchParams.get('theater') || 'global';
            const result = await useCached(
                `military-flights:${theater}`,
                MIL_CACHE_TTL_MS,
                async () => {
                    const liveMil = await fetchLiveMilitaryFlights(theater);
                    if (liveMil && liveMil.features?.length > 0) {
                        return liveMil;
                    }
                    const payload = await fetchFlightsPayload(theater);
                    const features = (payload.features || []).filter((feature) => {
                        const props = feature?.properties || {};
                        return Boolean(props.military || props.spi || props.category === 15);
                    });
                    return {
                        type: 'FeatureCollection',
                        features,
                        meta: {
                            ...(payload.meta || {}),
                            theater,
                            count: features.length,
                            source: payload.meta?.source || 'flights-mil-filter'
                        }
                    };
                },
                (p) => p?.type === 'FeatureCollection'
            );
            return jsonResponse(result.payload, 200, result.meta);
        }

        if (url.pathname === '/api/vessels') {
            const theater = url.searchParams.get('theater') || 'global';
            const cacheKey = `vessels:v7:${theater}`;
            const ttlMs = FLIGHTS_CACHE_TTL_MS;
            const now = Date.now();
            const cached = getSharedCache().get(cacheKey);
            if (cached && cached.expiresAt > now) {
                recordHealth(cacheKey, true, null);
                const payload = cached.payload;
                return jsonResponse(payload, 200, {
                    // A committed snapshot is stale by definition; its age is the file's, not the cache's.
                    status: payload.meta?.connected ? 'live' : (payload.meta?.requiresKey && !payload.meta?.staticSnapshot ? 'unconfigured' : 'stale'),
                    source: payload.meta?.source,
                    cache: 'hit',
                    updatedAt: payload.meta?.staticSnapshot ? payload.meta?.staticSnapshotAt : cached.updatedAt,
                });
            }

            const payload = await fetchVesselsPayload(theater, { origin: url.origin, next });
            const count = payload.features?.length ?? 0;
            const usable = payload?.type === 'FeatureCollection' && (count > 0 || payload.meta?.requiresKey);
            if (usable) {
                const updatedAt = new Date().toISOString();
                getSharedCache().set(cacheKey, {
                    payload,
                    updatedAt,
                    expiresAt: now + ttlMs,
                });
                recordHealth(cacheKey, true, null);
            } else if (cached?.payload?.features?.length > 0) {
                recordHealth(cacheKey, true, payload.meta?.aisError || 'stale hold');
                return jsonResponse(cached.payload, 200, {
                    status: 'stale',
                    cache: 'stale-hold',
                    source: cached.payload.meta?.source,
                    updatedAt: cached.payload.meta?.staticSnapshot ? cached.payload.meta?.staticSnapshotAt : cached.updatedAt,
                });
            } else {
                recordHealth(cacheKey, false, payload.meta?.aisError || 'empty vessel snapshot');
            }

            return jsonResponse(payload, 200, {
                status: payload.meta?.connected ? 'live' : (payload.meta?.requiresKey && !payload.meta?.staticSnapshot ? 'unconfigured' : 'stale'),
                source: payload.meta?.source,
                cache: usable ? 'miss' : 'bypass',
                updatedAt: payload.meta?.staticSnapshot ? payload.meta?.staticSnapshotAt : payload.meta?.fetchedAt,
            });
        }

        if (url.pathname === '/api/rainviewer') {
            const result = await useCached(
                'rainviewer:radar',
                5 * 60 * 1000,
                () => getRainviewerRadarTiles(),
                (p) => Array.isArray(p?.tiles) && p.tiles.length > 0
            );
            return jsonResponse(result.payload, 200, result.meta);
        }

        if (url.pathname === '/api/acled') {
            const since = url.searchParams.get('since');
            const theater = url.searchParams.get('theater') || 'middleeast';
            const cacheKey = since ? `acled:${theater}:${since}` : `acled:${theater}`;
            const result = await useCached(
                cacheKey,
                60 * 60 * 1000,
                () => fetchAcledEvents(since ? { since, theater } : { theater }),
                (p) => p?.type === 'FeatureCollection'
            );
            if (result.meta.cache !== 'hit' && result.payload?.source === 'acled') upsertAcledEvents(result.payload).catch(() => {});
            return jsonResponse(result.payload, 200, result.meta);
        }

        if (url.pathname === '/api/oil-prices') {
            const result = await useCached(
                'oil-prices:v2',
                30 * 60 * 1000,
                () => fetchOilPriceTimeline(),
                (p) => Array.isArray(p?.brent)
            );
            return jsonResponse(result.payload, 200, result.meta);
        }

        if (url.pathname === '/api/markets') {
            const result = await useCached(
                'markets',
                60000,
                () => fetchMarketPayload(),
                (payload) => Array.isArray(payload) && payload.length > 0
            );
            if (result.meta.cache !== 'hit') upsertMarketQuotes(result.payload).catch(() => {});
            return jsonResponse(result.payload, 200, result.meta);
        }

        if (url.pathname === '/api/stac/search') {
            const bbox = url.searchParams.get('bbox');
            if (!bbox) {
                return jsonResponse({ error: 'bbox parameter required (west,south,east,north)' }, 400);
            }
            const bboxArr = bbox.split(',').map(Number);
            if (bboxArr.length !== 4 || bboxArr.some((n) => !Number.isFinite(n))) {
                return jsonResponse({ error: 'bbox must be 4 comma-separated numbers' }, 400);
            }
            const datetime = url.searchParams.get('datetime') || undefined;
            const maxCloudCover = Number(url.searchParams.get('maxCloudCover') || 20);
            const source = url.searchParams.get('source') || 'copernicus';
            const cacheKeySuffix = `${bbox}_${datetime || 'latest'}_${maxCloudCover}_${source}`;
            const result = await useCached(
                `stac:${cacheKeySuffix}`,
                30 * 60 * 1000,
                async () => {
                    if (source === 'planetary-computer') {
                        return searchPlanetaryComputer({ bbox: bboxArr, datetime, maxCloudCover });
                    }
                    return searchStacScenes({ bbox: bboxArr, datetime, maxCloudCover });
                },
                (p) => p?.type === 'FeatureCollection'
            );
            return jsonResponse(result.payload, 200, result.meta);
        }

        if (url.pathname === '/api/stac/presets') {
            return jsonResponse(listEvalscriptPresets());
        }

        if (url.pathname === '/api/cog/probe') {
            const cogUrl = url.searchParams.get('url');
            if (!cogUrl) {
                return jsonResponse({ error: 'url parameter required' }, 400);
            }
            if (!isAllowedCogUrl(cogUrl)) {
                return jsonResponse({ error: 'url host not allowed' }, 400);
            }
            const probeResult = await probeCog(cogUrl);
            return jsonResponse(probeResult);
        }

        if (url.pathname === '/api/copernicus/preview') {
            const options = parseCopernicusPreviewOptions(url.searchParams);

            if (!isCopernicusConfigured()) {
                return jsonResponse(
                    buildCopernicusUnavailablePayload(options),
                    200,
                    { status: 'live', updatedAt: '', cache: 'miss' }
                );
            }

            const cacheKey = `copernicus:${JSON.stringify(options)}`;
            const result = await useCached(
                cacheKey,
                20 * 60 * 1000,
                () => fetchCopernicusPreview(options),
                (payload) => payload?.available === true
                    && typeof payload?.imageDataUrl === 'string'
                    && payload.imageDataUrl.startsWith('data:image/')
            );
            return jsonResponse(result.payload, 200, result.meta);
        }

        return jsonResponse({ error: 'Not found' }, 404, { status: 'offline' });
    } catch (error) {
        return jsonResponse(
            { error: error.message || 'Internal server error' },
            500,
            { status: 'offline' }
        );
    }
}
