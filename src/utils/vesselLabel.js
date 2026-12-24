const since = (iso, now) => {
    const mins = Math.floor((now - Date.parse(iso ?? '')) / 60000);
    if (!(mins >= -5)) return null; // no time, or a clock that is wrong
    if (mins < 60) return `${Math.max(1, mins)}m`;
    return mins < 1440 ? `${Math.floor(mins / 60)}h` : `${Math.floor(mins / 1440)}d`;
};

/** Axiom's data is CC-BY: credit it live and when it reached us through the snapshot file. */
export const usesAxiomOverwatch = (meta) =>
    [meta?.aisSource, meta?.source, meta?.snapshotProvider].some((name) => name?.includes('axiom-overwatch'));

/** Open Waters is ODbL: the map must carry its notice, live and from the file. */
export const usesOpenWaters = (meta) =>
    [meta?.aisSource, meta?.snapshotProvider].some((name) => /^open-?waters/.test(name));

const listAreas = (areas) => (areas?.length
    ? `only ${areas.length > 1 ? `${areas.slice(0, -1).join(', ')} and ${areas.at(-1)}` : areas[0]}`
    : null);

/** Where the ships came from and when the newest one was heard, which is not when we fetched them. */
export const vesselSourceLabel = (meta, now = Date.now()) => {
    const file = meta?.aisSource === 'static-snapshot';
    const name = [file && 'AIS snapshot', usesAxiomOverwatch(meta) && 'Axiom Overwatch',
        usesOpenWaters(meta) && 'Open Waters', usesOpenWaters(meta) && listAreas(meta.coverageAreas)].filter(Boolean).join(', ')
        || meta?.source?.replace('aisstream.io', 'AIS').replace('vesselfinder-fleet', 'fleet')
        || 'AIS';
    if (!meta || meta.count === 0) return name;
    const heard = since(meta.newestObservedAt, now);
    if (heard) return `${name} · newest position ${heard} old`;
    const collected = file && since(meta.staticSnapshotAt, now);
    return `${name} · ${collected ? `collected ${collected} ago, ` : ''}ship times unknown`;
};
