import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyRole } from '../server/lib/militaryFlights.mjs';

const role = (t, d = '', c = '') => classifyRole(t, d, c).role;

test('airframes are classified by whole ICAO type, not by substring', () => {
    assert.match(role('E3TF'), /AWACS/);
    assert.match(role('K35R'), /Tanker/);
    assert.match(role('P8'), /Surveillance/);
    assert.match(role('C17'), /Transport/);
    assert.match(role('F16'), /Combat/);
    assert.match(role('SU30'), /Combat/);
});

test('civil and business types that merely contain a military code stay generic', () => {
    for (const t of ['C560', 'E290', 'F150', 'SU', 'A50X', 'C525']) {
        assert.equal(role(t), 'Military / Government Mission', t);
    }
});
