# Advanced Rendering and Vehicle Interaction — Phase F

## Implemented

- **Screen-space reflections:** the WebGL2 post-process writes scene normals and depth, then marches a reflected view-space ray against the visible depth buffer. It can reflect only content represented on screen; off-screen and hidden geometry are not reflected.
- **Volumetric atmosphere:** a bounded 16-step ray integration samples a 32³ animated noise field, applies height falloff and lighting, and clips to scene depth. Up to 16 nearby street-steam emitters contribute local density.
- **Velocity-buffer motion blur:** the renderer records current/previous object matrices, previous camera projection, and up to 32 previous bone matrices per skeleton. A shutter integration pass samples along the resulting per-pixel motion vectors. The current pass does not keep previous per-instance transforms for InstancedMesh.
- **45,000 irradiance cells:** Three.js r188's WebGL `LightProbeGridWebGL` consumes a seven-volume, padded L2 spherical-harmonic atlas. Probe placement is 45 × 10 × 100 (45,000 cells), and each material samples the grid spatially.
- **Driver-door IK:** the UK right-hand-drive vehicle rig has an articulated driver door and handle. Vehicle entry approaches the driver's side, opens the door, solves a two-bone left-arm IK reach to the near-side handle, enters, and closes the door.

## Rendering accuracy boundaries

The 45,000 values are **analytic sky/sun plus OSM-building-occlusion estimates**. They are genuine spatial diffuse-irradiance probes sampled by Three.js, but they are not 45,000 cubemap captures or a stochastic path-traced bake. Their SH coefficients remain fixed for a loaded district; the live grid contribution scales with the day/night and weather state, but there is no per-frame path-traced rebake.

The reflection pass is screen-space ray marching, not hardware ray tracing. It cannot see off-screen objects or geometry hidden from the camera. The atmospheric pass is a participating-media approximation with a bounded ray step count, not a Navier–Stokes smoke/fluid simulation. Motion blur uses a velocity buffer, but instanced object transforms are not yet double-buffered. Hand IK is implemented for the driver-side entry interaction.

## Verification status

GitHub Actions on the feature PR pass:
- TypeScript `tsc --noEmit`
- Full unit suite, including the 45,000-cell SH-atlas allocation/padding checks, NDC motion-vector maths, and wrist IK reach
- Vite production build

Cloudflare Pages preview and Workers preview builds succeed.

The managed headless Chromium smoke test ran against the Cloudflare Pages preview with SwiftShader. It created a WebGL 2 context, entered New Game, reported no GL errors, no context loss, and no shader/runtime or page exceptions. This confirms that the preview executes through the WebGL2 pipeline in software rendering; it does not substitute for performance or visual QA on a physical GPU.
