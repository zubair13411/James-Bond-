import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import type { OsmArea, OsmBuilding, OsmRoad } from '../../shared/types/atlas';
import { RoadNavigationGraph } from '../../geospatial/roadGraph';
import { polygonBounds2D, SpatialHashGrid } from '../../geospatial/spatialIndex';
import { LONDON_CHUNK } from '../../geospatial/worldRegistry';
import {
  PLAYER_PRIMARY_VEHICLE_ID,
  PUBLIC_TRANSPORT_CONTRACTS,
  VehicleRegistryManager,
} from '../../game/vehicle/vehicleManager';
import {
  buildConnectedTrafficRoute,
  createParkedVehiclesForChunk,
  getDrivableRoadEdges,
  getHighwaySpeedLimitMps,
  planVehicleRoadRoute,
  TRAFFIC_MODELS,
  VehicleTrafficController,
} from '../../game/vehicle/vehicleNavigation';
import {
  createArticulatedVehicleRig,
  createFarVehicleVisual,
  disposeFarVehicleVisual,
  disposeVehicleRig,
  getVehicleDesignProfile,
  syncFarVehicleVisual,
} from '../../game/vehicle/vehicleModels';
import {
  checkVehicleBuildingCollision,
  resolveSafeVehicleExitPosition,
  stepVehiclePhysics,
} from '../../game/vehicle/vehiclePhysics';
import {
  findNearestRoadSurface,
  getRoadSurfaceProfile,
  getSurfaceParticleStrength,
  isPointInWaterArea,
  isVehicleFootprintInWater,
  normalizeRoadSurface,
  VehicleWorldSpatialIndex,
} from '../../game/vehicle/roadSurface';
import {
  VEHICLE_PAINT_OPTIONS,
  VEHICLE_TRIM_FINISHES,
  VEHICLE_WHEEL_FINISHES,
  createDefaultCustomization,
  createDefaultPhysicsConfig,
  createDefaultPhysicsConfigForModel,
} from '../../game/vehicle/vehicleTypes';

function buildGrid(buildings: OsmBuilding[]): SpatialHashGrid<OsmBuilding> {
  const grid = new SpatialHashGrid<OsmBuilding>(36);
  for (const b of buildings) {
    grid.insert(b, polygonBounds2D(b.footprint));
  }
  return grid;
}

function makeBuilding(id: string, cx: number, cz: number, halfSize: number): OsmBuilding {
  return {
    id,
    osmId: Math.abs(id.split('').reduce((a, c) => a + c.charCodeAt(0), 0)) + 100,
    name: `Building ${id}`,
    category: 'office',
    osmBuildingTag: 'office',
    height: 16,
    levels: 4,
    heightEstimated: true,
    roofShape: 'flat',
    material: 'stone',
    address: null,
    coordinates: [
      [-0.126, 51.503],
      [-0.125, 51.503],
      [-0.125, 51.504],
      [-0.126, 51.504],
    ],
    footprint: [
      [cx - halfSize, cz - halfSize],
      [cx + halfSize, cz - halfSize],
      [cx + halfSize, cz + halfSize],
      [cx - halfSize, cz + halfSize],
    ],
    center: [cx, cz],
    centerLatLon: [-0.1255, 51.5035],
    enterable: true,
    interiorTemplate: null,
    source: 'test',
  };
}

test('vehicle types & physics presets provide realistic differentiated specs', () => {
  const sedan = createDefaultPhysicsConfig('sedan');
  const hatch = createDefaultPhysicsConfig('hatchback');
  const taxi = createDefaultPhysicsConfig('taxi');
  assert.ok(sedan.maxForwardSpeedMps > hatch.maxForwardSpeedMps);
  assert.ok(taxi.massKg > hatch.massKg);
  assert.ok(VEHICLE_PAINT_OPTIONS.length >= 6);
  assert.ok(VEHICLE_PAINT_OPTIONS.some((paint) => paint.id === 'heritage-gold' && paint.hex === 0xd7a52b));
  assert.ok(VEHICLE_WHEEL_FINISHES.length >= 3);
  assert.ok(VEHICLE_TRIM_FINISHES.length >= 2);
  const custom = createDefaultCustomization('racing-green');
  assert.equal(custom.paintId, 'racing-green');
  const goldCab = createDefaultCustomization('heritage-gold');
  assert.equal(goldCab.paintHex, 0xd7a52b);
});

test('five user reference cars build distinct sculpted 3D bodies instead of box-shaped shells', () => {
  const manager = new VehicleRegistryManager();
  const starter = manager.ensurePlayerSedan(LONDON_CHUNK.chunkId, 0, 0, 0);
  assert.equal(starter.modelId, 'amg-gt-r');
  assert.equal(starter.displayName, 'AMG GT R');

  const modelIds = [
    'amg-gt-r',
    'bmw-m4-competition',
    'bmw-m4',
    'bugatti-brouillard',
    'heritage-silver-gt',
  ] as const;
  const expectedProfiles = [
    ['amg-gt-r', 'amg-vertical', 'swept'],
    ['bmw-m4-competition', 'bmw-kidney', 'angular'],
    ['bmw-m4', 'bmw-kidney', 'angular'],
    ['bugatti-brouillard', 'bugatti-horseshoe', 'slim'],
    ['heritage-silver-gt', 'heritage-oval', 'round'],
  ] as const;

  for (let i = 0; i < modelIds.length; i++) {
    const modelId = modelIds[i];
    const profile = getVehicleDesignProfile({ modelId, category: 'sedan' });
    assert.equal(profile.id, expectedProfiles[i][0]);
    assert.equal(profile.grilleStyle, expectedProfiles[i][1]);
    assert.equal(profile.headlightStyle, expectedProfiles[i][2]);

    const vehicle = {
      ...starter,
      id: `reference-car-${modelId}`,
      modelId,
      displayName: profile.id,
      category: 'sedan' as const,
      customization: createDefaultCustomization(
        modelId === 'bugatti-brouillard' ? 'verde-metallic' :
        modelId === 'heritage-silver-gt' ? 'cold-steel' :
        modelId === 'amg-gt-r' ? 'graphite' : 'silver'
      ),
      physics: createDefaultPhysicsConfigForModel(modelId, 'sedan'),
    };
    const rig = createArticulatedVehicleRig(vehicle);

    try {
      const body = rig.root.getObjectByName('vehicle-body-shell') as THREE.Mesh | undefined;
      const cabin = rig.root.getObjectByName('vehicle-sculpted-cabin-roof') as THREE.Mesh | undefined;
      assert.ok(body?.isMesh);
      assert.ok(cabin?.isMesh);
      assert.equal(body.geometry.type, 'BufferGeometry', 'main body must use a sculpted loft mesh, not BoxGeometry');
      assert.equal(cabin.geometry.type, 'BufferGeometry', 'cabin must have a sloped roof/greenhouse mesh');
      assert.ok(body.geometry.getAttribute('position').count > 80, 'body shell should contain a real profile mesh');
      assert.ok(rig.root.getObjectByName('vehicle-headlight-left'));
      assert.ok(rig.root.getObjectByName('vehicle-taillight-left'));
      assert.ok(rig.root.getObjectByName('rear-carbon-diffuser'));
      assert.equal(rig.wheels.length, 4);
      assert.equal(rig.report.wheelCount, 4);
      assert.equal(rig.root.userData.vehicleStyle, modelId);
      assert.ok(rig.materials.body.clearcoat >= 0.9, 'paint should use a clear-coated automotive finish');
      assert.equal(Boolean(rig.spoilerMesh?.visible), profile.defaultWing);
    } finally {
      disposeVehicleRig(rig);
    }
  }

  const requiredTrafficModels = modelIds.every((modelId) => TRAFFIC_MODELS.some((spec) => spec.modelId === modelId));
  assert.equal(requiredTrafficModels, true, 'all five user reference cars must be eligible for ambient traffic');
});

test('far vehicle LOD keeps each reference-car silhouette with a bounded mesh count', () => {
  const manager = new VehicleRegistryManager();
  const starter = manager.ensurePlayerSedan(LONDON_CHUNK.chunkId, 0, 0, 0);
  const modelIds = [
    'amg-gt-r',
    'bmw-m4-competition',
    'bmw-m4',
    'bugatti-brouillard',
    'heritage-silver-gt',
  ] as const;

  for (const modelId of modelIds) {
    const vehicle = {
      ...starter,
      id: `far-reference-${modelId}`,
      modelId,
      displayName: modelId,
      customization: createDefaultCustomization(
        modelId === 'bugatti-brouillard' ? 'verde-metallic' :
        modelId === 'heritage-silver-gt' ? 'cold-steel' :
        modelId === 'amg-gt-r' ? 'graphite' : 'silver'
      ),
      physics: createDefaultPhysicsConfigForModel(modelId, 'sedan'),
      lighting: {
        ...starter.lighting,
        headlights: true,
        tailLights: true,
      },
    };
    const proxy = createFarVehicleVisual(vehicle);
    try {
      assert.equal(proxy.userData.vehicleStyle, modelId);
      const renderMeshes: THREE.Mesh[] = [];
      proxy.traverse((object) => {
        if ((object as THREE.Mesh).isMesh) renderMeshes.push(object as THREE.Mesh);
      });
      assert.ok(renderMeshes.length <= 7, `${modelId} far LOD must use no more than seven mesh draw calls`);
      assert.ok(proxy.children.some((object) => object instanceof THREE.InstancedMesh), 'wheels and lamps should be instanced batches');
      assert.ok(proxy.getObjectByName('far-body-silhouette'));
      assert.ok(proxy.getObjectByName('far-cabin-greenhouse'));

      syncFarVehicleVisual(proxy, { ...vehicle, x: 41, y: 0.2, z: -27, yaw: 1.1 });
      assert.equal(proxy.position.x, 41);
      assert.equal(proxy.position.y, 0.2);
      assert.equal(proxy.position.z, -27);
      assert.ok(Math.abs(proxy.rotation.y - 1.1) < 0.0001);
      const headlightMaterial = proxy.userData.headlightMaterial as THREE.MeshStandardMaterial;
      assert.ok(headlightMaterial.emissiveIntensity > 1);
    } finally {
      disposeFarVehicleVisual(proxy);
    }
  }
});

test('reference car physics profiles have model-specific dimensions and performance', () => {
  const amg = createDefaultPhysicsConfigForModel('amg-gt-r');
  const m4 = createDefaultPhysicsConfigForModel('bmw-m4');
  const bugatti = createDefaultPhysicsConfigForModel('bugatti-brouillard');
  const heritage = createDefaultPhysicsConfigForModel('heritage-silver-gt');
  assert.ok(amg.maxForwardSpeedMps > m4.maxForwardSpeedMps);
  assert.ok(bugatti.maxForwardSpeedMps > amg.maxForwardSpeedMps);
  assert.ok(heritage.maxForwardSpeedMps < m4.maxForwardSpeedMps);
  assert.notEqual(amg.wheelBaseMeters, m4.wheelBaseMeters);
  assert.notEqual(bugatti.halfWidthMeters, heritage.halfWidthMeters);
});

test('OSM road surfaces provide distinct grip, rumble, dust and wet spray profiles', () => {
  assert.equal(normalizeRoadSurface('asphalt'), 'asphalt');
  assert.equal(normalizeRoadSurface('paving_stones'), 'paving-stones');
  assert.equal(normalizeRoadSurface('sett'), 'cobblestone');
  assert.equal(normalizeRoadSurface('fine_gravel'), 'gravel');
  assert.equal(normalizeRoadSurface('mud'), 'mud');

  const asphalt = getRoadSurfaceProfile('asphalt');
  const cobbles = getRoadSurfaceProfile('cobblestone');
  const gravel = getRoadSurfaceProfile('gravel');
  const mud = getRoadSurfaceProfile('mud');
  assert.ok(asphalt.grip > cobbles.grip);
  assert.ok(cobbles.roughness > asphalt.roughness * 5);
  assert.ok(gravel.dust > asphalt.dust * 10);
  assert.ok(mud.grip < gravel.grip);
  assert.ok(getSurfaceParticleStrength('gravel', 'clear').dust > 0.5);
  assert.ok(getSurfaceParticleStrength('asphalt', 'rain').spray > 0.2);
  assert.equal(getSurfaceParticleStrength('gravel', 'rain').dust < 0.05, true);

  const road: OsmRoad = {
    id: 'road-cobble-test',
    osmId: 91001,
    name: null,
    highway: 'residential',
    width: 6,
    surface: 'sett',
    points: [[-30, 0], [30, 0]],
    coordinates: [],
    bridge: false,
  };
  const nearest = findNearestRoadSurface(0, 1.4, [road]);
  assert.ok(nearest);
  assert.equal(nearest.surface, 'cobblestone');
  assert.equal(nearest.isBridge, false);
});

test('vehicle world spatial index limits road and water checks to nearby streamed features', () => {
  const roads: OsmRoad[] = [];
  for (let i = 0; i < 180; i++) {
    const offset = 300 + i * 18;
    roads.push({
      id: `far-road-${i}`,
      osmId: 92000 + i,
      name: null,
      highway: 'residential',
      width: 6,
      surface: 'gravel',
      points: [[offset, offset], [offset + 14, offset]],
      coordinates: [[0, 0], [0.0001, 0]],
      bridge: false,
    });
  }
  const nearbyRoad: OsmRoad = {
    id: 'nearby-road',
    osmId: 91999,
    name: 'Nearby cobbled street',
    highway: 'residential',
    width: 6,
    surface: 'sett',
    points: [[-30, 0], [30, 0]],
    coordinates: [[0, 0], [0.0001, 0]],
    bridge: false,
  };
  roads.push(nearbyRoad);
  const river: OsmArea = {
    id: 'nearby-river-indexed',
    osmId: 93001,
    name: 'Nearby river',
    kind: 'river',
    coordinates: [],
    points: [[-30, -12], [30, -12]],
  };

  const index = new VehicleWorldSpatialIndex(24);
  index.rebuild(roads, [river]);
  assert.ok(index.indexedRoadSegments >= 181);
  assert.ok(index.getNearbyRoadCandidateCount(0, 0, 12) < 8, 'nearby query must not return the full 181-road dataset');
  const nearestSurface = index.findNearestRoadSurface(0, 1);
  assert.ok(nearestSurface);
  assert.equal(nearestSurface.surface, 'cobblestone');
  assert.equal(index.isPointInWater(0, -12), true);
  assert.equal(index.isPointInWater(0, 0), false);
  assert.equal(index.isVehicleFootprintInWater(0, -12, 0, 0.9, 2), true);

  const bridge: OsmRoad = {
    id: 'nearby-bridge',
    osmId: 93002,
    name: 'Bridge over water',
    highway: 'primary',
    width: 8,
    surface: 'asphalt',
    points: [[0, 18], [0, -30]],
    coordinates: [[0, 0], [0.0002, 0]],
    bridge: true,
  };
  index.rebuild([...roads, bridge], [river]);
  assert.equal(index.isVehicleFootprintInWater(0, -12, 0, 0.9, 2), false);
});

test('vehicle footprint collides with mapped river polygons and waterway ribbons but respects holes and bridges', () => {
  const river: OsmArea = {
    id: 'river-test',
    osmId: 91002,
    name: 'Test river',
    kind: 'river',
    coordinates: [],
    footprint: [[-12, -15], [12, -15], [12, -5], [-12, -5]],
    points: [[-12, -15], [12, -15], [12, -5], [-12, -5]],
  };
  assert.equal(isPointInWaterArea(0, -8, [river]), true);
  assert.equal(isPointInWaterArea(0, 0, [river]), false);
  assert.equal(isVehicleFootprintInWater(0, -7, 0, 0.98, 2.32, [river]), true);

  // The Thames collision shape matches the same 94 m centreline mesh seen in London.
  const thames: OsmArea = {
    id: 'london-thames-water-collision',
    osmId: -51000001,
    name: 'River Thames',
    kind: 'thames-river',
    coordinates: [],
    points: [[-100, 0], [100, 0]],
  };
  assert.equal(isPointInWaterArea(0, -30, [thames]), true);
  assert.equal(isPointInWaterArea(0, -48, [thames]), false);
  assert.equal(isVehicleFootprintInWater(0, -30, 0, 0.98, 2.32, [thames]), true);

  const riverRibbon: OsmArea = {
    id: 'river-ribbon-test',
    osmId: 91003,
    name: null,
    kind: 'river',
    coordinates: [],
    points: [[-25, -5], [25, -5]],
  };
  assert.equal(isPointInWaterArea(0, -10, [riverRibbon]), true);
  assert.equal(isVehicleFootprintInWater(0, -10, 0, 0.9, 2, [riverRibbon]), true);

  const courtyardWater: OsmArea = {
    id: 'water-with-island-hole',
    osmId: 91004,
    name: null,
    kind: 'lake',
    coordinates: [],
    footprint: [[-12, -12], [12, -12], [12, 12], [-12, 12]],
    holes: [[[-4, -4], [4, -4], [4, 4], [-4, 4]]],
  };
  assert.equal(isPointInWaterArea(0, 0, [courtyardWater]), false);
  assert.equal(isVehicleFootprintInWater(0, 0, 0, 0.35, 0.7, [courtyardWater]), false);

  const bridge: OsmRoad = {
    id: 'bridge-test',
    osmId: 91005,
    name: 'Mapped bridge',
    highway: 'primary',
    width: 7,
    surface: 'asphalt',
    points: [[0, 20], [0, -20]],
    coordinates: [],
    bridge: true,
  };
  assert.equal(isVehicleFootprintInWater(0, -8, 0, 0.98, 2.32, [river], [bridge]), false);
});

test('player vehicle stops at the mapped river edge instead of driving through water', () => {
  const manager = new VehicleRegistryManager();
  const car = manager.ensurePlayerSedan(LONDON_CHUNK.chunkId, 0, 0, 0);
  manager.enterVehicle(car.id, 'player');
  const water: OsmArea = {
    id: 'river-ahead',
    osmId: 91006,
    name: null,
    kind: 'river',
    coordinates: [],
    footprint: [[-20, -16], [20, -16], [20, -5], [-20, -5]],
    points: [[-20, -16], [20, -16], [20, -5], [-20, -5]],
  };
  const grid = buildGrid([]);
  let collidedWater = false;
  for (let i = 0; i < 90; i++) {
    const outcome = stepVehiclePhysics(
      car,
      { throttle: 1, brake: 0, steer: 0, handbrake: false },
      grid,
      [],
      500,
      1 / 30,
      [water],
      []
    );
    collidedWater = collidedWater || outcome.collidedWater;
  }
  assert.equal(collidedWater, true);
  assert.ok(car.z > -5 + car.physics.halfLengthMeters * 0.8, 'the car must stop before its front enters the river');
  assert.equal(car.speedMps, 0);
});

test('vehicle registry prevents duplicate spawns, enforces single occupancy, and cleans chunk unload', () => {
  const manager = new VehicleRegistryManager();
  const s1 = manager.ensurePlayerSedan(LONDON_CHUNK.chunkId, 4, 8, 0.2);
  const s2 = manager.ensurePlayerSedan(LONDON_CHUNK.chunkId, 5, 9, 0.2);
  assert.equal(s1, s2);
  assert.equal(manager.size, 1);
  assert.equal(s1.modelId, 'amg-gt-r');

  assert.equal(manager.enterVehicle(PLAYER_PRIMARY_VEHICLE_ID, 'player'), true);
  // Second driver attempt rejected while already occupied
  assert.equal(manager.enterVehicle(PLAYER_PRIMARY_VEHICLE_ID, 'npc-1'), false);

  // Register ambient traffic car in chunk B and unload chunk B while keeping persistent primary sedan
  manager.registerVehicle({
    ...s1,
    id: 'traffic-b-1',
    chunkId: 'chunk-b',
    persistent: false,
    occupancy: 'npc',
    driverId: 'driver-b',
  });
  const removed = manager.unloadChunkVehicles('chunk-b');
  assert.deepEqual(removed, ['traffic-b-1']);
  assert.ok(manager.getVehicle(PLAYER_PRIMARY_VEHICLE_ID));

  // Unloading current chunk while player is driving MUST NOT evict the active vehicle
  const removedCurrent = manager.unloadChunkVehicles(LONDON_CHUNK.chunkId);
  assert.deepEqual(removedCurrent, []);
  assert.ok(manager.getActivePlayerVehicle());
});

test('vehicle physics handles acceleration, steering, reverse, handbrake, wheel spin, and building collision', () => {
  const manager = new VehicleRegistryManager();
  const car = manager.ensurePlayerSedan(LONDON_CHUNK.chunkId, 0, 0, 0);
  manager.enterVehicle(car.id, 'player');
  const wall = makeBuilding('wall-ahead', 0, -14, 4);
  const grid = buildGrid([wall]);

  // Accelerate forward toward -Z
  for (let i = 0; i < 30; i++) {
    stepVehiclePhysics(car, { throttle: 1, brake: 0, steer: 0, handbrake: false }, grid, [], 500, 1 / 30);
  }
  assert.ok(car.speedMps > 3.5);
  assert.ok(car.wheelSpinRad > 1);
  assert.equal(car.gear, 'D');
  assert.ok(car.z < -2);

  // Drive straight into building footprint -> car must stop/rebound and stay outside wall
  for (let i = 0; i < 120; i++) {
    stepVehiclePhysics(car, { throttle: 1, brake: 0, steer: 0, handbrake: false }, grid, [], 500, 1 / 30);
  }
  assert.equal(
    checkVehicleBuildingCollision(car.x, car.z, car.yaw, car.physics.halfWidthMeters, car.physics.halfLengthMeters, grid),
    null
  );

  // Handbrake locks speed smoothly to zero & lights brake indicator
  car.x = 20;
  car.z = 20;
  car.speedMps = 6;
  for (let i = 0; i < 35; i++) {
    stepVehiclePhysics(car, { throttle: 0, brake: 0, steer: 0, handbrake: true }, buildGrid([]), [], 500, 1 / 30);
  }
  assert.equal(car.speedMps, 0);
  assert.equal(car.lighting.brakeLights, true);

  // Reverse gear engages from rest
  for (let i = 0; i < 25; i++) {
    stepVehiclePhysics(car, { throttle: 0, brake: 1, steer: -0.6, handbrake: false }, buildGrid([]), [], 500, 1 / 30);
  }
  assert.ok(car.speedMps < -1);
  assert.equal(car.gear, 'R');
  assert.equal(car.lighting.reverseLights, true);
  assert.ok(Math.abs(car.yaw) > 0.05);
});

test('safe exit position avoids blocked door sides and chooses open clearance', () => {
  const manager = new VehicleRegistryManager();
  const car = manager.ensurePlayerSedan(LONDON_CHUNK.chunkId, 0, 0, 0);
  // Place a building tightly along the left (-X) side of the car at x=-2.4
  const leftWall = makeBuilding('left-wall', -2.6, 0, 1.4);
  const grid = buildGrid([leftWall]);
  const exit = resolveSafeVehicleExitPosition(car, grid, [car]);
  assert.ok(exit);
  // Must choose +X (right passenger side) or front/rear rather than left wall x=-2.15
  assert.ok(exit.x > -1.0);
});

test('road-aware traffic controller plans connected drivable routes on LONDON_CHUNK and respects following distance & LOD', () => {
  const roadGraph = new RoadNavigationGraph();
  roadGraph.addRoads(LONDON_CHUNK.roads, LONDON_CHUNK.chunkId);
  const grid = buildGrid(LONDON_CHUNK.buildings);

  const drivableEdges = getDrivableRoadEdges(roadGraph);
  assert.ok(drivableEdges.length > 0);
  assert.ok(getHighwaySpeedLimitMps('primary') > getHighwaySpeedLimitMps('living_street'));

  const firstEdge = drivableEdges[0];
  const patrol = buildConnectedTrafficRoute(firstEdge.fromNodeId, roadGraph, 42, 10);
  assert.ok(patrol.length >= 2);
  const explicitRoute = planVehicleRoadRoute(firstEdge.fromNodeId, firstEdge.toNodeId, roadGraph);
  assert.ok(explicitRoute.length >= 2);

  const trafficCtrl = new VehicleTrafficController(6);
  const vehicles = trafficCtrl.createTrafficVehiclesForChunk(
    LONDON_CHUNK,
    roadGraph,
    grid,
    0,
    0,
    18 * 60,
    'fog'
  );
  assert.ok(vehicles.length > 0 && vehicles.length <= 6);
  assert.ok(vehicles.every((v) => v.occupancy === 'npc' && v.routeNodeIds.length >= 2));

  // Verify night-time headlight activation and LOD classification
  const stepStats = trafficCtrl.stepTraffic({
    dt: 0.05,
    gameTimeMinutes: 22 * 60,
    weather: 'fog',
    playerX: vehicles[0].x + 5,
    playerZ: vehicles[0].z + 5,
    playerVehicleId: null,
    allVehicles: vehicles,
    roadGraph,
    buildingGrid: grid,
  });
  assert.equal(vehicles[0].lod, 'NEAR');
  assert.equal(vehicles[0].lighting.headlights, true);
  assert.ok(stepStats.nearCount >= 1);
});

test('parked traffic places two or three complete cars on each eligible nearby real road and stays stationary', () => {
  const roadGraph = new RoadNavigationGraph();
  roadGraph.addRoads(LONDON_CHUNK.roads, LONDON_CHUNK.chunkId);
  const drivableRoadIds = new Set(getDrivableRoadEdges(roadGraph).map((edge) => edge.roadId));
  const road = LONDON_CHUNK.roads.find((candidate) => {
    if (
      candidate.points.length < 2 ||
      candidate.isPedestrian ||
      candidate.isCycleway ||
      !drivableRoadIds.has(candidate.sourceRoadId ?? candidate.id)
    ) return false;
    const length = candidate.points.slice(1).reduce(
      (sum, point, index) => sum + Math.hypot(
        point[0] - candidate.points[index][0],
        point[1] - candidate.points[index][1]
      ),
      0
    );
    return length >= 28;
  });
  assert.ok(road, 'test fixture must contain a real drivable OSM street');
  const midpoint = road.points[Math.floor(road.points.length / 2)];
  const emptyGrid = buildGrid([]);
  const parked = createParkedVehiclesForChunk(
    { ...LONDON_CHUNK, roads: [road] },
    roadGraph,
    emptyGrid,
    midpoint[0] + 45,
    midpoint[1] + 45,
    12 * 60,
    'clear',
    [],
    { radiusMeters: 180, maxVehicles: 8, playerClearanceMeters: 8 }
  );

  assert.ok(parked.length >= 2, 'one eligible road should receive at least two parked vehicles');
  assert.ok(parked.length <= 3, 'one eligible road should receive no more than three parked vehicles');
  assert.ok(parked.every((vehicle) =>
    vehicle.parked &&
    vehicle.occupancy === 'none' &&
    vehicle.driverId === null &&
    vehicle.gear === 'P' &&
    vehicle.engineRunning === false &&
    vehicle.routeNodeIds.length === 0
  ));

  const initial = parked.map((vehicle) => ({ x: vehicle.x, z: vehicle.z }));
  const traffic = new VehicleTrafficController(32);
  traffic.stepTraffic({
    dt: 1 / 30,
    gameTimeMinutes: 12 * 60,
    weather: 'clear',
    playerX: midpoint[0] + 45,
    playerZ: midpoint[1] + 45,
    playerVehicleId: null,
    allVehicles: parked,
    roadGraph,
    buildingGrid: emptyGrid,
  });
  parked.forEach((vehicle, index) => {
    assert.equal(vehicle.x, initial[index].x);
    assert.equal(vehicle.z, initial[index].z);
  });
  assert.ok(traffic.computeDesiredTrafficCount(12 * 60, 'clear') >= 24);
});

test('vehicle customization and save/load persistence roundtrip preserves paint, wheels, and safe position', () => {
  const manager = new VehicleRegistryManager();
  const car = manager.ensurePlayerSedan(LONDON_CHUNK.chunkId, 12, -18, 0.75, true);
  manager.enterVehicle(car.id, 'player');
  manager.applyCustomization(car.id, {
    paintId: 'racing-green',
    wheelFinishId: 'brass',
    trimFinishId: 'shadowline',
    spoilerEnabled: true,
  });
  manager.toggleHeadlights(car.id); // toggles from true -> false
  manager.toggleHeadlights(car.id); // false -> true

  const exported = manager.exportPersistedVehicles(LONDON_CHUNK.origin.lat, LONDON_CHUNK.origin.lon);
  assert.equal(exported.length, 1);
  assert.equal(exported[0].customization.paintId, 'racing-green');
  assert.equal(exported[0].customization.spoilerEnabled, true);
  assert.equal(exported[0].headlights, true);
  assert.equal(exported[0].occupiedByPlayer, true);

  // Restore into a fresh manager
  const restoredMgr = new VehicleRegistryManager();
  const grid = buildGrid([]);
  const count = restoredMgr.importPersistedVehicles(
    exported,
    LONDON_CHUNK.origin.lat,
    LONDON_CHUNK.origin.lon,
    LONDON_CHUNK.chunkId,
    grid
  );
  assert.equal(count, 1);
  const restored = restoredMgr.getVehicle(PLAYER_PRIMARY_VEHICLE_ID)!;
  assert.equal(restored.customization.paintId, 'racing-green');
  assert.equal(restored.customization.wheelFinishId, 'brass');
  assert.equal(restored.customization.spoilerEnabled, true);
  assert.ok(Math.abs(restored.x - 12) < 0.1);
  assert.ok(Math.abs(restored.z - -18) < 0.1);
  assert.equal(restoredMgr.getActivePlayerVehicleId(), PLAYER_PRIMARY_VEHICLE_ID);
});

test('public transport contracts honestly report unimplemented modal assets without fake functionality', () => {
  assert.ok(PUBLIC_TRANSPORT_CONTRACTS.length === 3);
  for (const contract of PUBLIC_TRANSPORT_CONTRACTS) {
    assert.equal(contract.assetAvailable, false);
    assert.ok(contract.unavailableReason && contract.unavailableReason.length > 0);
  }
});
