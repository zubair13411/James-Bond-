import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { getCityIdentityProfile, getCityNpcName, getCityPedestrianRole } from '../../game/world/cityIdentity';
import { fetchNearbyOsmChunk, fetchTerrainElevationGrid, NearbyOsmChunkError } from '../../../workers/api/worldOnDemand';
import { validateWorldChunkData } from '../../geospatial/ingestion';
import { buildTerrainForChunk } from '../../game/world/terrainGenerator';
import { buildSectorCacheKey, readWorldSectorCache, writeWorldSectorCache, WORLD_SECTOR_CACHE_TTL_SECONDS } from '../../../workers/api/sectorCache';
import { isValidBakedTerrainGrid } from '../../../scripts/geography/bake-bundled-dem';

const edinburghElements = [
  {
    type: 'way',
    id: 501,
    tags: { building: 'yes', name: 'Old Town Test House', 'building:levels': '3' },
    geometry: [
      { lat: 55.9501, lon: -3.1920 },
      { lat: 55.9501, lon: -3.1916 },
      { lat: 55.9504, lon: -3.1916 },
      { lat: 55.9504, lon: -3.1920 },
      { lat: 55.9501, lon: -3.1920 },
    ],
  },
  {
    type: 'way',
    id: 502,
    tags: { highway: 'residential', name: 'Fictional Test Lane', surface: 'asphalt' },
    geometry: [
      { lat: 55.9499, lon: -3.1922 },
      { lat: 55.9505, lon: -3.1913 },
    ],
  },
  {
    type: 'way',
    id: 503,
    tags: { leisure: 'park', name: 'Riverside Green' },
    geometry: [
      { lat: 55.9505, lon: -3.1922 },
      { lat: 55.9505, lon: -3.1917 },
      { lat: 55.9508, lon: -3.1917 },
      { lat: 55.9508, lon: -3.1922 },
      { lat: 55.9505, lon: -3.1922 },
    ],
  },
  {
    type: 'node',
    id: 504,
    lat: 55.9502,
    lon: -3.1918,
    tags: { amenity: 'cafe', name: 'Test Coffee Room' },
  },
];

test('UK city identity profiles provide distinct architecture, landscape and population character', () => {
  const london = getCityIdentityProfile('London', 'england');
  const edinburgh = getCityIdentityProfile('Edinburgh', 'scotland');
  const manchester = getCityIdentityProfile('Manchester', 'england');
  const cotswolds = getCityIdentityProfile('Bourton-on-the-Water', 'england');
  const inverness = getCityIdentityProfile('Inverness', 'scotland');

  assert.equal(london.id, 'london');
  assert.equal(edinburgh.id, 'edinburgh');
  assert.equal(manchester.id, 'manchester');
  assert.equal(cotswolds.id, 'cotswolds');
  assert.equal(inverness.id, 'inverness');
  assert.notDeepEqual(london.facadeMaterials, edinburgh.facadeMaterials);
  assert.notDeepEqual(manchester.treeSpecies, cotswolds.treeSpecies);
  assert.ok(london.lampBudget > cotswolds.lampBudget);
  assert.ok(london.parkTreeCount < cotswolds.parkTreeCount);
  assert.ok(london.pedestrianNames.length >= 8);
  assert.ok(edinburgh.pedestrianRoles.commercial.length >= 3);

  assert.equal(getCityNpcName('Edinburgh', 'scotland', 0), 'Isla Fraser');
  assert.equal(getCityPedestrianRole('Manchester', 'england', 'commercial', 0), 'Market Trader');
});

test('live Overpass response is converted into a validated playable local OSM chunk', async () => {
  let overpassUrl = '';
  let requestedBody = '';
  const mockFetch: typeof fetch = async (input, init) => {
    const requestedUrl = String(input);
    if (requestedUrl.startsWith('https://api.opentopodata.org/')) {
      const locations = new URL(requestedUrl).searchParams.get('locations')?.split('|') ?? [];
      return new Response(JSON.stringify({
        status: 'OK',
        results: locations.map((_, index) => ({ elevation: 40 + Math.floor(index / 10) * 2 + (index % 10), dataset: 'eudem25m' })),
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    overpassUrl = requestedUrl;
    requestedBody = String(init?.body ?? '');
    return new Response(JSON.stringify({ elements: edinburghElements }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  const chunk = await fetchNearbyOsmChunk({
    lat: 55.9502,
    lon: -3.1918,
    regionId: 'scotland',
    city: 'Edinburgh',
    radiusMeters: 320,
  }, mockFetch);

  assert.equal(overpassUrl, 'https://maps.vk.com/osm/tools/overpass/api/interpreter');
  assert.ok(requestedBody.includes('out%20body%20geom'));
  assert.equal(chunk.regionId, 'scotland');
  assert.equal(chunk.city, 'Edinburgh');
  assert.equal(chunk.metadata.attribution, '© OpenStreetMap contributors');
  assert.ok(chunk.counts.buildings >= 1);
  assert.ok(chunk.counts.roads >= 1);
  assert.ok(chunk.terrain);
  assert.equal(chunk.terrain?.points.length, 100);
  assert.equal(chunk.terrain?.source, 'EU-DEM 25m via OpenTopoData');
  assert.equal(chunk.terrain?.verticalAccuracyM, 7);
  assert.ok(chunk.greenAreas.length >= 1);
  assert.ok(chunk.pois.length >= 1);
  assert.ok(chunk.chunkId.startsWith('live-scotland-'));
});

test('live OSM sector loader falls back to the secondary public Overpass instance after a primary timeout', async () => {
  const requestedEndpoints: string[] = [];
  const mockFetch: typeof fetch = async (input) => {
    const requestedUrl = String(input);
    if (requestedUrl.startsWith('https://api.opentopodata.org/')) {
      const locations = new URL(requestedUrl).searchParams.get('locations')?.split('|') ?? [];
      return new Response(JSON.stringify({
        status: 'OK',
        results: locations.map((_, index) => ({ elevation: 10 + index * 0.1, dataset: 'eudem25m' })),
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }

    requestedEndpoints.push(requestedUrl);
    if (requestedUrl === 'https://maps.vk.com/osm/tools/overpass/api/interpreter') {
      throw new Error('simulated Cloudflare egress timeout');
    }
    if (requestedUrl !== 'https://overpass.private.coffee/api/interpreter') {
      throw new Error(`Unexpected Overpass endpoint: ${requestedUrl}`);
    }
    return new Response(JSON.stringify({ elements: edinburghElements }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  const chunk = await fetchNearbyOsmChunk({
    lat: 55.9502,
    lon: -3.1918,
    regionId: 'scotland',
    city: 'Edinburgh fallback test',
    radiusMeters: 220,
  }, mockFetch);

  assert.deepEqual(requestedEndpoints, [
    'https://maps.vk.com/osm/tools/overpass/api/interpreter',
    'https://overpass.private.coffee/api/interpreter',
  ]);
  assert.ok(chunk.counts.buildings >= 1);
  assert.ok(chunk.counts.roads >= 1);
  assert.equal(validateWorldChunkData(chunk).valid, true);
});

test('live OSM sector loader rejects out-of-area coordinates before making a network request', async () => {
  let called = false;
  const mockFetch: typeof fetch = async () => {
    called = true;
    return new Response('{}');
  };
  await assert.rejects(
    () => fetchNearbyOsmChunk({
      lat: 48.8566,
      lon: 2.3522,
      regionId: 'england',
      city: 'Paris',
    }, mockFetch),
    (error: unknown) => error instanceof NearbyOsmChunkError && error.status === 400
  );
  assert.equal(called, false);
});

test('live OSM sector loader respects HTTP 429 without switching endpoints', async () => {
  let requestCount = 0;
  const mockFetch: typeof fetch = async () => {
    requestCount += 1;
    return new Response('rate limited', { status: 429 });
  };
  await assert.rejects(
    () => fetchNearbyOsmChunk({
      lat: 55.9502,
      lon: -3.1918,
      regionId: 'scotland',
      city: 'Edinburgh',
    }, mockFetch),
    (error: unknown) => error instanceof NearbyOsmChunkError && error.status === 503
  );
  assert.equal(requestCount, 1, 'A 429 must not be bypassed by querying the fallback endpoint.');
});

test('live OSM sector loader refuses oversized upstream responses', async () => {
  const hugeResponse = ' '.repeat(5_500_001);
  const mockFetch: typeof fetch = async () => new Response(hugeResponse, { status: 200 });
  await assert.rejects(
    () => fetchNearbyOsmChunk({
      lat: 55.9502,
      lon: -3.1918,
      regionId: 'scotland',
      city: 'Edinburgh',
    }, mockFetch),
    (error: unknown) => error instanceof NearbyOsmChunkError && error.status === 413
  );
});

test('DEM request stays within the public 100-location limit and maps samples into chunk metres', async () => {
  let requestUrl = '';
  const grid = await fetchTerrainElevationGrid(
    { south: 55.94, west: -3.20, north: 55.96, east: -3.18 },
    { lat: 55.95, lon: -3.19 },
    async (input) => {
      requestUrl = String(input);
      return new Response(JSON.stringify({
        status: 'OK',
        results: Array.from({ length: 100 }, (_, index) => ({ elevation: 5 + index * 0.25 })),
      }), { status: 200 });
    }
  );

  assert.ok(grid);
  assert.equal(grid?.columns, 10);
  assert.equal(grid?.rows, 10);
  assert.equal(grid?.points.length, 100);
  assert.ok(grid?.points.every((point) => Number.isFinite(point.x) && Number.isFinite(point.z) && Number.isFinite(point.elevationM)));
  assert.ok(requestUrl.startsWith('https://api.opentopodata.org/v1/eudem25m,srtm30m?'));
  assert.equal(new URL(requestUrl).searchParams.get('locations')?.split('|').length, 100);
});

test('DEM failure is non-fatal and the local elevation grid is omitted cleanly', async () => {
  const grid = await fetchTerrainElevationGrid(
    { south: 55.94, west: -3.20, north: 55.96, east: -3.18 },
    { lat: 55.95, lon: -3.19 },
    async () => new Response('unavailable', { status: 503 })
  );
  assert.equal(grid, null);
});

test('DEM fallback records SRTM source without claiming EU-DEM vertical accuracy', async () => {
  const grid = await fetchTerrainElevationGrid(
    { south: 55.94, west: -3.20, north: 55.96, east: -3.18 },
    { lat: 55.95, lon: -3.19 },
    async (input) => {
      const locations = new URL(String(input)).searchParams.get('locations')?.split('|') ?? [];
      return new Response(JSON.stringify({
        status: 'OK',
        results: locations.map((_, index) => ({ elevation: 35 + index * 0.1, dataset: 'srtm30m' })),
      }), { status: 200 });
    }
  );
  assert.equal(grid?.source, 'SRTM 30m via OpenTopoData');
  assert.equal(grid?.verticalAccuracyM, undefined);
});

test('terrain mesh uses DEM relief but flattens roadway and building zones for gameplay alignment', () => {
  const grid = {
    columns: 3,
    rows: 3,
    source: 'fixture DEM',
    referenceElevationM: 0,
    points: [
      { x: -20, z: 20, elevationM: 0 },
      { x: 0, z: 20, elevationM: 0 },
      { x: 20, z: 20, elevationM: 0 },
      { x: -20, z: 0, elevationM: 10 },
      { x: 0, z: 0, elevationM: 10 },
      { x: 20, z: 0, elevationM: 10 },
      { x: -20, z: -20, elevationM: 20 },
      { x: 0, z: -20, elevationM: 20 },
      { x: 20, z: -20, elevationM: 20 },
    ],
  };
  const road = {
    id: 'terrain-road',
    osmId: 123,
    points: [[-20, 0], [20, 0]],
    width: 5,
  } as unknown as import('../../shared/types/atlas').OsmRoad;
  const grass = new THREE.MeshStandardMaterial({ color: 0x52624b });
  const built = buildTerrainForChunk(grid, [road], [], grass, 8);
  assert.ok(built);
  assert.equal(built?.vertexCount, 81);
  const mesh = built?.group.children[0] as THREE.Mesh;
  const positions = mesh.geometry.getAttribute('position');
  let centreHeight = Number.NaN;
  let hillHeight = Number.NaN;
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i);
    const y = positions.getY(i);
    const z = positions.getZ(i);
    if (Math.hypot(x, z) < 0.01) centreHeight = y;
    if (Math.hypot(x - 20, z + 20) < 0.01) hillHeight = y;
  }
  assert.ok(centreHeight < 0.1, `roadway should be flattened, got ${centreHeight}`);
  assert.ok(hillHeight > 15, `undeveloped landscape should retain DEM elevation, got ${hillHeight}`);
  mesh.geometry.dispose();
  grass.dispose();
});


test('persistent world-sector cache uses bounded stable keys and a seven-day TTL', async () => {
  const key = buildSectorCacheKey({
    regionId: 'scotland',
    lat: 55.9502,
    lon: -3.1918,
    radiusMeters: 900,
    city: 'Édinburgh Old Town',
  });
  assert.equal(key, 'sector:v1:scotland:55.950:-3.192:420:edinburgh-old-town');
  assert.ok(key.length < 512);
  assert.equal(WORLD_SECTOR_CACHE_TTL_SECONDS, 604800);
});

test('persistent world-sector cache validates records and writes only valid bounded JSON', async () => {
  const chunk = {
    chunkId: 'live-scotland-cache-test',
    regionId: 'scotland',
    city: 'Edinburgh',
    district: 'Old Town',
    displayName: 'Edinburgh Old Town',
    bounds: { south: 55.94, west: -3.20, north: 55.96, east: -3.18 },
    origin: { lat: 55.95, lon: -3.19 },
    metadata: {
      source: 'OpenStreetMap',
      attribution: '© OpenStreetMap contributors',
      licence: 'ODbL 1.0',
      licenceUrl: 'https://www.openstreetmap.org/copyright',
      osmTimestamp: '2026-12-29T00:00:00Z',
      fetchedAt: '2026-12-29T00:00:00Z',
      datasetVersion: 'test',
      status: 'VALIDATED',
    },
    counts: { buildings: 1, enterableBuildings: 0, roads: 0, railways: 0, greenAreas: 0, waterAreas: 0, pois: 0 },
    buildings: [{ id: 'osm-way-1' }],
    roads: [],
    railways: [],
    greenAreas: [],
    waterAreas: [],
    pois: [],
  } as unknown as import('../../shared/types/atlas').WorldChunkData;

  let storedKey = '';
  let storedValue = '';
  let storedTtl = 0;
  const kv = {
    async get(key: string) {
      assert.equal(key, storedKey || 'sector:test');
      return storedValue ? JSON.parse(storedValue) : null;
    },
    async put(key: string, value: string, options?: { expirationTtl?: number }) {
      storedKey = key;
      storedValue = value;
      storedTtl = options?.expirationTtl ?? 0;
    },
  };

  assert.equal(await writeWorldSectorCache(kv, 'sector:test', chunk), true);
  assert.equal(storedTtl, WORLD_SECTOR_CACHE_TTL_SECONDS);
  const restored = await readWorldSectorCache(kv, 'sector:test');
  assert.equal(restored?.chunkId, chunk.chunkId);
  assert.equal(restored?.city, 'Edinburgh');

  storedValue = JSON.stringify({ chunkId: 'invalid', regionId: 'outside' });
  assert.equal(await readWorldSectorCache(kv, 'sector:test'), null);
});


test('baked DEM validation requires a complete finite 10x10 elevation grid', () => {
  const valid = {
    columns: 10,
    rows: 10,
    source: 'EU-DEM 25m via OpenTopoData',
    referenceElevationM: 12,
    points: Array.from({ length: 100 }, (_, index) => ({
      x: index % 10,
      z: Math.floor(index / 10),
      elevationM: 10 + index / 10,
    })),
  };
  assert.equal(isValidBakedTerrainGrid(valid), true);
  assert.equal(isValidBakedTerrainGrid({ ...valid, points: valid.points.slice(0, 99) }), false);
  assert.equal(isValidBakedTerrainGrid({ ...valid, points: valid.points.map((point, index) => index === 0 ? { ...point, elevationM: Number.NaN } : point) }), false);
  assert.equal(isValidBakedTerrainGrid({ ...valid, source: '' }), false);
});
