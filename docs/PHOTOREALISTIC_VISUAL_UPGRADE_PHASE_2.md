# Photorealistic Visual Upgrade — Phase 2

## Verified code changes

This phase extends the original Phase A PBR and distant-character/vehicle LOD foundation.

### Imported CC0 GLB assets

The default manifest includes optional GLB models attributed to the Mint free 3D library and labelled CC0 1.0:

- Realistic Man — distant exterior NPC visual LOD.
- Realistic Woman — distant exterior NPC visual LOD.
- Realistic Modern Car — distant ambient traffic visual LOD.
- Realistic City Building — distant facade visual LOD for a limited set of geometrically compatible OSM buildings.
- Hotel Room Interior — a static bedroom furnishing replacement in residential procedural interiors.
- Victorian Street Lamp — replaces a limited number of procedural streetlamp instances when the model loads.
- Park Bench — replaces a limited number of procedural bench instances when the model loads.

Asset manifest URLs and provenance are stored in `src/game/assets/assetPipeline.ts`.

All imported models are optional. If a network request, CORS check, or GLTF decode fails, the engine keeps its procedural fallback rather than blocking world startup.

### Level of detail and world integrity

- Close / interactable NPCs retain the existing articulated rigs and dialogue behavior. The imported human meshes are static distant LODs, not animated protagonist or close-NPC replacements.
- The player vehicle and nearby traffic retain the existing vehicle rigs and physics. The imported sedan is a static distant traffic visual.
- Building GLB LOD is limited to a maximum of six compatible office/commercial/retail/hotel buildings per streamed chunk. Candidate footprints must be near-rectangular and fit the selected asset's approximate dimensions and height. OSM footprints, entrances, navigation and collision data remain authoritative.
- Street prop GLBs are limited to up to four placements each for lamps and benches per chunk.
- Residential interiors can replace the procedural bed placeholder with a static hotel-bedroom furnishing model. Other rooms continue using procedural templates.
- Shared GLTF geometry/material resources are tracked to avoid disposing assets still used by visual instances.

### PBR and reflections

- Main facade, asphalt, pavement and architectural PBR texture generation uses the selected texture-quality tier.
- Modern glass facades use `MeshPhysicalMaterial` with clearcoat, reflectivity and environment-map response.
- Wet asphalt and pavement use stronger clearcoat, lower roughness and darker wet tint.
- Scene environment intensity rises with wetness to strengthen the wet-surface response.

## Automated validation

The GitHub Actions workflow `.github/workflows/visual-validation.yml` runs:
1. `bun install --frozen-lockfile`
2. `bun run lint` (`tsc --noEmit`)
3. `bun run build`

Cloudflare Pages preview deployment is configured to build `npm run build` and publish `dist`.

## Explicit limitations — not full photorealism

This phase is not a finished AAA / movie-quality graphics pipeline.

- The protagonist remains the original procedural articulated character. No production-ready rigged hero model, facial rig, hair simulation, cloth simulation, motion capture, facial animation or lip sync is included.
- The imported human, car, lamp, bench, city building and bedroom meshes are static assets; they do not provide complete high-fidelity animated characters or fully authored building interiors.
- The city building model is a single reusable asset, not a varied library of historically accurate London facades.
- Road textures remain generated procedural PBR maps; no scanned British road-surface material collection has been added.
- The current renderer still uses WebGL and its existing environment-map lighting. It is not a path-traced / ray-traced renderer, and no full cinematic post-processing chain, screen-space reflections, volumetric lighting or physically simulated cloth/hair has been added.
- Third-party asset host availability and browser CORS/runtime loading must be confirmed in a real browser. Build success does not prove that each remote GLB downloads in every deployment. Procedural fallbacks remain enabled for this reason.
- Browser-level visual inspection of each LOD transition, asset scale/orientation, and WebGL resource lifecycle remains a release gate.

## Completion standard

Do not mark section A complete until:
- every intended GLB is observed loading in the browser with no CORS/404 failures;
- protagonist and close-range NPC hero assets have proper rigs and animation;
- vehicle assets fit the existing physics/rig architecture;
- varied, high-quality building facade assets cover the target districts;
- indoor furniture and environmental props are visually authored and scaled correctly;
- wet-road reflections, glass and lighting are validated at the supported graphics tiers;
- browser/device performance and visual regressions pass manual QA.
