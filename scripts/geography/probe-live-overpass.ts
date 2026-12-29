/**
 * Live smoke test for the real public Overpass API and the production OSM
 * conversion/validation path. This deliberately makes one small request.
 *
 * Run with: npm run world:probe-overpass
 */
import { fetchNearbyOsmChunk } from '../../workers/api/worldOnDemand';
import { validateWorldChunkData } from '../../src/geospatial/ingestion';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchWithRetry(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  let lastError = 'Unknown upstream error';
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(input, {
        ...init,
        signal: AbortSignal.timeout(25_000),
      });
      if (response.ok) return response;
      lastError = `HTTP ${response.status}`;
      if (response.status !== 429 && response.status < 500) return response;
      if (attempt < 2) {
        const retryAfter = Number(response.headers.get('Retry-After'));
        await wait(Number.isFinite(retryAfter) && retryAfter >= 1 && retryAfter <= 10 ? retryAfter * 1000 : (attempt + 1) * 2_000);
      }
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      if (attempt < 2) await wait((attempt + 1) * 2_000);
    }
  }
  throw new Error(`Live Overpass endpoint remained unavailable after three attempts: ${lastError}`);
}

async function main(): Promise<void> {
  const input = {
    lat: 51.50362,
    lon: -0.12621,
    regionId: 'england' as const,
    city: 'Whitehall live upstream verification',
    radiusMeters: 220,
  };
  const startedAt = Date.now();
  const chunk = await fetchNearbyOsmChunk(input, fetchWithRetry);
  const validation = validateWorldChunkData(chunk);
  if (!validation.valid) {
    throw new Error(`Live Overpass conversion failed schema validation: ${validation.errors.slice(0, 5).join('; ')}`);
  }
  if (chunk.counts.buildings < 1 || chunk.counts.roads < 1) {
    throw new Error(`Live Overpass response was valid but unexpectedly sparse: ${chunk.counts.buildings} buildings, ${chunk.counts.roads} roads.`);
  }
  console.log(JSON.stringify({
    status: 'LIVE_OVERPASS_OK',
    service: 'VK Maps / Private.coffee public Overpass provider chain',
    requestCenter: { lat: input.lat, lon: input.lon },
    radiusMeters: input.radiusMeters,
    chunkId: chunk.chunkId,
    buildings: chunk.counts.buildings,
    roads: chunk.counts.roads,
    railways: chunk.counts.railways,
    greenAreas: chunk.counts.greenAreas,
    waterAreas: chunk.counts.waterAreas,
    pois: chunk.counts.pois,
    osmTimestamp: chunk.metadata.osmTimestamp,
    validationErrors: validation.errors.length,
    elapsedMs: Date.now() - startedAt,
  }, null, 2));
}

const entryPath = process.argv[1] ?? '';
if (entryPath.includes('probe-live-overpass')) {
  main().catch((error: unknown) => {
    console.error('[LIVE OVERPASS VERIFICATION FAILED]', error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
