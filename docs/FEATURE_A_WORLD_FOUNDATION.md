# Feature A — London Photorealistic World Foundation

This feature branch extends the current Project Atlas rendering engine without replacing the newer Phase F global-illumination, screen-space reflection, motion-blur, volumetric and vehicle-door systems on `main`.

## Added in this pass

- A London-only scene layer positioned from geographic WGS84 anchors and projected into the active floating origin.
- Central Westminster / Whitehall landmarks: Elizabeth Tower, Palace of Westminster, Westminster Abbey, London Eye, Nelson's Column, the National Gallery and Westminster Bridge.
- Additional geographic London landmarks: Buckingham Palace, Tower Bridge and a Vauxhall Cross / SIS Building-inspired headquarters silhouette.
- A Westminster Bridge scene with road deck, side walks, parapets, curved iron ribs, hangers, piers and lanterns.
- Thames water uses a tiled physical normal map with independent slow two-axis UV flow. Its texture is released on London scene disposal; animated passenger boats retain their own movement/bobbing controller.
- Deterministic 128px limestone and brick DataTexture sets for PBR albedo, normal and roughness maps, applied to stone landmark surfaces and the cafe facade. The maps are generated in code and require no remote image request or DOM canvas.
- Thames surface and animated passenger boats.
- A red double-decker bus on a nearby eligible OSM drivable-road polyline.
- Road selection now measures distance to each polyline segment, not only its vertices. This prevents a valid road crossing the target point from being rejected simply because its endpoints are far away.
- Category-specific procedural fallback objects for lamps, trees, benches, bollards, sedans, generic building shells and hotel bedroom furnishings. Imported GLB load errors and fallback provenance are retained in object metadata instead of disappearing silently.
- Interior templates now include an underground concourse for mapped station buildings plus authored safehouse and private members’ lounge layouts, with props and NPC roles; `game:interior` tags can select the fictional templates in a custom world release.
- A dedicated fictional casino-style private lounge can be selected with `game:interior=casino-lounge` (or its documented aliases). It adds an ornate reception, lounge seating, display plinths, pillars, a brass chandelier and warm practical lighting. It is a visual/social venue only; no betting, wagering or gambling mechanics are implemented.
- Underground concourses now render a fully enclosed north wall and a fictional route-map/departures display instead of an exterior feature window; other interior categories retain their feature-window treatment.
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

- Hotel and underground-station interiors now include framed elevator portals with sliding metal door panels, call-button panels and lit floor indicators; the renderer uses separate PBR metal/wood/fabric/stucco material families. Lift doors are now interactive from the standard interact input: within range, both leaves slide open/closed and the illuminated call indicator changes state. Hotel guest suites receive the self-hosted detailed bed set, emissive lamp diffusers, two warm bedside practical lights and a soft ceiling/cove fill; residential bedrooms reuse the bed set. The call panel now has a contextual interaction prompt and paired open/close doors; it is explicitly a single-floor visual interaction, not a simulated multi-floor lift.

Verification coverage added for explicit OSM material mapping, London street signals/signage, weather-driven puddle visibility, and hotel/station elevator fixture placement.


## Self-hosted original architectural asset

- Deterministic Node generators, `scripts/generate-world-assets.mjs`, `scripts/generate-hotel-bedroom-asset.mjs`, `scripts/generate-street-assets.mjs` and `scripts/generate-landmark-assets.mjs`, `scripts/generate-tower-bridge-asset.mjs`, `scripts/generate-london-eye-asset.mjs`, `scripts/generate-buckingham-palace-asset.mjs`, `scripts/generate-vauxhall-headquarters-asset.mjs`, `scripts/generate-westminster-palace-asset.mjs` and `scripts/generate-westminster-abbey-asset.mjs` and `scripts/generate-thames-boat-asset.mjs`, now create twelve same-origin models before development, tests and production builds: the London luxury hotel, Victorian townhouse, modern glass office, retail storefront, Elizabeth Tower, Palace of Westminster, Westminster Abbey, National Gallery, Buckingham Palace, Vauxhall/SIS-inspired headquarters, Tower Bridge, London Eye wheel, Thames passenger boat, bedroom furnishing set, Victorian street lamp and cast-iron/oak park bench.
- The generated exterior GLB is self-contained: a London luxury-hotel scene with separate limestone, smoked-glass, bronze, red-brick and roof-slate mesh groups; embedded albedo, normal and metallic-roughness PNG maps; and source metadata identifying it as an original Project Atlas procedural asset.
- Elizabeth Tower has a dedicated high-detail PBR GLB with a stepped stone plinth and shaft, four clock faces with hands and tick marks, carved string courses, narrow façade windows, upper belfry openings, slate roof tiers and bronze finials. It is mounted at the same geographic anchor as the procedural Big Ben scene and replaces that visual only after a valid local GLB has loaded.
- Tower Bridge has a dedicated long-span PBR GLB with two stone-clad towers, deck and road surface, structural girders, parapets, suspension cables, vertical hangers, upper pedestrian walkways and glazed guards. It is normalized by horizontal span and mounted at the existing bridge midpoint/heading so it retains the mapped Thames crossing alignment.
- The London Eye has a dedicated 116m-diameter PBR wheel assembly GLB with paired structural rims, 32 spoke sets, inner tension ring and 32 glazed passenger capsules. It is mounted inside the existing `london-eye-rotor` group, so the original animated rotor pivot remains responsible for wheel rotation while the support frame and boarding platform remain static.
- Thames passenger boats use a self-hosted PBR GLB with shaped hull, glazed cabin, deck rails, seating, mooring fittings and navigation lamps. Two instances are mounted inside the existing river-traffic groups, preserving the route movement, heading and bobbing animations.
- Buckingham Palace has a dedicated PBR GLB with long Portland-limestone elevations, repeated sash-window bays, pilasters, central balcony and entrance portico, roof pavilions, parapet balustrade and finials; it replaces the matching procedural placeholder only after successful load.
- The Palace of Westminster has a dedicated long-span PBR GLB with dense Gothic Revival window bays, carved stone mullions, string courses, roofline turrets and end towers. It is independently mounted at the existing palace anchor while Elizabeth Tower remains a separate landmark asset.
- Westminster Abbey has a dedicated PBR GLB with a long stone nave, repeated deep-set Gothic window bays, roof pinnacles, twin west towers, upper belfry window openings and carved entrance portal. It is mounted at the existing abbey anchor and has a separate procedural fallback.
- The National Gallery has a dedicated PBR GLB with a broad neoclassical limestone elevation, repeated sash windows, a ten-column portico, triangular pediment, entrance stairs, end pavilions and roofline details; it replaces the existing procedural gallery visual after successful loading.
- The Vauxhall Cross/SIS-inspired headquarters has a dedicated PBR GLB with five stepped architectural tiers, glass curtain-wall bands, structural ledges, ground-level entrance atrium and roofline detail; it is mounted at the existing Vauxhall anchor while the procedural shell remains the load-failure fallback.
- The generated bedroom-set GLB contains a sculpted bed frame, mattress, layered bedding, headboard, pillows, walnut nightstands, brass pulls, bedside lamps, foot bench and rug, using separate walnut, woven fabric, linen, brass and iron PBR materials with embedded texture maps.
- A separate Victorian townhouse GLB uses weathered red-brick elevations, pale stone string courses and lintels, repeated sash windows, projecting bay glazing, a recessed front door, mansard-like slate roof, dormers and chimneys. Compatible rectangular residential OSM building footprints can use this high-detail LOD; other residential buildings keep their own procedural footprint-based facade.
- A modern office GLB provides a curtain-wall exterior with steel mullions, floor bands, recessed glazing, lobby, roof terrace and HVAC screening. It is selected only for compatible mapped office footprints; hotel and residential LODs remain separate asset families.
- A retail storefront GLB provides three glazed display bays, entrance door, recessed sign fascia, projecting awning, pilasters and visible interior display plinths. It is used for compatible retail/commercial footprints while irregular plots keep their OSM-derived procedural facade.
- The exterior GLB is loaded from `/models/london-luxury-hotel.glb` instead of the previous third-party building-model CDN. The bedroom set is loaded from `/models/london-hotel-bedroom-set.glb` instead of the former remote hotel-room model. The high-detail exterior asset is restricted to compatible mapped hotel buildings; ordinary offices, retail buildings and other commercial assets retain their mapped-OSM facade geometry.
- All fifteen generators run automatically in sequence through `predev`, `prebuild` and `pretest`. Unit tests check the GLB 2.0 containers, scene hierarchy, mesh/material counts, embedded textures and PBR texture bindings where present.
- This is still a procedural authored game asset with PBR surface maps, not photogrammetry, a surveyed real hotel replica, or a substitute for the future high-resolution imported building/interior asset library.

- Victorian lamp and park-bench LOD assets also use same-origin original GLBs, replacing their former remote Mint download URLs. The in-engine procedural furniture remains the compatible fallback for lower detail tiers.

- The high-detail road-traffic sedan no longer depends on the third-party Mint CDN. A deterministic generator now produces a same-origin GLB with separate body paint, glass, aluminium, rubber, leather, headlamp and tail-lamp PBR material groups, embedded albedo/normal/metallic-roughness maps, wheel assemblies, window framing and a visible cockpit. The asset is generated before dev, test and production build; CI checks GLB structure, embedded textures and physical dimensions. This is an original authored traffic asset, not a scanned or photogrammetric vehicle.

- Hotel interiors now have a separate authored lobby asset: a veined-marble floor set, walnut reception frontage, brass reveals, service screens, velvet club chairs, marble-topped side tables, smoked-mirror wall panels and an opal-lit chandelier. It is generated as a self-contained same-origin GLB with embedded albedo, normal and metallic-roughness textures, loaded only when the hotel interior is active, and replaces the duplicate procedural reception placeholder. The guest-bedroom model remains a separate asset. This is original authored geometry, not photogrammetry or a verified real hotel floor plan.
- High-detail building replacements are chosen from the records eligible for the current 90m LOD tier, ordered by distance from the active player position with stable OSM-id tie-breaking. The near-field procedural geometry remains canonical.
- The authored Thames ribbon now follows reference crossings from Vauxhall through central London to Tower Bridge instead of ending west of the City. Its centreline is tested against each reference coordinate in the generated mesh.

- Restaurant interiors now mount a separate authored dining set with four table clusters, upholstered chairs, linen surfaces, porcelain service pieces, brass fittings, a banquette and warm pendant lights. It is emitted as a same-origin GLB with embedded PBR albedo, normal and metallic-roughness maps. The imported set replaces only the four generic dining-table placeholders; the restaurant shell, host/counter props and NPCs remain. If the GLB is unavailable, the generic tables remain visible.

- Underground-station interiors now mount an authored concourse set with glazed service desks, contactless-reader screens, platform benches, a schematic route-map board, timetable panels, overhead opal lighting and tactile safety-edge markings. The local GLB embeds PBR maps and replaces only the generic ticket/service desks, benches and map/help props; the interactive elevator, structural pillars, room shell and station NPCs remain intact. The generated layout is an original fictional station dressing set, not a surveyed real station.

- Safehouse rooms now mount a self-contained operations-wall GLB with three dark display panels, abstract case-status graphics, evidence pinboards, warm timber acoustic slats, brass trims, filing cabinets and practical lighting. It replaces only the generic rear storage shelf; the central briefing table and its interactive investigation clues remain in the room. The screen content is environmental set dressing and does not imply a real surveillance or communications system.

- Executive-office interiors now mount a dedicated PBR boardroom and workstation set: a 10-seat walnut conference table, upholstered chairs, two executive workstations with display panels, a storage credenza, a reception return, acoustic wall fins, visitor lounge seats and suspended opal lighting. It is generated as a self-contained same-origin GLB with embedded albedo, normal and metallic-roughness maps. Only duplicate generic office furniture is hidden after successful loading; office NPCs, the room shell and campaign evidence props remain. Interior asset references are now reset whenever a room is rebuilt or exited so a previous building's imported furniture cannot suppress the next room's model.

- Private-lounge and fictional casino-lounge interiors now share an authored PBR private-members salon: polished marble flooring, walnut feature wall, brass inlays, velvet club sofas, marble cocktail tables, a decorative display plinth, floor lamps and an opal chandelier. The set is explicitly decorative architecture only; it adds no gambling or wagering mechanics. NPCs and room exits remain interactive.

- The animated London red double-decker now has an original self-hosted PBR GLB option: two passenger decks, continuous upper/lower glazing, destination display, entry door, stairwell dressing, passenger seating, handrails, four wheel assemblies and embedded red enamel, glass, cream trim, metal, rubber, fabric and lamp maps. The route controller replaces only the bus model root and preserves its road route, position and animation. If the GLB fails to load, the existing procedural bus remains the fallback. This is authored geometry, not a scanned production vehicle.

- Interior elevator doors now use a frame-based paired sliding animation rather than instant position changes. Door progress is clamped and reverses cleanly if a second interaction arrives mid-travel; the existing elevator proximity interaction and one-floor room layout are preserved.

- DEM terrain now adds per-vertex biome shading driven by sampled elevation and local slope: grass transitions toward dry soil at higher elevations and exposed rock on steeper faces. Road and building corridors remain flattened to the established gameplay plane. A dedicated unit suite checks colour variation, relief retention, road flattening, invalid grids and mesh/material ownership.
## National world-data pipeline hardening (2026-12-30)

The national processing scripts now request runtime WorldChunkData JSON output by default. The chunk builder no longer keeps all runtime features in a country-sized in-memory map or silently stops after the first 500 chunk IDs. It spools source records to disk through a bounded LRU file-descriptor pool, then converts each populated cell into the same runtime contract used by the game. Polygon assignment uses the open outer-ring vertex mean used by runtime building ownership; multipolygon building parts are assigned to each owning cell; and road ways are written to every intersected grid cell so local road segments can be retained. The builder also emits typed region manifests with chunk hashes, object keys, API URLs, OSM attribution/licence and source replication timestamps, plus a combined world manifest and upload-key mapping.

Automated tests cover polygon centroid ownership, conversion of two geographically separate building cells with a one-file descriptor budget, and road coverage across three adjacent cells.

**This is a pipeline-code improvement, not proof of nationwide world coverage.** No full England or Scotland PBF run has yet completed, no nationwide PMTiles or runtime chunk release has been published, and the production Worker still cannot access an R2 bucket because the Cloudflare account reports that R2 must first be enabled in the Dashboard. The reviewed source audit also found no nationwide freely redistributable photogrammetry/floor-plan source; original generated PBR GLBs remain authored assets rather than scanned real-world replicas. Feature A therefore remains open until those data, storage, visual-quality and in-browser verification gates are satisfied.