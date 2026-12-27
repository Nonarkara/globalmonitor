/**
 * Airplanes.live — live ADS-B positions (github.com/airplanes-live/api).
 * Free, no API key. Rate limit: 1 req/sec. Max radius: 250 nm per point.
 * Middle East theater uses multiple query points for coverage.
 */

/** One coordinated upstream fetch per theater — shared with Pages Functions cache. */
export const FLIGHTS_CACHE_TTL_MS = 15 * 60 * 1000;

const MAX_RADIUS_NM = 250;
const REQUEST_STAGGER_MS = 250;
// Hard wall for one theater fetch. Whatever query points have answered by
// then are served (and cached) — partial live beats a browser-side timeout.
const FETCH_DEADLINE_MS = 11000;

const THEATER_BOUNDS = {
    global: { lamin: -90, lomin: -180, lamax: 90, lomax: 180 },
    worldwide: { lamin: -90, lomin: -180, lamax: 90, lomax: 180 },
    middleeast: { lamin: 10, lomin: 24, lamax: 42, lomax: 65 },
    indopacific: { lamin: -10, lomin: 90, lamax: 25, lomax: 135 },
    thailand: { lamin: 5, lomin: 97, lamax: 21, lomax: 106 }
};

/** Overlapping 250 nm circles to cover each theater bbox. */
const THEATER_QUERY_POINTS = {
    global: [
        // Middle East first: this is the World Console's home view, and one Gulf
        // point left the Levant, Iraq, Iran and Egypt with no aircraft at all.
        { lat: 26.0, lon: 50.0 },      // Gulf
        { lat: 33.5, lon: 36.0 },      // Levant
        { lat: 30.0, lon: 32.0 },      // Egypt / Sinai
        { lat: 24.0, lon: 54.0 },      // UAE / Oman
        { lat: 29.0, lon: 48.0 },      // Kuwait / S Iraq
        { lat: 22.0, lon: 38.0 },      // Red Sea
        { lat: 38.0, lon: 36.0 },      // Turkey
        { lat: 34.0, lon: 52.0 },      // Iran
        { lat: 40.0, lon: -100.0 },  // North America central
        { lat: 45.0, lon: -70.0 },   // US East / Atlantic
        { lat: 60.0, lon: -150.0 },  // Alaska / North Pacific
        { lat: 51.0, lon: 0.0 },       // UK / Western Europe
        { lat: 48.0, lon: 10.0 },      // Central Europe
        { lat: 55.0, lon: 37.0 },      // Eastern Europe / Russia west
        { lat: 30.0, lon: 80.0 },      // South Asia
        { lat: 35.0, lon: 135.0 },     // Japan
        { lat: 20.0, lon: 110.0 },     // Southeast Asia
        { lat: 10.0, lon: -75.0 },     // Caribbean / northern South America
        { lat: -25.0, lon: 135.0 },    // Australia
        { lat: -15.0, lon: -50.0 },    // Brazil
        { lat: -35.0, lon: 25.0 },     // South Africa
        // Indo-Pacific supplements — denser ASEAN coverage in worldwide pool
        { lat: 14.0, lon: 100.0 },
        { lat: 5.0, lon: 110.0 },
        { lat: 1.35, lon: 103.82 },
        { lat: -6.2, lon: 106.85 },
        { lat: 14.6, lon: 121.0 },
        { lat: -2.0, lon: 118.0 },
        { lat: 10.8, lon: 106.7 },
        { lat: 22.3, lon: 114.2 },
        // Thailand supplements
        { lat: 14.5, lon: 100.9925 },
        { lat: 18.79, lon: 98.98 },
        { lat: 7.88, lon: 98.39 },
    ],
    worldwide: null, // alias → global
    middleeast: [
        { lat: 26.0, lon: 50.0 },  // Gulf
        { lat: 33.5, lon: 36.0 },  // Levant
        { lat: 30.0, lon: 32.0 },  // Egypt / Sinai
        { lat: 24.0, lon: 54.0 },  // UAE / Oman
        { lat: 29.0, lon: 48.0 },  // Kuwait / S Iraq
        { lat: 22.0, lon: 38.0 },  // Red Sea
    ],
    indopacific: [
        { lat: 14.0, lon: 100.0 },  // Bangkok / Gulf of Thailand
        { lat: 5.0, lon: 110.0 },   // South China Sea central
        { lat: 1.35, lon: 103.82 }, // Singapore
        { lat: -6.2, lon: 106.85 }, // Jakarta
        { lat: 14.6, lon: 121.0 },  // Manila
        { lat: -2.0, lon: 118.0 },  // Sulawesi / eastern Indonesia
        { lat: 10.8, lon: 106.7 },  // Ho Chi Minh / Mekong delta
        { lat: 22.3, lon: 114.2 },  // Hong Kong / Pearl River
    ],
    thailand: [
        { lat: 14.5, lon: 100.9925 }, // Bangkok
        { lat: 18.79, lon: 98.98 },   // Chiang Mai
        { lat: 7.88, lon: 98.39 },    // Phuket
        { lat: 16.44, lon: 102.83 },  // Khon Kaen
    ]
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const inBounds = (lat, lon, bounds) =>
    lat >= bounds.lamin && lat <= bounds.lamax && lon >= bounds.lomin && lon <= bounds.lomax;

// readsb/tar1090 "v2 point" API — airplanes.live began returning 403 to
// unregistered callers in Aug 2026 ("Please contact us…"), so adsb.lol (same
// API shape, no key, CC-BY) is tried next. First host to answer wins.
// adsb.lol first: asking a host that refuses doubles the subrequests per refresh.
const READSB_HOSTS = [
    'https://api.adsb.lol/v2/point',
    'https://api.airplanes.live/v2/point'
];

const fetchPointFrom = async (base, lat, lon, attempt = 0) => {
    const url = `${base}/${lat}/${lon}/${MAX_RADIUS_NM}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (res.status === 429 && attempt < 3) {
        await sleep(1500 * (attempt + 1));
        return fetchPointFrom(base, lat, lon, attempt + 1);
    }
    if (!res.ok) throw new Error(`${new URL(base).host} ${res.status}`);
    const data = await res.json();
    return data.ac || [];
};

// Which host actually answered — surfaced in meta.source so the UI credits
// the real provider instead of claiming airplanes.live when adsb.lol served it.
const answeredHosts = new Set();

const fetchPoint = async (lat, lon) => {
    let lastError;
    for (const base of READSB_HOSTS) {
        try {
            const ac = await fetchPointFrom(base, lat, lon);
            answeredHosts.add(new URL(base).host.replace(/^api\./, ''));
            return ac;
        } catch (error) {
            lastError = error;
        }
    }
    throw lastError || new Error('No ADS-B host answered');
};

const toFeature = (ac) => {
    let alt = ac.alt_geom ?? ac.alt_baro;
    if (alt === 'ground') alt = 0;

    return {
        type: 'Feature',
        geometry: {
            type: 'Point',
            coordinates: [ac.lon, ac.lat]
        },
        properties: {
            callsign: (ac.flight || '').trim() || ac.r || ac.hex,
            hex: ac.hex || '',
            origin: '',
            altitude: (Number(alt) || 0) * 0.3048,
            velocity: (ac.gs || 0) * 0.514444,
            heading: ac.track ?? ac.true_heading ?? ac.mag_heading ?? 0,
            onGround: ac.alt_baro === 'ground' || (Number(alt) || 0) < 50,
            type: ac.t || 'Unknown',
            desc: ac.desc || '',
            military: Boolean(ac.mil)
        }
    };
};

const resolveTheater = (theater) => {
    if (theater === 'worldwide') return 'global';
    return THEATER_BOUNDS[theater] ? theater : 'global';
};

export const fetchAirplanesLivePayload = async (theater = 'global') => {
    const resolved = resolveTheater(theater);
    const bounds = THEATER_BOUNDS[resolved];
    const points = THEATER_QUERY_POINTS[resolved] || THEATER_QUERY_POINTS.global;
    const byHex = new Map();
    const pointErrors = [];

    try {
        // Staggered parallel fetches — sequential 1.5s gaps exceeded Workers wall-clock
        // budgets and cached sparse theater payloads (e.g. 1 aircraft for all of ME).
        const deadline = sleep(FETCH_DEADLINE_MS).then(() => { throw new Error('deadline'); });
        const results = await Promise.allSettled(
            points.map((point, index) =>
                Promise.race([
                    sleep(index * REQUEST_STAGGER_MS).then(() => fetchPoint(point.lat, point.lon)),
                    deadline
                ])
            )
        );

        for (const result of results) {
            if (result.status === 'rejected') {
                pointErrors.push(result.reason?.message || 'point fetch failed');
                continue;
            }
            for (const ac of result.value) {
                if (ac.lat == null || ac.lon == null) continue;
                if (!inBounds(ac.lat, ac.lon, bounds)) continue;
                const key = ac.hex || `${ac.lat},${ac.lon},${ac.flight || ''}`;
                if (!byHex.has(key)) byHex.set(key, toFeature(ac));
            }
        }

        const features = [...byHex.values()];
        return {
            type: 'FeatureCollection',
            features,
            meta: {
                theater: resolved,
                count: features.length,
                fetchedAt: new Date().toISOString(),
                source: answeredHosts.size ? [...answeredHosts].join('+') : 'airplanes.live',
                coverage: resolved === 'global' ? 'worldwide' : resolved,
                ...(features.length === 0 && pointErrors.length ? { error: pointErrors[0] } : {})
            }
        };
    } catch (err) {
        console.error('Airplanes.live error:', err.message);
        return {
            type: 'FeatureCollection',
            features: [],
            meta: {
                theater: resolved,
                count: 0,
                fetchedAt: new Date().toISOString(),
                source: answeredHosts.size ? [...answeredHosts].join('+') : 'airplanes.live',
                coverage: resolved === 'global' ? 'worldwide' : resolved,
                error: err.message
            }
        };
    }
};
