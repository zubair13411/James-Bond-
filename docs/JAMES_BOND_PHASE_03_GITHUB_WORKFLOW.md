# JAMES BOND — Phase 03: Private GitHub Workflow Preparation

**Date**: 2026-12-27  
**Project Display Name**: `JAMES BOND` (internal engineering codename: `atlas-core`)  
**Phase Scope**: Inspection & Workflow Design Only — **zero repositories created, zero pushes performed, zero deployments executed, zero geographic processing started, zero existing source files modified.**  
**Licensing Gate**: `LICENSED_FRANCHISE_RIGHTS_CONFIRMED = false` (`src/shared/constants/brand.ts`)  
**Exclusive Architecture**: Google AI Studio → Private GitHub Repository → GitHub Actions + Docker → Cloudflare (`Workers` + `D1` + `R2` + `Workers Static Assets`). Zero Firebase, Supabase, Appwrite, AWS backend/hosting, Netlify, or Vercel.

---

## 1. Actual GitHub Integration & Connectivity Inspection

Every item below was checked directly inside the `/app/applet` container on `2026-12-27`:

| Check | Measured Result | Evidence |
| --- | --- | --- |
| **`git` CLI** | **Installed** (`git version 2.34.1`) | `/usr/bin/git` |
| **GitHub CLI (`gh`)** | **Not installed** | `command -v gh` → `NOT_FOUND` |
| **Existing `.git` Repository** | **None** | `ls -la .git` → missing; `git rev-parse --is-inside-work-tree` → `not a git repository` |
| **Remotes / Branches / Commits** | **None** | No remotes, branches, or commit history exist inside the sandbox |
| **Local Git Config** | **Empty** | `git config --list --show-origin` returned zero entries |
| **SSH Keys & `gh` Auth Cache** | **None** | `~/.ssh` and `~/.config/gh` do not exist |
| **GitHub Environment Variables** | **All unset** | `GITHUB_TOKEN=UNSET`, `GH_TOKEN=UNSET`, `GIT_ASKPASS=UNSET`, `SSH_AUTH_SOCK=UNSET` |
| **Existing `.github/workflows/`** | **None** | Directory does not exist |
| **Package Lockfiles** | **`bun.lock` only** | `bun.lock` (`75,135` bytes) present; `package-lock.json`, `yarn.lock`, and `pnpm-lock.yaml` absent |
| **Secret Exposure Scan** | **Clean (env var names only)** | Matches for `CLOUDFLARE_API_TOKEN` / `R2_SECRET_ACCESS_KEY` appear only as documented variable names in `scripts/geography/upload-r2.ts` and `docs/*.md`. Zero private keys or `ghp_*` tokens exist on disk. |
| **AI Studio Platform GitHub Sync** | **Available at the Workspace UI Layer** (not inside container shell) | Google AI Studio includes a workspace-level GitHub integration panel to connect and export/sync an applet to a GitHub repository. The sandbox container shell itself has no direct GitHub credentials or `git push`/`pull` session. |

### Bottom Line on Connectivity
- **Inside the container shell**: Direct `git push` / `git pull` is **NOT currently configured or authenticated**.
- **At the Google AI Studio platform level**: Workspace GitHub sync IS supported through the AI Studio GitHub panel once the user explicitly creates/selects a **private** repository and grants OAuth authorization.

---

## 2. Exact Synchronization Method (Zero Manual ZIP)

Two synchronized paths work without downloading or uploading ZIP archives:

1. **Primary Sync — AI Studio Built-In GitHub Integration (Private Repo)**:
   - User creates an empty **Private** GitHub repository (or selects one inside the AI Studio GitHub panel) and confirms authorization.
   - AI Studio commits and pushes the workspace files to the private repository directly from the platform panel—no ZIP export/import.
   - Subsequent development continues in AI Studio, pushing milestone snapshots to the private repo via the GitHub panel.
2. **Secondary / Local Inspection Sync — `git pull` & Branch Workflow (GitHub Actions / Windows Host)**:
   - GitHub Actions checks out the private repo automatically on every push, PR, or manual dispatch.
   - If the user ever runs local Wrangler (`wrangler dev --local`) or Docker Desktop (WSL 2) on a Windows PC, they run `git clone` once and `git pull` thereafter—keeping code strictly synchronized via Git.
   - **Conflict Discipline**: Treat AI Studio's sync branch (e.g., `main` or `aistudio-sync`) as the source of truth for app UI/engine code, and run automated CI edits (if any—e.g., processing status manifests) on dedicated branches (`geo/manifests`, `automation/*`) opened via Pull Request so AI Studio syncs never overwrite CI history.

> **Important Pre-Sync Check (History Preservation)**: Because `/app/applet` currently contains **no `.git` directory**, the first authorized sync establishes the initial commit (`v0.2.3` baseline). No prior Git history exists inside this container to rewrite or lose.

---

## 3. Required User Authorization & Setup Steps

Before any file leaves AI Studio or any workflow runs, the user must confirm and complete:

1. **Target Private Repository Confirmation**:
   - Confirm exact owner/org and repository name (e.g., `<username>/james-bond-atlas`), and explicitly confirm **Visibility = Private**.
   - **Do NOT make the repository public** (both private development status and `LICENSED_FRANCHISE_RIGHTS_CONFIRMED = false` require private visibility).
2. **Authorize AI Studio GitHub Connection**:
   - Grant Google AI Studio access strictly to the chosen private repository (prefer fine-grained repo selection over all-repositories access).
3. **Branch Protection & Secret Gate (GitHub Repo Settings)**:
   - Protect `main` (require passing CI checks before merge).
   - Configure a GitHub **Environment** named `cloudflare-production` with **Required Reviewers** enabled so no production R2 publish, D1 migration, or Worker deploy can execute without explicit manual approval.
4. **Cloudflare Provisioning & Secrets (Phase 04 — Not Authorized Yet)**:
   - Confirm Cloudflare account billing/plan compliance (no billing bypass).
   - Populate encrypted GitHub Actions secrets only when ready to activate Cloudflare publishing (see Section 6).

---

## 4. Proposed Private Repository Structure

All existing directories and files are **preserved exactly where they live today**—only additive folders (`.github/`, optional `config/`/`docs/` additions) are introduced when Phase 03 execution is approved:

```text
<private-repo-root>/
├── .env.example                       # Preserved (placeholders only — zero secrets)
├── .gitignore                         # Preserved + recommended additions (.playwright-cli/, .aistudio/)
├── bun.lock                           # Preserved existing lockfile
├── index.html                         # Preserved
├── metadata.json                      # Preserved
├── package.json                       # Preserved
├── tsconfig.json                      # Preserved
├── vite.config.ts                     # Preserved
├── wrangler.toml                      # Preserved (production Cloudflare config — placeholder D1 ID until provisioned)
├── wrangler.local.toml                # Preserved (local-only Wrangler config)
│
├── .github/                           # [PROPOSED — ADDITIVE]
│   ├── CODEOWNERS                     # Require owner review for workflows, wrangler.toml, migrations
│   ├── pull_request_template.md       # Checklist: no secrets, tests pass, Cloudflare-only, no raw PBFs
│   └── workflows/
│       ├── ci-verify.yml              # TypeScript, unit tests, Vite build, Wrangler dry-run
│       ├── geo-docker-image.yml       # Build & cache ghcr.io/<owner>/atlas-geo (private package)
│       ├── geo-england-region.yml     # Sequential single-county England processor (concurrency: 1)
│       ├── geo-scotland-band.yml      # Sequential single-band Scotland processor (concurrency: 1)
│       ├── geo-validate.yml           # PMTiles header, schema, SHA-256 & border-dedupe validation
│       ├── r2-publish.yml             # Manual/gated R2 artifact upload + manifest publication
│       └── d1-sync-and-deploy.yml     # Manual/gated D1 migrations + chunk metadata sync + Worker deploy
│
├── docker/
│   └── geography/
│       └── Dockerfile                 # Preserved (osmium-tool, gdal-bin, tippecanoe, go-pmtiles, node, tsx)
│
├── migrations/                        # Preserved (D1 SQL schema)
│   ├── 0001_initial_schema.sql
│   └── 0002_world_and_persistence.sql
│
├── processing/                        # Preserved (small discovery manifests only; raw/tmp/chunks gitignored)
│   ├── england/
│   │   └── manifests/
│   │       └── regional_catalogue.json   # 47 England subregions discovered
│   └── scotland/
│       └── manifests/
│           └── source_catalogue.json     # 5 Scotland bbox bands discovered
│
├── public/                            # Preserved (favicon.svg, manifest.webmanifest)
├── scripts/
│   ├── geography/                     # Preserved (14 scripts: catalogue, checkpoint, partitioner, validators, etc.)
│   └── windows/                       # Preserved (4 PowerShell helpers for optional local Docker Desktop runs)
│
├── src/                               # Preserved (React UI, Three.js engine, geospatial, backend client, tests)
│   ├── App.tsx
│   ├── index.css
│   ├── main.tsx
│   ├── assets/images/
│   ├── backend/api/cloudSaveClient.ts
│   ├── game/                          # audio, engine, interiors, npc, state.ts, world
│   ├── geospatial/                    # data/ (8 real OSM districts + 745 settlements), terrain, streaming, transforms
│   ├── shared/                        # constants (brand, missions), types (atlas, worldContract)
│   ├── tests/unit/                    # atlas.test.ts, phase2.test.ts, phase2_2.test.ts, phase2_3.test.ts
│   └── ui/                            # hud, main-menu, panels, world-map
│
├── workers/                           # Preserved (Cloudflare Worker API)
│   └── api/
│       ├── index.ts
│       └── lib/rangeAndAuth.ts
│
└── docs/                              # Preserved (reports, guides, audits + this Phase 03 document)
```

### Recommended `.gitignore` Additions (Before First Commit)
The existing `.gitignore` already protects `.env*`, `node_modules/`, `dist/`, `build/`, `.wrangler/`, `/data/` (while keeping `!src/geospatial/data/**`), `*.osm.pbf`, `*.mbtiles`, `*.pmtiles`, and `processing/*/{tmp,regions,chunks,checkpoints,logs}/`. Before the first commit, add:
- `.playwright-cli/` (prevents committing local browser verification screenshots/logs)
- `.aistudio/` (prevents committing internal workspace artifacts)

---

## 5. GitHub Actions Workflow Architecture

All workflows target **standard GitHub-hosted Linux runners (`ubuntu-latest`)**, use **least-privilege `permissions:`** (`contents: read` by default), **pin third-party actions by commit SHA** (not floating tags), and enforce **strict sequential execution for geographic jobs**.

### A. Continuous Integration (`ci-verify.yml`)
- **Triggers**: `push` to `main`, `pull_request` to `main`, `workflow_dispatch`.
- **Concurrency**: Cancel superseded runs per ref (`cancel-in-progress: true`).
- **Steps**:
  1. Checkout repository (`permissions: contents: read`).
  2. Install dependencies respecting the actual lockfile (use `bun install --frozen-lockfile` since `bun.lock` is the committed lockfile; optionally add `package-lock.json` later if standardizing on `npm ci`).
  3. **TypeScript validation**: `npx tsc --noEmit`.
  4. **Automated unit tests**: `npx tsx --test src/tests/unit/atlas.test.ts src/tests/unit/phase2.test.ts src/tests/unit/phase2_2.test.ts src/tests/unit/phase2_3.test.ts`.
  5. **Cloudflare-only policy check**: Assert `package.json`, `src/`, and `workers/` contain zero Firebase, Supabase, Appwrite, Netlify, or Vercel SDK references.
  6. **Secret hygiene scan**: Run `gitleaks` / pattern check against diff to block accidental commits of tokens or `.env` files.
  7. **Production build**: `npm run build` (`vite build`) and record JS bundle size summary (currently `~6.0 MB` unsplit).
  8. **Wrangler dry-run check**: `npx wrangler deploy --dry-run --outdir /tmp/wrangler-dryrun --config wrangler.local.toml` (verifies Worker bundling without credentials or deployment).
  9. **SQLite migration smoke test**: Load `migrations/0001_initial_schema.sql` + `0002_world_and_persistence.sql` into in-memory SQLite (`22` tables, `9` indexes).

### B. Docker Image Preparation (`geo-docker-image.yml`)
- **Triggers**: `push` affecting `docker/geography/Dockerfile` or `scripts/geography/**`, plus `workflow_dispatch`.
- **Permissions**: `contents: read`, `packages: write`.
- **Output**: Builds `docker/geography/Dockerfile` with Buildx layer caching and pushes a **private** image to `ghcr.io/<owner>/atlas-geo:<git-sha>` (and `:latest`).
- **Why**: Compiling `tippecanoe` from source on every single county job would waste CI minutes; caching a prebuilt private image reduces startup from minutes to seconds.
- **Verification**: Runs smoke version checks (`osmium --version`, `tippecanoe --version`, `pmtiles version`, `node --version`, `sqlite3 --version`) inside the built container.

### C. Sequential England County Processing (`geo-england-region.yml`)
- **Triggers**: **Manual only (`workflow_dispatch`)** with inputs:
  - `region_slug` (single slug from `processing/england/manifests/regional_catalogue.json`, e.g., `rutland` pilot first; **never** default to all 47 at once).
  - `dataset_version` (e.g., `v1`).
  - `force_rerun` (boolean, default `false`).
- **Concurrency & Duplicate Prevention**:
  ```yaml
  concurrency:
    group: geo-processing-global
    cancel-in-progress: false
  ```
  - Sharing the `geo-processing-global` group guarantees **at most ONE geographic job runs at a time** across both England and Scotland.
  - `cancel-in-progress: false` ensures a running region finishes cleanly instead of corrupting a checkpoint.
- **Checkpoints, Resumability & Retries**:
  - Restore checkpoint JSON (`processing/england/checkpoints/<slug>.checkpoint.json`) from **GitHub Actions cache** or private **R2 staging checkpoint prefix** before running (`actions/cache` alone is ephemeral beyond 7 days/10 GB; **R2 staging checkpoints are the durable ledger** once R2 is provisioned).
  - Fetch expected `.md5` from `download.geofabrik.de`; if checkpoint `status === "completed"` and `sourceMd5` matches (and `force_rerun !== true`), **skip immediately** (duplicate prevention).
  - Use bounded retry logic (max `2` attempts with exponential backoff) only for transient network errors (`curl -fSL -C -` supports resumable downloads).
  - Never overwrite a previous validated checkpoint until the new atomic write (`tmp` + `rename`) succeeds.
  - Persist updated checkpoint + logs + validation report as a workflow artifact (and upload to private staging when enabled) **even on failure** (`if: always()`).
- **Pre-Condition Blocker (from Final Audit)**: Before running production county jobs beyond pilot validation, `build-gameplay-chunks.ts` / `process-region-sequential.sh` must be updated to emit runtime `WorldChunkData` JSON (no `500` open-handle cap), `.pmtiles`, and `RegionReleaseManifest` JSON files (currently emits raw `.ndjson` only).

### D. Sequential Scotland Regional Processing (`geo-scotland-band.yml`)
- **Triggers**: **Manual only (`workflow_dispatch`)** with inputs:
  - `band_id` (one of the 5 bands in `processing/scotland/manifests/source_catalogue.json`: `scotland-01-borders` through `scotland-05-north-islands`).
  - `dataset_version` (e.g., `v1`).
  - `force_rerun` (boolean, default `false`).
- **Concurrency**: Shares `group: geo-processing-global`, `cancel-in-progress: false` — never runs concurrently with England jobs or other Scotland bands.
- **Checkpoints & Resumability**: Identical MD5 + atomic checkpoint skip/retry logic using `scotland-latest.osm.pbf` (`332.3 MB`) and `osmium extract --strategy=complete_ways`.
- **Disk Cleanup**: Removes raw `.osm.pbf` and intermediate `GeoJSONSeq` immediately after validation report generation (`process-region-sequential.sh`).

### E. Geographic Validation (`geo-validate.yml`)
- **Triggers**: `workflow_call` (reusable workflow invoked after processing jobs and before publishing) and `workflow_dispatch`.
- **Checks**:
  1. Verify PMTiles v3 binary header (`scripts/geography/validate-pmtiles.ts`) — magic bytes, spec version `3`, zoom range, bounding box, SHA-256 checksum.
  2. Verify `RegionReleaseManifest` / `WorldReleaseManifest` against `src/shared/types/worldContract.ts` validators.
  3. Verify `osmId` deduplication and coverage completeness (`validateCountryCoverage` in `geofabrik-catalogue.ts`) — refuse marking country `COMPLETE` if any of England's `47` regions or Scotland's `5` bands are missing or failed.
  4. Verify zero `.osm.pbf` or temporary files are staged for upload.
  5. Emit signed/checksummed validation summary artifact.

### F. R2 Publishing (`r2-publish.yml`)
- **Triggers**: **Manual only (`workflow_dispatch`)**, bound to protected GitHub Environment `cloudflare-production` (**requires manual reviewer approval**).
- **Concurrency**: `group: r2-publish-${{ inputs.dataset_version }}`, `cancel-in-progress: false`.
- **Security & Upload Policy**:
  - Rejects upload unless `geo-validate.yml` artifact passes for the exact `dataset_version` and SHA-256.
  - Uses immutable versioned object keys (`atlas/world/<version>/...`), proper `Content-Type`, and `Cache-Control` headers (`scripts/geography/upload-r2.ts`).
  - **Duplicate prevention**: Checks existing R2 object ETag / SHA-256 ledger before uploading; skips identical immutable objects.
  - **Multipart / Large-File Handling (Cloudflare-Only)**:
    - Files `< 300 MB`: upload via `npx wrangler r2 object put` (or R2 API).
    - Files `>= 300 MB`: upload via `rclone` configured directly against the **Cloudflare R2 endpoint** (`https://<ACCOUNT_ID>.r2.cloudflarestorage.com`) or R2's S3-compatible multipart API—**never using AWS S3 storage or AWS hosting**.
  - **Manifest Promotion Last**: Updates `atlas/world/manifest.json` (`max-age=60`) **only after** all referenced `.pmtiles` and chunk objects verify successfully (atomic cutover; rollback = re-point manifest to prior `<version>`).
  - **Never** uploads raw `.osm.pbf` files.

### G. D1 Metadata Synchronization & Worker Deploy (`d1-sync-and-deploy.yml`)
- **Triggers**: **Manual only (`workflow_dispatch`)**, bound to protected GitHub Environment `cloudflare-production` (**requires manual reviewer approval**), with explicit boolean input `deploy_worker` (default `false`).
- **Steps**:
  1. Confirm `wrangler.toml` no longer contains placeholder `PROVISION_REQUIRED_REPLACE_WITH_D1_ID` (fail closed if unprovisioned).
  2. Apply additive D1 migrations (`npx wrangler d1 migrations apply project-atlas-db --remote`) only after backup/export snapshot confirmation.
  3. Upsert verified `world_chunk_manifests` and `world_asset_manifests` rows (`release_state`: `READY` → `PUBLISHED`) matching the validated R2 manifest checksums (idempotent `ON CONFLICT` upserts).
  4. **Optional gated step (`deploy_worker == true`)**: Run `npm run build` + `npx wrangler deploy` and smoke-test `GET /api/health` and `GET /api/world/status`.
  - **Billing Compliance**: Workflow never attempts to bypass Cloudflare account plan or billing gates; fails honestly with diagnostic message if resources are unprovisioned.

### Sequential Orchestration Flow

```text
AI Studio Dev ──► Private GitHub Repo (main)
                        │
          ┌─────────────┼─────────────┐
          ▼             ▼             ▼
    ci-verify.yml  geo-docker-    (manual dispatch only)
    (TS, 43 tests,  image.yml     geo-england-region.yml ◄─┐ concurrency:
     build, dry-   (private GHCR) geo-scotland-band.yml  ◄─┘ geo-processing-global (1)
     run, SQLite)                        │
                                         ▼
                                  geo-validate.yml
                                  (PMTiles, manifest, dedupe, SHA-256)
                                         │
                                  [Manual Reviewer Approval:
                                   cloudflare-production env]
                                         │
                          ┌──────────────┴──────────────┐
                          ▼                             ▼
                   r2-publish.yml            d1-sync-and-deploy.yml
                   (versioned R2 +           (migrations, metadata upsert,
                    atomic manifest)          gated Worker deploy)
```

---

## 6. Security Requirements

1. **Private Visibility Mandate**:
   - Repository **must** remain Private.
   - GitHub Container Registry package (`ghcr.io/<owner>/atlas-geo`) **must** remain Private.
   - Workflow artifacts containing processing logs or manifests expire automatically (e.g., `14–30` days).
2. **Zero Hardcoded Secrets**:
   - Never commit `.env`, `.dev.vars`, API keys, passwords, SSH keys, or Cloudflare tokens.
   - Keep `.env.example` placeholder-only.
   - Note: `GEMINI_API_KEY` and `APP_URL` are AI Studio runtime variables (not required for core OSM exploration or Cloudflare Workers); do **not** copy them into GitHub unless an AI feature is explicitly requested.
3. **Encrypted GitHub Actions Secrets (Configured Only When Authorized)**:
   - Store production secrets inside the protected **`cloudflare-production`** GitHub Environment (not global repo secrets):
     - `CLOUDFLARE_API_TOKEN` — Scoped minimally to `Workers Scripts:Edit`, `D1:Edit`, `Workers R2 Storage:Edit` for this specific account/resources (never Global API Key).
     - `CLOUDFLARE_ACCOUNT_ID` — Cloudflare account identifier.
     - `R2_BUCKET_NAME` — Target bucket (e.g., `project-atlas-world`).
     - `R2_ACCESS_KEY_ID` & `R2_SECRET_ACCESS_KEY` — Bucket-scoped R2 API token pair (only if multipart `rclone` / S3-compatible R2 client is used).
   - GitHub's built-in `GITHUB_TOKEN` (with explicit minimal `permissions:`) handles checkout and private GHCR push—no personal access tokens needed.
4. **Supply-Chain & Runner Hardening**:
   - Pin all external GitHub Actions to full 40-char commit SHAs.
   - Default workflow `permissions: contents: read`.
   - Validate all `workflow_dispatch` inputs strictly (regex check on `region_slug`, `band_id`, `dataset_version`) before passing to shell commands—prevent command injection.
   - Keep `download.geofabrik.de` HTTPS allowlist enforced (`geofabrik-catalogue.ts`, `process-region-sequential.sh`).
   - Do **not** run untrusted pull requests from forks on runners with secret access (also mitigated by Private repo visibility).
5. **Cloudflare Governance**:
   - Never bypass Cloudflare billing requirements or account verification.
   - Never auto-deploy on push to `main`; production R2 publishing, D1 migrations, and Worker deploys require manual dispatch + Environment reviewer approval.

---

## 7. Remaining Blockers

| # | Blocker | Severity | Resolution Path |
| --- | --- | --- | --- |
| 1 | **Private GitHub Repo Not Yet Confirmed / Connected** | `BLOCKED` (waiting on user) | User creates/selects private repo and authorizes AI Studio's GitHub panel connection. |
| 2 | **No `.git` History or `.github/workflows/` Present Yet** | `PENDING` (waiting on Phase 03 authorization) | Add `.gitignore` entries (`.playwright-cli/`, `.aistudio/`) and workflow YAML files after user confirms private repo target. |
| 3 | **Sequential Pipeline Schema Gap (Audit Finding)** | `HIGH` | `process-region-sequential.sh` → `build-gameplay-chunks.ts` currently emits raw `.ndjson` (capped at `500` open streams) instead of runtime `WorldChunkData` JSON, `.pmtiles`, and `RegionReleaseManifest` / `WorldReleaseManifest`. Must be resolved before `geo-england-region.yml` / `r2-publish.yml` can publish playable data. |
| 4 | **`bun.lock` vs `npm ci` Alignment** | `LOW` | Decide whether CI installs with `bun install --frozen-lockfile` (matches existing `bun.lock`) or also commits a `package-lock.json` for `npm ci`. |
| 5 | **Cloudflare D1 / R2 Unprovisioned & Secrets Unset** | `BLOCKED` (waiting on user) | `wrangler.toml` holds placeholder `PROVISION_REQUIRED_REPLACE_WITH_D1_ID`; `CLOUDFLARE_*` / `R2_*` are unset. Required before `r2-publish.yml` and `d1-sync-and-deploy.yml` can run. |
| 6 | **R2 Multipart Uploader Dependency** | `MEDIUM` | `scripts/geography/upload-r2.ts` currently plans/prints Wrangler commands and notes multipart uploads are needed for files `>= 300 MB`. Wire `rclone` (Cloudflare R2 endpoint) inside `r2-publish.yml` or add a clean S3-compatible multipart helper for R2. |
| 7 | **Franchise Licensing Gate** | `RELEASE GATE` | `LICENSED_FRANCHISE_RIGHTS_CONFIRMED = false` — repo must remain Private; public release blocked until rights are resolved. |

---

## 8. Immediate Next Step (Awaiting User Approval)

Once you confirm:
1. Your target **private** GitHub repository name (and connect it via the AI Studio GitHub panel),
2. Whether CI should use `bun install --frozen-lockfile` (existing `bun.lock`) or `npm ci`, and
3. Approval to write the `.github/workflows/*.yml` files and add `.playwright-cli/` + `.aistudio/` to `.gitignore`,

we can proceed to implement the workflow files cleanly without deploying, modifying game code, or starting geographic processing.
