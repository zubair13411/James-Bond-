import * as THREE from 'three';
import { BVHLoader } from 'three/addons/loaders/BVHLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import type { ArticulatedHuman } from '../world/models';

export type HumanMocapState = 'idle' | 'walk' | 'run' | 'greet';

export interface RetargetedMocapClip {
  clip: THREE.AnimationClip;
  durationSeconds: number;
  sourceFrameRate: number;
  sourceJointCount: number;
  mappedJointCount: number;
}

const TARGET_TO_100STYLE_BONE: Record<string, string> = {
  spine: 'Hips',
  head: 'Head',
  leftArm: 'LeftShoulder',
  leftForearm: 'LeftElbow',
  leftLeg: 'LeftHip',
  leftCalf: 'LeftKnee',
  leftFoot: 'LeftAnkle',
  rightArm: 'RightShoulder',
  rightForearm: 'RightElbow',
  rightLeg: 'RightHip',
  rightCalf: 'RightKnee',
  rightFoot: 'RightAnkle',
};

export function retarget100StyleBvhClip(
  bvhText: string,
  rig: ArticulatedHuman,
  clipName: string,
  targetFps = 30
): RetargetedMocapClip {
  if (!bvhText.trim()) throw new Error('100STYLE BVH data is empty.');
  if (!Number.isFinite(targetFps) || targetFps < 1 || targetFps > 60) {
    throw new Error('Mocap target FPS must be between 1 and 60.');
  }

  const targetMesh = rig.skinnedMeshes[0];
  if (!targetMesh?.skeleton) {
    throw new Error('Humanoid rig has no bound SkinnedMesh for BVH retargeting.');
  }

  const frameTimeLine = bvhText.split(/\r?\n/).find((line) => line.trim().startsWith('Frame Time:'));
  const frameTime = Number(frameTimeLine?.slice(frameTimeLine.indexOf(':') + 1).trim() ?? 0);
  if (!Number.isFinite(frameTime) || frameTime <= 0) throw new Error('100STYLE BVH has an invalid frame time.');
  const parsed = new BVHLoader().parse(bvhText);
  const sourceBones = new Set(parsed.skeleton.bones.map((bone) => bone.name));
  const missingBones = Object.values(TARGET_TO_100STYLE_BONE).filter((name) => !sourceBones.has(name));
  if (missingBones.length > 0) {
    throw new Error('100STYLE BVH is missing required source joints: ' + missingBones.join(', '));
  }
  if (parsed.clip.tracks.length === 0 || parsed.clip.duration <= 0) {
    throw new Error('100STYLE BVH did not contain a usable animation clip.');
  }

  // 100STYLE is recorded in centimetres. The game rig is measured in metres.
  // Keep vertical hip motion, but let the game locomotion system own world X/Z travel.
  const clip = SkeletonUtils.retargetClip(
    targetMesh,
    parsed.skeleton,
    parsed.clip,
    {
      fps: targetFps,
      names: TARGET_TO_100STYLE_BONE,
      hip: 'Hips',
      scale: 0.01,
      hipInfluence: new THREE.Vector3(0, 1, 0),
    }
  );

  if (clip.tracks.length === 0 || !clip.tracks.every((track) =>
    track.times.length > 0 && Array.from(track.times).every(Number.isFinite) &&
    Array.from(track.values).every(Number.isFinite)
  )) {
    throw new Error('Retargeted 100STYLE clip contains empty or non-finite keyframe data.');
  }

  clip.name = clipName;
  return {
    clip,
    durationSeconds: clip.duration,
    sourceFrameRate: Math.round(1 / frameTime),
    sourceJointCount: parsed.skeleton.bones.length,
    mappedJointCount: Object.keys(TARGET_TO_100STYLE_BONE).length,
  };
}

export function bindMocapClipsToHumanRig(
  rig: ArticulatedHuman,
  clips: Partial<Record<HumanMocapState, THREE.AnimationClip>>
): void {
  const targetMesh = rig.skinnedMeshes[0];
  if (!targetMesh?.skeleton) return;

  for (const state of ['idle', 'walk', 'run', 'greet'] as const) {
    const clip = clips[state];
    if (!clip) continue;

    const previousAction = rig.animationActions[state];
    previousAction.stop();
    const action = rig.mixer.clipAction(clip, targetMesh);
    action.setLoop(THREE.LoopRepeat, Infinity);
    rig.animationActions[state] = action;
    if (rig.activeAnimation === state) rig.activeAnimation = null;
  }
}


type Vec3 = [number, number, number];
type Frame3 = [Vec3, Vec3, Vec3];

interface Style100Rest {
  H0: number;
  spine: [Vec3, Vec3, Vec3, Vec3];
  spineW: number[];
  clav: { L: Vec3; R: Vec3 };
  cv: { L: Vec3; R: Vec3 };
  up: number;
  fore: number;
  fist: number;
}

interface Style100WaveKey {
  t: number;
  hips: number[];
  body: number[];
  chest: number[];
  head: number[];
  shL: number[];
  shR: number[];
  armL: number[];
  armR: number[];
}

interface Style100WaveData {
  dur: number;
  fps: number;
  loop: boolean;
  provenance: { src: string; take: string; method: string; license: string; credit: string };
  rest: Style100Rest;
  keys: Style100WaveKey[];
}

const DEG = Math.PI / 180;
const add3 = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub3 = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul3 = (a: Vec3, n: number): Vec3 => [a[0] * n, a[1] * n, a[2] * n];
const dot3 = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross3 = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const length3 = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
const normalize3 = (a: Vec3): Vec3 => {
  const length = length3(a);
  return length > 1e-9 ? mul3(a, 1 / length) : [0, 0, 0];
};
const projectPerpendicular = (value: Vec3, axis: Vec3): Vec3 =>
  normalize3(sub3(value, mul3(axis, dot3(value, axis))));
const localToWorld = (frame: Frame3, local: Vec3): Vec3 => [
  frame[0][0] * local[0] + frame[1][0] * local[1] + frame[2][0] * local[2],
  frame[0][1] * local[0] + frame[1][1] * local[1] + frame[2][1] * local[2],
  frame[0][2] * local[0] + frame[1][2] * local[1] + frame[2][2] * local[2],
];
const worldToLocal = (frame: Frame3, world: Vec3): Vec3 => [
  dot3(world, frame[0]),
  dot3(world, frame[1]),
  dot3(world, frame[2]),
];

function sourceFrameFromEuler(values: number[]): Frame3 {
  const yaw = (values[0] ?? 0) * DEG;
  const pitch = (values[1] ?? 0) * DEG;
  const roll = -(values[2] ?? 0) * DEG;
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const cr = Math.cos(roll), sr = Math.sin(roll);
  const rotate = (vector: Vec3): Vec3 => {
    let [x, y, z] = vector;
    [y, z] = [y * cr - z * sr, y * sr + z * cr];
    [x, z] = [x * cp + z * sp, -x * sp + z * cp];
    return [x * cy - y * sy, x * sy + y * cy, z];
  };
  return [rotate([1, 0, 0]), rotate([0, 1, 0]), rotate([0, 0, 1])];
}

function composeSourceFrames(parent: Frame3, child: Frame3): Frame3 {
  return [localToWorld(parent, child[0]), localToWorld(parent, child[1]), localToWorld(parent, child[2])];
}

function quaternionFromRawSourceFrame(frame: Frame3): THREE.Quaternion {
  const source = new THREE.Matrix4().makeBasis(
    new THREE.Vector3(...frame[0]),
    new THREE.Vector3(...frame[1]),
    new THREE.Vector3(...frame[2])
  );
  return new THREE.Quaternion().setFromRotationMatrix(source).normalize();
}

function quaternionFromSourceFrame(frame: Frame3): THREE.Quaternion {
  // C maps the 100STYLE (forward, right, up) frame to this game's (right, up, backward)
  // frame. Conjugating by C handles the handedness change without creating a reflection quaternion.
  const conversion = new THREE.Matrix4().set(
    0, 1, 0, 0,
    0, 0, 1, 0,
    -1, 0, 0, 0,
    0, 0, 0, 1
  );
  const source = new THREE.Matrix4().makeBasis(
    new THREE.Vector3(...frame[0]),
    new THREE.Vector3(...frame[1]),
    new THREE.Vector3(...frame[2])
  );
  const converted = conversion.clone().multiply(source).multiply(conversion.clone().invert());
  return new THREE.Quaternion().setFromRotationMatrix(converted).normalize();
}

function sourceVectorToGame(vector: Vec3): THREE.Vector3 {
  return new THREE.Vector3(vector[1], vector[2], -vector[0]);
}

function rotateSourceVector(quaternion: THREE.Quaternion, vector: Vec3): Vec3 {
  const result = new THREE.Vector3(...vector).applyQuaternion(quaternion);
  return [result.x, result.y, result.z];
}

function rotateAroundAxis(vector: Vec3, axis: Vec3, radians: number): Vec3 {
  const direction = normalize3(axis);
  const cosine = Math.cos(radians), sine = Math.sin(radians);
  return add3(
    add3(mul3(vector, cosine), mul3(cross3(direction, vector), sine)),
    mul3(direction, dot3(direction, vector) * (1 - cosine))
  );
}

function sourceArmPole(frame: Frame3, direction: Vec3, side: -1 | 1, twistDegrees: number): Vec3 {
  const restDirection = normalize3([0.5, side * 0.5, -0.7]);
  const naturalBend = normalize3([-1, side * 0.5, -0.3]);
  const baseHint = projectPerpendicular(naturalBend, restDirection);
  const axis = cross3(restDirection, direction);
  const sine = length3(axis);
  const cosine = dot3(restDirection, direction);
  const carriedHint = sine > 1e-9
    ? rotateAroundAxis(baseHint, mul3(axis, 1 / sine), Math.atan2(sine, cosine))
    : baseHint;
  const inPlane = projectPerpendicular(carriedHint, direction);
  const worldHint = localToWorld(frame, inPlane);
  const worldDirection = normalize3(localToWorld(frame, direction));
  return add3(
    mul3(projectPerpendicular(worldHint, worldDirection), Math.cos(twistDegrees * DEG)),
    mul3(cross3(worldDirection, projectPerpendicular(worldHint, worldDirection)), Math.sin(twistDegrees * DEG))
  );
}

function solveTwoBoneElbow(end: Vec3, upperLength: number, lowerLength: number, pole: Vec3): Vec3 {
  const distance = Math.max(0.01, length3(end));
  const direction = mul3(end, 1 / distance);
  const maximum = upperLength + lowerLength - 0.0001;
  const minimum = Math.abs(upperLength - lowerLength);
  const clampedDistance = THREE.MathUtils.clamp(distance, minimum, maximum);
  const clampedEnd = mul3(direction, clampedDistance);
  const along = (upperLength * upperLength - lowerLength * lowerLength + clampedDistance * clampedDistance) / (2 * clampedDistance);
  const perpendicularLength = Math.sqrt(Math.max(0, upperLength * upperLength - along * along));
  let bend = projectPerpendicular(pole, direction);
  if (length3(bend) < 1e-6) {
    bend = projectPerpendicular(Math.abs(direction[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], direction);
  }
  return add3(add3(mul3(direction, along), mul3(normalize3(bend), perpendicularLength)), [0, 0, 0]);
}

function decodeWaveArm(
  rig: ArticulatedHuman,
  frame: Frame3,
  key: Style100WaveKey,
  side: 'L' | 'R',
  sourceRest: Style100Rest
): { upper: THREE.Quaternion; forearm: THREE.Quaternion } {
  const sign: -1 | 1 = side === 'L' ? -1 : 1;
  const data = side === 'L' ? key.armL : key.armR;
  const shoulderMotion = side === 'L' ? key.shL : key.shR;
  const sourceDirection = normalize3([data[0] ?? 0, (data[1] ?? 0) * sign, data[2] ?? -100]);
  const poleWorld = sourceArmPole(frame, sourceDirection, sign, data[4] ?? 0);
  const poleLocal = worldToLocal(frame, poleWorld);

  const bendDegrees = THREE.MathUtils.clamp(data[3] ?? 0, 0, 180);
  const forearmBone = side === 'L' ? rig.leftForearm : rig.rightForearm;
  const handMesh = side === 'L' ? rig.handMeshes[0] : rig.handMeshes[1];
  const upperLength = Math.max(0.05, forearmBone.position.length());
  const lowerLength = upperLength + (handMesh ? handMesh.position.length() : 0.29);
  const targetReach = Math.sqrt(Math.max(
    0,
    upperLength * upperLength + lowerLength * lowerLength +
      2 * upperLength * lowerLength * Math.cos(bendDegrees * DEG)
  ));
  const targetEnd = mul3(sourceDirection, targetReach);
  const targetElbow = solveTwoBoneElbow(targetEnd, upperLength, lowerLength, poleLocal);
  const targetLower = sub3(targetEnd, targetElbow);
  const upperDirection = sourceVectorToGame(targetElbow).normalize();
  const lowerDirection = sourceVectorToGame(targetLower).normalize();
  const down = new THREE.Vector3(0, -1, 0);
  const upper = new THREE.Quaternion().setFromUnitVectors(down, upperDirection);
  const lowerInForearmSpace = lowerDirection.clone().applyQuaternion(upper.clone().invert()).normalize();
  const forearm = new THREE.Quaternion().setFromUnitVectors(down, lowerInForearmSpace);

  if (![poleLocal[0], poleLocal[1], poleLocal[2], shoulderMotion[0] ?? 0].every(Number.isFinite)) {
    throw new Error('100STYLE waving clip produced invalid shoulder/arm coordinates.');
  }
  return { upper, forearm };
}

function buildWaveTorso(
  rig: ArticulatedHuman,
  key: Style100WaveKey,
  data: Style100Rest
): {
  neck: Vec3;
  shoulderOffsets: Record<'L' | 'R', Vec3>;
} {
  const hips = mul3(key.hips.map((value) => value) as Vec3, data.H0 / 100);
  const pelvisFrame = sourceFrameFromEuler(key.body);
  const chestFrame = composeSourceFrames(pelvisFrame, sourceFrameFromEuler(key.chest));
  const pelvisQuaternion = quaternionFromRawSourceFrame(pelvisFrame);
  const chestQuaternion = quaternionFromRawSourceFrame(chestFrame);
  const spine = [hips];
  for (let i = 0; i < 4; i++) {
    const segmentRotation = pelvisQuaternion.clone().slerp(chestQuaternion, data.spineW[i] ?? 1);
    spine.push(add3(spine[i]!, rotateSourceVector(segmentRotation, data.spine[i]!)));
  }
  const neck = spine[4]!;
  const shoulderOffsets = {} as Record<'L' | 'R', Vec3>;
  for (const side of ['L', 'R'] as const) {
    const sign = side === 'L' ? -1 : 1;
    const cv = data.cv[side];
    const length = length3(cv);
    const azimuth = Math.atan2(cv[0], cv[1] * sign) + (key[side === 'L' ? 'shL' : 'shR'][0] ?? 0) * DEG;
    const elevation = Math.asin(THREE.MathUtils.clamp(cv[2] / Math.max(length, 1e-6), -1, 1)) +
      (key[side === 'L' ? 'shL' : 'shR'][1] ?? 0) * DEG;
    const cosine = Math.cos(elevation);
    const shoulderSwing: Vec3 = [
      length * cosine * Math.sin(azimuth),
      sign * length * cosine * Math.cos(azimuth),
      length * Math.sin(elevation),
    ];
    shoulderOffsets[side] = add3(data.clav[side], shoulderSwing);
  }
  // Hold the game rig reference here so malformed calls fail early rather than silently using a different body.
  if (!rig.root) throw new Error('100STYLE waving retarget requires a live humanoid rig.');
  return { neck, shoulderOffsets };
}

export function retarget100StyleWavingClip(jsonText: string, rig: ArticulatedHuman): RetargetedMocapClip {
  let data: Style100WaveData;
  try {
    data = JSON.parse(jsonText) as Style100WaveData;
  } catch {
    throw new Error('100STYLE waving JSON could not be parsed.');
  }
  if (
    data.provenance?.src !== '100STYLE' ||
    data.provenance?.license !== 'CC-BY-4.0' ||
    data.provenance?.take !== 'Waving_ID 8.48-11.00' ||
    !Array.isArray(data.keys) ||
    data.keys.length < 3 ||
    !Number.isFinite(data.dur) ||
    data.dur <= 0
  ) {
    throw new Error('The 100STYLE waving file has missing or unexpected provenance/keyframe metadata.');
  }
  const keys = data.keys;
  const times = keys.map((key) => key.t);
  if (
    times[0] !== 0 ||
    !times.every((time, index) => Number.isFinite(time) && (index === 0 || time > times[index - 1]!)) ||
    times[times.length - 1]! > data.dur + 1e-4
  ) {
    throw new Error('The 100STYLE waving keyframe times are invalid.');
  }

  const spineValues: number[] = [];
  const headValues: number[] = [];
  const leftArmValues: number[] = [];
  const leftForearmValues: number[] = [];
  const rightArmValues: number[] = [];
  const rightForearmValues: number[] = [];
  const leftArmPositionValues: number[] = [];
  const rightArmPositionValues: number[] = [];
  const baselineTorso = buildWaveTorso(rig, keys[0]!, data.rest);
  const shoulderScale = rig.torso.position.y / data.rest.H0;

  for (const key of keys) {
    const pelvisFrame = sourceFrameFromEuler(key.body);
    const chestFrame = composeSourceFrames(pelvisFrame, sourceFrameFromEuler(key.chest));
    const headFrame = sourceFrameFromEuler(key.head);
    const pose = buildWaveTorso(rig, key, data.rest);
    const { upper: leftUpper, forearm: leftLower } = decodeWaveArm(rig, chestFrame, key, 'L', data.rest);
    const { upper: rightUpper, forearm: rightLower } = decodeWaveArm(rig, chestFrame, key, 'R', data.rest);
    const leftShoulderDelta = sourceVectorToGame(sub3(pose.shoulderOffsets.L, baselineTorso.shoulderOffsets.L))
      .multiplyScalar(shoulderScale);
    const rightShoulderDelta = sourceVectorToGame(sub3(pose.shoulderOffsets.R, baselineTorso.shoulderOffsets.R))
      .multiplyScalar(shoulderScale);
    const leftArmPosition = rig.leftArm.position.clone().add(leftShoulderDelta);
    const rightArmPosition = rig.rightArm.position.clone().add(rightShoulderDelta);
    leftArmPositionValues.push(leftArmPosition.x, leftArmPosition.y, leftArmPosition.z);
    rightArmPositionValues.push(rightArmPosition.x, rightArmPosition.y, rightArmPosition.z);
    const spineQuaternion = quaternionFromSourceFrame(chestFrame);
    const headQuaternion = quaternionFromSourceFrame(headFrame);
    spineValues.push(spineQuaternion.x, spineQuaternion.y, spineQuaternion.z, spineQuaternion.w);
    headValues.push(headQuaternion.x, headQuaternion.y, headQuaternion.z, headQuaternion.w);
    leftArmValues.push(leftUpper.x, leftUpper.y, leftUpper.z, leftUpper.w);
    leftForearmValues.push(leftLower.x, leftLower.y, leftLower.z, leftLower.w);
    rightArmValues.push(rightUpper.x, rightUpper.y, rightUpper.z, rightUpper.w);
    rightForearmValues.push(rightLower.x, rightLower.y, rightLower.z, rightLower.w);
  }

  const tracks = [
    new THREE.QuaternionKeyframeTrack('spine.quaternion', times, spineValues),
    new THREE.QuaternionKeyframeTrack('head.quaternion', times, headValues),
    new THREE.QuaternionKeyframeTrack('leftArm.quaternion', times, leftArmValues),
    new THREE.VectorKeyframeTrack('leftArm.position', times, leftArmPositionValues),
    new THREE.QuaternionKeyframeTrack('leftForearm.quaternion', times, leftForearmValues),
    new THREE.QuaternionKeyframeTrack('rightArm.quaternion', times, rightArmValues),
    new THREE.VectorKeyframeTrack('rightArm.position', times, rightArmPositionValues),
    new THREE.QuaternionKeyframeTrack('rightForearm.quaternion', times, rightForearmValues),
  ];
  const clip = new THREE.AnimationClip('100style-capture-wave', data.dur, tracks);
  return {
    clip,
    durationSeconds: data.dur,
    sourceFrameRate: data.fps,
    sourceJointCount: 28,
    mappedJointCount: 6,
  };
}
