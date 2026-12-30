import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import {
  computeScreenVelocity,
  ScreenSpaceRaymarchPass,
  VelocityBufferPass,
  VelocityMotionBlurPass,
} from '../../game/engine/AdvancedRendering';
import { shouldEnableCinematicPostProcessing } from '../../game/engine/CinematicRenderPipeline';
import {
  CITY_IRRADIANCE_PROBE_LAYOUT,
  createCityIrradianceVolume,
} from '../../game/engine/ProbeIrradianceVolume';
import type { WorldChunkData } from '../../shared/types/atlas';
import {
  createHumanRig,
  disposeHumanRig,
  solveTwoBoneArmIK,
} from '../../game/world/models';
import { VehicleRegistryManager } from '../../game/vehicle/vehicleManager';
import {
  createArticulatedVehicleRig,
  disposeVehicleRig,
} from '../../game/vehicle/vehicleModels';

test('cinematic post-processing is opt-in so the default game render remains fail-safe', () => {
  assert.equal(shouldEnableCinematicPostProcessing('', false), false);
  assert.equal(shouldEnableCinematicPostProcessing('?autostart=1', false), false);
  assert.equal(shouldEnableCinematicPostProcessing('?cinematic=1', false), true);
  assert.equal(shouldEnableCinematicPostProcessing('?cinematic=1', true), false);
});

test('custom post-processing passes use raw GLSL materials without duplicate Three.js attributes', () => {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
  const colorTexture = new THREE.Texture();
  const raymarch = new ScreenSpaceRaymarchPass(scene, camera, 32, 32);
  const velocity = new VelocityBufferPass(scene, camera, 32, 32);
  const motionBlur = new VelocityMotionBlurPass(velocity.velocityTarget.texture);

  try {
    const raymarchMaterial = (raymarch as unknown as { material: THREE.RawShaderMaterial }).material;
    const velocityMaterial = (velocity as unknown as { material: THREE.RawShaderMaterial }).material;
    const blurMaterial = (motionBlur as unknown as { material: THREE.RawShaderMaterial }).material;
    for (const material of [raymarchMaterial, velocityMaterial, blurMaterial]) {
      assert.equal(material.isRawShaderMaterial, true);
      assert.match(material.vertexShader, /in vec3 position;/);
    }
    assert.match(raymarchMaterial.vertexShader, /in vec2 uv;/);
    assert.match(blurMaterial.vertexShader, /in vec2 uv;/);
    assert.match(velocityMaterial.vertexShader, /in vec4 skinIndex;/);
    assert.match(velocityMaterial.vertexShader, /in vec4 skinWeight;/);
    assert.match(velocityMaterial.vertexShader, /in mat4 instanceMatrix;/);
  } finally {
    colorTexture.dispose();
    raymarch.dispose();
    velocity.dispose();
    motionBlur.dispose();
  }
});

test('city irradiance volume is configured for exactly 45,000 spatial probes', () => {
  const layout = CITY_IRRADIANCE_PROBE_LAYOUT;
  assert.equal(layout.x * layout.y * layout.z, 45_000);
  assert.equal(7 * (layout.z + 2), 714, 'seven SH coefficient volumes include both border slices');
});

test('45,000-cell probe volume produces a valid padded half-float SH atlas', () => {
  const scene = new THREE.Scene();
  const chunk = {
    regionId: 'england',
    buildings: [],
  } as unknown as WorldChunkData;
  const volume = createCityIrradianceVolume(scene, chunk);
  try {
    assert.equal(volume.probeCount, 45_000);
    assert.equal(scene.children.includes(volume.grid), true);
    const atlas = volume.grid.texture;
    assert.ok(atlas?.isData3DTexture);
    assert.equal(atlas?.type, THREE.HalfFloatType);
    const data = atlas?.image.data as Uint16Array;
    const layerStride = CITY_IRRADIANCE_PROBE_LAYOUT.x * CITY_IRRADIANCE_PROBE_LAYOUT.y * 4;
    assert.equal(data.length, layerStride * 714);

    // Verify the first and last z-padding slices are exact edge copies for SH band zero.
    for (let i = 0; i < layerStride; i++) {
      assert.equal(data[i], data[layerStride + i]);
      assert.equal(data[101 * layerStride + i], data[100 * layerStride + i]);
    }
    assert.ok(data.some((value) => value !== 0), 'irradiance atlas must contain non-zero coefficients');
  } finally {
    volume.dispose();
  }
});

test('screen velocity converts current/previous NDC positions into half-range motion vectors', () => {
  assert.deepEqual(
    computeScreenVelocity([0.8, -0.2], [0.4, 0.6]),
    [0.2, -0.4],
  );
  assert.deepEqual(computeScreenVelocity([0.1, 0.2], [0.1, 0.2]), [0, 0]);
});

test('left-hand two-bone IK reaches the actual right-hand-drive door handle', () => {
  const registry = new VehicleRegistryManager();
  const vehicle = registry.ensurePlayerSedan('ik-test', 0, 0, 0, false);
  const vehicleRig = createArticulatedVehicleRig(vehicle);
  const characterRig = createHumanRig({
    coatColor: 0x27313d,
    trouserColor: 0x17191d,
    skinColor: 0xc79f83,
    hairColor: 0x29221d,
  });

  try {
    vehicleRig.root.position.set(vehicle.x, vehicle.y, vehicle.z);
    vehicleRig.root.rotation.y = vehicle.yaw;
    // Stand outside the vehicle's right-hand-drive door. The left shoulder is
    // the near-side shoulder from this approach and can naturally reach inward.
    characterRig.root.position.set(1.22, 0, 0.06);
    characterRig.root.rotation.y = 0;
    vehicleRig.root.updateMatrixWorld(true);
    characterRig.root.updateMatrixWorld(true);

    const handleWorld = vehicleRig.driverDoorHandle.getWorldPosition(new THREE.Vector3());
    const result = solveTwoBoneArmIK(characterRig, handleWorld, 'left', 1);
    assert.equal(result.reachable, true);
    assert.ok(result.handErrorMeters < 0.035, `wrist-to-handle error was ${result.handErrorMeters.toFixed(4)}m`);
  } finally {
    disposeVehicleRig(vehicleRig);
    disposeHumanRig(characterRig);
  }
});
