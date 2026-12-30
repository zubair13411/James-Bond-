/**
 * Project Atlas — Cloudflare Workers API Entrypoint (Phase 02)
 *
 * Strictly Cloudflare-native: Workers + D1 (ATLAS_DB) + R2 (ATLAS_WORLD_BUCKET)
 * + Workers Static Assets (ASSETS). Zero Firebase or non-Cloudflare bindings.
 *
 * Key endpoints:
 *  - GET  /api/health
 *  - GET  /api/world/manifest
 *  - GET  /api/world/status
 *  - GET  /api/world/regions
 *  - GET  /api/world/regions/:regionId/manifest
 *  - GET/HEAD /api/world/pmtiles/:key   (Real R2 HTTP byte-range: 200/206/416/404/405)
 *  - GET/HEAD /api/world/chunks/:key
 *  - GET/HEAD /api/assets/:key          (Real R2 HTTP byte-range)
 *  - POST /api/player/session           (Creates opaque guest token, stores SHA-256 hash)
 *  - GET  /api/player/profile
 *  - GET/POST /api/player/saves         (Optimistic concurrency 409 Conflict)
 *  - GET/DELETE /api/player/saves/:slotId
 *  - GET  /api/missions
 */

import {
  buildCorsHeaders,
  buildSessionCookie,
  extractAuthToken,
  generateOpaqueToken,
  inferAssetContentType,
  parseByteRange,
  sanitizeR2Key,
  sha256HexWeb,
  shouldHonorIfRange,
  validateSavePayload,
  verifyCookieMutationCsrf,
} from './lib/rangeAndAuth';
import { fetchNearbyOsmChunk, LIVE_WORLD_SECTOR_PROVIDER_VERSION, NearbyOsmChunkError } from './worldOnDemand';
import { buildSectorCacheKey, readWorldSectorCache, writeWorldSectorCache, type SectorKVNamespace } from './sectorCache';
import {
  isValidRegionId,
  isValidWorldReleaseManifest,
  type WorldLifecycleStatus,
  type WorldReleaseManifest,
} from '../../src/shared/types/worldContract';

export interface D1PreparedStatementLike {
  bind: (...args: unknown[]) => D1PreparedStatementLike;
  first: <T>() => Promise<T | null>;
  all: <T>() => Promise<{ results: T[] }>;
  run: () => Promise<{ success: boolean; meta?: { changes?: number } }>;
}

export interface D1DatabaseLike {
  prepare: (sql: string) => D1PreparedStatementLike;
}

export interface R2ObjectMetaLike {
  size: number;
  etag?: string;
  httpEtag?: string;
  httpMetadata?: { contentType?: string; cacheControl?: string };
}

export interface R2ObjectBodyLike extends R2ObjectMetaLike {
  body: ReadableStream | ArrayBuffer | Uint8Array | string;
}

export interface R2BucketLike {
  head?: (key: string) => Promise<R2ObjectMetaLike | null>;
  get: (
    key: string,
    options?: { range?: { offset: number; length: number } }
  ) => Promise<R2ObjectBodyLike | null>;
}

interface StaticPmtilesPart {
  fileName: string;
  offset: number;
  sizeBytes: number;
  sha256: string;
}

interface StaticPmtilesManifest {
  schemaVersion: '1.0.0';
  worldVersion: string;
  regionId: 'england' | 'scotland';
  sizeBytes: number;
  sha256: string;
  partSizeBytes: number;
  contentType: 'application/vnd.pmtiles';
  sourceTimestamp: string;
  r2Key: string;
  parts: StaticPmtilesPart[];
}

export interface Env {
  ASSETS: { fetch: (req: Request) => Promise<Response> };
  ATLAS_DB?: D1DatabaseLike;
  ATLAS_WORLD_BUCKET?: R2BucketLike;
  ATLAS_WORLD_SECTORS?: SectorKVNamespace;
  ENVIRONMENT?: string;
  WORLD_MANIFEST_VERSION?: string;
  OSM_ATTRIBUTION?: string;
  ALLOWED_ORIGINS?: string;
}

const nearbySectorCache = new Map<string, { expiresAt: number; chunk: unknown }>();
const nearbySectorHits = new Map<string, number[]>();

const DEFAULT_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

function parseAllowedOrigins(env: Env): string[] {
  if (!env.ALLOWED_ORIGINS) return [];
  return env.ALLOWED_ORIGINS.split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function json(data: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...DEFAULT_HEADERS, ...extraHeaders },
  });
}

async function handleStaticWorldAsset(
  request: Request,
  env: Env,
  assetPath: string,
  corsHeaders: Record<string, string>,
  cacheControl: string
): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return json(
      { error: 'METHOD_NOT_ALLOWED', allowed: ['GET', 'HEAD', 'OPTIONS'] },
      405,
      { ...corsHeaders, Allow: 'GET, HEAD, OPTIONS' }
    );
  }

  const assetUrl = new URL(request.url);
  assetUrl.pathname = assetPath;
  assetUrl.search = '';
  const assetHeaders = new Headers(request.headers);
  // Static JSON chunks are fetched whole; do not advertise R2 byte-range support.
  assetHeaders.delete('Range');
  assetHeaders.delete('If-Range');
  const assetRequest = new Request(assetUrl.toString(), {
    method: request.method,
    headers: assetHeaders,
  });
  const assetResponse = await env.ASSETS.fetch(assetRequest);
  const contentType = assetResponse.headers.get('Content-Type') ?? '';

  // Workers configured for SPA fallback may return index.html with HTTP 200
  // for a missing data file. Treat that as a missing world artifact, not JSON.
  if (
    !assetResponse.ok ||
    (assetPath.endsWith('.json') && !contentType.toLowerCase().includes('application/json'))
  ) {
    return json({ error: 'OBJECT_NOT_FOUND', key: assetPath }, 404, corsHeaders);
  }

  const headers = new Headers(assetResponse.headers);
  for (const [key, value] of Object.entries(corsHeaders)) headers.set(key, value);
  headers.set('Cache-Control', cacheControl);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Atlas-World-Storage', 'static-assets');
  return new Response(request.method === 'HEAD' ? null : assetResponse.body, {
    status: assetResponse.status,
    statusText: assetResponse.statusText,
    headers,
  });
}

type WorldManifestStorage = 'r2' | 'static-assets' | null;

async function readWorldReleaseManifest(
  request: Request,
  env: Env
): Promise<{
  manifest: WorldReleaseManifest | null;
  storage: WorldManifestStorage;
  error: 'INVALID_MANIFEST' | 'CORRUPT_MANIFEST' | null;
}> {
  if (env.ATLAS_WORLD_BUCKET) {
    const object = await env.ATLAS_WORLD_BUCKET.get('atlas/world/manifest.json');
    if (object) {
      try {
        const rawText =
          typeof object.body === 'string'
            ? object.body
            : object.body instanceof ArrayBuffer
              ? new TextDecoder().decode(object.body)
              : object.body instanceof Uint8Array
                ? new TextDecoder().decode(object.body)
                : await new Response(object.body).text();
        const parsed = JSON.parse(rawText) as unknown;
        if (!isValidWorldReleaseManifest(parsed)) {
          return { manifest: null, storage: 'r2', error: 'INVALID_MANIFEST' };
        }
        return { manifest: parsed, storage: 'r2', error: null };
      } catch {
        return { manifest: null, storage: 'r2', error: 'CORRUPT_MANIFEST' };
      }
    }
  }

  const assetUrl = new URL(request.url);
  assetUrl.pathname = '/_world-data/manifest.json';
  assetUrl.search = '';
  const assetResponse = await env.ASSETS.fetch(
    new Request(assetUrl.toString(), { method: 'GET', headers: { Accept: 'application/json' } })
  );
  const contentType = assetResponse.headers.get('Content-Type') ?? '';
  if (!assetResponse.ok || !contentType.toLowerCase().includes('application/json')) {
    return { manifest: null, storage: null, error: null };
  }

  try {
    const parsed = await assetResponse.json() as unknown;
    if (!isValidWorldReleaseManifest(parsed)) {
      return { manifest: null, storage: 'static-assets', error: 'INVALID_MANIFEST' };
    }
    return { manifest: parsed, storage: 'static-assets', error: null };
  } catch {
    return { manifest: null, storage: 'static-assets', error: 'CORRUPT_MANIFEST' };
  }
}

function isR2BodyStream(body: R2ObjectBodyLike['body']): BodyInit {
  if (typeof body === 'string' || body instanceof ArrayBuffer || body instanceof ReadableStream) {
    return body;
  }
  return body as BodyInit;
}

function isValidStaticPmtilesManifest(
  value: unknown,
  worldVersion: string,
  regionId: 'england' | 'scotland'
): value is StaticPmtilesManifest {
  if (!value || typeof value !== 'object') return false;
  const manifest = value as Partial<StaticPmtilesManifest>;
  if (
    manifest.schemaVersion !== '1.0.0' ||
    manifest.worldVersion !== worldVersion ||
    manifest.regionId !== regionId ||
    manifest.contentType !== 'application/vnd.pmtiles' ||
    !Number.isSafeInteger(manifest.sizeBytes) ||
    (manifest.sizeBytes ?? 0) <= 0 ||
    !Number.isSafeInteger(manifest.partSizeBytes) ||
    (manifest.partSizeBytes ?? 0) <= 0 ||
    (manifest.partSizeBytes ?? 0) > 16 * 1024 * 1024 ||
    typeof manifest.sha256 !== 'string' ||
    !/^[a-f0-9]{64}$/i.test(manifest.sha256) ||
    typeof manifest.r2Key !== 'string' ||
    !Array.isArray(manifest.parts) ||
    manifest.parts.length === 0
  ) return false;

  let expectedOffset = 0;
  for (let index = 0; index < manifest.parts.length; index++) {
    const part = manifest.parts[index];
    const expectedName = `part-${String(index).padStart(5, '0')}.bin`;
    if (
      !part ||
      part.fileName !== expectedName ||
      part.offset !== expectedOffset ||
      !Number.isSafeInteger(part.sizeBytes) ||
      part.sizeBytes <= 0 ||
      part.sizeBytes > manifest.partSizeBytes ||
      typeof part.sha256 !== 'string' ||
      !/^[a-f0-9]{64}$/i.test(part.sha256)
    ) return false;
    expectedOffset += part.sizeBytes;
  }
  return expectedOffset === manifest.sizeBytes;
}

async function handleStaticChunkedPmtiles(
  request: Request,
  env: Env,
  worldVersion: string,
  regionId: 'england' | 'scotland',
  corsHeaders: Record<string, string>
): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(JSON.stringify({ error: 'METHOD_NOT_ALLOWED', allowed: ['GET', 'HEAD', 'OPTIONS'] }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8', Allow: 'GET, HEAD, OPTIONS' },
    });
  }
  if (!/^[a-zA-Z0-9._-]{1,80}$/.test(worldVersion) || !isValidRegionId(regionId)) {
    return new Response(JSON.stringify({ error: 'INVALID_STATIC_PMTILES_PATH' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  const manifestPath = `/_world-data/${worldVersion}/${regionId}/pmtiles/manifest.json`;
  const manifestResponse = await env.ASSETS.fetch(new Request(new URL(manifestPath, request.url), { method: 'GET' }));
  const contentType = manifestResponse.headers.get('Content-Type') ?? '';
  if (!manifestResponse.ok || !contentType.toLowerCase().includes('application/json')) {
    return new Response(JSON.stringify({ error: 'STATIC_PMTILES_NOT_PUBLISHED', regionId, worldVersion }), {
      status: 404,
      headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  let manifest: unknown;
  try {
    manifest = await manifestResponse.json();
  } catch {
    return new Response(JSON.stringify({ error: 'STATIC_PMTILES_MANIFEST_INVALID' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
    });
  }
  if (!isValidStaticPmtilesManifest(manifest, worldVersion, regionId)) {
    return new Response(JSON.stringify({ error: 'STATIC_PMTILES_MANIFEST_INVALID' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  const etag = `"${manifest.sha256.toLowerCase()}"`;
  const rangeHeader = request.headers.get('Range');
  const ifRangeHeader = request.headers.get('If-Range');
  const parsed = rangeHeader && shouldHonorIfRange(ifRangeHeader, etag)
    ? parseByteRange(rangeHeader, manifest.sizeBytes)
    : { kind: 'full' as const };

  const baseHeaders: Record<string, string> = {
    ...corsHeaders,
    'Content-Type': 'application/vnd.pmtiles',
    'Accept-Ranges': 'bytes',
    ETag: etag,
    'Cache-Control': 'public, max-age=31536000, immutable',
    'X-Content-Type-Options': 'nosniff',
    'X-Atlas-World-Storage': 'static-assets',
  };

  if (parsed.kind === 'invalid') {
    return new Response(null, {
      status: 416,
      headers: { ...baseHeaders, 'Content-Range': `bytes */${manifest.sizeBytes}` },
    });
  }

  const start = parsed.kind === 'partial' ? parsed.start : 0;
  const end = parsed.kind === 'partial' ? parsed.end : manifest.sizeBytes - 1;
  const contentLength = end - start + 1;
  const responseHeaders: Record<string, string> = {
    ...baseHeaders,
    'Content-Length': String(contentLength),
  };
  const status = parsed.kind === 'partial' ? 206 : 200;
  if (parsed.kind === 'partial') {
    responseHeaders['Content-Range'] = `bytes ${start}-${end}/${manifest.sizeBytes}`;
  }
  if (request.method === 'HEAD') return new Response(null, { status, headers: responseHeaders });

  let cursor = start;
  let partIndex = manifest.parts.findIndex((part) => cursor >= part.offset && cursor < part.offset + part.sizeBytes);
  if (partIndex < 0) {
    return new Response(JSON.stringify({ error: 'STATIC_PMTILES_PART_INDEX_INVALID' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        if (cursor > end) {
          controller.close();
          return;
        }
        const part = manifest.parts[partIndex];
        if (!part) throw new Error('Static PMTiles manifest ended before the requested byte range.');
        const partPath = `/_world-data/${worldVersion}/${regionId}/pmtiles/${part.fileName}`;
        const partResponse = await env.ASSETS.fetch(new Request(new URL(partPath, request.url), { method: 'GET' }));
        if (!partResponse.ok) throw new Error(`Static PMTiles part is unavailable: ${part.fileName}`);
        const partBytes = new Uint8Array(await partResponse.arrayBuffer());
        if (partBytes.byteLength !== part.sizeBytes) throw new Error(`Static PMTiles part has the wrong size: ${part.fileName}`);
        const partDigest = await crypto.subtle.digest('SHA-256', partBytes);
        const actualPartSha256 = Array.from(new Uint8Array(partDigest), (byte) => byte.toString(16).padStart(2, '0')).join('');
        if (actualPartSha256.toLowerCase() !== part.sha256.toLowerCase()) {
          throw new Error(`Static PMTiles part failed SHA-256 integrity validation: ${part.fileName}`);
        }

        const localStart = cursor - part.offset;
        const localEnd = Math.min(part.sizeBytes - 1, end - part.offset);
        if (localStart < 0 || localEnd < localStart) throw new Error('Static PMTiles part range is invalid.');
        controller.enqueue(partBytes.subarray(localStart, localEnd + 1));
        cursor = part.offset + localEnd + 1;
        partIndex++;
        if (cursor > end) controller.close();
      } catch (error) {
        controller.error(error);
      }
    },
  });

  return new Response(body, { status, headers: responseHeaders });
}

async function handleR2RangeObject(
  request: Request,
  bucket: R2BucketLike | undefined,
  objectKey: string,
  corsHeaders: Record<string, string>,
  cacheControl: string
): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return json(
      { error: 'METHOD_NOT_ALLOWED', allowed: ['GET', 'HEAD', 'OPTIONS'] },
      405,
      { ...corsHeaders, Allow: 'GET, HEAD, OPTIONS' }
    );
  }
  if (!bucket) {
    return json(
      {
        error: 'R2_BINDING_MISSING',
        message: 'ATLAS_WORLD_BUCKET is not provisioned yet.',
      },
      503,
      corsHeaders
    );
  }

  const meta = bucket.head ? await bucket.head(objectKey) : await bucket.get(objectKey);
  if (!meta) {
    return json({ error: 'OBJECT_NOT_FOUND', key: objectKey }, 404, corsHeaders);
  }

  const totalSize = meta.size;
  const etag = meta.httpEtag ?? (meta.etag ? `"${meta.etag.replace(/^"|"$/g, '')}"` : `"size-${totalSize}"`);
  const contentType = meta.httpMetadata?.contentType ?? inferAssetContentType(objectKey);
  const baseHeaders: Record<string, string> = {
    ...corsHeaders,
    'Content-Type': contentType,
    'Accept-Ranges': 'bytes',
    ETag: etag,
    'Cache-Control': meta.httpMetadata?.cacheControl ?? cacheControl,
    'X-Content-Type-Options': 'nosniff',
  };

  const rangeHeader = request.headers.get('Range');
  const ifRangeHeader = request.headers.get('If-Range');
  const parsed =
    rangeHeader && shouldHonorIfRange(ifRangeHeader, etag)
      ? parseByteRange(rangeHeader, totalSize)
      : { kind: 'full' as const };

  if (parsed.kind === 'invalid') {
    return new Response(null, {
      status: 416,
      headers: {
        ...baseHeaders,
        'Content-Range': `bytes */${totalSize}`,
      },
    });
  }

  if (request.method === 'HEAD') {
    if (parsed.kind === 'partial') {
      return new Response(null, {
        status: 206,
        headers: {
          ...baseHeaders,
          'Content-Range': `bytes ${parsed.start}-${parsed.end}/${totalSize}`,
          'Content-Length': String(parsed.length),
        },
      });
    }
    return new Response(null, {
      status: 200,
      headers: {
        ...baseHeaders,
        'Content-Length': String(totalSize),
      },
    });
  }

  if (parsed.kind === 'partial') {
    const partialObj = await bucket.get(objectKey, {
      range: { offset: parsed.start, length: parsed.length },
    });
    if (!partialObj) {
      return json({ error: 'OBJECT_NOT_FOUND', key: objectKey }, 404, corsHeaders);
    }
    return new Response(isR2BodyStream(partialObj.body), {
      status: 206,
      headers: {
        ...baseHeaders,
        'Content-Range': `bytes ${parsed.start}-${parsed.end}/${totalSize}`,
        'Content-Length': String(parsed.length),
      },
    });
  }

  const fullObj = await bucket.get(objectKey);
  if (!fullObj) {
    return json({ error: 'OBJECT_NOT_FOUND', key: objectKey }, 404, corsHeaders);
  }
  return new Response(isR2BodyStream(fullObj.body), {
    status: 200,
    headers: {
      ...baseHeaders,
      'Content-Length': String(totalSize),
    },
  });
}

async function resolveAuthenticatedPlayer(
  request: Request,
  db: D1DatabaseLike,
  allowedOrigins: string[]
): Promise<{ ok: true; playerId: string; sessionId: string } | { ok: false; status: number; error: string }> {
  const { token, source } = extractAuthToken(request);
  if (!token) {
    return { ok: false, status: 401, error: 'AUTHENTICATION_REQUIRED' };
  }
  if (source === 'cookie' && !verifyCookieMutationCsrf(request, allowedOrigins)) {
    return { ok: false, status: 403, error: 'CSRF_ORIGIN_CHECK_FAILED' };
  }

  const tokenHash = await sha256HexWeb(token);
  const session = await db
    .prepare(
      'SELECT id, player_id, expires_at FROM player_sessions WHERE token_hash = ?'
    )
    .bind(tokenHash)
    .first<{ id: string; player_id: string; expires_at: string }>();

  if (!session) {
    return { ok: false, status: 401, error: 'INVALID_OR_REVOKED_SESSION' };
  }
  const expiresMs = Date.parse(session.expires_at);
  if (!Number.isFinite(expiresMs) || expiresMs <= Date.now()) {
    return { ok: false, status: 401, error: 'SESSION_EXPIRED' };
  }

  return { ok: true, playerId: session.player_id, sessionId: session.id };
}

export async function handleWorkerRequest(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const { pathname } = url;

  if (!pathname.startsWith('/api/')) {
    return env.ASSETS.fetch(request);
  }

  const allowedOrigins = parseAllowedOrigins(env);
  const origin = request.headers.get('Origin');
  const host = request.headers.get('X-Forwarded-Host') ?? request.headers.get('Host') ?? url.host;
  const isPlayerRoute = pathname.startsWith('/api/player/') || pathname === '/api/saves';
  const corsHeaders = buildCorsHeaders(origin, host, allowedOrigins, isPlayerRoute);

  if (pathname.startsWith('/api/world/pmtiles-static/')) {
    const routeSegments = pathname.slice('/api/world/pmtiles-static/'.length).split('/').filter(Boolean);
    if (routeSegments.length !== 2 || !isValidRegionId(routeSegments[1])) {
      return json({ error: 'INVALID_STATIC_PMTILES_PATH' }, 400, corsHeaders);
    }
    return handleStaticChunkedPmtiles(request, env, routeSegments[0], routeSegments[1], corsHeaders);
  }

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  try {
    // 1. Health & binding diagnostics
    if (pathname === '/api/health') {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return json({ error: 'METHOD_NOT_ALLOWED' }, 405, { ...corsHeaders, Allow: 'GET, HEAD, OPTIONS' });
      }
      return json(
        {
          service: 'project-atlas-api',
          game: 'JAMES BOND',
          infrastructure: 'cloudflare-workers',
          environment: env.ENVIRONMENT ?? 'development',
          phase: '02.3',
          d1Bound: Boolean(env.ATLAS_DB),
          r2Bound: Boolean(env.ATLAS_WORLD_BUCKET),
          kvBound: Boolean(env.ATLAS_WORLD_SECTORS),
          persistentSectorStorage: env.ATLAS_WORLD_SECTORS ? 'workers-kv' : 'memory-only',
          worldSectorProvider: LIVE_WORLD_SECTOR_PROVIDER_VERSION,
          manifestVersion: env.WORLD_MANIFEST_VERSION ?? 'unconfigured',
          attribution: env.OSM_ATTRIBUTION ?? '© OpenStreetMap contributors',
        },
        200,
        corsHeaders
      );
    }

    // 2. World manifest. Prefer R2, then the versioned Worker static-asset bundle.
    if (pathname === '/api/world/manifest') {
      const cacheControl = env.ENVIRONMENT === 'local' ? 'no-store' : 'public, max-age=300';
      const fromR2 = await handleR2RangeObject(
        request,
        env.ATLAS_WORLD_BUCKET,
        'atlas/world/manifest.json',
        corsHeaders,
        cacheControl
      );
      if (fromR2.status !== 503 && fromR2.status !== 404) return fromR2;
      return handleStaticWorldAsset(
        request,
        env,
        '/_world-data/manifest.json',
        corsHeaders,
        cacheControl
      );
    }

    // 2b. World status & regions index (reads real R2 manifest when present; never fakes PUBLISHED)
    if (pathname === '/api/world/status' || pathname === '/api/world/regions') {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return json({ error: 'METHOD_NOT_ALLOWED' }, 405, { ...corsHeaders, Allow: 'GET, HEAD, OPTIONS' });
      }
      const envName = env.ENVIRONMENT ?? 'development';
      const manifestRead = await readWorldReleaseManifest(request, env);
      const manifest = manifestRead.manifest;
      if (manifestRead.error) {
        return json(
          { error: manifestRead.error, message: 'Stored world manifest failed schema validation.' },
          500,
          corsHeaders
        );
      }

      const worldDataStorage = manifestRead.storage ?? 'sample';
      const staticWorldDataAvailable = manifestRead.storage === 'static-assets';
      const worldDataAvailable = Boolean(manifest);
      const sourceMode = staticWorldDataAvailable ? 'PUBLISHED_WORLD' : (manifest?.sourceMode ?? 'SAMPLE_OSM');
      const regionsSummary = (['england', 'scotland'] as const).map((regionId) => {
        const entry = manifest?.regions?.[regionId];
        const fallbackState: WorldLifecycleStatus = 'NOT_STARTED';
        const hasChunkData = (entry?.chunksCount ?? 0) > 0;
        return {
          regionId,
          processingState: entry?.processingState ?? (entry?.pmtilesUrl || hasChunkData ? 'READY_LOCAL' : fallbackState),
          publicationState:
            entry?.publicationState ??
            (staticWorldDataAvailable && hasChunkData
              ? 'PUBLISHED'
              : entry?.pmtilesUrl
                ? (envName === 'local' ? 'READY_LOCAL' : 'PUBLISHED')
                : fallbackState),
          pmtilesAvailable: Boolean(entry?.pmtilesUrl),
          pmtilesUrl: entry?.pmtilesUrl ?? null,
          datasetVersion: entry?.datasetVersion ?? manifest?.version ?? null,
          sourceTimestamp: entry?.sourceTimestamp ?? null,
          bounds: entry?.bounds ?? null,
          chunksCount: entry?.chunksCount ?? 0,
          regionManifestUrl: entry?.regionManifestUrl ?? `/api/world/regions/${regionId}/manifest`,
          assetKind: entry?.assetKind ?? null,
        };
      });

      if (pathname === '/api/world/regions') {
        return json(
          {
            environment: envName,
            sourceMode,
            manifestAvailable: worldDataAvailable,
            staticWorldDataAvailable,
            worldDataStorage,
            version: manifest?.version ?? null,
            regions: regionsSummary,
            attribution: env.OSM_ATTRIBUTION ?? '© OpenStreetMap contributors',
          },
          200,
          corsHeaders
        );
      }

      return json(
        {
          environment: envName,
          sourceMode,
          d1Bound: Boolean(env.ATLAS_DB),
          r2Bound: Boolean(env.ATLAS_WORLD_BUCKET),
          staticWorldDataAvailable,
          worldDataStorage,
          manifestAvailable: worldDataAvailable,
          manifestVersion: manifest?.version ?? null,
          regions: regionsSummary,
          attribution: env.OSM_ATTRIBUTION ?? '© OpenStreetMap contributors',
        },
        200,
        corsHeaders
      );
    }

    // 2d. Live local OSM sector ingestion around an indexed settlement.
    // This is a bounded gameplay bubble, not a full-city or country download.
    if (pathname === '/api/world/nearby') {
      const sectorHeaders = {
        ...corsHeaders,
        'X-Atlas-World-Provider': LIVE_WORLD_SECTOR_PROVIDER_VERSION,
      };
      if (request.method !== 'GET') {
        return json({ error: 'METHOD_NOT_ALLOWED', allowed: ['GET', 'OPTIONS'], providerVersion: LIVE_WORLD_SECTOR_PROVIDER_VERSION }, 405, sectorHeaders);
      }
      const lat = Number(url.searchParams.get('lat'));
      const lon = Number(url.searchParams.get('lon'));
      const regionId = url.searchParams.get('region');
      const city = url.searchParams.get('city') ?? 'Local district';
      const radiusMeters = Number(url.searchParams.get('radius') ?? 320);
      if (!Number.isFinite(lat) || !Number.isFinite(lon) ||
          (regionId !== 'england' && regionId !== 'scotland') ||
          !Number.isFinite(radiusMeters)) {
        return json({ error: 'INVALID_SECTOR_REQUEST', message: 'Valid lat, lon, region and radius parameters are required.', providerVersion: LIVE_WORLD_SECTOR_PROVIDER_VERSION }, 400, { ...sectorHeaders, 'Cache-Control': 'no-store' });
      }

      const cacheKey = buildSectorCacheKey({ regionId, lat, lon, radiusMeters, city });
      const cached = nearbySectorCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        return json(
          { chunk: cached.chunk, sourceMode: 'ON_DEMAND_OSM', providerVersion: LIVE_WORLD_SECTOR_PROVIDER_VERSION, attribution: '© OpenStreetMap contributors', licence: 'ODbL 1.0', cached: true, cacheLayer: 'worker-memory' },
          200,
          { ...sectorHeaders, 'Cache-Control': 'public, max-age=3600' }
        );
      }

      // Durable cache survives Worker isolate restarts and deployments. KV is
      // deliberately best-effort: an unavailable/invalid cache entry never
      // prevents the upstream OSM sector request from running.
      const persistentChunk = await readWorldSectorCache(env.ATLAS_WORLD_SECTORS, cacheKey);
      if (persistentChunk) {
        nearbySectorCache.set(cacheKey, { expiresAt: Date.now() + 60 * 60 * 1000, chunk: persistentChunk });
        return json(
          { chunk: persistentChunk, sourceMode: 'ON_DEMAND_OSM', providerVersion: LIVE_WORLD_SECTOR_PROVIDER_VERSION, attribution: '© OpenStreetMap contributors', licence: 'ODbL 1.0', cached: true, cacheLayer: 'workers-kv' },
          200,
          { ...sectorHeaders, 'Cache-Control': 'public, max-age=3600' }
        );
      }

      const clientKey = request.headers.get('CF-Connecting-IP') ?? 'unknown-client';
      const now = Date.now();
      const recentHits = (nearbySectorHits.get(clientKey) ?? []).filter((time) => now - time < 60_000);
      if (recentHits.length >= 6) {
        return json({ error: 'SECTOR_RATE_LIMIT', message: 'Too many new map sectors requested. Try again in about a minute.', providerVersion: LIVE_WORLD_SECTOR_PROVIDER_VERSION }, 429, { ...sectorHeaders, 'Retry-After': '60', 'Cache-Control': 'no-store' });
      }
      recentHits.push(now);
      nearbySectorHits.set(clientKey, recentHits);

      try {
        const chunk = await fetchNearbyOsmChunk({ lat, lon, regionId, city, radiusMeters });
        const persisted = await writeWorldSectorCache(env.ATLAS_WORLD_SECTORS, cacheKey, chunk);
        nearbySectorCache.set(cacheKey, { expiresAt: now + 60 * 60 * 1000, chunk });
        while (nearbySectorCache.size > 48) {
          const oldest = nearbySectorCache.keys().next().value;
          if (oldest === undefined) break;
          nearbySectorCache.delete(oldest);
        }
        return json(
          { chunk, sourceMode: 'ON_DEMAND_OSM', providerVersion: LIVE_WORLD_SECTOR_PROVIDER_VERSION, attribution: '© OpenStreetMap contributors', licence: 'ODbL 1.0', cached: false, cachePersisted: persisted },
          200,
          { ...sectorHeaders, 'Cache-Control': 'public, max-age=3600' }
        );
      } catch (error) {
        const status = error instanceof NearbyOsmChunkError ? error.status : 502;
        const message = error instanceof Error ? error.message : 'Live OpenStreetMap sector request failed.';
        return json({ error: 'LIVE_OSM_UNAVAILABLE', message, providerVersion: LIVE_WORLD_SECTOR_PROVIDER_VERSION }, status, { ...sectorHeaders, 'Cache-Control': 'no-store' });
      }
    }

    // 2c. Region-specific manifest
    const regionManifestMatch = pathname.match(/^\/api\/world\/regions\/([a-z0-9-]+)\/manifest$/);
    if (regionManifestMatch) {
      const regionId = regionManifestMatch[1];
      if (!isValidRegionId(regionId)) {
        return json(
          { error: 'REGION_UNAVAILABLE', message: `Unsupported region '${regionId}'. Expected england or scotland.` },
          404,
          corsHeaders
        );
      }
      const cacheControl = env.ENVIRONMENT === 'local' ? 'no-store' : 'public, max-age=300';
      const fromR2 = await handleR2RangeObject(
        request,
        env.ATLAS_WORLD_BUCKET,
        `atlas/world/regions/${regionId}/manifest.json`,
        corsHeaders,
        cacheControl
      );
      if (fromR2.status !== 503 && fromR2.status !== 404) return fromR2;
      return handleStaticWorldAsset(
        request,
        env,
        `/_world-data/regions/${regionId}/manifest.json`,
        corsHeaders,
        cacheControl
      );
    }

    // 3. PMTiles v3 byte-range delivery (supports both clean `:region` alias and full versioned `.pmtiles` key)
    if (pathname.startsWith('/api/world/pmtiles/')) {
      const rawKey = pathname.slice('/api/world/pmtiles/'.length);
      if (isValidRegionId(rawKey)) {
        // Resolve region alias from manifest when available; otherwise return explicit 404
        if (!env.ATLAS_WORLD_BUCKET) {
          return json({ error: 'R2_BINDING_MISSING', message: 'ATLAS_WORLD_BUCKET is not provisioned yet.' }, 503, corsHeaders);
        }
        const manifestObj = await env.ATLAS_WORLD_BUCKET.get('atlas/world/manifest.json');
        let resolvedKey: string | null = null;
        if (manifestObj) {
          try {
            const text =
              typeof manifestObj.body === 'string'
                ? manifestObj.body
                : await new Response(isR2BodyStream(manifestObj.body)).text();
            const parsed = JSON.parse(text) as WorldReleaseManifest;
            const pmtilesUrl = parsed.regions?.[rawKey]?.pmtilesUrl;
            if (pmtilesUrl && pmtilesUrl.startsWith('/api/world/pmtiles/')) {
              resolvedKey = sanitizeR2Key(pmtilesUrl.slice('/api/world/pmtiles/'.length), ['.pmtiles']);
            }
          } catch {
            return json({ error: 'INVALID_MANIFEST' }, 500, corsHeaders);
          }
        }
        if (!resolvedKey) {
          return json(
            { error: 'ASSET_NOT_PUBLISHED', regionId: rawKey, message: `No PMTiles archive registered for region '${rawKey}'.` },
            404,
            corsHeaders
          );
        }
        return handleR2RangeObject(
          request,
          env.ATLAS_WORLD_BUCKET,
          `atlas/world/${resolvedKey}`,
          corsHeaders,
          env.ENVIRONMENT === 'local' ? 'no-store' : 'public, max-age=31536000, immutable'
        );
      }

      const safeKey = sanitizeR2Key(rawKey, ['.pmtiles']);
      if (!safeKey) {
        return json({ error: 'INVALID_PMTILES_KEY' }, 400, corsHeaders);
      }
      return handleR2RangeObject(
        request,
        env.ATLAS_WORLD_BUCKET,
        `atlas/world/${safeKey}`,
        corsHeaders,
        env.ENVIRONMENT === 'local' ? 'no-store' : 'public, max-age=31536000, immutable'
      );
    }

    // 4. Streaming world chunks (JSON/GeoJSON)
    if (pathname.startsWith('/api/world/chunks/')) {
      const rawKey = pathname.slice('/api/world/chunks/'.length);
      const safeKey = sanitizeR2Key(rawKey, ['.json', '.geojson']);
      if (!safeKey) {
        return json({ error: 'INVALID_CHUNK_KEY', message: 'Chunk key failed validation or extension check.' }, 400, corsHeaders);
      }
      const cacheControl = env.ENVIRONMENT === 'local' ? 'no-store' : 'public, max-age=86400, immutable';
      const fromR2 = await handleR2RangeObject(
        request,
        env.ATLAS_WORLD_BUCKET,
        `atlas/world/${safeKey}`,
        corsHeaders,
        cacheControl
      );
      if (fromR2.status !== 503 && fromR2.status !== 404) return fromR2;
      return handleStaticWorldAsset(
        request,
        env,
        `/_world-data/${safeKey}`,
        corsHeaders,
        cacheControl
      );
    }

    // 5. General versioned asset delivery (textures, GLB, audio)
    if (pathname.startsWith('/api/assets/')) {
      const rawKey = pathname.slice('/api/assets/'.length);
      const safeKey = sanitizeR2Key(rawKey, ['.glb', '.webp', '.png', '.jpg', '.jpeg', '.ogg', '.mp3', '.json', '.pmtiles']);
      if (!safeKey) {
        return json({ error: 'INVALID_ASSET_KEY' }, 400, corsHeaders);
      }
      return handleR2RangeObject(
        request,
        env.ATLAS_WORLD_BUCKET,
        `atlas/assets/${safeKey}`,
        corsHeaders,
        'public, max-age=86400'
      );
    }

    // 6. Guest Session creation (opaque token returned + HttpOnly cookie, SHA-256 hash stored in D1)
    if (pathname === '/api/player/session') {
      if (request.method !== 'POST') {
        return json({ error: 'METHOD_NOT_ALLOWED' }, 405, { ...corsHeaders, Allow: 'POST, OPTIONS' });
      }
      if (!env.ATLAS_DB) {
        return json(
          {
            error: 'D1_BINDING_MISSING',
            message: 'ATLAS_DB is not provisioned. Client remains in Local Cache Mode.',
          },
          503,
          corsHeaders
        );
      }
      const playerId = `ply_${crypto.randomUUID()}`;
      const sessionId = `ses_${crypto.randomUUID()}`;
      const codename = `ATLAS-${playerId.slice(4, 10).toUpperCase()}`;
      const opaqueToken = generateOpaqueToken(32);
      const tokenHash = await sha256HexWeb(opaqueToken);
      const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 24 * 30).toISOString();

      await env.ATLAS_DB.prepare(
        'INSERT INTO players (id, codename, display_name) VALUES (?, ?, ?)'
      )
        .bind(playerId, codename, 'Field Operative')
        .run();

      await env.ATLAS_DB.prepare(
        'INSERT INTO player_profiles (player_id, is_guest, last_region_id, last_chunk_id) VALUES (?, 1, ?, ?)'
      )
        .bind(playerId, 'england', 'england-london-whitehall')
        .run();

      await env.ATLAS_DB.prepare(
        'INSERT INTO player_sessions (id, player_id, token_hash, expires_at) VALUES (?, ?, ?, ?)'
      )
        .bind(sessionId, playerId, tokenHash, expiresAt)
        .run();

      return json(
        {
          playerId,
          codename,
          isGuest: true,
          expiresAt,
          token: opaqueToken,
        },
        201,
        {
          ...corsHeaders,
          'Set-Cookie': buildSessionCookie(opaqueToken),
        }
      );
    }

    // 7. Authenticated Player Profile
    if (pathname === '/api/player/profile') {
      if (request.method !== 'GET') {
        return json({ error: 'METHOD_NOT_ALLOWED' }, 405, { ...corsHeaders, Allow: 'GET, OPTIONS' });
      }
      if (!env.ATLAS_DB) {
        return json({ error: 'D1_BINDING_MISSING' }, 503, corsHeaders);
      }
      const auth = await resolveAuthenticatedPlayer(request, env.ATLAS_DB, allowedOrigins);
      if (!auth.ok) return json({ error: auth.error }, auth.status, corsHeaders);

      const player = await env.ATLAS_DB.prepare(
        'SELECT p.id, p.codename, p.display_name, p.created_at, pp.is_guest, pp.last_region_id, pp.last_chunk_id, pp.total_discovered_count FROM players p LEFT JOIN player_profiles pp ON pp.player_id = p.id WHERE p.id = ?'
      )
        .bind(auth.playerId)
        .first<Record<string, unknown>>();

      if (!player) return json({ error: 'PROFILE_NOT_FOUND' }, 404, corsHeaders);
      return json({ profile: player }, 200, corsHeaders);
    }

    // 8. Authenticated Cloud Saves collection
    if (pathname === '/api/player/saves') {
      if (!env.ATLAS_DB) {
        return json(
          {
            error: 'D1_BINDING_MISSING',
            message: 'ATLAS_DB is not bound. Local Cache Mode is active.',
          },
          503,
          corsHeaders
        );
      }
      const auth = await resolveAuthenticatedPlayer(request, env.ATLAS_DB, allowedOrigins);
      if (!auth.ok) return json({ error: auth.error }, auth.status, corsHeaders);

      if (request.method === 'GET') {
        const rows = await env.ATLAS_DB.prepare(
          'SELECT slot_id, slot_number, label, region_id, chunk_id, version, schema_version, payload_bytes, updated_at FROM player_save_versions WHERE player_id = ? ORDER BY slot_number ASC'
        )
          .bind(auth.playerId)
          .all<Record<string, unknown>>();
        return json({ saves: rows.results }, 200, corsHeaders);
      }

      if (request.method === 'POST') {
        let body: unknown;
        try {
          body = await request.json();
        } catch {
          return json({ error: 'INVALID_JSON_BODY' }, 400, corsHeaders);
        }
        const validated = validateSavePayload(body);
        if (!validated.ok) {
          return json({ error: validated.error }, 400, corsHeaders);
        }
        const v = validated.value;

        const existing = await env.ATLAS_DB.prepare(
          'SELECT slot_id, version, updated_at FROM player_save_versions WHERE player_id = ? AND slot_number = ?'
        )
          .bind(auth.playerId, v.slotNumber)
          .first<{ slot_id: string; version: number; updated_at: string }>();

        if (existing) {
          if (v.expectedVersion !== null && existing.version !== v.expectedVersion) {
            return json(
              {
                error: 'SAVE_VERSION_CONFLICT',
                message: 'A newer cloud save exists for this slot.',
                currentVersion: existing.version,
                updatedAt: existing.updated_at,
                slotId: existing.slot_id,
              },
              409,
              corsHeaders
            );
          }
          const nextVersion = existing.version + 1;
          const nowIso = new Date().toISOString();
          await env.ATLAS_DB.prepare(
            'UPDATE player_save_versions SET label = ?, region_id = ?, chunk_id = ?, payload_json = ?, payload_bytes = ?, version = ?, schema_version = ?, updated_at = ? WHERE slot_id = ? AND player_id = ?'
          )
            .bind(
              v.label,
              v.regionId,
              v.chunkId,
              v.payloadJson,
              v.payloadBytes,
              nextVersion,
              v.schemaVersion,
              nowIso,
              existing.slot_id,
              auth.playerId
            )
            .run();

          return json(
            {
              slotId: existing.slot_id,
              slotNumber: v.slotNumber,
              version: nextVersion,
              updatedAt: nowIso,
            },
            200,
            corsHeaders
          );
        }

        const slotId = `sav_${crypto.randomUUID()}`;
        const nowIso = new Date().toISOString();
        await env.ATLAS_DB.prepare(
          'INSERT INTO player_save_versions (slot_id, player_id, slot_number, label, region_id, chunk_id, payload_json, payload_bytes, version, schema_version, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)'
        )
          .bind(
            slotId,
            auth.playerId,
            v.slotNumber,
            v.label,
            v.regionId,
            v.chunkId,
            v.payloadJson,
            v.payloadBytes,
            v.schemaVersion,
            nowIso
          )
          .run();

        await env.ATLAS_DB.prepare(
          'UPDATE player_profiles SET last_region_id = ?, last_chunk_id = ?, last_seen_at = ? WHERE player_id = ?'
        )
          .bind(v.regionId, v.chunkId, nowIso, auth.playerId)
          .run();

        return json(
          {
            slotId,
            slotNumber: v.slotNumber,
            version: 1,
            updatedAt: nowIso,
          },
          201,
          corsHeaders
        );
      }

      return json({ error: 'METHOD_NOT_ALLOWED' }, 405, { ...corsHeaders, Allow: 'GET, POST, OPTIONS' });
    }

    // 9. Single Cloud Save (GET / DELETE with ownership enforcement)
    if (pathname.startsWith('/api/player/saves/')) {
      if (!env.ATLAS_DB) {
        return json({ error: 'D1_BINDING_MISSING' }, 503, corsHeaders);
      }
      const slotId = pathname.slice('/api/player/saves/'.length);
      if (!/^[a-zA-Z0-9_\-]{6,64}$/.test(slotId)) {
        return json({ error: 'INVALID_SLOT_ID' }, 400, corsHeaders);
      }
      const auth = await resolveAuthenticatedPlayer(request, env.ATLAS_DB, allowedOrigins);
      if (!auth.ok) return json({ error: auth.error }, auth.status, corsHeaders);

      if (request.method === 'GET') {
        const row = await env.ATLAS_DB.prepare(
          'SELECT slot_id, slot_number, label, region_id, chunk_id, payload_json, version, schema_version, updated_at FROM player_save_versions WHERE slot_id = ? AND player_id = ?'
        )
          .bind(slotId, auth.playerId)
          .first<Record<string, unknown>>();
        if (!row) return json({ error: 'SAVE_NOT_FOUND' }, 404, corsHeaders);
        return json({ save: row }, 200, corsHeaders);
      }

      if (request.method === 'DELETE') {
        const existing = await env.ATLAS_DB.prepare(
          'SELECT slot_id FROM player_save_versions WHERE slot_id = ? AND player_id = ?'
        )
          .bind(slotId, auth.playerId)
          .first<{ slot_id: string }>();
        if (!existing) return json({ error: 'SAVE_NOT_FOUND' }, 404, corsHeaders);

        await env.ATLAS_DB.prepare(
          'DELETE FROM player_save_versions WHERE slot_id = ? AND player_id = ?'
        )
          .bind(slotId, auth.playerId)
          .run();
        return json({ deleted: true, slotId }, 200, corsHeaders);
      }

      return json({ error: 'METHOD_NOT_ALLOWED' }, 405, { ...corsHeaders, Allow: 'GET, DELETE, OPTIONS' });
    }

    // 10. Missions catalog
    if (pathname === '/api/missions') {
      if (request.method !== 'GET') {
        return json({ error: 'METHOD_NOT_ALLOWED' }, 405, { ...corsHeaders, Allow: 'GET, OPTIONS' });
      }
      if (!env.ATLAS_DB) {
        return json({ error: 'D1_BINDING_MISSING' }, 503, corsHeaders);
      }
      const rows = await env.ATLAS_DB.prepare(
        'SELECT id, title, region_id, chunk_id, location_label, priority FROM mission_definitions'
      ).all();
      return json({ missions: rows.results }, 200, corsHeaders);
    }

    return json({ error: 'NOT_FOUND', path: pathname }, 404, corsHeaders);
  } catch (err) {
    return json(
      {
        error: 'INTERNAL_WORKER_ERROR',
        message: err instanceof Error ? err.message : 'Unexpected server error',
      },
      500,
      corsHeaders
    );
  }
}

export default {
  fetch: handleWorkerRequest,
};
