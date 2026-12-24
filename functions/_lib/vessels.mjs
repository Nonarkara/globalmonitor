import { fetchAxiomGlobalSnapshot } from './axiomOverwatch.mjs';
import { fetchFleetVessels, getVesselFinderConfig } from '../../server/lib/vesselFinder.mjs';
import { AIS_BOXES_BY_THEATER, fetchAisSnapshotWithRetry } from './aisSnapshot.mjs';
import { summarizeObservations } from '../../server/lib/vesselAge.mjs';
import { OPEN_WATERS_SOURCE, fetchOpenWatersShips } from '../../server/lib/openWaters.mjs';
import { getSharedCache } from './cache.mjs';

const AIS_CACHE_KEY = 'vessels:ais:global:v3';
const MAX_CLIENT_VESSELS = 1200;
const FLEET_SOURCE = 'vesselfinder-fleet';

/**
 * A ship's last report is a position only for as long as it is recent. The
 * upstream "latest positions" feed returns the last report ever received, so
 * a ship that went dark months ago was drawn as if it were there now (median
 * delivered age was 16 days, the oldest 256). Anything older than the window,
 * or without a usable timestamp, is not delivered; the count is reported.
 * Fleet vessels are the owner's own tracked set and are pinned regardless.
 */
export const MAX_POSITION_AGE_MS = 48 * 60 * 60 * 1000;
export const dropStalePositions = (features, now = Date.now(), maxAgeMs = MAX_POSITION_AGE_MS) => {
    const fresh = [];
    for (const feature of features) {
        if (feature.properties?.source === FLEET_SOURCE) { fresh.push(feature); continue; }
        const reported = Date.parse(feature.properties?.timestamp);
        if (Number.isFinite(reported) && now - reported <= maxAgeMs && reported - now < 10 * 60 * 1000) fresh.push(feature);
    }
    return fresh;
};

const sampleForClient = (features, max = MAX_CLIENT_VESSELS) => {
    if (features.length <= max) return features;

    const pinned = features.filter((feature) => feature.properties?.source === FLEET_SOURCE);
    if (pinned.length >= max) return pinned.slice(0, max);

    const sampleBudget = max - pinned.length;
    const remainder = features.filter((feature) => feature.properties?.source !== FLEET_SOURCE);
    const stride = remainder.length / sampleBudget;
    const sampled = Array.from(
        { length: sampleBudget },
        (_, index) => remainder[Math.floor(index * stride)],
    ).filter(Boolean);

    const selected = new Set([...pinned, ...sampled]);
    return features.filter((feature) => selected.has(feature));
};
const STATIC_SNAPSHOT_PATH = '/data/ais/ais-snapshot.json';
const AIS_CACHE_TTL_MS = 15 * 60 * 1000;
const AIS_STALE_HOLD_MS = 30 * 60 * 1000;
/** CF Pages Workers open AIS WebSocket but receive zero frames. Workers do define `navigator`. */
const isCfWorker = () => globalThis.navigator?.userAgent === 'Cloudflare-Workers';

const THEATER_BBOXES = {
    thailand: [95, 0.5, 108, 22],
    indopacific: [90, -10, 135, 25],
    eastasia: [100, 18, 148, 47],
    southasia: [60, 5, 92, 37],
    middleeast: [24, 10, 65, 42],
};

const filterByTheater = (features, theater) => {
    const bbox = THEATER_BBOXES[theater];
    if (!bbox || theater === 'global') return features;

    const [minLon, minLat, maxLon, maxLat] = bbox;
    return features.filter((feature) => {
        const coords = feature.geometry?.coordinates;
        if (!Array.isArray(coords) || coords.length < 2) return false;
        const [lon, lat] = coords;
        return lon >= minLon && lon <= maxLon && lat >= minLat && lat <= maxLat;
    });
};

const mergeFeatures = (primary, supplement) => {
    const byMmsi = new Map();
    for (const feature of primary) {
        const mmsi = feature.properties?.mmsi;
        if (mmsi) byMmsi.set(mmsi, feature);
    }
    for (const feature of supplement) {
        const mmsi = feature.properties?.mmsi;
        if (!mmsi || byMmsi.has(mmsi)) continue;
        byMmsi.set(mmsi, feature);
    }
    return [...byMmsi.values()];
};

/** Static snapshot baked into dist/. A file is never a live provider, whoever filled it. */
async function loadStaticAisSnapshot(origin, next) {
    if (!origin) return { features: [], meta: null, error: 'no_origin' };

    const cache = getSharedCache();
    const staticKey = 'vessels:ais:static:v1';
    const cached = cache.get(staticKey);
    if (cached?.features?.length > 0) {
        return { features: cached.features, meta: cached.meta || null, cache: 'static-hit' };
    }

    try {
        const url = new URL(STATIC_SNAPSHOT_PATH, origin).href;
        const request = new Request(url, { headers: { accept: 'application/json' } });
        const resp = next
            ? await next(request)
            : await fetch(request, { cf: { cacheTtl: 300 } });
        if (!resp.ok) {
            return { features: [], meta: null, error: `static_fetch_${resp.status}` };
        }
        const contentType = resp.headers.get('content-type') || '';
        if (!contentType.includes('json')) {
            return { features: [], meta: null, error: 'static_fetch_not_json' };
        }
        const payload = await resp.json();
        const features = Array.isArray(payload?.features) ? payload.features : [];
        const meta = payload?.meta || null;
        if (features.length > 0) {
            cache.set(staticKey, { features, meta, loadedAt: Date.now() });
        }
        return { features, meta, cache: 'static-miss' };
    } catch (err) {
        return { features: [], meta: null, error: err.message || 'static_fetch_failed' };
    }
}

const cacheAisResult = (cache, now, features, aisSource, staticMeta, error, aisAttempt) => {
    cache.set(AIS_CACHE_KEY, {
        features,
        error: error || null,
        expiresAt: now + AIS_CACHE_TTL_MS,
        staleHoldUntil: now + AIS_STALE_HOLD_MS,
        collectedAt: now,
        aisSource,
        staticMeta,
    });
};

/** One global AIS collect per cache TTL — static snapshot first on CF (WS never delivers frames). */
async function getGlobalAisFeatures(apiKey, origin, next) {
    const cache = getSharedCache();
    const now = Date.now();
    const hit = cache.get(AIS_CACHE_KEY);
    if (hit && hit.expiresAt > now) {
        return {
            features: hit.features || [],
            error: hit.error || null,
            cache: 'hit',
            aisSource: hit.aisSource || null,
            staticMeta: hit.staticMeta || null,
        };
    }

    let features = [];
    let error = null;
    let aisSource = null;
    let staticMeta = null;
    let staticCache = null;
    let aisAttempt = null;

    const staticResult = await loadStaticAisSnapshot(origin, next);
    staticCache = staticResult.cache;
    staticMeta = staticResult.meta;
    // A snapshot whose every position is stale is not a snapshot worth serving:
    // fall through to the live REST feed instead of drawing an empty sea.
    if (dropStalePositions(staticResult.features).length > 0) {
        features = staticResult.features;
        aisSource = 'static-snapshot';
    } else if (staticResult.error) {
        error = staticResult.error;
    }

    if (features.length === 0 && !isCfWorker() && apiKey) {
        const aisResult = await fetchAisSnapshotWithRetry(apiKey, {
            boundingBoxes: AIS_BOXES_BY_THEATER.global,
            timeoutMs: 22000,
            maxVessels: 8000,
            maxAttempts: 2,
        });
        aisAttempt = aisResult.attempt;
        if (aisResult.features?.length > 0) {
            features = aisResult.features;
            aisSource = 'live-ws';
            error = null;
        } else if (!error) {
            error = aisResult.error || 'empty_ais_snapshot';
        }
    } else if (features.length === 0 && isCfWorker() && !error) {
        error = 'empty_ais_snapshot';
    }

    if (features.length === 0) {
        const axiomResult = await fetchAxiomGlobalSnapshot();
        if (axiomResult.features?.length > 0) {
            features = axiomResult.features;
            aisSource = 'axiom-overwatch';
            staticMeta = {
                collectedAt: axiomResult.meta?.updated_at ?? new Date().toISOString(),
                vesselCount: axiomResult.features.length,
                source: 'axiom-overwatch.io',
                truncated: axiomResult.truncated ?? false,
            };
            error = null;
        } else if (!error) {
            error = axiomResult.error || 'empty_ais_snapshot';
        }
    }

    if (features.length > 0) {
        cacheAisResult(cache, now, features, aisSource, staticMeta, null, aisAttempt);
        return {
            features,
            error: null,
            cache: aisSource === 'static-snapshot' ? 'static-fallback' : 'miss',
            aisAttempt,
            aisSource,
            staticMeta,
            staticCache,
        };
    }

    if (hit?.features?.length > 0 && (hit.staleHoldUntil ?? hit.expiresAt) > now) {
        return {
            features: hit.features,
            error,
            cache: 'stale-hold',
            aisAttempt,
            aisSource: hit.aisSource || null,
            staticMeta: hit.staticMeta || null,
        };
    }

    return {
        features: [],
        error,
        cache: 'bypass',
        aisAttempt,
        aisSource: null,
        staticMeta,
        staticCache,
    };
}

/** One Open Waters collection per 5 minutes, shared by every theater. */
async function getOpenWaters() {
    const cache = getSharedCache();
    const hit = cache.get('vessels:openwaters:v1');
    if (hit?.expiresAt > Date.now()) return hit.result;
    const result = await fetchOpenWatersShips();
    if (result.features.length > 0) cache.set('vessels:openwaters:v1', { result, expiresAt: Date.now() + 5 * 60 * 1000 });
    return result;
}

/** Worker-safe vessel feed — AIS one-shot snapshot + VesselFinder fleet REST. */
export async function fetchVesselsPayload(theater = 'global', { origin, next } = {}) {
    const vfConfig = getVesselFinderConfig();
    const aisKey = process.env.AISSTREAM_API_KEY || '';
    const hasAisKey = Boolean(aisKey);

    const fleetResult = vfConfig.fleetKey ? await fetchFleetVessels() : { vessels: [], fleetSize: 0, error: null };
    const fleet = fleetResult.vessels || [];

    let aisFeatures = [];
    let aisError = null;
    let aisCache = null;
    let aisAttempt = null;
    let aisSource = null;
    let staticMeta = null;
    // A live source comes before the file: the file is what is left when it is silent.
    const openWaters = await getOpenWaters();
    if (dropStalePositions(filterByTheater(openWaters.features, theater)).length > 0) {
        aisFeatures = openWaters.features;
        aisSource = 'open-waters';
        aisError = openWaters.error;
        staticMeta = { source: OPEN_WATERS_SOURCE, areas: openWaters.areas };
    } else if (hasAisKey) {
        try {
            const aisResult = await getGlobalAisFeatures(aisKey, origin, next);
            aisFeatures = aisResult.features;
            aisError = aisResult.error;
            aisCache = aisResult.cache;
            aisAttempt = aisResult.aisAttempt ?? null;
            aisSource = aisResult.aisSource ?? null;
            staticMeta = aisResult.staticMeta ?? null;
        } catch (err) {
            aisError = err.message;
        }
    } else {
        const staticResult = await loadStaticAisSnapshot(origin, next);
        if (dropStalePositions(staticResult.features).length > 0) {
            aisFeatures = staticResult.features;
            staticMeta = staticResult.meta;
            aisSource = 'static-snapshot';
            aisCache = staticResult.cache;
        } else {
            const axiomResult = await fetchAxiomGlobalSnapshot();
            if (axiomResult.features?.length > 0) {
                aisFeatures = axiomResult.features;
                aisSource = 'axiom-overwatch';
                staticMeta = {
                    collectedAt: axiomResult.meta?.updated_at ?? new Date().toISOString(),
                    vesselCount: axiomResult.features.length,
                    source: 'axiom-overwatch.io',
                    truncated: axiomResult.truncated ?? false,
                };
            } else {
                aisError = axiomResult.error || staticResult.error || 'empty_ais_snapshot';
            }
        }
    }

    // A thin or stale source (a few hundred live-WS reports from elsewhere, a
    // months-old snapshot) can leave the requested theater empty. Ask the
    // Overwatch REST feed, which carries recent positions for the whole world.
    if (dropStalePositions(filterByTheater(aisFeatures, theater)).length === 0 && aisSource !== 'axiom-overwatch') {
        const axiomResult = await fetchAxiomGlobalSnapshot();
        if (axiomResult.features?.length > 0) {
            aisFeatures = axiomResult.features;
            aisSource = 'axiom-overwatch';
            aisError = null;
            staticMeta = {
                collectedAt: axiomResult.meta?.updated_at ?? new Date().toISOString(),
                vesselCount: axiomResult.features.length,
                source: 'axiom-overwatch.io',
                truncated: axiomResult.truncated ?? false,
            };
        }
    }

    // No live source has a ship in view: hold the old file. Its ships are past the
    // age cut and stay off the map, but an empty sea must say how old the data is.
    if (filterByTheater(aisFeatures, theater).length === 0) {
        const held = await loadStaticAisSnapshot(origin, next);
        if (filterByTheater(held.features, theater).length > 0) {
            aisFeatures = held.features;
            staticMeta = held.meta;
            aisSource = 'static-snapshot';
        }
    }

    const merged = mergeFeatures(fleet, aisFeatures);
    const inTheater = filterByTheater(merged, theater);
    const filtered = dropStalePositions(inTheater);
    const staleDropped = inTheater.length - filtered.length;
    const clientFeatures = sampleForClient(filtered);
    // Before the age cut, so a wholly old feed still says how old it is.
    const observed = summarizeObservations(inTheater);
    const theaterAisCount = filterByTheater(aisFeatures, theater).length;
    const sources = [];
    // A committed snapshot file is credited as a snapshot, never as the live
    // provider whose data happened to be in it. The provenance of a file's
    // contents is not the provenance of the file.
    const fromStaticSnapshot = aisSource === 'static-snapshot';
    if (aisSource === 'open-waters') sources.push(OPEN_WATERS_SOURCE);
    else if (aisSource === 'axiom-overwatch' && theaterAisCount > 0) sources.push('axiom-overwatch.io');
    else if (fromStaticSnapshot && theaterAisCount > 0) sources.push('ais-snapshot');
    else if (hasAisKey && theaterAisCount > 0) sources.push('aisstream.io');
    if (vfConfig.fleetKey) sources.push('vesselfinder-fleet');
    const fleetEmpty = vfConfig.fleetKey && fleet.length === 0;

    return {
        type: 'FeatureCollection',
        features: clientFeatures,
        meta: {
            count: filtered.length,
            deliveredCount: clientFeatures.length,
            staleDropped,
            maxPositionAgeHours: MAX_POSITION_AGE_MS / 3600000,
            sampled: clientFeatures.length < filtered.length,
            fetchedAt: new Date().toISOString(),
            source: sources.length ? sources.join('+') : 'none',
            sources,
            // `connected` means a live source answered AND a ship in view was heard
            // in the last 24 h. A file is not a feed; nor is a fetch that returned
            // only old positions; nor an empty fleet that answered without error.
            connected: !fromStaticSnapshot && observed.heardWithin24h > 0,
            ...observed,
            staticSnapshot: fromStaticSnapshot,
            snapshotProvider: fromStaticSnapshot ? (staticMeta?.source ?? null) : null,
            // The only waters asked about, when the source does not cover the whole map.
            coverageAreas: staticMeta?.areas ?? null,
            coverage: (hasAisKey || aisSource === 'open-waters' || aisSource === 'static-snapshot' || aisSource === 'axiom-overwatch')
                ? (vfConfig.fleetKey ? 'ais-snapshot+fleet' : 'ais-snapshot')
                : (vfConfig.fleetKey ? 'fleet-only' : 'none'),
            requiresKey: !hasAisKey && !vfConfig.fleetKey && aisFeatures.length === 0,
            runtime: 'cloudflare-pages',
            aisGlobalCount: aisFeatures.length,
            aisCache,
            aisSource,
            staticSnapshotAt: staticMeta?.collectedAt ?? null,
            aisNote: aisSource === 'open-waters'
                ? 'Open Waters AIS volunteer receivers (ODbL 1.0, openwaters.io/ais) — 5 min cache, listed areas only'
                : aisSource === 'axiom-overwatch'
                ? 'Axiom Overwatch REST fallback (CC-BY 4.0, axiomoverwatch.io) — 15 min cache, no API key'
                : hasAisKey
                    ? (aisSource === 'static-snapshot'
                        ? 'Static AIS snapshot fallback (Worker WS empty) — refresh via scripts/refresh-ais-snapshot.mjs'
                        : 'Global AIS snapshot (15 min cache, 22s+8s collect + stale hold) filtered by theater bbox')
                    : null,
            aisError,
            aisKeyPresent: hasAisKey,
            aisAttempt,
            vesselfinder: {
                fleetKey: vfConfig.fleetKey,
                apiKey: vfConfig.apiKey,
                fleetCount: fleet.length,
                fleetEmpty,
                fleetHint: fleetEmpty
                    ? 'Add vessels to your VesselFinder fleet (up to 10 on free plan) for tracked overlay'
                    : null,
                livedataNote: 'Worldwide area queries (LiveData) require paid VesselFinder subscription',
            },
            keyHint: (hasAisKey || vfConfig.fleetKey) ? null
                : 'Set AISSTREAM_API_KEY (aisstream.io) and/or VESSELFINDER_FLEET_KEY (vesselfinder.com)',
        },
    };
}
