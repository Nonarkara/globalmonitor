import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { chromium } from 'playwright';

const oldWorker = execFileSync('git', ['show', '75767340:public/sw.js']);
const candidateWorker = await readFile('dist/sw.js');
const cacheName = worker => String(worker).match(/const CACHE_NAME = '([^']+)'/)[1];
const [oldCache, nextCache] = [oldWorker, candidateWorker].map(cacheName);
let candidate = false, offline = false;
const date = '2026-12-01T08:00:00.000Z';
const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) {
        if (offline) return res.destroy();
        return res.writeHead(200, {
            'Content-Type': 'application/json', 'X-Tech-Status': 'live',
            'X-Tech-Updated-At': date, 'X-Tech-Source': 'synthetic',
            'Cache-Control': url.searchParams.has('private') ? 'private, no-store' : 'public',
        }).end('{"reading":5}');
    }
    if (url.pathname === '/sw.js')
        return res.writeHead(200, { 'Content-Type': 'application/javascript', 'Cache-Control': 'no-store' })
            .end(candidate ? candidateWorker : oldWorker);
    if (url.pathname === '/' || url.pathname === '/index.html')
        return res.writeHead(200, { 'Content-Type': 'text/html' })
            .end('<script>navigator.serviceWorker.register("/sw.js")</script><p>Loopback upgrade fixture</p>');
    // Non-network stand-ins for old and new shell asset bodies.
    res.writeHead(200, { 'Content-Type': 'image/png' }).end();
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
    browser = await chromium.launch();
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    assert.deepEqual(await page.evaluate(() => caches.keys()), [oldCache]);
    await page.evaluate(() => caches.open('unrelated-app'));
    candidate = true;
    await page.evaluate(async () => (await navigator.serviceWorker.ready).update());
    await page.waitForFunction(async ([oldKey, nextKey]) => {
        const keys = await caches.keys();
        return !keys.includes(oldKey) && keys.includes(nextKey) && keys.includes('unrelated-app')
            && navigator.serviceWorker.controller?.state === 'activated';
    }, [oldCache, nextCache]);
    await page.reload();
    const paths = ['/api/sentiment', '/api/sentiment?private=1', '/api/health', '/api/private-fixture'];
    const probe = () => page.evaluate(paths => Promise.all(paths.map(async pathname => {
        const r = await fetch(pathname);
        return { status: r.status, tier: r.headers.get('X-Tech-Status'),
            date: r.headers.get('X-Tech-Updated-At'), source: r.headers.get('X-Tech-Source') };
    })), paths);
    assert.equal((await probe())[0].tier, 'live');
    offline = true;
    const [stale, ...unavailable] = await probe();
    assert.deepEqual(stale, { status: 200, tier: 'stale', date, source: 'synthetic' });
    assert.ok(unavailable.every(item => item.status === 503 && item.tier === 'unavailable'));
    offline = false;
    assert.equal((await probe())[0].tier, 'live');
    console.log('Browser upgrade passed: unrelated cache preserved; offline data stayed dated; private, unknown and health not replayed.');
} finally {
    await browser?.close();
    server.close();
}
