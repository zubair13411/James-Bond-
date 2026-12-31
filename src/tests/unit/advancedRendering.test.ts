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
  resolveVehicleVisualSpec,
} from '../../game/vehicle/vehicleModels';

test('cinematic post-processing stays opt-in and is disabled on software rendering', () => {
  assert.equal(shouldEnableCinematicPostProcessing('', false), false);
  assert.equal(shouldEnableCinematicPostProcessing('?autostart=1', false), false);
  assert.equal(shouldEnableCinematicPostProcessing('?cinematic=1', false), true);
  assert.equal(shouldEnableCinematicPostProcessing('?cinematic=1', true), false);
});

test('custom cinematic passes use raw materials so Three.js does not redeclare built-in attributes', () => {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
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
    assert.match(raymarchMaterial.fragmentShader, /precision highp sampler3D;/, 'WebGL2 requires an explicit sampler3D precision declaration.');
    assert.match(blurMaterial.vertexShader, /in vec2 uv;/);
    assert.match(velocityMaterial.vertexShader, /in vec4 skinIndex;/);
    assert.match(velocityMaterial.vertexShader, /in vec4 skinWeight;/);
    assert.match(velocityMaterial.vertexShader, /in mat4 instanceMatrix;/);
  } finally {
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

test('reference-inspired sports vehicles use distinct sculpted shells, glass cabins, LED details and forged wheels', () => {
  const registry = new VehicleRegistryManager();
  const base = registry.ensurePlayerSedan('vehicle-visual-test', 0, 0, 0, false);
  const variants = [
    { modelId: 'amg-gt-r', style: 'amg-gt-r' },
    { modelId: 'bmw-m4', style: 'bmw-m4' },
    { modelId: 'bugatti-brouillard', style: 'bugatti-brouillard' },
    { modelId: 'classic-corvette', style: 'classic-corvette' },
  ] as const;
  const resolvedStyles = new Set<string>();

  for (const [index, variant] of variants.entries()) {
    const vehicle = {
      ...base,
      id: `visual-test-${index}`,
      modelId: variant.modelId,
      displayName: variant.style,
      category: 'sedan' as const,
      customization: { ...base.customization },
      lighting: { ...base.lighting },
      suspension: { ...base.suspension },
      physics: { ...base.physics },
    };
    const spec = resolveVehicleVisualSpec(vehicle);
    assert.equal(spec.style, variant.style);
    assert.ok(spec.bodyLength > 4.4 && spec.bodyLength < 4.9);
    assert.ok(spec.bodyWidth > 1.9 && spec.bodyWidth < 2.1);
    resolvedStyles.add(spec.style);

    const rig = createArticulatedVehicleRig(vehicle);
    try {
      assert.equal(rig.root.userData.vehicleVisualStyle, variant.style);
      assert.equal(rig.root.userData.visualSource, 'project-original-parametric-threejs');
      assert.equal(rig.report.wheelCount, 4);

      const body = rig.root.getObjectByName('vehicle-body-shell') as THREE.Mesh;
      const cabin = rig.root.getObjectByName('vehicle-roof-and-cabin-shell') as THREE.Mesh;
      const windshield = rig.root.getObjectByName('vehicle-curved-front-windshield') as THREE.Mesh;
      const rearGlass = rig.root.getObjectByName('vehicle-fastback-rear-glass') as THREE.Mesh;
      const headlamp = rig.root.getObjectByName('vehicle-led-headlamp') as THREE.Mesh;
      const forgedWheel = rig.root.getObjectByName('forged-multi-spoke-alloy') as THREE.InstancedMesh;

      assert.ok(body?.isMesh && body.geometry.type === 'ExtrudeGeometry', 'body must be a curved extruded silhouette, not a box');
      assert.ok(cabin?.isMesh && cabin.geometry.type === 'ExtrudeGeometry', 'roof/cabin must use a sculpted side profile');
      assert.ok(windshield?.isMesh && rearGlass?.isMesh, 'front and rear glazing must exist as separate surfaces');
      assert.ok(headlamp?.isMesh, 'front LED signatures must be modeled');
      assert.ok(forgedWheel?.isInstancedMesh && forgedWheel.count === 10, 'each wheel must carry ten instanced alloy spokes');
      assert.ok(rig.root.getObjectByName('vehicle-signature-front-grille'));
      assert.ok(rig.root.getObjectByName('vehicle-carbon-side-skirt'));
      assert.ok(rig.wheels.every((wheel) => wheel.spinGroup.children.length >= 5));
    } finally {
      disposeVehicleRig(rig);
    }
  }

  assert.equal(resolvedStyles.size, variants.length, 'each reference car must resolve to a distinct visual profile');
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
