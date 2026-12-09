import test from 'node:test';
import assert from 'node:assert/strict';
import { handleApiRequest } from '../functions/_lib/router.mjs';
import { getSharedCache } from '../functions/_lib/cache.mjs';

test('/api/sentiment returns HTTP 503 with reason=timeout and no fake updatedAt when cold GDELT times out', async () => {
    const cache = getSharedCache();
    cache.delete('gdelt:eastasia');

    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (url) => {
        if (String(url).includes('api.gdeltproject.org')) {
            const err = new Error('The operation was aborted due to timeout');
            err.name = 'TimeoutError';
            throw err;
        }
        return originalFetch(url);
    };

    try {
        const req = new Request('https://asia.nonarkara.org/api/sentiment?theater=eastasia');
        const res = await handleApiRequest(req, {});
        assert.equal(res.status, 503);
        assert.equal(res.headers.get('X-Tech-Status'), 'unavailable');
        assert.equal(res.headers.get('X-Tech-Updated-At') || '', '');
        const body = await res.json();
        assert.equal(body.reason, 'timeout');
        assert.ok(body.retry_after >= 5);
        assert.equal(body.fetchedAt, null);
    } finally {
        globalThis.fetch = originalFetch;
    }
});
