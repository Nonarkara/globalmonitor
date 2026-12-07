import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SW_PATH = path.join(ROOT, 'public/sw.js');

function workerFixture(network) {
    const handlers = new Map(), deleted = [], owned = new Map();
    const sw = fs.readFileSync(SW_PATH, 'utf8');
    const name = sw.match(/const CACHE_NAME = '([^']+)'/)[1];
    const cache = {
        put: async (request, response) => { owned.set(request.url, response); },
        match: async (request) => owned.get(request.url)?.clone(),
        delete: async (request) => owned.delete(request.url),
    };
    vm.runInNewContext(sw, {
        URL, Response, Headers, fetch: network,
        self: { location: { origin: 'https://fixture.invalid' }, clients: { claim() {} }, addEventListener: (type, fn) => handlers.set(type, fn) },
        caches: { open: async () => cache, match: cache.match,
            keys: async () => [name, 'gpd-v8-20261019-non-slop', 'unrelated-app-cache'],
            delete: async key => deleted.push(key) },
    });
    return {
        deleted,
        activate: () => {
            let task;
            handlers.get('activate')({ waitUntil: promise => { task = promise; } });
            return task;
        },
        request: (path, options) => {
            const request = new Request('https://fixture.invalid' + path, options);
            let response;
            handlers.get('fetch')({ request, respondWith: value => { response = value; } });
            return response || network(request);
        },
    };
}

test('worker activation deletes only known prior app caches', async () => {
    const fixture = workerFixture();
    await fixture.activate();
    assert.deepEqual(fixture.deleted, ['gpd-v8-20261019-non-slop']);
});

test('only explicitly public observations can be replayed, with source and date intact', async () => {
    let online = true;
    const date = '2026-12-01T08:00:00.000Z';
    const fixture = workerFixture(async request => {
        if (!online) throw new TypeError('offline fixture');
        return Response.json({ reading: 5 }, { headers: {
            'X-Tech-Status': 'live', 'X-Tech-Source': 'fixture', 'X-Tech-Updated-At': date,
            'Cache-Control': request.url.includes('private=1') ? 'private, no-store' : 'public',
        } });
    });
    for (const path of ['/api/sentiment?theater=thailand', '/api/sentiment?private=1', '/api/unknown-private', '/api/health'])
        assert.equal((await fixture.request(path)).status, 200);
    await fixture.request('/api/markets', { headers: { Authorization: 'Bearer fixture' } });
    online = false;
    const replay = await fixture.request('/api/sentiment?theater=thailand');
    assert.equal(replay.headers.get('X-Tech-Status'), 'stale');
    assert.equal(replay.headers.get('X-Tech-Source'), 'fixture');
    assert.equal(replay.headers.get('X-Tech-Updated-At'), date);
    for (const path of ['/api/sentiment?private=1', '/api/unknown-private', '/api/health', '/api/markets'])
        assert.equal((await fixture.request(path)).status, 503);
});

test('every STATIC_ASSETS entry in public/sw.js exists on disk', () => {
    const sw = fs.readFileSync(SW_PATH, 'utf8');
    const match = sw.match(/const STATIC_ASSETS\s*=\s*\[([\s\S]*?)\];/);
    assert.ok(match, 'STATIC_ASSETS array must exist in public/sw.js');
    const assets = [...match[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
    assert.ok(assets.length >= 4, 'STATIC_ASSETS must list core shell and logos');
    for (const asset of assets) {
        if (asset === '/' || asset === '/index.html') continue;
        const diskPath = path.join(ROOT, 'public', asset.replace(/^\//, ''));
        assert.ok(fs.existsSync(diskPath), `STATIC_ASSETS entry "${asset}" missing at ${diskPath}`);
    }
});

test('public/sw.js never replays /api/health as cached 200 and qualifies offline API reads as stale', () => {
    const sw = fs.readFileSync(SW_PATH, 'utf8');
    assert.match(sw, /pathname === '\/api\/health'/);
    assert.match(sw, /status:\s*503/);
    assert.match(sw, /headers\.set\('X-Tech-Status',\s*'stale'\)/);
    assert.match(sw, /headers\.set\('X-Tech-Cache',\s*'offline'\)/);
});
