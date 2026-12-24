import { fetchBackendJson } from './backendClient.js';

const CLIENT_CACHE_PREFIX = 'tech-monitor:last-good-vessels';
// Same limit as MAX_POSITION_AGE_MS in functions/_lib/vessels.mjs.
const MAX_SAVED_AGE_MS = 48 * 60 * 60 * 1000;

const hasVesselFeatures = (payload) => (
    payload?.type === 'FeatureCollection'
    && Array.isArray(payload.features)
    && payload.features.length > 0
);

const withMeta = (payload, meta) => {
    if (!payload || typeof payload !== 'object') return payload;

    Object.defineProperty(payload, '__meta', {
        value: meta,
        enumerable: false,
        configurable: true
    });

    return payload;
};

const readLastGoodVessels = (theater) => {
    if (typeof window === 'undefined') return null;

    try {
        // The map's own copy, written until 2026-12-24, had no age limit.
        window.localStorage.removeItem(`tech-monitor:map:vessels:${theater}`);
        const raw = window.localStorage.getItem(`${CLIENT_CACHE_PREFIX}:${theater}`);
        if (!raw) return null;

        const parsed = JSON.parse(raw);
        if (!hasVesselFeatures(parsed?.data)) return null;

        // A ship without a time fails the comparison too: its age is unknown.
        const features = parsed.data.features.filter(
            (ship) => Date.now() - Date.parse(ship.properties?.timestamp) <= MAX_SAVED_AGE_MS
        );
        if (features.length === 0) {
            window.localStorage.removeItem(`${CLIENT_CACHE_PREFIX}:${theater}`);
            return null;
        }

        return withMeta({ ...parsed.data, features }, {
            status: 'stale',
            updatedAt: parsed.lastUpdated || null,
            source: parsed.source || null,
            cache: 'client-vessel-fallback'
        });
    } catch {
        return null;
    }
};

const writeLastGoodVessels = (theater, payload) => {
    if (typeof window === 'undefined' || !hasVesselFeatures(payload)) return;

    try {
        const updatedAt = payload.__meta?.updatedAt ?? null;
        window.localStorage.setItem(`${CLIENT_CACHE_PREFIX}:${theater}`, JSON.stringify({
            data: payload,
            lastUpdated: updatedAt,
            source: payload.__meta?.source || payload.meta?.source || null
        }));
    } catch {
        // Keep live response if storage is unavailable.
    }
};

export const fetchVessels = async (theater = 'global') => {
    try {
        const payload = await fetchBackendJson('/api/vessels', { theater });

        if (hasVesselFeatures(payload)) {
            writeLastGoodVessels(theater, payload);
            return payload;
        }

        return readLastGoodVessels(theater) || payload;
    } catch (error) {
        const fallback = readLastGoodVessels(theater);
        if (fallback) return fallback;
        throw error;
    }
};
