/**
 * GDELT Sentiment — fetches tone/sentiment timeline for Middle East region.
 */

export const fetchGdeltSentiment = async (theater = 'middleeast') => {
    // GDELT refuses OR'd terms that are not bracketed (plain text, HTTP 200).
    const query = theater === 'thailand'
        ? '(Thailand OR Bangkok OR "Myanmar border")'
        : theater === 'indopacific'
            ? '(Thailand OR Singapore OR Vietnam OR Philippines)'
            : '(Iran OR Israel OR Gulf OR Hormuz)';

    const url = `https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(query)}&mode=timelinetone&timespan=7d&format=json`;

    try {
        // Measured 13-14s for this timeline on 2026-12-28.
        const res = await fetch(url, { signal: AbortSignal.timeout(25000) });
        if (!res.ok) throw new Error(`GDELT ${res.status}`);

        const data = await res.json();
        const timeline = (data.timeline || []).find(t => t.series)?.data || [];

        return {
            timeline: timeline.map(point => ({
                date: point.date,
                tone: point.value
            })).slice(-50),
            query,
            fetchedAt: new Date().toISOString()
        };
    } catch (err) {
        // Used to swallow every failure into a fake-successful empty timeline —
        // useCached's isUsable check (Array.isArray) passed on an empty array,
        // so a dead GDELT request got cached and served with status:'live'.
        // Throw instead so useCached can serve its real stale-fallback.
        console.error('GDELT error:', err.message);
        throw err;
    }
};
