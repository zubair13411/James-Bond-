# JAMES BOND — World Coverage Report (Phase 02.3)

Updated: 2026-12-29 (Living World Phase F)

## 1. Honest Coverage Summary

| Scope | Region | Status | Notes |
| --- | --- | --- | --- |
| Full Geofabrik PBF Source | England (`47` county extracts discovered) | `PROCESSING ENVIRONMENT REQUIRED` | `0 / 47` processed. Full extract metadata verified remotely (`1,731,006,955` bytes, MD5 `23f49c16a60ddfec8998d6ee92886cf9`). Not downloaded or tiled in this container (`osmium`/`tippecanoe`/`docker` unavailable, 4 GB RAM). Windows scripts ready under `scripts/windows/`. |
| Full Geofabrik PBF Source | Scotland (`5` bbox bands defined) | `PROCESSING ENVIRONMENT REQUIRED` | `0 / 5` processed. Full extract metadata verified remotely (`332,343,833` bytes, MD5 `6ce0d35b80c0340680238f5d9739cb69`). Not downloaded or tiled in this container. |
| Full-Country PMTiles v3 Archives | England & Scotland | `DATA IMPORT REQUIRED` | Dynamic MapLibre inspector (`src/geospatial/pmtilesMetadata.ts`) wired to read real `vector_layers`; falls back honestly to `SAMPLE OSM MODE` until archives are produced and registered. |
| UK Settlements Directory | England & Scotland | `INDEXED + ON-DEMAND SECTORS` | Source directory contains 745 settlement records (519 England, 226 Scotland); 260 markers are bundled and searchable. A new map-click action can request a live local OSM sector at any point inside the current England/Scotland outlines. |
| Multi-District Real OSM Chunks | 8 districts (5 England, 3 Scotland) | `IMPLEMENTED AND VERIFIED` | Real Overpass OSM footprints, roads, railways, green areas, water features, and POIs bundled for testing, streaming, and regression. |
| Procedural Building Interiors | 7 templates | `IMPLEMENTED + CITY-AWARE` | Fictional procedural layouts generated from real OSM footprints. Phase F adds regional palettes and deterministic décor. Clear in-game disclaimer remains shown upon entry; layouts are not surveyed floor plans. |
| Real-World DEM Elevation | 8 bundled districts + on-demand sectors | `8/8 BAKED + ON-DEMAND` | All eight bundled chunks now contain 10×10 real EU-DEM 25m grids (800 samples total), fetched live through OpenTopoData on 2026-12-29 and build-verified. On-demand sectors continue to request EU-DEM 25m with SRTM 30m fallback. Terrain is interpolated to a 37×37 mesh; roads/building plots remain flattened to the gameplay plane. No full-country terrain archive is published. |

## 2. Exact Verified District Counts

### England (5 Real OSM Districts)

| Chunk ID | Display Name | Buildings | Enterable | Roads | Railways | Green Areas | Water Areas | POIs |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `england-london-whitehall` | Whitehall, London | 70 | 19 | 312 | 2 | 9 | 2 | 25 |
| `england-london-trafalgar` | Trafalgar Square, London | 141 | 69 | 569 | 26 | 2 | 0 | 89 |
| `england-manchester-civic` | Civic Centre, Manchester | 137 | 89 | 450 | 23 | 0 | 1 | 121 |
| `england-cotswolds-bourton` | Bourton-on-the-Water, Cotswolds | 241 | 38 | 111 | 0 | 3 | 2 | 40 |
| `england-york-ouse` | Ouse Riverfront, York | 132 | 92 | 247 | 0 | 6 | 1 | 321 |
| **England District Totals** *(before overlap dedup)* | **5 districts** | **721** | **307** | **1,689** | **51** | **20** | **6** | **596** |

### Scotland (3 Real OSM Districts)

| Chunk ID | Display Name | Buildings | Enterable | Roads | Railways | Green Areas | Water Areas | POIs |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `scotland-edinburgh-oldtown` | Royal Mile, Edinburgh | 227 | 67 | 431 | 38 | 13 | 0 | 199 |
| `scotland-glasgow-george` | George Square, Glasgow | 125 | 51 | 162 | 25 | 5 | 0 | 105 |
| `scotland-inverness-river` | River Ness, Inverness | 111 | 44 | 163 | 0 | 0 | 1 | 181 |
| **Scotland District Totals** | **3 districts** | **463** | **162** | **756** | **63** | **18** | **1** | **485** |

## 3. Chunk-Boundary Overlap Reconciliation (Verified)

Real geographic overlap between `england-london-whitehall` and `england-london-trafalgar`:
- Shared building `osmId`s deduplicated: **11** (sample IDs: `30656466`, `31142588`, `45068228`, `140469334`, `140515791`)
- Shared road `osmId`s deduplicated: **43**
- Shared POI `osmId`s deduplicated: **0**
- Verified in `src/tests/unit/phase2.test.ts` via `mergeAdjacentChunks()` with zero duplicate IDs in the merged geometry set.

## 4. Attribution & Licensing

All geographic source data derives from © OpenStreetMap contributors, licensed under ODbL 1.0 (`https://www.openstreetmap.org/copyright`). Building heights without explicit OSM `height`/`building:levels` tags are flagged `heightEstimated: true`. All interiors are fictional procedural layouts generated from OSM footprints.

## 5. Living World Phase F — Delivered System and Remaining Boundaries

### On-demand playable geography
- World Map search now offers **LOAD AREA** for any indexed settlement.
- The map also supports clicking any point inside the England or Scotland outlines and loading a live local sector there; this is not limited to the 260 bundled settlement markers.
- Worker route: `GET /api/world/nearby?lat=…&lon=…&region=…&city=…&radius=320`.
- The sector query is bounded to a 220–420 m radius setting, caps the Overpass payload at 5.5 MB and 5,500 elements, validates Great Britain coordinates, and rate-limits uncached requests per client.
- OSM buildings, roads, railways, green spaces and selected place nodes are converted into the canonical `WorldChunkData` schema and validated before loading.
- Successful sectors are cached in Worker isolate memory for one hour (maximum 48 cached sectors per isolate) and, when the optional `ATLAS_WORLD_SECTORS` binding is available, in Workers KV for seven days. KV writes are best-effort; invalid/oversized records and KV failures fall back to live Overpass retrieval. The free-plan KV envelope is 1 GB storage with 25 MiB maximum per value, so this is a bounded persistent sector cache, not a national archive.

### Terrain for live sectors
- A 10×10 elevation grid (100 sample locations per sector) is requested from OpenTopoData using EU-DEM 25m with SRTM 30m fallback.
- The grid is interpolated into a 37×37 vertex terrain mesh. Real OSM road and building plots are flattened to the existing gameplay plane so current navigation and collision systems remain aligned; undeveloped areas retain relief.
- Actual dataset labels are recorded. The documented ±7 m vertical accuracy is attached only when all returned samples are EU-DEM; fallback SRTM samples do not inherit that figure.
- DEM request failure is non-fatal: the OSM sector remains playable with the flat-ground fallback.
- Public-service availability and quotas are external dependencies; this is not a guaranteed national DEM archive. The eight packaged sample chunks have separate baked 10×10 EU-DEM grids (800 samples total).

### Distinct city identities
- City profiles now cover London, Edinburgh, Manchester, Glasgow, York, Bourton-on-the-Water/Cotswolds and Inverness, plus regional English/Scottish fallbacks.
- The profiles affect facade and roof palettes, planting species, public-furniture budgets, pedestrian density, local names and occupations, greetings, and interior colour/décor.
- Tree canopies use four instanced silhouettes: plane, conifer, birch and ornamental.
- Traffic variety includes a distinct articulated service-van body in addition to sedans, hatchbacks and black cabs.

### What is still not full-country or photogrammetric content
- The original eight bundled OSM districts remain the only prepackaged 3D chunks. New areas are fetched on demand as bounded local sectors around a chosen coordinate.
- The 47 England Geofabrik extracts and 5 Scotland bands are not yet processed into full-country PMTiles; R2 is not provisioned for publishing a national archive.
- Live sector interiors are still fictional procedural layouts based on building footprints, not verified real-world floorplans.
- Facades and props use procedural geometry and material palettes, not full photogrammetry or scanned asset libraries.
- Validated on-demand sectors can persist in Workers KV for seven days (1 GB total namespace capacity; 25 MiB maximum value). This is a bounded cache, not a permanent archive of every sector; public Overpass/DEM services can still rate-limit or be unavailable.
- Visual gameplay QA still requires a real WebGL-capable browser. CI verifies code, unit tests and production build, but does not prove GPU rendering on every device.

## 6. Source and service notes

- OpenStreetMap contributors: https://www.openstreetmap.org/copyright (ODbL 1.0).
- OpenTopoData API docs: https://github.com/ajnisbet/opentopodata/blob/master/docs/api.md.
- OpenTopoData EU-DEM dataset notes: https://github.com/ajnisbet/opentopodata/blob/master/docs/datasets/eudem.md.
- Ordnance Survey OS Terrain 50 remains the authoritative open Great Britain DTM option for a future self-hosted national terrain package. It has full Great Britain coverage, 50 m grid spacing and Open Government Licence terms: https://osdatahub.os.uk/downloads/open/Terrain50.
