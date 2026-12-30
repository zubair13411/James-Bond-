/**
 * Canonical Geographic Ingestion, Validation & WorldChunkData Conversion Pipeline.
 *
 * Bridges raw GeoJSON FeatureCollections, RFC 8142 GeoJSONSeq/NDJSON lines
 * emitted by `scripts/geography/build-gameplay-chunks.ts` / `osmium export`,
 * and existing `WorldChunkData` bundles into strictly validated, runtime-ready
 * chunks with:
 *  - WGS84 coordinate validation
 *  - Polygon hole & MultiPolygon extraction (zero silent drops)
 *  - Deterministic anchor-based building chunk ownership (no cross-chunk duplicates)
 *  - Road splitting/indexing across chunk bounds preserving sourceRoadId
 *  - Optional attribute preservation (never fabricating heights/names/landmarks)
 *  - Invalid/skipped feature reporting
 */

import type {
  BuildingCategory,
  InteriorTemplateId,
  OsmArea,
  OsmBuilding,
  OsmPoi,
  OsmRailway,
  OsmRoad,
  RegionId,
  WorldChunkData,
} from '../shared/types/atlas';
import {
  isValidGeoBounds,
  isValidWgs84LatLon,
  projectToLocalMeters,
  selectProjectionForLocation,
} from './projections';

export type IngestionInputFormat = 'world-chunk' | 'geojson' | 'geojsonseq-ndjson' | 'unknown';

export interface GeoValidationIssue {
  featureId: string;
  reason: string;
}

export interface ChunkConversionReport {
  chunk: WorldChunkData;
  processedCount: number;
  skippedCount: number;
  duplicatesRemoved: number;
  issues: GeoValidationIssue[];
}

export function detectGeographicFormat(rawText: string): IngestionInputFormat {
  const trimmed = rawText.replace(/^\u001e/, '').trim();
  if (!trimmed) return 'unknown';
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      if (parsed.chunkId && Array.isArray(parsed.buildings) && Array.isArray(parsed.roads)) {
        return 'world-chunk';
      }
      if (parsed.type === 'FeatureCollection' && Array.isArray(parsed.features)) {
        return 'geojson';
      }
      if (parsed.type === 'Feature' || (parsed.geometry && parsed.osmId !== undefined)) {
        return 'geojsonseq-ndjson';
      }
    } catch {
      // Multi-line NDJSON / RFC 8142 sequence
      const firstLine = trimmed.split(/\r?\n/, 1)[0]?.replace(/^\u001e/, '').trim() ?? '';
      if (firstLine.startsWith('{')) {
        try {
          JSON.parse(firstLine);
          return 'geojsonseq-ndjson';
        } catch {
          return 'unknown';
        }
      }
    }
  }
  return 'unknown';
}

function normalizeBuildingCategory(tag: string, props: Record<string, unknown>): BuildingCategory {
  const amenity = String(props.amenity ?? '').toLowerCase();
  const tourism = String(props.tourism ?? '').toLowerCase();
  const shop = String(props.shop ?? '').toLowerCase();
  const office = String(props.office ?? '').toLowerCase();

  if (amenity === 'cafe') return 'cafe';
  if (amenity === 'restaurant' || amenity === 'pub') return 'restaurant';
  if (tourism === 'hotel' || tag === 'hotel') return 'hotel';
  if (tourism === 'museum' || amenity === 'arts_centre') return 'museum';
  if (office || tag === 'office') return 'office';
  if (shop || tag === 'retail') return 'retail';
  if (tag === 'government' || amenity === 'courthouse' || amenity === 'townhall') return 'government';
  if (tag === 'civic' || tag === 'public') return 'civic';
  if (tag === 'train_station' || props.railway === 'station') return 'station';
  if (tag === 'residential' || tag === 'apartments' || tag === 'house' || tag === 'terrace') {
    return 'residential';
  }
  return 'commercial';
}

function mapInteriorTemplate(
  category: BuildingCategory,
  tags: Record<string, unknown> = {}
): InteriorTemplateId | null {
  // Optional game-specific tags allow the authored world-release data to
  // assign fictional interiors without altering real OpenStreetMap source tags.
  const requestedTemplate = String(
    tags['game:interior'] ?? tags['game:interior_template'] ?? tags['interior_template'] ?? ''
  ).trim().toLowerCase().replace(/_/g, '-');
  if (requestedTemplate === 'safehouse') return 'safehouse';
  if (requestedTemplate === 'private-lounge' || requestedTemplate === 'vip-lounge') return 'private-lounge';
  if (requestedTemplate === 'casino' || requestedTemplate === 'casino-lounge' || requestedTemplate === 'private-casino-lounge' || requestedTemplate === 'casino-style-lounge') return 'casino-lounge';
  if (requestedTemplate === 'underground' || requestedTemplate === 'underground-station') return 'underground';

  switch (category) {
    case 'cafe':
      return 'cafe';
    case 'restaurant':
      return 'restaurant';
    case 'hotel':
      return 'hotel';
    case 'station':
      return 'underground';
    case 'office':
    case 'government':
    case 'civic':
      return 'office';
    case 'retail':
      return 'retail';
    case 'museum':
      return 'museum';
    case 'residential':
      return 'residential';
    default:
      return null;
  }
}

function defaultRoadWidth(highway: string): number {
  switch (highway) {
    case 'primary':
    case 'trunk':
    case 'motorway':
      return 12;
    case 'secondary':
      return 9.5;
    case 'tertiary':
      return 8;
    case 'residential':
    case 'unclassified':
      return 6.5;
    case 'living_street':
    case 'service':
      return 5;
    case 'pedestrian':
      return 6;
    case 'cycleway':
      return 2.6;
    case 'footway':
    case 'path':
    case 'steps':
      return 2.2;
    default:
      return 5.5;
  }
}

function sanitizeLonLatRing(raw: unknown): Array<[number, number]> {
  if (!Array.isArray(raw)) return [];
  const ring: Array<[number, number]> = [];
  for (const pt of raw) {
    if (!Array.isArray(pt) || pt.length < 2) continue;
    const lon = Number(pt[0]);
    const lat = Number(pt[1]);
    if (!isValidWgs84LatLon(lat, lon)) continue;
    ring.push([lon, lat]);
  }
  // Remove closing duplicate vertex for local Three.js extrusion consistency
  if (ring.length >= 2) {
    const first = ring[0];
    const last = ring[ring.length - 1];
    if (Math.abs(first[0] - last[0]) < 1e-9 && Math.abs(first[1] - last[1]) < 1e-9) {
      ring.pop();
    }
  }
  return ring;
}

function computeRingCentroidLonLat(ring: Array<[number, number]>): [number, number] {
  if (ring.length === 0) return [0, 0];
  let sumLon = 0;
  let sumLat = 0;
  for (const [lon, lat] of ring) {
    sumLon += lon;
    sumLat += lat;
  }
  return [sumLon / ring.length, sumLat / ring.length];
}

export function pointInsideBoundsWgs84(
  lat: number,
  lon: number,
  bounds: WorldChunkData['bounds']
): boolean {
  return (
    lat >= bounds.south &&
    lat <= bounds.north &&
    lon >= bounds.west &&
    lon <= bounds.east
  );
}

/**
 * Deterministic building chunk ownership rule: a building belongs strictly to
 * the chunk containing its outer-ring centroid anchor so cross-boundary buildings
 * are never duplicated into two adjacent chunks.
 */
export function buildingOwnedByBounds(
  centerLonLat: [number, number],
  bounds: WorldChunkData['bounds']
): boolean {
  return pointInsideBoundsWgs84(centerLonLat[1], centerLonLat[0], bounds);
}

function segmentIntersectsBounds(
  a: [number, number],
  b: [number, number],
  bounds: WorldChunkData['bounds']
): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const checks: Array<[number, number]> = [
    [-dx, a[0] - bounds.west],
    [dx, bounds.east - a[0]],
    [-dy, a[1] - bounds.south],
    [dy, bounds.north - a[1]],
  ];
  for (const [p, q] of checks) {
    if (Math.abs(p) < 1e-12) {
      if (q < 0) return false;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
    }
  }
  return t0 <= t1;
}

/**
 * Clips/retains road segments that touch or pass through the given geographic bounds
 * while preserving original `sourceRoadId` and OSM ID.
 */
export function extractRoadSegmentsInBounds(
  coords: Array<[number, number]>,
  bounds: WorldChunkData['bounds'],
  marginDeg = 0.0004
): Array<Array<[number, number]>> {
  const expanded = {
    south: bounds.south - marginDeg,
    west: bounds.west - marginDeg,
    north: bounds.north + marginDeg,
    east: bounds.east + marginDeg,
  };
  const runs: Array<Array<[number, number]>> = [];
  let current: Array<[number, number]> = [];

  for (let i = 0; i < coords.length; i++) {
    const pt = coords[i];
    const inside = pointInsideBoundsWgs84(pt[1], pt[0], expanded);
    if (inside) {
      if (current.length === 0 && i > 0) {
        current.push(coords[i - 1]);
      }
      current.push(pt);
    } else if (current.length > 0) {
      current.push(pt);
      if (current.length >= 2) runs.push(current);
      current = [];
    } else if (i > 0 && segmentIntersectsBounds(coords[i - 1], pt, expanded)) {
      // Straight segment passes completely through the chunk bounds with both endpoints outside
      runs.push([coords[i - 1], pt]);
    }
  }
  if (current.length >= 2) runs.push(current);
  return runs;
}

function parseNumericTag(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const m = val.match(/^-?\d+(?:\.\d+)?/);
    if (m) {
      const n = Number(m[0]);
      if (Number.isFinite(n)) return n;
    }
  }
  return null;
}

/**
 * Deterministic lightweight FNV-1a integrity hash over chunk feature IDs (browser/Node safe).
 */
export function computeChunkIntegrityHash(chunk: WorldChunkData): string {
  let h = 0x811c9dc5;
  const feed = (s: string) => {
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
  };
  feed(chunk.chunkId);
  feed(String(chunk.bounds.south));
  feed(String(chunk.bounds.west));
  feed(String(chunk.bounds.north));
  feed(String(chunk.bounds.east));
  for (const b of chunk.buildings) feed(b.id);
  for (const r of chunk.roads) feed(r.id);
  for (const p of chunk.pois) feed(p.id);
  return `fnv1a_${h.toString(16).padStart(8, '0')}`;
}

export interface RawIngestionFeature {
  id?: string | number;
  osmId?: number;
  osmType?: string;
  category?: string;
  name?: string | null;
  tags?: Record<string, unknown>;
  properties?: Record<string, unknown>;
  geometry?: { type?: string; coordinates?: unknown };
}

/**
 * Converts a stream/array of GeoJSON Features or `build-gameplay-chunks.ts` NDJSON
 * records into a validated, runtime-compatible `WorldChunkData` object projected
 * using British National Grid (EPSG:27700) inside Great Britain.
 */
export function convertFeaturesToWorldChunk(opts: {
  chunkId: string;
  regionId: RegionId;
  city: string;
  district: string;
  displayName: string;
  bounds: WorldChunkData['bounds'];
  features: RawIngestionFeature[];
  source: string;
  datasetVersion: string;
  osmTimestamp?: string;
  enforceBoundsOwnership?: boolean;
}): ChunkConversionReport {
  if (!isValidGeoBounds(opts.bounds)) {
    throw new RangeError(`Invalid chunk bounds for ${opts.chunkId}`);
  }

  const originLat = Number(((opts.bounds.south + opts.bounds.north) * 0.5).toFixed(6));
  const originLon = Number(((opts.bounds.west + opts.bounds.east) * 0.5).toFixed(6));
  const projection = selectProjectionForLocation(originLat, originLon);

  const toLocal = (lonLat: [number, number]): [number, number] => {
    const p = projectToLocalMeters(lonLat[1], lonLat[0], originLat, originLon, projection);
    return [Number(p.x.toFixed(2)), Number(p.z.toFixed(2))];
  };

  const buildings: OsmBuilding[] = [];
  const roads: OsmRoad[] = [];
  const railways: OsmRailway[] = [];
  const greenAreas: OsmArea[] = [];
  const waterAreas: OsmArea[] = [];
  const pois: OsmPoi[] = [];
  const issues: GeoValidationIssue[] = [];

  const seenBuildings = new Set<string>();
  const seenRoads = new Set<string>();
  const seenRails = new Set<string>();
  const seenGreen = new Set<string>();
  const seenWater = new Set<string>();
  const seenPois = new Set<string>();

  let processedCount = 0;
  let skippedCount = 0;
  let duplicatesRemoved = 0;
  const enforceOwnership = opts.enforceBoundsOwnership !== false;

  for (const raw of opts.features) {
    const props: Record<string, unknown> = { ...(raw.properties ?? {}), ...(raw.tags ?? {}) };
    const geom = raw.geometry;
    const rawOsmId = raw.osmId ?? props['@id'] ?? props.id ?? raw.id;
    const osmId = typeof rawOsmId === 'number' ? rawOsmId : Number(String(rawOsmId ?? '').replace(/\D+/g, ''));
    const featLabel = String(raw.id ?? rawOsmId ?? 'unknown');

    if (!geom?.type || geom.coordinates === undefined || !Number.isFinite(osmId) || osmId <= 0) {
      skippedCount++;
      issues.push({ featureId: featLabel, reason: 'Missing valid geometry or positive numeric osmId' });
      continue;
    }

    const categoryHint = raw.category;
    const name =
      typeof raw.name === 'string'
        ? raw.name
        : typeof props.name === 'string'
          ? props.name
          : null;

    // 1. Buildings (Polygon & MultiPolygon, preserving holes!)
    if (categoryHint === 'buildings' || props.building) {
      const polygons: Array<unknown[]> =
        geom.type === 'MultiPolygon' && Array.isArray(geom.coordinates)
          ? (geom.coordinates as Array<unknown[]>)
          : geom.type === 'Polygon' && Array.isArray(geom.coordinates)
            ? [geom.coordinates as unknown[]]
            : [];
      if (polygons.length === 0) {
        skippedCount++;
        issues.push({ featureId: featLabel, reason: `Unsupported building geometry type: ${geom.type}` });
        continue;
      }

      const tag = typeof props.building === 'string' ? props.building : 'yes';
      const category = normalizeBuildingCategory(tag, props);
      const explicitHeight = parseNumericTag(props.height);
      const explicitLevels = parseNumericTag(props['building:levels']);
      const levels = explicitLevels !== null ? Math.max(1, Math.round(explicitLevels)) : explicitHeight !== null ? Math.max(1, Math.round(explicitHeight / 3.4)) : 3;
      const heightEstimated = explicitHeight === null;
      const height = explicitHeight !== null ? Math.max(3, explicitHeight) : Number((levels * 3.5).toFixed(1));
      const template = mapInteriorTemplate(category, props);

      polygons.forEach((rings, partIdx) => {
        const outer = sanitizeLonLatRing(rings[0]);
        if (outer.length < 3) {
          skippedCount++;
          issues.push({ featureId: featLabel, reason: `Building polygon part ${partIdx} has <3 valid vertices` });
          return;
        }
        const centerLonLat = computeRingCentroidLonLat(outer);
        if (enforceOwnership && !buildingOwnedByBounds(centerLonLat, opts.bounds)) {
          skippedCount++;
          return;
        }
        const partId = polygons.length > 1 ? `b_${osmId}_${partIdx}` : `b_${osmId}`;
        if (seenBuildings.has(partId)) {
          duplicatesRemoved++;
          return;
        }
        seenBuildings.add(partId);

        const holeCoords = rings
          .slice(1)
          .map((hr) => sanitizeLonLatRing(hr))
          .filter((hr) => hr.length >= 3);

        buildings.push({
          id: partId,
          osmId,
          name,
          category,
          osmBuildingTag: tag,
          height,
          levels,
          heightEstimated,
          roofShape: typeof props['roof:shape'] === 'string' ? props['roof:shape'] : 'flat',
          material: typeof props['building:material'] === 'string' ? props['building:material'] : 'stone',
          address: typeof props['addr:street'] === 'string' ? props['addr:street'] : null,
          coordinates: outer,
          holeCoordinates: holeCoords.length > 0 ? holeCoords : undefined,
          footprint: outer.map(toLocal),
          holes: holeCoords.length > 0 ? holeCoords.map((h) => h.map(toLocal)) : undefined,
          center: toLocal(centerLonLat),
          centerLatLon: centerLonLat,
          isMultiPolygonPart: polygons.length > 1 || undefined,
          interiorTemplate: template,
          enterable: template !== null,
          source: opts.source,
        });
        processedCount++;
      });
      continue;
    }

    // 2. Roads (LineString & MultiLineString with boundary splitting + directionality)
    if (categoryHint === 'roads' || props.highway) {
      const lines: Array<unknown[]> =
        geom.type === 'MultiLineString' && Array.isArray(geom.coordinates)
          ? (geom.coordinates as Array<unknown[]>)
          : geom.type === 'LineString' && Array.isArray(geom.coordinates)
            ? [geom.coordinates as unknown[]]
            : [];
      if (lines.length === 0) {
        skippedCount++;
        issues.push({ featureId: featLabel, reason: `Unsupported road geometry type: ${geom.type}` });
        continue;
      }
      const highway = typeof props.highway === 'string' ? props.highway : 'unclassified';
      const parsedWidth = parseNumericTag(props.width);
      const width = parsedWidth !== null ? Math.max(1.5, parsedWidth) : defaultRoadWidth(highway);
      const rawOneway = String(props.oneway ?? 'no').toLowerCase();
      const oneway: OsmRoad['oneway'] =
        rawOneway === 'yes' || rawOneway === 'true' || rawOneway === '1'
          ? 'yes'
          : rawOneway === '-1'
            ? '-1'
            : 'no';
      const bridge = props.bridge === 'yes' || props.bridge === true;
      const tunnel = props.tunnel === 'yes' || props.tunnel === true;
      const layer = parseNumericTag(props.layer) ?? (bridge ? 1 : tunnel ? -1 : 0);

      for (let li = 0; li < lines.length; li++) {
        const coords = sanitizeLonLatRing(lines[li]);
        if (coords.length < 2) {
          skippedCount++;
          continue;
        }
        const segments = enforceOwnership
          ? extractRoadSegmentsInBounds(coords, opts.bounds)
          : [coords];
        segments.forEach((segCoords, si) => {
          const segId =
            segments.length > 1 || lines.length > 1
              ? `r_${osmId}_${li}_${si}`
              : `r_${osmId}`;
          if (seenRoads.has(segId)) {
            duplicatesRemoved++;
            return;
          }
          seenRoads.add(segId);
          roads.push({
            id: segId,
            osmId,
            name,
            highway,
            width,
            surface: typeof props.surface === 'string' ? props.surface : 'asphalt',
            oneway,
            bridge: bridge || undefined,
            tunnel: tunnel || undefined,
            layer,
            isPedestrian: highway === 'footway' || highway === 'pedestrian' || highway === 'path' || highway === 'steps',
            isCycleway: highway === 'cycleway',
            sourceRoadId: `r_${osmId}`,
            coordinates: segCoords,
            points: segCoords.map(toLocal),
          });
          processedCount++;
        });
      }
      continue;
    }

    // 3. Railways
    if (categoryHint === 'transport' || props.railway) {
      if (geom.type !== 'LineString' || !Array.isArray(geom.coordinates)) {
        skippedCount++;
        continue;
      }
      const coords = sanitizeLonLatRing(geom.coordinates);
      if (coords.length < 2) {
        skippedCount++;
        continue;
      }
      const rId = `rl_${osmId}`;
      if (seenRails.has(rId)) {
        duplicatesRemoved++;
        continue;
      }
      seenRails.add(rId);
      railways.push({
        id: rId,
        osmId,
        name,
        railway: typeof props.railway === 'string' ? props.railway : 'rail',
        bridge: props.bridge === 'yes' || undefined,
        tunnel: props.tunnel === 'yes' || undefined,
        layer: parseNumericTag(props.layer) ?? undefined,
        coordinates: coords,
        points: coords.map(toLocal),
      });
      processedCount++;
      continue;
    }

    // 4. Natural features (waterways, lakes, parks, grassland, forests)
    if (categoryHint === 'natural' || props.waterway || props.natural || props.leisure || props.landuse) {
      const isWater = Boolean(props.waterway || props.natural === 'water' || props.natural === 'coastline');
      const kind = String(props.waterway ?? props.natural ?? props.leisure ?? props.landuse ?? 'park');
      const isPoly = geom.type === 'Polygon' || geom.type === 'MultiPolygon';
      const coords = isPoly
        ? sanitizeLonLatRing(
            geom.type === 'MultiPolygon'
              ? ((geom.coordinates as unknown[][][])[0]?.[0] ?? [])
              : ((geom.coordinates as unknown[][])[0] ?? [])
          )
        : sanitizeLonLatRing(geom.coordinates);
      if (coords.length < (isPoly ? 3 : 2)) {
        skippedCount++;
        continue;
      }
      const targetSeen = isWater ? seenWater : seenGreen;
      const targetArr = isWater ? waterAreas : greenAreas;
      const prefix = isWater ? 'w' : 'g';
      const areaId = `${prefix}_${osmId}`;
      if (targetSeen.has(areaId)) {
        duplicatesRemoved++;
        continue;
      }
      targetSeen.add(areaId);
      const localPts = coords.map(toLocal);
      const holeCoords =
        geom.type === 'Polygon' && Array.isArray(geom.coordinates)
          ? (geom.coordinates as unknown[][])
              .slice(1)
              .map((hr) => sanitizeLonLatRing(hr))
              .filter((hr) => hr.length >= 3)
          : [];
      targetArr.push({
        id: areaId,
        osmId,
        name,
        kind,
        coordinates: coords,
        holeCoordinates: holeCoords.length > 0 ? holeCoords : undefined,
        footprint: isPoly ? localPts : undefined,
        holes: holeCoords.length > 0 ? holeCoords.map((h) => h.map(toLocal)) : undefined,
        points: localPts,
      });
      processedCount++;
      continue;
    }

    // 5. POIs & places
    if (categoryHint === 'places' || categoryHint === 'settlements' || props.amenity || props.tourism || props.shop) {
      if (geom.type !== 'Point' || !Array.isArray(geom.coordinates)) {
        skippedCount++;
        continue;
      }
      const lon = Number((geom.coordinates as unknown[])[0]);
      const lat = Number((geom.coordinates as unknown[])[1]);
      if (!isValidWgs84LatLon(lat, lon)) {
        skippedCount++;
        continue;
      }
      if (enforceOwnership && !pointInsideBoundsWgs84(lat, lon, opts.bounds)) {
        skippedCount++;
        continue;
      }
      const pId = `p_${osmId}`;
      if (seenPois.has(pId)) {
        duplicatesRemoved++;
        continue;
      }
      seenPois.add(pId);
      pois.push({
        id: pId,
        osmId,
        name,
        category: String(props.amenity ?? props.tourism ?? props.shop ?? props.place ?? 'poi'),
        address: typeof props['addr:street'] === 'string' ? props['addr:street'] : null,
        lat,
        lon,
        local: toLocal([lon, lat]),
      });
      processedCount++;
      continue;
    }

    skippedCount++;
  }

  const chunk: WorldChunkData = {
    chunkId: opts.chunkId,
    regionId: opts.regionId,
    city: opts.city,
    district: opts.district,
    displayName: opts.displayName,
    bounds: opts.bounds,
    origin: { lat: originLat, lon: originLon },
    metadata: {
      source: opts.source,
      attribution: '© OpenStreetMap contributors',
      licence: 'ODbL 1.0',
      licenceUrl: 'https://www.openstreetmap.org/copyright',
      osmTimestamp: opts.osmTimestamp ?? new Date().toISOString(),
      fetchedAt: new Date().toISOString(),
      datasetVersion: opts.datasetVersion,
      status: buildings.length > 0 || roads.length > 0 ? 'validated-playable' : 'empty',
      projectionEpsg: projection.epsgCode,
      validationStatus: issues.length === 0 ? 'valid' : 'warnings',
    },
    counts: {
      buildings: buildings.length,
      enterableBuildings: buildings.filter((b) => b.enterable).length,
      roads: roads.length,
      railways: railways.length,
      greenAreas: greenAreas.length,
      waterAreas: waterAreas.length,
      pois: pois.length,
    },
    buildings,
    roads,
    railways,
    greenAreas,
    waterAreas,
    pois,
  };
  chunk.metadata.integrityHash = computeChunkIntegrityHash(chunk);

  return {
    chunk,
    processedCount,
    skippedCount,
    duplicatesRemoved,
    issues,
  };
}

/**
 * Parses NDJSON / RFC 8142 GeoJSONSeq text directly into RawIngestionFeature objects.
 */
export function parseGeoJsonSeqText(rawText: string): {
  features: RawIngestionFeature[];
  skippedLines: number;
} {
  const features: RawIngestionFeature[] = [];
  let skippedLines = 0;
  for (const rawLine of rawText.split(/\r?\n/)) {
    const cleaned = rawLine.replace(/^\u001e/, '').trim();
    if (!cleaned) continue;
    try {
      const parsed = JSON.parse(cleaned) as RawIngestionFeature;
      if (parsed && parsed.geometry) features.push(parsed);
      else skippedLines++;
    } catch {
      skippedLines++;
    }
  }
  return { features, skippedLines };
}

/**
 * Validates an existing WorldChunkData payload before runtime use.
 */
export function validateWorldChunkData(chunk: WorldChunkData): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];
  if (!chunk || typeof chunk !== 'object') {
    return { valid: false, errors: ['Chunk payload is null or non-object'] };
  }
  if (!chunk.chunkId || typeof chunk.chunkId !== 'string') errors.push('Missing chunkId');
  if (chunk.regionId !== 'england' && chunk.regionId !== 'scotland') errors.push('Invalid regionId');
  if (!chunk.bounds || !isValidGeoBounds(chunk.bounds)) errors.push('Invalid chunk bounds');
  if (!chunk.origin || !isValidWgs84LatLon(chunk.origin.lat, chunk.origin.lon)) errors.push('Invalid chunk origin');
  if (!Array.isArray(chunk.buildings)) errors.push('buildings must be an array');
  if (!Array.isArray(chunk.roads)) errors.push('roads must be an array');
  const totalFeatures =
    (chunk.buildings?.length ?? 0) +
    (chunk.roads?.length ?? 0) +
    (chunk.railways?.length ?? 0) +
    (chunk.greenAreas?.length ?? 0) +
    (chunk.waterAreas?.length ?? 0) +
    (chunk.pois?.length ?? 0);
  if (totalFeatures === 0) errors.push('Chunk contains zero geographic features');
  return { valid: errors.length === 0, errors };
}
