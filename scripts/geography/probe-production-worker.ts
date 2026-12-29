/**
 * End-to-end live smoke test against the deployed Cloudflare Worker.
 *
 * Verifies:
 * 1. Production health and Workers KV binding.
 * 2. A real public OSM request through the production Worker route.
 * 3. The Worker's actual OSM -> WorldChunkData conversion and client schema.
 * 4. Successful persistence of the returned sector in Workers KV.
 *
 * One uncached request is deliberately made per run to respect Overpass quotas.
 */
import { validateWorldChunkData } from '../../src/geospatial/ingestion';
import type { WorldChunkData } from '../../src/shared/types/atlas';

const BASE_URL = (process.env.ATLAS_WORKER_URL ?? 'https://james-bond.zubair5mw.workers.dev').replace(/\/$/, '');

async function fetchJson<T>(url: string, timeoutMs = 30_000): Promise<{ response: Response; payload: T }> {
  const response = await fetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  const body = await response.text();
  let payload: T;
  try {
    payload = JSON.parse(body) as T;
  } catch {
    throw new Error(`Expected JSON from ${url}; HTTP ${response.status}, body: ${body.slice(0, 300)}`);
  }
  if (!response.ok) {
    throw new Error(`Production Worker returned HTTP ${response.status} from ${url}: ${body.slice(0, 500)}`);
  }
  return { response, payload };
}

async function main(): Promise<void> {
  const startedAt = Date.now();
  const healthUrl = `${BASE_URL}/api/health`;
  const { payload: health } = await fetchJson<{
    service?: string;
    d1Bound?: boolean;
    r2Bound?: boolean;
    kvBound?: boolean;
    persistentSectorStorage?: string;
    environment?: string;
  }>(healthUrl);

  if (health.service !== 'project-atlas-api') throw new Error('Production health check did not identify the Atlas API.');
  if (health.kvBound !== true || health.persistentSectorStorage !== 'workers-kv') {
    throw new Error('Production Worker does not report the expected Workers KV binding.');
  }
  if (health.r2Bound !== false) {
    throw new Error('Unexpected R2 binding state: this audit expects R2 to remain disabled, not to claim national archive storage.');
  }

  const city = `Phase F live verification ${Date.now()}`;
  const params = new URLSearchParams({
    lat: '51.50362',
    lon: '-0.12621',
    region: 'england',
    city,
    radius: '220',
  });
  const nearbyUrl = `${BASE_URL}/api/world/nearby?${params.toString()}`;
  const { payload } = await fetchJson<{
    chunk?: WorldChunkData;
    sourceMode?: string;
    cached?: boolean;
    cachePersisted?: boolean;
    cacheLayer?: string;
    attribution?: string;
    licence?: string;
  }>(nearbyUrl);

  if (!payload.chunk) throw new Error('Production nearby-sector route did not return a WorldChunkData payload.');
  const validation = validateWorldChunkData(payload.chunk);
  if (!validation.valid) {
    throw new Error(`Production Worker OSM conversion failed schema validation: ${validation.errors.slice(0, 5).join('; ')}`);
  }
  if (payload.sourceMode !== 'ON_DEMAND_OSM') throw new Error(`Unexpected sector source mode: ${payload.sourceMode}`);
  if (payload.cachePersisted !== true) throw new Error('Production Worker returned the sector but did not confirm a successful Workers KV write.');
  if (payload.chunk.counts.buildings < 1 || payload.chunk.counts.roads < 1) {
    throw new Error(`Production Worker returned a sparse live area: ${payload.chunk.counts.buildings} buildings, ${payload.chunk.counts.roads} roads.`);
  }
  if (!payload.attribution?.includes('OpenStreetMap') || payload.licence !== 'ODbL 1.0') {
    throw new Error('Production OSM response is missing its attribution or ODbL licence label.');
  }

  console.log(JSON.stringify({
    status: 'PRODUCTION_WORKER_LIVE_OK',
    worker: BASE_URL,
    environment: health.environment,
    d1Bound: health.d1Bound,
    r2Bound: health.r2Bound,
    kvBound: health.kvBound,
    persistentSectorStorage: health.persistentSectorStorage,
    sourceMode: payload.sourceMode,
    cachePersisted: payload.cachePersisted,
    chunkId: payload.chunk.chunkId,
    city: payload.chunk.city,
    buildings: payload.chunk.counts.buildings,
    roads: payload.chunk.counts.roads,
    railways: payload.chunk.counts.railways,
    greenAreas: payload.chunk.counts.greenAreas,
    waterAreas: payload.chunk.counts.waterAreas,
    pois: payload.chunk.counts.pois,
    validationErrors: validation.errors.length,
    elapsedMs: Date.now() - startedAt,
  }, null, 2));
}

main().catch((error: unknown) => {
  console.error('[PRODUCTION WORKER VERIFICATION FAILED]', error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
