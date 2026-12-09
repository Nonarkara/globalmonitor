import { chromium } from 'playwright';

const url = process.argv[2] || 'http://127.0.0.1:5180/';
const fixtureMode = process.argv.includes('--fixture');
const fixtureOrigin = new URL(url).origin;
const pngFixture = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4AWJiYGD4DwAAAP//cGajQwAAAAZJREFUAwABDgEC81VxbAAAAABJRU5ErkJggg==', 'base64');
if (fixtureMode && new URL(url).hostname !== '127.0.0.1') throw new Error('Fixture mode requires loopback');
const fixtures = new Map([
    ['/api/flights', [[108, 6], { hex: 'fixture-plane', callsign: 'CIVIL FIXTURE', altitude: null, velocity: null, heading: null }]],
    ['/api/vessels', [[112, 6], { mmsi: 'fixture-ship', name: 'VESSEL FIXTURE', category: 'cargo', heading: 0 }]],
    ['/data/airports/airports.geojson', [[110, 2], { name: 'AIRPORT FIXTURE', ident: 'FIX', type: 'large_airport' }]],
]);
async function installFixtures(page) {
    if (!fixtureMode) return;
    await page.route('**/*', route => {
        const req = route.request(), target = new URL(req.url());
        if (req.method() !== 'GET') return route.abort();
        if (target.protocol === 'blob:') return route.continue();
        if (target.origin !== fixtureOrigin) {
            if (target.pathname.includes('/tile/') || /\.(png|jpg)$/.test(target.pathname)) {
                return route.fulfill({ contentType: 'image/png', body: pngFixture });
            }
            if (target.pathname.endsWith('.pbf')) return route.fulfill({ contentType: 'application/x-protobuf', body: Buffer.alloc(0) });
            if (target.pathname.endsWith('.json') && target.pathname.includes('/styles/')) {
                return route.fulfill({ json: { version: 8, sources: {}, layers: [] } });
            }
            return route.abort();
        }
        if (fixtures.has(target.pathname)) {
            const [coordinates, properties] = fixtures.get(target.pathname);
            return route.fulfill({
                headers: { 'X-Tech-Source': 'synthetic-fixture', 'X-Tech-Status': 'live', 'X-Tech-Updated-At': new Date().toISOString() },
                json: { type: 'FeatureCollection', meta: { source: 'synthetic-fixture', connected: true },
                    features: [{ type: 'Feature', geometry: { type: 'Point', coordinates }, properties }] },
            });
        }
        return target.pathname.startsWith('/api/') ? route.fulfill({ status: 503, json: { error: 'Fixture unavailable' } }) : route.continue();
    });
}
const layerSpecs = [
    { button: /Aircraft \(ADS-B\)/i, layer: 'flights-icons', source: 'flights-data' },
    { button: /^Airports$/i, layer: 'airports-points', source: 'airports-data' },
    { button: /Ships \(AIS\)/i, layer: 'vessels-icons', source: 'vessels-data' },
];

const pageErrors = [];
const consoleErrors = [];
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, ...(fixtureMode ? { serviceWorkers: 'block' } : {}) });
page.setDefaultTimeout(fixtureMode ? 20000 : 60000);

page.on('pageerror', (error) => pageErrors.push({
    message: error.message,
    cause: error.cause?.message || null,
    stack: error.stack || null,
}));
page.on('console', (message) => {
    if (message.type() !== 'error') return;
    Promise.all(message.args().map(async (arg) => {
        try {
            return await arg.evaluate((value) => ({
                message: value?.message || String(value),
                cause: value?.cause?.message || null,
            }));
        } catch {
            return null;
        }
    })).then((details) => consoleErrors.push({ text: message.text(), details }));
});

try {
    await installFixtures(page);
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.getByRole('button', { name: 'Toggle layers panel' }).click();

    for (const spec of layerSpecs) {
        const button = page.getByRole('switch', { name: spec.button }).first();
        if ((await button.getAttribute('aria-checked')) !== 'true') await button.click();
    }
    if (fixtureMode) {
        await page.keyboard.press('Escape');
        await page.locator('[data-layers-open="false"]').waitFor();
        await page.waitForFunction(() => !!window.__GM_MAP__);
    }

    await page.waitForFunction(
        async (specs) => (await Promise.all(specs.map(async ({ layer, source }) => {
            const map = window.__GM_MAP__;
            const data = await map?.getSource(source)?.getData?.();
            return Boolean(map?.getLayer(layer) && data?.features?.length > 0);
        }))).every(Boolean),
        layerSpecs,
        { timeout: fixtureMode ? 20000 : 30000 },
    ).catch(async error => {
        console.error('Layer readiness:', await page.evaluate(specs => Promise.all(specs.map(async ({layer, source}) => {
            const map = window.__GM_MAP__, src = map?.getSource(source);
            return { layer, loaded: !!map?.getLayer(layer), count: (await src?.getData?.())?.features?.length ?? null };
        })), layerSpecs));
        throw error;
    });

    const layers = await page.evaluate(async (specs) => {
        const map = window.__GM_MAP__;
        return Object.fromEntries(await Promise.all(specs.map(async ({ layer, source }) => {
            const data = await map.getSource(source)?.getData?.();
            return [layer, data?.features?.length || 0];
        })));
    }, layerSpecs);

    for (const { layer, source } of layerSpecs) {
        // The style can reload once after first paint; wait for the layer to be back rather than sampling a moment it is mid-swap.
        if (fixtureMode) await page.waitForFunction((id) => !!window.__GM_MAP__?.getLayer(id) && window.__GM_MAP__.isStyleLoaded(), layer, { timeout: 20000 });
        if (fixtureMode) await page.waitForFunction(async ({ layer, source }) => {
            const map = window.__GM_MAP__, geojson = await map?.getSource(source)?.getData?.();
            const coordinates = geojson?.features?.[0]?.geometry?.coordinates;
            return coordinates && map.getLayer(layer)
                && map.queryRenderedFeatures(map.project(coordinates), { layers: [layer] }).length > 0;
        }, { layer, source }, { timeout: 20000 });
        const point = await page.evaluate(async ({ layerId, sourceId }) => {
            const map = window.__GM_MAP__;
            const data = await map.getSource(sourceId)?.getData?.();
            const feature = data?.features?.find((item) => {
                const [lon, lat] = item.geometry?.coordinates || [];
                if (!Number.isFinite(lon) || !Number.isFinite(lat)) return false;
                const projected = map.project([lon, lat]);
                return projected.x >= 0 && projected.y >= 0
                    && projected.x <= map.getCanvas().clientWidth
                    && projected.y <= map.getCanvas().clientHeight;
            });
            if (!feature || !map.getLayer(layerId)) return null;
            const [lon, lat] = feature.geometry.coordinates;
            const projected = map.project([lon, lat]);
            const rect = map.getCanvas().getBoundingClientRect();
            return { x: rect.left + projected.x, y: rect.top + projected.y };
        }, { layerId: layer, sourceId: source });

        if (fixtureMode && !point) {
            const diagnostic = await page.evaluate(async ({ layerId, sourceId }) => {
                const map = window.__GM_MAP__;
                const coordinates = (await map.getSource(sourceId)?.getData?.())?.features?.[0]?.geometry?.coordinates;
                const center = map.getCenter();
                return { layerPresent: !!map.getLayer(layerId), center: [center.lng, center.lat],
                    canvas: [map.getCanvas().clientWidth, map.getCanvas().clientHeight],
                    point: coordinates ? map.project(coordinates) : null };
            }, { layerId: layer, sourceId: source });
            throw new Error(`No visible synthetic point in ${layer}: ${JSON.stringify(diagnostic)}`);
        }
        if (point) {
            await page.mouse.move(point.x, point.y);
            if (fixtureMode) {
                const popup = page.locator('.maplibregl-popup').first();
                await popup.waitFor({ state: 'visible', timeout: 5000 });
                if (layer === 'flights-icons') {
                    const rows = await popup.innerText();
                    if (!/Altitude\s+—/i.test(rows) || !/Heading\s+—/i.test(rows)) throw new Error('Unknown flight metrics rendered as observations');
                }
                await page.mouse.move(4, 4);
                await popup.waitFor({ state: 'hidden', timeout: 5000 });
            } else await page.waitForTimeout(250);
        }
    }

    const state = await page.evaluate(() => ({
        errorBoundary: document.body.innerText.includes('Something went wrong'),
        mapFailed: document.body.innerText.includes('Map failed to render'),
        mapCanvas: document.querySelectorAll('.maplibregl-canvas').length,
        popupCount: document.querySelectorAll('.maplibregl-popup').length,
        headerLogos: [...document.querySelectorAll('.header-brand-logo')].map((img) => ({
            alt: img.alt,
            loaded: img.complete && img.naturalWidth > 0,
        })),
    }));

    await page.getByRole('button', { name: 'Tools and advanced options' }).click();
    await page.getByRole('menuitem', { name: /About/i }).click();
    const aboutDialog = page.getByRole('dialog');
    await aboutDialog.waitFor({ state: 'visible' });
    await page.waitForFunction(() => [...document.querySelectorAll('[role="dialog"] img')]
        .every((img) => img.complete), null, { timeout: 10000 });
    const aboutState = await aboutDialog.evaluate((dialog) => ({
        fundedBy: dialog.innerText.includes('FUNDED BY'),
        executedBy: dialog.innerText.includes('EXECUTED BY'),
        creators: dialog.innerText.includes('Dr. Non Arkaraprasertkul')
            && dialog.innerText.includes('Dr. Poon Thiengburanathum'),
        logos: [...dialog.querySelectorAll('img')].map((img) => ({
            alt: img.alt,
            loaded: img.complete && img.naturalWidth > 0,
        })),
    }));
    await page.keyboard.press('Escape');

    const mobileErrors = [];
    const mobilePage = await browser.newPage({ viewport: { width: 375, height: 812 }, ...(fixtureMode ? { serviceWorkers: 'block' } : {}) });
    await installFixtures(mobilePage);
    mobilePage.on('pageerror', (error) => mobileErrors.push(error.message));
    await mobilePage.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await mobilePage.locator('.maplibregl-canvas').waitFor({ state: 'visible', timeout: 30000 });
    const mobileState = await mobilePage.evaluate(() => ({
        errorBoundary: document.body.innerText.includes('Something went wrong'),
        mapCanvas: document.querySelectorAll('.maplibregl-canvas').length,
        fitsViewport: document.documentElement.scrollWidth <= window.innerWidth + 1,
    }));
    await mobilePage.close();

    await page.waitForTimeout(500);
    const relevantPageErrors = pageErrors.filter((error) => (
        !error.stack?.includes('https://www.youtube.com/')
    ));
    const relevantConsoleErrors = consoleErrors.filter(({ text }) => (
        /DOMTokenList|Map failed to render|Something went wrong|TypeError|RECOVERABLE_CAUSE/i.test(text)
    ));
    console.log(JSON.stringify({
        url,
        layers,
        state,
        aboutState,
        mobileState,
        pageErrors,
        relevantPageErrors,
        mobileErrors,
        relevantConsoleErrors,
    }, null, 2));
    if (
        state.errorBoundary
        || state.mapFailed
        || state.mapCanvas !== 1
        || state.headerLogos.length !== 4
        || state.headerLogos.some((logo) => !logo.loaded)
        || !aboutState.fundedBy
        || !aboutState.executedBy
        || !aboutState.creators
        || aboutState.logos.some((logo) => !logo.loaded)
        || mobileState.errorBoundary
        || mobileState.mapCanvas !== 1
        || !mobileState.fitsViewport
        || relevantPageErrors.length > 0
        || mobileErrors.length > 0
        || relevantConsoleErrors.length > 0
    ) {
        process.exitCode = 1;
    }
} finally {
    await browser.close();
}
