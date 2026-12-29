import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import { computeScreenVelocity } from '../../game/engine/AdvancedRendering';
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

test('two-bone hand IK reaches a nearby vehicle handle target using the animated wrist anchor', () => {
  const rig = createHumanRig({
    coatColor: 0x27313d,
    trouserColor: 0x17191d,
    skinColor: 0xc79f83,
    hairColor: 0x29221d,
  });
  try {
    rig.root.updateMatrixWorld(true);
    const wrist = new THREE.Vector3(0, -0.29, 0).applyMatrix4(rig.rightForearm.matrixWorld);
    // Move the handle a little upward and forward from the relaxed wrist position.
    const target = wrist.clone().add(new THREE.Vector3(0.018, 0.025, -0.012));
    const result = solveTwoBoneArmIK(rig, target, 'right', 1);
    assert.equal(result.reachable, true);
    assert.ok(result.handErrorMeters < 0.035, `wrist error was ${result.handErrorMeters.toFixed(4)}m`);
  } finally {
    disposeHumanRig(rig);
  }
});
