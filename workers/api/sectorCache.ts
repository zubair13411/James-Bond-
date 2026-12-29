import type { RegionId, WorldChunkData } from '../../src/shared/types/atlas';
import { validateWorldChunkData } from '../../src/geospatial/ingestion';

export interface SectorKVNamespace {
  get(key: string, options?: { type?: 'json'; cacheTtl?: number }): Promise<unknown | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

export const WORLD_SECTOR_CACHE_TTL_SECONDS = 7 * 24 * 60 * 60;
export const WORLD_SECTOR_CACHE_MAX_VALUE_BYTES = 20 * 1024 * 1024;

export interface WorldSectorCacheKeyInput {
  regionId: RegionId;
  lat: number;
  lon: number;
  radiusMeters: number;
  city: string;
}

/** Stable, bounded cache key shared by Worker memory and durable KV storage. */
export function buildSectorCacheKey(input: WorldSectorCacheKeyInput): string {
  const radius = Math.max(220, Math.min(420, Math.round(input.radiusMeters)));
  const city = input.city
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'local';
  return `sector:v1:${input.regionId}:${input.lat.toFixed(3)}:${input.lon.toFixed(3)}:${radius}:${city}`;
}

export async function readWorldSectorCache(
  namespace: SectorKVNamespace | undefined,
  key: string
): Promise<WorldChunkData | null> {
  if (!namespace) return null;
  try {
    const value = await namespace.get(key, { type: 'json', cacheTtl: 60 });
    if (!value || typeof value !== 'object') return null;
    const validation = validateWorldChunkData(value as WorldChunkData);
    if (!validation.valid) return null;
    return value as WorldChunkData;
  } catch {
    // Cache failure must never break the live OSM fetch path.
    return null;
  }
}

export async function writeWorldSectorCache(
  namespace: SectorKVNamespace | undefined,
  key: string,
  chunk: WorldChunkData
): Promise<boolean> {
  if (!namespace) return false;
  try {
    const value = JSON.stringify(chunk);
    const size = new TextEncoder().encode(value).byteLength;
    if (size > WORLD_SECTOR_CACHE_MAX_VALUE_BYTES) return false;
    await namespace.put(key, value, { expirationTtl: WORLD_SECTOR_CACHE_TTL_SECONDS });
    return true;
  } catch {
    // A full, rate-limited or unavailable KV namespace is a cache miss, not
    // a gameplay failure.
    return false;
  }
}
