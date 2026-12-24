/**
 * Ships saved in a visitor's browser follow the server's rule: nothing older than
 * 48 h, or without a time, is drawn. A visitor from October was still shown 1,200
 * ships in December, after the feed had been emptied.
 */
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import axios from 'axios';
import { fetchVessels } from '../src/services/vessels.js';

const KEY = 'tech-monitor:last-good-vessels:global';
const MAP_KEY = 'tech-monitor:map:vessels:global';
const realAdapter = axios.defaults.adapter;
const ago = (hours) => new Date(Date.now() - hours * 3600 * 1000).toISOString();
const ship = (mmsi, timestamp) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [103, 1] }, properties: { mmsi, timestamp } });

const visit = async (saved) => {
    const store = new Map([[KEY, JSON.stringify({ data: { type: 'FeatureCollection', features: saved } })], [MAP_KEY, '{}']]);
    globalThis.window = { location: { origin: 'https://site.test' }, localStorage: {
        getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) } };
    axios.defaults.adapter = async (config) => ({ data: { type: 'FeatureCollection', features: [], meta: { count: 0 } },
        status: 200, statusText: 'OK', headers: {}, config });
    return { drawn: (await fetchVessels('global')).features.map((f) => f.properties.mmsi), store };
};

afterEach(() => { axios.defaults.adapter = realAdapter; delete globalThis.window; });

test('ships saved long ago, or without a time, are not drawn and are deleted', async () => {
    const { drawn, store } = await visit([ship('old', '2026-10-29T08:37:08Z'), ship('undated')]);
    assert.deepEqual(drawn, []);
    assert.equal(store.size, 0);
});

test('only the recent ones of the saved ships fill a gap in the feed', async () => {
    const { drawn } = await visit([ship('recent', ago(2)), ship('old', ago(49))]);
    assert.deepEqual(drawn, ['recent']);
});

test('the map keeps no second copy of the ships that skips the age rule', () => {
    const map = readFileSync(new URL('../src/components/MapContainer.jsx', import.meta.url), 'utf8');
    assert.doesNotMatch(map, /cacheKey: `map:vessels/);
});
