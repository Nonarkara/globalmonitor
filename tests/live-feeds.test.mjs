import test from 'node:test';
import assert from 'node:assert/strict';
import { box } from '../functions/_lib/aisSnapshot.mjs';
import { fetchAirplanesLivePayload, overlayLive } from '../server/lib/airplanesLive.mjs';
import { fetchGdeltSentiment } from '../src/services/gdelt.js';

test('AIS boxes go to aisstream latitude first, so Asian boxes are on the planet', () => {
    const [[south, west], [north, east]] = box(60, -12, 150, 55);
    assert.deepEqual([south, west, north, east], [-12, 60, 55, 150]);
});

const snapshot = {
    type: 'FeatureCollection',
    features: [
        { type: 'Feature', geometry: { type: 'Point', coordinates: [100.5, 13.7] }, properties: { hex: 'ghost' } },
        { type: 'Feature', geometry: { type: 'Point', coordinates: [-0.4, 51.4] }, properties: { hex: 'far' } },
        { type: 'Feature', geometry: { type: 'Point', coordinates: [77.1, 28.5] }, properties: { hex: 'delhi' } },
    ],
    meta: { source: 'opensky-snapshot', stale: true, collectedAt: '2026-12-27T15:00:00.000Z' },
};

test('live Asian aircraft replace the snapshot only inside circles that returned aircraft', async (t) => {
    let asked = 0;
    t.mock.method(globalThis, 'fetch', async (url) => {
        asked += 1;
        assert.ok(String(url).startsWith('https://api.adsb.lol/'));
        const [lat, lon] = String(url).split('/point/')[1].split('/').map(Number);
        if (lat === 28.6) return Response.json({ ac: [] }); // adsb.lol sees nothing over Delhi
        return Response.json({ ac: [{ hex: `${lat}:${lon}`, lat, lon }] });
    });
    const merged = overlayLive(snapshot, await fetchAirplanesLivePayload('asia'));
    const hexes = merged.features.map((feature) => feature.properties.hex);
    assert.ok(!hexes.includes('ghost'), 'an old Bangkok position must give way to the live circle');
    assert.ok(hexes.includes('far') && hexes.includes('delhi'), 'where nothing live was seen, the snapshot stands');
    assert.equal(merged.meta.stale, true);
    assert.equal(merged.meta.collectedAt, snapshot.meta.collectedAt);
    assert.equal(merged.meta.liveCount, hexes.length - 2);
    assert.ok(asked < 45, `${asked} subrequests`);
});

test('with nothing live the snapshot is served as it was', () => {
    assert.equal(overlayLive(snapshot, { features: [], meta: { answered: [] } }), snapshot);
});

test('when the edge cannot read GDELT, the browser asks GDELT itself', async (t) => {
    const asked = [];
    t.mock.method(globalThis, 'fetch', async (url) => {
        asked.push(String(url));
        if (!String(url).startsWith('https://api.gdeltproject.org/')) return new Response('{}', { status: 503 });
        return Response.json({ timeline: [{ series: 'Average Tone', data: [{ date: '20261227T000000Z', value: -1.5 }] }] });
    });
    const payload = await fetchGdeltSentiment('indopacific');
    assert.deepEqual(payload.timeline, [{ date: '20261227T000000Z', tone: -1.5 }]);
    assert.ok(asked.at(-1).startsWith('https://api.gdeltproject.org/'));
});
