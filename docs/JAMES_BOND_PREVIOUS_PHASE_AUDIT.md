# JAMES BOND — Previous-Phase Technical Audit (Phase 02.3)

Updated: 2026-12-27  
Internal Development Codename: `atlas-core` (preserved for safe refactoring)  
Infrastructure Policy: **Cloudflare Only** (Workers, Workers Static Assets, D1, R2)

---

## 1. Baseline Test Run (Before Phase 02.3 Edits)

Command executed: `npx --yes tsx --test src/tests/unit/atlas.test.ts src/tests/unit/phase2.test.ts src/tests/unit/phase2_2.test.ts`

- **Result:** `32 / 32` passed (`0` failed, `0` skipped, `888.96 ms`).
- **Wrangler CLI detected:** `4.177.0` (via `npx --yes wrangler --version`).
- **Verified real OSM district totals (raw before overlap dedup):**
  - England (5 districts): `721` buildings, `307` enterable, `1,689` roads.
  - Scotland (3 districts): `463` buildings, `162` enterable, `756` roads.
  - Whitehall ↔ Trafalgar overlap: `11` shared buildings & `43` shared roads deduplicated cleanly.

---

## 2. Subsystem Audit Matrix

| System | Code Location | Existing Test Coverage | Missing Integration / Known Defect | Repair Plan (Phase 02.3) | Status |
| --- | --- | --- | --- | --- | --- |
| Branding & Licensing Gate | `index.html`, `src/ui/**`, `src/shared/constants/missions.ts` | None | Player-facing UI showed `"Project Atlas"`, `"World Atlas"`, `"Atlas Cartography"`; no central `GAME_BRAND` or `LICENSED_FRANCHISE_RIGHTS_CONFIRMED=false` gate; no PWA manifest/favicon | Create `src/shared/constants/brand.ts`, `public/manifest.webmanifest`, `public/favicon.svg`, update `index.html` & all UI screens | `IMPLEMENTED IN PHASE 02.3` |
| 3D Game Engine & Chunk Streaming | `src/game/engine/AtlasEngine.ts`, `src/geospatial/streaming.ts` | Overlap dedup & 8-district loading in `phase2.test.ts` | **Confirmed Bug:** `unloadChunk()` removed Three.js mesh group & building pool entry, **but did NOT clear that chunk's `osmId`s from `rendered*OsmIds`**, preventing a previously unloaded adjacent chunk from reloading! Also no `WorldDataProvider` adapter or configurable regional NPC density | Track per-chunk owned `osmId`s so `unloadChunk()` releases them safely; add `WorldDataProvider` (Sample / Local / Cloudflare); add configurable NPC density config | `REPAIR IN PHASE 02.3` |
| World Manifest & Data Contract | `src/geospatial/data/world_manifest.json`, `scripts/geography/build-gameplay-chunks.ts` | Partial (`phase2.test.ts`, `phase2_2.test.ts`) | `world_manifest.json` listed only 2 playable chunks instead of all 8; no single typed `WorldReleaseManifest` contract with required lifecycle states (`NOT_STARTED`, `PROCESSING`, `VALIDATING`, `READY_LOCAL`, `UPLOADING`, `PUBLISHED`, `FAILED`) | Add `src/shared/types/worldContract.ts` and validate across Worker API, MapLibre, and `WorldDataProvider` | `REPAIR IN PHASE 02.3` |
| MapLibre World Map & PMTiles | `src/ui/world-map/WorldMapPanel.tsx` | Browser fallback verified | **Confirmed Gap:** `map.on('load')` added `pmtiles://` vector sources **with zero styled layers** and assumed hard-coded region keys without reading real PMTiles `getMetadata()` / `vector_layers`! Also lacked clear `SAMPLE OSM MODE` / `LOCAL FULL-DATA MODE` / `PUBLISHED WORLD DATA` labels | Inspect archive metadata via `PMTiles.getMetadata()`, dynamically create layers only for actual `vector_layers` present, and display truthful source mode | `REPAIR IN PHASE 02.3` |
| Cloudflare Worker API | `workers/api/index.ts`, `workers/api/lib/rangeAndAuth.ts` | Unit-tested via in-memory mocks (`phase2.test.ts`) | **Confirmed Gap:** Missing `GET /api/world/regions`, `GET /api/world/regions/:regionId/manifest`, and `GET /api/world/status`; `environment` not surfaced in `/api/health` for `LOCAL CLOUDFLARE MODE` vs `REMOTE CLOUDFLARE MODE`; no live local Wrangler D1/R2 integration test yet | Add missing world routes with strict key/region validation, expose `environment` in `/api/health`, create `wrangler.local.toml`, and run real local D1 + R2 integration tests | `REPAIR IN PHASE 02.3` |
| D1 Migrations | `migrations/0001_initial_schema.sql`, `migrations/0002_world_and_persistence.sql` | Static review only | Never executed against real Wrangler D1 local SQLite runtime | Apply both migrations cleanly with `wrangler d1 migrations apply --local --config wrangler.local.toml` and verify tables/indexes | `VERIFY IN PHASE 02.3` |
| Regional Geography Pipeline (Phase 02.2) | `scripts/geography/geofabrik-catalogue.ts`, `checkpoint-ledger.ts`, `shortbread-helper.ts`, `process-region-sequential.sh`, `run-england-batch.ps1`, `docker/geography/Dockerfile` | `phase2_2.test.ts` (11 tests), `bash -n` OK | Missing dedicated `scripts/windows/` environment checker, Rutland pilot runner, and England/Scotland resume wrappers tailored to 16 GB RAM / ~70 GB free C: drive | Create `scripts/windows/*.ps1` wrappers calling existing Phase 02.2 scripts and update `.gitignore` | `REPAIR IN PHASE 02.3` |
| Save/Load & Player Profile | `src/game/state.ts`, `src/backend/api/cloudSaveClient.ts`, `src/ui/panels/PlayerPanel.tsx` | `atlas.test.ts` + mock Worker tests | UI did not differentiate `LOCAL CACHE MODE`, `LOCAL CLOUDFLARE MODE`, and `REMOTE CLOUDFLARE MODE`; `X-Requested-With` / `atlas_guest_session` retained cleanly | Surface explicit 3-mode save status in `PlayerPanel.tsx` and test real local D1 session/save/conflict/delete flow | `REPAIR IN PHASE 02.3` |
| Audio & Procedural Interiors | `src/game/audio/audioManager.ts`, `src/game/interiors/templates.ts` | Interior generator tested in `atlas.test.ts` | Working; procedural floor-plan disclaimers preserved | Preserve unchanged | `VERIFIED` |
| Terrain / DEM | `src/geospatial/terrain/demInterface.ts` | Stub verified (`available: false`) | Flat ground plane; no DEM imported | Keep honest unavailable stub | `NOT IMPLEMENTED` |
| Full England & Scotland Data | `processing/england/manifests/`, `processing/scotland/manifests/` | Catalogue discovery only (`47` England + `5` Scotland bbox) | `0/47` England & `0/5` Scotland extracts processed; Shortbread `.mbtiles` not downloaded/converted | Requires developer's Windows Docker Desktop + WSL 2 execution | `DATA PROCESSING REQUIRED` |

---

## 3. Preserved Working Features

- All 8 real OSM district JSON chunks (`chunk_*.json`) and 260-settlement index (`uk_settlements.json`).
- Procedural building exteriors, 7 procedural interior templates, 5 named NPC profiles, 12 walking pedestrians per sample chunk, 3-tier NPC LOD.
- Existing `migrations/0001_initial_schema.sql` and `migrations/0002_world_and_persistence.sql` (strictly additive, unmodified).
- Production `wrangler.toml` bindings (`ATLAS_DB`, `ATLAS_WORLD_BUCKET`, `ASSETS`).
- Zero Firebase, Supabase, Appwrite, or non-Cloudflare backend dependencies.
