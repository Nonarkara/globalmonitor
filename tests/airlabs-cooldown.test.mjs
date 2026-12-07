import test from 'node:test';
import assert from 'node:assert/strict';
import { airLabsFlightToFeature, fetchAirLabsFlightsPayload, resetAirLabsStateForTest } from '../server/lib/airLabs.mjs';

test('missing or malformed provider coordinates do not become a map pin', () => {
    for (const lat of [null, undefined, '', '  ', false, [], Infinity, 91]) {
        assert.equal(airLabsFlightToFeature({ lat, lng: 0 }), null);
    }
    assert.equal(airLabsFlightToFeature({ lat: 0, lng: null }), null);
    assert.equal(airLabsFlightToFeature({ lat: 0, lng: 181 }), null);
    assert.deepEqual(airLabsFlightToFeature({ lat: 0, lng: '0' }).geometry.coordinates, [0, 0]);
});

test('absent motion and ground state are unknown, distinct from measured zeros', () => {
    const unknown = airLabsFlightToFeature({ lat: 0, lng: 0 }).properties;
    assert.deepEqual([unknown.altitude, unknown.velocity, unknown.heading, unknown.onGround], [null, null, null, null]);
    const observed = airLabsFlightToFeature({ lat: 0, lng: 0, alt: 0, speed: 0, dir: 0, status: 'landed' }).properties;
    assert.deepEqual([observed.altitude, observed.velocity, observed.heading, observed.onGround], [0, 0, 0, true]);
});

test('AirLabs counts failed upstream attempts toward the 6-hour cooldown', async () => {
    const prevKey = process.env.AIRLABS_API_KEY;
    process.env.AIRLABS_API_KEY = 'test-key-cooldown';
    resetAirLabsStateForTest();

    let calls = 0;
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => {
        calls += 1;
        return new Response(JSON.stringify({ error: { code: 'temporary_failure' } }), {
            status: 503,
            headers: { 'content-type': 'application/json' },
        });
    };

    try {
        const first = await fetchAirLabsFlightsPayload('thailand');
        assert.equal(first.features.length, 0);
        assert.equal(calls, 1);

        const second = await fetchAirLabsFlightsPayload('thailand');
        assert.equal(second.features.length, 0);
        assert.equal(second.meta.cache, 'attempt-cooldown');
        assert.equal(calls, 1, 'second call inside cooldown must not hit upstream AirLabs');
    } finally {
        globalThis.fetch = originalFetch;
        if (prevKey === undefined) delete process.env.AIRLABS_API_KEY;
        else process.env.AIRLABS_API_KEY = prevKey;
        resetAirLabsStateForTest();
    }
});
