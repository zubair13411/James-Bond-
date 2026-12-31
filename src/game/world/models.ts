import * as THREE from 'three';

/**
 * Composite multi-part procedural THREE.Group builders (bottom-center pivot).
 * Avoids bare single-primitive placeholders for characters, streetlamps, trees,
 * and vehicles, while keeping triangle budgets lean for WebGL performance.
 */

export type HumanAnimationState = 'idle' | 'walk' | 'run' | 'turn' | 'transition' | 'sit' | 'converse' | 'greet';

export type FacialViseme = 'rest' | 'open' | 'wide' | 'round' | 'closed';

export interface HumanAnimationSample {
  state: HumanAnimationState;
  time: number;
  deltaSeconds: number;
  viseme?: FacialViseme;
  talkIntensity?: number;
  gazeYaw?: number;
  gazePitch?: number;
  expression?: 'neutral' | 'friendly' | 'concerned' | 'surprised';
}

export interface ArticulatedHuman {
  root: THREE.Group;
  skeleton: THREE.Skeleton;
  skinnedMeshes: THREE.SkinnedMesh[];
  mixer: THREE.AnimationMixer;
  animationActions: Record<HumanAnimationState, THREE.AnimationAction>;
  activeAnimation: HumanAnimationState | null;
  leftLeg: THREE.Bone;
  rightLeg: THREE.Bone;
  leftCalf: THREE.Bone;
  rightCalf: THREE.Bone;
  leftFoot: THREE.Bone;
  rightFoot: THREE.Bone;
  leftArm: THREE.Bone;
  rightArm: THREE.Bone;
  leftForearm: THREE.Bone;
  rightForearm: THREE.Bone;
  torso: THREE.Bone;
  headBone: THREE.Bone;
  eyeMeshes: THREE.Mesh[];
  pupilMeshes: THREE.Mesh[];
  browMeshes: THREE.Mesh[];
  handMeshes: THREE.Mesh[];
  mouthMesh: THREE.Mesh | null;
  jawMesh: THREE.Mesh | null;
  blinkOffset: number;
  lastRootYaw: number;
  hasRootYawSample: boolean;
}

export function sampleTextViseme(text: string, elapsedSeconds: number, durationSeconds: number): FacialViseme {
  if (!text || durationSeconds <= 0 || elapsedSeconds < 0 || elapsedSeconds >= durationSeconds) return 'rest';
  const spoken = text.toLowerCase().replace(/\s+/g, ' ').trim();
  if (!spoken) return 'rest';

  // Weighted grapheme groups improve the text-only fallback when audio boundary
  // events are unavailable. This remains an approximation, not phoneme analysis.
  const units: Array<{ viseme: FacialViseme; weight: number }> = [];
  const pairs: Record<string, FacialViseme> = {
    oo: 'round', ou: 'round', ow: 'round', oa: 'round', ue: 'round',
    ee: 'wide', ea: 'wide', ie: 'wide', ai: 'wide', ay: 'wide', oi: 'wide', oy: 'wide',
  };
  for (let i = 0; i < spoken.length;) {
    const ch = spoken[i]!;
    if (/\s/.test(ch)) { units.push({ viseme: 'rest', weight: 0.34 }); i++; continue; }
    if (/[,.!?;:]/.test(ch)) { units.push({ viseme: 'rest', weight: /[,;:]/.test(ch) ? 0.62 : 0.9 }); i++; continue; }
    const pair = pairs[spoken.slice(i, i + 2)];
    if (pair) { units.push({ viseme: pair, weight: 1.12 }); i += 2; continue; }
    if (/[aeiou]/.test(ch)) {
      units.push({ viseme: ch === 'i' ? 'wide' : ch === 'o' || ch === 'u' ? 'round' : 'open', weight: 1.08 });
    } else if (/[bmp]/.test(ch)) {
      units.push({ viseme: 'closed', weight: 0.72 });
    } else if (/[fv]/.test(ch) || ch === 'y') {
      units.push({ viseme: 'wide', weight: 0.66 });
    } else {
      units.push({ viseme: 'rest', weight: 0.48 });
    }
    i++;
  }
  const total = units.reduce((sum, unit) => sum + unit.weight, 0);
  const target = THREE.MathUtils.clamp(elapsedSeconds / durationSeconds, 0, 0.999999) * total;
  let cursor = 0;
  for (const unit of units) { cursor += unit.weight; if (target < cursor) return unit.viseme; }
  return 'rest';
}

export function sampleSpeechBoundaryViseme(
  text: string,
  characterIndex: number,
  elapsedSinceBoundarySeconds: number,
  estimatedCharactersPerSecond = 13
): FacialViseme {
  if (!text || !Number.isFinite(characterIndex) || characterIndex < 0 ||
      characterIndex >= text.length || elapsedSinceBoundarySeconds < 0) return 'rest';
  let start = Math.floor(characterIndex);
  while (start < text.length && /\s/.test(text[start]!)) start++;
  if (start >= text.length || /[,.!?;:]/.test(text[start]!)) return 'rest';
  let end = start;
  while (end < text.length && !/[\s,.!?;:]/.test(text[end]!)) end++;
  const word = text.slice(start, end);
  const rate = Number.isFinite(estimatedCharactersPerSecond)
    ? THREE.MathUtils.clamp(estimatedCharactersPerSecond, 4, 24) : 13;
  const duration = Math.max(0.12, word.length / rate);
  return sampleTextViseme(word, Math.min(elapsedSinceBoundarySeconds, duration * 0.999), duration);
}

function bindBoneWeightedSkinnedMeshes(
  root: THREE.Group,
  skeleton: THREE.Skeleton
): Map<THREE.Mesh, THREE.SkinnedMesh> {
  root.updateMatrixWorld(true);
  const rootInverse = root.matrixWorld.clone().invert();
  const boneIndices = new Map(skeleton.bones.map((bone, index) => [bone, index]));
  const sourceMeshes: THREE.Mesh[] = [];

  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (mesh.isMesh) sourceMeshes.push(mesh);
  });

  const replacements = new Map<THREE.Mesh, THREE.SkinnedMesh>();
  const skinnedMeshes: THREE.SkinnedMesh[] = [];

  for (const source of sourceMeshes) {
    let owner: THREE.Object3D | null = source.parent;
    while (owner && !boneIndices.has(owner as THREE.Bone)) owner = owner.parent;
    if (!owner) continue;

    const boneIndex = boneIndices.get(owner as THREE.Bone);
    if (boneIndex === undefined) continue;

    // Convert the segmented mesh into rig-root bind space before assigning bone weights.
    const geometry = source.geometry.clone();
    const meshToRoot = rootInverse.clone().multiply(source.matrixWorld);
    geometry.applyMatrix4(meshToRoot);
    geometry.computeBoundingBox();
    const center = geometry.boundingBox?.getCenter(new THREE.Vector3()) ?? new THREE.Vector3();
    geometry.translate(-center.x, -center.y, -center.z);

    const position = geometry.getAttribute('position');
    const vertexCount = position.count;
    const skinIndices = new Uint16Array(vertexCount * 4);
    const skinWeights = new Float32Array(vertexCount * 4);
    const boundsSize = geometry.boundingBox?.getSize(new THREE.Vector3()) ?? new THREE.Vector3(0.12, 0.3, 0.12);
    const blendRadius = THREE.MathUtils.clamp(Math.min(boundsSize.x, boundsSize.z) * 1.25, 0.07, 0.16);
    const jointInfluences: Array<{ index: number; position: THREE.Vector3 }> = [];
    const ownerJoint = owner.getWorldPosition(new THREE.Vector3()).applyMatrix4(rootInverse);
    const parentBone = owner.parent;
    if (parentBone && boneIndices.has(parentBone as THREE.Bone)) {
      jointInfluences.push({
        index: boneIndices.get(parentBone as THREE.Bone)!,
        position: ownerJoint.clone(),
      });
    }
    for (const child of owner.children) {
      if (!(child instanceof THREE.Bone)) continue;
      const childIndex = boneIndices.get(child);
      if (childIndex === undefined) continue;
      jointInfluences.push({
        index: childIndex,
        position: child.getWorldPosition(new THREE.Vector3()).applyMatrix4(rootInverse),
      });
    }

    let blendedVertexCount = 0;
    for (let vertex = 0; vertex < vertexCount; vertex++) {
      const vertexInRoot = new THREE.Vector3(
        position.getX(vertex) + center.x,
        position.getY(vertex) + center.y,
        position.getZ(vertex) + center.z
      );
      const neighbours: Array<{ index: number; weight: number }> = [];
      for (const joint of jointInfluences) {
        const distance = vertexInRoot.distanceTo(joint.position);
        if (distance >= blendRadius) continue;
        const normalized = THREE.MathUtils.clamp(
          (blendRadius - distance) / (blendRadius * 0.82),
          0,
          1
        );
        const eased = normalized * normalized * (3 - 2 * normalized);
        const weight = 0.5 * eased;
        if (weight > 0.0001) neighbours.push({ index: joint.index, weight });
      }

      // Keep at least 28% on the mesh's owning bone, even where two joints overlap.
      const neighbourTotal = neighbours.reduce((sum, influence) => sum + influence.weight, 0);
      const neighbourScale = neighbourTotal > 0.72 ? 0.72 / neighbourTotal : 1;
      const influences = [
        { index: boneIndex, weight: 1 - neighbourTotal * neighbourScale },
        ...neighbours.map((influence) => ({
          index: influence.index,
          weight: influence.weight * neighbourScale,
        })),
      ]
        .filter((influence) => influence.weight > 0.0001)
        .sort((a, b) => b.weight - a.weight)
        .slice(0, 4);
      const totalWeight = influences.reduce((sum, influence) => sum + influence.weight, 0);
      if (influences.length > 1) blendedVertexCount++;

      influences.forEach((influence, slot) => {
        skinIndices[vertex * 4 + slot] = influence.index;
        skinWeights[vertex * 4 + slot] = influence.weight / totalWeight;
      });
    }

    geometry.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndices, 4));
    geometry.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeights, 4));
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();

    const skinned = new THREE.SkinnedMesh(geometry, source.material);
    skinned.name = source.name;
    skinned.position.copy(center);
    skinned.castShadow = source.castShadow;
    skinned.receiveShadow = source.receiveShadow;
    skinned.frustumCulled = false;
    skinned.userData = {
      ...source.userData,
      bindPosition: center.clone(),
      primaryBoneName: owner.name,
      jointWeightedVertexCount: blendedVertexCount,
    };

    const originalBasePosition = source.userData.basePosition;
    if (originalBasePosition instanceof THREE.Vector3) {
      const parentMatrixWorld = source.parent?.matrixWorld ?? root.matrixWorld;
      skinned.userData.basePosition = originalBasePosition
        .clone()
        .applyMatrix4(parentMatrixWorld)
        .applyMatrix4(rootInverse)
        .sub(center);
    }
    if (typeof source.userData.openScaleY === 'number') {
      // The source scale is baked into the bind geometry; expressions now animate a unit scale.
      skinned.userData.openScaleY = 1;
    }

    source.parent?.remove(source);
    root.add(skinned);
    replacements.set(source, skinned);
    skinnedMeshes.push(skinned);
  }

  root.updateMatrixWorld(true);
  for (const mesh of skinnedMeshes) mesh.bind(skeleton);
  return replacements;
}

export function createHumanRig(options: {
  coatColor: number;
  trouserColor: number;
  skinColor?: number;
  hairColor?: number;
  accentColor?: number;
  isProtagonist?: boolean;
  contactShadowTex?: THREE.Texture;
}): ArticulatedHuman {
  const root = new THREE.Group();

  const coatMat = new THREE.MeshPhysicalMaterial({
    color: options.coatColor,
    roughness: 0.82,
    metalness: 0.02,
    sheen: 0.28,
    sheenRoughness: 0.9,
    clearcoat: 0.08,
    clearcoatRoughness: 0.76,
  });
  const trouserMat = new THREE.MeshPhysicalMaterial({
    color: options.trouserColor,
    roughness: 0.88,
    metalness: 0.01,
    sheen: 0.12,
    sheenRoughness: 0.94,
  });
  const skinMat = new THREE.MeshPhysicalMaterial({
    color: options.skinColor ?? 0xd8b499,
    roughness: 0.56,
    metalness: 0.0,
    sheen: 0.24,
    sheenRoughness: 0.72,
    clearcoat: 0.045,
    clearcoatRoughness: 0.52,
    ior: 1.4,
    specularIntensity: 0.34,
  });
  const shoeMat = new THREE.MeshPhysicalMaterial({
    color: 0x161618,
    roughness: 0.32,
    metalness: 0.08,
    clearcoat: 0.34,
    clearcoatRoughness: 0.28,
  });
  const hairMat = new THREE.MeshPhysicalMaterial({
    color: options.hairColor ?? 0x26211e,
    roughness: 0.66,
    metalness: 0.0,
    clearcoat: 0.12,
    clearcoatRoughness: 0.5,
    sheen: 0.12,
    sheenRoughness: 0.6,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: options.isProtagonist ? 0x262a31 : (options.accentColor ?? 0x1e1c1a),
    roughness: 0.72,
    metalness: 0.08,
  });

  if (options.contactShadowTex) {
    const shadowDisc = new THREE.Mesh(
      new THREE.PlaneGeometry(1.15, 1.15),
      new THREE.MeshBasicMaterial({
        map: options.contactShadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.65,
      })
    );
    shadowDisc.rotation.x = -Math.PI / 2;
    shadowDisc.position.y = 0.04;
    root.add(shadowDisc);
  }

  // Pelvis / legs pivot at hip height (y = 0.88)
  const makeLeg = (offsetX: number) => {
    const side = offsetX < 0 ? 'left' : 'right';
    const thigh = new THREE.Bone();
    thigh.name = `${side}Leg`;
    thigh.position.set(offsetX, 0.88, 0);

    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.094, 0.22, 5, 14), trouserMat);
    upper.position.y = -0.205;
    upper.scale.set(1.02, 1.0, 0.96);
    upper.castShadow = true;

    const calf = new THREE.Bone();
    calf.name = `${side}Calf`;
    calf.position.y = -0.405;
    const lower = new THREE.Mesh(new THREE.CapsuleGeometry(0.078, 0.24, 5, 12), trouserMat);
    lower.position.y = -0.19;
    lower.castShadow = true;

    const foot = new THREE.Bone();
    foot.name = `${side}Foot`;
    foot.position.y = -0.39;
    const shoeUpper = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.12, 4, 12), shoeMat);
    shoeUpper.scale.set(1.28, 0.7, 1.75);
    shoeUpper.rotation.x = Math.PI / 2;
    shoeUpper.position.set(0, -0.025, -0.055);
    shoeUpper.castShadow = true;
    const sole = new THREE.Mesh(
      new THREE.BoxGeometry(0.195, 0.035, 0.31),
      new THREE.MeshStandardMaterial({ color: 0x08090b, roughness: 0.92 })
    );
    sole.position.set(0, -0.085, -0.04);
    const toeCap = new THREE.Mesh(new THREE.SphereGeometry(0.092, 12, 8), shoeMat);
    toeCap.scale.set(1, 0.58, 1.28);
    toeCap.position.set(0, -0.018, -0.135);

    thigh.add(upper, calf);
    calf.add(lower, foot);
    foot.add(shoeUpper, sole, toeCap);
    return { thigh, calf, foot };
  };
  const leftLegRig = makeLeg(-0.12);
  const rightLegRig = makeLeg(0.12);
  const leftLeg = leftLegRig.thigh;
  const rightLeg = rightLegRig.thigh;
  const leftCalf = leftLegRig.calf;
  const rightCalf = rightLegRig.calf;
  const leftFoot = leftLegRig.foot;
  const rightFoot = rightLegRig.foot;
  // The legs are initially positioned in rig-root space and are attached to
  // the shared hips/spine bone below, so every body segment inherits one root.
  // Torso group
  const torso = new THREE.Bone();
  torso.name = 'spine';
  const eyeMeshes: THREE.Mesh[] = [];
  const pupilMeshes: THREE.Mesh[] = [];
  const browMeshes: THREE.Mesh[] = [];
  const handMeshes: THREE.Mesh[] = [];
  let mouthMesh: THREE.Mesh | null = null;
  let jawMesh: THREE.Mesh | null = null;
  torso.position.y = 0.88;

  // A humanoid needs one continuous skeletal hierarchy. Previously the two
  // thigh bones were separate children of the scene root; captured Hips/spine
  // motion therefore moved the head and torso without moving the legs.
  // Preserve their original bind-pose world positions while parenting both
  // legs to the shared hips bone. This also enables blended skin weights at
  // the left/right hip seams.
  leftLeg.position.y -= torso.position.y;
  rightLeg.position.y -= torso.position.y;
  torso.add(leftLeg, rightLeg);

  const headBone = new THREE.Bone();
  headBone.name = 'head';
  headBone.position.y = 0.7;
  const faceRoot = new THREE.Group();
  faceRoot.name = 'faceRoot';
  faceRoot.position.y = -0.7;
  headBone.add(faceRoot);
  torso.add(headBone);

  const coatSkirt = new THREE.Mesh(new THREE.CylinderGeometry(0.205, 0.235, 0.28, 20, 1), coatMat);
  coatSkirt.position.y = 0.02;
  coatSkirt.castShadow = true;
  const chest = new THREE.Mesh(new THREE.CapsuleGeometry(0.205, 0.16, 6, 16), coatMat);
  chest.scale.z = 0.68;
  chest.position.y = 0.34;
  chest.castShadow = true;
  const shoulderLeft = new THREE.Mesh(new THREE.SphereGeometry(0.132, 16, 12), coatMat);
  shoulderLeft.scale.set(1.04, 0.86, 0.92);
  shoulderLeft.position.set(-0.205, 0.49, 0);
  const shoulderRight = shoulderLeft.clone();
  shoulderRight.position.x = 0.205;
  const lapel = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.28, 0.03), trimMat);
  lapel.position.set(0, 0.44, -0.138);
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.15, 0.08, 12), coatMat);
  collar.position.y = 0.65;
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.075, 0.09, 10), skinMat);
  neck.position.y = 0.7;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.126, 24, 18), skinMat);
  head.scale.set(0.91, 1.12, 0.9);
  head.position.y = 0.84;
  head.castShadow = true;
  const hair = new THREE.Mesh(
    new THREE.SphereGeometry(0.137, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.57),
    hairMat
  );
  hair.scale.set(1.02, 0.98, 1.0);
  hair.position.set(0, 0.86, 0.012);
  hair.rotation.x = 0.12;

  torso.add(coatSkirt, chest, shoulderLeft, shoulderRight, lapel, collar, neck);
  faceRoot.add(head, hair);

  // Every near-field NPC receives readable eyes, brows, nose and mouth geometry.
  // The protagonist adds higher-density facial planes and tailored detail below.
  if (!options.isProtagonist) {
    const eyeWhite = new THREE.MeshPhysicalMaterial({ color: 0xe5e0d7, roughness: 0.3, clearcoat: 0.12 });
    const iris = new THREE.MeshPhysicalMaterial({ color: 0x58635b, roughness: 0.24 });
    const pupil = new THREE.MeshBasicMaterial({ color: 0x101216 });
    const brow = new THREE.MeshStandardMaterial({ color: options.hairColor ?? 0x26211e, roughness: 0.92 });
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.021, 12, 10), eyeWhite);
      eye.position.set(side * 0.044, 0.86, -0.106);
      eye.scale.set(1, 0.76, 0.54);
      eye.userData.openScaleY = 0.76;
      eyeMeshes.push(eye);
      const irisMesh = new THREE.Mesh(new THREE.SphereGeometry(0.011, 10, 8), iris);
      irisMesh.position.set(side * 0.044, 0.86, -0.12);
      irisMesh.userData.basePosition = irisMesh.position.clone();
      const pupilMesh = new THREE.Mesh(new THREE.SphereGeometry(0.0055, 8, 6), pupil);
      pupilMesh.position.set(side * 0.044, 0.86, -0.13);
      pupilMesh.userData.basePosition = pupilMesh.position.clone();
      pupilMeshes.push(irisMesh, pupilMesh);
      const browMesh = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.011, 0.016), brow);
      browMesh.position.set(side * 0.045, 0.895, -0.105);
      browMesh.rotation.z = side * -0.07;
      browMeshes.push(browMesh);
      faceRoot.add(eye, irisMesh, pupilMesh, browMesh);
    }
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.025, 12, 10), skinMat);
    nose.position.set(0, 0.818, -0.14);
    nose.scale.set(0.75, 0.9, 0.72);
    jawMesh = new THREE.Mesh(new THREE.SphereGeometry(0.086, 14, 10), skinMat);
    jawMesh.scale.set(0.82, 0.56, 0.7);
    jawMesh.position.set(0, 0.79, -0.035);
    mouthMesh = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.0045, 0.03, 3, 8),
      new THREE.MeshStandardMaterial({ color: 0x593c36, roughness: 0.8 })
    );
    mouthMesh.rotation.z = Math.PI / 2;
    mouthMesh.position.set(0, 0.775, -0.13);
    faceRoot.add(nose, jawMesh, mouthMesh);

    // Bring NPC close-ups up to the protagonist's visual standard: layered facial
    // planes, ears, sideburns and directional hair strands instead of a smooth cap.
    const noseBridge = new THREE.Mesh(new THREE.SphereGeometry(0.018, 12, 10), skinMat);
    noseBridge.name = 'npc-nose-bridge';
    noseBridge.position.set(0, 0.835, -0.132);
    noseBridge.scale.set(0.72, 1.35, 0.78);
    const chin = new THREE.Mesh(new THREE.SphereGeometry(0.038, 14, 10), skinMat);
    chin.name = 'npc-chin';
    chin.scale.set(1.0, 0.7, 0.6);
    chin.position.set(0, 0.775, -0.105);
    faceRoot.add(noseBridge, chin);

    for (const side of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.031, 12, 10), skinMat);
      ear.name = side < 0 ? 'npc-ear-left' : 'npc-ear-right';
      ear.position.set(side * 0.119, 0.835, -0.004);
      ear.scale.set(0.8, 1.0, 0.62);

      const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.038, 12, 10), skinMat);
      cheek.name = side < 0 ? 'npc-cheek-left' : 'npc-cheek-right';
      cheek.position.set(side * 0.064, 0.812, -0.075);
      cheek.scale.set(0.88, 0.72, 0.54);

      const sideburn = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.09, 0.07), hairMat);
      sideburn.name = side < 0 ? 'npc-sideburn-left' : 'npc-sideburn-right';
      sideburn.position.set(side * 0.105, 0.79, 0.005);
      faceRoot.add(ear, cheek, sideburn);
    }

    const hairLockPaths = [
      [[-0.09, 0.925, 0.015], [-0.075, 0.98, -0.012], [-0.035, 0.988, -0.055], [-0.012, 0.96, -0.092]],
      [[-0.055, 0.94, 0.032], [-0.03, 0.991, 0.005], [0.005, 0.994, -0.04], [0.028, 0.962, -0.087]],
      [[-0.02, 0.944, 0.038], [0.01, 0.993, 0.012], [0.042, 0.986, -0.032], [0.055, 0.954, -0.078]],
      [[0.022, 0.943, 0.034], [0.05, 0.985, 0.004], [0.083, 0.972, -0.034], [0.09, 0.93, -0.07]],
    ];
    hairLockPaths.forEach((path, index) => {
      const curve = new THREE.CatmullRomCurve3(path.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
      const strand = new THREE.Mesh(new THREE.TubeGeometry(curve, 10, 0.008, 5, false), hairMat);
      strand.name = `npc-hair-strand-${index + 1}`;
      strand.castShadow = true;
      faceRoot.add(strand);
    });

    // Lightweight tailored layers give civilians a shirt front, collar, seam and
    // buttons while preserving the role- and city-specific coat/trouser palette.
    const npcShirtMat = new THREE.MeshPhysicalMaterial({
      color: 0xe3dfd5,
      roughness: 0.82,
      metalness: 0.0,
      sheen: 0.1,
      sheenRoughness: 0.88,
    });
    const shirtFront = new THREE.Mesh(new THREE.BoxGeometry(0.145, 0.31, 0.022), npcShirtMat);
    shirtFront.name = 'npc-shirt-front';
    shirtFront.position.set(0, 0.35, -0.145);
    const collarLeft = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.09, 0.026), npcShirtMat);
    collarLeft.name = 'npc-shirt-collar-left';
    collarLeft.position.set(-0.047, 0.565, -0.151);
    collarLeft.rotation.z = 0.18;
    const collarRight = collarLeft.clone();
    collarRight.name = 'npc-shirt-collar-right';
    collarRight.position.x = 0.047;
    collarRight.rotation.z = -0.18;
    const buttonMat = new THREE.MeshStandardMaterial({
      color: options.accentColor ?? 0x9b8b70,
      roughness: 0.42,
      metalness: 0.18,
    });
    const placket = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.25, 0.008), buttonMat);
    placket.name = 'npc-shirt-placket';
    placket.position.set(0, 0.35, -0.16);
    torso.add(shirtFront, collarLeft, collarRight, placket);
    for (let index = 0; index < 3; index++) {
      const button = new THREE.Mesh(new THREE.SphereGeometry(0.008, 8, 6), buttonMat);
      button.name = `npc-shirt-button-${index + 1}`;
      button.position.set(0.012, 0.435 - index * 0.075, -0.166);
      torso.add(button);
    }
  }

  // Distinct facial planes and features keep close-up characters from reading as
  // featureless spheres. The protagonist receives the full bespoke detail pass.
  if (options.isProtagonist) {
    const eyeWhiteMat = new THREE.MeshPhysicalMaterial({ color: 0xe8e5de, roughness: 0.24, clearcoat: 0.2 });
    const irisMat = new THREE.MeshPhysicalMaterial({ color: 0x4d625f, roughness: 0.2, metalness: 0.02 });
    const pupilMat = new THREE.MeshBasicMaterial({ color: 0x101318 });
    const browMat = new THREE.MeshStandardMaterial({ color: options.hairColor ?? 0x26211e, roughness: 0.92 });
    const mouthMat = new THREE.MeshStandardMaterial({ color: 0x593c36, roughness: 0.78 });
    const earGeo = new THREE.SphereGeometry(0.031, 12, 10);
    const eyeGeo = new THREE.SphereGeometry(0.023, 14, 12);
    const irisGeo = new THREE.SphereGeometry(0.012, 12, 10);
    const pupilGeo = new THREE.SphereGeometry(0.006, 10, 8);
    for (const side of [-1, 1]) {
      const ear = new THREE.Mesh(earGeo, skinMat);
      ear.position.set(side * 0.119, 0.835, -0.004);
      ear.scale.set(0.8, 1.0, 0.62);
      faceRoot.add(ear);

      const eye = new THREE.Mesh(eyeGeo, eyeWhiteMat);
      eye.position.set(side * 0.044, 0.86, -0.105);
      eye.scale.set(1.0, 0.78, 0.55);
      eye.userData.openScaleY = 0.78;
      eyeMeshes.push(eye);
      faceRoot.add(eye);
      const iris = new THREE.Mesh(irisGeo, irisMat);
      iris.position.set(side * 0.044, 0.86, -0.12);
      iris.userData.basePosition = iris.position.clone();
      const pupil = new THREE.Mesh(pupilGeo, pupilMat);
      pupil.position.set(side * 0.044, 0.86, -0.13);
      pupil.userData.basePosition = pupil.position.clone();
      pupilMeshes.push(iris, pupil);
      faceRoot.add(iris, pupil);

      const brow = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.012, 0.018), browMat);
      brow.position.set(side * 0.045, 0.895, -0.105);
      brow.rotation.z = side * -0.08;
      browMeshes.push(brow);
      faceRoot.add(brow);

      const sideburn = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.09, 0.07), hairMat);
      sideburn.position.set(side * 0.105, 0.79, 0.005);
      torso.add(sideburn);
    }

    const noseBridge = new THREE.Mesh(new THREE.SphereGeometry(0.018, 12, 10), skinMat);
    noseBridge.position.set(0, 0.835, -0.132);
    noseBridge.scale.set(0.72, 1.35, 0.78);
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.027, 16, 12), skinMat);
    nose.position.set(0, 0.818, -0.145);
    nose.scale.set(0.76, 0.9, 0.76);
    const jaw = new THREE.Mesh(new THREE.SphereGeometry(0.092, 18, 14), skinMat);
    jaw.scale.set(0.82, 0.56, 0.7);
    jaw.position.set(0, 0.79, -0.035);
    jawMesh = jaw;
    const chin = new THREE.Mesh(new THREE.SphereGeometry(0.038, 14, 10), skinMat);
    chin.scale.set(1.0, 0.7, 0.6);
    chin.position.set(0, 0.775, -0.105);
    faceRoot.add(jaw, chin, noseBridge, nose);

    // Short swept hair locks break up the cap silhouette with fine, directional strands.
    const hairLockPaths = [
      [[-0.09, 0.925, 0.015], [-0.075, 0.98, -0.012], [-0.035, 0.988, -0.055], [-0.012, 0.96, -0.092]],
      [[-0.055, 0.94, 0.032], [-0.03, 0.991, 0.005], [0.005, 0.994, -0.04], [0.028, 0.962, -0.087]],
      [[-0.02, 0.944, 0.038], [0.01, 0.993, 0.012], [0.042, 0.986, -0.032], [0.055, 0.954, -0.078]],
      [[0.022, 0.943, 0.034], [0.05, 0.985, 0.004], [0.083, 0.972, -0.034], [0.09, 0.93, -0.07]],
      [[-0.105, 0.89, 0.02], [-0.122, 0.915, -0.018], [-0.116, 0.884, -0.07]],
      [[0.105, 0.89, 0.02], [0.122, 0.915, -0.018], [0.116, 0.884, -0.07]],
    ];
    for (const path of hairLockPaths) {
      const curve = new THREE.CatmullRomCurve3(path.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
      const strand = new THREE.Mesh(new THREE.TubeGeometry(curve, 10, 0.008, 5, false), hairMat);
      strand.castShadow = true;
      faceRoot.add(strand);
    }

    const mouth = new THREE.Mesh(new THREE.CapsuleGeometry(0.005, 0.035, 3, 8), mouthMat);
    mouth.rotation.z = Math.PI / 2;
    mouth.position.set(0, 0.775, -0.13);
    mouthMesh = mouth;
    faceRoot.add(mouth);
    const lowerLip = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.006, 0.008), skinMat);
    lowerLip.position.set(0, 0.765, -0.123);
    faceRoot.add(lowerLip);

    // Tailored shirt front, tie, lapels, buttons and pocket welt.
    const shirt = new THREE.Mesh(
      new THREE.BoxGeometry(0.17, 0.39, 0.035),
      new THREE.MeshStandardMaterial({ color: 0xe8e3d8, roughness: 0.76 })
    );
    shirt.position.set(0, 0.36, -0.145);
    torso.add(shirt);
    const tie = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.027, 0.235, 4, 10),
      new THREE.MeshPhysicalMaterial({ color: 0x6e2928, roughness: 0.34, sheen: 0.2, sheenRoughness: 0.62 })
    );
    tie.scale.set(0.92, 1.0, 0.58);
    tie.position.set(0, 0.37, -0.17);
    torso.add(tie);
    const tieKnot = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), tie.material);
    tieKnot.position.set(0, 0.56, -0.17);
    tieKnot.scale.set(0.82, 0.62, 0.65);
    torso.add(tieKnot);

    const lapelLeft = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.31, 0.035), trimMat);
    lapelLeft.position.set(-0.095, 0.46, -0.17);
    lapelLeft.rotation.z = 0.22;
    const lapelRight = lapelLeft.clone();
    lapelRight.position.x = 0.095;
    lapelRight.rotation.z = -0.22;
    torso.add(lapelLeft, lapelRight);

    const buttonMat = new THREE.MeshStandardMaterial({ color: 0xb49a6b, metalness: 0.72, roughness: 0.28 });
    for (let i = 0; i < 3; i++) {
      const button = new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 6), buttonMat);
      button.position.set(0.075, 0.27 - i * 0.075, -0.174);
      torso.add(button);
    }
    const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.012, 0.022), trimMat);
    pocket.position.set(0.145, 0.47, -0.15);
    torso.add(pocket);
    const pocketSquare = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.035, 0.012),
      new THREE.MeshStandardMaterial({ color: 0xe8e3d8, roughness: 0.72 }));
    pocketSquare.position.set(0.14, 0.495, -0.164);
    torso.add(pocketSquare);
  }

  if (options.isProtagonist) {
    // Subtle ivory collar shirt & shoulder strap silhouette read
    const shirt = new THREE.Mesh(
      new THREE.BoxGeometry(0.12, 0.18, 0.03),
      new THREE.MeshStandardMaterial({ color: 0xeee8db, roughness: 0.7 })
    );
    shirt.position.set(0, 0.52, -0.142);
    torso.add(shirt);
  }

  // Arms pivot at shoulder
  const makeArm = (offsetX: number) => {
    const side = offsetX < 0 ? 'left' : 'right';
    const shoulder = new THREE.Bone();
    shoulder.name = `${side}Arm`;
    shoulder.position.set(offsetX, 0.54, 0);
    const upperSleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.16, 5, 12), coatMat);
    upperSleeve.position.y = -0.13;
    upperSleeve.rotation.z = offsetX < 0 ? 0.035 : -0.035;
    upperSleeve.castShadow = true;

    const forearm = new THREE.Bone();
    forearm.name = `${side}Forearm`;
    forearm.position.y = -0.3;
    const lowerSleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.062, 0.18, 5, 12), coatMat);
    lowerSleeve.position.y = -0.135;
    lowerSleeve.castShadow = true;
    const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.061, 0.01, 6, 14), trimMat);
    cuff.rotation.x = Math.PI / 2;
    cuff.position.y = -0.25;
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.055, 14, 12), skinMat);
    hand.scale.set(0.88, 1.0, 0.82);
    hand.position.y = -0.29;
    handMeshes.push(hand);
    shoulder.add(upperSleeve, forearm);
    forearm.add(lowerSleeve, cuff, hand);
    return { shoulder, forearm };
  };
  const leftArmRig = makeArm(-0.29);
  const rightArmRig = makeArm(0.29);
  const leftArm = leftArmRig.shoulder;
  const rightArm = rightArmRig.shoulder;
  const leftForearm = leftArmRig.forearm;
  const rightForearm = rightArmRig.forearm;
  torso.add(leftArm, rightArm);

  root.add(torso);
  const bones = [
    torso, leftLeg, rightLeg, leftCalf, rightCalf, leftFoot, rightFoot,
    leftArm, rightArm, leftForearm, rightForearm, headBone,
  ];
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  skeleton.calculateInverses();
  const skinnedMeshMap = bindBoneWeightedSkinnedMeshes(root, skeleton);
  const toSkinnedMesh = (mesh: THREE.Mesh): THREE.Mesh =>
    skinnedMeshMap.get(mesh) ?? mesh;

  const animatedEyes = eyeMeshes.map((mesh) => toSkinnedMesh(mesh));
  const animatedPupils = pupilMeshes.map((mesh) => toSkinnedMesh(mesh));
  const animatedBrows = browMeshes.map((mesh) => toSkinnedMesh(mesh));
  const animatedHands = handMeshes.map((mesh) => toSkinnedMesh(mesh));
  mouthMesh = mouthMesh ? toSkinnedMesh(mouthMesh) : null;
  jawMesh = jawMesh ? toSkinnedMesh(jawMesh) : null;

  const mixer = new THREE.AnimationMixer(root);
  const track = (path: string, times: number[], values: number[]) =>
    new THREE.NumberKeyframeTrack(path, times, values);
  const clips: Record<HumanAnimationState, THREE.AnimationClip> = {
    idle: new THREE.AnimationClip('idle', 2.8, [
      track('spine.position[y]', [0, 0.7, 1.4, 2.1, 2.8], [0.88, 0.895, 0.88, 0.89, 0.88]),
      track('spine.rotation[z]', [0, 1.4, 2.8], [0, 0.012, 0]),
      track('spine.rotation[y]', [0, 1.4, 2.8], [0, 0.012, 0]),
      track('leftLeg.rotation[z]', [0, 1.4, 2.8], [0.006, -0.01, 0.006]),
      track('rightLeg.rotation[z]', [0, 1.4, 2.8], [-0.006, 0.01, -0.006]),
      track('head.rotation[y]', [0, 1.4, 2.8], [0, -0.018, 0]),
      track('leftArm.rotation[z]', [0, 1.4, 2.8], [0.015, -0.015, 0.015]),
      track('rightArm.rotation[z]', [0, 1.4, 2.8], [-0.015, 0.015, -0.015]),
      track('head.rotation[x]', [0, 1.4, 2.8], [0, -0.018, 0]),
    ]),
    walk: new THREE.AnimationClip('walk', 1, [
      track('leftLeg.rotation[x]', [0, 0.25, 0.5, 0.75, 1], [0, 0.48, 0, -0.48, 0]),
      track('rightLeg.rotation[x]', [0, 0.25, 0.5, 0.75, 1], [0, -0.48, 0, 0.48, 0]),
      track('leftArm.rotation[x]', [0, 0.25, 0.5, 0.75, 1], [0, -0.34, 0, 0.34, 0]),
      track('rightArm.rotation[x]', [0, 0.25, 0.5, 0.75, 1], [0, 0.34, 0, -0.34, 0]),
      track('leftForearm.rotation[x]', [0, 0.25, 0.5, 0.75, 1], [0, -0.1, -0.03, 0.05, 0]),
      track('rightForearm.rotation[x]', [0, 0.25, 0.5, 0.75, 1], [0, 0.05, -0.03, -0.1, 0]),
      track('leftCalf.rotation[x]', [0, 0.25, 0.5, 0.75, 1], [0, 0.16, 0, 0.08, 0]),
      track('rightCalf.rotation[x]', [0, 0.25, 0.5, 0.75, 1], [0, 0.08, 0, 0.16, 0]),
      track('leftFoot.rotation[x]', [0, 0.25, 0.5, 0.75, 1], [-0.08, 0.12, 0.04, -0.04, -0.08]),
      track('rightFoot.rotation[x]', [0, 0.25, 0.5, 0.75, 1], [0.02, -0.04, 0.04, 0.12, 0.02]),
      track('spine.position[y]', [0, 0.25, 0.5, 0.75, 1], [0.88, 0.916, 0.88, 0.916, 0.88]),
      track('spine.rotation[x]', [0, 0.5, 1], [0.025, 0.025, 0.025]),
      track('spine.rotation[y]', [0, 0.5, 1], [0, 0.035, 0]),
      track('head.rotation[y]', [0, 0.5, 1], [0, -0.02, 0]),
    ]),
    run: new THREE.AnimationClip('run', 0.72, [
      track('leftLeg.rotation[x]', [0, 0.18, 0.36, 0.54, 0.72], [0, 0.78, 0, -0.78, 0]),
      track('rightLeg.rotation[x]', [0, 0.18, 0.36, 0.54, 0.72], [0, -0.78, 0, 0.78, 0]),
      track('leftArm.rotation[x]', [0, 0.18, 0.36, 0.54, 0.72], [0, -0.58, 0, 0.58, 0]),
      track('rightArm.rotation[x]', [0, 0.18, 0.36, 0.54, 0.72], [0, 0.58, 0, -0.58, 0]),
      track('leftForearm.rotation[x]', [0, 0.36, 0.72], [0, -0.28, 0]),
      track('rightForearm.rotation[x]', [0, 0.36, 0.72], [0, -0.28, 0]),
      track('leftCalf.rotation[x]', [0, 0.18, 0.36, 0.54, 0.72], [0, 0.34, 0, 0.24, 0]),
      track('rightCalf.rotation[x]', [0, 0.18, 0.36, 0.54, 0.72], [0, 0.24, 0, 0.34, 0]),
      track('leftFoot.rotation[x]', [0, 0.18, 0.36, 0.54, 0.72], [-0.12, 0.18, 0.08, -0.08, -0.12]),
      track('rightFoot.rotation[x]', [0, 0.18, 0.36, 0.54, 0.72], [-0.08, 0.18, 0.08, -0.12, -0.08]),
      track('spine.position[y]', [0, 0.18, 0.36, 0.54, 0.72], [0.88, 0.935, 0.88, 0.935, 0.88]),
      track('spine.rotation[x]', [0, 0.36, 0.72], [0.11, 0.11, 0.11]),
      track('spine.rotation[y]', [0, 0.36, 0.72], [0, 0.05, 0]),
      track('head.rotation[y]', [0, 0.36, 0.72], [0, -0.035, 0]),
    ]),
    turn: new THREE.AnimationClip('turn', 0.9, [
      track('leftLeg.rotation[x]', [0, 0.22, 0.45, 0.68, 0.9], [0, 0.08, 0, -0.06, 0]),
      track('rightLeg.rotation[x]', [0, 0.22, 0.45, 0.68, 0.9], [0, -0.06, 0, 0.08, 0]),
      track('leftCalf.rotation[x]', [0, 0.22, 0.45, 0.68, 0.9], [0, 0.13, 0.02, 0.05, 0]),
      track('rightCalf.rotation[x]', [0, 0.22, 0.45, 0.68, 0.9], [0, 0.05, 0.02, 0.13, 0]),
      track('leftFoot.rotation[y]', [0, 0.22, 0.45, 0.68, 0.9], [0, 0.13, 0, -0.04, 0]),
      track('rightFoot.rotation[y]', [0, 0.22, 0.45, 0.68, 0.9], [0, -0.04, 0, 0.13, 0]),
      track('leftArm.rotation[z]', [0, 0.22, 0.45, 0.68, 0.9], [0, 0.045, 0, -0.035, 0]),
      track('rightArm.rotation[z]', [0, 0.22, 0.45, 0.68, 0.9], [0, -0.045, 0, 0.035, 0]),
      track('spine.rotation[y]', [0, 0.22, 0.45, 0.68, 0.9], [0, 0.055, 0, -0.045, 0]),
      track('head.rotation[y]', [0, 0.22, 0.45, 0.68, 0.9], [0, -0.085, 0, 0.07, 0]),
    ]),
    transition: new THREE.AnimationClip('transition', 0.58, [
      track('leftLeg.rotation[x]', [0, 0.16, 0.34, 0.58], [0, 0.12, 0.24, 0.08]),
      track('rightLeg.rotation[x]', [0, 0.16, 0.34, 0.58], [0, -0.1, -0.2, -0.06]),
      track('leftFoot.rotation[x]', [0, 0.2, 0.58], [0.08, -0.02, 0]),
      track('rightFoot.rotation[x]', [0, 0.2, 0.58], [-0.04, 0.06, 0]),
      track('leftArm.rotation[x]', [0, 0.28, 0.58], [0, -0.12, -0.24]),
      track('rightArm.rotation[x]', [0, 0.28, 0.58], [0, 0.12, 0.24]),
      track('spine.position[y]', [0, 0.2, 0.58], [0.88, 0.908, 0.89]),
      track('spine.rotation[x]', [0, 0.28, 0.58], [0, 0.075, 0.045]),
    ]),
    sit: new THREE.AnimationClip('sit', 3.6, [
      track('leftLeg.rotation[x]', [0, 0.8, 1.8, 2.8, 3.6], [0.74, 0.75, 0.74, 0.73, 0.74]),
      track('rightLeg.rotation[x]', [0, 0.8, 1.8, 2.8, 3.6], [0.74, 0.75, 0.74, 0.73, 0.74]),
      track('leftCalf.rotation[x]', [0, 0.8, 1.8, 2.8, 3.6], [0.58, 0.6, 0.58, 0.57, 0.58]),
      track('rightCalf.rotation[x]', [0, 0.8, 1.8, 2.8, 3.6], [0.58, 0.6, 0.58, 0.57, 0.58]),
      track('leftArm.rotation[x]', [0, 0.9, 1.8, 2.7, 3.6], [0.2, 0.24, 0.2, 0.17, 0.2]),
      track('rightArm.rotation[x]', [0, 0.9, 1.8, 2.7, 3.6], [0.2, 0.17, 0.2, 0.24, 0.2]),
      track('leftForearm.rotation[x]', [0, 0.9, 1.8, 2.7, 3.6], [-0.22, -0.28, -0.22, -0.18, -0.22]),
      track('rightForearm.rotation[x]', [0, 0.9, 1.8, 2.7, 3.6], [-0.22, -0.18, -0.22, -0.28, -0.22]),
      track('spine.position[y]', [0, 0.9, 1.8, 2.7, 3.6], [0.88, 0.895, 0.88, 0.892, 0.88]),
      track('spine.rotation[x]', [0, 0.9, 1.8, 2.7, 3.6], [-0.045, -0.052, -0.045, -0.04, -0.045]),
      track('spine.rotation[z]', [0, 0.9, 1.8, 2.7, 3.6], [0, 0.012, 0, -0.01, 0]),
      track('head.rotation[x]', [0, 0.9, 1.8, 2.7, 3.6], [0, -0.018, 0.012, -0.008, 0]),
    ]),
    converse: new THREE.AnimationClip('converse', 3.2, [
      track('rightArm.rotation[x]', [0, 0.32, 0.72, 1.12, 1.62, 2.15, 2.68, 3.2], [-0.05, -0.42, -0.78, -0.34, -0.62, -0.24, -0.48, -0.05]),
      track('leftArm.rotation[x]', [0, 0.45, 0.92, 1.42, 1.94, 2.55, 3.2], [0, -0.14, -0.32, -0.18, -0.36, -0.1, 0]),
      track('rightArm.rotation[z]', [0, 0.72, 1.42, 2.12, 2.72, 3.2], [0, -0.09, 0.04, -0.1, 0.025, 0]),
      track('leftArm.rotation[z]', [0, 0.92, 1.72, 2.48, 3.2], [0, 0.035, -0.055, 0.025, 0]),
      track('rightForearm.rotation[x]', [0, 0.52, 1.05, 1.58, 2.12, 2.68, 3.2], [0, -0.44, -0.72, -0.34, -0.56, -0.3, 0]),
      track('leftForearm.rotation[x]', [0, 0.52, 1.05, 1.58, 2.12, 2.68, 3.2], [0, -0.16, -0.38, -0.18, -0.46, -0.2, 0]),
      track('head.rotation[x]', [0, 0.52, 1.05, 1.58, 2.12, 2.68, 3.2], [0, -0.045, 0.025, -0.03, 0.045, -0.018, 0]),
      track('head.rotation[y]', [0, 0.8, 1.6, 2.4, 3.2], [0, -0.035, 0.03, -0.02, 0]),
      track('spine.rotation[z]', [0, 0.8, 1.6, 2.4, 3.2], [0, 0.018, -0.012, 0.015, 0]),
      track('spine.position[y]', [0, 0.8, 1.6, 2.4, 3.2], [0.88, 0.895, 0.88, 0.892, 0.88]),
    ]),
    greet: new THREE.AnimationClip('greet', 1.25, [
      track('rightArm.rotation[x]', [0, 0.2, 0.55, 0.9, 1.25], [0, -1.75, -2.05, -1.78, -0.15]),
      track('rightArm.rotation[z]', [0, 0.2, 0.55, 0.9, 1.25], [0, -0.08, 0.07, -0.06, 0]),
      track('rightForearm.rotation[z]', [0, 0.2, 0.55, 0.9, 1.25], [0, -0.38, 0.42, -0.3, 0]),
      track('head.rotation[x]', [0, 0.6, 1.25], [0, -0.04, 0]),
    ]),
  };
  const animationActions = Object.fromEntries(
    Object.entries(clips).map(([name, clip]) => {
      const action = mixer.clipAction(clip);
      if (name === 'transition') {
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
      } else {
        action.setLoop(THREE.LoopRepeat, Infinity);
      }
      return [name, action];
    })
  ) as Record<HumanAnimationState, THREE.AnimationAction>;

  return {
    root, skeleton, skinnedMeshes: Array.from(skinnedMeshMap.values()), mixer,
    animationActions, activeAnimation: null,
    leftLeg, rightLeg, leftCalf, rightCalf, leftFoot, rightFoot,
    leftArm, rightArm, leftForearm, rightForearm, torso, headBone,
    eyeMeshes: animatedEyes, pupilMeshes: animatedPupils, browMeshes: animatedBrows,
    handMeshes: animatedHands, mouthMesh, jawMesh,
    blinkOffset: root.id * 0.37,
    lastRootYaw: 0,
    hasRootYawSample: false,
  };
}


export interface TwoBoneIKResult {
  reachable: boolean;
  handErrorMeters: number;
}

/**
 * Solves a two-segment shoulder/elbow chain toward a world-space target.
 * The bend plane is biased forward so the elbow naturally folds in front of
 * the torso. This is applied after the animation mixer as an IK layer.
 */
export function solveTwoBoneArmIK(
  rig: ArticulatedHuman,
  targetWorld: THREE.Vector3,
  side: 'left' | 'right' = 'left',
  weight = 1
): TwoBoneIKResult {
  const blend = THREE.MathUtils.clamp(Number.isFinite(weight) ? weight : 0, 0, 1);
  const shoulder = side === 'left' ? rig.leftArm : rig.rightArm;
  const forearm = side === 'left' ? rig.leftForearm : rig.rightForearm;
  const hand = rig.handMeshes[side === 'left' ? 0 : 1];
  const parent = shoulder.parent;
  if (!parent || !hand || blend <= 0) return { reachable: false, handErrorMeters: Infinity };

  rig.root.updateMatrixWorld(true);
  const targetLocal = parent.worldToLocal(targetWorld.clone());
  const shoulderLocal = shoulder.position.clone();
  const delta = targetLocal.clone().sub(shoulderLocal);
  const distanceRaw = delta.length();
  const upperLength = Math.max(0.05, forearm.position.length());
  // The hand's visual mesh is converted to root bind space when skinned.
  // Its anatomical wrist offset remains the rig's authored 0.29m segment.
  const lowerLength = 0.29;
  const minimumReach = Math.abs(upperLength - lowerLength) + 0.002;
  const maximumReach = upperLength + lowerLength - 0.002;
  const distance = THREE.MathUtils.clamp(distanceRaw, minimumReach, maximumReach);
  const direction = delta.normalize();

  const bendDirection = new THREE.Vector3(0, 0, -1);
  bendDirection.addScaledVector(direction, -bendDirection.dot(direction));
  if (bendDirection.lengthSq() < 0.0001) {
    bendDirection.set(side === 'left' ? -1 : 1, 0, 0);
    bendDirection.addScaledVector(direction, -bendDirection.dot(direction));
  }
  bendDirection.normalize();

  const along = THREE.MathUtils.clamp(
    (upperLength * upperLength + distance * distance - lowerLength * lowerLength) /
      (2 * distance * upperLength),
    -1,
    1
  );
  const perpendicular = Math.sqrt(Math.max(0, 1 - along * along));
  const elbowDirection = direction.clone().multiplyScalar(along)
    .addScaledVector(bendDirection, perpendicular)
    .normalize();
  const down = new THREE.Vector3(0, -1, 0);
  const desiredShoulder = new THREE.Quaternion().setFromUnitVectors(down, elbowDirection);
  shoulder.quaternion.slerp(desiredShoulder, blend);

  const elbowLocal = shoulderLocal.clone().add(
    down.clone().multiplyScalar(upperLength).applyQuaternion(shoulder.quaternion)
  );
  const forearmDirection = targetLocal.clone().sub(elbowLocal)
    .applyQuaternion(shoulder.quaternion.clone().invert())
    .normalize();
  const desiredForearm = new THREE.Quaternion().setFromUnitVectors(down, forearmDirection);
  forearm.quaternion.slerp(desiredForearm, blend);

  rig.root.updateMatrixWorld(true);
  // Hands are skinned to the arm bones, so the source mesh object's transform
  // remains in bind space. Measure the actual wrist anchor from the forearm bone.
  const actualHand = new THREE.Vector3(0, -lowerLength, 0).applyMatrix4(forearm.matrixWorld);
  return {
    reachable: distanceRaw <= upperLength + lowerLength,
    handErrorMeters: actualHand.distanceTo(targetWorld),
  };
}

export function disposeHumanRig(rig: ArticulatedHuman): void {
  rig.mixer.stopAllAction();
  rig.mixer.uncacheRoot(rig.root);
  rig.skeleton.dispose();
}

export function updateHumanRigAnimation(rig: ArticulatedHuman, sample: HumanAnimationSample): void {
  const deltaSeconds = Math.max(0, Math.min(sample.deltaSeconds, 0.1));
  const rootYaw = rig.root.rotation.y;
  let yawDelta = 0;
  if (rig.hasRootYawSample) {
    const rawDelta = rootYaw - rig.lastRootYaw;
    yawDelta = Math.atan2(Math.sin(rawDelta), Math.cos(rawDelta));
  }
  rig.lastRootYaw = rootYaw;
  rig.hasRootYawSample = true;

  // A stationary character pivots on the spot instead of cycling a walking gait.
  const yawRate = deltaSeconds > 1e-4 ? yawDelta / deltaSeconds : 0;
  const state: HumanAnimationState =
    sample.state === 'idle' && Math.abs(yawRate) > 0.55 ? 'turn' : sample.state;
  const action = rig.animationActions[state];
  if (rig.activeAnimation !== state) {
    const previous = rig.activeAnimation ? rig.animationActions[rig.activeAnimation] : null;
    const blendDuration = state === 'transition' ? 0.16 : 0.19;
    action.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).fadeIn(blendDuration).play();
    previous?.fadeOut(blendDuration);
    rig.activeAnimation = state;
  }
  rig.mixer.update(deltaSeconds);

  const time = sample.time;
  const blinkPhase = (time + rig.blinkOffset) % 4.6;
  const blinkEnvelope = blinkPhase < 0.14 ? Math.sin((blinkPhase / 0.14) * Math.PI) : 0;

  const gazeYaw = THREE.MathUtils.clamp(sample.gazeYaw ?? 0, -0.42, 0.42);
  const gazePitch = THREE.MathUtils.clamp(sample.gazePitch ?? 0, -0.24, 0.24);
  rig.headBone.rotation.y = THREE.MathUtils.damp(rig.headBone.rotation.y, gazeYaw * 0.42, 8, sample.deltaSeconds);
  rig.headBone.rotation.x = THREE.MathUtils.damp(rig.headBone.rotation.x, gazePitch * 0.28, 8, sample.deltaSeconds);
  for (const pupil of rig.pupilMeshes) {
    const base = pupil.userData.basePosition as THREE.Vector3;
    pupil.position.set(base.x + gazeYaw * 0.012, base.y + gazePitch * 0.009, base.z);
  }

  const talkIntensity = THREE.MathUtils.clamp(sample.talkIntensity ?? 0, 0, 1);
  const expression = sample.expression ?? 'neutral';
  const browLift =
    expression === 'surprised' ? 0.095 :
    expression === 'concerned' ? 0.055 :
    expression === 'friendly' ? 0.028 : 0;
  const browTilt =
    expression === 'concerned' ? 0.11 :
    expression === 'friendly' ? -0.045 : 0;
  rig.browMeshes.forEach((brow, index) => {
    const side = index % 2 === 0 ? -1 : 1;
    const base = side * -0.08;
    const targetZ = base + (index === 0 ? browTilt : -browTilt);
    brow.rotation.z = THREE.MathUtils.damp(brow.rotation.z, targetZ, 9, sample.deltaSeconds);
    const bindPosition = brow.userData.bindPosition as THREE.Vector3 | undefined;
    const baseY = bindPosition?.y ?? brow.position.y;
    brow.position.y = THREE.MathUtils.damp(
      brow.position.y,
      baseY + browLift + (talkIntensity > 0.1 ? 0.012 : 0),
      9,
      sample.deltaSeconds
    );
  });
  for (const eye of rig.eyeMeshes) {
    const openScaleY = eye.userData.openScaleY as number;
    const expressionOpen = expression === 'surprised' ? 1.18 : expression === 'concerned' ? 0.94 : 1;
    eye.scale.y = openScaleY * expressionOpen * (1 - blinkEnvelope * 0.94);
  }
  if (rig.mouthMesh) {
    const viseme = sample.viseme ?? 'rest';
    const speechPulse = 0.35 + Math.abs(Math.sin(time * 13.5)) * 0.9;
    rig.mouthMesh.scale.set(
      viseme === 'wide' ? 1.38 : viseme === 'round' ? 0.72 : viseme === 'open' ? 1.08 : 1,
      viseme === 'open' ? 2.2 : viseme === 'round' ? 1.45 : viseme === 'wide' ? 0.82 : viseme === 'closed' ? 0.28 : 1 + talkIntensity * speechPulse,
      1
    );
  }
  if (rig.jawMesh) {
    const viseme = sample.viseme ?? 'rest';
    const phonemeOpen =
      viseme === 'open' ? 0.14 :
      viseme === 'round' ? 0.09 :
      viseme === 'wide' ? 0.045 :
      viseme === 'closed' ? -0.008 : 0;
    rig.jawMesh.rotation.x = -(phonemeOpen + talkIntensity * (0.035 + Math.abs(Math.sin(time * 13.5)) * 0.09));
  }
}

export function createStreetLamp(): THREE.Group {
  const g = new THREE.Group();
  const ironMat = new THREE.MeshStandardMaterial({
    color: 0x16191d,
    roughness: 0.42,
    metalness: 0.82,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0xffe0a6,
    emissive: 0xffb85c,
    emissiveIntensity: 1.6,
    roughness: 0.15,
    metalness: 0.1,
  });

  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, 0.65, 8), ironMat);
  base.position.y = 0.325;
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.1, 3.6, 8), ironMat);
  pole.position.y = 2.4;
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.08, 0.22, 8), ironMat);
  collar.position.y = 4.25;
  const lantern = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.15, 0.46, 6), glassMat);
  lantern.position.y = 4.58;
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.24, 6), ironMat);
  cap.position.y = 4.92;
  const finial = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), ironMat);
  finial.position.y = 5.08;

  g.add(base, pole, collar, lantern, cap, finial);
  return g;
}

export function createCityTree(): THREE.Group {
  const g = new THREE.Group();
  const barkMat = new THREE.MeshStandardMaterial({ color: 0x3b2f26, roughness: 0.92 });
  const leafDark = new THREE.MeshStandardMaterial({ color: 0x263829, roughness: 0.88 });
  const leafMid = new THREE.MeshStandardMaterial({ color: 0x314732, roughness: 0.86 });

  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.3, 2.8, 7), barkMat);
  trunk.position.y = 1.4;
  trunk.castShadow = true;
  const crown1 = new THREE.Mesh(new THREE.DodecahedronGeometry(1.85, 0), leafDark);
  crown1.position.set(0, 3.8, 0);
  crown1.scale.set(1, 0.92, 1);
  crown1.castShadow = true;
  const crown2 = new THREE.Mesh(new THREE.DodecahedronGeometry(1.25, 0), leafMid);
  crown2.position.set(0.85, 4.45, 0.4);
  const crown3 = new THREE.Mesh(new THREE.DodecahedronGeometry(1.15, 0), leafMid);
  crown3.position.set(-0.7, 4.3, -0.5);

  g.add(trunk, crown1, crown2, crown3);
  return g;
}

export function createTestSedan(contactShadowTex?: THREE.Texture): THREE.Group {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: 0x161b22,
    metalness: 0.22,
    roughness: 0.5,
    clearcoat: 0.14,
    clearcoatRoughness: 0.48,
    envMapIntensity: 0.12,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x0b121a,
    roughness: 0.22,
    metalness: 0.22,
    envMapIntensity: 0.16,
  });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x111214, roughness: 0.9 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xa6aab0, metalness: 0.9, roughness: 0.22 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0xfff0cc, emissive: 0xffe0a0, emissiveIntensity: 1.8 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x8f1a1a, emissive: 0xc22222, emissiveIntensity: 1.2 });

  if (contactShadowTex) {
    const sh = new THREE.Mesh(
      new THREE.PlaneGeometry(2.7, 5.4),
      new THREE.MeshBasicMaterial({ map: contactShadowTex, transparent: true, depthWrite: false, opacity: 0.72 })
    );
    sh.rotation.x = -Math.PI / 2;
    sh.position.y = 0.04;
    g.add(sh);
  }

  const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.58, 4.55), bodyMat);
  chassis.position.y = 0.58;
  chassis.castShadow = true;
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.54, 2.2), bodyMat);
  cabin.position.set(0, 1.12, 0.15);
  cabin.castShadow = true;
  const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.42, 2.26), glassMat);
  windshield.position.set(0, 1.1, 0.15);
  const grille = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.22, 0.08), rimMat);
  grille.position.set(0, 0.56, -2.29);

  g.add(chassis, cabin, windshield, grille);

  for (const sx of [-0.66, 0.66]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.12, 0.08), headMat);
    hl.position.set(sx, 0.62, -2.29);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.11, 0.08), tailMat);
    tl.position.set(sx, 0.62, 2.29);
    g.add(hl, tl);
  }

  const wheelGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.24, 14);
  wheelGeo.rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.26, 10);
  hubGeo.rotateZ(Math.PI / 2);

  for (const wx of [-0.94, 0.94]) {
    for (const wz of [-1.42, 1.42]) {
      const wheel = new THREE.Mesh(wheelGeo, tireMat);
      wheel.position.set(wx, 0.36, wz);
      const hub = new THREE.Mesh(hubGeo, rimMat);
      hub.position.set(wx, 0.36, wz);
      g.add(wheel, hub);
    }
  }

  return g;
}
