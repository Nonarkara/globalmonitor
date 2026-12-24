/**
 * Open Waters AIS — live ship positions from volunteer shore receivers (REST).
 * Docs: https://openwaters.io/api/ais/ · credit: https://openwaters.io/ais/faq/license/
 *
 * Off unless OPENWATERS_TOKEN is set. The free tier covers a free, ad-free open-source
 * app but not an agency's website, and this site is publicly funded, so it stays off
 * until they confirm: https://openwaters.io/terms/commercial-use/ (no paid plans here).
 */
import { mapShipTypeCategory } from './shipTypes.mjs';

export const OPEN_WATERS_SOURCE = 'openwaters.io';
const API = 'https://ais.openwaters.io/v1/vessels';
const USER_AGENT = 'asiawatch/8.0 (https://asia.nonarkara.org)'; // their terms ask for a contact

// The Asian waters where volunteers were heard when 14 busy areas were sampled on
// 2026-12-24. 93 square degrees; the plans allow 400 (personal) and 2,500 (Region).
// ponytail: fixed list, re-sample and widen it as receivers join.
const AREAS = [
    { name: 'Singapore', bbox: '0,101,5,106' }, // minLat,minLon,maxLat,maxLon
    { name: 'Java Sea', bbox: '-8,105,-4,115' },
    { name: 'Tokyo to Osaka', bbox: '33,135,37,142' },
];

// Allow-list. AISHub and aisstream positions reach this API too, but their terms do
// not let us pass them on; a source we have not read the terms of stays out as well.
const VOLUNTEER = /^(udp|station|mmsi):/;
// `seen` and `source` describe the last message. Only when that message was a position
// report are they the time and the source of the position.
const POSITION_REPORT = /Position|LongRangeAis/;

const toShip = ({ geometry, properties: p = {} }) => {
    const [lon, lat] = geometry?.coordinates || [];
    if (!Number.isFinite(lon) || !Number.isFinite(lat) || !p.mmsi || !p.seen) return null;
    if (p.kind !== 'vessel' || !VOLUNTEER.test(p.source) || !POSITION_REPORT.test(p.msg_type)) return null;
    const mmsi = String(p.mmsi);
    return {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [lon, lat] },
        properties: {
            mmsi,
            name: p.name || mmsi,
            heading: p.heading ?? p.cog ?? 0,
            course: p.cog ?? p.heading ?? 0,
            speed: p.sog ?? 0,
            shipType: p.type ?? 0,
            category: mapShipTypeCategory(p.type),
            destination: p.destination || null,
            source: OPEN_WATERS_SOURCE,
            timestamp: p.seen,
        },
    };
};

/** `areas` names the waters that answered, so one failed request narrows the claim. */
export async function fetchOpenWatersShips({ token = process.env.OPENWATERS_TOKEN, timeoutMs = 10_000 } = {}) {
    if (!token) return { features: [], areas: [], error: 'openwaters_no_token' };
    const answers = await Promise.allSettled(AREAS.map(async ({ name, bbox }) => {
        const resp = await fetch(`${API}?bbox=${bbox}&max_age=30m`, {
            signal: AbortSignal.timeout(timeoutMs),
            headers: { Accept: 'application/json', Authorization: `Bearer ${token}`, 'User-Agent': USER_AGENT },
        });
        if (!resp.ok) throw new Error(`openwaters_http_${resp.status}`);
        return { name, features: ((await resp.json()).features || []).map(toShip).filter(Boolean) };
    }));
    const ok = answers.filter((a) => a.status === 'fulfilled').map((a) => a.value);
    const failed = answers.find((a) => a.status === 'rejected');
    return {
        features: ok.flatMap((a) => a.features),
        areas: ok.map((a) => a.name),
        error: failed ? (failed.reason?.message || 'openwaters_failed') : null,
    };
}
