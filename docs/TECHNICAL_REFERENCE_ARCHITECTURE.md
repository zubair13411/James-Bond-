# Technical Reference Architecture

## Core Separation of Concerns

| Subsystem | Technology | Responsibility |
| :--- | :--- | :--- |
| Geographic Overview & Vector Map | **MapLibre GL JS** | England & Scotland extent, settlement search, coordinate readout, layer toggles, extruded footprints, bookmarks, deployment picker |
| Playable 3D Open World | **Three.js** | Character controller, 1P/3P camera rig, PBR lighting, extruded OSM buildings, road ribbons, parks/water, rain/fog, NPCs, vehicle, procedural interiors |
| Geospatial Math & Chunking | **TypeScript (`src/geospatial/`)** | Floating-origin WGS84 lat/lon <-> local meter projection, polygon collision, open-street spawn resolver, chunk manifest & streaming index |
| Audio Architecture | **Web Audio API** | Procedural city/rain ambience beds, interior attenuation, footsteps, door transitions, UI cues with independent channel gains |
| Production Hosting & API | **Cloudflare Workers + Static Assets** | Frontend bundle delivery (`dist/`), SPA fallback, `/api/*` routing (`wrangler.toml`, `workers/api/index.ts`) |
| Relational Metadata | **Cloudflare D1** | Players, sessions, save slots, missions, discoveries, NPC relationships/memory, world chunk registry (`migrations/0001_initial_schema.sql`) |
| Large World Assets | **Cloudflare R2** | Object keys for chunk manifests (`world/{region}/{city}/{chunk}/manifest.json`), GLB assets, interiors, audio bundles |

## Explicit Exclusions
- Zero Firebase SDKs, auth, Firestore, Storage, or Hosting.
- Zero Cloud Run, Supabase, AWS, Vercel, or Netlify backend services.
- Heavy Geofabrik PBF processing never runs inside request-handling Cloudflare Workers.
