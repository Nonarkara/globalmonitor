/**
 * Military Flights Ingestion — adsb.lol / airplanes.live military endpoints.
 * Ingests live ADS-B military and government transponders with theater bounding and categorization.
 */

const MIL_ENDPOINTS = [
    'https://api.adsb.lol/v2/mil',
    'https://api.airplanes.live/v2/mil'
];

export const MIL_CACHE_TTL_MS = 30 * 1000; // 30s cache

const THEATER_BOUNDS = {
    global: { lamin: -90, lomin: -180, lamax: 90, lomax: 180 },
    worldwide: { lamin: -90, lomin: -180, lamax: 90, lomax: 180 },
    middleeast: { lamin: 10, lomin: 24, lamax: 42, lomax: 65 },
    indopacific: { lamin: -10, lomin: 90, lamax: 25, lomax: 135 },
    eastasia: { lamin: 18, lomin: 100, lamax: 47, lomax: 148 },
    southasia: { lamin: 5, lomin: 60, lamax: 37, lomax: 92 },
    thailand: { lamin: 5, lomin: 97, lamax: 21, lomax: 106 }
};

const inBounds = (lat, lon, bounds) =>
    lat >= bounds.lamin && lat <= bounds.lamax && lon >= bounds.lomin && lon <= bounds.lomax;

// ICAO type designators are matched whole, never by substring: "C5" used to
// match the Cessna Citation 560 ("C560"), "SU" any type containing those
// letters, "E2" the Embraer E290 airliner. Each pattern is anchored.
const TYPE_ROLES = [
    ['Airborne Early Warning & Control (AWACS)', '#f59e0b', /^(E3[A-Z]{0,2}|E2[A-D]?|E737|A50|KJ\d{3,4})$/],
    ['Aerial Refueling Tanker', '#f97316', /^(K35[A-Z]|KC10|KC46|KC135|IL78|A332MRTT)$/],
    ['Maritime Surveillance & ISR / Recon', '#06b6d4', /^(P8[A-Z]?|P3[A-Z]?|MQ9|Q9|RQ4|Q4|U2|R135|RC135|E8|E8C)$/],
    ['Strategic Transport & Logistics', '#3b82f6', /^(C17|C130|C30J|C5M?|A400|IL76|V22|A124)$/],
    ['Combat & Air Defense Patrol', '#ef4444', /^((F15|F16|F18|F22|F35)[A-Z]?|FA18|EUFI|TYPH|JAS39|GRIP|RFAL|SU\d{2}[A-Z]?|MIG\d{2}[A-Z]?)$/],
];
const DESC_ROLES = [
    ['Airborne Early Warning & Control (AWACS)', '#f59e0b', /AWACS|\bAEW\b/],
    ['Aerial Refueling Tanker', '#f97316', /MRTT|TANKER/],
    ['Maritime Surveillance & ISR / Recon', '#06b6d4', /RECON|PATROL/],
];
const TANKER_CALLSIGN = /^(SHELL|MOBIL|PETRO)\d/;

export const classifyRole = (type = '', desc = '', callsign = '') => {
    const t = String(type || '').toUpperCase().trim();
    const d = String(desc || '').toUpperCase();
    const c = String(callsign || '').toUpperCase().trim();
    for (const [role, color, re] of TYPE_ROLES) if (re.test(t)) return { role, color };
    if (TANKER_CALLSIGN.test(c)) return { role: 'Aerial Refueling Tanker', color: '#f97316' };
    for (const [role, color, re] of DESC_ROLES) if (re.test(d)) return { role, color };
    return { role: 'Military / Government Mission', color: '#f59e0b' };
};

const identifyOperator = (ac) => {
    const callsign = (ac.flight || '').trim().toUpperCase();
    const r = (ac.r || '').toUpperCase();

    if (callsign.startsWith('RTAF') || r.startsWith('HS-')) return 'Royal Thai Air Force';
    if (callsign.startsWith('RSAF')) return 'Royal Saudi Air Force';
    if (callsign.startsWith('IAF') || callsign.startsWith('IF')) return 'Israeli Air Force';
    if (callsign.startsWith('RRR') || callsign.startsWith('ASCOT')) return 'Royal Air Force (UK)';
    if (callsign.startsWith('RCH') || callsign.startsWith('REACH')) return 'US Air Mobility Command';
    if (callsign.startsWith('FORTE') || callsign.startsWith('JAKE')) return 'USAF Reconnaissance';
    if (callsign.startsWith('NATO')) return 'NATO Airborne Operations';
    if (ac.ownOp) return ac.ownOp;
    return 'Military / Coalition';
};

export const fetchLiveMilitaryFlights = async (theater = 'global') => {
    const bounds = THEATER_BOUNDS[theater] || THEATER_BOUNDS.global;
    let rawAircraft = null;
    let sourceHost = 'adsb.lol';

    for (const endpoint of MIL_ENDPOINTS) {
        try {
            const res = await fetch(endpoint, {
                headers: { 'Accept': 'application/json', 'User-Agent': 'GlobeWatch-Intelligence/8.5' },
                signal: AbortSignal.timeout(7000)
            });
            if (res.ok) {
                const data = await res.json();
                if (Array.isArray(data?.ac) && data.ac.length > 0) {
                    rawAircraft = data.ac;
                    sourceHost = new URL(endpoint).host;
                    break;
                }
            }
        } catch {
            // try next endpoint
        }
    }

    if (!rawAircraft || rawAircraft.length === 0) {
        return null;
    }

    const features = [];
    for (const ac of rawAircraft) {
        if (!ac.lon || !ac.lat) continue;
        if (!inBounds(ac.lat, ac.lon, bounds)) continue;

        let alt = ac.alt_geom ?? ac.alt_baro;
        if (alt === 'ground') alt = 0;
        const altitudeFt = Number(alt) || 0;
        const { role, color } = classifyRole(ac.t, ac.desc, ac.flight);
        const operator = identifyOperator(ac);

        features.push({
            type: 'Feature',
            geometry: {
                type: 'Point',
                coordinates: [ac.lon, ac.lat]
            },
            properties: {
                id: ac.hex || `mil-${Math.random().toString(36).slice(2, 8)}`,
                hex: ac.hex || '',
                callsign: (ac.flight || '').trim() || ac.r || ac.hex || 'MIL',
                registration: ac.r || '',
                theater,
                military: true,
                type: ac.t || ac.desc || 'Military Airframe',
                role,
                color,
                operator,
                altitude: altitudeFt,
                speedKts: Math.round(ac.gs || 0),
                heading: Math.round(ac.track ?? ac.true_heading ?? 0),
                squawk: ac.squawk || 'MIL',
                onGround: altitudeFt < 100,
                seen: ac.seen || 0
            }
        });
    }

    return {
        type: 'FeatureCollection',
        features,
        meta: {
            source: sourceHost,
            theater,
            totalMilitaryWorldwide: rawAircraft.length,
            count: features.length,
            fetchedAt: new Date().toISOString()
        }
    };
};
