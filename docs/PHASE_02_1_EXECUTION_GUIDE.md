# JAMES BOND — Phase 02.1 Pre-Flight Execution Guide
## Full England & Scotland Geographic Processing & Live Cloudflare Activation

Updated: 2026-12-27  
Infrastructure Policy: **Cloudflare Only** (Workers, Workers Static Assets, D1, R2). No Firebase, Supabase, Appwrite, AWS backend, Google Cloud backend, Vercel, or Netlify.

> **Updated Phase 02.3 Guides:**
> - Windows PC workflow (16 GB RAM / ~70 GB disk): [docs/JAMES_BOND_WINDOWS_PROCESSING_GUIDE.md](./JAMES_BOND_WINDOWS_PROCESSING_GUIDE.md) (`scripts/windows/*.ps1`)
> - Local Cloudflare simulation (zero remote billing): [docs/JAMES_BOND_LOCAL_CLOUDFLARE_GUIDE.md](./JAMES_BOND_LOCAL_CLOUDFLARE_GUIDE.md) (`wrangler.local.toml`)
> - Branding & licensing gate: [docs/JAMES_BOND_BRANDING_AND_LICENSING.md](./JAMES_BOND_BRANDING_AND_LICENSING.md)
> - Legacy Phase 02.2 Windows guide: [docs/PHASE_02_1_SIMPLE_WINDOWS_GUIDE.md](./PHASE_02_1_SIMPLE_WINDOWS_GUIDE.md)

---

## 1. Current Project Status

| Area | Status | Evidence |
| --- | --- | --- |
| Playable 3D Engine (`src/game/engine/AtlasEngine.ts`) | `IMPLEMENTED AND VERIFIED` | Whitehall, Edinburgh, Manchester, Glasgow, Trafalgar Square, Cotswolds, Inverness, York |
| Multi-Chunk Streaming & `osmId` Deduplication (`src/geospatial/streaming.ts`) | `IMPLEMENTED AND VERIFIED` | Real Whitehall ↔ Trafalgar overlap: 11 buildings & 43 roads deduplicated |
| MapLibre World Map + `pmtiles://` Protocol (`src/ui/world-map/WorldMapPanel.tsx`) | `IMPLEMENTED AND VERIFIED` | Probes `/api/world/manifest`; falls back to `Sample OSM Mode (8 districts)` |
| Procedural Building Interiors & Entry/Exit | `IMPLEMENTED AND VERIFIED` | 7 templates with explicit procedural floor-plan disclaimer |
| Local Multi-Slot Save/Load & Mobile Touch Controls | `IMPLEMENTED AND VERIFIED` | Verified at `390×844` portrait & `844×390` landscape |
| Unit Tests (`atlas.test.ts` + `phase2.test.ts` + `phase2_2.test.ts`) | `IMPLEMENTED AND VERIFIED` | 21 existing + Phase 02.2 catalogue/checkpoint/Shortbread tests |
| Dynamic Regional Catalogue (Phase 02.2) | `DISCOVERED AND GENERATED` | `47` England county extracts + `5` Scotland bbox bands + live Shortbread metadata under `processing/*/manifests/` |
| Cloudflare Worker R2 Byte-Range & D1 Guest Save API (`workers/api/index.ts`) | `IMPLEMENTED BUT NOT FULLY VERIFIED` | Unit-tested via in-memory mocks (`200/206/416/HEAD/405/404/401/409/DELETE`); live edge pending |
| D1 Migrations (`0001_initial_schema.sql`, `0002_world_and_persistence.sql`) | `CLOUDFLARE CONFIGURATION REQUIRED` | Ready; not applied to a live D1 database yet |
| Full England & Scotland PBF → PMTiles v3 | `DATA PROCESSING REQUIRED` / `ENVIRONMENT BLOCKED` | Source PBFs & Shortbread `.mbtiles` verified remotely; `0` regions processed locally (container lacks Docker/osmium/tippecanoe/16 GB RAM) |

---

## 2. Processing Environment Requirements (Actual Audit vs. Required)

### Detected in Current AI Studio Container (2026-12-27)

| Check | Detected | Required for Full PBF | Result |
| --- | --- | --- | --- |
| System RAM | `4096 MB` (`3244 MB` available, `0` swap) | `>= 16 GB` RAM (`32 GB` recommended for England) | **INSUFFICIENT** |
| CPU Cores | `4` | `>= 4` (`8+` recommended for `tippecanoe --read-parallel`) | OK (minimum) |
| Disk Free (`/` & `/tmp`) | `378 GB` | `>= 40 GB` SSD free (source + filtered + GeoJSONSeq + PMTiles) | OK |
| `node` / `npm` / `npx` | `v22.24.0` / `10.9.9` / `10.9.9` | Node >= 20 | OK |
| `python3` / `curl` / `gzip` / `bash` | `3.11.2` / `7.88.1` / `1.12` / `5.2.15` | Available | OK |
| `docker` | **MISSING** | Required to run `docker/geography/Dockerfile` | **MISSING** |
| `osmium` (`osmium-tool`) | **MISSING** | Required for streaming PBF filter & export | **MISSING** |
| `tippecanoe` (`felt/tippecanoe`) | **MISSING** | Required for GeoJSONSeq → PMTiles v3 | **MISSING** |
| `pmtiles` (`go-pmtiles`) | **MISSING** | Required for `pmtiles verify` / `pmtiles show` | **MISSING** |
| `sqlite3` / `ogr2ogr` | **MISSING** | Auxiliary inspection | **MISSING** |
| `wrangler` | **MISSING** | Required for D1/R2 provisioning & Worker deploy | **MISSING** |
| `CLOUDFLARE_*` / `R2_*` env vars | **ALL UNSET** | Required for Cloudflare auth & R2 upload | **UNSET** |

**Conclusion:** Do **not** run full England or Scotland PBF processing inside this container. Run Sections 3–12 on an external Linux/macOS host or CI runner meeting `>= 16 GB RAM`, `>= 40 GB SSD`, Docker, and Node 22.

---

## 3. Exact Processing Commands (External Runner)

### Step 3.1 — Verify Remote Geofabrik Metadata

```bash
npx tsx scripts/geography/ingest-geofabrik.ts --region all --check-only
```

*Note:* `scripts/geography/ingest-geofabrik.ts --download` checks existing MD5 and prints streaming instructions rather than downloading multi-GB files automatically. Download with resumable `curl` and verify MD5 explicitly below.

### Step 3.2 — Download & Verify Source PBFs

```bash
mkdir -p ./data/in ./data/out

curl -fSL -C - \
  https://download.geofabrik.de/europe/united-kingdom/england/england-261226.osm.pbf \
  -o ./data/in/england-261226.osm.pbf
curl -fsSL \
  https://download.geofabrik.de/europe/united-kingdom/england/england-261226.osm.pbf.md5 \
  -o ./data/in/england-261226.osm.pbf.md5

curl -fSL -C - \
  https://download.geofabrik.de/europe/united-kingdom/scotland/scotland-261226.osm.pbf \
  -o ./data/in/scotland-261226.osm.pbf
curl -fsSL \
  https://download.geofabrik.de/europe/united-kingdom/scotland/scotland-261226.osm.pbf.md5 \
  -o ./data/in/scotland-261226.osm.pbf.md5

(cd ./data/in && md5sum -c england-261226.osm.pbf.md5 && md5sum -c scotland-261226.osm.pbf.md5)
```

### Step 3.3 — Build the Reproducible Processing Container

Build from repository root (because `docker/geography/Dockerfile` copies `scripts/geography/*`):

```bash
docker build -t atlas-geo -f docker/geography/Dockerfile .
```

### Step 3.4 — Run Full Scotland First (Smaller Smoke Run), Then England

`docker/geography/Dockerfile` sets `ENTRYPOINT ["/pipeline/process-full-region.sh"]`. Exact positional arguments:
`$1`: `england` or `scotland`  
`$2`: input `.osm.pbf` path inside container  
`$3`: output root inside container (default `/data/out`)  
`$4`: dataset version (default `v1`)  
Optional env: `EMIT_CHUNKS=1` to also emit up to 500 `*.ndjson` chunk files (defaults to `0`, emitting the full `chunk_index.jsonl` and `validation_report.json` safely).

```bash
# Scotland (~317 MB input)
docker run --rm \
  -v "$PWD/data/in:/data/in:ro" \
  -v "$PWD/data/out:/data/out" \
  -e EMIT_CHUNKS=0 \
  atlas-geo scotland /data/in/scotland-261226.osm.pbf /data/out v1

# England (~1.61 GB input)
docker run --rm \
  -v "$PWD/data/in:/data/in:ro" \
  -v "$PWD/data/out:/data/out" \
  -e EMIT_CHUNKS=0 \
  atlas-geo england /data/in/england-261226.osm.pbf /data/out v1
```

### Step 3.5 — Optional: Run Streaming Chunk Builder Standalone

```bash
npx tsx scripts/geography/build-gameplay-chunks.ts \
  --region scotland \
  --input ./data/out/scotland/canonical/scotland-canonical.geojsonseq \
  --out ./data/out/scotland \
  --version v1 \
  --pmtiles ./data/out/scotland/pmtiles/scotland-v1.pmtiles \
  --emit-chunks \
  --max-chunks 200
```

---

## 4. Expected Input Files (Live Verified 2026-12-27T22:25:13Z)

| File | Resolved URL | Exact Bytes | OSM Timestamp | Sequence |
| --- | --- | ---: | --- | ---: |
| `england-261226.osm.pbf` | `https://download.geofabrik.de/europe/united-kingdom/england/england-261226.osm.pbf` | `1,731,006,955` | `2026-12-26T21:21:21Z` | `5006` |
| `scotland-261226.osm.pbf` | `https://download.geofabrik.de/europe/united-kingdom/scotland/scotland-261226.osm.pbf` | `332,343,833` | `2026-12-26T21:21:21Z` | `5006` |

*(Previously recorded MD5s from Geofabrik `.md5` files: England `23f49c16a60ddfec8998d6ee92886cf9`, Scotland `6ce0d35b80c0340680238f5d9739cb69` — re-verify with `md5sum -c` after download.)*

---

## 5. Expected Generated Files (per Region)

Under `./data/out/<region>/`:

- `work/<region>-filtered.osm.pbf` — Osmium-filtered PBF (`w/highway`, `w/building`, `w/railway`, `n/railway`, `w/waterway`, `w/natural`, `n/natural`, `w/leisure`, `n/amenity`, `w/amenity`, `n/tourism`, `w/tourism`, `n/shop`, `n/place`)
- `canonical/<region>-canonical.geojsonseq` — RFC 8142 streaming GeoJSONSeq with `@id`, `@type`, `@version`, `@timestamp`
- `pmtiles/<region>-v1.pmtiles` — PMTiles v3 vector archive (`zoom 4–15`, layer `<region>`)
- `manifests/process.log` — Timestamped stdout/stderr processing log
- `manifests/source_fileinfo.txt` — `osmium fileinfo -e` report
- `manifests/source.md5` & `manifests/source.sha256` — Input PBF checksums
- `manifests/pmtiles_info.txt` — `pmtiles show` output
- `manifests/pmtiles.sha256` — PMTiles SHA-256
- `manifests/pmtiles_header_validation.json` — Output from `scripts/geography/validate-pmtiles.ts`
- `manifests/chunk_index.jsonl` — Full `0.01°` grid index sorted by feature density (uses `partitioner.ts` key format `chunk-<gridX>-<gridY>`)
- `manifests/validation_report.json` — Feature counts, chunk count, PMTiles size, SHA-256, API URL
- `manifests/<region>_manifest_fragment.json` — Region fragment ready to merge into `atlas/world/manifest.json`
- `chunks/chunk-<gridX>-<gridY>.ndjson` *(only when `EMIT_CHUNKS=1`)*

*Important Naming Note:* `ingest-geofabrik.ts` calculates grid bounds using `${region}-${rowY}-${colX}` (planning grid only), while `partitioner.ts` and `build-gameplay-chunks.ts` emit canonical R2 chunk IDs `chunk-${gridX}-${gridY}` (`gridX = Math.floor(lon / 0.01)`, `gridY = Math.floor(lat / 0.01)`).

---

## 6. Expected PMTiles Outputs & Combined Manifest

| Region | Local Path | Target R2 Key | Worker API URL |
| --- | --- | --- | --- |
| England | `./data/out/england/pmtiles/england-v1.pmtiles` | `atlas/world/v1/england/pmtiles/england-v1.pmtiles` | `/api/world/pmtiles/v1/england/pmtiles/england-v1.pmtiles` |
| Scotland | `./data/out/scotland/pmtiles/scotland-v1.pmtiles` | `atlas/world/v1/scotland/pmtiles/scotland-v1.pmtiles` | `/api/world/pmtiles/v1/scotland/pmtiles/scotland-v1.pmtiles` |

Merge both `*_manifest_fragment.json` files into `./data/out/manifest.json` matching `WorldMapPanel.tsx` (`PublishedWorldManifest`):

```bash
node --input-type=module -e "
import fs from 'node:fs';
const eng = JSON.parse(fs.readFileSync('data/out/england/manifests/england_manifest_fragment.json', 'utf8'));
const sco = JSON.parse(fs.readFileSync('data/out/scotland/manifests/scotland_manifest_fragment.json', 'utf8'));
const merged = {
  version: 'v1',
  updatedAt: new Date().toISOString(),
  regions: { ...eng.regions, ...sco.regions },
};
fs.writeFileSync('data/out/manifest.json', JSON.stringify(merged, null, 2));
console.log(JSON.stringify(merged, null, 2));
"
```

---

## 7. Expected Gameplay Chunk Outputs

- Existing verified local sample districts remain unchanged under `src/geospatial/data/` (8 districts: 5 England, 3 Scotland).
- Full-country streaming output produces `manifests/chunk_index.jsonl` across the England (`595×819 = 487,305` max grid cells) and Scotland (`623×793 = 494,039` max grid cells) extents — only non-empty land cells containing OSM features are recorded.
- Note: Full-country 3D rendering of `ndjson` chunks requires a follow-up adapter connecting `/api/world/chunks/:key` to `AtlasEngine.loadAdjacentChunk()`. Current `WorldMapPanel.tsx` registers `pmtiles://` sources (`pmtiles-england`, `pmtiles-scotland`); styled vector layers targeting `source-layer: "england"` / `"scotland"` should be attached after live PMTiles are uploaded and verified.

---

## 8. Expected Validation Checks

1. `pmtiles verify <file>` exits `0` for both England and Scotland archives.
2. `npx tsx scripts/geography/validate-pmtiles.ts ./data/out/england/pmtiles/england-v1.pmtiles` reports `"valid": true`, `"specVersion": 3`, `"minZoom": 4`, `"maxZoom": 15`.
3. `manifests/validation_report.json` shows non-zero `buildings`, `roads`, `transport`, `natural`, `places`, `settlements`, and `skippedLines` investigated if high.
4. `scripts/geography/upload-r2.ts --dir ./data/out --version v1 --dry-run` verifies zero `.osm.pbf` files are queued.

---

## 9. Cloudflare Setup Instructions (Authorization Required Before Paid Usage)

Verify `wrangler.toml` bindings first (`ATLAS_DB`, `ATLAS_WORLD_BUCKET`, `ASSETS`, `run_worker_first = ["/api/*"]`).

```bash
# Authenticate (interactive browser or CLOUDFLARE_API_TOKEN env var)
npx wrangler login

# Provision D1 database (replace PROVISION_REQUIRED_REPLACE_WITH_D1_ID in wrangler.toml)
npx wrangler d1 create project-atlas-db

# Provision R2 bucket (matches wrangler.toml bucket_name)
npx wrangler r2 bucket create project-atlas-world
```

Do **not** commit real `CLOUDFLARE_API_TOKEN`, `R2_ACCESS_KEY_ID`, or `R2_SECRET_ACCESS_KEY` values to the repository.

---

## 10. R2 Upload Instructions

### Step 10.1 — Dry-Run Plan & Checksums

```bash
npx tsx scripts/geography/upload-r2.ts --dir ./data/out --version v1 --dry-run
```

### Step 10.2 — Small Files (< 300 MB) via Wrangler Commands

```bash
npx tsx scripts/geography/upload-r2.ts --dir ./data/out --version v1 --emit-wrangler-commands
```

Upload the combined live manifest explicitly to the exact path read by `workers/api/index.ts` (`atlas/world/manifest.json`):

```bash
npx wrangler r2 object put "project-atlas-world/atlas/world/manifest.json" \
  --file "./data/out/manifest.json" \
  --content-type "application/json; charset=utf-8" \
  --cache-control "public, max-age=60"
```

### Step 10.3 — Large PMTiles Archives (Multipart S3-Compatible Upload)

Files `>= 300 MB` (especially `england-v1.pmtiles`) **must** use R2's S3-compatible multipart upload API (`https://<CLOUDFLARE_ACCOUNT_ID>.r2.cloudflarestorage.com`) via AWS CLI v2 (`aws s3 cp --endpoint-url ...`) or `@aws-sdk/client-s3` `Upload` on the external runner:

- `atlas/world/v1/england/pmtiles/england-v1.pmtiles` (`Content-Type: application/vnd.pmtiles`, `Cache-Control: public, max-age=31536000, immutable`)
- `atlas/world/v1/scotland/pmtiles/scotland-v1.pmtiles` (`Content-Type: application/vnd.pmtiles`, `Cache-Control: public, max-age=31536000, immutable`)

Never upload raw `england-261226.osm.pbf` or `scotland-261226.osm.pbf` to R2.

---

## 11. D1 Migration Instructions

Migrations are strictly additive. Never modify or delete `migrations/0001_initial_schema.sql`.

```bash
# After replacing database_id in wrangler.toml with the real D1 UUID:
npx wrangler d1 migrations list project-atlas-db --remote
npx wrangler d1 migrations apply project-atlas-db --remote

# Verify expected tables exist
npx wrangler d1 execute project-atlas-db --remote \
  --command "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name;"
```

Confirm both Phase 01 tables (`players`, `player_sessions`, `save_slots`, `world_regions`, `world_chunks`, etc.) and Phase 02 tables (`world_chunk_manifests`, `world_asset_manifests`, `player_profiles`, `player_save_versions`, `player_discovered_locations`, `player_game_settings`) are present.

---

## 12. Deployment Steps

```bash
npm run lint
npx tsx --test src/tests/unit/atlas.test.ts src/tests/unit/phase2.test.ts src/tests/unit/phase2_2.test.ts
npm run build
npx wrangler deploy
```

*(Optionally configure `ALLOWED_ORIGINS` in `wrangler.toml` `[vars]` or Cloudflare Dashboard only if serving authenticated API calls from a separate origin.)*

---

## 13. Post-Deployment Testing Procedures

Replace `<DEPLOYED_URL>` with the actual `workers.dev` or custom domain returned by `wrangler deploy`.

### Health & Bindings
```bash
curl -fsS "<DEPLOYED_URL>/api/health" | jq .
# Expect: "d1Bound": true, "r2Bound": true
```

### PMTiles HTTP Byte-Range Verification
```bash
# HEAD metadata
curl -sI "<DEPLOYED_URL>/api/world/pmtiles/v1/scotland/pmtiles/scotland-v1.pmtiles"

# First 127 bytes (PMTiles v3 header -> expect HTTP 206, Accept-Ranges: bytes, Content-Range: bytes 0-126/...)
curl -sI -H "Range: bytes=0-126" \
  "<DEPLOYED_URL>/api/world/pmtiles/v1/scotland/pmtiles/scotland-v1.pmtiles"

# Unsatisfiable range (expect HTTP 416)
curl -sI -H "Range: bytes=999999999999-999999999999" \
  "<DEPLOYED_URL>/api/world/pmtiles/v1/scotland/pmtiles/scotland-v1.pmtiles"

# Unsupported method (expect HTTP 405)
curl -s -o /dev/null -w "%{http_code}\n" -X DELETE \
  "<DEPLOYED_URL>/api/world/pmtiles/v1/scotland/pmtiles/scotland-v1.pmtiles"
```

### Cloud Save / Load / Conflict Verification
```bash
# 1. Create guest session (expect HTTP 201 + token)
TOKEN=$(curl -fsS -X POST "<DEPLOYED_URL>/api/player/session" | jq -r .token)

# 2. Save Slot 1 (expect HTTP 201, version: 1)
SLOT_ID=$(curl -fsS -X POST "<DEPLOYED_URL>/api/player/saves" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"slotNumber":1,"label":"Pre-flight Smoke","regionId":"england","chunkId":"england-london-whitehall","position":{"x":0,"y":0,"z":0}}' \
  | jq -r .slotId)

# 3. Verify list (expect 1 entry)
curl -fsS -H "Authorization: Bearer $TOKEN" "<DEPLOYED_URL>/api/player/saves" | jq .

# 4. Update with stale expectedVersion 0 (expect HTTP 409 Conflict)
curl -s -o /dev/null -w "%{http_code}\n" -X POST "<DEPLOYED_URL>/api/player/saves" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"slotNumber":1,"label":"Stale","regionId":"england","chunkId":"england-london-whitehall","position":{"x":1,"y":0,"z":1},"expectedVersion":0}'

# 5. Clean up test save (expect HTTP 200)
curl -fsS -X DELETE -H "Authorization: Bearer $TOKEN" \
  "<DEPLOYED_URL>/api/player/saves/${SLOT_ID}" | jq .
```

---

## 14. Known Blockers & Honest Caveats

1. **Container Hardware/Tools:** Current environment has 4 GB RAM and lacks `docker`, `osmium`, `tippecanoe`, `pmtiles` CLI, and `wrangler`. Full PBF processing cannot execute here.
2. **Cloudflare Credentials:** No `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, or R2 S3 credentials are configured; `wrangler.toml` holds placeholder `PROVISION_REQUIRED_REPLACE_WITH_D1_ID`.
3. **PMTiles Styled Vector Layers:** `WorldMapPanel.tsx` adds the `pmtiles://` vector source once `manifest.json` is reachable, but styled MapLibre layers referencing `source-layer: "england"` / `"scotland"` should be added and visually verified once real PMTiles exist on R2.
4. **DEM Terrain:** Flat-plane world (`src/geospatial/terrain/demInterface.ts` stub returns `available: false`).
5. **Hardware GPU FPS / Mobile Thermal:** `NOT RUN` (only headless SwiftShader verified in this container).
