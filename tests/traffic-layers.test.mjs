import test from 'node:test';
import assert from 'node:assert/strict';

import { normalizeAirLabsFlights } from '../server/lib/airLabs.mjs';
import { fetchLiveMilitaryFlights } from '../server/lib/militaryFlights.mjs';
import { airportsCsvToFeatureCollection } from '../scripts/refresh-airports.mjs';
import { filterMilitaryFlightsPayload } from '../src/services/militaryFlights.js';
import { sanitizePointCollection } from '../src/utils/geojsonValidate.js';
import { buildPopupClassName } from '../src/utils/mapPopup.js';
import { fetchFlightSnapshot, handleApiRequest } from '../functions/_lib/router.mjs';
import { getSharedCache } from '../functions/_lib/cache.mjs';

test('AirLabs records normalize to safe MapLibre points', () => {
    const features = normalizeAirLabsFlights([
        {
            hex: 'ABC123', lat: 13.69, lng: 100.75, alt: 10000, speed: 720,
            dir: 91, flight_icao: 'THA123', dep_iata: 'BKK', arr_iata: 'HKT',
            aircraft_icao: 'A320', status: 'en-route',
        },
        { hex: 'bad', lat: null, lng: 500 },
    ], 'global');

    assert.equal(features.length, 1);
    assert.deepEqual(features[0].geometry.coordinates, [100.75, 13.69]);
    assert.equal(features[0].properties.velocity, 200);
    assert.equal(features[0].properties.source, 'airlabs');
});

test('airport build keeps worldwide scheduled and large airports only', () => {
    const csv = [
        'id,ident,type,name,latitude_deg,longitude_deg,elevation_ft,continent,iso_country,iso_region,municipality,scheduled_service,gps_code,iata_code,local_code,home_link,wikipedia_link,keywords,icao_code',
        '1,VTBS,large_airport,Suvarnabhumi,13.69,100.75,5,AS,TH,TH-10,Bangkok,yes,VTBS,BKK,,,,,VTBS',
        '2,SMALL,small_airport,Private Strip,14,101,3,AS,TH,TH-10,,no,,,,,,,',
        '3,CLOSED,closed,Closed Field,15,102,4,AS,TH,TH-10,,yes,,,,,,,',
        '4,EGLL,large_airport,Heathrow,51.47,-0.4543,83,EU,GB,GB-ENG,London,yes,EGLL,LHR,,,,,EGLL',
    ].join('\n');

    const collection = airportsCsvToFeatureCollection(csv, '2026-08-04T00:00:00.000Z');
    assert.equal(collection.features.length, 2);
    assert.deepEqual(collection.features.map((feature) => feature.properties.iata), ['BKK', 'LHR']);
    assert.equal(collection.meta.source, 'OurAirports');
});

test('traffic sanitization rejects invalid aircraft and vessel coordinates', () => {
    const collection = sanitizePointCollection({
        type: 'FeatureCollection',
        features: [
            { type: 'Feature', geometry: { type: 'Point', coordinates: [100, 13] }, properties: {} },
            { type: 'Feature', geometry: { type: 'Point', coordinates: [NaN, 13] }, properties: {} },
            { type: 'Feature', geometry: { type: 'Point', coordinates: [181, 13] }, properties: {} },
        ],
    });
    assert.equal(collection.features.length, 1);
});

test('popup class names never contain an empty DOMTokenList token', () => {
    for (const layerId of ['flights-icons', 'vessels-icons', 'airports-points', 'unknown']) {
        const className = buildPopupClassName(layerId);
        assert.ok(className);
        assert.equal(className.split(' ').some((token) => token.length === 0), false);
    }
});

test('flight fallback reads the Pages static asset through context.next', async () => {
    const snapshot = {
        type: 'FeatureCollection',
        features: Array.from({ length: 50 }, (_, index) => ({
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [index, 10] },
            properties: { hex: String(index) },
        })),
        meta: { source: 'opensky-snapshot' },
    };
    let requestedPath = null;
    const result = await fetchFlightSnapshot(
        new Request('https://example.test/api/flights?theater=global'),
        { type: 'FeatureCollection', features: [], meta: { error: 'throttled' } },
        async (request) => {
            requestedPath = new URL(request.url).pathname;
            return new Response(JSON.stringify(snapshot), {
                headers: { 'content-type': 'application/geo+json' },
            });
        },
    );

    assert.equal(requestedPath, '/data/flights/opensky-snapshot.geojson');
    assert.equal(result.features.length, 50);
    assert.equal(result.meta.stale, true);
    assert.equal(result.meta.liveError, 'throttled');
});

test('Pages cache ingestion does not become the age of a flight or vessel snapshot', async () => {
    const cache = getSharedCache();
    const loadedAt = '2026-12-13T00:00:00Z';
    const collected = '2026-08-01T00:00:00Z';
    for (const [path, key, fields, source] of [
        ['flights', 'flights:v3:global', time => ({ stale: true, collectedAt: time }), 'opensky-snapshot'],
        ['vessels', 'vessels:v7:global', time => ({ staticSnapshot: true, staticSnapshotAt: time }), 'fixture-snapshot'],
    ]) {
        try {
            for (const time of [collected, null]) {
                const payload = { type: 'FeatureCollection', features: [], meta: { source, ...fields(time) } };
                cache.set(key, { payload, updatedAt: loadedAt, expiresAt: Infinity });
                const response = await handleApiRequest(new Request('https://example.test/api/' + path), {});
                assert.equal(response.status, 200);
                assert.equal(response.headers.get('x-tech-status'), 'stale');
                assert.equal(response.headers.get('x-tech-source'), source);
                assert.equal(response.headers.get('x-tech-updated-at'), time || '');
            }
        } finally {
            cache.delete(key);
        }
    }
});

test('military fallback stays within the selected theater', () => {
    const thailand = filterMilitaryFlightsPayload({
        type: 'FeatureCollection',
        features: [
            {
                type: 'Feature',
                geometry: { type: 'Point', coordinates: [98.2, 16.9] },
                properties: { theater: 'thailand', role: 'Patrol' },
            },
            {
                type: 'Feature',
                geometry: { type: 'Point', coordinates: [52.12, 26.85] },
                properties: { theater: 'middleeast', role: 'AWACS' },
            },
        ],
        meta: { source: 'fallback' },
    }, 'thailand');

    assert.equal(thailand.features.length, 1);
    assert.equal(thailand.features[0].properties.theater, 'thailand');
    assert.equal(thailand.meta.theater, 'thailand');
});

test('live military ingestion tags features with the selected theater', async () => {
    const originalFetch = global.fetch;
    global.fetch = async () => new Response(JSON.stringify({
        ac: [
            {
                hex: 'abc123',
                lat: 16.9,
                lon: 98.2,
                t: 'JAS39',
                flight: 'RTAF101',
                r: 'HS-ABC',
                gs: 410,
                track: 270,
            },
        ],
    }), {
        headers: { 'content-type': 'application/json' },
    });

    try {
        const payload = await fetchLiveMilitaryFlights('thailand');
        assert.equal(payload.features.length, 1);
        assert.equal(payload.features[0].properties.theater, 'thailand');
        assert.equal(payload.features[0].properties.military, true);
    } finally {
        global.fetch = originalFetch;
    }
});

test('vessel positions older than the freshness window are not delivered as current', async () => {
    const { dropStalePositions, MAX_POSITION_AGE_MS } = await import('../functions/_lib/vessels.mjs');
    const now = Date.parse('2026-12-24T00:00:00Z');
    const at = (ms, extra = {}) => ({ properties: { timestamp: new Date(now - ms).toISOString(), ...extra } });
    const kept = dropStalePositions([
        at(60_000),
        at(MAX_POSITION_AGE_MS - 1000),
        at(MAX_POSITION_AGE_MS + 1000),
        at(16 * 24 * 3600_000),
        { properties: {} },
        { properties: { timestamp: 'not a date' } },
        at(3600_000 * 24 * 40, { source: 'vesselfinder-fleet' }),
    ], now);
    assert.equal(kept.length, 3, 'two recent ships and the pinned fleet vessel');
});
