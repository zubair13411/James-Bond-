import test from 'node:test';
import assert from 'node:assert/strict';
import { getCityIdentityProfile, getCityNpcName, getCityPedestrianRole } from '../../game/world/cityIdentity';
import { fetchNearbyOsmChunk, NearbyOsmChunkError } from '../../../workers/api/worldOnDemand';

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
  let requestedUrl = '';
  let requestedBody = '';
  const mockFetch: typeof fetch = async (input, init) => {
    requestedUrl = String(input);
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

  assert.equal(requestedUrl, 'https://overpass-api.de/api/interpreter');
  assert.ok(requestedBody.includes('out%20body%20geom'));
  assert.equal(chunk.regionId, 'scotland');
  assert.equal(chunk.city, 'Edinburgh');
  assert.equal(chunk.metadata.attribution, '© OpenStreetMap contributors');
  assert.ok(chunk.counts.buildings >= 1);
  assert.ok(chunk.counts.roads >= 1);
  assert.ok(chunk.greenAreas.length >= 1);
  assert.ok(chunk.pois.length >= 1);
  assert.ok(chunk.chunkId.startsWith('live-scotland-'));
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

test('live OSM sector loader returns a retryable error when public Overpass is rate limited', async () => {
  const mockFetch: typeof fetch = async () => new Response('rate limited', { status: 429 });
  await assert.rejects(
    () => fetchNearbyOsmChunk({
      lat: 55.9502,
      lon: -3.1918,
      regionId: 'scotland',
      city: 'Edinburgh',
    }, mockFetch),
    (error: unknown) => error instanceof NearbyOsmChunkError && error.status === 503
  );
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
