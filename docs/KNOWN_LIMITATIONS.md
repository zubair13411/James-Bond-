# JAMES BOND — Known Limitations (Phase 02.3)

Updated: 2026-12-27

1. **Nationwide Coverage**: Eight real OpenStreetMap districts are currently bundled for live 3D gameplay (5 England: `721` buildings / `307` enterable / `1,689` roads; 3 Scotland: `463` buildings / `162` enterable / `756` roads, raw totals before overlap deduplication) plus `260` indexed UK settlements. Full England (`47` county extracts) and Scotland (`5` bbox bands) are catalogued but **not yet processed (`0/47`, `0/5`)**.
2. **Container `workerd` Limit**: `wrangler 4.177.0` dry-run bundling (`wrangler deploy --dry-run --config wrangler.local.toml`) passes, and both D1 SQL migrations execute cleanly under Python `sqlite3` (`22` tables, `9` indexes), but `wrangler d1/r2 --local` crashes with `workerd` `signal #4: Illegal instruction` inside this sandboxed Linux container. Local Miniflare execution must be run on the user's Windows/WSL x64 host.
3. **Remote Cloudflare Provisioning**: Production `wrangler.toml` retains placeholder `PROVISION_REQUIRED_REPLACE_WITH_D1_ID`. Zero `--remote` or `wrangler deploy` commands have been run; remote D1/R2 remain unactivated.
4. **Windows Host Processing**: PowerShell scripts under `scripts/windows/` have not been executed on the user's Windows PC (16 GB RAM, ~70 GB free C: drive, WSL/Docker setup pending).
5. **Licensing Gate**: `LICENSED_FRANCHISE_RIGHTS_CONFIRMED = false` in `src/shared/constants/brand.ts`. This is a private development prototype with original placeholder missions and geometric emblem; public commercial release under the JAMES BOND title requires formal legal authorization. Also note `/metadata.json` retains `"name": "Project Atlas"` per platform never-rename rules.
6. **Terrain Elevation**: Ground plane is currently flat with distant ridge silhouettes. `src/geospatial/terrain/demInterface.ts` remains an honest stub returning `available: false`.
7. **Procedural Exteriors & Interiors**: Building footprints and road networks are real OpenStreetMap geometry, while façades use procedural textures and interiors use category-based fictional layouts (labelled in-game).
8. **Voice Acting, Traffic & Benchmarks**: No recorded voice acting, multi-vehicle traffic AI, or physical GPU / mobile thermal FPS benchmarks have been run yet (only headless SwiftShader verification).
