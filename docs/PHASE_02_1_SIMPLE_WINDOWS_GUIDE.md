# JAMES BOND — Simplified Windows Regional Processing Guide (Phase 02.3)

Updated: 2026-12-27  
Infrastructure Policy: **Cloudflare Only** (Workers, Workers Static Assets, D1, R2). Do not add Firebase, Supabase, Appwrite, AWS backend, Google Cloud backend, Vercel, or Netlify.

> **Phase 02.3 Quick-Start Wrappers**: Simplified PowerShell scripts now live in `scripts/windows/` (`check-environment.ps1`, `run-rutland-pilot.ps1`, `resume-england-processing.ps1`, `resume-scotland-processing.ps1`). See [docs/JAMES_BOND_WINDOWS_PROCESSING_GUIDE.md](./JAMES_BOND_WINDOWS_PROCESSING_GUIDE.md) and [docs/JAMES_BOND_LOCAL_CLOUDFLARE_GUIDE.md](./JAMES_BOND_LOCAL_CLOUDFLARE_GUIDE.md) for local Cloudflare testing with zero remote billing.

This guide replaces the single giant England PBF job with **sequential, restartable, one-region-at-a-time** processing using **Docker Desktop + WSL 2** on your Windows PC.

> **Important architectural boundary**
> - **Map Product (Visual MapLibre layer):** Geofabrik Shortbread `.mbtiles` converted to `.pmtiles` via `pmtiles convert` — strictly `maplibre-visual-only`.
> - **Gameplay Product (Canonical OSM records):** Official Geofabrik `.osm.pbf` extracts filtered via `osmium`, exported as RFC 8142 GeoJSONSeq, and indexed into `chunk-<gridX>-<gridY>` records with stable `osmId` deduplication for collision, tags, interiors, and streaming.

---

## 1. Simple Windows Setup Overview

Instead of installing Linux geospatial tools (`osmium`, `tippecanoe`, `go-pmtiles`, `sqlite3`) directly on Windows, everything runs inside a single reproducible Docker container controlled from PowerShell:

1. Install **WSL 2** and **Docker Desktop for Windows**.
2. Build the `atlas-geo` Docker image once.
3. Run a tiny pilot on **Rutland** (`1.9 MB`).
4. Run all **47** England county extracts sequentially (safe to stop and resume at any time).
5. Run **Scotland** in **5** sequential bounding-box bands (`--strategy=complete_ways`).
6. Optionally convert Geofabrik **Shortbread 1.0 `.mbtiles`** files into `.pmtiles` for MapLibre base-map rendering.
7. Validate outputs, provision Cloudflare D1 + R2, upload artifacts, and deploy.

---

## 2. Official Docker Desktop Download

Download Docker Desktop for Windows exclusively from the official Docker site:

- https://www.docker.com/products/docker-desktop/

During installation, keep **Use WSL 2 instead of Hyper-V** checked.

---

## 3. WSL 2 Requirements

Open **PowerShell as Administrator** once:

```powershell
# Install or update WSL 2
wsl --install
wsl --update
wsl --set-default-version 2
```

Reboot if Windows prompts you to. After rebooting, confirm WSL 2 is active:

```powershell
wsl --status
wsl -l -v
```

### Optional: Limit WSL 2 Memory (`.wslconfig`)

To keep Windows responsive during larger county extracts (or Shortbread conversion), create `%UserProfile%\.wslconfig` with a conservative ceiling matched to your PC's RAM (adjust `memory=` as needed — for example, `6GB` on an 8 GB PC or `12GB` on a 16 GB PC):

```ini
[wsl2]
memory=6GB
processors=4
swap=4GB
```

Apply changes with `wsl --shutdown`, then restart Docker Desktop.

---

## 4. PowerShell Prerequisite Checks

Open a regular **PowerShell** window in the Project Atlas repository root and run:

```powershell
# 1. Confirm WSL 2 and Docker Engine are running
wsl --status
docker --version
docker info --format "{{.ServerVersion}} | Mem: {{.MemTotal}} bytes | CPUs: {{.NCPU}}"

# 2. Confirm Node.js is available for catalogue/validation helpers
node --version

# 3. Check free disk space on the current drive (at least 10 GB for regional runs, 40 GB recommended for full UK + Shortbread)
Get-PSDrive -PSProvider FileSystem | Select-Object Name, @{N='FreeGB';E={[math]::Round($_.Free/1GB,1)}}
```

Do not start processing until `docker info` succeeds cleanly.

---

## 5. Build the Docker Processing Image

Run from the repository root so `docker/geography/Dockerfile` copies all Phase 02.1 and 02.2 scripts into `/pipeline`:

```powershell
docker build -t atlas-geo -f docker/geography/Dockerfile .
```

The image bundles `osmium-tool`, `tippecanoe`, `go-pmtiles`, `sqlite3`, `time`, Node.js, `tsx`, and the Project Atlas scripts under `/pipeline`.

---

## 6. One-Region Pilot (Rutland — Smallest Extract)

First, confirm your local dynamic catalogue exists (`47` England regions, generated from `https://download.geofabrik.de/europe/united-kingdom/england.html`):

```powershell
# Optional: refresh live Geofabrik catalogues before running
npx tsx scripts/geography/geofabrik-catalogue.ts --write
```

Run the single smallest English county (`rutland`, ~`1.9 MB`):

```powershell
.\scripts\geography\run-england-batch.ps1 -Region "rutland"
```

What this does:
- Downloads `rutland-latest.osm.pbf` and its `.md5` directly from `https://download.geofabrik.de`.
- Verifies host/cgroup RAM (`-MinRamMb 2048`) and free disk (`-MinDiskGb 10`).
- Verifies MD5 checksum before processing.
- Filters OSM categories, exports streaming RFC 8142 GeoJSONSeq, generates `chunk_index.jsonl`, `validation_report.json`, and `chunks/*.ndjson`.
- Records measured peak RSS memory (`peakMemoryMb`) via `/usr/bin/time -v`.
- Deletes temporary `.pbf` and `.geojsonseq` files after validation passes.
- Writes an atomic checkpoint under `data\out\processing\england\checkpoints\rutland.checkpoint.json`.

**Inspect the pilot's measured `peakMemoryMb` before launching `-All`.**

---

## 7. Full England Region-by-Region Batch

Once the Rutland pilot passes, run all **47** sub-regions sequentially (`concurrency = 1`):

```powershell
.\scripts\geography\run-england-batch.ps1 -All
```

Optional tuning flags (matching `scripts/geography/run-england-batch.ps1`):

| Flag | Default | Purpose |
| --- | --- | --- |
| `-Region <slug>` | *(empty)* | Process a single slug from `regional_catalogue.json` |
| `-All` | `$false` | Process all 47 regions sequentially |
| `-Version <v>` | `"v1"` | Dataset version label |
| `-OutDir <path>` | `"$PWD\data\out"` | Host output folder mounted to `/data/out` |
| `-MinRamMb <int>` | `2048` | Minimum effective RAM (bounded by Docker cgroup limit) |
| `-MinDiskGb <int>` | `10` | Minimum free disk space |
| `-ForceRerun` | `$false` | Re-process even if checkpoint matches MD5 |

*Note:* Regional sub-extracts follow Geofabrik's county-style cuts. Overlapping border ways/buildings must be deduplicated by stable `osmId` during assembly, and country coverage must **not** be marked `COMPLETE` until all 47 regions finish without failures or gaps.

---

## 8. Scotland Sequential Bounding-Box Processing

Scotland's authoritative PBF (`scotland-latest.osm.pbf`, ~`317 MiB`) is processed in **5** sequential bounding-box bands using `--strategy=complete_ways` so border-crossing roads and buildings stay intact:

1. Download and verify `scotland-latest.osm.pbf`:

```powershell
New-Item -ItemType Directory -Force -Path .\data\in, .\data\out | Out-Null
curl.exe -fSL -C - https://download.geofabrik.de/europe/united-kingdom/scotland/scotland-latest.osm.pbf -o .\data\in\scotland-latest.osm.pbf
curl.exe -fsSL https://download.geofabrik.de/europe/united-kingdom/scotland/scotland-latest.osm.pbf.md5 -o .\data\in\scotland-latest.osm.pbf.md5
Get-FileHash .\data\in\scotland-latest.osm.pbf -Algorithm MD5
Get-Content .\data\in\scotland-latest.osm.pbf.md5
```

2. Run each band sequentially (`processing/scotland/manifests/source_catalogue.json` is the source of truth):

```powershell
$inDir = (Resolve-Path .\data\in).Path
$outDir = (Resolve-Path .\data\out).Path

$bands = @(
  @{ id = "scotland-01-borders";          bbox = "-5.50,54.60,-1.80,55.80" },
  @{ id = "scotland-02-central-belt";     bbox = "-5.50,55.75,-2.10,56.35" },
  @{ id = "scotland-03-tayside-aberdeen"; bbox = "-4.20,56.30,-1.40,57.80" },
  @{ id = "scotland-04-highlands-west";   bbox = "-8.70,55.50,-4.15,57.80" },
  @{ id = "scotland-05-north-islands";    bbox = "-8.70,57.40,-0.65,60.95" }
)

foreach ($b in $bands) {
  docker run --rm `
    --entrypoint /pipeline/process-region-sequential.sh `
    -v "${inDir}:/data/in:ro" `
    -v "${outDir}:/data/out" `
    atlas-geo scotland-bbox $b.id $b.bbox /data/in/scotland-latest.osm.pbf /data/out/processing v1
  if ($LASTEXITCODE -ne 0) { throw "Scotland band $($b.id) failed (exit $LASTEXITCODE)" }
}
```

---

## 9. Shortbread Vector Tiles (Visual Map Layer Only)

Geofabrik publishes **experimental** Shortbread 1.0 `.mbtiles` archives (no prebuilt `.pmtiles`, and **no `.md5` checksum files**):

| Region | Official URL | Observed Size (2026-12-27) | Last Modified | Container HEAD Check |
| --- | --- | --- | --- | --- |
| England | `https://download.geofabrik.de/europe/united-kingdom/england/england-shortbread-1.0.mbtiles` | `1.4 GB` (HTML catalogue) | `2026-12-27T03:51:53+00:00` | `403 Forbidden` from AI Studio container (download via browser/curl on your PC) |
| Scotland | `https://download.geofabrik.de/europe/united-kingdom/scotland/scotland-shortbread-1.0.mbtiles` | `429 MB` (`449,888,256` bytes) | `2026-12-27T04:09:18+00:00` | `200 OK` |

After downloading either `.mbtiles` file to `.\data\in\`, inspect and convert it inside Docker:

```powershell
$inDir = (Resolve-Path .\data\in).Path
$outDir = (Resolve-Path .\data\out).Path

# Scotland Shortbread -> PMTiles v3 (visual MapLibre layer ONLY)
docker run --rm `
  --entrypoint /pipeline/process-region-sequential.sh `
  -v "${inDir}:/data/in:ro" `
  -v "${outDir}:/data/out" `
  atlas-geo shortbread-convert /data/in/scotland-shortbread-1.0.mbtiles /data/out/scotland/pmtiles/scotland-v1.pmtiles

# England Shortbread -> PMTiles v3 (visual MapLibre layer ONLY)
docker run --rm `
  --entrypoint /pipeline/process-region-sequential.sh `
  -v "${inDir}:/data/in:ro" `
  -v "${outDir}:/data/out" `
  atlas-geo shortbread-convert /data/in/england-shortbread-1.0.mbtiles /data/out/england/pmtiles/england-v1.pmtiles
```

The runner automatically calls `shortbread-helper.ts` to verify SQLite3 MBTiles magic bytes before running `pmtiles convert`, `pmtiles verify`, `validate-pmtiles.ts`, and `sha256sum`.

---

## 10. Output Verification

Inspect generated artifacts under `.\data\out\`:

```powershell
# Inspect England checkpoints & measured peak RAM
Get-ChildItem .\data\out\processing\england\checkpoints\*.checkpoint.json |
  ForEach-Object { Get-Content $_ -Raw | ConvertFrom-Json } |
  Select-Object jobId, status, chunkCount, peakMemoryMb, @{N='total';E={$_.featureCounts.total}} |
  Format-Table -AutoSize

# Inspect a region's validation report
Get-Content .\data\out\processing\england\regions\rutland\manifests\validation_report.json

# Verify any converted PMTiles v3 archive header
npx tsx scripts/geography/validate-pmtiles.ts .\data\out\scotland\pmtiles\scotland-v1.pmtiles
```

Expected per-region files:
- `data\out\processing\england\regions\<slug>\manifests\validation_report.json`
- `data\out\processing\england\regions\<slug>\manifests\chunk_index.jsonl`
- `data\out\processing\england\regions\<slug>\chunks\chunk-<gridX>-<gridY>.ndjson` (up to `MAX_CHUNKS=500`)
- `data\out\processing\england\checkpoints\<slug>.checkpoint.json`
- `data\out\processing\england\logs\<slug>.log`

---

## 11. Resume & Recovery Instructions

The workflow is safe to stop with `Ctrl+C` or recover after a reboot:

- **Resume England batch:** Simply re-run `.\scripts\geography\run-england-batch.ps1 -All`. Any region with checkpoint `status: "completed"` and matching remote MD5 is skipped automatically.
- **Retry one failed region:** Run `.\scripts\geography\run-england-batch.ps1 -Region "<slug>"`.
- **Force rebuild of a completed region:** Run `.\scripts\geography\run-england-batch.ps1 -Region "<slug>" -ForceRerun`.
- **Lower RAM or disk gate temporarily:** Do not bypass below real system limits; if Docker reports a tight cgroup limit, raise memory in `.wslconfig` first and restart Docker Desktop.

---

## 12. Cloudflare Provisioning, R2 Upload & Deploy

Project Atlas uses **Cloudflare only**. Never upload raw `.osm.pbf` files to R2.

```powershell
# 1. Authenticate Wrangler
npx wrangler login

# 2. Provision D1 database & replace PROVISION_REQUIRED_REPLACE_WITH_D1_ID in wrangler.toml
npx wrangler d1 create project-atlas-db
npx wrangler d1 migrations apply project-atlas-db --remote

# 3. Provision R2 bucket (matches wrangler.toml)
npx wrangler r2 bucket create project-atlas-world

# 4. Plan uploads (dry-run; verifies zero .osm.pbf files)
npx tsx scripts/geography/upload-r2.ts --dir .\data\out --version v1 --dry-run

# 5. Small files (< 300 MB) — emit Wrangler put commands
npx tsx scripts/geography/upload-r2.ts --dir .\data\out --version v1 --emit-wrangler-commands

# 6. Large PMTiles archives (>= 300 MB) — upload via R2 S3-compatible multipart API
#    Endpoint: https://<CLOUDFLARE_ACCOUNT_ID>.r2.cloudflarestorage.com
#    Target keys:
#      atlas/world/v1/england/pmtiles/england-v1.pmtiles   (Content-Type: application/vnd.pmtiles)
#      atlas/world/v1/scotland/pmtiles/scotland-v1.pmtiles (Content-Type: application/vnd.pmtiles)
#      atlas/world/manifest.json                           (Cache-Control: public, max-age=60)

# 7. Build & deploy Worker + Static Assets
npm run lint
npm run build
npx wrangler deploy
```

See [docs/PHASE_02_1_EXECUTION_GUIDE.md](./PHASE_02_1_EXECUTION_GUIDE.md) Section 13 for exact post-deployment `curl` checks (`/api/health`, HTTP `206` byte-range, `416`, `405`, guest session, and `409 Conflict`).

---

## 13. Known Limitations

- **Peak RAM unbenchmarked:** No England or Scotland extract has been processed yet in this AI Studio container (`docker`, `osmium`, `tippecanoe`, `pmtiles` CLI absent; 4 GB RAM). Measure actual `peakMemoryMb` on the Rutland pilot first.
- **Shortbread caveats:** Both England and Scotland Shortbread archives are marked `experimental` by Geofabrik and lack `.md5` files. England's direct `HEAD` request returned `403 Forbidden` from this container.
- **Shortbread vs. gameplay data:** Shortbread tiles only serve MapLibre visuals. Attach matching vector layers referencing the Shortbread layer schema in `WorldMapPanel.tsx` after live PMTiles are uploaded and verified.
- **Regional chunk cap:** `process-region-sequential.sh` defaults to `MAX_CHUNKS=500` emitted `.ndjson` files per region (while indexing all cells in `chunk_index.jsonl`). Raise `MAX_CHUNKS` only when intentionally materializing dense urban chunk files.
- **Flat terrain / DEM:** `src/geospatial/terrain/demInterface.ts` remains a stub returning `available: false`.
- **Full-country 3D adapter:** Live streaming of remote `ndjson` gameplay chunks from `/api/world/chunks/:key` into `AtlasEngine.loadAdjacentChunk()` is scheduled after regional artifacts are produced and uploaded.
- **Cloudflare bindings:** `wrangler.toml` holds placeholder `PROVISION_REQUIRED_REPLACE_WITH_D1_ID` until you run `npx wrangler d1 create`.
