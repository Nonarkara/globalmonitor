import { fetchBackendJson } from './backendClient.js';

/**
 * The tropical-cyclone bulletin from the Japan Meteorological Agency.
 *
 * This is the "depression wind" the map draws: the storm's centre, the
 * analyst's gale and storm wind radii, the track it has run and the track it
 * is forecast to run, and its analysed intensity.
 *
 * It is an ANALYSIS, not a raw satellite wind retrieval — JMA builds it from
 * satellite imagery, aircraft, buoys and a numerical model — and the meta says
 * exactly that, in the note the plate reads.
 */
export const fetchTyphoon = () => fetchBackendJson('/api/typhoon');

/** "No storm today" is an answer; only an unreadable bulletin is a failed request. */
export const isTyphoonBulletin = (data) => Array.isArray(data?.features) && data.__meta?.status !== 'error';

// JMA issues an analysis at least every 6 h. Past two missed issues it no longer says where a storm is.
const MAX_BULLETIN_AGE_MS = 12 * 60 * 60 * 1000;

/** The bulletin if it still describes the present, else null: the saved copy in a browser can be months old. */
export const currentTyphoon = (data, now = Date.now()) => (
    now - Date.parse(data?.meta?.observedAt ?? data?.meta?.fetchedAt) <= MAX_BULLETIN_AGE_MS ? data : null
);
