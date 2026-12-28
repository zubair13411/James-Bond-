/**
 * Authoritative World Region Hierarchy & Truthful Availability Registry.
 *
 * Enforces honest status reporting across:
 *   Country -> Region -> District / Gameplay Chunk
 *
 * Only marks a region or chunk PLAYABLE when validated runtime geographic data
 * actually exists and can be loaded by the game. Full-country extracts are kept
 * strictly DISCOVERED (never falsely marked PLAYABLE).
 */

import type { RegionAvailabilityState, RegionId, WorldChunkData } from '../shared/types/atlas';
import { validateWorldChunkData } from './ingestion';

export interface RegionHierarchyNode {
  id: string;
  level: 'country' | 'region' | 'district';
  name: string;
  parentId: string | null;
  countryId: RegionId;
  state: RegionAvailabilityState;
  bounds: WorldChunkData['bounds'];
  playableChunkIds: string[];
  sourceMode: 'SAMPLE_OSM' | 'LOCAL_FULL_DATA' | 'PUBLISHED_WORLD' | 'NONE';
  notes: string;
}

export function evaluateChunkAvailability(chunk: WorldChunkData | null | undefined): RegionAvailabilityState {
  if (!chunk) return 'NOT_AVAILABLE';
  const validation = validateWorldChunkData(chunk);
  if (!validation.valid) return 'FAILED';
  const hasGeometry = chunk.buildings.length > 0 || chunk.roads.length > 0;
  return hasGeometry ? 'PLAYABLE' : 'VALIDATED';
}

export function buildRegionAvailabilityTree(
  playableChunks: WorldChunkData[],
  fullCountryStatus: {
    englandDownloaded?: boolean;
    englandComplete?: boolean;
    scotlandDownloaded?: boolean;
    scotlandComplete?: boolean;
  } = {}
): RegionHierarchyNode[] {
  const nodes: RegionHierarchyNode[] = [];
  const engChunks = playableChunks.filter((c) => c.regionId === 'england');
  const scoChunks = playableChunks.filter((c) => c.regionId === 'scotland');

  nodes.push({
    id: 'country-england',
    level: 'country',
    name: 'England',
    parentId: null,
    countryId: 'england',
    state: fullCountryStatus.englandComplete
      ? 'PLAYABLE'
      : fullCountryStatus.englandDownloaded
        ? 'DOWNLOADED'
        : 'DISCOVERED',
    bounds: { south: 49.864, west: -6.418, north: 55.811, east: 1.763 },
    playableChunkIds: engChunks.map((c) => c.chunkId),
    sourceMode: engChunks.length > 0 ? 'SAMPLE_OSM' : 'NONE',
    notes: fullCountryStatus.englandComplete
      ? 'Full England dataset validated and playable.'
      : `${engChunks.length} validated OSM district(s) playable. Full-country Geofabrik extract discovered (not processed).`,
  });

  nodes.push({
    id: 'country-scotland',
    level: 'country',
    name: 'Scotland',
    parentId: null,
    countryId: 'scotland',
    state: fullCountryStatus.scotlandComplete
      ? 'PLAYABLE'
      : fullCountryStatus.scotlandDownloaded
        ? 'DOWNLOADED'
        : 'DISCOVERED',
    bounds: { south: 54.633, west: -8.649, north: 60.861, east: -0.725 },
    playableChunkIds: scoChunks.map((c) => c.chunkId),
    sourceMode: scoChunks.length > 0 ? 'SAMPLE_OSM' : 'NONE',
    notes: fullCountryStatus.scotlandComplete
      ? 'Full Scotland dataset validated and playable.'
      : `${scoChunks.length} validated OSM district(s) playable. Full-country Geofabrik extract discovered (not processed).`,
  });

  // Group districts by city
  const cities = new Map<string, WorldChunkData[]>();
  for (const c of playableChunks) {
    const key = `${c.regionId}:${c.city}`;
    const list = cities.get(key) ?? [];
    list.push(c);
    cities.set(key, list);
  }

  for (const [key, list] of cities.entries()) {
    const first = list[0];
    const bounds = list.reduce(
      (acc, c) => ({
        south: Math.min(acc.south, c.bounds.south),
        west: Math.min(acc.west, c.bounds.west),
        north: Math.max(acc.north, c.bounds.north),
        east: Math.max(acc.east, c.bounds.east),
      }),
      { ...first.bounds }
    );
    const regionId = `region-${key.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    const allValid = list.every((c) => evaluateChunkAvailability(c) === 'PLAYABLE');
    nodes.push({
      id: regionId,
      level: 'region',
      name: first.city,
      parentId: first.regionId === 'england' ? 'country-england' : 'country-scotland',
      countryId: first.regionId,
      state: allValid ? 'PLAYABLE' : 'VALIDATED',
      bounds,
      playableChunkIds: list.map((c) => c.chunkId),
      sourceMode: 'SAMPLE_OSM',
      notes: `${list.length} real OSM chunk(s) validated for gameplay.`,
    });

    for (const c of list) {
      nodes.push({
        id: `district-${c.chunkId}`,
        level: 'district',
        name: c.displayName,
        parentId: regionId,
        countryId: c.regionId,
        state: evaluateChunkAvailability(c),
        bounds: c.bounds,
        playableChunkIds: [c.chunkId],
        sourceMode: 'SAMPLE_OSM',
        notes: `${c.counts.buildings} buildings, ${c.counts.roads} roads, ${c.counts.pois} POIs.`,
      });
    }
  }

  return nodes;
}
