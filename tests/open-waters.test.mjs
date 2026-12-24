/**
 * Open Waters AIS: off without a token (its free tier excludes work for a business or
 * an agency), volunteer positions only (AISHub forbids passing its positions on), and
 * the label names the only waters it covers, so an empty sea elsewhere is not a claim.
 */
import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getSharedCache } from '../functions/_lib/cache.mjs';
import { handleApiRequest } from '../functions/_lib/router.mjs';
import { fetchOpenWatersShips } from '../server/lib/openWaters.mjs';
import { usesOpenWaters, vesselSourceLabel } from '../src/utils/vesselLabel.js';

const realFetch = globalThis.fetch;
const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const row = (mmsi, props = {}, at = [103.8, 1.2]) => ({
    type: 'Feature',
    geometry: { type: 'Point', coordinates: at },
    properties: { mmsi, kind: 'vessel', name: `SHIP ${mmsi}`, type: 80, sog: 9, cog: 90, source: 'udp:abc', msg_type: 'PositionReport', seen: ago(5), ...props },
});
const isSingapore = (url) => url.searchParams.get('bbox') === '0,101,5,106';

let calls;
/** rows: what the Singapore box answers. status: per-request HTTP status. */
const upstream = ({ rows = [], status = () => 200 } = {}) => {
    calls = [];
    globalThis.fetch = async (input, init = {}) => {
        const url = new URL(input.url ?? input);
        if (url.hostname === 'ais.openwaters.io') {
            calls.push({ url, headers: new Headers(init.headers) });
            return json({ features: isSingapore(url) ? rows : [] }, status(url));
        }
        if (url.hostname === 'www.axiomoverwatch.io') return json({}, 403);
        if (url.hostname === 'api.vesselfinder.com') return json([]);
        return json({ features: [row('old', { timestamp: '2026-10-11T00:00:00Z' })], meta: { source: 'axiom-overwatch.io' } });
    };
};
const get = async (theater) => {
    const response = await handleApiRequest(new Request(`https://site.test/api/vessels?theater=${theater}`), {}, (request) => fetch(request));
    return { status: response.headers.get('x-tech-status'), body: await response.json() };
};

beforeEach(() => {
    getSharedCache().clear();
    process.env.OPENWATERS_TOKEN = 'secret-token';
    process.env.AISSTREAM_API_KEY = 'test';
    Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'Cloudflare-Workers' }, configurable: true });
});
afterEach(() => { globalThis.fetch = realFetch; delete process.env.OPENWATERS_TOKEN; });

test('without a token nothing is asked of Open Waters', async () => {
    delete process.env.OPENWATERS_TOKEN;
    upstream({ rows: [row(1)] });
    assert.equal((await fetchOpenWatersShips()).error, 'openwaters_no_token');
    const { body } = await get('indopacific');
    assert.equal(calls.length, 0);
    assert.equal(body.meta.connected, false);
});

test('a live ship makes the feed live, credited to Open Waters, and the token stays out of the answer', async () => {
    const seen = ago(5);
    upstream({ rows: [row(1, { seen })] });
    const { status, body } = await get('indopacific');
    assert.equal(status, 'live');
    assert.equal(body.meta.connected, true);
    assert.equal(body.meta.aisSource, 'open-waters');
    assert.ok(body.meta.sources.includes('openwaters.io'));
    assert.equal(body.meta.sources.includes('aisstream.io'), false);
    assert.equal(body.meta.newestObservedAt, seen);
    assert.equal(body.features[0].properties.category, 'tanker');
    assert.equal(JSON.stringify(body).includes('secret-token'), false);
    assert.equal(calls[0].headers.get('authorization'), 'Bearer secret-token');
    assert.match(calls[0].headers.get('user-agent'), /^asiawatch\/\d.*https:\/\//);
    assert.equal(calls.some(({ url }) => url.href.includes('secret-token')), false);
});

test('only volunteer position reports are kept', async () => {
    upstream({ rows: [
        row(1), row(2, { source: 'station:ed25519:x' }), row(3, { source: 'mmsi:3' }),
        row(4, { source: 'aishub' }), row(5, { source: 'aisstream' }), row(6, { source: 'somebody-new' }),
        // `seen` and `source` belong to the last message: after a name report they say nothing about the position.
        row(7, { msg_type: 'ShipStaticData' }),
        row(8, { kind: 'aton' }), row(9, { seen: undefined }), row(10, {}, [null, 1]),
    ] });
    const { features } = await fetchOpenWatersShips();
    assert.deepEqual(features.map((f) => f.properties.mmsi), ['1', '2', '3']);
});

test('one failed area does not lose the others, and the label drops it', async () => {
    upstream({ rows: [row(1)], status: (url) => (isSingapore(url) ? 200 : 500) });
    const { body } = await get('indopacific');
    assert.equal(body.features.length, 1);
    assert.deepEqual(body.meta.coverageAreas, ['Singapore']);
});

test('waters it does not cover are not called live', async () => {
    upstream({ rows: [row(1)] });
    const { status, body } = await get('middleeast');
    assert.equal(status, 'stale');
    assert.equal(body.meta.connected, false);
    assert.equal(body.meta.coverageAreas, null);
});

test('theaters share one collection', async () => {
    upstream({ rows: [row(1)] });
    await get('indopacific');
    const first = calls.length;
    await get('thailand');
    assert.equal(calls.length, first);
});

test('the label names the only waters covered, live and from the file', () => {
    const now = Date.parse('2026-12-24T00:00:00Z');
    const live = { aisSource: 'open-waters', source: 'openwaters.io', count: 9, coverageAreas: ['Singapore', 'Java Sea'], newestObservedAt: '2026-12-23T23:55:00Z' };
    assert.equal(vesselSourceLabel(live, now), 'Open Waters, only Singapore and Java Sea · newest position 5m old');
    const file = { aisSource: 'static-snapshot', source: 'ais-snapshot', snapshotProvider: 'openwaters.io', count: 9, coverageAreas: ['Singapore'], newestObservedAt: '2026-12-23T21:00:00Z' };
    assert.equal(vesselSourceLabel(file, now), 'AIS snapshot, Open Waters, only Singapore · newest position 3h old');
    assert.equal(usesOpenWaters(live) && usesOpenWaters(file), true);
    assert.equal(usesOpenWaters({ aisSource: 'axiom-overwatch' }), false);
});

test('the refresh job passes the token to the ship step and nowhere else', () => {
    const yml = (name) => readFileSync(new URL(`../.github/workflows/${name}`, import.meta.url), 'utf8');
    assert.match(yml('refresh-ais-snapshot.yml'), /OPENWATERS_TOKEN: \$\{\{ secrets\.OPENWATERS_TOKEN \}\}/);
    const publisher = yml('cloudflare-pages.yml');
    assert.match(publisher, /npm run refresh:ais\n\s+env:\n(?:\s+\w+: .*\n)*?\s+OPENWATERS_TOKEN: \$\{\{ secrets\.OPENWATERS_TOKEN \}\}/);
    assert.equal(publisher.match(/secrets\.OPENWATERS_TOKEN/g).length, 1);
});
