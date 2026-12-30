# JAMES BOND — Windows Processing Guide (16 GB RAM / ~70 GB Disk)

This guide runs England and Scotland geographic processing **incrementally** on your Windows PC using Docker Desktop + WSL 2, avoiding single massive country-wide imports that exceed 16 GB RAM.

## 1. Included Helper Scripts (`scripts/windows/`)
| Script | Purpose |
| --- | --- |
| `scripts/windows/check-environment.ps1` | Checks RAM, free disk on `C:`, Docker Desktop, WSL 2, Node.js, and repo readiness. |
| `scripts/windows/run-rutland-pilot.ps1` | Processes the smallest England county extract (`rutland`, ~1.9 MB) end-to-end as a safe pilot. |
| `scripts/windows/resume-england-processing.ps1` | Resumes England sub-regions sequentially (47 counties in `regional_catalogue.json`) using checkpoints. |
| `scripts/windows/resume-scotland-processing.ps1` | Resumes Scotland bounding-box bands sequentially (5 bands in `source_catalogue.json`). |

> **Honest Status**: None of these PowerShell scripts have been executed on your Windows PC from this AI Studio Linux container. Run `check-environment.ps1` first.

## 2. Recommended Execution Order
1. Verify WSL 2 + Docker Desktop are running (allocate **8–10 GB** RAM to WSL in `%UserProfile%\.wslconfig` so Windows keeps headroom).
2. From PowerShell in the project folder:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\scripts\windows\check-environment.ps1
   ```
3. Run the **Rutland pilot** (~1.9 MB PBF) first to verify `osmium`, `tippecanoe`, `pmtiles`, checkpoints, and chunk outputs:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\scripts\windows\run-rutland-pilot.ps1
   ```
4. Inspect generated manifests, checksums, and `.pmtiles` under `processing/england/` (gitignored — large binaries are never committed).
5. Resume larger England batches safely (stop/restart any time; checkpoints skip finished counties):
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\scripts\windows\resume-england-processing.ps1
   ```
6. Run Scotland bbox bands sequentially:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\scripts\windows\resume-scotland-processing.ps1
   ```
7. Serve processed outputs locally via `wrangler.local.toml` (see `docs/JAMES_BOND_LOCAL_CLOUDFLARE_GUIDE.md`) — zero remote billing required.

## 3. Disk Space & Safety Rules
- Keep at least **15–20 GB** free on `C:` while processing. Clean temporary `.osm.pbf` / `.geojsonseq` intermediates under `processing/*/tmp/` after each region validates cleanly.
- Raw PBFs, MBTiles, PMTiles, `.wrangler/`, chunks, checkpoints, and logs are excluded via `.gitignore`.
- Geofabrik Shortbread archives (`england` ~1.4 GB, `scotland` ~429 MB) are **visual-only for MapLibre** — gameplay geometry chunks must come from the streaming OSM PBF pipeline.
- **Current Processed Coverage**: `0 / 47` England extracts, `0 / 5` Scotland bands.

## 4. R2-Free Static Chunk Release (after country processing is verified)

When both complete country-level outputs exist in the consolidated layout:

```powershell
npm run world:stage-static -- --input ./data/out --out ./public/_world-data
npm run lint
npm test
npm run build
```

The staging tool requires both `data/out/england/manifests/region_manifest.json` and `data/out/scotland/manifests/region_manifest.json`, with `coverageComplete: true`. It verifies every runtime chunk's SHA-256 and size, enforces an 18,000-file world-data budget (leaving room for the application assets), and writes the release manifest plus region manifests and JSON chunks under `public/_world-data`. Vite then copies those files into `dist` for the Worker Static Assets binding.

**Important:** the current `resume-england-processing.ps1` and `resume-scotland-processing.ps1` jobs write independent per-county / per-bounding-box outputs under `data/out/processing/...`. They are not yet aggregated into the consolidated country release layout, and their individual manifests do not prove full-country boundary coverage. Do not point `world:stage-static` at those partial folders or change their coverage flags manually. The full-country release remains blocked until a verified aggregation / coverage step is in place.

This static route contains JSON gameplay chunks only. PMTiles archives are intentionally omitted because the static asset binding does not provide HTTP byte-range responses; a separate range-capable storage path is still needed for a complete MapLibre vector-tile archive.
