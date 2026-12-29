/**
 * Fetch and bake real elevation samples for all eight bundled playable districts.
 *
 * Run with: npm run world:bake-dem
 * Uses the same OpenTopoData EU-DEM/SRTM provider contract as live sectors.
 * Each request contains exactly 100 samples (10x10), and requests are spaced
 * to avoid hammering the public service. No placeholder elevations are emitted.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { WorldTerrainGrid, WorldChunkData } from '../../src/shared/types/atlas';
import { fetchTerrainElevationGrid } from '../../workers/api/worldOnDemand';

const DATA_DIR = path.resolve('src/geospatial/data');
const CHUNK_FILES = [
  'chunk_london_whitehall.json',
  'chunk_london_trafalgar.json',
  'chunk_manchester_civic.json',
  'chunk_cotswolds_bourton.json',
  'chunk_york_ouse.json',
  'chunk_edinburgh_oldtown.json',
  'chunk_glasgow_george.json',
  'chunk_inverness_river.json',
] as const;
const REQUEST_GAP_MS = 1_500;
const MAX_ATTEMPTS = 4;

export function isValidBakedTerrainGrid(value: unknown): value is WorldTerrainGrid {
  if (!value || typeof value !== 'object') return false;
  const grid = value as Partial<WorldTerrainGrid>;
  if (grid.columns !== 10 || grid.rows !== 10 || !Array.isArray(grid.points) || grid.points.length !== 100) return false;
  if (typeof grid.source !== 'string' || grid.source.trim().length === 0) return false;
  if (typeof grid.referenceElevationM !== 'number' || !Number.isFinite(grid.referenceElevationM)) return false;
  return grid.points.every((point) =>
    Boolean(point) &&
    Number.isFinite(point.x) &&
    Number.isFinite(point.z) &&
    Number.isFinite(point.elevationM)
  );
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithRetry(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  let lastStatus = 503;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    try {
      const response = await fetch(input, init);
      if (response.ok) return response;
      lastStatus = response.status;
      if (response.status !== 429 && response.status < 500) return response;
    } catch {
      // Retry transient network errors with bounded exponential backoff.
    }
    if (attempt + 1 < MAX_ATTEMPTS) await delay(1_500 * (attempt + 1));
  }
  return new Response(JSON.stringify({ status: 'ERROR', message: `DEM provider unavailable after retries (HTTP ${lastStatus}).` }), {
    status: 503,
    headers: { 'Content-Type': 'application/json' },
  });
}

function readChunk(filePath: string): WorldChunkData {
  const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as WorldChunkData;
  if (!parsed || !parsed.bounds || !parsed.origin || !parsed.chunkId) {
    throw new Error(`Invalid bundled world chunk schema: ${filePath}`);
  }
  return parsed;
}

async function main(): Promise<void> {
  const force = process.argv.includes('--force');
  const results: Array<{ file: string; chunkId: string; source: string; sampleCount: number; status: string }> = [];
  let previousRequestAt = 0;

  for (const file of CHUNK_FILES) {
    const filePath = path.join(DATA_DIR, file);
    const chunk = readChunk(filePath);
    if (!force && isValidBakedTerrainGrid(chunk.terrain)) {
      results.push({ file, chunkId: chunk.chunkId, source: chunk.terrain.source, sampleCount: chunk.terrain.points.length, status: 'already-baked' });
      continue;
    }

    const waitMs = REQUEST_GAP_MS - (Date.now() - previousRequestAt);
    if (previousRequestAt > 0 && waitMs > 0) await delay(waitMs);
    previousRequestAt = Date.now();

    const grid = await fetchTerrainElevationGrid(chunk.bounds, chunk.origin, fetchWithRetry);
    if (!isValidBakedTerrainGrid(grid)) {
      throw new Error(`No complete real DEM grid returned for ${chunk.chunkId}; stopping without writing a partial file.`);
    }

    chunk.terrain = grid;
    const serialized = JSON.stringify(chunk);
    const temporary = `${filePath}.dem.tmp`;
    fs.writeFileSync(temporary, serialized, 'utf8');
    fs.renameSync(temporary, filePath);
    results.push({ file, chunkId: chunk.chunkId, source: grid.source, sampleCount: grid.points.length, status: 'baked' });
    console.log(`[BAKED] ${chunk.chunkId}: ${grid.source} (${grid.points.length} samples)`);
  }

  const incomplete = results.filter((result) => result.sampleCount !== 100);
  if (incomplete.length > 0 || results.length !== CHUNK_FILES.length) {
    throw new Error('Bundled DEM validation failed: one or more districts are incomplete.');
  }
  console.log(JSON.stringify({ status: 'ALL_BUNDLED_DEM_VALID', districts: results.length, results }, null, 2));
}

const entryPath = process.argv[1] ?? '';
if (entryPath.includes('bake-bundled-dem')) {
  main().catch((error: unknown) => {
    console.error('[BUNDLED DEM BAKE FAILED]', error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
