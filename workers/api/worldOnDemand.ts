import type { RegionId, WorldChunkData, WorldTerrainGrid } from '../../src/shared/types/atlas';
import { projectToLocalMeters, selectProjectionForLocation } from '../../src/geospatial/projections';
import {
  convertFeaturesToWorldChunk,
  validateWorldChunkData,
  type RawIngestionFeature,
} from '../../src/geospatial/ingestion';

export interface NearbyOsmChunkRequest {
  lat: number;
  lon: number;
  regionId: RegionId;
  city: string;
  radiusMeters?: number;
}

export class NearbyOsmChunkError extends Error {
  constructor(message: string, readonly status = 502) {
    super(message);
    this.name = 'NearbyOsmChunkError';
  }
}

// Public Overpass instances can be unavailable or reject traffic from cloud
// infrastructure. Use the community FOSSGIS endpoint first, then the documented
// Private.coffee global instance on transient connection/5xx failures.
// Use public instances whose published policies permit application projects.
const OVERPASS_ENDPOINTS = [
  'https://maps.vk.com/osm/tools/overpass/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
] as const;
export const LIVE_WORLD_SECTOR_PROVIDER_VERSION = 'overpass-failover-v1';
const OVERPASS_REQUEST_TIMEOUT_MS = 10_000;
const MAX_OVERPASS_BYTES = 5_500_000;
const MAX_OVERPASS_ELEMENTS = 5_500;

function isGreatBritainCoordinate(lat: number, lon: number): boolean {
  return Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= 49.8 && lat <= 60.9 &&
    lon >= -8.7 && lon <= 1.9;
}

function isClosedWay(points: Array<[number, number]>): boolean {
  if (points.length < 4) return false;
  const first = points[0];
  const last = points[points.length - 1];
  return Math.abs(first[0] - last[0]) < 1e-7 && Math.abs(first[1] - last[1]) < 1e-7;
}

const TERRAIN_GRID_COLUMNS = 10;
const TERRAIN_GRID_ROWS = 10;
const MAX_TERRAIN_POINTS_PER_REQUEST = 100;

/**
 * Samples a coarse but real Great Britain terrain surface from EU-DEM (25 m)
 * with SRTM 30 m fallback. The upstream public service allows at most 100
 * locations per request, so a 10x10 grid stays within its documented cap.
 * Failure is non-fatal: the OSM sector remains playable and uses its flat
 * ground fallback instead of inventing elevation values.
 */
export async function fetchTerrainElevationGrid(
  bounds: { south: number; west: number; north: number; east: number },
  origin: { lat: number; lon: number },
  fetcher: typeof fetch = fetch
): Promise<WorldTerrainGrid | null> {
  const columns = TERRAIN_GRID_COLUMNS;
  const rows = TERRAIN_GRID_ROWS;
  const locations: Array<{ lat: number; lon: number }> = [];
  for (let row = 0; row < rows; row++) {
    const lat = bounds.south + ((bounds.north - bounds.south) * row) / (rows - 1);
    for (let column = 0; column < columns; column++) {
      const lon = bounds.west + ((bounds.east - bounds.west) * column) / (columns - 1);
      locations.push({ lat, lon });
    }
  }
  if (locations.length > MAX_TERRAIN_POINTS_PER_REQUEST) return null;

  const query = locations.map((point) => `${point.lat.toFixed(6)},${point.lon.toFixed(6)}`).join('|');
  const url = `https://api.opentopodata.org/v1/eudem25m,srtm30m?locations=${encodeURIComponent(query)}&interpolation=bilinear`;
  let response: Response;
  try {
    response = await fetcher(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(12_000),
    });
  } catch {
    return null;
  }
  if (!response.ok) return null;

  let payload: { status?: string; results?: Array<{ elevation?: number | null; dataset?: string }> };
  try {
    payload = await response.json() as { status?: string; results?: Array<{ elevation?: number | null; dataset?: string }> };
  } catch {
    return null;
  }
  if (payload.status !== 'OK' || !Array.isArray(payload.results) || payload.results.length !== locations.length) {
    return null;
  }

  const rawElevations = payload.results.map((result) =>
    typeof result.elevation === 'number' && Number.isFinite(result.elevation) ? result.elevation : null
  );
  const validElevations = rawElevations.filter((value): value is number => value !== null);
  if (validElevations.length < Math.ceil(locations.length * 0.75)) return null;

  // Fill isolated NODATA cells with the nearest valid sampled elevation. This
  // smooths small coastal gaps but never fabricates a complete missing grid.
  const elevations = rawElevations.map((value, index) => {
    if (value !== null) return value;
    const row = Math.floor(index / columns);
    const column = index % columns;
    let nearest: { value: number; distance: number } | null = null;
    for (let candidate = 0; candidate < rawElevations.length; candidate++) {
      const candidateValue = rawElevations[candidate];
      if (candidateValue === null) continue;
      const candidateRow = Math.floor(candidate / columns);
      const candidateColumn = candidate % columns;
      const distance = Math.hypot(row - candidateRow, column - candidateColumn);
      if (!nearest || distance < nearest.distance) nearest = { value: candidateValue, distance };
    }
    return nearest?.value ?? validElevations[0];
  });

  const projection = selectProjectionForLocation(origin.lat, origin.lon);
  const points = locations.map((location, index) => {
    const local = projectToLocalMeters(location.lat, location.lon, origin.lat, origin.lon, projection);
    return { x: local.x, z: local.z, elevationM: elevations[index] };
  });
  const sorted = [...validElevations].sort((a, b) => a - b);
  const referenceElevationM = sorted[Math.floor(sorted.length * 0.15)] ?? sorted[0];
  const datasetsUsed = [...new Set(
    (payload.results ?? []).map((result) => result.dataset).filter((dataset): dataset is string => Boolean(dataset))
  )];
  const datasetLabels: Record<string, string> = {
    eudem25m: 'EU-DEM 25m',
    srtm30m: 'SRTM 30m',
  };
  const source = datasetsUsed.length > 0
    ? `${datasetsUsed.map((dataset) => datasetLabels[dataset] ?? dataset.toUpperCase()).join(' + ')} via OpenTopoData`
    : 'EU-DEM 25m with SRTM 30m fallback via OpenTopoData';
  const allSamplesUseEuDem = datasetsUsed.length === 1 && datasetsUsed[0] === 'eudem25m';

  return {
    columns,
    rows,
    points,
    source,
    referenceElevationM,
    ...(allSamplesUseEuDem ? { verticalAccuracyM: 7 } : {}),
  };
}

/**
 * Converts a small, bounded live Overpass response into the canonical, validated
 * WorldChunkData contract. This is deliberately a local gameplay sector rather
 * than a claim that an entire city or country has been downloaded.
 */
export async function fetchNearbyOsmChunk(
  input: NearbyOsmChunkRequest,
  fetcher: typeof fetch = fetch
): Promise<WorldChunkData> {
  const { lat, lon, regionId } = input;
  if (!isGreatBritainCoordinate(lat, lon)) {
    throw new NearbyOsmChunkError('The selected coordinates are outside the supported Great Britain area.', 400);
  }
  if (regionId !== 'england' && regionId !== 'scotland') {
    throw new NearbyOsmChunkError('The selected region must be England or Scotland.', 400);
  }
  if (regionId === 'scotland' && lat < 54.5) {
    throw new NearbyOsmChunkError('The selected coordinates do not match the Scotland region.', 400);
  }
  if (regionId === 'england' && lat > 56.0) {
    throw new NearbyOsmChunkError('The selected coordinates do not match the England region.', 400);
  }

  const radius = Math.max(220, Math.min(420, Math.round(input.radiusMeters ?? 320)));
  const latDelta = radius / 111_320;
  const lonDelta = radius / (111_320 * Math.max(0.35, Math.cos((lat * Math.PI) / 180)));
  const south = Math.max(regionId === 'scotland' ? 54.5 : 49.8, lat - latDelta);
  const north = Math.min(regionId === 'scotland' ? 60.9 : 56.0, lat + latDelta);
  const west = Math.max(-8.7, lon - lonDelta);
  const east = Math.min(1.9, lon + lonDelta);
  const bbox = `${south.toFixed(6)},${west.toFixed(6)},${north.toFixed(6)},${east.toFixed(6)}`;

  const query = `[out:json][timeout:9];
(
  way["building"](${bbox});
  way["highway"](${bbox});
  way["railway"](${bbox});
  way["leisure"~"^(park|garden|playground|nature_reserve)$"](${bbox});
  way["landuse"~"^(grass|recreation_ground|forest|meadow|village_green)$"](${bbox});
  way["natural"~"^(water|wood|scrub|heath)$"](${bbox});
  way["waterway"](${bbox});
  node["amenity"](${bbox});
  node["tourism"](${bbox});
  node["shop"](${bbox});
  node["historic"](${bbox});
  node["place"~"^(suburb|neighbourhood|hamlet|village)$"](${bbox});
  node["public_transport"](${bbox});
);
out body geom;`;

  let upstream: Response | null = null;
  const upstreamFailures: string[] = [];
  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const response = await fetcher(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          Accept: 'application/json',
          'User-Agent': 'JAMES-BOND-OpenWorld/1.0 (OpenStreetMap live sector loader)',
        },
        body: `data=${encodeURIComponent(query)}`,
        signal: AbortSignal.timeout(OVERPASS_REQUEST_TIMEOUT_MS),
      });

      // A 429 explicitly asks this client to slow down. Do not evade that
      // instruction by immediately sending the same query to another server.
      if (response.status === 429) {
        throw new NearbyOsmChunkError(
          'OpenStreetMap data service rate-limited this request. Please retry later.',
          503
        );
      }
      if (!response.ok) {
        if (response.status >= 500) {
          upstreamFailures.push(`${new URL(endpoint).host}: HTTP ${response.status}`);
          continue;
        }
        throw new NearbyOsmChunkError(
          `OpenStreetMap data service returned HTTP ${response.status}.`,
          502
        );
      }
      upstream = response;
      break;
    } catch (error) {
      if (error instanceof NearbyOsmChunkError) throw error;
      const message = error instanceof Error ? error.message : 'Upstream network request failed';
      upstreamFailures.push(`${new URL(endpoint).host}: ${message}`);
    }
  }

  if (!upstream) {
    throw new NearbyOsmChunkError(
      `All configured OpenStreetMap data endpoints were unavailable: ${upstreamFailures.join('; ')}`,
      503
    );
  }

  const rawText = await upstream.text();
  if (new TextEncoder().encode(rawText).byteLength > MAX_OVERPASS_BYTES) {
    throw new NearbyOsmChunkError('The requested live sector is too large. Choose a smaller area.', 413);
  }

  let payload: { elements?: Array<Record<string, unknown>> };
  try {
    payload = JSON.parse(rawText) as { elements?: Array<Record<string, unknown>> };
  } catch {
    throw new NearbyOsmChunkError('The OpenStreetMap service returned invalid JSON.', 502);
  }
  const elements = Array.isArray(payload.elements) ? payload.elements : [];
  if (elements.length > MAX_OVERPASS_ELEMENTS) {
    throw new NearbyOsmChunkError('The live sector contains too many map features. Choose a smaller area.', 413);
  }

  const features: RawIngestionFeature[] = [];
  for (const element of elements) {
    const osmId = Number(element.id);
    const osmType = String(element.type ?? '');
    const tags = element.tags && typeof element.tags === 'object'
      ? element.tags as Record<string, unknown>
      : {};
    if (!Number.isSafeInteger(osmId) || osmId <= 0) continue;

    if (osmType === 'node') {
      const coordinates = element.lat !== undefined && element.lon !== undefined
        ? [Number(element.lon), Number(element.lat)]
        : null;
      if (!coordinates || !Number.isFinite(coordinates[0]) || !Number.isFinite(coordinates[1])) continue;
      if (!('amenity' in tags || 'tourism' in tags || 'shop' in tags || 'historic' in tags || 'place' in tags || 'public_transport' in tags)) continue;
      features.push({
        id: `osm-node-${osmId}`,
        osmId,
        osmType,
        category: 'places',
        name: typeof tags.name === 'string' ? tags.name : null,
        tags,
        geometry: { type: 'Point', coordinates },
      });
      continue;
    }

    if (osmType !== 'way' || !Array.isArray(element.geometry)) continue;
    const coordinates: Array<[number, number]> = [];
    for (const rawPoint of element.geometry) {
      if (!rawPoint || typeof rawPoint !== 'object') continue;
      const point = rawPoint as { lat?: unknown; lon?: unknown };
      const pointLat = Number(point.lat);
      const pointLon = Number(point.lon);
      if (!Number.isFinite(pointLat) || !Number.isFinite(pointLon)) continue;
      coordinates.push([pointLon, pointLat]);
    }
    if (coordinates.length < 2) continue;

    let category: string | undefined;
    let geometryType: 'LineString' | 'Polygon' = 'LineString';
    let geometryCoordinates: unknown = coordinates;
    if (typeof tags.building === 'string' || tags.building === 'yes') {
      category = 'buildings';
      if (!isClosedWay(coordinates)) continue;
      geometryType = 'Polygon';
      geometryCoordinates = [coordinates];
    } else if (typeof tags.highway === 'string') {
      category = 'roads';
    } else if (typeof tags.railway === 'string') {
      category = 'transport';
    } else if ('waterway' in tags || 'natural' in tags || 'leisure' in tags || 'landuse' in tags) {
      category = 'natural';
      if (isClosedWay(coordinates)) {
        geometryType = 'Polygon';
        geometryCoordinates = [coordinates];
      }
    }
    if (!category) continue;
    features.push({
      id: `osm-way-${osmId}`,
      osmId,
      osmType,
      category,
      name: typeof tags.name === 'string' ? tags.name : null,
      tags,
      geometry: { type: geometryType, coordinates: geometryCoordinates },
    });
  }

  if (features.length === 0) {
    throw new NearbyOsmChunkError('No usable OpenStreetMap buildings, roads or places were found in this sector.', 404);
  }

  const city = String(input.city || 'Local district').trim().replace(/[<>\u0000-\u001f]/g, '').slice(0, 60) || 'Local district';
  const latKey = Math.round(lat * 1000);
  const lonKey = Math.round(lon * 1000);
  const chunkId = `live-${regionId}-${latKey}-${lonKey}`;
  const bounds = { south, west, north, east };
  const converted = convertFeaturesToWorldChunk({
    chunkId,
    regionId,
    city,
    district: 'Live OpenStreetMap sector',
    displayName: `${city} · Live OSM`,
    bounds,
    features,
    source: 'OpenStreetMap Overpass API',
    datasetVersion: `live-overpass-${new Date().toISOString().slice(0, 10)}`,
    osmTimestamp: new Date().toISOString(),
    enforceBoundsOwnership: true,
  });

  // Elevation is an optional second data source; a DEM outage must not block
  // the real OSM streets and buildings from loading.
  const terrain = await fetchTerrainElevationGrid(bounds, converted.chunk.origin, fetcher);
  if (terrain) converted.chunk.terrain = terrain;

  const validation = validateWorldChunkData(converted.chunk);
  if (!validation.valid) {
    throw new NearbyOsmChunkError(`Live OSM sector failed validation: ${validation.errors.slice(0, 3).join('; ')}`, 422);
  }
  if (converted.chunk.counts.buildings + converted.chunk.counts.roads === 0) {
    throw new NearbyOsmChunkError('The selected sector has no playable building or road geometry.', 404);
  }
  return converted.chunk;
}
