import { fetchBackendJson } from './backendClient.js';
import { fetchGdeltSentiment as askGdelt } from '../../server/lib/gdelt.mjs';

// GDELT is slow and often refuses Cloudflare's shared addresses. It allows
// cross-origin reads, so the reader's browser asks it directly, and waits longer.
export const fetchGdeltSentiment = async (theater = 'middleeast') => {
    try {
        return await fetchBackendJson('/api/sentiment', { theater });
    } catch {
        return askGdelt(theater, 25000);
    }
};
