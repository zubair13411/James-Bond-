import type { OsmArea, OsmRoad, WeatherMode } from '../../shared/types/atlas';
import { distanceToSegmentSq, pointInPolygonWithHoles } from '../../geospatial/transforms';
import { polygonBounds2D, SpatialHashGrid } from '../../geospatial/spatialIndex';

export type RoadSurfaceId =
  | 'asphalt'
  | 'concrete'
  | 'paving-stones'
  | 'cobblestone'
  | 'gravel'
  | 'compacted'
  | 'dirt'
  | 'mud'
  | 'sand'
  | 'grass'
  | 'unknown';

export interface RoadSurfaceProfile {
  id: RoadSurfaceId;
  label: string;
  grip: number;
  roughness: number;
  dust: number;
  rollingNoise: number;
}

const ROAD_SURFACES: Record<RoadSurfaceId, RoadSurfaceProfile> = {
  asphalt: { id: 'asphalt', label: 'Asphalt', grip: 1, roughness: 0.09, dust: 0.06, rollingNoise: 0.16 },
  concrete: { id: 'concrete', label: 'Concrete', grip: 0.97, roughness: 0.12, dust: 0.075, rollingNoise: 0.24 },
  'paving-stones': { id: 'paving-stones', label: 'Paving stones', grip: 0.88, roughness: 0.32, dust: 0.12, rollingNoise: 0.62 },
  cobblestone: { id: 'cobblestone', label: 'Cobblestone', grip: 0.78, roughness: 0.68, dust: 0.2, rollingNoise: 0.9 },
  gravel: { id: 'gravel', label: 'Gravel', grip: 0.72, roughness: 0.58, dust: 0.78, rollingNoise: 0.84 },
  compacted: { id: 'compacted', label: 'Compacted earth', grip: 0.77, roughness: 0.43, dust: 0.5, rollingNoise: 0.68 },
  dirt: { id: 'dirt', label: 'Dirt road', grip: 0.64, roughness: 0.53, dust: 0.88, rollingNoise: 0.74 },
  mud: { id: 'mud', label: 'Mud', grip: 0.43, roughness: 0.48, dust: 0.08, rollingNoise: 0.52 },
  sand: { id: 'sand', label: 'Sand', grip: 0.53, roughness: 0.38, dust: 0.94, rollingNoise: 0.55 },
  grass: { id: 'grass', label: 'Grass', grip: 0.48, roughness: 0.28, dust: 0.18, rollingNoise: 0.35 },
  unknown: { id: 'unknown', label: 'Unclassified surface', grip: 0.86, roughness: 0.12, dust: 0.08, rollingNoise: 0.24 },
};

export function normalizeRoadSurface(surface: string | null | undefined): RoadSurfaceId {
  const value = String(surface ?? '').trim().toLowerCase().replace(/[ -]+/g, '_');
  if (!value || value === 'null' || value === 'no') return 'asphalt';
  if (['asphalt', 'bitumen', 'chipseal', 'tarmac'].includes(value)) return 'asphalt';
  if (['concrete', 'concrete:lanes', 'concrete:plates'].includes(value)) return 'concrete';
  if (['paving_stones', 'paving_stone', 'brick', 'bricks', 'metal', 'wood'].includes(value)) return 'paving-stones';
  if (['cobblestone', 'cobblestones', 'sett', 'sett_stones', 'unhewn_cobblestone'].includes(value)) return 'cobblestone';
  if (['gravel', 'fine_gravel', 'pebblestone', 'rock'].includes(value)) return 'gravel';
  if (['compacted', 'fine_compacted'].includes(value)) return 'compacted';
  if (['dirt', 'earth', 'ground', 'soil', 'unpaved', 'track'].includes(value)) return 'dirt';
  if (['mud', 'muddy'].includes(value)) return 'mud';
  if (['sand', '砂'].includes(value)) return 'sand';
  if (['grass', 'grass_paver'].includes(value)) return 'grass';
  return 'unknown';
}

export function getRoadSurfaceProfile(surface: string | null | undefined): RoadSurfaceProfile {
  return ROAD_SURFACES[normalizeRoadSurface(surface)];
}

export interface RoadSurfaceMatch {
  surface: RoadSurfaceId;
  distanceMeters: number;
  roadId: string;
  isBridge: boolean;
  widthMeters: number;
}

/** Returns the closest mapped OSM road segment, without snapping a vehicle across blocks. */
export function findNearestRoadSurface(
  x: number,
  z: number,
  roads: readonly OsmRoad[],
  maxDistanceMeters = 10
): RoadSurfaceMatch | null {
  let best: RoadSurfaceMatch | null = null;
  let bestDistanceSq = maxDistanceMeters * maxDistanceMeters;
  for (const road of roads) {
    if (road.isPedestrian || road.isCycleway) continue;
    if (!road.points || road.points.length < 2) continue;
    for (let i = 0; i < road.points.length - 1; i++) {
      const a = road.points[i];
      const b = road.points[i + 1];
      const distanceSq = distanceToSegmentSq(x, z, a[0], a[1], b[0], b[1]);
      if (distanceSq >= bestDistanceSq) continue;
      bestDistanceSq = distanceSq;
      best = {
        surface: normalizeRoadSurface(road.surface),
        distanceMeters: Math.sqrt(distanceSq),
        roadId: road.sourceRoadId ?? road.id,
        isBridge: Boolean(road.bridge),
        widthMeters: Math.max(1.5, Number.isFinite(road.width) ? road.width : 5),
      };
    }
  }
  if (!best) return null;
  const roadAllowance = Math.max(3.5, best.widthMeters * 0.5 + 2.25);
  return best.distanceMeters <= roadAllowance ? best : null;
}

function waterwayHalfWidth(kind: string): number {
  const key = kind.toLowerCase();
  if (key === 'thames-river') return 47; // Exact half-width of the authored 94 m London showcase river.
  if (key === 'river' || key === 'riverbank') return 8;
  if (key === 'canal' || key === 'dock' || key === 'lock') return 4;
  if (key === 'stream') return 2.2;
  if (key === 'ditch' || key === 'drain') return 1.35;
  return 3;
}

/** Tests a point against real OSM water polygons and the same width used by waterway ribbons. */
export function isPointInWaterArea(
  x: number,
  z: number,
  waterAreas: readonly OsmArea[],
  boundaryPaddingMeters = 0
): boolean {
  for (const water of waterAreas) {
    if (water.footprint && water.footprint.length >= 3) {
      if (pointInPolygonWithHoles(x, z, water.footprint, water.holes)) return true;
      if (boundaryPaddingMeters > 0) {
        const ring = water.footprint;
        for (let i = 0; i < ring.length; i++) {
          const a = ring[i];
          const b = ring[(i + 1) % ring.length];
          if (distanceToSegmentSq(x, z, a[0], a[1], b[0], b[1]) <= boundaryPaddingMeters ** 2) return true;
        }
      }
      continue;
    }
    if (!water.points || water.points.length < 2) continue;
    const radius = waterwayHalfWidth(water.kind) + boundaryPaddingMeters;
    for (let i = 0; i < water.points.length - 1; i++) {
      const a = water.points[i];
      const b = water.points[i + 1];
      if (distanceToSegmentSq(x, z, a[0], a[1], b[0], b[1]) <= radius * radius) return true;
    }
  }
  return false;
}

/**
 * Checks the full car footprint (not just its centre) against water.
 * A mapped OSM bridge is the only allowed exception when it is directly under the car.
 */
export function isVehicleFootprintInWater(
  x: number,
  z: number,
  yaw: number,
  halfWidth: number,
  halfLength: number,
  waterAreas: readonly OsmArea[],
  roads: readonly OsmRoad[] = []
): boolean {
  if (waterAreas.length === 0) return false;
  const bridge = findNearestRoadSurface(x, z, roads, Math.max(8, halfWidth + 5));
  if (bridge?.isBridge && bridge.distanceMeters <= bridge.widthMeters * 0.5 + halfWidth + 1.5) return false;

  const forwardX = -Math.sin(yaw);
  const forwardZ = -Math.cos(yaw);
  const rightX = Math.cos(yaw);
  const rightZ = -Math.sin(yaw);
  const longitudinal = [-1, -0.5, 0, 0.5, 1];
  const lateral = [-1, 0, 1];
  for (const along of longitudinal) {
    for (const across of lateral) {
      const px = x + forwardX * halfLength * along + rightX * halfWidth * across;
      const pz = z + forwardZ * halfLength * along + rightZ * halfWidth * across;
      if (isPointInWaterArea(px, pz, waterAreas, 0.22)) return true;
    }
  }
  return false;
}

interface IndexedRoadSegment {
  road: OsmRoad;
  a: [number, number];
  b: [number, number];
}

interface IndexedWaterFeature {
  area: OsmArea;
  a?: [number, number];
  b?: [number, number];
  halfWidthMeters: number;
  polygon: boolean;
}

/**
 * Static spatial acceleration for road and river queries.
 * Build only when a streamed chunk is added/removed; frame updates query nearby
 * road segments and water features instead of walking every OSM object.
 */
export class VehicleWorldSpatialIndex {
  private readonly roadGrid: SpatialHashGrid<IndexedRoadSegment>;
  private readonly waterGrid: SpatialHashGrid<IndexedWaterFeature>;

  constructor(cellSizeMeters = 32) {
    const cellSize = Math.max(16, Math.min(96, cellSizeMeters));
    this.roadGrid = new SpatialHashGrid<IndexedRoadSegment>(cellSize);
    this.waterGrid = new SpatialHashGrid<IndexedWaterFeature>(cellSize * 1.5);
  }

  public rebuild(roads: readonly OsmRoad[], waterAreas: readonly OsmArea[]): void {
    this.roadGrid.clear();
    this.waterGrid.clear();

    for (const road of roads) {
      if (road.isPedestrian || road.isCycleway || !road.points || road.points.length < 2) continue;
      const padding = Math.max(2.5, (Number.isFinite(road.width) ? road.width : 5) * 0.5 + 1.5);
      for (let i = 0; i < road.points.length - 1; i++) {
        const a = road.points[i];
        const b = road.points[i + 1];
        if (!a || !b || Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.05) continue;
        const segment: IndexedRoadSegment = { road, a, b };
        this.roadGrid.insert(segment, {
          minX: Math.min(a[0], b[0]) - padding,
          minZ: Math.min(a[1], b[1]) - padding,
          maxX: Math.max(a[0], b[0]) + padding,
          maxZ: Math.max(a[1], b[1]) + padding,
        });
      }
    }

    for (const area of waterAreas) {
      if (area.footprint && area.footprint.length >= 3) {
        const feature: IndexedWaterFeature = {
          area,
          halfWidthMeters: 0,
          polygon: true,
        };
        this.waterGrid.insert(feature, polygonBounds2D(area.footprint, 0.5));
        continue;
      }
      if (!area.points || area.points.length < 2) continue;
      const halfWidth = waterwayHalfWidth(area.kind);
      for (let i = 0; i < area.points.length - 1; i++) {
        const a = area.points[i];
        const b = area.points[i + 1];
        if (!a || !b) continue;
        const feature: IndexedWaterFeature = {
          area,
          a,
          b,
          halfWidthMeters: halfWidth,
          polygon: false,
        };
        this.waterGrid.insert(feature, {
          minX: Math.min(a[0], b[0]) - halfWidth - 0.5,
          minZ: Math.min(a[1], b[1]) - halfWidth - 0.5,
          maxX: Math.max(a[0], b[0]) + halfWidth + 0.5,
          maxZ: Math.max(a[1], b[1]) + halfWidth + 0.5,
        });
      }
    }
  }

  public get indexedRoadSegments(): number {
    return this.roadGrid.size;
  }

  public get indexedWaterFeatures(): number {
    return this.waterGrid.size;
  }

  public getNearbyRoadCandidateCount(x: number, z: number, radiusMeters = 10): number {
    return this.roadGrid.queryRadius(x, z, radiusMeters).length;
  }

  public findNearestRoadSurface(
    x: number,
    z: number,
    maxDistanceMeters = 10
  ): RoadSurfaceMatch | null {
    let best: RoadSurfaceMatch | null = null;
    let bestDistanceSq = maxDistanceMeters * maxDistanceMeters;
    for (const segment of this.roadGrid.queryRadius(x, z, maxDistanceMeters)) {
      const distanceSq = distanceToSegmentSq(x, z, segment.a[0], segment.a[1], segment.b[0], segment.b[1]);
      if (distanceSq >= bestDistanceSq) continue;
      const road = segment.road;
      bestDistanceSq = distanceSq;
      best = {
        surface: normalizeRoadSurface(road.surface),
        distanceMeters: Math.sqrt(distanceSq),
        roadId: road.sourceRoadId ?? road.id,
        isBridge: Boolean(road.bridge),
        widthMeters: Math.max(1.5, Number.isFinite(road.width) ? road.width : 5),
      };
    }
    if (!best) return null;
    return best.distanceMeters <= Math.max(3.5, best.widthMeters * 0.5 + 2.25) ? best : null;
  }

  public isPointInWater(x: number, z: number, boundaryPaddingMeters = 0): boolean {
    for (const feature of this.waterGrid.queryRadius(x, z, Math.max(0.5, boundaryPaddingMeters + 0.25))) {
      const area = feature.area;
      if (feature.polygon) {
        const outer = area.footprint;
        if (!outer || outer.length < 3) continue;
        if (pointInPolygonWithHoles(x, z, outer, area.holes)) return true;
        if (boundaryPaddingMeters > 0) {
          for (let i = 0; i < outer.length; i++) {
            const a = outer[i];
            const b = outer[(i + 1) % outer.length];
            if (distanceToSegmentSq(x, z, a[0], a[1], b[0], b[1]) <= boundaryPaddingMeters ** 2) return true;
          }
        }
      } else if (feature.a && feature.b) {
        const radius = feature.halfWidthMeters + boundaryPaddingMeters;
        if (distanceToSegmentSq(x, z, feature.a[0], feature.a[1], feature.b[0], feature.b[1]) <= radius * radius) {
          return true;
        }
      }
    }
    return false;
  }

  public isVehicleFootprintInWater(
    x: number,
    z: number,
    yaw: number,
    halfWidth: number,
    halfLength: number
  ): boolean {
    const bridge = this.findNearestRoadSurface(x, z, Math.max(8, halfWidth + 5));
    if (bridge?.isBridge && bridge.distanceMeters <= bridge.widthMeters * 0.5 + halfWidth + 1.5) return false;

    const forwardX = -Math.sin(yaw);
    const forwardZ = -Math.cos(yaw);
    const rightX = Math.cos(yaw);
    const rightZ = -Math.sin(yaw);
    // Nine samples cover the corners, side midpoints and centre of the vehicle hull.
    for (const along of [-1, 0, 1]) {
      for (const across of [-1, 0, 1]) {
        const px = x + forwardX * halfLength * along + rightX * halfWidth * across;
        const pz = z + forwardZ * halfLength * along + rightZ * halfWidth * across;
        if (this.isPointInWater(px, pz, 0.28)) return true;
      }
    }
    return false;
  }
}

/** Wet roads shed spray rather than dry dust; rough dry surfaces throw stronger dust plumes. */
export function getSurfaceParticleStrength(surface: string, weather: WeatherMode): { dust: number; spray: number } {
  const profile = getRoadSurfaceProfile(surface);
  const wet = weather === 'rain' || weather === 'mist';
  return {
    dust: wet ? profile.dust * 0.035 : profile.dust,
    spray: wet ? 0.25 + Math.abs(1 - profile.grip) * 0.7 : 0,
  };
}
