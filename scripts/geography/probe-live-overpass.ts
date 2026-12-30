/**
 * Live smoke test for the public Overpass provider chain and the production OSM
 * conversion/validation path. It makes one bounded request per provider, only
 * failing over on transient errors; HTTP 429 is never retried or bypassed.
 *
 * Run with: npm run world:probe-overpass
 */
import { fetchNearbyOsmChunk } from '../../workers/api/worldOnDemand';
import { validateWorldChunkData } from '../../src/geospatial/ingestion';

async function main(): Promise<void> {
  const input = {
    lat: 51.50362,
    lon: -0.12621,
    regionId: 'england' as const,
    city: 'Whitehall live upstream verification',
    radiusMeters: 220,
  };
  const startedAt = Date.now();
  const chunk = await fetchNearbyOsmChunk(input);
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
