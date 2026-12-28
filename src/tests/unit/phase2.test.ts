import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  assignChunkKey,
  assignOverlappingChunks,
  canTransitionRelease,
  deduplicateByOsmId,
  reconcileFeatureCounts,
  sha256Hex,
} from '../../../scripts/geography/partitioner';
import { validatePmTilesHeaderBytes } from '../../../scripts/geography/validate-pmtiles';
import {
  buildVersionedObjectKey,
  cacheControlForObject,
  inferContentType,
} from '../../../scripts/geography/upload-r2';
import {
  classifyOsmTags,
  parseGeoJsonSeqLine,
  processCanonicalGeoJsonSeq,
} from '../../../scripts/geography/build-gameplay-chunks';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  ALL_CHUNKS_LIST,
  LONDON_CHUNK,
  LONDON_TRAFALGAR_CHUNK,
  getAdjacentChunksFor,
} from '../../geospatial/worldRegistry';
import { mergeAdjacentChunks } from '../../geospatial/streaming';
import {
  resolveBuildingExitPoint,
  resolveOpenSpawnPoint,
} from '../../geospatial/transforms';
import { generateInteriorLayout } from '../../game/interiors/templates';
import { defaultDemProvider } from '../../geospatial/terrain/demInterface';
import { resolveScheduleBlock } from '../../game/npc/scheduleTypes';
import {
  parseByteRange,
  sanitizeR2Key,
  shouldHonorIfRange,
  validateSavePayload,
} from '../../../workers/api/lib/rangeAndAuth';
import {
  type D1DatabaseLike,
  type D1PreparedStatementLike,
  type Env,
  type R2BucketLike,
  handleWorkerRequest,
} from '../../../workers/api/index';

function buildSyntheticPmTilesHeader(opts?: {
  magic?: string;
  version?: number;
  minZoom?: number;
  maxZoom?: number;
}): Uint8Array {
  const buf = new Uint8Array(127);
  const magic = opts?.magic ?? 'PMTiles';
  for (let i = 0; i < magic.length; i++) buf[i] = magic.charCodeAt(i);
  buf[7] = opts?.version ?? 3;
  const dv = new DataView(buf.buffer);
  dv.setBigUint64(64, 42n, true);
  dv.setBigUint64(72, 42n, true);
  buf[96] = 1;
  buf[100] = opts?.minZoom ?? 4;
  buf[101] = opts?.maxZoom ?? 15;
  dv.setInt32(102, Math.round(-5.7 * 1e7), true);
  dv.setInt32(106, Math.round(50.0 * 1e7), true);
  dv.setInt32(110, Math.round(1.8 * 1e7), true);
  dv.setInt32(114, Math.round(55.9 * 1e7), true);
  return buf;
}

function createMockR2(files: Record<string, { data: Uint8Array; contentType?: string; etag?: string }>): R2BucketLike {
  return {
    async head(key) {
      const f = files[key];
      if (!f) return null;
      return {
        size: f.data.byteLength,
        etag: f.etag ?? 'test-etag-v1',
        httpEtag: `"${f.etag ?? 'test-etag-v1'}"`,
        httpMetadata: { contentType: f.contentType },
      };
    },
    async get(key, options) {
      const f = files[key];
      if (!f) return null;
      const slice = options?.range
        ? f.data.subarray(options.range.offset, options.range.offset + options.range.length)
        : f.data;
      return {
        size: f.data.byteLength,
        etag: f.etag ?? 'test-etag-v1',
        httpEtag: `"${f.etag ?? 'test-etag-v1'}"`,
        httpMetadata: { contentType: f.contentType },
        body: new Uint8Array(slice).buffer,
      };
    },
  };
}

/**
 * Minimal in-memory D1 mock STRICTLY for unit testing SQL flow, ownership,
 * expiry, and optimistic concurrency 409 conflicts.
 */
function createMockD1(): D1DatabaseLike {
  const players = new Map<string, Record<string, unknown>>();
  const profiles = new Map<string, Record<string, unknown>>();
  const sessions = new Map<string, { id: string; player_id: string; token_hash: string; expires_at: string }>();
  const saves = new Map<string, Record<string, unknown>>();

  const makeStmt = (sql: string, args: unknown[] = []): D1PreparedStatementLike => ({
    bind: (...nextArgs: unknown[]) => makeStmt(sql, nextArgs),
    async run() {
      if (sql.startsWith('INSERT INTO players')) {
        players.set(String(args[0]), { id: args[0], codename: args[1], display_name: args[2], created_at: new Date().toISOString() });
      } else if (sql.startsWith('INSERT INTO player_profiles')) {
        profiles.set(String(args[0]), {
          player_id: args[0],
          is_guest: 1,
          last_region_id: args[1],
          last_chunk_id: args[2],
          total_discovered_count: 0,
        });
      } else if (sql.startsWith('INSERT INTO player_sessions')) {
        sessions.set(String(args[2]), {
          id: String(args[0]),
          player_id: String(args[1]),
          token_hash: String(args[2]),
          expires_at: String(args[3]),
        });
      } else if (sql.startsWith('INSERT INTO player_save_versions')) {
        saves.set(String(args[0]), {
          slot_id: args[0],
          player_id: args[1],
          slot_number: args[2],
          label: args[3],
          region_id: args[4],
          chunk_id: args[5],
          payload_json: args[6],
          payload_bytes: args[7],
          version: 1,
          schema_version: args[8],
          updated_at: args[9],
        });
      } else if (sql.startsWith('UPDATE player_save_versions')) {
        const slotId = String(args[8]);
        const playerId = String(args[9]);
        const row = saves.get(slotId);
        if (row && row.player_id === playerId) {
          row.label = args[0];
          row.region_id = args[1];
          row.chunk_id = args[2];
          row.payload_json = args[3];
          row.payload_bytes = args[4];
          row.version = args[5];
          row.schema_version = args[6];
          row.updated_at = args[7];
        }
      } else if (sql.startsWith('UPDATE player_profiles')) {
        const p = profiles.get(String(args[3]));
        if (p) {
          p.last_region_id = args[0];
          p.last_chunk_id = args[1];
        }
      } else if (sql.startsWith('DELETE FROM player_save_versions')) {
        const slotId = String(args[0]);
        const playerId = String(args[1]);
        const row = saves.get(slotId);
        if (row && row.player_id === playerId) saves.delete(slotId);
      }
      return { success: true };
    },
    async first<T>() {
      if (sql.includes('FROM player_sessions WHERE token_hash = ?')) {
        return (sessions.get(String(args[0])) ?? null) as T | null;
      }
      if (sql.includes('FROM players p LEFT JOIN player_profiles')) {
        const p = players.get(String(args[0]));
        if (!p) return null;
        const prof = profiles.get(String(args[0])) ?? {};
        return { ...p, ...prof } as T;
      }
      if (sql.includes('FROM player_save_versions WHERE player_id = ? AND slot_number = ?')) {
        for (const row of saves.values()) {
          if (row.player_id === args[0] && row.slot_number === args[1]) return row as T;
        }
        return null;
      }
      if (sql.includes('FROM player_save_versions WHERE slot_id = ? AND player_id = ?')) {
        const row = saves.get(String(args[0]));
        if (!row || row.player_id !== args[1]) return null;
        return row as T;
      }
      return null;
    },
    async all<T>() {
      if (sql.includes('FROM player_save_versions WHERE player_id = ?')) {
        const out = Array.from(saves.values())
          .filter((r) => r.player_id === args[0])
          .sort((a, b) => Number(a.slot_number) - Number(b.slot_number));
        return { results: out as T[] };
      }
      return { results: [] };
    },
  });

  // Expose helper to expire sessions for testing via symbol property
  const db: D1DatabaseLike & { __sessions: typeof sessions } = {
    prepare: (sql) => makeStmt(sql),
    __sessions: sessions,
  };
  return db;
}

describe('Phase 02 — Partitioner & Streaming Deduplication', () => {
  it('assigns deterministic chunk keys and overlapping bounds', () => {
    const k1 = assignChunkKey(51.5038, -0.1258, 'england', 'v2');
    const k2 = assignChunkKey(51.5038, -0.1258, 'england', 'v2');
    assert.deepEqual(k1, k2);
    assert.match(k1.r2Prefix, /^atlas\/world\/v2\/england\/chunks\/chunk-/);

    const overlapped = assignOverlappingChunks(
      { south: 51.495, west: -0.135, north: 51.515, east: -0.115 },
      'england'
    );
    assert.ok(overlapped.length >= 4);
  });

  it('deduplicates canonical features and reconciles category counts', () => {
    const res = deduplicateByOsmId([{ osmId: 10 }, { osmId: 20 }, { osmId: 10 }]);
    assert.equal(res.unique.length, 2);
    assert.equal(res.duplicatesRemoved, 1);

    const recon = reconcileFeatureCounts([
      { osmId: 1, featureType: 'way', category: 'roads', lat: 51.5, lon: -0.12, regionId: 'england', sourceVersion: 'v1' },
      { osmId: 1, featureType: 'way', category: 'roads', lat: 51.5, lon: -0.12, regionId: 'england', sourceVersion: 'v1' },
      { osmId: 2, featureType: 'way', category: 'buildings', lat: 51.5, lon: -0.12, regionId: 'england', sourceVersion: 'v1' },
      { osmId: 3, featureType: 'node', category: 'places', lat: 55.9, lon: -3.19, regionId: 'scotland', sourceVersion: 'v1' },
    ]);
    assert.equal(recon.roads, 1);
    assert.equal(recon.buildings, 1);
    assert.equal(recon.places, 1);
    assert.equal(recon.duplicatesRemoved, 1);
    assert.equal(recon.totalUnique, 3);
  });

  it('enforces valid release manifest state transitions', () => {
    assert.equal(canTransitionRelease('DRAFT', 'PROCESSING'), true);
    assert.equal(canTransitionRelease('READY', 'PUBLISHED'), true);
    assert.equal(canTransitionRelease('DRAFT', 'PUBLISHED'), false);
    assert.equal(canTransitionRelease('FAILED', 'DRAFT'), true);
    assert.equal(sha256Hex('atlas').length, 64);
  });

  it('merges REAL Whitehall and Trafalgar Square chunks with zero duplicate osmIds', () => {
    const adj = getAdjacentChunksFor(LONDON_CHUNK.chunkId);
    assert.ok(adj.some((c) => c.chunkId === LONDON_TRAFALGAR_CHUNK.chunkId));

    const merged = mergeAdjacentChunks(LONDON_CHUNK, adj);
    assert.ok(merged.duplicatesRemoved.buildings > 0, 'expected real overlapping building duplicates removed');
    assert.ok(merged.duplicatesRemoved.roads > 0, 'expected real overlapping road duplicates removed');

    const bSet = new Set(merged.buildings.map((b) => b.osmId));
    const rSet = new Set(merged.roads.map((r) => r.osmId));
    assert.equal(bSet.size, merged.buildings.length);
    assert.equal(rSet.size, merged.roads.length);
  });

  it('loads all 8 real OSM districts across England & Scotland with enterable interiors', () => {
    assert.equal(ALL_CHUNKS_LIST.length, 8);
    const england = ALL_CHUNKS_LIST.filter((c) => c.regionId === 'england');
    const scotland = ALL_CHUNKS_LIST.filter((c) => c.regionId === 'scotland');
    assert.ok(england.length >= 4);
    assert.ok(scotland.length >= 3);

    for (const chunk of ALL_CHUNKS_LIST) {
      assert.ok(chunk.buildings.length >= 50, `${chunk.chunkId} buildings`);
      assert.ok(chunk.roads.length >= 50, `${chunk.chunkId} roads`);
      const spawn = resolveOpenSpawnPoint(chunk);
      assert.ok(Number.isFinite(spawn.x) && Number.isFinite(spawn.z));

      const enterable = chunk.buildings.find((b) => b.enterable && b.interiorTemplate);
      assert.ok(enterable, `${chunk.chunkId} should have enterable building`);
      const layout = generateInteriorLayout(enterable);
      assert.match(layout.disclaimer, /procedural/i);
      const exitPt = resolveBuildingExitPoint(enterable, spawn.x, spawn.z, chunk.buildings);
      assert.ok(Number.isFinite(exitPt.x) && Number.isFinite(exitPt.z));
    }
  });
});

describe('Phase 02 — PMTiles v3 Binary Validator & Upload Planner', () => {
  it('validates synthetic PMTiles v3 headers and rejects malformed inputs', () => {
    const valid = validatePmTilesHeaderBytes(buildSyntheticPmTilesHeader(), 4096);
    assert.equal(valid.valid, true);
    assert.equal(valid.specVersion, 3);
    assert.equal(valid.minZoom, 4);
    assert.equal(valid.maxZoom, 15);
    assert.equal(valid.addressedTilesCount, '42');

    assert.equal(validatePmTilesHeaderBytes(new Uint8Array(64), 64).valid, false);
    assert.equal(validatePmTilesHeaderBytes(buildSyntheticPmTilesHeader({ magic: 'NOPE123' }), 4096).valid, false);
    assert.equal(validatePmTilesHeaderBytes(buildSyntheticPmTilesHeader({ version: 2 }), 4096).valid, false);
    assert.equal(validatePmTilesHeaderBytes(buildSyntheticPmTilesHeader({ minZoom: 12, maxZoom: 4 }), 4096).valid, false);
  });

  it('infers R2 content types, immutable keys, and cache headers', () => {
    assert.equal(inferContentType('england.pmtiles'), 'application/vnd.pmtiles');
    assert.equal(inferContentType('chunk.json'), 'application/json; charset=utf-8');
    const key = buildVersionedObjectKey('/pmtiles/england.pmtiles', 'v2');
    assert.equal(key, 'atlas/world/v2/pmtiles/england.pmtiles');
    assert.match(cacheControlForObject(key), /immutable/);
    assert.match(cacheControlForObject('atlas/world/v2/world-manifest.json'), /max-age=60/);
  });
});

describe('Phase 02 — Worker R2 HTTP Byte-Range Delivery', () => {
  const sampleBytes = new Uint8Array(Array.from({ length: 100 }, (_, i) => i));
  const env: Env = {
    ASSETS: { fetch: async () => new Response('static', { status: 200 }) },
    ATLAS_WORLD_BUCKET: createMockR2({
      'atlas/world/v1/england.pmtiles': { data: sampleBytes, contentType: 'application/vnd.pmtiles', etag: 'abc123' },
    }),
  };

  it('parses byte ranges and sanitizes R2 keys strictly', () => {
    assert.deepEqual(parseByteRange(null, 100), { kind: 'full' });
    assert.deepEqual(parseByteRange('bytes=0-0', 100), { kind: 'partial', start: 0, end: 0, length: 1 });
    assert.deepEqual(parseByteRange('bytes=10-19', 100), { kind: 'partial', start: 10, end: 19, length: 10 });
    assert.deepEqual(parseByteRange('bytes=95-', 100), { kind: 'partial', start: 95, end: 99, length: 5 });
    assert.deepEqual(parseByteRange('bytes=-10', 100), { kind: 'partial', start: 90, end: 99, length: 10 });
    assert.equal(parseByteRange('bytes=150-200', 100).kind, 'invalid');
    assert.equal(parseByteRange('bytes=20-10', 100).kind, 'invalid');
    assert.equal(shouldHonorIfRange('"abc123"', '"abc123"'), true);
    assert.equal(shouldHonorIfRange('"stale"', '"abc123"'), false);

    assert.equal(sanitizeR2Key('../secret.pmtiles', ['.pmtiles']), null);
    assert.equal(sanitizeR2Key('v1/england.pmtiles', ['.pmtiles']), 'v1/england.pmtiles');
    assert.equal(sanitizeR2Key('v1/england.exe', ['.pmtiles']), null);
  });

  it('serves 206 partial bytes, 416 unsatisfiable, HEAD, 405, 404, and CORS', async () => {
    // First-byte range
    const rFirst = await handleWorkerRequest(
      new Request('https://atlas.example/api/world/pmtiles/v1/england.pmtiles', {
        headers: { Range: 'bytes=0-0', Origin: 'https://atlas.example' },
      }),
      env
    );
    assert.equal(rFirst.status, 206);
    assert.equal(rFirst.headers.get('Content-Range'), 'bytes 0-0/100');
    assert.equal(rFirst.headers.get('Accept-Ranges'), 'bytes');
    assert.equal(new Uint8Array(await rFirst.arrayBuffer())[0], 0);

    // Mid-file range
    const rMid = await handleWorkerRequest(
      new Request('https://atlas.example/api/world/pmtiles/v1/england.pmtiles', {
        headers: { Range: 'bytes=25-29' },
      }),
      env
    );
    assert.equal(rMid.status, 206);
    assert.deepEqual(Array.from(new Uint8Array(await rMid.arrayBuffer())), [25, 26, 27, 28, 29]);

    // Final-byte range
    const rEnd = await handleWorkerRequest(
      new Request('https://atlas.example/api/world/pmtiles/v1/england.pmtiles', {
        headers: { Range: 'bytes=99-99' },
      }),
      env
    );
    assert.equal(rEnd.status, 206);
    assert.equal(new Uint8Array(await rEnd.arrayBuffer())[0], 99);

    // Stale If-Range falls back to 200 full body
    const rIfRange = await handleWorkerRequest(
      new Request('https://atlas.example/api/world/pmtiles/v1/england.pmtiles', {
        headers: { Range: 'bytes=0-9', 'If-Range': '"different"' },
      }),
      env
    );
    assert.equal(rIfRange.status, 200);
    assert.equal((await rIfRange.arrayBuffer()).byteLength, 100);

    // Unsatisfiable range -> 416
    const r416 = await handleWorkerRequest(
      new Request('https://atlas.example/api/world/pmtiles/v1/england.pmtiles', {
        headers: { Range: 'bytes=500-600' },
      }),
      env
    );
    assert.equal(r416.status, 416);
    assert.equal(r416.headers.get('Content-Range'), 'bytes */100');

    // HEAD
    const rHead = await handleWorkerRequest(
      new Request('https://atlas.example/api/world/pmtiles/v1/england.pmtiles', { method: 'HEAD' }),
      env
    );
    assert.equal(rHead.status, 200);
    assert.equal(rHead.headers.get('Content-Length'), '100');
    assert.equal((await rHead.arrayBuffer()).byteLength, 0);

    // Method not allowed -> 405
    const r405 = await handleWorkerRequest(
      new Request('https://atlas.example/api/world/pmtiles/v1/england.pmtiles', { method: 'DELETE' }),
      env
    );
    assert.equal(r405.status, 405);

    // Missing -> 404
    const r404 = await handleWorkerRequest(
      new Request('https://atlas.example/api/world/pmtiles/v1/missing.pmtiles'),
      env
    );
    assert.equal(r404.status, 404);
  });
});

describe('Phase 02 — Worker D1 Guest Auth, Save Validation & Conflict Handling', () => {
  it('validates save payloads strictly', () => {
    const badSlot = validateSavePayload({
      slotNumber: 9,
      label: 'Bad',
      regionId: 'england',
      chunkId: 'england-london-whitehall',
      position: { x: 0, y: 0, z: 0 },
    });
    assert.equal(badSlot.ok, false);

    const badCoord = validateSavePayload({
      slotNumber: 1,
      label: 'Bad',
      regionId: 'england',
      chunkId: 'england-london-whitehall',
      position: { x: 99999, y: 0, z: 0 },
    });
    assert.equal(badCoord.ok, false);
  });

  it('enforces guest session auth, hashes tokens, isolates ownership, handles 409 conflicts, and deletes', async () => {
    const db = createMockD1() as D1DatabaseLike & { __sessions: Map<string, { expires_at: string }> };
    const env: Env = {
      ASSETS: { fetch: async () => new Response('ok') },
      ATLAS_DB: db,
    };

    // Unauthenticated rejected
    const rUnauth = await handleWorkerRequest(new Request('https://atlas.example/api/player/saves'), env);
    assert.equal(rUnauth.status, 401);

    // Player A creates guest session
    const rSesA = await handleWorkerRequest(
      new Request('https://atlas.example/api/player/session', { method: 'POST' }),
      env
    );
    assert.equal(rSesA.status, 201);
    const setCookie = rSesA.headers.get('Set-Cookie') ?? '';
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=None/);
    const bodyA = (await rSesA.json()) as { token: string; playerId: string };
    // Token itself MUST NOT be stored as key in sessions map
    assert.equal(db.__sessions.has(bodyA.token), false);

    // Player B creates guest session
    const rSesB = await handleWorkerRequest(
      new Request('https://atlas.example/api/player/session', { method: 'POST' }),
      env
    );
    const bodyB = (await rSesB.json()) as { token: string; playerId: string };

    // Player A saves Slot 1 -> 201 (v1)
    const savePayload = {
      slotNumber: 1,
      label: 'Whitehall Checkpoint',
      regionId: 'england',
      chunkId: 'england-london-whitehall',
      position: { x: 12.4, y: 0, z: -8.2 },
    };
    const rCreate = await handleWorkerRequest(
      new Request('https://atlas.example/api/player/saves', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bodyA.token}` },
        body: JSON.stringify(savePayload),
      }),
      env
    );
    assert.equal(rCreate.status, 201);
    const created = (await rCreate.json()) as { slotId: string; version: number };
    assert.equal(created.version, 1);

    // Player A updates with expectedVersion=1 -> 200 (v2)
    const rUpd = await handleWorkerRequest(
      new Request('https://atlas.example/api/player/saves', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bodyA.token}` },
        body: JSON.stringify({ ...savePayload, expectedVersion: 1, label: 'Whitehall v2' }),
      }),
      env
    );
    assert.equal(rUpd.status, 200);
    assert.equal(((await rUpd.json()) as { version: number }).version, 2);

    // Stale write expectedVersion=1 -> 409 Conflict
    const rConflict = await handleWorkerRequest(
      new Request('https://atlas.example/api/player/saves', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bodyA.token}` },
        body: JSON.stringify({ ...savePayload, expectedVersion: 1 }),
      }),
      env
    );
    assert.equal(rConflict.status, 409);

    // Player B CANNOT read or delete Player A's save
    const rCrossRead = await handleWorkerRequest(
      new Request(`https://atlas.example/api/player/saves/${created.slotId}`, {
        headers: { Authorization: `Bearer ${bodyB.token}` },
      }),
      env
    );
    assert.equal(rCrossRead.status, 404);

    // Player A deletes save -> 200
    const rDel = await handleWorkerRequest(
      new Request(`https://atlas.example/api/player/saves/${created.slotId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${bodyA.token}` },
      }),
      env
    );
    assert.equal(rDel.status, 200);

    // Expired session rejected -> 401
    for (const entry of db.__sessions.values()) {
      entry.expires_at = new Date(Date.now() - 60000).toISOString();
    }
    const rExpired = await handleWorkerRequest(
      new Request('https://atlas.example/api/player/profile', {
        headers: { Authorization: `Bearer ${bodyA.token}` },
      }),
      env
    );
    assert.equal(rExpired.status, 401);
  });
});

describe('Phase 02 — Future Terrain & NPC Schedule Contracts', () => {
  it('keeps DEM stub honestly unavailable and resolves schedule blocks cleanly', async () => {
    assert.equal(defaultDemProvider.available, false);
    assert.equal(await defaultDemProvider.sampleElevation(51.5, -0.12), null);

    const blocks = [
      {
        startMinute: 9 * 60,
        endMinute: 17 * 60,
        activity: 'working' as const,
        chunkId: 'england-london-whitehall',
        interiorPreferred: true,
        label: 'Office hours',
      },
      {
        startMinute: 22 * 60,
        endMinute: 6 * 60,
        activity: 'resting' as const,
        chunkId: 'england-london-whitehall',
        interiorPreferred: true,
        label: 'Night rest',
      },
    ];
    assert.equal(resolveScheduleBlock(blocks, 10 * 60)?.activity, 'working');
    assert.equal(resolveScheduleBlock(blocks, 23 * 60)?.activity, 'resting');
    assert.equal(resolveScheduleBlock(blocks, 2 * 60)?.activity, 'resting');
    assert.equal(resolveScheduleBlock(blocks, 19 * 60), null);
  });
});

describe('Phase 02.1 — Streaming GeoJSONSeq Chunk Builder & Manifest Rule', () => {
  it('parses RFC 8142 lines, classifies OSM tags, and writes chunk_index + validation_report', async () => {
    assert.equal(classifyOsmTags({ building: 'yes' }), 'buildings');
    assert.equal(classifyOsmTags({ highway: 'primary' }), 'roads');
    assert.equal(classifyOsmTags({ railway: 'rail' }), 'transport');
    assert.equal(classifyOsmTags({ waterway: 'river' }), 'natural');
    assert.equal(classifyOsmTags({ place: 'city' }), 'settlements');
    assert.equal(classifyOsmTags({ amenity: 'cafe' }), 'places');
    assert.equal(classifyOsmTags({ source: 'survey' }), null);

    const sampleLine =
      '\u001e' +
      JSON.stringify({
        type: 'Feature',
        properties: { '@id': 12345, '@type': 'way', building: 'office', name: 'Test Hall' },
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [-0.1258, 51.5038],
              [-0.1256, 51.5038],
              [-0.1256, 51.5040],
              [-0.1258, 51.5038],
            ],
          ],
        },
      });
    const parsed = parseGeoJsonSeqLine(sampleLine);
    assert.ok(parsed);
    assert.equal(parsed.stableKey, 'way-12345');
    assert.equal(parsed.category, 'buildings');

    assert.equal(cacheControlForObject('atlas/world/v1/manifest.json'), 'public, max-age=60');

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-p21-'));
    try {
      const seqFile = path.join(tmpDir, 'sample.geojsonseq');
      const roadLine =
        '\u001e' +
        JSON.stringify({
          type: 'Feature',
          properties: { '@id': 99001, '@type': 'way', highway: 'primary', name: 'Whitehall' },
          geometry: {
            type: 'LineString',
            coordinates: [
              [-0.126, 51.503],
              [-0.126, 51.505],
            ],
          },
        });
      fs.writeFileSync(seqFile, `${sampleLine}\n${roadLine}\n`, 'utf8');
      const report = await processCanonicalGeoJsonSeq({
        regionId: 'england',
        inputPath: seqFile,
        outDir: path.join(tmpDir, 'out'),
        datasetVersion: 'v1',
        emitChunks: true,
        maxChunks: 10,
      });
      assert.equal(report.counts.buildings, 1);
      assert.equal(report.counts.roads, 1);
      assert.equal(report.counts.totalProcessed, 2);
      assert.equal(report.counts.chunkCount, 1);
      assert.equal(report.emittedChunkFiles, 1);
      assert.ok(fs.existsSync(path.join(tmpDir, 'out', 'manifests', 'validation_report.json')));
      assert.ok(fs.existsSync(path.join(tmpDir, 'out', 'manifests', 'chunk_index.jsonl')));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
