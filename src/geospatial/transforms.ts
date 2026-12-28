import type { OsmBuilding, WorldChunkData } from '../shared/types/atlas';
import {
  isValidWgs84LatLon,
  projectToLocalMeters,
  unprojectFromLocalMeters,
} from './projections';
import type { SpatialHashGrid } from './spatialIndex';

const METERS_PER_DEG_LAT = 111320;

export function metersPerDegLon(lat: number): number {
  return METERS_PER_DEG_LAT * Math.cos((lat * Math.PI) / 180);
}

/**
 * Floating-origin projection from WGS84 lat/lon to local Three.js meters.
 * Uses British National Grid (EPSG:27700) inside Great Britain and an ellipsoidal
 * tangent plane elsewhere. +X = East, -Z = North, +Y = Up.
 */
export function latLonToLocal(
  lat: number,
  lon: number,
  originLat: number,
  originLon: number
): { x: number; z: number } {
  if (!isValidWgs84LatLon(lat, lon) || !isValidWgs84LatLon(originLat, originLon)) {
    return { x: 0, z: 0 };
  }
  return projectToLocalMeters(lat, lon, originLat, originLon);
}

export function localToLatLon(
  x: number,
  z: number,
  originLat: number,
  originLon: number
): { lat: number; lon: number } {
  if (!Number.isFinite(x) || !Number.isFinite(z) || !isValidWgs84LatLon(originLat, originLon)) {
    return { lat: originLat, lon: originLon };
  }
  return unprojectFromLocalMeters(x, z, originLat, originLon);
}

/**
 * Ray-casting point-in-polygon check in 2D [x, z] coordinates.
 */
export function pointInPolygon(x: number, z: number, polygon: Array<[number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i][0];
    const zi = polygon[i][1];
    const xj = polygon[j][0];
    const zj = polygon[j][1];
    const intersect = zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Hole-aware point-in-polygon check (returns false if point lies inside a courtyard hole).
 */
export function pointInPolygonWithHoles(
  x: number,
  z: number,
  outer: Array<[number, number]>,
  holes?: Array<Array<[number, number]>>
): boolean {
  if (!pointInPolygon(x, z, outer)) return false;
  if (holes && holes.length > 0) {
    for (const hole of holes) {
      if (hole.length >= 3 && pointInPolygon(x, z, hole)) {
        return false;
      }
    }
  }
  return true;
}

export function distanceToSegmentSq(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): number {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-8) return (px - ax) * (px - ax) + (pz - az) * (pz - az);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq));
  const qx = ax + t * dx;
  const qz = az + t * dz;
  return (px - qx) * (px - qx) + (pz - qz) * (pz - qz);
}

/**
 * Minimum distance from point (x, z) to building footprint boundary (0 if inside solid body).
 */
export function distanceToBuildingFootprint(x: number, z: number, building: OsmBuilding): number {
  if (pointInPolygonWithHoles(x, z, building.footprint, building.holes)) return 0;
  let minSq = Infinity;
  const pts = building.footprint;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const dSq = distanceToSegmentSq(x, z, a[0], a[1], b[0], b[1]);
    if (dSq < minSq) minSq = dSq;
  }
  if (building.holes) {
    for (const hole of building.holes) {
      for (let i = 0; i < hole.length; i++) {
        const a = hole[i];
        const b = hole[(i + 1) % hole.length];
        const dSq = distanceToSegmentSq(x, z, a[0], a[1], b[0], b[1]);
        if (dSq < minSq) minSq = dSq;
      }
    }
  }
  return Math.sqrt(minSq);
}

export function findCollidingBuilding(
  x: number,
  z: number,
  radius: number,
  buildings: OsmBuilding[]
): OsmBuilding | null {
  for (const b of buildings) {
    if (Math.abs(x - b.center[0]) > 95 || Math.abs(z - b.center[1]) > 95) continue;
    if (distanceToBuildingFootprint(x, z, b) < radius) {
      return b;
    }
  }
  return null;
}

/**
 * O(1) average-case collision lookup backed by SpatialHashGrid.
 */
export function findCollidingBuildingIndexed(
  x: number,
  z: number,
  radius: number,
  grid: SpatialHashGrid<OsmBuilding>
): OsmBuilding | null {
  const candidates = grid.queryRadius(x, z, radius + 2);
  for (const b of candidates) {
    if (distanceToBuildingFootprint(x, z, b) < radius) {
      return b;
    }
  }
  return null;
}

export function findNearestEnterableBuilding(
  x: number,
  z: number,
  buildings: OsmBuilding[],
  maxDistance = 8.5
): { building: OsmBuilding; distance: number } | null {
  let best: OsmBuilding | null = null;
  let bestDist = maxDistance;
  for (const b of buildings) {
    if (!b.enterable || !b.interiorTemplate) continue;
    const d = distanceToBuildingFootprint(x, z, b);
    if (d < bestDist) {
      bestDist = d;
      best = b;
    }
  }
  return best ? { building: best, distance: bestDist } : null;
}

/**
 * Finds a guaranteed open road spawn position facing down the street and toward
 * a nearby landmark building (never spawning inside walls).
 */
export function resolveOpenSpawnPoint(chunk: WorldChunkData): { x: number; z: number; yaw: number } {
  const priorityRoadNames =
    chunk.regionId === 'england'
      ? ['Whitehall', 'Whitehall Place', 'King Charles Street']
      : ['High Street', 'Lawnmarket', 'Market Street'];

  const candidates = chunk.roads
    .filter((r) => r.name && priorityRoadNames.some((p) => r.name?.includes(p)))
    .concat(chunk.roads.filter((r) => r.highway === 'primary' || r.highway === 'secondary' || r.highway === 'pedestrian'));

  let best: { x: number; z: number; yaw: number; score: number } | null = null;

  for (const road of candidates) {
    for (let i = 0; i < road.points.length - 1; i++) {
      const a = road.points[i];
      const b = road.points[i + 1];
      const mx = (a[0] + b[0]) * 0.5;
      const mz = (a[1] + b[1]) * 0.5;
      if (Math.abs(mx) > 120 || Math.abs(mz) > 120) continue;
      if (findCollidingBuilding(mx, mz, 3.2, chunk.buildings)) continue;
      const distCenter = Math.hypot(mx, mz);
      const nearestEnterable = findNearestEnterableBuilding(mx, mz, chunk.buildings, 45);
      const bonus = nearestEnterable ? 40 - nearestEnterable.distance : 0;
      const score = bonus - distCenter * 0.35 + (priorityRoadNames.includes(road.name ?? '') ? 50 : 0);
      if (!best || score > best.score) {
        const dx = b[0] - a[0];
        const dz = b[1] - a[1];
        const yaw = Math.atan2(-dx, -dz); // Three.js forward is -Z
        best = { x: mx, z: mz, yaw, score };
      }
    }
  }

  return best ? { x: best.x, z: best.z, yaw: best.yaw } : { x: 0, z: 0, yaw: 0 };
}

/**
 * Computes a safe exterior exit position directly outside a building footprint.
 */
export function resolveBuildingExitPoint(
  building: OsmBuilding,
  fallbackX: number,
  fallbackZ: number,
  allBuildings: OsmBuilding[]
): { x: number; z: number } {
  const pts = building.footprint;
  let best = { x: fallbackX, z: fallbackZ, d: Infinity };

  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const mx = (a[0] + b[0]) * 0.5;
    const mz = (a[1] + b[1]) * 0.5;
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz) || 1;
    const nx1 = -dz / len;
    const nz1 = dx / len;
    const nx2 = -nx1;
    const nz2 = -nz1;
    for (const [nx, nz] of [
      [nx1, nz1],
      [nx2, nz2],
    ]) {
      const candX = mx + nx * 3.0;
      const candZ = mz + nz * 3.0;
      if (!findCollidingBuilding(candX, candZ, 1.0, allBuildings)) {
        const d = Math.hypot(candX - fallbackX, candZ - fallbackZ);
        if (d < best.d) best = { x: candX, z: candZ, d };
      }
    }
  }

  return { x: best.x, z: best.z };
}

/**
 * Compute building polygon bounding box width/depth in local meters.
 */
export function footprintDimensions(building: OsmBuilding): { width: number; depth: number; area: number } {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const [x, z] of building.footprint) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  const width = Math.max(8, Math.min(34, maxX - minX));
  const depth = Math.max(8, Math.min(34, maxZ - minZ));
  // Shoelace area
  let area = 0;
  for (let i = 0; i < building.footprint.length; i++) {
    const a = building.footprint[i];
    const b = building.footprint[(i + 1) % building.footprint.length];
    area += a[0] * b[1] - b[0] * a[1];
  }
  return { width, depth, area: Math.abs(area) * 0.5 };
}
