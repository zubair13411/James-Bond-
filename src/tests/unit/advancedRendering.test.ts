import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import { computeScreenVelocity } from '../../game/engine/AdvancedRendering';
import {
  CITY_IRRADIANCE_PROBE_LAYOUT,
} from '../../game/engine/ProbeIrradianceVolume';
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
