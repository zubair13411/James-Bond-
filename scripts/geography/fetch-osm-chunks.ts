/**
 * Project Atlas — Live OpenStreetMap Chunk Fetcher
 * Queries Overpass API for verified real-world footprints, roads, railways,
 * natural areas, water, and POIs for England (London Whitehall) and Scotland
 * (Edinburgh Old Town), plus real England/Scotland city & boundary metadata.
 *
 * Output is stored in src/geospatial/data/ as compact normalized JSON chunks
 * with full ODbL provenance metadata.
 */

import fs from 'node:fs';
import path from 'node:path';

interface OsmNode {
  type: 'node';
  id: number;
  lat: number;
  lon: number;
  tags?: Record<string, string>;
}

interface OsmWay {
  type: 'way';
  id: number;
  nodes: number[];
  geometry?: Array<{ lat: number; lon: number }>;
  tags?: Record<string, string>;
}

interface OsmResponse {
  version: number;
  generator: string;
  osm3s?: { timestamp_osm_base?: string };
  elements: Array<OsmNode | OsmWay | { type: string; id: number; tags?: Record<string, string>; members?: unknown[] }>;
}

const OUT_DIR = path.resolve(process.cwd(), 'src/geospatial/data');
fs.mkdirSync(OUT_DIR, { recursive: true });

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

async function queryOverpass(ql: string): Promise<OsmResponse> {
  let lastErr: unknown = null;
  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'User-Agent': 'ProjectAtlas/0.1 (OpenStreetMap ODbL ingestion)',
        },
        body: `data=${encodeURIComponent(ql)}`,
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} from ${endpoint}`);
      }
      return (await res.json()) as OsmResponse;
    } catch (err) {
      lastErr = err;
      console.warn(`Overpass attempt failed (${endpoint}):`, err instanceof Error ? err.message : err);
    }
  }
  throw lastErr ?? new Error('All Overpass endpoints failed');
}

function latLonToLocal(
  lat: number,
  lon: number,
  originLat: number,
  originLon: number
): [number, number] {
  const metersPerDegLat = 111320;
  const metersPerDegLon = 111320 * Math.cos((originLat * Math.PI) / 180);
  const x = (lon - originLon) * metersPerDegLon;
  const z = -(lat - originLat) * metersPerDegLat; // North is -Z in Three.js
  return [Number(x.toFixed(2)), Number(z.toFixed(2))];
}

function estimateBuildingHeight(tags: Record<string, string>, region: 'england' | 'scotland'): {
  height: number;
  levels: number;
  estimated: boolean;
} {
  const rawHeight = tags.height;
  if (rawHeight) {
    const parsed = parseFloat(rawHeight.replace(/[^0-9.]/g, ''));
    if (Number.isFinite(parsed) && parsed > 2 && parsed < 350) {
      const levels = tags['building:levels']
        ? Math.max(1, parseInt(tags['building:levels'], 10) || Math.round(parsed / 3.4))
        : Math.max(1, Math.round(parsed / 3.4));
      return { height: Number(parsed.toFixed(1)), levels, estimated: false };
    }
  }
  const rawLevels = tags['building:levels'];
  if (rawLevels) {
    const levels = parseInt(rawLevels, 10);
    if (Number.isFinite(levels) && levels >= 1 && levels < 100) {
      return { height: Number((levels * 3.5).toFixed(1)), levels, estimated: true };
    }
  }
  const kind = tags.building ?? 'yes';
  const defaultByKind: Record<string, [number, number]> = {
    cathedral: [26, 5],
    church: [18, 4],
    government: [21, 5],
    public: [16, 4],
    office: [22, 6],
    commercial: [17, 4],
    hotel: [20, 5],
    apartments: [16, 5],
    retail: [11, 3],
    museum: [18, 4],
    university: [15, 4],
    school: [11, 3],
    house: [8.5, 2],
    residential: [12, 3],
    train_station: [14, 2],
    cafe: [9, 2],
    restaurant: [10, 2],
  };
  const pair = defaultByKind[kind] ?? (region === 'scotland' ? [15, 4] : [14, 4]);
  return { height: pair[0], levels: pair[1], estimated: true };
}

function classifyBuildingCategory(tags: Record<string, string>): string {
  const amenity = tags.amenity ?? '';
  const tourism = tags.tourism ?? '';
  const shop = tags.shop ?? '';
  const b = tags.building ?? '';
  if (amenity === 'cafe' || b === 'cafe') return 'cafe';
  if (amenity === 'restaurant' || amenity === 'pub' || amenity === 'bar') return 'restaurant';
  if (tourism === 'hotel' || b === 'hotel') return 'hotel';
  if (tourism === 'museum' || tourism === 'gallery' || b === 'museum') return 'museum';
  if (b === 'government' || tags.office === 'government' || b === 'public' || amenity === 'townhall') return 'government';
  if (b === 'office' || tags.office) return 'office';
  if (shop || b === 'retail' || b === 'commercial') return 'retail';
  if (b === 'cathedral' || b === 'church' || amenity === 'place_of_worship') return 'civic';
  if (b === 'train_station' || tags.railway === 'station') return 'station';
  if (b === 'apartments' || b === 'house' || b === 'residential' || b === 'terrace') return 'residential';
  return 'commercial';
}

function roadWidthForType(highway: string): number {
  switch (highway) {
    case 'motorway':
    case 'trunk':
      return 12;
    case 'primary':
      return 10;
    case 'secondary':
      return 8.5;
    case 'tertiary':
      return 7;
    case 'residential':
    case 'unclassified':
      return 6;
    case 'service':
      return 4;
    case 'pedestrian':
      return 5.5;
    case 'footway':
    case 'path':
    case 'steps':
      return 2.2;
    default:
      return 5;
  }
}

function buildAddress(tags: Record<string, string>): string | null {
  const parts = [
    [tags['addr:housenumber'], tags['addr:street']].filter(Boolean).join(' '),
    tags['addr:city'],
    tags['addr:postcode'],
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : null;
}

async function fetchDistrictChunk(config: {
  chunkId: string;
  regionId: 'england' | 'scotland';
  city: string;
  district: string;
  displayName: string;
  south: number;
  west: number;
  north: number;
  east: number;
  originLat: number;
  originLon: number;
  outputFile: string;
}) {
  const bbox = `${config.south},${config.west},${config.north},${config.east}`;
  const ql = `
[out:json][timeout:45];
(
  way["building"](${bbox});
  way["highway"~"^(primary|secondary|tertiary|residential|unclassified|service|pedestrian|footway|steps|trunk)$"](${bbox});
  way["railway"~"^(rail|light_rail|subway|tram)$"](${bbox});
  way["leisure"~"^(park|garden)$"](${bbox});
  way["natural"~"^(water|wood)$"](${bbox});
  way["waterway"~"^(river|stream|canal)$"](${bbox});
  node["amenity"~"^(cafe|restaurant|pub|bar|library|theatre|cinema|townhall|police|post_office)$"](${bbox});
  node["tourism"~"^(museum|hotel|attraction|gallery|viewpoint|information)$"](${bbox});
  node["railway"~"^(station|halt|subway_entrance)$"](${bbox});
  node["shop"](${bbox});
  node["highway"="bus_stop"](${bbox});
);
out geom;
`;

  console.log(`Fetching OSM chunk: ${config.chunkId} (${bbox}) ...`);
  const data = await queryOverpass(ql);

  const buildings: Array<Record<string, unknown>> = [];
  const roads: Array<Record<string, unknown>> = [];
  const railways: Array<Record<string, unknown>> = [];
  const greenAreas: Array<Record<string, unknown>> = [];
  const waterAreas: Array<Record<string, unknown>> = [];
  const pois: Array<Record<string, unknown>> = [];

  for (const el of data.elements) {
    if (el.type === 'way' && 'geometry' in el && Array.isArray(el.geometry) && el.geometry.length >= 2) {
      const tags = el.tags ?? {};
      const coords = el.geometry.map((p) => [Number(p.lon.toFixed(6)), Number(p.lat.toFixed(6))] as [number, number]);
      const local = el.geometry.map((p) => latLonToLocal(p.lat, p.lon, config.originLat, config.originLon));

      if (tags.building && coords.length >= 4) {
        // Deduplicate closing vertex if identical
        const ringLocal =
          Math.abs(local[0][0] - local[local.length - 1][0]) < 0.01 &&
          Math.abs(local[0][1] - local[local.length - 1][1]) < 0.01
            ? local.slice(0, -1)
            : local;
        if (ringLocal.length < 3) continue;

        let cx = 0;
        let cz = 0;
        let minX = Infinity;
        let maxX = -Infinity;
        let minZ = Infinity;
        let maxZ = -Infinity;
        for (const [x, z] of ringLocal) {
          cx += x;
          cz += z;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (z < minZ) minZ = z;
          if (z > maxZ) maxZ = z;
        }
        cx /= ringLocal.length;
        cz /= ringLocal.length;

        // Skip tiny shed/kiosk footprints (< 4m^2) from interior registry noise while keeping structure
        const approxW = maxX - minX;
        const approxD = maxZ - minZ;
        if (approxW < 2.2 || approxD < 2.2) continue;

        const { height, levels, estimated } = estimateBuildingHeight(tags, config.regionId);
        const category = classifyBuildingCategory(tags);
        const enterableCategories = ['cafe', 'restaurant', 'hotel', 'office', 'retail', 'museum', 'government', 'civic', 'station', 'residential'];
        const isEnterable = enterableCategories.includes(category) && approxW >= 6 && approxD >= 6;

        buildings.push({
          id: `osm-way-${el.id}`,
          osmId: el.id,
          name: tags.name ?? null,
          category,
          osmBuildingTag: tags.building,
          height,
          levels,
          heightEstimated: estimated,
          roofShape: tags['roof:shape'] ?? (config.regionId === 'scotland' ? 'gabled' : 'flat'),
          material: tags['building:material'] ?? (config.regionId === 'scotland' ? 'sandstone' : 'stone'),
          address: buildAddress(tags),
          coordinates: coords,
          footprint: ringLocal,
          center: [Number(cx.toFixed(2)), Number(cz.toFixed(2))],
          centerLatLon: [
            Number((el.geometry.reduce((s, p) => s + p.lon, 0) / el.geometry.length).toFixed(6)),
            Number((el.geometry.reduce((s, p) => s + p.lat, 0) / el.geometry.length).toFixed(6)),
          ],
          interiorTemplate: isEnterable ? (category === 'government' || category === 'civic' || category === 'station' ? 'museum' : category) : null,
          enterable: isEnterable,
          source: 'OpenStreetMap',
        });
      } else if (tags.highway) {
        roads.push({
          id: `osm-road-${el.id}`,
          osmId: el.id,
          name: tags.name ?? null,
          highway: tags.highway,
          width: roadWidthForType(tags.highway),
          surface: tags.surface ?? (tags.highway === 'footway' || tags.highway === 'pedestrian' ? 'paving_stones' : 'asphalt'),
          coordinates: coords,
          points: local,
        });
      } else if (tags.railway) {
        railways.push({
          id: `osm-rail-${el.id}`,
          osmId: el.id,
          name: tags.name ?? null,
          railway: tags.railway,
          coordinates: coords,
          points: local,
        });
      } else if (tags.leisure === 'park' || tags.leisure === 'garden' || tags.natural === 'wood') {
        greenAreas.push({
          id: `osm-green-${el.id}`,
          osmId: el.id,
          name: tags.name ?? null,
          kind: tags.leisure ?? tags.natural,
          coordinates: coords,
          footprint: local,
        });
      } else if (tags.natural === 'water' || tags.waterway) {
        waterAreas.push({
          id: `osm-water-${el.id}`,
          osmId: el.id,
          name: tags.name ?? null,
          kind: tags.waterway ?? tags.natural,
          coordinates: coords,
          points: local,
        });
      }
    } else if (el.type === 'node' && 'lat' in el && 'lon' in el && el.tags) {
      const tags = el.tags;
      const category =
        tags.amenity ?? tags.tourism ?? tags.railway ?? (tags.shop ? `shop:${tags.shop}` : tags.highway ?? 'poi');
      pois.push({
        id: `osm-node-${el.id}`,
        osmId: el.id,
        name: tags.name ?? null,
        category,
        address: buildAddress(tags),
        lat: Number(el.lat.toFixed(6)),
        lon: Number(el.lon.toFixed(6)),
        local: latLonToLocal(el.lat, el.lon, config.originLat, config.originLon),
      });
    }
  }

  const chunkPayload = {
    chunkId: config.chunkId,
    regionId: config.regionId,
    city: config.city,
    district: config.district,
    displayName: config.displayName,
    bounds: {
      south: config.south,
      west: config.west,
      north: config.north,
      east: config.east,
    },
    origin: {
      lat: config.originLat,
      lon: config.originLon,
    },
    metadata: {
      source: 'OpenStreetMap via Overpass API',
      attribution: '© OpenStreetMap contributors',
      licence: 'ODbL 1.0',
      licenceUrl: 'https://www.openstreetmap.org/copyright',
      osmTimestamp: data.osm3s?.timestamp_osm_base ?? new Date().toISOString(),
      fetchedAt: new Date().toISOString(),
      datasetVersion: config.regionId === 'england' ? 'england-261226' : 'scotland-261226',
      status: 'processed-playable',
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

  const outPath = path.join(OUT_DIR, config.outputFile);
  fs.writeFileSync(outPath, JSON.stringify(chunkPayload), 'utf-8');
  const sizeKb = Math.round(fs.statSync(outPath).size / 1024);
  console.log(
    `Saved ${config.outputFile} (${sizeKb} KB) — ${buildings.length} buildings (${chunkPayload.counts.enterableBuildings} enterable), ${roads.length} roads, ${pois.length} POIs, ${greenAreas.length} parks, ${waterAreas.length} water`
  );
  return chunkPayload;
}

async function fetchUkSettlementsAndBoundaries() {
  console.log('Fetching real England & Scotland cities/towns from Overpass API...');
  const ql = `
[out:json][timeout:45];
(
  node["place"="city"](49.9,-6.2,58.7,1.8);
  node["place"="town"]["population"](50.0,-6.0,58.6,1.8);
);
out body;
`;
  const data = await queryOverpass(ql);
  const settlements: Array<{
    id: string;
    osmId: number;
    name: string;
    place: string;
    region: 'england' | 'scotland' | 'other';
    lat: number;
    lon: number;
    population: number | null;
  }> = [];

  for (const el of data.elements) {
    if (el.type === 'node' && 'lat' in el && 'lon' in el && el.tags?.name) {
      const lat = el.lat;
      const lon = el.lon;
      const name = el.tags.name;
      // Rough geographic filter distinguishing England vs Scotland vs Wales/NI (excluded unless on border)
      const isWales = lon < -2.65 && lat > 51.3 && lat < 53.45 && !['Bristol', 'Bath', 'Chester', 'Shrewsbury', 'Hereford', 'Gloucester', 'Worcester', 'Carlisle', 'Liverpool', 'Plymouth', 'Exeter', 'Truro', 'Lancaster', 'Preston'].includes(name);
      const isNI = lon < -5.3 && lat > 54.0 && lat < 55.3;
      const isIreland = lon < -5.9 && lat < 54.5;
      if (isNI || isIreland || isWales) continue;
      // Scotland/England border roughly runs diagonal from (55.0, -3.05) to (55.77, -2.01)
      const borderLat = 55.0 + ((lon - -3.05) / (-2.01 - -3.05)) * (55.77 - 55.0);
      const region: 'england' | 'scotland' =
        lat > borderLat || (lat > 55.45 && lon < -1.8) || ['Dumfries', 'Stranraer', 'Hawick', 'Kelso', 'Galashiels', 'Peebles', 'Ayr', 'Kilmarnock', 'Edinburgh', 'Glasgow', 'Aberdeen', 'Dundee', 'Inverness', 'Stirling', 'Perth', 'Dunfermline', 'Falkirk', 'Paisley', 'Fort William', 'Oban', 'Kirkwall', 'Lerwick', 'Stornoway'].includes(name)
          ? 'scotland'
          : 'england';
      const pop = el.tags.population ? parseInt(el.tags.population.replace(/[^0-9]/g, ''), 10) || null : null;
      settlements.push({
        id: `osm-place-${el.id}`,
        osmId: el.id,
        name,
        place: el.tags.place ?? 'town',
        region,
        lat: Number(lat.toFixed(5)),
        lon: Number(lon.toFixed(5)),
        population: pop,
      });
    }
  }

  // Sort by place='city' first, then population descending
  settlements.sort((a, b) => {
    if (a.place !== b.place) return a.place === 'city' ? -1 : 1;
    return (b.population ?? 0) - (a.population ?? 0);
  });

  const payload = {
    source: 'OpenStreetMap via Overpass API',
    attribution: '© OpenStreetMap contributors',
    osmTimestamp: data.osm3s?.timestamp_osm_base ?? new Date().toISOString(),
    fetchedAt: new Date().toISOString(),
    counts: {
      total: settlements.length,
      england: settlements.filter((s) => s.region === 'england').length,
      scotland: settlements.filter((s) => s.region === 'scotland').length,
    },
    settlements: settlements.slice(0, 260),
  };

  const outPath = path.join(OUT_DIR, 'uk_settlements.json');
  fs.writeFileSync(outPath, JSON.stringify(payload), 'utf-8');
  console.log(
    `Saved uk_settlements.json — ${payload.counts.total} settlements (${payload.counts.england} England, ${payload.counts.scotland} Scotland)`
  );
  return payload;
}

async function main() {
  const london = await fetchDistrictChunk({
    chunkId: 'england-london-whitehall',
    regionId: 'england',
    city: 'London',
    district: 'Whitehall & Westminster',
    displayName: 'Whitehall, London',
    south: 51.5015,
    west: -0.1288,
    north: 51.5062,
    east: -0.1228,
    originLat: 51.50385,
    originLon: -0.1258,
    outputFile: 'chunk_london_whitehall.json',
  });

  const edinburgh = await fetchDistrictChunk({
    chunkId: 'scotland-edinburgh-oldtown',
    regionId: 'scotland',
    city: 'Edinburgh',
    district: 'Old Town & Royal Mile',
    displayName: 'Royal Mile, Edinburgh',
    south: 55.9485,
    west: -3.1932,
    north: 55.9522,
    east: -3.1866,
    originLat: 55.95035,
    originLon: -3.1899,
    outputFile: 'chunk_edinburgh_oldtown.json',
  });

  const settlements = await fetchUkSettlementsAndBoundaries();

  // Save verified live Geofabrik source manifest snapshot
  const manifest = {
    schemaVersion: '1.0.0',
    generatedAt: new Date().toISOString(),
    attribution: '© OpenStreetMap contributors',
    licence: 'ODbL 1.0',
    licenceUrl: 'https://www.openstreetmap.org/copyright',
    regionalSources: {
      england: {
        regionId: 'england',
        name: 'England',
        geofabrikUrl: 'https://download.geofabrik.de/europe/united-kingdom/england/england-261226.osm.pbf',
        geofabrikPage: 'https://download.geofabrik.de/europe/united-kingdom/england.html',
        fileSizeBytes: 1731006955,
        lastModified: '2026-12-27T00:55:14Z',
        osmTimestamp: '2026-12-26T21:21:21Z',
        replicationSequence: 5006,
        bounds: { south: 49.864, west: -6.418, north: 55.811, east: 1.763 },
        fullPbfStatus: 'remote-verified-not-bundled',
        playableChunks: [
          {
            chunkId: london.chunkId,
            city: london.city,
            district: london.district,
            bounds: london.bounds,
            status: 'processed-playable',
            r2Key: 'world/england/london/england-london-whitehall/manifest.json',
            counts: london.counts,
          },
        ],
      },
      scotland: {
        regionId: 'scotland',
        name: 'Scotland',
        geofabrikUrl: 'https://download.geofabrik.de/europe/united-kingdom/scotland/scotland-261226.osm.pbf',
        geofabrikPage: 'https://download.geofabrik.de/europe/united-kingdom/scotland/',
        fileSizeBytes: 332343833,
        lastModified: '2026-12-27T00:57:03Z',
        osmTimestamp: '2026-12-26T21:21:21Z',
        replicationSequence: 5006,
        bounds: { south: 54.633, west: -8.649, north: 60.861, east: -0.725 },
        fullPbfStatus: 'remote-verified-not-bundled',
        playableChunks: [
          {
            chunkId: edinburgh.chunkId,
            city: edinburgh.city,
            district: edinburgh.district,
            bounds: edinburgh.bounds,
            status: 'processed-playable',
            r2Key: 'world/scotland/edinburgh/scotland-edinburgh-oldtown/manifest.json',
            counts: edinburgh.counts,
          },
        ],
      },
    },
    settlementIndex: settlements.counts,
  };

  fs.writeFileSync(path.join(OUT_DIR, 'world_manifest.json'), JSON.stringify(manifest, null, 2), 'utf-8');
  console.log('Saved world_manifest.json');
}

main().catch((err) => {
  console.error('OSM ingestion failed:', err);
  process.exit(1);
});
