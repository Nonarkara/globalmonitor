/**
 * The storm on the map must be one JMA is reporting now. A visitor was shown
 * In-fa, analysed on 29 October, two months later: JMA answered "no storm",
 * the page read that as a failed request, and kept the saved copy.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as storm from '../src/services/typhoon.js';

const NOW = Date.parse('2026-12-28T02:00:00Z');
const reply = (meta, features = [], status = 'live') => Object.defineProperty(
    { type: 'FeatureCollection', features, meta }, '__meta', { value: { status } });
const calm = reply({ observedAt: null, fetchedAt: '2026-12-28T01:35:56Z' });

test('"no storm today" is an answer that replaces a saved storm', () => {
    assert.equal(storm.isTyphoonBulletin(calm), true);
});

test('an unreadable bulletin is not an answer', () => {
    assert.equal(storm.isTyphoonBulletin(reply({ observedAt: null }, [], 'error')), false);
});

test('a saved storm or calm older than 12 h is not current', () => {
    const inFa = reply({ observedAt: '2026-10-29T06:45:00Z' }, [{}]);
    assert.equal(storm.currentTyphoon(inFa, NOW), null);
    assert.equal(storm.currentTyphoon(reply({ observedAt: null, fetchedAt: '2026-12-27T13:00:00Z' }), NOW), null);
    assert.equal(storm.currentTyphoon(null, NOW), null);
});

test('a recent storm or calm is shown', () => {
    const recent = reply({ observedAt: '2026-12-27T20:00:00Z' }, [{}]);
    assert.equal(storm.currentTyphoon(recent, NOW), recent);
    assert.equal(storm.currentTyphoon(calm, NOW), calm);
});

test('the map draws and describes only the current bulletin', () => {
    const map = readFileSync(new URL('../src/components/MapContainer.jsx', import.meta.url), 'utf8');
    assert.match(map, /currentTyphoon\(typhoonResource\.data\)/);
    assert.match(map, /isUsable: isTyphoonBulletin/);
    assert.equal(map.match(/typhoonResource\.data/g).length, 1);
});
