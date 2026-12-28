# Photorealistic Visual Upgrade — Phase 3

## Scope

This phase improves the four remaining graphics areas on the existing Project Atlas renderer. It is a code-level visual upgrade, not a claim that the game has reached film-rendering quality or that all external assets have passed production browser QA.

## Implemented in this phase

### Original protagonist

- Upgraded the procedural human material response to use physical materials with restrained fabric sheen and skin clearcoat.
- Added a protagonist-only face detail pass: eye whites, irises, pupils, brows, ears, nose, mouth and sideburns.
- Added tailored clothing details: shirt front, tie and knot, lapels, buttons and pocket square.
- Improved shoe layering with separate sole and toe-cap geometry.
- The character remains an original, in-engine procedural character and uses the existing articulated limb pivots. It is not a scanned likeness, a facially animated digital human, or a full skinned production rig.

### Building facades

- Added instanced facade window frames, reflective glazing and projecting stone sills to OSM-derived buildings.
- Window placement follows each building footprint and selects up to four major facade edges, with deterministic dimensions and floor spacing.
- The new meshes participate in the existing detail visibility and distant-building LOD ownership rules.
- Existing region-specific stone, brick, stucco and modern-glass material families, cornices, roofs, storefronts, awnings and rooftop details remain in place.
- The existing single third-party city-building GLB remains a limited distant LOD asset, not a complete varied British architecture library.

### Interior props

- Replaced the single-box furniture representation with modular multi-part assemblies for chairs, tables, desks, counters, reception desks, shelves, sofas, beds, lamps, plants, plinths and pillars.
- Added monitors, keyboards, drawers, shelf books, upholstery cushions, bed linen, display glass, lamp shades and plant foliage.
- Added deterministic ambient floor lamps and plants to suitable interior templates.
- OSM-derived building footprints and the existing fictional/procedural interior disclaimer remain authoritative. These are not verified real-world floor plans.

### Reflections and cinematic post-processing

- Added a supported WebGL EffectComposer chain with restrained Unreal Bloom, vignette, fine film grain and the final output/tone-mapping pass.
- Added a low-frequency dynamic cubemap reflection probe, filtered through PMREM, for wet-weather reflections on physical materials.
- The live probe is intentionally restricted to HIGH/ULTRA graphics presets, exterior scenes and wetness of at least 0.55; it captures locally at 128px and refreshes every five seconds. The static RoomEnvironment remains the fallback.
- Three.js r188 no longer contains the older WebGL SSRPass; this phase therefore does not claim screen-space ray-marched reflections. It uses supported dynamic environment reflections instead.

## Required validation before marking complete

- GitHub TypeScript validation and production build must pass on the proposed branch.
- Cloudflare production deployment must complete from the reviewed merge.
- Open the live game in a real WebGL browser and check the original protagonist from front/side/behind, multiple OSM facade orientations, every interior template, and dry/rain/night transitions.
- Confirm the dynamic reflection probe does not cause sustained frame drops, visible capture stutter, flicker or environment-map leaks on supported GPUs.
- Confirm fallback behavior on software GL and low graphics settings.
- Verify external GLB network/CORS availability independently; procedural systems must remain functional when a third-party asset fails.

## Honest status

Implementation in this phase is code-complete only after CI passes. Visual acceptance and live-browser runtime validation are separate gates. Do not mark Section A or these four areas 100% complete until those gates pass.
