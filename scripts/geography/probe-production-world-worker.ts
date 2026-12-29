/**
 * Production smoke test for the deployed Cloudflare World Worker.
 *
 * This performs one bounded live OSM sector request against the production
 * Worker and requires the response to confirm a successful Workers KV write.
 *
 * Run with: npm run world:probe-production-worker
 */
import { validateWorldChunkData } from '../../src/geospatial/ingestion';

const DEFAULT_BASE_URL = 'https://james-bond.zubair5mw.workers.dev';

async function getJson(url: URL, label: string): Promise<Record<string, unknown>> {
  const response = await fetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(35_000),
    cache: 'no-store',
  });
  const text = await response.text();
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new Error(`${label} returned non-JSON HTTP ${response.status}: ${text.slice(0, 240)}`);
  }
  if (!response.ok) {
    throw new Error(`${label} failed with HTTP ${response.status}: ${JSON.stringify(payload).slice(0, 500)}`);
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error(`${label} returned an unexpected JSON shape.`);
  }
  return payload as Record<string, unknown>;
}

async function main(): Promise<void> {
  const baseUrl = (process.env.ATLAS_WORKER_BASE_URL ?? DEFAULT_BASE_URL).replace(/\/+$/, '');
  const origin = new URL(baseUrl);
  if (origin.protocol !== 'https:') throw new Error('Production Worker smoke test requires HTTPS.');

  const health = await getJson(new URL('/api/health', origin), 'Production Worker health');
  if (health.kvBound !== true || health.persistentSectorStorage !== 'workers-kv') {
    throw new Error(`Production Worker does not report a bound persistent KV namespace: ${JSON.stringify({
      kvBound: health.kvBound,
      persistentSectorStorage: health.persistentSectorStorage,
    })}`);
  }

  // A unique city label creates a fresh cache key while the geographic request
  // remains a small 220 m Whitehall sample. The endpoint enforces its own caps.
  const uniqueCity = `ci-kv-smoke-${Date.now()}`;
  const sectorUrl = new URL('/api/world/nearby', origin);
  sectorUrl.searchParams.set('lat', '51.50362');
  sectorUrl.searchParams.set('lon', '-0.12621');
  sectorUrl.searchParams.set('region', 'england');
  sectorUrl.searchParams.set('city', uniqueCity);
  sectorUrl.searchParams.set('radius', '220');

  const sector = await getJson(sectorUrl, 'Production Worker live OSM sector');
  if (sector.sourceMode !== 'ON_DEMAND_OSM' || sector.cachePersisted !== true) {
    throw new Error(`Production sector was not confirmed as persisted in Workers KV: ${JSON.stringify({
      sourceMode: sector.sourceMode,
      cachePersisted: sector.cachePersisted,
      cached: sector.cached,
    })}`);
  }

  const chunk = sector.chunk;
  if (!chunk || typeof chunk !== 'object' || Array.isArray(chunk)) {
    throw new Error('Production Worker returned no OSM WorldChunkData object.');
  }
  const validation = validateWorldChunkData(chunk as Parameters<typeof validateWorldChunkData>[0]);
  if (!validation.valid) {
    throw new Error(`Production Worker chunk failed schema validation: ${validation.errors.slice(0, 8).join('; ')}`);
  }
  const counts = (chunk as { counts?: Record<string, unknown> }).counts;
  const buildings = Number(counts?.buildings ?? 0);
  const roads = Number(counts?.roads ?? 0);
  if (!Number.isFinite(buildings) || buildings < 1 || !Number.isFinite(roads) || roads < 1) {
    throw new Error(`Production Worker returned an unexpectedly sparse sector: ${JSON.stringify(counts)}`);
  }

  console.log(JSON.stringify({
    status: 'PRODUCTION_WORKER_KV_SMOKE_OK',
    worker: origin.origin,
    sourceMode: sector.sourceMode,
    kvWriteConfirmed: sector.cachePersisted,
    uniqueCacheLabel: uniqueCity,
    chunkId: (chunk as { chunkId?: string }).chunkId ?? null,
    counts,
    validationErrors: validation.errors.length,
    attribution: sector.attribution ?? null,
    licence: sector.licence ?? null,
  }, null, 2));
}

main().catch((error: unknown) => {
  console.error('[PRODUCTION WORKER KV SMOKE FAILED]', error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
