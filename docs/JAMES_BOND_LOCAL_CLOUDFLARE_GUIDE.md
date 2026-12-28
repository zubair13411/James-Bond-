# JAMES BOND — Local Cloudflare Guide (Zero Remote Billing)

**Architecture**: Cloudflare-only (`Workers` + `D1` + `R2` + `Workers Static Assets`).  
**Prohibited**: Firebase, Supabase, Appwrite, AWS application services, or any alternative backend.  
**Local Config**: `wrangler.local.toml` (`ENVIRONMENT = "local"`, `name = "james-bond-local"`).  
**Safety Guarantee**: Never pass `--remote`, never run `wrangler deploy` without `--dry-run`, and never attach a payment method for local development.

## Local Bindings (`wrangler.local.toml`)
| Binding | Local Resource | Notes |
| --- | --- | --- |
| `ATLAS_DB` | `james-bond-local-db` | `database_id = "00000000-0000-4000-8000-000000000001"` (**LOCAL ONLY — NOT A REMOTE CLOUDFLARE RESOURCE**) |
| `ATLAS_WORLD_BUCKET` | `james-bond-local-world` | Local Miniflare R2 storage under `.wrangler/state/` (gitignored) |
| `ASSETS` | `dist/` | Static Vite production build with `run_worker_first = ["/api/*"]` |

Production `wrangler.toml` remains untouched with placeholder `PROVISION_REQUIRED_REPLACE_WITH_D1_ID`.

## Exact Local Commands (Run on Your Windows / WSL x64 Host)
```powershell
# 1. Build frontend assets
npm run build

# 2. Bundle-check Worker config without deploying
npx --yes wrangler deploy --dry-run --config wrangler.local.toml

# 3. Apply D1 migrations locally
npx --yes wrangler d1 migrations apply james-bond-local-db --local --config wrangler.local.toml

# 4. Verify tables & indexes
npx --yes wrangler d1 execute james-bond-local-db --local --config wrangler.local.toml --command "SELECT type, name FROM sqlite_master WHERE type IN ('table','index') AND name NOT LIKE 'sqlite_%' ORDER BY type, name;"

# 5. Re-run migrations to confirm zero duplicate application
npx --yes wrangler d1 migrations apply james-bond-local-db --local --config wrangler.local.toml

# 6. Upload a small test manifest or pilot PMTiles archive to local R2
npx --yes wrangler r2 object put james-bond-local-world/atlas/world/manifest.json --file=path\to\manifest.json --content-type=application/json --local --config wrangler.local.toml

# 7. Read back from local R2 to verify persistence
npx --yes wrangler r2 object get james-bond-local-world/atlas/world/manifest.json --file=path\to\readback.json --local --config wrangler.local.toml

# 8. Start local Cloudflare Worker dev server (no remote account required)
npx --yes wrangler dev --local --config wrangler.local.toml
```

## Phase 02.3 Container Verification Results
- `npx --yes wrangler --version`: **`4.177.0`**
- `npx --yes wrangler deploy --dry-run --config wrangler.local.toml`: **PASSED** (`32.11 KiB / gzip: 7.70 KiB`, 6 bindings validated, 10 static files read from `dist/`).
- `migrations/0001_initial_schema.sql` + `0002_world_and_persistence.sql`: **PASSED** via direct Python `sqlite3` (`PRAGMA foreign_keys = ON`, **22 tables**, **9 indexes**, insert/join/delete round-trip verified).
- `wrangler d1 migrations apply --local` and `wrangler r2 object put --local`: **BLOCKED IN THIS CONTAINER** (`workerd` crashed with `signal #4: Illegal instruction` inside the sandboxed container). Run steps 3–8 on your Windows/WSL host to complete full local Miniflare execution.
- Worker HTTP routes (`/api/health`, `/api/world/status`, `/api/world/regions`, `/api/world/regions/:regionId/manifest`, `/api/world/pmtiles/:region`, byte-range `206/416/HEAD/405/404`, guest sessions, optimistic-concurrency `409` saves): **PASSED** in-process via `src/tests/unit/phase2.test.ts` and `phase2_3.test.ts` (`43 / 43` total passing).

## Data Modes Shown in the UI
- `LOCAL CACHE MODE`: browser `localStorage` saves when Worker/D1 is unreachable.
- `LOCAL CLOUDFLARE MODE`: local Wrangler Worker + local D1 (`ENVIRONMENT = "local"`).
- `REMOTE CLOUDFLARE MODE`: live remote Cloudflare Workers + D1 (not yet activated).
- `SAMPLE OSM MODE`: 8 bundled Overpass OSM districts.
- `LOCAL FULL-DATA MODE`: local Wrangler Worker serving processed local R2 manifests/chunks/PMTiles.
- `PUBLISHED WORLD DATA`: live remote Cloudflare R2 world manifest/PMTiles.
