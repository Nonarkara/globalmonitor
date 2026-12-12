// Executed in the browser by Playwright. Bounds and reachability are
// different facts. A drawer inside a map container is not the map surface.
export function mapAperture() {
    const map = document.querySelector('.maplibregl-canvas,.leaflet-container');
    if (!map) return { share: 0, boundsShare: 0, mapHeight: 0 };
    const bounds = map.getBoundingClientRect();
    const width = Math.max(0, Math.min(innerWidth, bounds.right) - Math.max(0, bounds.left));
    const height = Math.max(0, Math.min(innerHeight, bounds.bottom) - Math.max(0, bounds.top));
    const isLeaflet = map.matches('.leaflet-container');
    const grid = 32;
    let hits = 0;
    for (let y = 0; y < grid; y++) for (let x = 0; x < grid; x++) {
        const top = document.elementFromPoint((x + .5) * innerWidth / grid, (y + .5) * innerHeight / grid);
        if (top === map || (isLeaflet && top?.closest('.leaflet-map-pane') && map.contains(top)
            && !top.closest('.leaflet-control,.leaflet-popup,.leaflet-tooltip'))) hits++;
    }
    return { share: hits / grid ** 2, boundsShare: width * height / (innerWidth * innerHeight),
        mapHeight: Math.round(bounds.height) };
}
