#!/usr/bin/env node
/**
 * Collect AIS vessels and write static snapshot for Cloudflare Pages.
 * Source: aisstream.io WebSocket (Node). Never Axiom Overwatch: this file is public.
 *
 * Usage: node scripts/refresh-ais-snapshot.mjs
 * Requires: AISSTREAM_API_KEY in .env.local
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { box, fetchAisSnapshotWithRetry } from '../functions/_lib/aisSnapshot.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'public', 'data', 'ais');
const SNAPSHOT_FILE = 'ais-snapshot.json';

const loadEnvFile = (filename) => {
    const filePath = path.join(ROOT, filename);
    if (!fs.existsSync(filePath)) return;
    for (const line of fs.readFileSync(filePath, 'utf8').split('\n')) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const eq = trimmed.indexOf('=');
        if (eq < 0) continue;
        const key = trimmed.slice(0, eq).trim();
        const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
        if (!process.env[key]) process.env[key] = val;
    }
};

loadEnvFile('.env.local');
loadEnvFile('.env');

const apiKey = process.env.AISSTREAM_API_KEY || '';
let features = [];
let source = null;
let rawSeen = null;
let collectMs = null;

// The dashboard is Asia-facing, so a snapshot is only useful if it actually
// contains Asian vessels. That is the invariant this script has to protect.
const ASIA = [60, -12, 150, 55]; // [minLon, minLat, maxLon, maxLat]
const countInAsia = (list) => list.filter((f) => {
    const [lon, lat] = f?.geometry?.coordinates || [];
    return lon >= ASIA[0] && lon <= ASIA[2] && lat >= ASIA[1] && lat <= ASIA[3];
}).length;
// Enough to be worth drawing. Every refresh starts from the committed empty file,
// so there is no better snapshot to protect by demanding more.
const MIN_ASIA_VESSELS = 50;

// Axiom Overwatch is not asked: its suppliers do not let it pass positions on, and
// this file is public. That leaves aisstream, whose free feed follows receiver
// density, and which closes on 2026-12-31 (github.com/aisstream/aisstream).
if (countInAsia(features) < MIN_ASIA_VESSELS && apiKey.length >= 8) {
    collectMs = Number(process.env.AIS_COLLECT_MS) || 180_000;
    console.log(`[refresh-ais-snapshot] Collecting from aisstream WebSocket (${collectMs / 1000}s)…`);
    const result = await fetchAisSnapshotWithRetry(apiKey, {
        // The Asia box counted above, plus the Gulf theater.
        boundingBoxes: [box(...ASIA), box(24, 10, 65, 42)],
        timeoutMs: collectMs,
        maxVessels: 8000,
        maxAttempts: 1,
        earlyExit: false,
    });
    const streamed = result.features || [];
    console.warn(`[refresh-ais-snapshot] aisstream: ${streamed.length} vessels, ${countInAsia(streamed)} in Asia (rawSeen=${result.rawSeen ?? 0}${result.error ? `, ${result.error}` : ''})`);
    if (countInAsia(streamed) > countInAsia(features)) {
        features = streamed;
        source = 'aisstream.io';
        rawSeen = result.rawSeen ?? null;
    } else {
        collectMs = null;
    }
}

// Publishing a snapshot the map cannot draw is worse than keeping yesterday's:
// the UI would sit on "Awaiting AIS feed…" with no indication anything is wrong.
// Leave the existing file in place and raise a warning on the run. Exit 0: failing
// here also stopped the aircraft refresh and the deploy, which left aircraft months old.
if (countInAsia(features) < MIN_ASIA_VESSELS) {
    console.log(`::warning title=Ships not refreshed::Only ${countInAsia(features)} vessels in the Asia box (floor ${MIN_ASIA_VESSELS}), from ${features.length} total. Existing snapshot left untouched.`);
    process.exit(0);
}

// A Pages Function reads this whole file per cold request and samples it down to
// ~1,200 for display, so the raw count is cost with no visible benefit. Keep every
// vessel the Asia-facing theaters actually draw from, thin the rest to a global
// backdrop, and drop the two properties nothing reads (imo duplicates mmsi;
// shipType is only ever consumed as the derived `category`).
// Every in-theater vessel is kept — that density is the point of the map. The
// backdrop is a fixed quota on top, just enough that a zoomed-out world view
// doesn't read as a broken feed outside Asia.
const BACKDROP_VESSELS = 3_000;
const inAsia = (f) => {
    const [lon, lat] = f?.geometry?.coordinates || [];
    return lon >= ASIA[0] && lon <= ASIA[2] && lat >= ASIA[1] && lat <= ASIA[3];
};
const inMiddleEast = (f) => {
    const [lon, lat] = f?.geometry?.coordinates || [];
    return lon >= 24 && lon <= 65 && lat >= 10 && lat <= 42;
};
const slim = (f) => {
    const [lon, lat] = f.geometry.coordinates;
    const props = {};
    for (const [k, v] of Object.entries(f.properties || {})) {
        if (k === 'imo' || k === 'shipType' || v === null || v === '') continue;
        props[k] = v;
    }
    // 4 decimals is ~11m — finer than any vessel icon on this map.
    return { type: 'Feature', geometry: { type: 'Point', coordinates: [Number(lon.toFixed(4)), Number(lat.toFixed(4))] }, properties: props };
};

const keep = features.filter((f) => inAsia(f) || inMiddleEast(f));
const rest = features.filter((f) => !inAsia(f) && !inMiddleEast(f));
// Even stride rather than a slice, so the backdrop stays spread across the globe
// instead of clustering wherever the upstream happened to order its rows.
const stride = rest.length > BACKDROP_VESSELS ? Math.ceil(rest.length / BACKDROP_VESSELS) : 1;
const backdrop = rest.filter((_, i) => i % stride === 0).slice(0, BACKDROP_VESSELS);

features = [...keep, ...backdrop].map(slim);
const asiaCount = countInAsia(features);
console.log(`[refresh-ais-snapshot] Capped to ${features.length} vessels (${keep.length} in-theater + ${backdrop.length} backdrop), ${asiaCount} in Asia`);

const collectedAt = new Date().toISOString();

const snapshot = {
    type: 'FeatureCollection',
    features,
    meta: {
        collectedAt,
        vesselCount: features.length,
        asiaVesselCount: asiaCount,
        source,
        rawSeen,
        collectMs,
    },
};

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(path.join(OUT_DIR, SNAPSHOT_FILE), JSON.stringify(snapshot));

const manifest = [{
    id: 'ais-snapshot',
    file: SNAPSHOT_FILE,
    label: 'AIS vessel positions',
    aoi: 'global',
    collectedAt,
    vesselCount: features.length,
    asiaVesselCount: asiaCount,
    refreshHint: 'node scripts/refresh-ais-snapshot.mjs (cron every 15 min recommended)',
}];
fs.writeFileSync(path.join(OUT_DIR, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);

console.log(`[refresh-ais-snapshot] Wrote ${features.length} vessels → public/data/ais/${SNAPSHOT_FILE}`);
