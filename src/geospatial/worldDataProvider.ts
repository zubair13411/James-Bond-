/**
 * JAMES BOND — Modular World Data Provider Architecture (Phase 02.3)
 *
 * Decouples Three.js AtlasEngine from where chunk manifests and geometry come from:
 *  - SampleWorldDataProvider: preserves all 8 bundled real OSM districts
 *  - LocalWorldDataProvider: reads local Wrangler Worker API (no remote billing)
 *  - CloudflareWorldDataProvider: reads remote Worker API (/api/world/*)
 *
 * All providers handle missing chunks gracefully without crashing or inventing
 * fake geometry, deduplicate concurrent in-flight requests, and respect AbortSignal.
 */

import type { RegionId, WorldChunkData } from '../shared/types/atlas';
import { validateWorldChunkData } from './ingestion';
import type {
  ChunkManifestEntry,
  RegionReleaseManifest,
  WorldSourceMode,
  WorldStatusResponse,
} from '../shared/types/worldContract';
import {
  ALL_CHUNKS_LIST,
  getAdjacentChunksFor,
  PLAYABLE_CHUNKS,
} from './worldRegistry';
import {
  fetchRegionManifest,
  fetchRemoteWorldChunk,
  fetchWorldStatus,
} from '../backend/api/cloudSaveClient';

const liveSettlementChunkCache = new Map<string, WorldChunkData>();
const liveSettlementChunkFlights = new Map<string, Promise<WorldChunkData>>();

export interface WorldSectorLocation {
  id: string;
  name: string;
  region: RegionId;
  lat: number;
  lon: number;
}

/** Requests a small, real OSM gameplay sector centred on a real UK map coordinate. */
export async function fetchSettlementWorldChunk(settlement: WorldSectorLocation): Promise<WorldChunkData> {
  const cached = liveSettlementChunkCache.get(settlement.id);
  if (cached) return cached;
  const current = liveSettlementChunkFlights.get(settlement.id);
  if (current) return current;

  const promise = (async () => {
    const params = new URLSearchParams({
      lat: String(settlement.lat),
      lon: String(settlement.lon),
      region: settlement.region,
      city: settlement.name,
      radius: '320',
    });
    const response = await fetch(`/api/world/nearby?${params.toString()}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    const payload = await response.json() as { chunk?: WorldChunkData; message?: string; error?: string };
    if (!response.ok || !payload.chunk) {
      throw new Error(payload.message ?? payload.error ?? `Live OSM sector request failed (HTTP ${response.status}).`);
    }
    const validation = validateWorldChunkData(payload.chunk);
    if (!validation.valid) {
      throw new Error(`Live OSM sector failed client validation: ${validation.errors.slice(0, 3).join('; ')}`);
    }
    liveSettlementChunkCache.set(settlement.id, payload.chunk);
    return payload.chunk;
  })().finally(() => {
    liveSettlementChunkFlights.delete(settlement.id);
  });

  liveSettlementChunkFlights.set(settlement.id, promise);
  return promise;
}

export interface WorldDataProvider {
  readonly mode: WorldSourceMode;
  readonly label: string;
  listSampleChunks(): WorldChunkData[];
  getChunkById(chunkId: string, signal?: AbortSignal): Promise<WorldChunkData | null>;
  getAdjacentChunks(primary: WorldChunkData, signal?: AbortSignal): Promise<WorldChunkData[]>;
  getRegionManifest(regionId: 'england' | 'scotland'): Promise<RegionReleaseManifest | null>;
  getWorldStatus(): Promise<WorldStatusResponse | null>;
}

/**
 * Preserves the 8 bundled real Overpass OSM districts for offline play and fallback.
 */
export class SampleWorldDataProvider implements WorldDataProvider {
  readonly mode: WorldSourceMode = 'SAMPLE_OSM';
  readonly label = 'SAMPLE OSM MODE';

  listSampleChunks(): WorldChunkData[] {
    return ALL_CHUNKS_LIST;
  }

  async getChunkById(chunkId: string): Promise<WorldChunkData | null> {
    return PLAYABLE_CHUNKS[chunkId] ?? null;
  }

  async getAdjacentChunks(primary: WorldChunkData): Promise<WorldChunkData[]> {
    return getAdjacentChunksFor(primary.chunkId);
  }

  async getRegionManifest(): Promise<RegionReleaseManifest | null> {
    return null;
  }

  async getWorldStatus(): Promise<WorldStatusResponse | null> {
    return null;
  }
}

/**
 * Shared manifest-driven provider for both Local Wrangler R2 simulation and
 * Remote Cloudflare R2 Workers. Falls back gracefully to SampleWorldDataProvider
 * for bundled districts if a remote chunk is unavailable.
 */
class WorkerBackedWorldDataProvider implements WorldDataProvider {
  readonly mode: WorldSourceMode;
  readonly label: string;
  private readonly fallback = new SampleWorldDataProvider();
  private readonly inFlight = new Map<string, Promise<WorldChunkData | null>>();
  private readonly manifestCache = new Map<'england' | 'scotland', RegionReleaseManifest | null>();
  private readonly chunkCache = new Map<string, WorldChunkData>();

  constructor(mode: WorldSourceMode, label: string) {
    this.mode = mode;
    this.label = label;
  }

  listSampleChunks(): WorldChunkData[] {
    return this.fallback.listSampleChunks();
  }

  async getWorldStatus(): Promise<WorldStatusResponse | null> {
    return fetchWorldStatus();
  }

  async getRegionManifest(regionId: 'england' | 'scotland'): Promise<RegionReleaseManifest | null> {
    if (this.manifestCache.has(regionId)) {
      return this.manifestCache.get(regionId) ?? null;
    }
    const manifest = await fetchRegionManifest(regionId);
    this.manifestCache.set(regionId, manifest);
    return manifest;
  }

  private async fetchByEntry(entry: ChunkManifestEntry, signal?: AbortSignal): Promise<WorldChunkData | null> {
    if (signal?.aborted) return null;
    const cached = this.chunkCache.get(entry.chunkId);
    if (cached) return cached;

    const existing = this.inFlight.get(entry.chunkId);
    if (existing) return existing;

    const promise = (async () => {
      try {
        const fetched = await fetchRemoteWorldChunk(entry.apiUrl);
        if (fetched) {
          this.chunkCache.set(entry.chunkId, fetched);
          return fetched;
        }
        return this.fallback.getChunkById(entry.chunkId);
      } finally {
        this.inFlight.delete(entry.chunkId);
      }
    })();

    this.inFlight.set(entry.chunkId, promise);
    return promise;
  }

  async getChunkById(chunkId: string, signal?: AbortSignal): Promise<WorldChunkData | null> {
    if (signal?.aborted) return null;
    if (this.chunkCache.has(chunkId)) return this.chunkCache.get(chunkId) ?? null;

    const sample = await this.fallback.getChunkById(chunkId);
    if (sample) return sample;

    for (const regionId of ['england', 'scotland'] as const) {
      const manifest = await this.getRegionManifest(regionId);
      const entry = manifest?.chunks.find((c) => c.chunkId === chunkId);
      if (entry) return this.fetchByEntry(entry, signal);
    }
    return null;
  }

  async getAdjacentChunks(primary: WorldChunkData, signal?: AbortSignal): Promise<WorldChunkData[]> {
    if (signal?.aborted) return [];
    const results: WorldChunkData[] = [...(await this.fallback.getAdjacentChunks(primary))];
    const seenIds = new Set(results.map((c) => c.chunkId));
    seenIds.add(primary.chunkId);

    const manifest = await this.getRegionManifest(primary.regionId);
    if (!manifest) return results;

    const marginDeg = 0.002;
    const overlapping = manifest.chunks.filter((entry) => {
      if (seenIds.has(entry.chunkId)) return false;
      const a = primary.bounds;
      const b = entry.bounds;
      return !(
        a.east + marginDeg < b.west ||
        b.east + marginDeg < a.west ||
        a.north + marginDeg < b.south ||
        b.north + marginDeg < a.south
      );
    });

    for (const entry of overlapping.slice(0, 4)) {
      if (signal?.aborted) break;
      const loaded = await this.fetchByEntry(entry, signal);
      if (loaded && !seenIds.has(loaded.chunkId)) {
        seenIds.add(loaded.chunkId);
        results.push(loaded);
      }
    }
    return results;
  }
}

export class LocalWorldDataProvider extends WorkerBackedWorldDataProvider {
  constructor() {
    super('LOCAL_FULL_DATA', 'LOCAL FULL-DATA MODE');
  }
}

export class CloudflareWorldDataProvider extends WorkerBackedWorldDataProvider {
  constructor() {
    super('PUBLISHED_WORLD', 'PUBLISHED WORLD DATA');
  }
}

export function createWorldDataProvider(health: {
  reachable: boolean;
  r2Bound: boolean;
  staticWorldDataAvailable?: boolean;
  environment?: string | null;
}): WorldDataProvider {
  // R2 remains the preferred source, but immutable JSON world chunks can also
  // be published with the Worker Static Assets bundle when R2 is unavailable.
  if (health.reachable && (health.r2Bound || health.staticWorldDataAvailable === true)) {
    return health.environment === 'local'
      ? new LocalWorldDataProvider()
      : new CloudflareWorldDataProvider();
  }
  return new SampleWorldDataProvider();
}
