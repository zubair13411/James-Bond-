# Feature A — London Photorealistic World Foundation

This feature branch extends the current Project Atlas rendering engine without replacing the newer Phase F global-illumination, screen-space reflection, motion-blur, volumetric and vehicle-door systems on `main`.

## Added in this pass

- A London-only scene layer positioned from geographic WGS84 anchors and projected into the active floating origin.
- Central Westminster / Whitehall landmarks: Elizabeth Tower, Palace of Westminster, Westminster Abbey, London Eye, Nelson's Column, the National Gallery and Westminster Bridge.
- Additional geographic London landmarks: Buckingham Palace, Tower Bridge and a Vauxhall Cross / SIS Building-inspired headquarters silhouette.
- A Westminster Bridge scene with road deck, side walks, parapets, curved iron ribs, hangers, piers and lanterns.
- Deterministic 128px limestone and brick DataTexture sets for PBR albedo, normal and roughness maps, applied to stone landmark surfaces and the cafe facade. The maps are generated in code and require no remote image request or DOM canvas.
- Thames surface and animated passenger boats.
- A red double-decker bus on a nearby eligible OSM drivable-road polyline.
- Road selection now measures distance to each polyline segment, not only its vertices. This prevents a valid road crossing the target point from being rejected simply because its endpoints are far away.
- Category-specific procedural fallback objects for lamps, trees, benches, bollards, sedans, generic building shells and hotel bedroom furnishings. Imported GLB load errors and fallback provenance are retained in object metadata instead of disappearing silently.
- Interior templates now include an underground concourse for mapped station buildings plus authored safehouse and private members’ lounge layouts, with props and NPC roles; `game:interior` tags can select the fictional templates in a custom world release.
- The shared world material library now includes a tiled PBR fabric-weave set. Interior rooms reuse PBR wood, stone, plaster and fabric families for floors, walls, timber furniture and upholstery; cloned materials keep per-room color/roughness changes isolated while shared textures remain engine-owned.
- Regression tests for fallback geometry, simulated remote asset failure, London landmarks, bridge presence, moving transport, PBR DataTexture presence and enterable interior layout generation.
- Explicit London texture disposal on chunk reload and engine shutdown.

## Architectural constraints

- The London showcase is still a central-London vertical slice, not complete Greater London coverage.
- The architectural landmarks are authored Three.js geometry, not photogrammetry or surveyed scan assets.
- The fallback models are procedural visual stand-ins. They are not presented as scanned, photorealistic or real-world imported models.
- The current asset manifest still attempts its configured remote GLB sources. A network/CORS failure now mounts the authored fallback for supported categories. A verified, redistributable local asset pack is still required for true scan-quality building/interior detail.
- Existing OSM chunks continue to provide mapped buildings, roads, water and parks; full national PBF processing / PMTiles coverage is not added by this London pass.
- The procedural interior system remains the canonical interactive building interior. This pass improves the reusable fallback asset layer but does not claim a full bespoke hotel, casino, underground station or safehouse interior collection.

## Verification gates

The branch must pass:
1. TypeScript `npm run lint`.
2. The complete unit suite `npm test`.
3. Production bundling `npm run build`.
4. A successful Cloudflare Pages preview deployment.
5. Real-browser WebGL checks for landmark alignment, normal/shadow behaviour, visible asset fallbacks, weather/night appearance, scene streaming and disposal/memory stability.

A green build alone is not a 100% visual-completion sign-off. The preview remains separate from the production Worker until the branch is accepted and deployed deliberately.


## Additional world-detail work

- The world material system now honours explicit OpenStreetMap `building:material` tags for brick, Portland limestone, Bath stone, sandstone/granite, concrete, timber, glass, render and stucco, rather than always assigning a random city facade palette. Generic/unknown `stone` remains eligible for the regional fallback palette.

- Major roads now receive deterministic zebra-crossing traffic-signal assemblies, blue-and-white street-name plates rendered from the source road name, bus-stop shelters carrying the served road name, and rain-responsive reflective puddle decals. Puddle opacity is driven by the live weather wetness state and is updated when streamed street chunks are loaded.

- Hotel and underground-station interiors now include framed elevator portals with sliding metal door panels, call-button panels and lit floor indicators; the renderer uses separate PBR metal/wood/fabric/stucco material families.

Verification coverage added for explicit OSM material mapping, London street signals/signage, weather-driven puddle visibility, and hotel/station elevator fixture placement.


## Self-hosted original architectural asset

- A deterministic Node generator, `scripts/generate-world-assets.mjs`, now creates `public/models/london-luxury-hotel.glb` before development, tests and production builds.
- The generated GLB is self-contained: a single London luxury-hotel scene with separate limestone, smoked-glass, bronze, red-brick and roof-slate mesh groups; embedded albedo, normal and metallic-roughness PNG maps; and source metadata identifying it as an original Project Atlas procedural asset.
- The GLB is loaded from the same-origin `/models/london-luxury-hotel.glb` URL instead of the previous third-party building-model CDN. The high-detail asset is restricted to compatible mapped hotel buildings; ordinary offices, retail buildings and other commercial assets retain their mapped-OSM facade geometry.
- The generator is run automatically by `predev`, `prebuild` and `pretest`. A unit test checks the GLB 2.0 container, scene hierarchy, mesh/material count, embedded textures and PBR texture bindings.
- This is still a procedural authored game asset with PBR surface maps, not photogrammetry, a surveyed real hotel replica, or a substitute for the future high-resolution imported building/interior asset library.
