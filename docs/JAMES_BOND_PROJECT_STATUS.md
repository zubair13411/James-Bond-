# JAMES BOND — Project Status Snapshot (Phase 02.3)

**Updated**: 2026-12-27  
**Display Title**: `JAMES BOND` (`LICENSED_FRANCHISE_RIGHTS_CONFIRMED = false`)  
**Backend Architecture**: Cloudflare-only (`Workers` + `D1` + `R2` + `Workers Static Assets`)  

| Domain | Status | Honest Summary |
| --- | --- | --- |
| Player-facing rebrand | Verified | `JAMES BOND` wordmark, original geometric emblem, HTML title, manifest, all UI panels, zero legacy labels in UI/HTML (`metadata.json` retained per platform rule). |
| Licensing gate | Enforced | `LICENSED_FRANCHISE_RIGHTS_CONFIRMED = false`; notice visible on Main Menu and Credits. |
| 8 bundled OSM districts | Preserved & Playable | England (5): `721` buildings (`307` enterable), `1,689` roads. Scotland (3): `463` buildings (`162` enterable), `756` roads. `260` settlements indexed. |
| Full-country England/Scotland extracts | Not Processed | `0 / 47` England counties and `0 / 5` Scotland bands processed. Catalogue manifests generated; Windows scripts ready. |
| MapLibre PMTiles integration | Wired (Dynamic) | `inspectPmtilesArchive()` + `buildDynamicPmtilesLayers()` inspect real `vector_layers`; falls back honestly to `SAMPLE OSM MODE` when unpublished. |
| Three.js `WorldDataProvider` | Wired & Repaired | Decoupled `Sample` / `Local` / `Cloudflare` providers; fixed Phase 02 `unloadChunk()` `osmId` leak via `ownedOsmIdsByChunk`. |
| World Data Contract & Worker APIs | Verified (Unit + Dry-Run) | Typed `worldContract.ts`, `/api/world/status`, `/api/world/regions`, `/api/world/regions/:regionId/manifest`, `:region` PMTiles alias, local `no-store` caching. |
| Local Cloudflare (`wrangler.local.toml`) | Partial (Container Limit) | `wrangler 4.177.0` dry-run bundle PASSED (`32.11 KiB`); SQLite schema PASSED (`22` tables, `9` indexes); `workerd` runtime hits `SIGILL` in this container — run `--local` on Windows/WSL host. |
| Remote Cloudflare activation | Not Started | `wrangler.toml` remains unprovisioned placeholder; zero `--remote` / `deploy` commands executed. |
| Automated tests & build | Verified | `43 / 43` unit tests PASS; `compile_applet` PASS; `lint_applet` (`tsc --noEmit`) PASS; `CLOUDFLARE_ONLY_OK`. |
| Browser verification (`playwright-cli`) | Verified | Desktop `1440×900`, Landscape `844×390`, Portrait `390×844`; 0 console errors, 0 warnings. |
