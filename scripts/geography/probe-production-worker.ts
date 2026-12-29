/**
 * End-to-end live smoke test against the deployed Cloudflare Worker.
 *
 * Waits for the main-branch deployment's provider marker before issuing one
 * bounded real OSM request. It then validates the converted chunk and requires
 * the production Workers KV write to succeed.
 */
import { validateWorldChunkData } from '../../src/geospatial/ingestion';
import type { WorldChunkData } from '../../src/shared/types/atlas';

const BASE_URL = (() => {
  let value = process.env.ATLAS_WORKER_URL ?? 'https://james-bond.zubair5mw.workers.dev';
  while (value.endsWith('/')) value = value.slice(0, -1);
  return value;
})();
const EXPECTED_PROVIDER = 'overpass-failover-v1';
const DEPLOYMENT_WAIT_ATTEMPTS = 30;
const DEPLOYMENT_WAIT_INTERVAL_MS = 5_000;

interface ProductionHealth {
  service?: string;
  d1Bound?: boolean;
  r2Bound?: boolean;
  kvBound?: boolean;
  persistentSectorStorage?: string;
  environment?: string;
  worldSectorProvider?: string;
}

async function fetchJson<T>(url: string, timeoutMs = 30_000): Promise<{ response: Response; payload: T }> {
  const response = await fetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
    cache: 'no-store',
  });
  const body = await response.text();
  let payload: T;
  try {
    payload = JSON.parse(body) as T;
  } catch {
    throw new Error(`Expected JSON from ${url}; HTTP ${response.status}, body: ${body.slice(0, 300)}`);
  }
  if (!response.ok) {
    throw new Error(`Production Worker returned HTTP ${response.status} from ${url}; provider=${response.headers.get('X-Atlas-World-Provider') ?? 'unreported'}; cf-ray=${response.headers.get('cf-ray') ?? 'unreported'}; body=${body.slice(0, 900)}`);
  }
  return { response, payload };
}

async function waitForDeployedWorker(): Promise<ProductionHealth> {
  const healthUrl = `${BASE_URL}/api/health`;
  let lastState = 'The health endpoint has not responded yet.';

  for (let attempt = 1; attempt <= DEPLOYMENT_WAIT_ATTEMPTS; attempt += 1) {
    try {
      const { payload } = await fetchJson<ProductionHealth>(healthUrl, 8_000);
      if (payload.service === 'project-atlas-api' && payload.worldSectorProvider === EXPECTED_PROVIDER) {
        return payload;
      }
      lastState = `Worker still reports provider ${payload.worldSectorProvider ?? 'unknown'}.`;
    } catch (error) {
      lastState = error instanceof Error ? error.message : String(error);
    }

    if (attempt < DEPLOYMENT_WAIT_ATTEMPTS) {
      console.log(`Waiting for Cloudflare production deployment (${attempt}/${DEPLOYMENT_WAIT_ATTEMPTS}): ${lastState}`);
      await new Promise((resolve) => setTimeout(resolve, DEPLOYMENT_WAIT_INTERVAL_MS));
    }
  }

  throw new Error(`Production Worker did not deploy ${EXPECTED_PROVIDER} within the verification window. Last state: ${lastState}`);
}

async function main(): Promise<void> {
  const startedAt = Date.now();
  const health = await waitForDeployedWorker();

  if (health.kvBound !== true || health.persistentSectorStorage !== 'workers-kv') {
    throw new Error(`Production Worker does not report the expected Workers KV binding: ${JSON.stringify({
      kvBound: health.kvBound,
      persistentSectorStorage: health.persistentSectorStorage,
    })}`);
  }
  if (health.r2Bound !== false) {
    throw new Error('Unexpected R2 binding state: the national archive bucket is not provisioned.');
  }

  // The unique label creates a new seven-day KV key; the geographic request
  // remains one bounded 220 m Whitehall sample and is capped by the Worker.
  const city = `Phase F production KV verification ${Date.now()}`;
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
    providerVersion?: string;
    cached?: boolean;
    cachePersisted?: boolean;
    cacheLayer?: string;
    attribution?: string;
    licence?: string;
  }>(nearbyUrl, 35_000);

  if (!payload.chunk) throw new Error('Production nearby-sector route did not return a WorldChunkData payload.');
  const validation = validateWorldChunkData(payload.chunk);
  if (!validation.valid) {
    throw new Error(`Production Worker OSM conversion failed schema validation: ${validation.errors.slice(0, 5).join('; ')}`);
  }
  if (payload.providerVersion !== EXPECTED_PROVIDER) throw new Error(`Nearby route ran provider ${payload.providerVersion ?? 'unknown'}, expected ${EXPECTED_PROVIDER}.`);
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
    worldSectorProvider: health.worldSectorProvider,
    sourceMode: payload.sourceMode,
    sectorProviderVersion: payload.providerVersion,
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
