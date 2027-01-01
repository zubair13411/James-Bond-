import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import type { OsmBuilding, OsmRoad, WorldTerrainGrid } from '../../shared/types/atlas';
import { buildTerrainForChunk } from '../../game/world/terrainGenerator';

function makeTerrain(): WorldTerrainGrid {
  const elevations = [
    [0, 0, 0],
    [10, 20, 30],
    [20, 40, 60],
  ];
  const points: WorldTerrainGrid['points'] = [];
  for (let row = 0; row < 3; row++) {
    const z = 100 - row * 50;
    for (let column = 0; column < 3; column++) {
      points.push({ x: column * 50, z, elevationM: elevations[row][column] });
    }
  }
  return {
    columns: 3,
    rows: 3,
    points,
    source: 'test-dem',
    referenceElevationM: 0,
    verticalAccuracyM: 1,
  };
}

const emptyRoads: OsmRoad[] = [];
const emptyBuildings: OsmBuilding[] = [];

test('builds a DEM terrain mesh with slope-aware grass, soil and rock vertex colours', () => {
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92 });
  const result = buildTerrainForChunk(makeTerrain(), emptyRoads, emptyBuildings, material, 12);
  assert.ok(result);
  assert.equal(result.group.name, 'chunk-real-dem-terrain');
  const mesh = result.group.getObjectByName('real-dem-terrain') as THREE.Mesh;
  assert.ok(mesh?.isMesh);
  const positions = mesh.geometry.getAttribute('position');
  const colors = mesh.geometry.getAttribute('color');
  assert.equal(positions.count, 169);
  assert.equal(colors.count, positions.count);
  assert.ok(result.maxHeightM > result.minHeightM);
  assert.ok(result.maxHeightM <= 60);
  assert.ok((mesh.material as THREE.MeshStandardMaterial).vertexColors);
  const uniqueColors = new Set<string>();
  for (let i = 0; i < colors.count; i++) {
    uniqueColors.add([
      colors.getX(i).toFixed(4),
      colors.getY(i).toFixed(4),
      colors.getZ(i).toFixed(4),
    ].join(','));
  }
  assert.ok(uniqueColors.size > 1, 'terrain colour should vary with DEM elevation and slope');
  assert.equal(mesh.userData.terrainSource, 'test-dem');
  assert.equal(mesh.userData.referenceElevationM, 0);
  mesh.geometry.dispose();
  (mesh.material as THREE.Material).dispose();
  material.dispose();
});

test('keeps mapped road corridors flattened while retaining DEM relief away from roads', () => {
  const road: OsmRoad = {
    id: 'test-road',
    osmId: 77,
    name: 'Test Road',
    highway: 'primary',
    width: 8,
    surface: 'asphalt',
    coordinates: [],
    points: [[0, 50], [100, 50]],
  };
  const sourceMaterial = new THREE.MeshStandardMaterial();
  const result = buildTerrainForChunk(makeTerrain(), [road], emptyBuildings, sourceMaterial, 8);
  assert.ok(result);
  assert.ok(result.flatVertexCount > 0, 'road corridor should flatten to the gameplay plane');
  assert.ok(result.maxHeightM > 0, 'undeveloped terrain should retain its sampled elevation');
  const mesh = result.group.getObjectByName('real-dem-terrain') as THREE.Mesh;
  const positions = mesh.geometry.getAttribute('position');
  let flatVertices = 0;
  for (let i = 0; i < positions.count; i++) {
    if (Math.abs(positions.getY(i) - 0.018) < 0.0001) flatVertices++;
  }
  assert.ok(flatVertices > 0);
  mesh.geometry.dispose();
  (mesh.material as THREE.Material).dispose();
  // buildTerrainForChunk clones the caller-owned material for vertex colours.
  // Dispose the original fixture material separately.
  sourceMaterial.dispose();
});

test('dense urban DEM sampling keeps narrow mapped streets level instead of burying vehicles and pedestrians', () => {
  const points: WorldTerrainGrid['points'] = [];
  for (const z of [1400, 700, 0]) {
    for (const x of [0, 700, 1400]) {
      points.push({ x, z, elevationM: 65 });
    }
  }
  const terrain: WorldTerrainGrid = {
    columns: 3,
    rows: 3,
    points,
    source: 'coarse-city-dem',
    referenceElevationM: 0,
    verticalAccuracyM: 1,
  };
  const road: OsmRoad = {
    id: 'narrow-whitehall-like-road',
    osmId: 88001,
    name: 'Narrow City Road',
    highway: 'primary',
    width: 6,
    surface: 'asphalt',
    coordinates: [],
    points: [[0, 17], [1400, 17]],
  };
  const material = new THREE.MeshStandardMaterial();
  const result = buildTerrainForChunk(terrain, [road], emptyBuildings, material, 144);
  assert.ok(result);
  assert.ok(result.flatVertexCount > 0, 'dense mesh must place vertices inside the narrow road clearance corridor');
  assert.ok(result.maxHeightM > 60, 'undeveloped terrain must retain DEM elevation away from roads');
  const mesh = result.group.getObjectByName('real-dem-terrain') as THREE.Mesh;
  const positions = mesh.geometry.getAttribute('position');
  assert.equal(positions.count, 145 * 145);
  let flatRoadSamples = 0;
  for (let i = 0; i < positions.count; i++) {
    const z = positions.getZ(i);
    if (Math.abs(z - 17) <= 12) {
      assert.ok(Math.abs(positions.getY(i) - 0.018) < 0.0001, 'terrain surface along the mapped road must stay on the gameplay plane');
      flatRoadSamples++;
    }
  }
  assert.ok(flatRoadSamples > 0);
  mesh.geometry.dispose();
  (mesh.material as THREE.Material).dispose();
  material.dispose();
});

test('rejects malformed, non-finite and undersized DEM grids safely', () => {
  const material = new THREE.MeshStandardMaterial();
  assert.equal(buildTerrainForChunk(undefined, [], [], material), null);
  const malformed = makeTerrain();
  malformed.points.pop();
  assert.equal(buildTerrainForChunk(malformed, [], [], material), null);
  const nonFinite = makeTerrain();
  nonFinite.points[4].elevationM = Number.NaN;
  assert.equal(buildTerrainForChunk(nonFinite, [], [], material), null);
  const undersized = makeTerrain();
  undersized.points = undersized.points.map((point) => ({ ...point, x: point.x * 0.1, z: point.z * 0.1 }));
  assert.equal(buildTerrainForChunk(undersized, [], [], material), null);
  material.dispose();
});
