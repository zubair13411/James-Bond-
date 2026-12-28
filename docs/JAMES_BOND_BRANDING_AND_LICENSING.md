# JAMES BOND — Branding & Licensing Notice

**Display Title**: `JAMES BOND`  
**Internal Engineering Codename**: `atlas-core` (legacy engineering identifiers such as `AtlasEngine`, `ATLAS_DB`, `ATLAS_WORLD_BUCKET`, and `project-atlas-api` are preserved to avoid unnecessary refactoring risk)  
**Source of Truth**: `src/shared/constants/brand.ts`  
**Licensing Gate**: `LICENSED_FRANCHISE_RIGHTS_CONFIRMED = false`

## What Was Rebranded in Phase 02.3
- HTML `<title>`, OpenGraph meta tags, theme color, favicon (`/public/favicon.svg`), and web app manifest (`/public/manifest.webmanifest`).
- Main Menu wordmark (`JAMES` / `BOND` editorial serif lockup) and original geometric `"JB"` emblem — zero copyrighted gun-barrel graphics, 007 logos, film stills, or franchise insignia.
- Pause HUD header, World Map header, Mission Inbox, Journal, Player Profile, Settings, Accessibility, and Credits panels.
- Fictional desk copy updated from `"Atlas Cartography"` to `"Field Survey Desk"` (`src/shared/constants/missions.ts`).
- Automated unit test in `src/tests/unit/phase2_3.test.ts` scans `index.html`, `public/manifest.webmanifest`, and `src/ui/**` to prevent regressions to `"Project Atlas"` or `"World Atlas"`.

## Platform Exception (Honest Disclosure)
- `/metadata.json` retains `"name": "Project Atlas"` because the hosting platform forbids renaming `metadata.json` after initial creation. All player-facing browser titles, manifests, and UI screens display **JAMES BOND**.

## Licensing Restrictions (`LICENSED_FRANCHISE_RIGHTS_CONFIRMED = false`)
This repository is a **private development prototype** using original placeholder missions, original procedural interiors, and OpenStreetMap geographic data (`© OpenStreetMap contributors`, ODbL 1.0).

Until formal legal authorization is obtained and `LICENSED_FRANCHISE_RIGHTS_CONFIRMED` is deliberately changed to `true`:
- Do **not** add official film plots, copyrighted dialogue, logos, gun-barrel intros, themes/scores, or actor likenesses.
- Keep the prototype notice visible on the Main Menu and Credits screen.
- Public commercial distribution under the JAMES BOND mark is **blocked** by this gate.
