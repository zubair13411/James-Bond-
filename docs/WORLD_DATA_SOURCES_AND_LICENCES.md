# World Data Sources and Licences

## Attribution Requirement
All geographic data displayed and extruded by Project Atlas carries visible attribution:

> © OpenStreetMap contributors — Licensed under ODbL 1.0 (https://www.openstreetmap.org/copyright)

## Verified Regional Sources

### 1. England (Geofabrik Regional Extract)
- **Official Page**: https://download.geofabrik.de/europe/united-kingdom/england.html
- **Resolved PBF URL**: `https://download.geofabrik.de/europe/united-kingdom/england/england-261226.osm.pbf`
- **Dataset Type**: OpenStreetMap Protocolbuffer Binary (PBF)
- **Licence**: Open Database License (ODbL 1.0)
- **File Size Verified**: 1,731,006,955 bytes (~1.61 GB)
- **Last-Modified Header**: `2026-12-27T00:55:14Z`
- **OSM Replication Timestamp**: `2026-12-26T21:21:21Z` (sequence `5006`)
- **Processing Method**: Streaming PBF pipeline defined in `scripts/geography/ingest-geofabrik.ts` (requires `osmium-tool` on an external pipeline host; not bundled directly inside the browser client).
- **Redistribution Note**: Derived databases publicly distributed must comply with ODbL Share-Alike obligations and preserve OpenStreetMap attribution.

### 2. Scotland (Geofabrik Regional Extract)
- **Official Page**: https://download.geofabrik.de/europe/united-kingdom/scotland/
- **Resolved PBF URL**: `https://download.geofabrik.de/europe/united-kingdom/scotland/scotland-261226.osm.pbf`
- **Dataset Type**: OpenStreetMap Protocolbuffer Binary (PBF)
- **Licence**: Open Database License (ODbL 1.0)
- **File Size Verified**: 332,343,833 bytes (~317 MB)
- **Last-Modified Header**: `2026-12-27T00:57:03Z`
- **OSM Replication Timestamp**: `2026-12-26T21:21:21Z` (sequence `5006`)
- **Processing Method**: Streaming PBF pipeline defined in `scripts/geography/ingest-geofabrik.ts`.

### 3. Live Overpass API Playable Test Chunks (Bundled)
- **Source**: https://overpass-api.de/api/interpreter (`scripts/geography/fetch-osm-chunks.ts`)
- **Fetch Date**: `2026-12-27`
- **Extracts**:
  - `src/geospatial/data/chunk_london_whitehall.json` (175 KB)
  - `src/geospatial/data/chunk_edinburgh_oldtown.json` (399 KB)
  - `src/geospatial/data/uk_settlements.json` (745 indexed England & Scotland cities/towns; top 260 bundled for client map search)
- **Data Categories**: Buildings, roads/footways, railways, parks/gardens, water/rivers, points of interest, settlement nodes.
- **Known Limitations**: Building heights without explicit OSM `height` or `building:levels` tags use category-based estimates (`heightEstimated: true`). Elevation DEM terrain is not yet imported.
