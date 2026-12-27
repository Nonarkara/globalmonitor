#!/usr/bin/env node
/** Refresh the static OpenSky safety snapshot used when Cloudflare is upstream-throttled. */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchOpenSkyPayload } from '../server/lib/opensky.mjs';
import { spreadSamplePointCollection } from '../src/utils/geojsonValidate.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outputPath = process.env.FLIGHT_SNAPSHOT_PATH
    || path.join(root, 'public', 'data', 'flights', 'opensky-snapshot.geojson');
const LIVE_URL = 'https://asia.nonarkara.org/data/flights/opensky-snapshot.geojson';
const MAX_SNAPSHOT_AIRCRAFT = 2000;

// When a code deploy cannot reach OpenSky, ship what is live rather than the older committed file.
async function keepLiveIfNewer() {
    try {
        const live = await (await fetch(LIVE_URL, { signal: AbortSignal.timeout(12000) })).json();
        const local = JSON.parse(await fs.readFile(outputPath, 'utf8'));
        if (live.features?.length && Date.parse(live.meta?.collectedAt) > Date.parse(local.meta?.collectedAt)) {
            await fs.writeFile(outputPath, `${JSON.stringify(live)}\n`, 'utf8');
            console.log(`Kept the live snapshot from ${live.meta.collectedAt}`);
        }
    } catch (error) {
        console.log(`Live snapshot unavailable: ${error.message}`);
    }
}

try {
    const payload = await fetchOpenSkyPayload('global');
    if (!payload.features?.length) throw new Error(payload.meta?.error || 'OpenSky returned no aircraft');

    const sampled = spreadSamplePointCollection(payload, MAX_SNAPSHOT_AIRCRAFT).collection;
    const snapshot = {
        ...sampled,
        meta: {
            ...payload.meta,
            source: 'opensky-snapshot',
            collectedAt: new Date().toISOString(),
            count: sampled.features.length,
            upstreamCount: payload.features.length,
            refreshHint: 'npm run refresh:flights (scheduled every 15 minutes)',
        },
    };
    await fs.mkdir(path.dirname(outputPath), { recursive: true });
    await fs.writeFile(outputPath, `${JSON.stringify(snapshot)}\n`, 'utf8');
    console.log(`Wrote ${snapshot.features.length}/${payload.features.length} aircraft to ${outputPath}`);
} catch (error) {
    try {
        await fs.access(outputPath);
        console.log(`::warning title=Aircraft not refreshed::${error.message}`);
        if (process.env.STRICT_FLIGHT_SNAPSHOT === '1') process.exitCode = 1;
        else await keepLiveIfNewer();
    } catch {
        console.error(`Flight refresh failed and no snapshot exists: ${error.message}`);
        process.exitCode = 1;
    }
}
