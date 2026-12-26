/**
 * Conservation law for ships: the feed is `connected` only when a live source
 * answered AND a ship in view was heard less than 24 h ago. A file is not a feed,
 * whoever filled it. Ported by hand from the flagship (branch `classic`), where
 * production served June 2026 positions as live in December.
 */
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { getSharedCache } from '../functions/_lib/cache.mjs';
import { handleApiRequest } from '../functions/_lib/router.mjs';

const realFetch = globalThis.fetch;
const HOUR = 3600 * 1000;
const ago = (hours) => new Date(Date.now() - hours * HOUR).toISOString();
const OLD = '2026-06-23T01:05:01.576+00:00';
const COLLECTED = '2026-06-23T01:10:19.825Z';

// Production has both keys bound; the VesselFinder fleet is empty.
process.env.AISSTREAM_API_KEY = 'test';
process.env.VESSELFINDER_FLEET_KEY = 'test';

const ship = (id, timestamp, source = 'axiom-overwatch.io') => ({
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [103.4, 1.2] },
    properties: { imo: id, mmsi: id, name: `SHIP ${id}`, speed: 13, course: 90, timestamp, source },
});

/** upstream: ships Axiom returns, or null when it is down. file: ships in the committed snapshot. */
const serve = async ({ upstream = null, file = [], fileSource = 'axiom-overwatch.io', collectedAt = COLLECTED, theater = 'global' }) => {
    getSharedCache().clear();
    const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    const snapshot = () => json({ features: file, meta: { source: fileSource, collectedAt } });
    globalThis.fetch = async (input) => {
        const host = new URL(input.url ?? input).hostname;
        if (host === 'www.axiomoverwatch.io') return upstream ? json({ features: upstream, meta: {} }) : json({}, 503);
        if (host === 'api.vesselfinder.com') return json([]); // the fleet is empty and answers without error
        return snapshot();
    };
    // The aisstream socket is not a Worker path; claim to be one so the test never dials out.
    Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'Cloudflare-Workers' }, configurable: true });
    const get = () => handleApiRequest(new Request(`https://site.test/api/vessels?theater=${theater}`), {}, snapshot);
    const response = await get();
    const again = await get(); // the cache hit must tell the same story
    assert.equal(again.headers.get('x-tech-status'), response.headers.get('x-tech-status'));
    assert.equal(again.headers.get('x-tech-updated-at'), response.headers.get('x-tech-updated-at'));
    return { status: response.headers.get('x-tech-status'), updatedAt: response.headers.get('x-tech-updated-at'), body: await response.json() };
};

afterEach(() => { globalThis.fetch = realFetch; });

test('an old snapshot file is never connected, whatever provider filled it', async () => {
    const { status, updatedAt, body } = await serve({ file: [ship('1', '2026-04-06T09:48:16Z'), ship('2', OLD)] });
    assert.equal(body.meta.connected, false);
    assert.equal(status, 'stale');
    assert.equal(body.meta.staticSnapshot, true);
    assert.equal(body.meta.source.includes('axiom'), false, 'the file is not the provider');
    assert.equal(body.meta.newestObservedAt, new Date(OLD).toISOString());
    assert.equal(body.meta.heardWithin24h, 0);
    assert.equal(body.features.length, 0, 'older than 48 h is not drawn');
    assert.equal(body.meta.staleDropped, 2, 'but it is counted');
    assert.equal(updatedAt, new Date(OLD).toISOString());
});

test('no Axiom position is published as a file, and the refresh job cannot add one', async () => {
    const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
    const committed = JSON.parse(read('public/data/ais/ais-snapshot.json'));
    assert.equal(committed.features.some((f) => f.properties.source.includes('axiom')), false);
    assert.doesNotMatch(read('scripts/refresh-ais-snapshot.mjs'), /import .*axiom/i);
    const { status, updatedAt, body } = await serve({ file: [], fileSource: null, collectedAt: null });
    assert.equal(body.features.length, 0);
    assert.equal(body.meta.connected, false);
    assert.equal(status, 'stale');
    assert.equal(body.meta.newestObservedAt, null);
    assert.ok(!updatedAt, 'nothing was heard, so there is no time to report');
});

test('with no ships the refresh job warns, writes nothing and lets the aircraft step run', () => {
    const file = new URL('../public/data/ais/ais-snapshot.json', import.meta.url);
    const before = readFileSync(file, 'utf8');
    // A key too short to use, so the script never dials out.
    const out = execFileSync(process.execPath, [fileURLToPath(new URL('../scripts/refresh-ais-snapshot.mjs', import.meta.url))],
        { env: { ...process.env, AISSTREAM_API_KEY: 'x' }, encoding: 'utf8', timeout: 20000 }); // throws on a non-zero exit
    assert.match(out, /^::warning title=Ships not refreshed::/m);
    assert.equal(readFileSync(file, 'utf8'), before);
});

test('live ships elsewhere do not hide how old the ships in view are', async () => {
    const elsewhere = { ...ship('far', ago(1)), geometry: { type: 'Point', coordinates: [-70, 40] } };
    const { status, updatedAt, body } = await serve({ upstream: [elsewhere], file: [ship('1', OLD)], theater: 'thailand' });
    assert.equal(body.meta.connected, false);
    assert.equal(status, 'stale');
    assert.equal(body.meta.staticSnapshot, true);
    assert.equal(body.meta.staleDropped, 1);
    assert.equal(updatedAt, new Date(OLD).toISOString());
});

test('a snapshot file with a ship heard an hour ago is still a file', async () => {
    const { status, body } = await serve({ file: [ship('1', ago(1))] });
    assert.equal(body.meta.connected, false);
    assert.equal(status, 'stale');
    assert.equal(body.meta.heardWithin24h, 1);
});

test('a live source that answers with only old positions is not connected', async () => {
    const { status, body } = await serve({ upstream: [ship('1', OLD)] });
    assert.equal(body.meta.staticSnapshot, false);
    assert.equal(body.meta.connected, false);
    assert.equal(status, 'stale');
    assert.equal(body.meta.newestObservedAt, new Date(OLD).toISOString());
});

test('ships without a time are not counted as heard, and the header falls back to the collection time', async () => {
    const { status, updatedAt, body } = await serve({ file: [ship('1', undefined, 'aisstream.io')], fileSource: 'aisstream.io' });
    assert.equal(body.meta.connected, false);
    assert.equal(status, 'stale');
    assert.equal(body.meta.newestObservedAt, null);
    assert.equal(body.meta.heardWithin24h, 0);
    assert.equal(updatedAt, COLLECTED);
});

test('a live source with a ship heard today is connected; no old ones are drawn', async () => {
    const newest = ago(1);
    const upstream = Array.from({ length: 4000 }, (_, i) => ship(String(i), i % 2 ? OLD : ago(3)));
    upstream[2777] = ship('newest', newest);
    const { status, updatedAt, body } = await serve({ upstream });
    assert.equal(body.meta.connected, true);
    assert.equal(status, 'live');
    assert.equal(updatedAt, newest);
    assert.equal(body.features.length, 1200);
    assert.ok(body.features.every((f) => f.properties.timestamp !== OLD));
});

test('the map label states the file, who filled it and how old the newest ship is', async () => {
    const { vesselSourceLabel } = await import('../src/utils/vesselLabel.js');
    const now = Date.parse('2026-12-24T00:00:00Z');
    const file = { aisSource: 'static-snapshot', source: 'ais-snapshot', staticSnapshotAt: '2026-12-22T00:00:00Z' };
    assert.equal(vesselSourceLabel({ ...file, snapshotProvider: 'axiom-overwatch.io', newestObservedAt: '2026-12-22T12:00:00Z' }, now),
        'AIS snapshot, Axiom Overwatch · newest position 1d old');
    assert.equal(vesselSourceLabel({ ...file, snapshotProvider: 'aisstream.io', newestObservedAt: null }, now),
        'AIS snapshot · collected 2d ago, ship times unknown');
    assert.equal(vesselSourceLabel({ aisSource: 'axiom-overwatch', source: 'axiom-overwatch.io', newestObservedAt: '2026-12-23T21:00:00Z' }, now),
        'Axiom Overwatch · newest position 3h old');
    assert.equal(vesselSourceLabel({ aisSource: 'axiom-overwatch', source: 'axiom-overwatch.io' }, now),
        'Axiom Overwatch · ship times unknown');
    assert.equal(vesselSourceLabel({ aisSource: null, source: 'vesselfinder-fleet', count: 0, newestObservedAt: null }, now),
        'AIS feed unavailable');
});
