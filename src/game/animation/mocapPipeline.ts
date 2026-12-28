import * as THREE from 'three';
import { BVHLoader } from 'three/addons/loaders/BVHLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import type { ArticulatedHuman } from '../world/models';

export type HumanMocapState = 'idle' | 'walk' | 'run';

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

  for (const state of ['idle', 'walk', 'run'] as const) {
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
