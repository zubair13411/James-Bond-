import londonRaw from './data/chunk_london_whitehall.json';
import londonTrafalgarRaw from './data/chunk_london_trafalgar.json';
import edinburghRaw from './data/chunk_edinburgh_oldtown.json';
import manchesterRaw from './data/chunk_manchester_civic.json';
import glasgowRaw from './data/chunk_glasgow_george.json';
import cotswoldsRaw from './data/chunk_cotswolds_bourton.json';
import invernessRaw from './data/chunk_inverness_river.json';
import yorkRaw from './data/chunk_york_ouse.json';
import settlementsRaw from './data/uk_settlements.json';
import manifestRaw from './data/world_manifest.json';
import type { UkSettlement, WorldChunkData } from '../shared/types/atlas';
import { findAdjacentChunks } from './streaming';

export const LONDON_CHUNK = londonRaw as unknown as WorldChunkData;
export const LONDON_TRAFALGAR_CHUNK = londonTrafalgarRaw as unknown as WorldChunkData;
export const EDINBURGH_CHUNK = edinburghRaw as unknown as WorldChunkData;
export const MANCHESTER_CHUNK = manchesterRaw as unknown as WorldChunkData;
export const GLASGOW_CHUNK = glasgowRaw as unknown as WorldChunkData;
export const COTSWOLDS_CHUNK = cotswoldsRaw as unknown as WorldChunkData;
export const INVERNESS_CHUNK = invernessRaw as unknown as WorldChunkData;
export const YORK_CHUNK = yorkRaw as unknown as WorldChunkData;

export const ALL_CHUNKS_LIST: WorldChunkData[] = [
  LONDON_CHUNK,
  LONDON_TRAFALGAR_CHUNK,
  EDINBURGH_CHUNK,
  MANCHESTER_CHUNK,
  GLASGOW_CHUNK,
  COTSWOLDS_CHUNK,
  INVERNESS_CHUNK,
  YORK_CHUNK,
];

export const PLAYABLE_CHUNKS: Record<string, WorldChunkData> = Object.fromEntries(
  ALL_CHUNKS_LIST.map((chunk) => [chunk.chunkId, chunk])
);

export const UK_SETTLEMENTS = settlementsRaw as {
  source: string;
  attribution: string;
  osmTimestamp: string;
  fetchedAt: string;
  counts: { total: number; england: number; scotland: number };
  settlements: UkSettlement[];
};

export const WORLD_MANIFEST = manifestRaw;

export function getChunkById(chunkId: string): WorldChunkData {
  return PLAYABLE_CHUNKS[chunkId] ?? LONDON_CHUNK;
}

export function getAdjacentChunksFor(chunkId: string): WorldChunkData[] {
  const target = PLAYABLE_CHUNKS[chunkId];
  if (!target) return [];
  return findAdjacentChunks(target, ALL_CHUNKS_LIST);
}

export function getAllChunkSummaries() {
  return ALL_CHUNKS_LIST.map((c) => ({
    chunkId: c.chunkId,
    regionId: c.regionId,
    city: c.city,
    district: c.district,
    displayName: c.displayName,
    bounds: c.bounds,
    origin: c.origin,
    counts: c.counts,
    datasetVersion: c.metadata.datasetVersion,
    osmTimestamp: c.metadata.osmTimestamp,
    status: c.metadata.status,
    adjacentChunkIds: findAdjacentChunks(c, ALL_CHUNKS_LIST).map((a) => a.chunkId),
  }));
}
