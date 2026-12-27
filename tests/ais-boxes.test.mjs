import test from 'node:test';
import assert from 'node:assert/strict';
import { AIS_BOXES_BY_THEATER } from '../functions/_lib/aisSnapshot.mjs';

test('aisstream boxes are latitude first', () => {
    for (const boxes of Object.values(AIS_BOXES_BY_THEATER))
        for (const corner of boxes.flat()) assert.ok(Math.abs(corner[0]) <= 90, `latitude ${corner[0]}`);
    assert.deepEqual(AIS_BOXES_BY_THEATER.middleeast[0], [[10, 24], [42, 65]]);
});
