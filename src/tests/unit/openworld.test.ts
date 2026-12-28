import test from 'node:test';
import assert from 'node:assert/strict';
import type { OsmBuilding, OsmRoad } from '../../shared/types/atlas';
import {
  BRITISH_NATIONAL_GRID,
  createLocalTangentProjection,
  isInsideGreatBritain,
  isValidGeoBounds,
  isValidWgs84LatLon,
  projectToLocalMeters,
  selectProjectionForLocation,
  unprojectFromLocalMeters,
} from '../../geospatial/projections';
import { polygonBounds2D, SpatialHashGrid } from '../../geospatial/spatialIndex';
import { findCollidingBuildingIndexed, pointInPolygonWithHoles } from '../../geospatial/transforms';
import {
  makeStableNodeId,
  RoadNavigationGraph,
  segmentIntersection2D,
} from '../../geospatial/roadGraph';
import {
  computeChunkIntegrityHash,
  convertFeaturesToWorldChunk,
  detectGeographicFormat,
  parseGeoJsonSeqText,
  validateWorldChunkData,
} from '../../geospatial/ingestion';
import {
  ChunkStreamManager,
  getPlatformStreamingBudget,
} from '../../geospatial/chunkStreamManager';
import {
  buildRegionAvailabilityTree,
  evaluateChunkAvailability,
} from '../../geospatial/regionAvailability';
import {
  deduplicateByOsmId,
  reprojectChunkToOrigin,
} from '../../geospatial/streaming';
import { ALL_CHUNKS_LIST, getChunkById, WORLD_MANIFEST } from '../../geospatial/worldRegistry';

test('WGS84 validation and British National Grid (EPSG:27700) projection accuracy', () => {
  assert.equal(isValidWgs84LatLon(51.50385, -0.1258), true);
  assert.equal(isValidWgs84LatLon(91, 0), false);
  assert.equal(isValidWgs84LatLon(51.5, 181), false);
  assert.equal(isValidWgs84LatLon(Number.NaN, -0.12), false);
  assert.equal(isValidGeoBounds({ south: 51.5, west: -0.2, north: 51.6, east: -0.1 }), true);
  assert.equal(isValidGeoBounds({ south: 51.6, west: -0.2, north: 51.5, east: -0.1 }), false);

  assert.equal(isInsideGreatBritain(51.50385, -0.1258), true);
  assert.equal(isInsideGreatBritain(55.9486, -3.1999), true);
  assert.equal(isInsideGreatBritain(48.8566, 2.3522), false);

  // Official Ordnance Survey Caister Water Tower benchmark (52.657977N, 1.716038E -> 651409.903E, 313177.270N; <2m at h=0)
  const caisterBng = BRITISH_NATIONAL_GRID.forward(52.657977, 1.716038);
  assert.ok(Math.abs(caisterBng.x - 651409.903) < 2, `Caister easting: ${caisterBng.x}`);
  assert.ok(Math.abs(caisterBng.y - 313177.27) < 2, `Caister northing: ${caisterBng.y}`);

  const greenwichBng = BRITISH_NATIONAL_GRID.forward(51.4769, 0.0);
  const greenwichInv = BRITISH_NATIONAL_GRID.inverse(greenwichBng.x, greenwichBng.y);
  assert.ok(Math.abs(greenwichInv.lat - 51.4769) < 1e-4);
  assert.ok(Math.abs(greenwichInv.lon - 0.0) < 1e-4);

  const edinburghBng = BRITISH_NATIONAL_GRID.forward(55.9486, -3.1999);
  const edinburghInv = BRITISH_NATIONAL_GRID.inverse(edinburghBng.x, edinburghBng.y);
  assert.ok(Math.abs(edinburghInv.lat - 55.9486) < 1e-4);
  assert.ok(Math.abs(edinburghInv.lon - -3.1999) < 1e-4);

  // Round-trip local meters in Great Britain uses EPSG:27700
  assert.equal(selectProjectionForLocation(51.50385, -0.1258).epsgCode, 'EPSG:27700');
  const local = projectToLocalMeters(51.5077, -0.1262, 51.50385, -0.1258);
  assert.ok(local.z < -400 && local.z > -450, `Expected ~428m north (-Z), got ${local.z}`);
  const back = unprojectFromLocalMeters(local.x, local.z, 51.50385, -0.1258);
  assert.ok(Math.abs(back.lat - 51.5077) < 1e-5);
  assert.ok(Math.abs(back.lon - -0.1262) < 1e-5);

  // Outside Great Britain falls back to ellipsoidal local tangent plane
  const parisProj = selectProjectionForLocation(48.8566, 2.3522);
  assert.equal(parisProj.epsgCode, 'LOCAL_WGS84_TANGENT');
  const tangent = createLocalTangentProjection(48.8566, 2.3522);
  const p = tangent.forward(48.8576, 2.3532);
  const pBack = tangent.inverse(p.x, p.y);
  assert.ok(Math.abs(pBack.lat - 48.8576) < 1e-6);
  assert.ok(Math.abs(pBack.lon - 2.3532) < 1e-6);
  assert.throws(() => BRITISH_NATIONAL_GRID.forward(999, 0), RangeError);
});

test('SpatialHashGrid indexing and hole-aware building collision detection', () => {
  const outer: Array<[number, number]> = [
    [-20, -20],
    [20, -20],
    [20, 20],
    [-20, 20],
  ];
  const courtyardHole: Array<[number, number]> = [
    [-8, -8],
    [8, -8],
    [8, 8],
    [-8, 8],
  ];

  // Point inside courtyard hole is NOT inside solid footprint
  assert.equal(pointInPolygonWithHoles(0, 0, outer, [courtyardHole]), false);
  // Point inside outer wall ring IS inside solid footprint
  assert.equal(pointInPolygonWithHoles(14, 0, outer, [courtyardHole]), true);

  const bldg: OsmBuilding = {
    id: 'b-courtyard',
    osmId: 999001,
    name: 'Courtyard House',
    category: 'civic',
    osmBuildingTag: 'civic',
    height: 18,
    levels: 4,
    heightEstimated: false,
    roofShape: 'flat',
    material: 'stone',
    address: null,
    enterable: true,
    interiorTemplate: 'office',
    source: 'unit-test',
    coordinates: [
      [-0.0003, 51.5],
      [0.0003, 51.5],
      [0.0003, 51.5003],
      [-0.0003, 51.5003],
    ],
    footprint: outer,
    holes: [courtyardHole],
    center: [0, 0],
    centerLatLon: [0, 51.50015],
    entranceLatLon: [51.5002, 0],
  };

  const grid = new SpatialHashGrid<OsmBuilding>(24);
  grid.insert(bldg, polygonBounds2D(outer, 2));
  assert.equal(grid.size, 1);
  assert.ok(grid.cellCount >= 1);
  assert.equal(grid.queryRadius(14, 0, 2).length, 1);
  assert.equal(grid.queryRadius(200, 200, 5).length, 0);

  // Solid wall ring collides, interior courtyard does not
  assert.equal(findCollidingBuildingIndexed(14, 0, 0.7, grid)?.id, 'b-courtyard');
  assert.equal(findCollidingBuildingIndexed(0, 0, 0.7, grid), null);

  grid.remove(bldg);
  assert.equal(grid.size, 0);
  assert.equal(grid.cellCount, 0);
});

test('RoadNavigationGraph intersection splitting, layer isolation, oneway A*, and serialization', () => {
  assert.equal(
    makeStableNodeId(51.5038501, -0.1258002, 0),
    makeStableNodeId(51.5038504, -0.1258001, 0)
  );
  assert.ok(segmentIntersection2D(-10, 0, 10, 0, 0, -10, 0, 10) !== null);

  const graph = new RoadNavigationGraph();
  const roadA: OsmRoad = {
    id: 'r-ew',
    osmId: 1001,
    name: 'East West Way',
    highway: 'secondary',
    width: 9,
    surface: 'asphalt',
    oneway: 'yes',
    layer: 0,
    coordinates: [
      [-0.001, 51.5],
      [0.001, 51.5],
    ],
    points: [
      [-50, 0],
      [50, 0],
    ],
  };
  const roadB: OsmRoad = {
    id: 'r-ns',
    osmId: 1002,
    name: 'North South Ave',
    highway: 'residential',
    width: 7,
    surface: 'asphalt',
    layer: 0,
    coordinates: [
      [0, 51.4995],
      [0, 51.5005],
    ],
    points: [
      [0, -50],
      [0, 50],
    ],
  };
  const bridgeRoad: OsmRoad = {
    id: 'r-bridge',
    osmId: 1003,
    name: 'Elevated Overpass',
    highway: 'primary',
    width: 10,
    surface: 'asphalt',
    bridge: true,
    layer: 1,
    coordinates: [
      [-0.0005, 51.4995],
      [0.0005, 51.5005],
    ],
    points: [
      [-25, -50],
      [25, 50],
    ],
  };

  const added = graph.addRoads([roadA, roadB, bridgeRoad], 'chunk-a');
  assert.ok(added.nodesAdded >= 6);
  // Same-layer intersection at (0,0) splits both roadA & roadB into 4 edges meeting at a junction node
  assert.ok(added.junctions >= 1, `Expected at least 1 junction, got ${added.junctions}`);

  // Bridge (layer 1) must NOT share a junction with layer 0
  const bridgeNodes = graph.getAllNodes().filter((n) => n.layer === 1);
  assert.equal(bridgeNodes.length, 2);
  assert.equal(bridgeNodes.every((n) => !n.isJunction), true);

  // Oneway routing: eastbound succeeds for vehicles, westbound blocked for vehicles but allowed for pedestrians
  const west = graph.findNearestNode(-50, 0, 5, 'vehicle')!.node;
  const east = graph.findNearestNode(50, 0, 5, 'vehicle')!.node;
  assert.ok(graph.findPath(west.id, east.id, 'vehicle') !== null);
  assert.equal(graph.findPath(east.id, west.id, 'vehicle'), null);
  assert.ok(graph.findPath(east.id, west.id, 'pedestrian') !== null);

  // Cross-chunk stitching shares identical junction node ID
  const roadC: OsmRoad = {
    id: 'r-cont',
    osmId: 1004,
    name: 'East Extension',
    highway: 'secondary',
    width: 9,
    surface: 'asphalt',
    coordinates: [
      [0.001, 51.5],
      [0.002, 51.5],
    ],
    points: [
      [50, 0],
      [100, 0],
    ],
  };
  graph.addRoads([roadC], 'chunk-b');
  const farEast = graph.findNearestNode(100, 0, 5, 'vehicle')!.node;
  const stitchedPath = graph.findPath(west.id, farEast.id, 'vehicle');
  assert.ok(stitchedPath !== null && stitchedPath.nodeIds.length >= 3);

  // Round-trip serialization preserves topology
  const copy = RoadNavigationGraph.deserialize(graph.serialize());
  assert.equal(copy.nodeCount, graph.nodeCount);
  assert.equal(copy.edgeCount, graph.edgeCount);

  // Removing chunk-b leaves chunk-a intact
  graph.removeChunk('chunk-b');
  assert.equal(graph.findNearestNode(100, 0, 5, 'any'), null);
  assert.ok(graph.findNearestNode(50, 0, 5, 'any') !== null);
});

test('ingestion pipeline detects formats, extracts holes/MultiPolygons, deduplicates, and validates ownership', () => {
  assert.equal(
    detectGeographicFormat('{"type":"FeatureCollection","features":[]}'),
    'geojson'
  );
  assert.equal(
    detectGeographicFormat('\u001e{"type":"Feature","geometry":{"type":"Point","coordinates":[0,0]}}\n'),
    'geojsonseq-ndjson'
  );
  assert.equal(
    detectGeographicFormat('{"chunkId":"x","buildings":[],"roads":[]}'),
    'world-chunk'
  );

  const ndjson = [
    '\u001e' +
      JSON.stringify({
        osmId: 5001,
        category: 'building',
        tags: { building: 'office', name: 'Test Courtyard', 'building:levels': '5' },
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [-0.126, 51.503],
              [-0.1255, 51.503],
              [-0.1255, 51.5034],
              [-0.126, 51.5034],
              [-0.126, 51.503],
            ],
            [
              [-0.12585, 51.5031],
              [-0.12565, 51.5031],
              [-0.12565, 51.5033],
              [-0.12585, 51.5033],
              [-0.12585, 51.5031],
            ],
          ],
        },
      }),
    JSON.stringify({
      osmId: 5001, // Duplicate should be dropped
      category: 'building',
      tags: { building: 'office' },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [-0.126, 51.503],
            [-0.1255, 51.503],
            [-0.1255, 51.5034],
            [-0.126, 51.5034],
            [-0.126, 51.503],
          ],
        ],
      },
    }),
    JSON.stringify({
      osmId: 5002, // Outside chunk bounds — deterministic anchor ownership excludes it
      category: 'building',
      tags: { building: 'yes' },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [-0.11, 51.52],
            [-0.1095, 51.52],
            [-0.1095, 51.5204],
            [-0.11, 51.5204],
            [-0.11, 51.52],
          ],
        ],
      },
    }),
    JSON.stringify({
      osmId: 6001,
      category: 'road',
      tags: { highway: 'primary', name: 'Whitehall', oneway: 'yes' },
      geometry: {
        type: 'LineString',
        coordinates: [
          [-0.1262, 51.501],
          [-0.1262, 51.507],
        ],
      },
    }),
    JSON.stringify({
      osmId: -1, // Invalid osmId — skipped with issue
      category: 'poi',
      geometry: { type: 'Point', coordinates: [-0.126, 51.503] },
    }),
    'not valid json',
  ].join('\n');

  const parsed = parseGeoJsonSeqText(ndjson);
  assert.equal(parsed.skippedLines, 1);
  assert.equal(parsed.features.length, 5);

  const report = convertFeaturesToWorldChunk({
    chunkId: 'test-whitehall',
    regionId: 'england',
    city: 'London',
    district: 'Whitehall',
    displayName: 'Test Whitehall',
    bounds: { south: 51.502, west: -0.127, north: 51.505, east: -0.124 },
    features: parsed.features,
    source: 'unit-test',
    datasetVersion: '1.0.0',
  });

  assert.equal(report.chunk.buildings.length, 1);
  assert.equal(report.chunk.buildings[0].holes?.length, 1);
  assert.equal(report.chunk.buildings[0].height > 0, true);
  assert.equal(report.duplicatesRemoved, 1);
  assert.equal(report.issues.length, 1);
  // Road crossing north/south bounds is retained via segment-vs-AABB intersection and keeps sourceRoadId
  assert.equal(report.chunk.roads.length, 1);
  assert.equal(report.chunk.roads[0].sourceRoadId, 'r_6001');
  assert.equal(report.chunk.roads[0].oneway, 'yes');
  assert.equal(report.chunk.metadata.projectionEpsg, 'EPSG:27700');
  assert.equal(report.chunk.metadata.integrityHash, computeChunkIntegrityHash(report.chunk));
  assert.equal(validateWorldChunkData(report.chunk).valid, true);
});

test('ChunkStreamManager lifecycle, budgets, failure retry limit, and Whitehall -> Trafalgar handoff', async () => {
  const whitehall = getChunkById('england-london-whitehall');
  const trafalgar = getChunkById('england-london-trafalgar');

  const winBudget = getPlatformStreamingBudget('windows', 600);
  const webBudget = getPlatformStreamingBudget('browser', 600);
  assert.ok(winBudget.maxActiveChunks > webBudget.maxActiveChunks);
  assert.ok(winBudget.loadRadiusMeters > webBudget.loadRadiusMeters);

  const loaded: string[] = [];
  const unloaded: string[] = [];
  let activeChanged: string | null = null;
  let loadAttempts = 0;

  const manager = new ChunkStreamManager(webBudget, {
    loadChunkAsync: async (chunkId) => {
      loadAttempts++;
      if (chunkId === trafalgar.chunkId) return trafalgar;
      return null;
    },
    onChunkLoaded: (c) => loaded.push(c.chunkId),
    onChunkUnload: (id) => unloaded.push(id),
    onActiveChunkChanged: (id) => {
      activeChanged = id;
    },
  });
  manager.setCatalog([whitehall, trafalgar]);
  manager.markLoaded(whitehall.chunkId, true);
  assert.equal(manager.getState(whitehall.chunkId), 'ACTIVE');

  // Player in Whitehall heading north triggers async streaming of Trafalgar Square
  const step1 = manager.update(51.5055, -0.126, 8, 0);
  assert.ok(step1.queuedIds.includes(trafalgar.chunkId));
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(loaded.includes(trafalgar.chunkId));
  assert.equal(manager.getState(trafalgar.chunkId), 'LOADED');

  // Player walks north across boundary into Trafalgar Square -> seamless ACTIVE handoff
  const step2 = manager.update(51.5076, -0.1262, 5, 0);
  assert.equal(step2.activeChangedTo, trafalgar.chunkId);
  assert.equal(activeChanged, trafalgar.chunkId);
  assert.equal(manager.getState(trafalgar.chunkId), 'ACTIVE');
  assert.equal(manager.getState(whitehall.chunkId), 'LOADED');

  // Player jumps far away (Edinburgh) -> distant Whitehall unloads
  const step3 = manager.update(55.9486, -3.1999, 0, 0);
  assert.ok(step3.unloadedIds.includes(whitehall.chunkId));
  assert.ok(unloaded.includes(whitehall.chunkId));
  assert.equal(manager.getState(whitehall.chunkId), 'UNLOADED');
  assert.ok(loadAttempts >= 1);

  // Failure + retry cap check
  const failMgr = new ChunkStreamManager(
    { ...webBudget, maxRetries: 2 },
    {
      loadChunkAsync: async () => {
        throw new Error('Network unavailable');
      },
      onChunkLoaded: () => {},
      onChunkUnload: () => {},
    }
  );
  failMgr.setCatalog([trafalgar]);
  failMgr.update(trafalgar.origin.lat, trafalgar.origin.lon);
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(failMgr.getState(trafalgar.chunkId), 'FAILED');
  failMgr.update(trafalgar.origin.lat, trafalgar.origin.lon);
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(failMgr.getState(trafalgar.chunkId), 'FAILED');
  failMgr.resetFailed(trafalgar.chunkId);
  assert.equal(failMgr.getState(trafalgar.chunkId), 'UNLOADED');
});

test('all 8 real bundled OSM chunks validate, overlap cleanly, and report truthful availability', () => {
  assert.equal(ALL_CHUNKS_LIST.length, 8);
  assert.equal(WORLD_MANIFEST.schemaVersion, '1.1.0');

  for (const chunk of ALL_CHUNKS_LIST) {
    const val = validateWorldChunkData(chunk);
    assert.equal(val.valid, true, `${chunk.chunkId} invalid: ${val.errors.join(', ')}`);
    assert.equal(evaluateChunkAvailability(chunk), 'PLAYABLE');
  }

  const tree = buildRegionAvailabilityTree(ALL_CHUNKS_LIST);
  const eng = tree.find((n) => n.id === 'country-england');
  const sco = tree.find((n) => n.id === 'country-scotland');
  assert.equal(eng?.state, 'DISCOVERED');
  assert.equal(sco?.state, 'DISCOVERED');
  assert.equal(eng?.playableChunkIds.length, 5);
  assert.equal(sco?.playableChunkIds.length, 3);

  // Verify Whitehall + Trafalgar Square merge & deduplicate cleanly in Whitehall's origin frame
  const whitehall = getChunkById('england-london-whitehall');
  const trafalgar = getChunkById('england-london-trafalgar');
  const reprojTraf = reprojectChunkToOrigin(trafalgar, whitehall.origin.lat, whitehall.origin.lon);
  const seen = new Set(whitehall.buildings.map((b) => b.osmId));
  const merged = deduplicateByOsmId(reprojTraf.buildings, seen);
  assert.ok(merged.unique.length > 100, `Expected >100 unique Trafalgar buildings, got ${merged.unique.length}`);
  assert.equal(
    merged.unique.some((b) => seen.has(b.osmId)),
    false,
    'Merged adjacent chunks must contain zero duplicate building osmIds'
  );
});
