import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { mapAperture } from './map-aperture.mjs';

const url = new URL(process.argv[2] || 'http://127.0.0.1:5227/');
assert.equal(url.hostname, '127.0.0.1', 'use a read-only loopback preview');
const shots = process.argv[3];
if (shots) await mkdir(shots, { recursive: true });
const browser = await chromium.launch();
const cases = [[320, 568, 1], [320, 568, 2], [375, 812, 1], [390, 844, 1], [568, 320, 1], [768, 1024, 1], [1024, 900, 1], [1440, 900, 1]];
const failures = [];
try {
    for (const [width, height, scale] of cases) {
        const page = await browser.newPage({ viewport: { width, height }, serviceWorkers: 'block', reducedMotion: 'reduce' });
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.route('**/*', route => {
            const req = route.request(), target = new URL(req.url());
            if (req.method() !== 'GET' || target.origin !== url.origin) return route.abort();
            return target.pathname.startsWith('/api/') ? route.fulfill({ status: 503, json: {} }) : route.continue();
        });
        await page.goto(url.href, { waitUntil: 'domcontentloaded' });
        if (scale === 2) await page.addStyleTag({ content: 'html{font-size:200%!important}' });
        await page.locator('.maplibregl-canvas').waitFor();
        await page.evaluate(() => document.fonts.ready);
        await page.waitForFunction(() => {
            const r = document.querySelector('.maplibregl-canvas').getBoundingClientRect();
            return r.height > 0 && r.width > 0;
        });
        const measure = async () => ({ ...await page.evaluate(mapAperture), ...await page.evaluate(() => {
            const escaped = [...document.querySelectorAll('.header-controls button,.header-controls select')]
                .filter(el => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden')
                .filter(el => {
                    const r = el.getBoundingClientRect();
                    return r.left < 0 || r.right > innerWidth + .5 || !el.contains(document.elementFromPoint(r.x+r.width/2, r.y+r.height/2));
                }).map(el => el.getAttribute('aria-label') || el.textContent);
            return {
                header: Math.round(document.querySelector('.header-bar').getBoundingClientRect().height),
                ticker: Math.round(document.querySelector('.news-ticker-wrapper').getBoundingClientRect().height),
                overflow: document.documentElement.scrollWidth - innerWidth, escaped };
        }) });
        const geometry = await measure();
        console.log(width, height, scale, JSON.stringify(geometry));
        if (shots) await page.screenshot({ path: `${shots}/${width}-${height}-${scale}.png` });
        if (geometry.share < .6 || geometry.overflow > 1 || geometry.escaped.length)
            failures.push({ width, height, scale, geometry });
        if (width === 320 && scale === 1) {
            const sources = page.getByRole('button', { name: 'Sources', exact: true });
            await sources.focus();
            await page.keyboard.press('Enter');
            assert.equal(await sources.getAttribute('aria-expanded'), 'true');
            await page.locator('#map-source-readings .map-legend-item').first().waitFor();
            await page.keyboard.press('Enter');
            assert.equal(await sources.getAttribute('aria-expanded'), 'false');
            const plate = page.locator('.map-legend--traffic[data-narrow-open="false"]');
            await plate.evaluate(element => {
                // Override the compact shell's important width in the
                // falsifier; a lower-specificity rule left the plate narrow.
                for (const [prop, value] of Object.entries({ width: '196px', height: '310px', 'min-height': '310px' })) {
                    element.style.setProperty(prop, value, 'important');
                }
            });
            assert.ok((await measure()).share < .6, 'reinstating the obstructing plate must fail the same gate');
        }
        assert.deepEqual(errors, []);
        await page.close();
    }
    assert.deepEqual(failures, [], 'first screen must expose at least 60% usable map with reachable controls');
} finally {
    await browser.close();
}
