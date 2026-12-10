import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The strike corridors and blackout zones are hand-written data. They must not
// be on the first screen, and every surface that shows them must say so.
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('hand-written layers are off by default and labelled illustrative', () => {
    const defaults = read('src/App.jsx').match(/const DEFAULT_MAP_LAYERS = \[(.*)\];/)[1];
    assert.doesNotMatch(defaults, /'kinetic'|'blackouts'/);
    assert.equal(read('src/components/Sidebar.jsx').match(/title: '[^']*· illustrative'/g).length, 2);
    assert.equal(read('src/components/MapContainer.jsx').match(/Illustrative(, not a live detection| estimate)/g).length, 3);
});
