import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SW_PATH = path.join(ROOT, 'public/sw.js');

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
