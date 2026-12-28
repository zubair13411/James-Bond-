/**
 * Real Geographic Destination Registry for NPC Routines & Activities.
 *
 * Indexes ONLY actual validated buildings, green spaces, transport nodes,
 * and POIs present in loaded `WorldChunkData` chunks — never invents fake
 * businesses or claims interior access for non-enterable buildings.
 */

import type { OsmArea, OsmBuilding, WeatherMode, WorldChunkData } from '../../shared/types/atlas';
import type { NpcBehaviourState, NpcDestination, NpcDestinationKind } from './npcTypes';

function isOpenAtMinute(openMinute: number, closeMinute: number, minute: number): boolean {
  const m = ((minute % 1440) + 1440) % 1440;
  if (openMinute <= closeMinute) {
    return m >= openMinute && m < closeMinute;
  }
  return m >= openMinute || m < closeMinute;
}

function classifyBuildingDestination(b: OsmBuilding): {
  kind: NpcDestinationKind;
  activities: NpcBehaviourState[];
  openMinute: number;
  closeMinute: number;
} {
  switch (b.category) {
    case 'cafe':
      return {
        kind: 'cafe',
        activities: ['visiting_public', 'sitting', 'waiting', 'socializing', 'sheltering', 'going_to_work'],
        openMinute: 420, // 07:00
        closeMinute: 1170, // 19:30
      };
    case 'restaurant':
      return {
        kind: 'restaurant',
        activities: ['visiting_public', 'sitting', 'socializing', 'sheltering', 'going_to_work'],
        openMinute: 660, // 11:00
        closeMinute: 1380, // 23:00
      };
    case 'retail':
      return {
        kind: 'shop',
        activities: ['shopping', 'visiting_public', 'waiting', 'sheltering', 'going_to_work'],
        openMinute: 540, // 09:00
        closeMinute: 1200, // 20:00
      };
    case 'hotel':
      return {
        kind: 'public_building',
        activities: ['visiting_public', 'waiting', 'sitting', 'sheltering', 'going_to_work', 'resting'],
        openMinute: 0,
        closeMinute: 1440,
      };
    case 'museum':
    case 'civic':
    case 'government':
      return {
        kind: 'public_building',
        activities: ['visiting_public', 'observing', 'waiting', 'sheltering', 'going_to_work'],
        openMinute: 510, // 08:30
        closeMinute: 1110, // 18:30
      };
    case 'office':
      return {
        kind: 'business',
        activities: ['going_to_work', 'waiting', 'sheltering'],
        openMinute: 480, // 08:00
        closeMinute: 1140, // 19:00
      };
    case 'station':
      return {
        kind: 'transport',
        activities: ['waiting', 'visiting_public', 'sheltering', 'going_to_work'],
        openMinute: 300, // 05:00
        closeMinute: 1440,
      };
    case 'residential':
      return {
        kind: 'residential',
        activities: ['returning_home', 'resting', 'waiting'],
        openMinute: 0,
        closeMinute: 1440,
      };
    default:
      return {
        kind: 'business',
        activities: ['going_to_work', 'waiting', 'observing', 'sheltering'],
        openMinute: 540,
        closeMinute: 1080,
      };
  }
}

function areaCenter(area: OsmArea): [number, number] | null {
  const ring = area.footprint ?? area.points;
  if (!ring || ring.length < 3) return null;
  let sx = 0;
  let sz = 0;
  for (const [x, z] of ring) {
    sx += x;
    sz += z;
  }
  return [sx / ring.length, sz / ring.length];
}

function areaLatLonCenter(area: OsmArea): [number, number] {
  if (!area.coordinates || area.coordinates.length === 0) return [0, 0];
  let sLat = 0;
  let sLon = 0;
  for (const [lon, lat] of area.coordinates) {
    sLat += lat;
    sLon += lon;
  }
  return [sLat / area.coordinates.length, sLon / area.coordinates.length];
}

export class NpcDestinationRegistry {
  private readonly destinations = new Map<string, NpcDestination>();
  private readonly chunkIndex = new Map<string, string[]>();

  public get size(): number {
    return this.destinations.size;
  }

  public clear(): void {
    this.destinations.clear();
    this.chunkIndex.clear();
  }

  public removeChunk(chunkId: string): void {
    const ids = this.chunkIndex.get(chunkId);
    if (!ids) return;
    for (const id of ids) {
      this.destinations.delete(id);
    }
    this.chunkIndex.delete(chunkId);
  }

  public registerChunk(chunk: WorldChunkData): number {
    this.removeChunk(chunk.chunkId);
    const addedIds: string[] = [];

    // 1. Real buildings from chunk
    for (const b of chunk.buildings) {
      const cls = classifyBuildingDestination(b);
      const ex = b.entranceLatLon ? b.center[0] : b.center[0];
      const ez = b.center[1];
      const dest: NpcDestination = {
        id: `dest_b_${chunk.chunkId}_${b.osmId}`,
        chunkId: chunk.chunkId,
        name: b.name ?? `${b.category.charAt(0).toUpperCase()}${b.category.slice(1)} Building`,
        kind: cls.kind,
        lat: b.centerLatLon[1],
        lon: b.centerLatLon[0],
        x: ex,
        z: ez,
        supportedActivities: cls.activities,
        openMinute: cls.openMinute,
        closeMinute: cls.closeMinute,
        available: true,
        enterable: b.enterable,
        interiorTemplate: b.interiorTemplate,
        buildingId: b.id,
        sourceOsmId: b.osmId,
      };
      this.destinations.set(dest.id, dest);
      addedIds.push(dest.id);
    }

    // 2. Real parks & public green areas
    for (const g of chunk.greenAreas) {
      const center = areaCenter(g);
      if (!center) continue;
      const ll = areaLatLonCenter(g);
      const dest: NpcDestination = {
        id: `dest_g_${chunk.chunkId}_${g.osmId}`,
        chunkId: chunk.chunkId,
        name: g.name ?? `Public ${g.kind}`,
        kind: 'park',
        lat: ll[0],
        lon: ll[1],
        x: center[0],
        z: center[1],
        supportedActivities: ['visiting_public', 'observing', 'sitting', 'socializing', 'walking'],
        openMinute: 360,
        closeMinute: 1320,
        available: true,
        enterable: false,
        interiorTemplate: null,
        sourceOsmId: g.osmId,
      };
      this.destinations.set(dest.id, dest);
      addedIds.push(dest.id);
    }

    // 3. Real POIs (bus stops, stations, monuments, cafes)
    for (const p of chunk.pois) {
      const cat = p.category.toLowerCase();
      const isTransport = /station|bus|stop|tube|underground|tram|ferry|taxi/.test(cat);
      const isCafe = /cafe|coffee|bakery/.test(cat);
      const isShop = /shop|retail|store|book/.test(cat);
      const isRestaurant = /restaurant|pub|bar|bistro/.test(cat);
      const kind: NpcDestinationKind = isTransport
        ? 'transport'
        : isCafe
          ? 'cafe'
          : isRestaurant
            ? 'restaurant'
            : isShop
              ? 'shop'
              : 'poi';
      const dest: NpcDestination = {
        id: `dest_p_${chunk.chunkId}_${p.osmId}`,
        chunkId: chunk.chunkId,
        name: p.name ?? p.category,
        kind,
        lat: p.lat,
        lon: p.lon,
        x: p.local[0],
        z: p.local[1],
        supportedActivities: isTransport
          ? ['waiting', 'observing']
          : isCafe || isRestaurant
            ? ['visiting_public', 'socializing', 'sitting']
            : isShop
              ? ['shopping', 'visiting_public', 'waiting']
              : ['observing', 'visiting_public', 'waiting'],
        openMinute: isTransport ? 300 : isRestaurant ? 660 : 480,
        closeMinute: isTransport ? 1440 : isRestaurant ? 1380 : 1200,
        available: true,
        enterable: false,
        interiorTemplate: null,
        sourceOsmId: p.osmId,
      };
      this.destinations.set(dest.id, dest);
      addedIds.push(dest.id);
    }

    this.chunkIndex.set(chunk.chunkId, addedIds);
    return addedIds.length;
  }

  public getById(id: string | null | undefined): NpcDestination | undefined {
    if (!id) return undefined;
    return this.destinations.get(id);
  }

  public getAll(): NpcDestination[] {
    return Array.from(this.destinations.values());
  }

  public updateAvailability(gameTimeMinutes: number, weather: WeatherMode): number {
    let openCount = 0;
    const isHeavyRain = weather === 'rain';
    for (const d of this.destinations.values()) {
      const openByClock = isOpenAtMinute(d.openMinute, d.closeMinute, gameTimeMinutes);
      // Parks remain accessible but less preferred in rain (still marked open if daytime)
      d.available = openByClock && !(isHeavyRain && d.kind === 'park' && gameTimeMinutes >= 1200);
      if (d.available) openCount++;
    }
    return openCount;
  }

  public findDestinations(opts: {
    chunkId?: string;
    kinds?: NpcDestinationKind[];
    activity?: NpcBehaviourState;
    onlyAvailable?: boolean;
    requireEnterable?: boolean;
  }): NpcDestination[] {
    const out: NpcDestination[] = [];
    for (const d of this.destinations.values()) {
      if (opts.chunkId && d.chunkId !== opts.chunkId) continue;
      if (opts.onlyAvailable !== false && !d.available) continue;
      if (opts.requireEnterable && !d.enterable) continue;
      if (opts.kinds && !opts.kinds.includes(d.kind)) continue;
      if (opts.activity && !d.supportedActivities.includes(opts.activity)) continue;
      out.push(d);
    }
    return out;
  }

  public findNearestAvailable(
    x: number,
    z: number,
    opts: {
      chunkId?: string;
      kinds?: NpcDestinationKind[];
      activity?: NpcBehaviourState;
      requireEnterable?: boolean;
      excludeId?: string;
    } = {}
  ): NpcDestination | null {
    const list = this.findDestinations({ ...opts, onlyAvailable: true });
    let best: NpcDestination | null = null;
    let bestDistSq = Infinity;
    for (const d of list) {
      if (opts.excludeId && d.id === opts.excludeId) continue;
      const dx = d.x - x;
      const dz = d.z - z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        best = d;
      }
    }
    return best;
  }
}
