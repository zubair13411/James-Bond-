# Photorealistic Visual Upgrade — Phase A

## Scope

This change introduces a first visual-quality layer while preserving the current Three.js engine, procedural fallback models, existing movement, near-field NPC animation, vehicle physics, and Cloudflare deployment architecture.

## PBR material resolution

The world material library now selects texture generation resolution from the graphics settings:

| Texture setting | Main facade / road maps | Detail maps |
| --- | ---: | ---: |
| Low | 256 px | 128 px |
| Medium | 384 px | 192 px |
| High | 512 px | 256 px |
| Ultra + High textures | 1024 px | 512 px |

The library continues generating albedo, normal, roughness, and emissive texture maps for architectural materials, roads, pavement, vegetation, roofs, and interiors. Actual visual quality remains dependent on the procedural source detail and the user's GPU.

## CC0 GLB assets

The asset manifest now includes optional GLB assets from the Mint free 3D library:

- Realistic Man: https://mint.gg/free-3d-models/realistic-man
- Realistic Woman: https://mint.gg/free-3d-models/realistic-woman
- Realistic Modern Car: https://mint.gg/free-3d-models/realistic-modern-car
- License: CC0 1.0, as stated on the Mint asset pages.

The GLB files are loaded asynchronously through the existing AssetPipeline. If a remote asset cannot be downloaded or decoded, the game retains its existing procedural models.

## Level-of-detail policy

The supplied human assets are static meshes, not replacements for the near-field articulated NPC rigs. They are used only for distant NPC LOD. Close/interactable NPCs retain the existing procedural animation and dialogue behavior.

The supplied car asset is a static mesh. It is used only for distant ambient traffic LOD. The player's vehicle and nearby traffic retain the existing articulated vehicle rigs, wheels, lights, steering, and physics.

Imported GLB geometries, materials, and textures are tracked as shared resources so chunk unload/reload does not dispose assets that are still in use.

## Explicit limitations

This phase is a visual upgrade, not a claim of full photorealism. It does not yet provide:

- A rigged, animated photorealistic protagonist or close-up NPC hero models.
- Motion-captured animation, facial animation, or lip sync.
- A complete library of scanned building facades, vegetation, props, or authored interiors.
- Film-quality ray-traced reflections or a full post-processing pipeline.
- Guaranteed availability of third-party GLB hosting. Runtime CORS/network access still needs browser verification.

The production experience should be considered complete for this phase only after the latest Cloudflare preview build succeeds and in-browser testing confirms that models load, fallbacks work, NPC LOD switches correctly, vehicle LOD switches correctly, and no WebGL resource errors occur.
