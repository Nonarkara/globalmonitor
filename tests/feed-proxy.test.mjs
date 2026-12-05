import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handleFeedProxyRequest, inspectUpstream } from '../server/lib/feedProxy.mjs';
import { handleApiRequest } from '../functions/_lib/router.mjs';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

const USED_UPSTREAMS = [
    'https://feeds.reuters.com/reuters/worldNews',
    'https://feeds.reuters.com/Reuters/worldNews',
    'https://rsshub.app/apnews/topics/middle-east',
    'https://news.yahoo.com/rss/world',
    'https://feeds.bbci.co.uk/news/world/rss.xml',
    'https://feeds.bbci.co.uk/news/world/middle_east/rss.xml',
    'https://www.aljazeera.com/xml/rss/all.xml',
    'https://www.theguardian.com/world/rss',
    'http://rss.cnn.com/rss/edition_world.rss',
    'https://rss.dw.com/rdf/rss-en-world',
    'https://www.france24.com/en/middle-east/rss',
    'https://www.euronews.com/rss?level=theme&name=news',
    'https://www.trtworld.com/rss',
    'https://api.reliefweb.int/v1/reports?appname=monitor&limit=10',
    'https://api.acleddata.com/acled/read/?limit=1&format=json',
    'https://api.unhcr.org/population/v1/population/?limit=1',
    'https://query1.finance.yahoo.com/v8/finance/chart/BZ=F?interval=1d&range=2d',
    'https://query2.finance.yahoo.com/v8/finance/chart/CL%3DF?interval=1d&range=1d',
    'https://opensky-network.org/api/states/all?lamin=10&lomin=24&lamax=42&lomax=65',
    'https://api.hpc.tools/v1/public/plan/year/2025?format=json',
    'https://news.google.com/rss/search?q=Thailand&hl=en&gl=US&ceid=US:en',
];

const memoryCache = () => {
    const m = new Map();
    return {
        async match(req) {
            const hit = m.get(req.url);
            return hit ? hit.clone() : undefined;
        },
        async put(req, res) {
            m.set(req.url, res.clone());
        },
    };
};

const req = (path, { origin } = {}) => {
    const headers = {};
    if (origin) headers.origin = origin;
    return new Request(`https://asia.nonarkara.org${path}`, { headers });
};

test('allowlist covers the feeds the dashboards actually request', () => {
    for (const target of USED_UPSTREAMS) {
        const inspected = inspectUpstream(target);
        assert.equal(inspected.ok, true, target);
    }
});

test('allowlist rejects open-proxy, loopback, credentials, odd ports, and rsshub outside /apnews/', () => {
    const rejected = [
        'https://example.com/',
        'https://169.254.169.254/latest/meta-data/',
        'http://127.0.0.1/',
        'http://localhost/rss',
        'https://feeds.bbci.co.uk.evil.example/rss.xml',
        'https://user:pass@feeds.bbci.co.uk/news/world/rss.xml',
        'https://feeds.bbci.co.uk:8443/news/world/rss.xml',
        'file:///etc/passwd',
        'https://rsshub.app/twitter/user/someone',
        'https://rsshub.app/apnews/../../admin',
        'not a url',
    ];
    for (const target of rejected) {
        const inspected = inspectUpstream(target);
        assert.equal(inspected.ok, false, target);
        assert.equal(inspected.status, 400);
    }
});

test('missing url matches the Fly contract; a foreign host is not fetched', async () => {
    const missing = await handleFeedProxyRequest(req('/api/proxy/get'));
    assert.equal(missing.status, 400);
    assert.deepEqual(await missing.json(), { error: 'Missing ?url= parameter' });
    assert.equal(missing.headers.get('x-tech-status'), 'offline');

    let fetched = 0;
    const blocked = await handleFeedProxyRequest(
        req(`/api/proxy/raw?url=${encodeURIComponent('https://example.com/')}`),
        { fetchImpl: async () => { fetched += 1; throw new Error('should not fetch'); } }
    );
    assert.equal(blocked.status, 400);
    assert.equal((await blocked.json()).error, 'url host not allowed');
    assert.equal(fetched, 0);
});

test('raw returns the body; get wraps contents; only an allowlisted origin gets CORS', async () => {
    const fetchImpl = async () => new Response('<rss>ok</rss>', {
        status: 200,
        headers: { 'content-type': 'text/xml; charset=utf-8' },
    });
    const target = encodeURIComponent('https://feeds.bbci.co.uk/news/world/rss.xml');

    const raw = await handleFeedProxyRequest(
        req(`/api/proxy/raw?url=${target}`, { origin: 'https://middleeast-monitor.pages.dev' }),
        { fetchImpl, cacheStore: null }
    );
    assert.equal(raw.status, 200);
    assert.equal(await raw.text(), '<rss>ok</rss>');
    assert.match(raw.headers.get('content-type'), /^text\/xml/);
    assert.equal(raw.headers.get('access-control-allow-origin'), 'https://middleeast-monitor.pages.dev');
    assert.match(raw.headers.get('cache-control'), /s-maxage=180/);

    const wrapped = await handleFeedProxyRequest(
        req(`/api/proxy/get?url=${target}`, { origin: 'https://evil.example' }),
        { fetchImpl, cacheStore: null }
    );
    const body = await wrapped.json();
    assert.equal(body.contents, '<rss>ok</rss>');
    assert.equal(body.status.content_type.startsWith('text/xml'), true);
    assert.equal(wrapped.headers.get('access-control-allow-origin'), null);
    assert.equal(wrapped.headers.get('x-tech-source'), 'feed-proxy');
});

test('redirects off the allowlist are not followed', async () => {
    const calls = [];
    const fetchImpl = async (url) => {
        calls.push(url);
        return new Response(null, {
            status: 302,
            headers: { location: 'https://example.com/stolen' },
        });
    };
    const res = await handleFeedProxyRequest(
        req(`/api/proxy/raw?url=${encodeURIComponent('https://feeds.bbci.co.uk/news/world/rss.xml')}`),
        { fetchImpl, cacheStore: null }
    );
    assert.equal(res.status, 400);
    assert.deepEqual(calls, ['https://feeds.bbci.co.uk/news/world/rss.xml']);
});

test('an allowlisted redirect is followed once', async () => {
    const calls = [];
    const fetchImpl = async (url) => {
        calls.push(url);
        if (calls.length === 1) {
            return new Response(null, {
                status: 301,
                headers: { location: 'https://feeds.bbci.co.uk/news/world/middle_east/rss.xml' },
            });
        }
        return new Response('<rss>me</rss>', { status: 200, headers: { 'content-type': 'application/rss+xml' } });
    };
    const res = await handleFeedProxyRequest(
        req(`/api/proxy/raw?url=${encodeURIComponent('https://feeds.bbci.co.uk/news/world/rss.xml')}`),
        { fetchImpl, cacheStore: null }
    );
    assert.equal(res.status, 200);
    assert.equal(await res.text(), '<rss>me</rss>');
    assert.deepEqual(calls, [
        'https://feeds.bbci.co.uk/news/world/rss.xml',
        'https://feeds.bbci.co.uk/news/world/middle_east/rss.xml',
    ]);
});

test('oversized upstream bodies are refused', async () => {
    const fetchImpl = async () => new Response('x'.repeat(2_000_001), {
        status: 200,
        headers: { 'content-type': 'text/plain' },
    });
    const res = await handleFeedProxyRequest(
        req(`/api/proxy/raw?url=${encodeURIComponent('https://news.yahoo.com/rss/world')}`),
        { fetchImpl, cacheStore: null }
    );
    assert.equal(res.status, 502);
    assert.equal((await res.json()).message, 'upstream response too large');
});

test('Cache API answers the second request without a second fetch', async () => {
    let calls = 0;
    const fetchImpl = async () => {
        calls += 1;
        return new Response('{"chart":1}', { status: 200, headers: { 'content-type': 'application/json' } });
    };
    const cacheStore = memoryCache();
    const path = `/api/proxy/get?url=${encodeURIComponent('https://query1.finance.yahoo.com/v8/finance/chart/BZ=F?interval=1d&range=2d')}`;
    const first = await handleFeedProxyRequest(req(path), { fetchImpl, cacheStore });
    assert.equal((await first.json()).contents, '{"chart":1}');
    assert.equal(first.headers.get('x-tech-cache'), 'miss');
    const second = await handleFeedProxyRequest(req(path), { fetchImpl, cacheStore });
    assert.equal((await second.json()).contents, '{"chart":1}');
    assert.equal(second.headers.get('x-tech-cache'), 'hit');
    assert.equal(calls, 1);
});

test('non-GET is rejected', async () => {
    const res = await handleFeedProxyRequest(new Request('https://asia.nonarkara.org/api/proxy/raw', { method: 'POST' }));
    assert.equal(res.status, 405);
});

test('Pages router serves the relay and refuses a foreign host', async () => {
    const res = await handleApiRequest(
        new Request(`https://globalmonitor.nonarkara.org/api/proxy/get?url=${encodeURIComponent('https://example.com/')}`),
        {}
    );
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error, 'url host not allowed');
});

test('frontend feed fallbacks call same-origin /api/proxy and not fly.dev', () => {
    const news = read('src/services/regionalCountryNews.js');
    const markets = read('src/services/marketData.js');
    const client = read('src/services/backendClient.js');
    assert.match(news, /\/api\/proxy\/get\?url=/);
    assert.match(markets, /\/api\/proxy\/raw\?url=/);
    assert.match(client, /VITE_API_BASE_URL/);
    assert.doesNotMatch(`${news}\n${markets}\n${client}`, /fly\.dev/);
    assert.match(read('server/index.mjs'), /handleFeedProxyRequest/);
    assert.match(read('functions/_lib/router.mjs'), /handleFeedProxyRequest/);
});
