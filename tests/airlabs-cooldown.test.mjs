import test from 'node:test';
import assert from 'node:assert/strict';
import { airLabsFlightToFeature, fetchAirLabsFlightsPayload, resetAirLabsStateForTest } from '../server/lib/airLabs.mjs';

test('missing or malformed provider coordinates do not become a map pin', () => {
    for (const lat of [null, undefined, '', '  ', false, [], Infinity, 91]) {
        assert.equal(airLabsFlightToFeature({ lat, lng: 0 }), null);
    }
    assert.equal(airLabsFlightToFeature({ lat: 0, lng: null }), null);
    assert.equal(airLabsFlightToFeature({ lat: 0, lng: 181 }), null);
    assert.equal(airLabsFlightToFeature({ lat: 0, lng: 0 }), null, 'exact 0,0 is the no-position placeholder');
    assert.deepEqual(airLabsFlightToFeature({ lat: 0, lng: '10' }).geometry.coordinates, [10, 0]);
    assert.deepEqual(airLabsFlightToFeature({ lat: '5', lng: 0 }).geometry.coordinates, [0, 5]);
});

test('absent motion and ground state are unknown, distinct from measured zeros', () => {
    const unknown = airLabsFlightToFeature({ lat: 0, lng: 10 }).properties;
    assert.deepEqual([unknown.altitude, unknown.velocity, unknown.heading, unknown.onGround], [null, null, null, null]);
    const observed = airLabsFlightToFeature({ lat: 0, lng: 10, alt: 0, speed: 0, dir: 0, status: 'landed' }).properties;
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

test('a good fetch renews after the hourly TTL and concurrent callers share one attempt', async () => {
    const prevKey = process.env.AIRLABS_API_KEY;
    process.env.AIRLABS_API_KEY = 'test-key-renew';
    resetAirLabsStateForTest();
    const realNow = Date.now, realFetch = globalThis.fetch;
    let t = 1_700_000_000_000, calls = 0;
    Date.now = () => t;
    globalThis.fetch = async () => { calls += 1; await new Promise(r => setTimeout(r, 20));
        return new Response(JSON.stringify({ response: [{ hex: 'a', lat: 10, lng: 100, alt: 1000 }] }), { status: 200 }); };
    try {
        const [one, two] = await Promise.all([fetchAirLabsFlightsPayload('global'), fetchAirLabsFlightsPayload('global')]);
        assert.equal(calls, 1);
        assert.equal(one.features.length, 1);
        assert.equal(two.features.length, 1);
        t += 61 * 60 * 1000;
        const later = await fetchAirLabsFlightsPayload('global');
        assert.equal(calls, 2, 'refreshed after one hour, not locked out for six');
        assert.equal(later.features.length, 1);
    } finally {
        Date.now = realNow; globalThis.fetch = realFetch;
        if (prevKey === undefined) delete process.env.AIRLABS_API_KEY; else process.env.AIRLABS_API_KEY = prevKey;
    }
});
