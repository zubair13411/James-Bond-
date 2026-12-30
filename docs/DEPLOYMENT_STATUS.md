# JAMES BOND — Cloudflare Deployment & Infrastructure Status (Phase 02.3)

Updated: 2026-12-27

## 1. Infrastructure Policy

JAMES BOND (internal codename `atlas-core`) is strictly **Cloudflare-only** for backend and asset hosting:
- Cloudflare Workers (API + byte-range streaming)
- Cloudflare Workers Static Assets (Vite `dist/` bundle)
- Cloudflare D1 (structured metadata, player profiles, versioned saves)
- Cloudflare R2 (PMTiles v3 archives, streaming chunks, GLB models, textures, audio)

Zero Firebase, Supabase, Appwrite, AWS backend, Google Cloud backend, Vercel, or Netlify SDKs exist in the codebase (verified via grep audit: `CLOUDFLARE_ONLY_OK`).
**Local dev config**: `wrangler.local.toml` (`ENVIRONMENT = "local"`, zero remote billing). Production `wrangler.toml` remains untouched with placeholder `PROVISION_REQUIRED_REPLACE_WITH_D1_ID`.

## 2. Development Environment Audit (2026-12-27)

| Tool / Credential | Status | Impact |
| --- | --- | --- |
| `node` v22.24.0 / `npm` 10.9.9 / `python3` 3.11.2 / `curl` | Available | App build, TypeScript checks, unit tests (`43/43`), SQLite migration check (`22` tables, `9` indexes) verified |
| Disk free (`/` & `/tmp`) | 378 GB | Sufficient for pipeline scripts |
| System RAM | 4,096 MB (0 swap) | Insufficient for full 1.61 GB England PBF `tippecanoe` tiling |
| `osmium`, `tippecanoe`, `pmtiles` CLI, `sqlite3`, `ogr2ogr`, `docker` | **Not installed** | `PROCESSING ENVIRONMENT REQUIRED` for full-country PBF -> PMTiles |
| `wrangler` CLI (`npx --yes wrangler`) | **`4.177.0` runnable** | `deploy --dry-run --config wrangler.local.toml` PASSED (`32.11 KiB`); local `workerd` runtime crashes with `SIGILL` inside this container |
| `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` / `R2_ACCESS_KEY_ID` | **Not set** | `R2 CONFIGURATION REQUIRED`, `D1 CONFIGURATION REQUIRED`, `UPLOAD REQUIRED` |

## 3. Component Readiness Matrix

| Component | Status | Verification |
| --- | --- | --- |
| `migrations/0001_initial_schema.sql` | `IMPLEMENTED AND VERIFIED` (file preserved unchanged) | Intact from Phase 01 |
| `migrations/0002_world_and_persistence.sql` | `IMPLEMENTED BUT NOT FULLY VERIFIED` | Additive schema with release-state checks & versioned saves; pending execution against live D1 |
| `workers/api/lib/rangeAndAuth.ts` | `IMPLEMENTED AND VERIFIED` | Unit-tested in `src/tests/unit/phase2.test.ts` |
| `workers/api/index.ts` (R2 HTTP byte-range + D1 guest/save API) | `IMPLEMENTED BUT NOT FULLY VERIFIED` | Unit-tested against in-memory D1/R2 mocks (200/206/416/HEAD/405/404/401/409/DELETE); live Cloudflare edge deployment pending credentials |
| `scripts/geography/process-full-region.sh` & `docker/geography/Dockerfile` | `PROCESSING ENVIRONMENT REQUIRED` | Full-country Docker pipeline preserved; updated to include Phase 02.2 scripts and `time` |
| `scripts/geography/geofabrik-catalogue.ts` + `processing/*/manifests/` | `DISCOVERED AND GENERATED` | `47` England county sub-extracts + `5` Scotland bbox bands; experimental Shortbread `.mbtiles` detected (England `1.4 GB` HTML / HEAD `403` in container; Scotland `429 MB` HEAD `200`, no `.md5`) |
| `scripts/geography/checkpoint-ledger.ts`, `shortbread-helper.ts`, `process-region-sequential.sh`, `run-england-batch.ps1` | `IMPLEMENTED AND UNIT-TESTED` (`0` regions processed) | Atomic checkpoints, resource safety, Shortbread magic-byte inspection, `bash -n` OK; awaiting Windows Docker pilot |
| `scripts/geography/validate-pmtiles.ts` | `IMPLEMENTED AND VERIFIED` | Binary PMTiles v3 header parser tested on synthetic headers |
| `scripts/geography/upload-r2.ts` | `UPLOAD REQUIRED` | Manifest planner/SHA-256 dry-run ready; requires R2 S3 credentials |
| MapLibre `pmtiles://` protocol integration | `IMPLEMENTED AND VERIFIED` | Graceful fallback to Sample OSM Mode (8 districts) verified in browser |
| Cloud Save UI (`PlayerPanel.tsx` + `cloudSaveClient.ts`) | `IMPLEMENTED AND VERIFIED` (local fallback) | Shows `Local Cache Mode — D1 pending provisioning` when unbound; live D1 sync pending provisioning |

## 4. Worker API Contract (Implemented)

- `GET /api/health` — reports `d1Bound`, `r2Bound`, `manifestVersion`, `attribution`
- `GET /api/world/manifest` — R2 `atlas/world/manifest.json` (`503` if unbound)
- `GET|HEAD /api/world/pmtiles/:key` — R2 HTTP byte-range (`Accept-Ranges: bytes`, `200`, `206`, `416`, `If-Range`, `ETag`, `Cache-Control: immutable`, `404`, `405`)
- `GET|HEAD /api/world/chunks/:key` — R2 JSON/GeoJSON chunk streaming
- `GET|HEAD /api/assets/:key` — R2 byte-range asset delivery
- `POST /api/player/session` — creates guest player + opaque token (SHA-256 hash stored in `player_sessions.token_hash`; `HttpOnly; Secure; SameSite=None; Partitioned` cookie + bearer token for in-memory SPA client)
- `GET /api/player/profile` — authenticated player profile
- `GET|POST /api/player/saves` — list/upsert saves with optimistic concurrency (`409 Conflict` on stale `expectedVersion`)
- `GET|DELETE /api/player/saves/:slotId` — ownership-enforced single save retrieval/deletion

## 5. Exact Operator Commands (Run Externally Once Provisioned)

```bash
# 1. Authenticate Wrangler
npx wrangler login

# 2. Provision D1 database (replace placeholder ID in wrangler.toml)
npx wrangler d1 create project-atlas-db
npx wrangler d1 migrations apply project-atlas-db --remote

# 3. Provision R2 bucket
npx wrangler r2 bucket create project-atlas-world

# 4. Recommended (Phase 02.2 Windows Desktop + WSL 2): Sequential regional processing
# (See docs/PHASE_02_1_SIMPLE_WINDOWS_GUIDE.md for pilot, resume, Scotland bbox & Shortbread steps)
docker build -t atlas-geo -f docker/geography/Dockerfile .
# PowerShell: .\scripts\geography\run-england-batch.ps1 -Region "rutland"
# PowerShell: .\scripts\geography\run-england-batch.ps1 -All

# Alternative full-country single-job Linux runner (>=16 GB RAM):
# (See docs/PHASE_02_1_EXECUTION_GUIDE.md)
# docker run --rm -v "$PWD/data/in:/data/in:ro" -v "$PWD/data/out:/data/out" atlas-geo scotland /data/in/scotland-261226.osm.pbf /data/out v1
# docker run --rm -v "$PWD/data/in:/data/in:ro" -v "$PWD/data/out:/data/out" atlas-geo england /data/in/england-261226.osm.pbf /data/out v1

# 5. Validate PMTiles binary headers & SHA-256
npx tsx scripts/geography/validate-pmtiles.ts data/out/scotland/pmtiles/scotland-v1.pmtiles
npx tsx scripts/geography/validate-pmtiles.ts data/out/england/pmtiles/england-v1.pmtiles

# 6. Plan & upload versioned artifacts to R2 (never upload raw .osm.pbf)
npx tsx scripts/geography/upload-r2.ts --dir data/out --version v1 --dry-run

# 7. Build & deploy Worker + Static Assets
npm run build
npx wrangler deploy
```

## 6. Performance Benchmarks

- Headless software WebGL (SwiftShader) frames were captured for functional and visual verification only.
- **Hardware GPU FPS / Mobile thermal benchmarks**: `NOT RUN` (no physical GPU or mobile hardware available in this container).

## 7. R2-Free World Chunk Publication — Feature A Draft

The Feature A branch adds a no-R2 delivery path for **JSON gameplay chunks**:

- `GET /api/world/manifest`, `GET /api/world/regions/:regionId/manifest`, and `GET /api/world/chunks/:key` prefer R2 when present and fall back to the Worker's `ASSETS` binding.
- A complete static release is staged under `public/_world-data/`. The game manifest points each immutable chunk directly at `/_world-data/<version>/<region>/chunks/<file>.json`, so chunk downloads are served by Static Assets rather than invoking the Worker for each chunk.
- `npm run world:stage-static -- --input ./data/out --out ./public/_world-data` requires both England and Scotland region manifests, `coverageComplete: true`, matching per-chunk SHA-256 checksums, and the configured file-count / per-file-size budget. It removes PMTiles references from this release deliberately.
- Current limits: Workers Free permits 20,000 static files per Worker version and 25 MiB per individual file. The staging tool reserves headroom by defaulting the world-data budget to 18,000 files. Static asset requests are free and unlimited, and storing assets has no additional charge; requests routed through the Worker API still invoke the Worker.
- **PMTiles are not included in the static JSON release.** MapLibre PMTiles access depends on byte-range delivery; static assets return the full file for a Range request. A range-capable store (currently the R2 path) is still required for large PMTiles archives.

**Truthful status:** the route and staging code exist on the unmerged Feature A branch. No national release has been staged. Country processing remains `0/47` England extracts and `0/5` Scotland bands; the bundled eight OSM districts remain the prepackaged sample world. The static publishing command is not a substitute for processing and validating the source data.

### 7.1 Source provenance and optional PMTiles

The country-level processor accepts a fifth argument: the exact canonical Geofabrik PBF URL for the selected region. It fetches that URL's `.md5` sidecar and compares it with the local PBF before adding `--coverage-complete`. It writes `source_verification.json` together with `.md5` and `.sha256` sidecars. The static staging command requires these three files and checks their values before publication.

The geography Dockerfile now has `INSTALL_PMTILES_TOOLS=0` by default; the full-region processor has `EMIT_PMTILES=0` by default. The default build therefore processes JSON gameplay chunks only. PMTiles can be enabled explicitly with `--build-arg INSTALL_PMTILES_TOOLS=1` and `EMIT_PMTILES=1`; this is a separate, heavier archive build.
