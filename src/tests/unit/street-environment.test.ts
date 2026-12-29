import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import type { OsmRoad } from '../../shared/types/atlas';
import { buildStreetEnvironmentForChunk, updateStreetPuddles, updateStreetTrafficSignals } from '../../game/world/streetEnvironment';
import type { WorldMaterialLibrary } from '../../game/world/materials';

test('major London roads receive street-name plates and paired traffic signals at zebra crossings', () => {
  const road: OsmRoad = {
    id: 'r-whitehall-main',
    osmId: 9010101,
    name: 'Whitehall',
    highway: 'primary',
    width: 8,
    surface: 'asphalt',
    coordinates: [],
    points: [[0, 0], [100, 0]],
  };
  const shared = new THREE.MeshPhysicalMaterial({ color: 0x787878, roughness: 0.8 });
  const materials = new Proxy({} as WorldMaterialLibrary, {
    get: (_target, property) => {
      if (property === 'wood' || property === 'ironMetal' || property === 'modernGlass') return shared;
      return shared;
    },
  });

  const result = buildStreetEnvironmentForChunk(
    [road],
    [],
    [],
    materials,
    { castShadows: false, spawnLampLights: false, cityName: 'London', regionId: 'england' }
  );

  const signals = result.group.children.filter((child) => child.name.startsWith('traffic-signal-'));
  const signs = result.group.children.filter((child) => child.name.startsWith('street-name-sign-'));
  assert.equal(signals.length, 2, 'one traffic signal should be placed on each side of the zebra crossing');
  assert.equal(signs.length, 1, 'the named major road should receive a street-name plate');
  assert.equal(signs[0].userData.streetName, 'Whitehall');
  const redLens = signals[0].getObjectByName('traffic-signal-lens-red') as THREE.Mesh;
  const greenLens = signals[0].getObjectByName('traffic-signal-lens-green') as THREE.Mesh;
  assert.ok(redLens && greenLens);
  updateStreetTrafficSignals(result.group, 0);
  const redAtStart = (redLens.material as THREE.MeshStandardMaterial).emissiveIntensity;
  const greenAtStart = (greenLens.material as THREE.MeshStandardMaterial).emissiveIntensity;
  assert.ok(redAtStart > greenAtStart, 'first signal phase should show red before green');
  updateStreetTrafficSignals(result.group, 20);
  const redDuringGreen = (redLens.material as THREE.MeshStandardMaterial).emissiveIntensity;
  const greenDuringGreen = (greenLens.material as THREE.MeshStandardMaterial).emissiveIntensity;
  assert.ok(greenDuringGreen > redDuringGreen, 'traffic light should transition to green on its timed cycle');
  const face = signs[0].children.find((child) => child.userData.streetName === 'Whitehall');
  assert.ok(face, 'street-name plate face should retain its source road name');
  assert.ok(result.group.getObjectByName('road-markings-instanced'));
  assert.ok(result.group.getObjectByName('bus-stop-shelter'));
  assert.equal(result.group.getObjectByName('bus-stop-shelter')?.userData.servedRoadName, 'Whitehall');

  const puddles: THREE.Mesh[] = [];
  result.group.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (mesh.isMesh && mesh.userData.streetPuddle) puddles.push(mesh);
  });
  assert.ok(puddles.length > 0, 'wide major roads should receive shallow puddle surfaces');
  assert.ok(puddles.every((puddle) => !puddle.visible), 'puddles should stay hidden in dry weather');
  updateStreetPuddles(result.group, 1);
  assert.ok(puddles.every((puddle) => puddle.visible));
  const wetOpacity = (puddles[0].material as THREE.MeshPhysicalMaterial).opacity;
  assert.ok(wetOpacity > 0.4 && wetOpacity <= 0.52);
  updateStreetPuddles(result.group, 0);
  assert.ok(puddles.every((puddle) => !puddle.visible));

  const geometries = new Set<THREE.BufferGeometry>();
  const localMaterials = new Set<THREE.Material>();
  result.group.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    geometries.add(mesh.geometry);
    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    list.forEach((material) => {
      if (material !== shared) localMaterials.add(material);
    });
  });
  geometries.forEach((geometry) => geometry.dispose());
  localMaterials.forEach((material) => material.dispose());
  shared.dispose();
});
