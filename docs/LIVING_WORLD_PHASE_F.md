# Living World — Phase F Implementation Record

**Date:** 29 December 2026  
**Repository:** `zubair13411/James-Bond-`  
**Phase:** F — Living world and realistic environment

## Delivered

### 1. Real, on-demand OSM sectors
The World Map can now load a local playable sector either from an indexed settlement marker or from a coordinate selected directly inside the England/Scotland map outlines. The new Worker route is:

`GET /api/world/nearby?lat=…&lon=…&region=…&city=…&radius=320`

The Worker fetches real OSM buildings, roads, railways, green areas and selected POI nodes from Overpass, converts them to the canonical `WorldChunkData` schema, validates the result, and then returns it to the game. Radius, response bytes and feature count are bounded; requests are rate-limited; a one-hour isolate cache avoids repeated upstream work. When bound, the `ATLAS_WORLD_SECTORS` Workers KV namespace stores validated sector JSON for seven days, so cache data survives isolate restarts. KV is a bounded cache (1 GB free-plan storage and 25 MiB max value), not a replacement for R2 or a national archive.

This expands playable geography on demand. It does not download or persist an entire city or country.

### 2. On-demand real terrain
A live OSM sector also requests 100 elevation points in a 10×10 grid through OpenTopoData, preferring EU-DEM 25m and allowing SRTM 30m fallback. A subdivided 37×37 mesh is built from the samples. Road corridors and building plots are flattened to retain the existing 2D navigation/door-height contract; undeveloped areas retain elevation relief.

The terrain request is optional. If the public DEM service fails or provides too few valid samples, the OSM sector still loads and retains the flat-ground fallback. Source names are recorded from the dataset identifiers returned by the provider. The ±7m EU-DEM accuracy value is only set when the full grid reports EU-DEM samples; it is omitted for SRTM fallback.

### 3. City identity and environment
The code now has city profiles for London, Edinburgh, Manchester, Glasgow, York, Bourton-on-the-Water/Cotswolds, and Inverness, plus English/Scottish fallback profiles. The profiles inform building facade and roof palettes, park tree species, street furniture budgets, crowd density, pedestrian professions, names, greetings and interior palettes/décor.

Procedural tree geometry now supports plane, conifer, birch and ornamental canopy silhouettes. Traffic variety includes an articulated service van.

## Tests added

- City-specific facade, landscape, population and role identity.
- Conversion of mocked Overpass records into validated OSM world chunks.
- Live public Overpass smoke test on 2026-12-29 at Whitehall: 64 buildings, 293 roads, 4 railways, 28 green areas, 2 water areas and 56 POIs returned; converted WorldChunkData schema passed with zero errors.
- Coordinate bounds rejection, Overpass rate-limit handling and oversized-response rejection.
- 100-point DEM request size, projected sample points, DEM outage fallback, and dataset-specific source/accuracy metadata.
- DEM mesh construction, relief interpolation and flattening of road corridors.

GitHub Actions remains the release gate: TypeScript validation, all unit tests and production build must pass before merge.

## Scope boundaries

- Eight prepackaged real OSM districts remain the bundled playable set.
- 260 settlement markers remain bundled from the 745-record directory; arbitrary map-click sectors remove the dependency on a marker for local loading.
- Full-country England/Scotland PBF processing and PMTiles publication are not complete. R2 is not enabled on the Cloudflare account and cannot be created until the account owner enables R2 in the Cloudflare Dashboard.
- Full-city and national areas are not fetched in one request; local sectors are deliberately bounded. Validated sectors are persisted in Workers KV for seven days, but this is not a permanent country archive.
- Interiors remain fictional procedural layouts, not surveyed real floor plans. The reviewed Inner London dwelling-plan dataset exposes metadata/documentation only; its underlying data is not publicly archived due legal, ethical or commercial constraints.
- Buildings and street assets remain procedural, not photogrammetry. See docs/PHOTOGRAMMETRY_AND_INTERIOR_SOURCE_AUDIT.md for source/license findings.
- The public Overpass and OpenTopoData services are external dependencies and may rate-limit or be unavailable. A live Overpass smoke test succeeded for one Whitehall sample sector on 2026-12-29; this does not guarantee every region or future request.
- All eight bundled chunks now have baked 10×10 EU-DEM 25m terrain grids (800 live samples total), verified by the bake-and-verify GitHub Actions workflow and a successful production build.
- A GPU/WebGL-capable manual gameplay session is still required to visually verify character/facade/terrain presentation; CI only proves type, logic and production build integrity.

## Source links

- OpenStreetMap copyright and ODbL: https://www.openstreetmap.org/copyright
- OpenTopoData API: https://github.com/ajnisbet/opentopodata/blob/master/docs/api.md
- OpenTopoData EU-DEM: https://github.com/ajnisbet/opentopodata/blob/master/docs/datasets/eudem.md
- Ordnance Survey OS Terrain 50: https://osdatahub.os.uk/downloads/open/Terrain50
