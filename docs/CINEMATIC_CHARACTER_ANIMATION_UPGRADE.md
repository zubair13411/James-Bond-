# Section B — Cinematic Character Animation Upgrade

## Implemented

### Bone-driven character hierarchy
- Named spine, head, upper-arm, forearm, thigh, calf and foot bones.
- Twelve-bone articulated hierarchy for the procedural character.
- THREE.AnimationMixer clips with cross-fades for idle, walk, run, sit, converse and greet.
- Facial controls for blink, pupil gaze, brow position, jaw movement and mouth shapes.

### Dialogue and interaction
- Named and ambient NPC rigs follow the NPC simulation's walk, run, sit, converse and greet state.
- NPCs direct their gaze toward the player or their active conversation partner.
- Dialogue text timing generates approximate open, wide, rounded and closed mouth shapes.
- Player and NPCs use a dialogue-friendly facial expression while speaking.
- Dialogue camera cycles through an establishing two-shot, player over-the-shoulder shot and NPC reverse close-up with eased transitions.

### Imported GLTF animation compatibility
- GLTFLoader preserves animation clips returned by an imported GLB/GLTF asset.
- Animation clips are retained in the asset cache.
- SkeletonUtils cloning preserves imported skinned scene hierarchies.
- Far NPC LOD can play imported clips when the asset actually contains usable clips with matching names.

### Runtime lifecycle
- Character animation mixers stop and uncache on engine teardown and world-chunk changes.
- Humanoid skeleton resources are released with their rig lifecycle.

## Validation

The GitHub validation workflow runs:
1. bun run lint
2. node --import tsx --test src/tests/unit/graphics.test.ts
3. bun run build

The unit test covers the 12-bone rig, walk/converse/sit transitions, facial gaze/speech controls, expression changes, text-viseme sampling and rig disposal.

## Explicit limitations — not a 100% AAA/mocap sign-off

- The twelve-bone procedural hierarchy now binds body-part geometry to THREE.SkinnedMesh objects with normalized per-vertex skinIndex and skinWeight attributes. Each component currently has a single rigid bone influence; it is not yet a continuous character surface with blended multi-bone weights and smooth deformation across every joint.
- Walk/run/sit/converse/greet motions are original procedural keyframed clips, not recorded motion-capture takes.
- Imported GLTF clips are now supported, but the current external character GLBs have not been verified to contain compatible skeletons or nonviolent motion clips in the production browser.
- Dialogue mouth cues are text-timed viseme approximations. They are not driven by a voice waveform, phoneme recognizer or timestamped audio viseme track.
- The procedural face supports blink, gaze, brow movement and simple mouth/jaw changes; it is not a complete blendshape-based facial rig.
- Dialogue camera shots are implemented in code, but their composition, occlusion behaviour, camera comfort and animation quality still require real-browser visual review.
- FPS/GPU profiling and visual checks across the supported graphics presets are not complete.

Do not mark Section B as 100% complete until the above asset, animation and browser-validation gaps are addressed.