/**
 * Project Atlas Phase 02 — Browser-Safe Multi-Chunk Streaming & Deduplication
 *
 * Pure TypeScript (no Node built-ins) shared by AtlasEngine, WorldMapPanel,
 * and unit tests. Reprojects adjacent chunks into the primary chunk's local
 * floating-origin coordinate space and deduplicates boundary-crossing features
 * by stable `osmId`.
 */

import type {
  OsmArea,
  OsmBuilding,
  OsmPoi,
  OsmRailway,
  OsmRoad,
  WorldChunkData,
} from '../shared/types/atlas';
import { latLonToLocal } from './transforms';

export interface DeduplicationResult<T> {
  unique: T[];
  duplicatesRemoved: number;
  duplicateIds: number[];
}

export function deduplicateByOsmId<T extends { osmId: number }>(
  items: T[],
  existingIds?: Set<number>
): DeduplicationResult<T> {
  const seen = new Set<number>(existingIds);
  const unique: T[] = [];
  const duplicateIds: number[] = [];
  let duplicatesRemoved = 0;

  for (const item of items) {
    if (seen.has(item.osmId)) {
      duplicatesRemoved++;
      duplicateIds.push(item.osmId);
      continue;
    }
    seen.add(item.osmId);
    unique.push(item);
  }

  return { unique, duplicatesRemoved, duplicateIds };
}

export function boundsOverlap(
  a: WorldChunkData['bounds'],
  b: WorldChunkData['bounds'],
  marginDeg = 0.0005
): boolean {
  return !(
    a.east + marginDeg < b.west ||
    b.east + marginDeg < a.west ||
    a.north + marginDeg < b.south ||
    b.north + marginDeg < a.south
  );
}

/**
 * Finds other chunks whose geographic bounds overlap or directly border the
 * primary chunk (suitable for seamless multi-chunk streaming).
 */
export function findAdjacentChunks(
  primary: WorldChunkData,
  candidates: WorldChunkData[],
  marginDeg = 0.002
): WorldChunkData[] {
  return candidates.filter(
    (c) => c.chunkId !== primary.chunkId && boundsOverlap(primary.bounds, c.bounds, marginDeg)
  );
}

/**
 * Reprojects an adjacent chunk's features from its own origin into the active
 * floating origin so multiple chunks align seamlessly in metric Three.js space.
 */
export function reprojectChunkToOrigin(
  chunk: WorldChunkData,
  originLat: number,
  originLon: number
): {
  buildings: OsmBuilding[];
  roads: OsmRoad[];
  railways: OsmRailway[];
  greenAreas: OsmArea[];
  waterAreas: OsmArea[];
  pois: OsmPoi[];
} {
  const shiftCoord = (lonLat: [number, number]): [number, number] => {
    const p = latLonToLocal(lonLat[1], lonLat[0], originLat, originLon);
    return [Number(p.x.toFixed(2)), Number(p.z.toFixed(2))];
  };

  const buildings: OsmBuilding[] = chunk.buildings.map((b) => {
    const footprint = b.coordinates.map(shiftCoord);
    const holes = b.holeCoordinates?.map((ring) => ring.map(shiftCoord));
    const center = shiftCoord(b.centerLatLon);
    return { ...b, footprint, holes: holes && holes.length > 0 ? holes : b.holes, center };
  });

  const roads: OsmRoad[] = chunk.roads.map((r) => ({
    ...r,
    points: r.coordinates.map(shiftCoord),
  }));

  const railways: OsmRailway[] = chunk.railways.map((r) => ({
    ...r,
    points: r.coordinates.map(shiftCoord),
  }));

  const greenAreas: OsmArea[] = chunk.greenAreas.map((g) => ({
    ...g,
    footprint: g.coordinates.map(shiftCoord),
    holes: g.holeCoordinates?.map((ring) => ring.map(shiftCoord)) ?? g.holes,
    points: g.coordinates.map(shiftCoord),
  }));

  const waterAreas: OsmArea[] = chunk.waterAreas.map((w) => ({
    ...w,
    points: w.coordinates.map(shiftCoord),
    footprint: w.coordinates.length >= 3 ? w.coordinates.map(shiftCoord) : undefined,
    holes: w.holeCoordinates?.map((ring) => ring.map(shiftCoord)) ?? w.holes,
  }));

  const pois: OsmPoi[] = chunk.pois.map((p) => ({
    ...p,
    local: shiftCoord([p.lon, p.lat]),
  }));

  return { buildings, roads, railways, greenAreas, waterAreas, pois };
}

export interface MergedChunkReport {
  chunkIds: string[];
  buildings: OsmBuilding[];
  roads: OsmRoad[];
  railways: OsmRailway[];
  greenAreas: OsmArea[];
  waterAreas: OsmArea[];
  pois: OsmPoi[];
  duplicatesRemoved: {
    buildings: number;
    roads: number;
    railways: number;
    greenAreas: number;
    waterAreas: number;
    pois: number;
  };
}

/**
 * Merges a primary chunk with any overlapping/adjacent chunks into the primary
 * chunk's local metric space with strict `osmId` deduplication.
 */
export function mergeAdjacentChunks(
  primary: WorldChunkData,
  adjacents: WorldChunkData[]
): MergedChunkReport {
  const bRes = deduplicateByOsmId(primary.buildings);
  const rRes = deduplicateByOsmId(primary.roads);
  const rlRes = deduplicateByOsmId(primary.railways);
  const gRes = deduplicateByOsmId(primary.greenAreas);
  const wRes = deduplicateByOsmId(primary.waterAreas);
  const pRes = deduplicateByOsmId(primary.pois);

  const seenB = new Set(bRes.unique.map((x) => x.osmId));
  const seenR = new Set(rRes.unique.map((x) => x.osmId));
  const seenRl = new Set(rlRes.unique.map((x) => x.osmId));
  const seenG = new Set(gRes.unique.map((x) => x.osmId));
  const seenW = new Set(wRes.unique.map((x) => x.osmId));
  const seenP = new Set(pRes.unique.map((x) => x.osmId));

  const buildings = [...bRes.unique];
  const roads = [...rRes.unique];
  const railways = [...rlRes.unique];
  const greenAreas = [...gRes.unique];
  const waterAreas = [...wRes.unique];
  const pois = [...pRes.unique];

  const dupCounts = {
    buildings: bRes.duplicatesRemoved,
    roads: rRes.duplicatesRemoved,
    railways: rlRes.duplicatesRemoved,
    greenAreas: gRes.duplicatesRemoved,
    waterAreas: wRes.duplicatesRemoved,
    pois: pRes.duplicatesRemoved,
  };

  const chunkIds = [primary.chunkId];

  for (const adj of adjacents) {
    if (adj.chunkId === primary.chunkId) continue;
    chunkIds.push(adj.chunkId);
    const reprojected = reprojectChunkToOrigin(adj, primary.origin.lat, primary.origin.lon);

    const ab = deduplicateByOsmId(reprojected.buildings, seenB);
    ab.unique.forEach((x) => seenB.add(x.osmId));
    buildings.push(...ab.unique);
    dupCounts.buildings += ab.duplicatesRemoved;

    const ar = deduplicateByOsmId(reprojected.roads, seenR);
    ar.unique.forEach((x) => seenR.add(x.osmId));
    roads.push(...ar.unique);
    dupCounts.roads += ar.duplicatesRemoved;

    const arl = deduplicateByOsmId(reprojected.railways, seenRl);
    arl.unique.forEach((x) => seenRl.add(x.osmId));
    railways.push(...arl.unique);
    dupCounts.railways += arl.duplicatesRemoved;

    const ag = deduplicateByOsmId(reprojected.greenAreas, seenG);
    ag.unique.forEach((x) => seenG.add(x.osmId));
    greenAreas.push(...ag.unique);
    dupCounts.greenAreas += ag.duplicatesRemoved;

    const aw = deduplicateByOsmId(reprojected.waterAreas, seenW);
    aw.unique.forEach((x) => seenW.add(x.osmId));
    waterAreas.push(...aw.unique);
    dupCounts.waterAreas += aw.duplicatesRemoved;

    const ap = deduplicateByOsmId(reprojected.pois, seenP);
    ap.unique.forEach((x) => seenP.add(x.osmId));
    pois.push(...ap.unique);
    dupCounts.pois += ap.duplicatesRemoved;
  }

  return {
    chunkIds,
    buildings,
    roads,
    railways,
    greenAreas,
    waterAreas,
    pois,
    duplicatesRemoved: dupCounts,
  };
}
