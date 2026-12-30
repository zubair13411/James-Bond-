/**
 * JAMES BOND — Phase 02.3 Unit Tests
 *
 * Covers:
 *  - Central brand config & licensing gate
 *  - Typed end-to-end World Data Contract validators
 *  - Worker API Phase 02.3 endpoints (/api/health, /api/world/status,
 *    /api/world/regions, /api/world/regions/:regionId/manifest,
 *    /api/world/pmtiles/:region alias, error paths, local Cache-Control)
 *  - Dynamic MapLibre PMTiles metadata layer builder
 *  - WorldDataProvider factory & SampleWorldDataProvider fallback
 *  - Player-facing branding hygiene (no legacy "Project Atlas" in UI/HTML)
 *  - Local Cloudflare Wrangler config hygiene
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

import {
  DATA_MODE_LABELS,
  GAME_BRAND,
  LICENSED_FRANCHISE_RIGHTS_CONFIRMED,
} from '../../shared/constants/brand';
import {
  isValidRegionId,
  isValidRegionReleaseManifest,
  isValidWorldReleaseManifest,
  type WorldReleaseManifest,
} from '../../shared/types/worldContract';
import { buildDynamicPmtilesLayers, type InspectedPmtilesMetadata } from '../../geospatial/pmtilesMetadata';
import {
  createWorldDataProvider,
  SampleWorldDataProvider,
} from '../../geospatial/worldDataProvider';
import { fetchRemoteWorldChunk } from '../../backend/api/cloudSaveClient';
import { handleWorkerRequest, type R2BucketLike } from '../../../workers/api/index';

function createMemoryR2(objects: Record<string, { body: string | Uint8Array; contentType?: string }>): R2BucketLike {
  const toBytes = (v: string | Uint8Array): Uint8Array =>
    typeof v === 'string' ? new TextEncoder().encode(v) : v;

  return {
    async head(key) {
      const entry = objects[key];
      if (!entry) return null;
      const bytes = toBytes(entry.body);
      return {
        size: bytes.byteLength,
        etag: `"test-${bytes.byteLength}"`,
        httpMetadata: entry.contentType ? { contentType: entry.contentType } : undefined,
      };
    },
    async get(key, options) {
      const entry = objects[key];
      if (!entry) return null;
      const bytes = toBytes(entry.body);
      if (options?.range) {
        const start = options.range.offset;
        const slice = bytes.slice(start, start + options.range.length);
        return {
          size: bytes.byteLength,
          etag: `"test-${bytes.byteLength}"`,
          httpMetadata: entry.contentType ? { contentType: entry.contentType } : undefined,
          body: slice,
        };
      }
      return {
        size: bytes.byteLength,
        etag: `"test-${bytes.byteLength}"`,
        httpMetadata: entry.contentType ? { contentType: entry.contentType } : undefined,
        body: bytes,
      };
    },
  };
}

function mockAssets() {
  return {
    async fetch() {
      return new Response('asset-ok', { status: 200 });
    },
  };
}

function mockStaticWorldAssets(files: Record<string, string>) {
  return {
    async fetch(request: Request) {
      const pathname = new URL(request.url).pathname;
      const body = files[pathname];
      if (body === undefined) {
        // Match a Workers SPA fallback to ensure the API rejects HTML as a world JSON file.
        return new Response('<!doctype html><title>JAMES BOND</title>', {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        });
      }
      return new Response(body, {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
    },
  };
}

test('Brand config enforces JAMES BOND display title and closed licensing gate', () => {
  assert.equal(GAME_BRAND.displayName, 'JAMES BOND');
  assert.equal(GAME_BRAND.shortName, 'JAMES BOND');
  assert.deepEqual([...GAME_BRAND.wordmarkLines], ['JAMES', 'BOND']);
  assert.equal(LICENSED_FRANCHISE_RIGHTS_CONFIRMED, false);
  assert.equal(GAME_BRAND.licensedRightsConfirmed, false);
  assert.equal(DATA_MODE_LABELS.sampleOsm, 'SAMPLE OSM MODE');
  assert.equal(DATA_MODE_LABELS.localFullData, 'LOCAL FULL-DATA MODE');
  assert.equal(DATA_MODE_LABELS.publishedWorld, 'PUBLISHED WORLD DATA');
  assert.equal(DATA_MODE_LABELS.localCacheSave, 'LOCAL CACHE MODE');
  assert.equal(DATA_MODE_LABELS.localCloudflareSave, 'LOCAL CLOUDFLARE MODE');
  assert.equal(DATA_MODE_LABELS.remoteCloudflareSave, 'REMOTE CLOUDFLARE MODE');
});

test('World contract validators accept valid manifests and reject invalid payloads', () => {
  assert.equal(isValidRegionId('england'), true);
  assert.equal(isValidRegionId('scotland'), true);
  assert.equal(isValidRegionId('wales'), false);
  assert.equal(isValidRegionId('../england'), false);

  const validWorld: WorldReleaseManifest = {
    schemaVersion: '2.3.0',
    worldVersion: '2026.12.27-test',
    version: '2026.12.27-test',
    sourceMode: 'LOCAL_FULL_DATA',
    sourceLicence: 'ODbL-1.0',
    attribution: '© OpenStreetMap contributors',
    updatedAt: '2026-12-27T00:00:00Z',
    regions: {
      england: {
        pmtilesUrl: '/api/world/pmtiles/england-v1.pmtiles',
        processingState: 'READY_LOCAL',
        publicationState: 'READY_LOCAL',
      },
    },
  };
  assert.equal(isValidWorldReleaseManifest(validWorld), true);
  assert.equal(isValidWorldReleaseManifest({}), false);
  assert.equal(isValidWorldReleaseManifest(null), false);

  assert.equal(
    isValidRegionReleaseManifest({
      regionId: 'england',
      datasetVersion: '2026-12-27',
      processingState: 'READY_LOCAL',
      publicationState: 'READY_LOCAL',
      chunks: [],
      pmtilesAssets: [],
    }),
    true
  );
  assert.equal(
    isValidRegionReleaseManifest({
      regionId: 'england',
      datasetVersion: '2026-12-27',
      processingState: 'FAKE_STATE',
      publicationState: 'READY_LOCAL',
      chunks: [],
      pmtilesAssets: [],
    }),
    false
  );
});

test('Worker /api/health reports JAMES BOND and environment', async () => {
  const res = await handleWorkerRequest(new Request('https://local.test/api/health'), {
    ASSETS: mockAssets(),
    ENVIRONMENT: 'local',
    ATLAS_WORLD_BUCKET: createMemoryR2({}),
  });
  assert.equal(res.status, 200);
  const body = (await res.json()) as Record<string, unknown>;
  assert.equal(body.game, 'JAMES BOND');
  assert.equal(body.environment, 'local');
  assert.equal(body.infrastructure, 'cloudflare-workers');
  assert.equal(body.worldSectorProvider, 'overpass-failover-v1');
  assert.equal(body.r2Bound, true);
  assert.equal(body.d1Bound, false);
});

test('Worker /api/world/nearby exposes its provider version on validation errors', async () => {
  const response = await handleWorkerRequest(
    new Request('https://local.test/api/world/nearby?lat=invalid&lon=-0.12621&region=england&radius=220'),
    { ASSETS: mockAssets() }
  );
  assert.equal(response.status, 400);
  assert.equal(response.headers.get('X-Atlas-World-Provider'), 'overpass-failover-v1');
  const body = (await response.json()) as Record<string, unknown>;
  assert.equal(body.error, 'INVALID_SECTOR_REQUEST');
  assert.equal(body.providerVersion, 'overpass-failover-v1');
});

test('Worker /api/world/status and /api/world/regions never fake PUBLISHED when manifest missing', async () => {
  const env = {
    ASSETS: mockAssets(),
    ENVIRONMENT: 'local',
    ATLAS_WORLD_BUCKET: createMemoryR2({}),
  };

  const statusRes = await handleWorkerRequest(new Request('https://local.test/api/world/status'), env);
  assert.equal(statusRes.status, 200);
  const statusBody = (await statusRes.json()) as {
    sourceMode: string;
    manifestAvailable: boolean;
    regions: Array<{ regionId: string; processingState: string; publicationState: string; pmtilesAvailable: boolean }>;
  };
  assert.equal(statusBody.sourceMode, 'SAMPLE_OSM');
  assert.equal(statusBody.manifestAvailable, false);
  assert.equal(statusBody.regions.length, 2);
  for (const r of statusBody.regions) {
    assert.equal(r.processingState, 'NOT_STARTED');
    assert.equal(r.publicationState, 'NOT_STARTED');
    assert.equal(r.pmtilesAvailable, false);
  }

  const regionsRes = await handleWorkerRequest(new Request('https://local.test/api/world/regions'), env);
  assert.equal(regionsRes.status, 200);
  const regionsBody = (await regionsRes.json()) as { regions: unknown[] };
  assert.equal(regionsBody.regions.length, 2);
});

test('Worker reads static world manifest and publishes region chunks without an R2 binding', async () => {
  const version = 'v2026-12-30';
  const chunkId = 'england-test-cell';
  const chunkKey = `atlas/world/${version}/england/chunks/${chunkId}.json`;
  const chunkApiPath = `/api/world/chunks/${version}/england/chunks/${chunkId}.json`;
  const manifest = JSON.stringify({
    schemaVersion: '2.3.0',
    worldVersion: version,
    version,
    sourceMode: 'PUBLISHED_WORLD',
    sourceLicence: 'ODbL 1.0',
    attribution: '© OpenStreetMap contributors',
    updatedAt: '2026-12-30T00:00:00Z',
    regions: {
      england: {
        pmtilesUrl: '',
        datasetVersion: version,
        processingState: 'READY_LOCAL',
        publicationState: 'PUBLISHED',
        chunksCount: 1,
        regionManifestUrl: '/api/world/regions/england/manifest',
        assetKind: 'custom-osm',
      },
    },
  });
  const regionManifest = JSON.stringify({
    manifestVersion: '2.3.0',
    worldVersion: version,
    regionId: 'england',
    datasetVersion: version,
    sourceTimestamp: '2026-12-29T00:00:00Z',
    sourceLicence: 'ODbL 1.0',
    attribution: '© OpenStreetMap contributors',
    bounds: { south: 51.5, west: -0.2, north: 51.6, east: 0.0 },
    processingState: 'READY_LOCAL',
    publicationState: 'PUBLISHED',
    coverageComplete: true,
    featureCounts: { buildings: 1, roads: 0, railways: 0, greenAreas: 0, waterAreas: 0, pois: 0, total: 1 },
    chunks: [{
      chunkId,
      regionId: 'england',
      bounds: { south: 51.5, west: -0.2, north: 51.6, east: 0.0 },
      r2Key: chunkKey,
      apiUrl: chunkApiPath,
      sha256: 'fixture-hash',
      sizeBytes: 45,
      counts: { buildings: 1, roads: 0, railways: 0, greenAreas: 0, waterAreas: 0, pois: 0, total: 1 },
      processingState: 'READY_LOCAL',
    }],
    pmtilesAssets: [],
    updatedAt: '2026-12-30T00:00:00Z',
  });
  const chunk = JSON.stringify({ chunkId, regionId: 'england', buildings: [], roads: [] });
  const env = {
    ASSETS: mockStaticWorldAssets({
      '/_world-data/manifest.json': manifest,
      '/_world-data/regions/england/manifest.json': regionManifest,
      `/_world-data/${version}/england/chunks/${chunkId}.json`: chunk,
    }),
    ENVIRONMENT: 'preview',
  };

  const statusResponse = await handleWorkerRequest(new Request('https://preview.test/api/world/status'), env);
  assert.equal(statusResponse.status, 200);
  const status = (await statusResponse.json()) as {
    sourceMode: string;
    r2Bound: boolean;
    staticWorldDataAvailable: boolean;
    worldDataStorage: string;
    manifestAvailable: boolean;
    regions: Array<{ regionId: string; chunksCount: number; publicationState: string }>;
  };
  assert.equal(status.sourceMode, 'PUBLISHED_WORLD');
  assert.equal(status.r2Bound, false);
  assert.equal(status.staticWorldDataAvailable, true);
  assert.equal(status.worldDataStorage, 'static-assets');
  assert.equal(status.manifestAvailable, true);
  assert.equal(status.regions.find((item) => item.regionId === 'england')?.chunksCount, 1);
  assert.equal(status.regions.find((item) => item.regionId === 'england')?.publicationState, 'PUBLISHED');

  const worldManifestResponse = await handleWorkerRequest(new Request('https://preview.test/api/world/manifest'), env);
  assert.equal(worldManifestResponse.status, 200);
  assert.equal(worldManifestResponse.headers.get('X-Atlas-World-Storage'), 'static-assets');
  assert.equal((await worldManifestResponse.text()), manifest);

  const regionResponse = await handleWorkerRequest(
    new Request('https://preview.test/api/world/regions/england/manifest'),
    env
  );
  assert.equal(regionResponse.status, 200);
  assert.equal(await regionResponse.text(), regionManifest);

  const chunkResponse = await handleWorkerRequest(new Request(`https://preview.test${chunkApiPath}`), env);
  assert.equal(chunkResponse.status, 200);
  assert.equal(chunkResponse.headers.get('Cache-Control'), 'public, max-age=86400, immutable');
  assert.equal(await chunkResponse.text(), chunk);

  const missingChunk = await handleWorkerRequest(
    new Request(`https://preview.test/api/world/chunks/${version}/england/chunks/missing.json`),
    env
  );
  assert.equal(missingChunk.status, 404, 'SPA index.html must not be accepted as a JSON world chunk');
});

test('Worker /api/world/status returns 500 on corrupt manifest JSON', async () => {
  const res = await handleWorkerRequest(new Request('https://local.test/api/world/status'), {
    ASSETS: mockAssets(),
    ENVIRONMENT: 'local',
    ATLAS_WORLD_BUCKET: createMemoryR2({
      'atlas/world/manifest.json': { body: '{not-valid-json', contentType: 'application/json' },
    }),
  });
  assert.equal(res.status, 500);
  const body = (await res.json()) as { error: string };
  assert.equal(body.error, 'CORRUPT_MANIFEST');
});

test('Worker /api/world/regions/:regionId/manifest rejects unsupported regions and validates chunks key', async () => {
  const env = {
    ASSETS: mockAssets(),
    ENVIRONMENT: 'local',
    ATLAS_WORLD_BUCKET: createMemoryR2({}),
  };

  const invalidRegion = await handleWorkerRequest(
    new Request('https://local.test/api/world/regions/atlantis/manifest'),
    env
  );
  assert.equal(invalidRegion.status, 404);

  const missingValidRegion = await handleWorkerRequest(
    new Request('https://local.test/api/world/regions/england/manifest'),
    env
  );
  assert.equal(missingValidRegion.status, 404);

  const badExtKey = await handleWorkerRequest(
    new Request('https://local.test/api/world/chunks/secret.txt'),
    env
  );
  assert.equal(badExtKey.status, 400);

  const traversalKey = await handleWorkerRequest(
    new Request('https://local.test/api/world/chunks/%2e%2e%2fsecret.json'),
    env
  );
  assert.equal(traversalKey.status, 400);
});

test('Worker /api/world/pmtiles/:region alias returns 404 when unpublished and 206 byte-range when registered', async () => {
  const emptyEnv = {
    ASSETS: mockAssets(),
    ENVIRONMENT: 'local',
    ATLAS_WORLD_BUCKET: createMemoryR2({}),
  };
  const unpublished = await handleWorkerRequest(
    new Request('https://local.test/api/world/pmtiles/england'),
    emptyEnv
  );
  assert.equal(unpublished.status, 404);

  const fakeArchive = new Uint8Array([0x50, 0x4d, 0x54, 0x69, 0x6c, 0x65, 0x73, 0x33, 0x01, 0x02]);
  const manifest = JSON.stringify({
    schemaVersion: '2.3.0',
    worldVersion: 'local-test',
    version: 'local-test',
    sourceMode: 'LOCAL_FULL_DATA',
    sourceLicence: 'ODbL-1.0',
    attribution: '© OpenStreetMap contributors',
    updatedAt: '2026-12-27T00:00:00Z',
    regions: {
      england: {
        pmtilesUrl: '/api/world/pmtiles/england-v1.pmtiles',
        processingState: 'READY_LOCAL',
        publicationState: 'READY_LOCAL',
      },
    },
  });

  const populatedEnv = {
    ASSETS: mockAssets(),
    ENVIRONMENT: 'local',
    ATLAS_WORLD_BUCKET: createMemoryR2({
      'atlas/world/manifest.json': { body: manifest, contentType: 'application/json' },
      'atlas/world/england-v1.pmtiles': { body: fakeArchive, contentType: 'application/octet-stream' },
    }),
  };

  const rangeRes = await handleWorkerRequest(
    new Request('https://local.test/api/world/pmtiles/england', {
      headers: { Range: 'bytes=0-3' },
    }),
    populatedEnv
  );
  assert.equal(rangeRes.status, 206);
  assert.equal(rangeRes.headers.get('Content-Range'), `bytes 0-3/${fakeArchive.byteLength}`);
  assert.equal(rangeRes.headers.get('Cache-Control'), 'no-store');
  const chunk = new Uint8Array(await rangeRes.arrayBuffer());
  assert.deepEqual([...chunk], [0x50, 0x4d, 0x54, 0x69]);
});

test('buildDynamicPmtilesLayers creates layers strictly from discovered vector_layers', () => {
  const baseMeta: InspectedPmtilesMetadata = {
    url: '/api/world/pmtiles/england',
    specVersion: 3,
    minZoom: 0,
    maxZoom: 14,
    bounds: [-6, 49, 2, 56],
    vectorLayers: [],
    attribution: null,
    tileType: 1,
  };

  // Empty archive produces zero layers
  assert.deepEqual(buildDynamicPmtilesLayers('src', baseMeta), []);

  // Shortbread-like subset produces only matching categories
  const shortbreadSpecs = buildDynamicPmtilesLayers('england-pmtiles', {
    ...baseMeta,
    vectorLayers: ['water_polygons', 'streets', 'buildings'],
  });
  assert.deepEqual(
    shortbreadSpecs.map((s) => s.category),
    ['water', 'roads', 'buildings']
  );
  for (const spec of shortbreadSpecs) {
    assert.ok(shortbreadSpecs.some((x) => x.sourceLayer === spec.sourceLayer));
  }

  // Unknown single custom layer uses generic fallback referencing that exact layer id
  const customSpecs = buildDynamicPmtilesLayers('custom-src', {
    ...baseMeta,
    vectorLayers: ['rutland_custom_features'],
  });
  assert.equal(customSpecs.length, 1);
  assert.equal(customSpecs[0].category, 'generic');
  assert.equal(customSpecs[0].sourceLayer, 'rutland_custom_features');
});

test('fetchRemoteWorldChunk accepts only same-origin Worker and static-asset paths', async () => {
  const originalFetch = globalThis.fetch;
  const requested: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    requested.push(url);
    return new Response(JSON.stringify({ chunkId: 'static-test', buildings: [], roads: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }) as typeof fetch;

  try {
    const staticChunk = await fetchRemoteWorldChunk('/_world-data/v1/england/chunks/static-test.json');
    assert.equal(staticChunk?.chunkId, 'static-test');
    const apiChunk = await fetchRemoteWorldChunk('/api/world/chunks/v1/england/chunks/static-test.json');
    assert.equal(apiChunk?.chunkId, 'static-test');
    assert.equal(await fetchRemoteWorldChunk('https://external.example/world.json'), null);
    assert.equal(requested.length, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('createWorldDataProvider selects truthful mode and SampleWorldDataProvider exposes all 8 districts', async () => {
  const sample = createWorldDataProvider({ reachable: false, r2Bound: false, environment: null });
  assert.equal(sample.mode, 'SAMPLE_OSM');
  assert.equal(sample.label, 'SAMPLE OSM MODE');
  assert.equal(sample.listSampleChunks().length, 8);
  assert.ok(await sample.getChunkById('england-london-whitehall'));
  assert.equal(await sample.getChunkById('non-existent-chunk'), null);

  const localProvider = createWorldDataProvider({ reachable: true, r2Bound: true, environment: 'local' });
  assert.equal(localProvider.mode, 'LOCAL_FULL_DATA');
  assert.equal(localProvider.label, 'LOCAL FULL-DATA MODE');

  const cloudProvider = createWorldDataProvider({ reachable: true, r2Bound: true, environment: 'production' });
  assert.equal(cloudProvider.mode, 'PUBLISHED_WORLD');
  assert.equal(cloudProvider.label, 'PUBLISHED WORLD DATA');

  const staticAssetProvider = createWorldDataProvider({
    reachable: true,
    r2Bound: false,
    staticWorldDataAvailable: true,
    environment: 'preview',
  });
  assert.equal(staticAssetProvider.mode, 'PUBLISHED_WORLD');
  assert.equal(staticAssetProvider.label, 'PUBLISHED WORLD DATA');

  const direct = new SampleWorldDataProvider();
  assert.equal(await direct.getRegionManifest(), null);
  assert.equal(await direct.getWorldStatus(), null);
});

test('Player-facing HTML, manifest, and UI components contain zero legacy "Project Atlas" or "World Atlas" labels', () => {
  const filesToScan: string[] = [
    path.resolve(process.cwd(), 'index.html'),
    path.resolve(process.cwd(), 'public/manifest.webmanifest'),
  ];

  function walk(dir: string) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.tsx') || entry.name.endsWith('.ts')) filesToScan.push(full);
    }
  }
  walk(path.resolve(process.cwd(), 'src/ui'));

  const violations: string[] = [];
  for (const filePath of filesToScan) {
    const content = fs.readFileSync(filePath, 'utf8');
    if (/\bProject Atlas\b|\bWorld Atlas\b/i.test(content)) {
      violations.push(path.relative(process.cwd(), filePath));
    }
  }
  assert.deepEqual(violations, [], `Found legacy player-facing branding in: ${violations.join(', ')}`);
});

test('wrangler.local.toml is strictly local Cloudflare-only with zero alternative backend SDKs', () => {
  const localToml = fs.readFileSync(path.resolve(process.cwd(), 'wrangler.local.toml'), 'utf8');
  assert.match(localToml, /ENVIRONMENT\s*=\s*"local"/);
  assert.match(localToml, /ATLAS_DB/);
  assert.match(localToml, /ATLAS_WORLD_BUCKET/);
  assert.doesNotMatch(localToml, /firebase|supabase|appwrite/i);
  assert.match(localToml, /LOCAL ONLY/i);
});


test('Worker static chunked PMTiles serves cross-part byte ranges without R2', async () => {
  const archive = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  const parts = [archive.slice(0, 4), archive.slice(4, 8), archive.slice(8, 10)];
  const sha256 = (bytes: Uint8Array) => crypto.createHash('sha256').update(bytes).digest('hex');
  const version = 'static-v1';
  const manifest = {
    schemaVersion: '1.0.0',
    worldVersion: version,
    regionId: 'england',
    sizeBytes: archive.byteLength,
    sha256: sha256(archive),
    partSizeBytes: 4,
    contentType: 'application/vnd.pmtiles',
    sourceTimestamp: '2026-12-30T00:00:00Z',
    r2Key: 'atlas/world/england.pmtiles',
    parts: parts.map((bytes, index) => ({
      fileName: `part-${String(index).padStart(5, '0')}.bin`,
      offset: index * 4,
      sizeBytes: bytes.byteLength,
      sha256: sha256(bytes),
    })),
  };
  const env = {
    ASSETS: {
      async fetch(request: Request) {
        const pathname = new URL(request.url).pathname;
        if (pathname === `/_world-data/${version}/england/pmtiles/manifest.json`) {
          return new Response(JSON.stringify(manifest), {
            status: 200,
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
          });
        }
        const match = pathname.match(/part-(\\d{5})\\.bin$/);
        if (match) {
          const bytes = parts[Number(match[1])];
          if (!bytes) return new Response('missing', { status: 404 });
          return new Response(bytes, { status: 200, headers: { 'Content-Type': 'application/octet-stream' } });
        }
        return new Response('missing', { status: 404 });
      },
    },
  };
  const response = await handleWorkerRequest(
    new Request(`https://preview.test/api/world/pmtiles-static/${version}/england`, {
      headers: { Range: 'bytes=2-7' },
    }),
    env
  );
  assert.equal(response.status, 206);
  assert.equal(response.headers.get('Content-Range'), 'bytes 2-7/10');
  assert.equal(response.headers.get('Content-Length'), '6');
  assert.equal(response.headers.get('X-Atlas-World-Storage'), 'static-assets');
  assert.deepEqual([...new Uint8Array(await response.arrayBuffer())], [2, 3, 4, 5, 6, 7]);

  const head = await handleWorkerRequest(
    new Request(`https://preview.test/api/world/pmtiles-static/${version}/england`, {
      method: 'HEAD',
      headers: { Range: 'bytes=8-9' },
    }),
    env
  );
  assert.equal(head.status, 206);
  assert.equal(head.headers.get('Content-Length'), '2');

  const invalid = await handleWorkerRequest(
    new Request(`https://preview.test/api/world/pmtiles-static/${version}/england`, {
      headers: { Range: 'bytes=10-12' },
    }),
    env
  );
  assert.equal(invalid.status, 416);
  assert.equal(invalid.headers.get('Content-Range'), 'bytes */10');
});
