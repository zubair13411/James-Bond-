import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createTitleHeroScene } from '../../game/engine/TitleHeroScene';

test('title hero uses the shared Three.js scene and contains a detailed spy and grand tourer', () => {
  const stage = createTitleHeroScene();
  try {
    assert.equal(stage.root.name, 'title-hero-stage');

    const actor = stage.root.userData.actor as { skeleton?: THREE.Skeleton; skinnedMeshes?: THREE.SkinnedMesh[] };
    assert.ok(actor.skeleton, 'title spy must use the existing articulated humanoid skeleton');
    assert.ok((actor.skinnedMeshes?.length ?? 0) >= 12, 'title spy must be a full skinned character');

    const car = stage.root.userData.car as THREE.Group;
    assert.equal(car.name, 'title-hero-grand-tourer');
    const names = new Set<string>();
    let meshCount = 0;
    stage.root.traverse((object) => {
      if ((object as THREE.Mesh).isMesh) {
        meshCount++;
        if (object.name) names.add(object.name);
      }
    });
    assert.ok(meshCount >= 35, 'the hero display must contain a multi-part 3D vehicle, not a flat image');
    assert.ok(names.has('grand-tourer-monocoque'));
    assert.ok(names.has('panoramic-glasshouse'));

    const parts = stage.root.userData.parts as Array<{
      object: THREE.Object3D;
      basePosition: THREE.Vector3;
    }>;
    assert.ok(parts.length >= 8, 'the car must have separately animated body, glass, doors, wheels and bumpers');
    const firstPart = parts[0]!;
    stage.update(0.5, 1 / 30, 0, 0, 0);
    const assembledPosition = firstPart.object.position.clone();
    stage.update(1.0, 1 / 30, 1, 0.45, -0.2);
    assert.ok(
      firstPart.object.position.distanceTo(assembledPosition) > 0.25,
      'scroll progress must visibly separate the vehicle components'
    );
    assert.ok(firstPart.object.position.toArray().every(Number.isFinite));
    assert.ok(car.rotation.y !== 0, 'the vehicle receives a restrained cinematic turntable motion');
  } finally {
    stage.dispose();
  }
});
