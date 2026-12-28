# JAMES BOND — World Coverage Report (Phase 02.3)

Updated: 2026-12-27

## 1. Honest Coverage Summary

| Scope | Region | Status | Notes |
| --- | --- | --- | --- |
| Full Geofabrik PBF Source | England (`47` county extracts discovered) | `PROCESSING ENVIRONMENT REQUIRED` | `0 / 47` processed. Full extract metadata verified remotely (`1,731,006,955` bytes, MD5 `23f49c16a60ddfec8998d6ee92886cf9`). Not downloaded or tiled in this container (`osmium`/`tippecanoe`/`docker` unavailable, 4 GB RAM). Windows scripts ready under `scripts/windows/`. |
| Full Geofabrik PBF Source | Scotland (`5` bbox bands defined) | `PROCESSING ENVIRONMENT REQUIRED` | `0 / 5` processed. Full extract metadata verified remotely (`332,343,833` bytes, MD5 `6ce0d35b80c0340680238f5d9739cb69`). Not downloaded or tiled in this container. |
| Full-Country PMTiles v3 Archives | England & Scotland | `DATA IMPORT REQUIRED` | Dynamic MapLibre inspector (`src/geospatial/pmtilesMetadata.ts`) wired to read real `vector_layers`; falls back honestly to `SAMPLE OSM MODE` until archives are produced and registered. |
| UK Settlements Directory | England & Scotland | `IMPLEMENTED AND VERIFIED` | 745 fetched records (519 England, 226 Scotland); top 260 bundled in `src/geospatial/data/uk_settlements.json` and searchable in World Map. |
| Multi-District Real OSM Chunks | 8 districts (5 England, 3 Scotland) | `IMPLEMENTED AND VERIFIED` | Real Overpass OSM footprints, roads, railways, green areas, water features, and POIs bundled for testing, streaming, and regression. |
| Procedural Building Interiors | 7 templates | `IMPLEMENTED AND VERIFIED` | Fictional procedural layouts generated from real OSM footprints. Clear in-game disclaimer shown upon entry. |
| Real-World DEM Elevation | England & Scotland | `NOT IMPLEMENTED` | Honest contract defined in `src/geospatial/terrain/demInterface.ts` (`available: false`). World remains flat until real DEM tiles are imported to R2. |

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
