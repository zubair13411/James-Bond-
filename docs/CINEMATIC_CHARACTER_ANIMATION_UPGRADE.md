# Section B — Cinematic Character Animation Upgrade

## Implemented

### Bone-driven character hierarchy
- Named spine, head, upper-arm, forearm, thigh, calf and foot bones.
- Twelve-bone articulated hierarchy for the procedural character.
- Body-part geometry is converted to THREE.SkinnedMesh with normalized four-slot skin attributes.
- Joint-local multi-bone influences blend adjacent parent/child bones near the shoulder, elbow, hip, knee, ankle and head/torso attachment zones.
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

The unit test covers the 12-bone rig, normalized skin weights, multi-bone influences at joint regions, parsing and retargeting the real 100STYLE walk/idle/run BVH files, mapping the capture-derived waving gesture to the torso/head/arm chains, validating normalized animation values and gesture playback, mapped joint tracks, walk and run action playback, walk/converse/sit transitions, facial gaze/speech controls, expression changes, text-viseme sampling and rig disposal.

## Explicit limitations — not a 100% AAA/mocap sign-off

- The twelve-bone procedural hierarchy now assigns joint-local multi-bone weights to adjacent bones, and unit tests require multi-influence vertices with normalized weights. The visible body is still assembled from separate overlapping capsule/primitive components rather than one continuous production topology; corrective shape keys, muscle deformation and production-grade surface continuity are not implemented.
- Neutral idle, forward walk and forward run use 100STYLE Xsens BVH motion-capture recordings; greeting uses a 19-key capture-derived Waving_ID export. Sit and conversation still use procedural keyframed clips. The included 100STYLE walk-transition recording is not yet wired to a dedicated transition state. The wave asset is an adapted pose export, not the original full BVH take.
- Imported GLTF clips are supported, but the current external character GLBs have not been verified to contain compatible skeletons or usable nonviolent motion clips in the production browser. The BVH retargeter is tested against the included 100STYLE files; retarget quality still needs visual review.
- Dialogue mouth cues are text-timed viseme approximations. They are not driven by a voice waveform, phoneme recognizer or timestamped audio viseme track.
- The procedural face supports blink, gaze, brow movement and simple mouth/jaw changes; it is not a complete blendshape-based facial rig.
- Dialogue camera shots are implemented in code, but their composition, occlusion behaviour, camera comfort and animation quality still require real-browser visual review.
- FPS/GPU profiling and visual checks across the supported graphics presets are not complete.

Do not mark Section B as 100% complete until the above asset, animation and browser-validation gaps are addressed.