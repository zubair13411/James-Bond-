/**
 * Project Atlas Phase 02 — Deterministic Country-Scale Geographic Partitioner
 *
 * Pure TypeScript module (zero in-memory full-country loads required when fed
 * streaming NDJSON/GeoJSONSeq feature lines). Handles:
 *  - Deterministic chunk key assignment (`chunk-x-y`)
 *  - Region assignment (`england` | `scotland`)
 *  - Boundary-crossing feature deduplication by stable `osmId`
 *  - Per-category feature count reconciliation
 *  - Immutable versioned release manifest state transitions
 */

import crypto from 'node:crypto';

export type ReleaseState =
  | 'DRAFT'
  | 'PROCESSING'
  | 'VALIDATING'
  | 'UPLOADING'
  | 'READY'
  | 'PUBLISHED'
  | 'FAILED';

export interface CanonicalFeatureRef {
  osmId: number;
  featureType: 'node' | 'way' | 'relation';
  category: 'roads' | 'buildings' | 'transport' | 'natural' | 'places' | 'settlements';
  lat: number;
  lon: number;
  regionId: 'england' | 'scotland';
  sourceVersion: string;
  bounds?: { south: number; west: number; north: number; east: number };
}

export interface ChunkKey {
  gridX: number;
  gridY: number;
  id: string;
  regionId: 'england' | 'scotland';
  r2Prefix: string;
}

export const CHUNK_GRID_DEG = 0.01; // ~1.1km lat x ~0.68km lon at UK latitudes (good urban balance)

export function assignChunkKey(
  lat: number,
  lon: number,
  regionId: 'england' | 'scotland',
  datasetVersion = 'v1',
  cellSizeDeg = CHUNK_GRID_DEG
): ChunkKey {
  const gridX = Math.floor(lon / cellSizeDeg);
  const gridY = Math.floor(lat / cellSizeDeg);
  const id = `chunk-${gridX}-${gridY}`;
  return {
    gridX,
    gridY,
    id,
    regionId,
    r2Prefix: `atlas/world/${datasetVersion}/${regionId}/chunks/${id}`,
  };
}

/**
 * Returns every chunk cell intersected by a bounding box (with optional margin)
 * so boundary-crossing geometries are never dropped while preserving canonical osmId.
 */
export function assignOverlappingChunks(
  bounds: { south: number; west: number; north: number; east: number },
  regionId: 'england' | 'scotland',
  datasetVersion = 'v1',
  cellSizeDeg = CHUNK_GRID_DEG
): ChunkKey[] {
  const minX = Math.floor(bounds.west / cellSizeDeg);
  const maxX = Math.floor(bounds.east / cellSizeDeg);
  const minY = Math.floor(bounds.south / cellSizeDeg);
  const maxY = Math.floor(bounds.north / cellSizeDeg);
  const keys: ChunkKey[] = [];
  for (let gx = minX; gx <= maxX; gx++) {
    for (let gy = minY; gy <= maxY; gy++) {
      const id = `chunk-${gx}-${gy}`;
      keys.push({
        gridX: gx,
        gridY: gy,
        id,
        regionId,
        r2Prefix: `atlas/world/${datasetVersion}/${regionId}/chunks/${id}`,
      });
    }
  }
  return keys;
}

/**
 * Deduplicates merged feature arrays across overlapping adjacent chunks by stable `osmId`.
 */
export function deduplicateByOsmId<T extends { osmId: number }>(items: T[]): {
  unique: T[];
  duplicatesRemoved: number;
} {
  const seen = new Set<number>();
  const unique: T[] = [];
  let duplicatesRemoved = 0;
  for (const item of items) {
    if (seen.has(item.osmId)) {
      duplicatesRemoved++;
      continue;
    }
    seen.add(item.osmId);
    unique.push(item);
  }
  return { unique, duplicatesRemoved };
}

export interface CategoryReconciliation {
  roads: number;
  buildings: number;
  transport: number;
  natural: number;
  places: number;
  settlements: number;
  totalUnique: number;
  duplicatesRemoved: number;
}

export function reconcileFeatureCounts(features: CanonicalFeatureRef[]): CategoryReconciliation {
  const seen = new Set<string>();
  const counts: CategoryReconciliation = {
    roads: 0,
    buildings: 0,
    transport: 0,
    natural: 0,
    places: 0,
    settlements: 0,
    totalUnique: 0,
    duplicatesRemoved: 0,
  };
  for (const f of features) {
    const stableKey = `${f.featureType}-${f.osmId}`;
    if (seen.has(stableKey)) {
      counts.duplicatesRemoved++;
      continue;
    }
    seen.add(stableKey);
    counts[f.category]++;
    counts.totalUnique++;
  }
  return counts;
}

export function sha256Hex(buffer: Buffer | Uint8Array | string): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

const VALID_TRANSITIONS: Record<ReleaseState, ReleaseState[]> = {
  DRAFT: ['PROCESSING', 'FAILED'],
  PROCESSING: ['VALIDATING', 'FAILED'],
  VALIDATING: ['UPLOADING', 'FAILED'],
  UPLOADING: ['READY', 'FAILED'],
  READY: ['PUBLISHED', 'FAILED'],
  PUBLISHED: ['FAILED'],
  FAILED: ['DRAFT'],
};

export function canTransitionRelease(from: ReleaseState, to: ReleaseState): boolean {
  return VALID_TRANSITIONS[from].includes(to);
}
