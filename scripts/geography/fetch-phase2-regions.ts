/**
 * Project Atlas Phase 02 — Additional Real OSM Test Region Fetcher
 *
 * Keeps Whitehall (London) and Old Town (Edinburgh) untouched as regression samples.
 * Fetches 6 distinct real-world test districts via Overpass API:
 *   3. england-manchester-civic      (dense English urban district outside London)
 *   4. scotland-glasgow-george       (Scottish urban district outside Edinburgh)
 *   5. england-cotswolds-bourton     (rural English village + river Windrush)
 *   6. scotland-inverness-river      (Scottish Highland edge + river Ness)
 *   7. england-london-trafalgar      (directly adjacent north of Whitehall for chunk-boundary streaming!)
 *   8. england-york-ouse             (historic English town with river Ouse & bridges)
 *
 * Does NOT substitute for the full 1.61 GB England / 317 MB Scotland PBF datasets.
 */

import fs from 'node:fs';
import path from 'node:path';

const OUT_DIR = path.resolve(process.cwd(), 'src/geospatial/data');
fs.mkdirSync(OUT_DIR, { recursive: true });

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

interface RegionTarget {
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
  testCategory: string;
}

const TARGETS: RegionTarget[] = [
  {
    chunkId: 'england-london-trafalgar',
    regionId: 'england',
    city: 'London',
    district: 'Trafalgar Square & Charing Cross',
    displayName: 'Trafalgar Square, London',
    south: 51.5060, // Deliberately overlaps Whitehall north edge (51.5062) by 0.0002 deg to test deduplication
    west: -0.1292,
    north: 51.5094,
    east: -0.1232,
    originLat: 51.5077,
    originLon: -0.1262,
    outputFile: 'chunk_london_trafalgar.json',
    testCategory: 'chunk-boundary-adjacent',
  },
  {
    chunkId: 'england-manchester-civic',
    regionId: 'england',
    city: 'Manchester',
    district: 'St Peter’s Square & Albert Square',
    displayName: 'Civic Centre, Manchester',
    south: 53.4772,
    west: -2.2478,
    north: 53.4806,
    east: -2.2412,
    originLat: 53.4789,
    originLon: -2.2445,
    outputFile: 'chunk_manchester_civic.json',
    testCategory: 'english-urban-non-london',
  },
  {
    chunkId: 'scotland-glasgow-george',
    regionId: 'scotland',
    city: 'Glasgow',
    district: 'George Square & Merchant City',
    displayName: 'George Square, Glasgow',
    south: 55.8594,
    west: -4.2535,
    north: 55.8628,
    east: -4.2468,
    originLat: 55.8611,
    originLon: -4.25015,
    outputFile: 'chunk_glasgow_george.json',
    testCategory: 'scottish-urban-non-edinburgh',
  },
  {
    chunkId: 'england-cotswolds-bourton',
    regionId: 'england',
    city: 'Bourton-on-the-Water',
    district: 'High Street & River Windrush',
    displayName: 'Bourton-on-the-Water, Cotswolds',
    south: 51.8828,
    west: -1.7622,
    north: 51.8866,
    east: -1.7548,
    originLat: 51.8847,
    originLon: -1.7585,
    outputFile: 'chunk_cotswolds_bourton.json',
    testCategory: 'rural-england-river',
  },
  {
    chunkId: 'scotland-inverness-river',
    regionId: 'scotland',
    city: 'Inverness',
    district: 'River Ness & High Street',
    displayName: 'River Ness, Inverness',
    south: 57.4760,
    west: -4.2305,
    north: 57.4796,
    east: -4.2225,
    originLat: 57.4778,
    originLon: -4.2265,
    outputFile: 'chunk_inverness_river.json',
    testCategory: 'scottish-highlands-river',
  },
  {
    chunkId: 'england-york-ouse',
    regionId: 'england',
    city: 'York',
    district: 'Ouse Bridge & Riverfront',
    displayName: 'Ouse Riverfront, York',
    south: 53.9566,
    west: -1.0870,
    north: 53.9602,
    east: -1.0802,
    originLat: 53.9584,
    originLon: -1.0836,
    outputFile: 'chunk_york_ouse.json',
    testCategory: 'river-water-feature',
  },
];

async function queryOverpass(ql: string): Promise<{ osm3s?: { timestamp_osm_base?: string }; elements: Array<Record<string, unknown>> }> {
  let lastErr: unknown = null;
  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'User-Agent': 'ProjectAtlas/0.2 (Phase 02 OpenStreetMap ODbL)',
        },
        body: `data=${encodeURIComponent(ql)}`,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} from ${endpoint}`);
      return (await res.json()) as { osm3s?: { timestamp_osm_base?: string }; elements: Array<Record<string, unknown>> };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr ?? new Error('All Overpass endpoints failed');
}

function latLonToLocal(lat: number, lon: number, originLat: number, originLon: number): [number, number] {
  const mLat = 111320;
  const mLon = 111320 * Math.cos((originLat * Math.PI) / 180);
  return [Number(((lon - originLon) * mLon).toFixed(2)), Number((-(lat - originLat) * mLat).toFixed(2))];
}

function classifyBuildingCategory(tags: Record<string, string>): string {
  const amenity = tags.amenity ?? '';
  const tourism = tags.tourism ?? '';
  const b = tags.building ?? '';
  if (amenity === 'cafe' || b === 'cafe') return 'cafe';
  if (amenity === 'restaurant' || amenity === 'pub' || amenity === 'bar') return 'restaurant';
  if (tourism === 'hotel' || b === 'hotel') return 'hotel';
  if (tourism === 'museum' || tourism === 'gallery' || b === 'museum') return 'museum';
  if (b === 'government' || tags.office === 'government' || b === 'public' || amenity === 'townhall') return 'government';
  if (b === 'office' || tags.office) return 'office';
  if (tags.shop || b === 'retail' || b === 'commercial') return 'retail';
  if (b === 'cathedral' || b === 'church' || amenity === 'place_of_worship') return 'civic';
  if (b === 'train_station' || tags.railway === 'station') return 'station';
  if (b === 'apartments' || b === 'house' || b === 'residential' || b === 'terrace') return 'residential';
  return 'commercial';
}

function estimateHeight(tags: Record<string, string>, region: 'england' | 'scotland') {
  if (tags.height) {
    const parsed = parseFloat(tags.height.replace(/[^0-9.]/g, ''));
    if (Number.isFinite(parsed) && parsed > 2 && parsed < 350) {
      const levels = tags['building:levels'] ? Math.max(1, parseInt(tags['building:levels'], 10) || Math.round(parsed / 3.4)) : Math.max(1, Math.round(parsed / 3.4));
      return { height: Number(parsed.toFixed(1)), levels, estimated: false };
    }
  }
  if (tags['building:levels']) {
    const levels = parseInt(tags['building:levels'], 10);
    if (Number.isFinite(levels) && levels >= 1 && levels < 100) {
      return { height: Number((levels * 3.5).toFixed(1)), levels, estimated: true };
    }
  }
  const kind = tags.building ?? 'yes';
  if (kind === 'cathedral') return { height: 26, levels: 5, estimated: true };
  if (kind === 'house' || kind === 'detached' || kind === 'terrace') return { height: 8.5, levels: 2, estimated: true };
  if (kind === 'office' || kind === 'government') return { height: 19, levels: 5, estimated: true };
  return { height: region === 'scotland' ? 14 : 12.5, levels: 3, estimated: true };
}

function roadWidthForType(h: string): number {
  if (h === 'motorway' || h === 'trunk') return 12;
  if (h === 'primary') return 10;
  if (h === 'secondary') return 8.5;
  if (h === 'tertiary') return 7;
  if (h === 'residential' || h === 'unclassified') return 6;
  if (h === 'pedestrian') return 5.5;
  if (h === 'service') return 4;
  return 2.2;
}

async function fetchOne(target: RegionTarget) {
  const bbox = `${target.south},${target.west},${target.north},${target.east}`;
  const ql = `
[out:json][timeout:45];
(
  way["building"](${bbox});
  way["highway"~"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|service|pedestrian|footway|cycleway|path|steps)$"](${bbox});
  way["railway"~"^(rail|light_rail|subway|tram)$"](${bbox});
  way["leisure"~"^(park|garden)$"](${bbox});
  way["natural"~"^(water|wood|wetland|beach)$"](${bbox});
  way["waterway"~"^(river|stream|canal)$"](${bbox});
  node["amenity"~"^(cafe|restaurant|pub|bar|library|theatre|cinema|townhall|police|post_office)$"](${bbox});
  node["tourism"~"^(museum|hotel|attraction|gallery|viewpoint|information)$"](${bbox});
  node["railway"~"^(station|halt|subway_entrance)$"](${bbox});
  node["shop"](${bbox});
);
out geom;
`;
  console.log(`Fetching ${target.chunkId} (${target.testCategory})...`);
  const data = await queryOverpass(ql);

  const buildings: Array<Record<string, unknown>> = [];
  const roads: Array<Record<string, unknown>> = [];
  const railways: Array<Record<string, unknown>> = [];
  const greenAreas: Array<Record<string, unknown>> = [];
  const waterAreas: Array<Record<string, unknown>> = [];
  const pois: Array<Record<string, unknown>> = [];

  for (const raw of data.elements) {
    const elType = raw.type as string;
    const id = raw.id as number;
    const tags = (raw.tags ?? {}) as Record<string, string>;

    if (elType === 'way' && Array.isArray(raw.geometry) && raw.geometry.length >= 2) {
      const geom = raw.geometry as Array<{ lat: number; lon: number }>;
      const coords = geom.map((p) => [Number(p.lon.toFixed(6)), Number(p.lat.toFixed(6))] as [number, number]);
      const local = geom.map((p) => latLonToLocal(p.lat, p.lon, target.originLat, target.originLon));

      if (tags.building && coords.length >= 4) {
        const ring =
          Math.abs(local[0][0] - local[local.length - 1][0]) < 0.01 &&
          Math.abs(local[0][1] - local[local.length - 1][1]) < 0.01
            ? local.slice(0, -1)
            : local;
        if (ring.length < 3) continue;
        let cx = 0, cz = 0, minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
        for (const [x, z] of ring) {
          cx += x; cz += z;
          if (x < minX) minX = x; if (x > maxX) maxX = x;
          if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
        }
        cx /= ring.length; cz /= ring.length;
        const approxW = maxX - minX; const approxD = maxZ - minZ;
        if (approxW < 2.2 || approxD < 2.2) continue;
        const { height, levels, estimated } = estimateHeight(tags, target.regionId);
        const category = classifyBuildingCategory(tags);
        const enterableCats = ['cafe', 'restaurant', 'hotel', 'office', 'retail', 'museum', 'government', 'civic', 'station', 'residential'];
        const enterable = enterableCats.includes(category) && approxW >= 6 && approxD >= 6;
        buildings.push({
          id: `osm-way-${id}`,
          osmId: id,
          name: tags.name ?? null,
          category,
          osmBuildingTag: tags.building,
          height,
          levels,
          heightEstimated: estimated,
          roofShape: tags['roof:shape'] ?? (target.regionId === 'scotland' ? 'gabled' : 'flat'),
          material: tags['building:material'] ?? (target.regionId === 'scotland' ? 'sandstone' : 'stone'),
          address: [tags['addr:housenumber'], tags['addr:street'], tags['addr:city'], tags['addr:postcode']].filter(Boolean).join(', ') || null,
          coordinates: coords,
          footprint: ring,
          center: [Number(cx.toFixed(2)), Number(cz.toFixed(2))],
          centerLatLon: [
            Number((geom.reduce((s, p) => s + p.lon, 0) / geom.length).toFixed(6)),
            Number((geom.reduce((s, p) => s + p.lat, 0) / geom.length).toFixed(6)),
          ],
          interiorTemplate: enterable ? (category === 'government' || category === 'civic' || category === 'station' ? 'museum' : category) : null,
          enterable,
          source: 'OpenStreetMap',
        });
      } else if (tags.highway) {
        roads.push({
          id: `osm-road-${id}`,
          osmId: id,
          name: tags.name ?? null,
          highway: tags.highway,
          width: roadWidthForType(tags.highway),
          surface: tags.surface ?? (tags.highway === 'footway' || tags.highway === 'pedestrian' ? 'paving_stones' : 'asphalt'),
          coordinates: coords,
          points: local,
        });
      } else if (tags.railway) {
        railways.push({
          id: `osm-rail-${id}`,
          osmId: id,
          name: tags.name ?? null,
          railway: tags.railway,
          coordinates: coords,
          points: local,
        });
      } else if (tags.leisure === 'park' || tags.leisure === 'garden' || tags.natural === 'wood') {
        greenAreas.push({
          id: `osm-green-${id}`,
          osmId: id,
          name: tags.name ?? null,
          kind: tags.leisure ?? tags.natural,
          coordinates: coords,
          footprint: local,
        });
      } else if (tags.natural === 'water' || tags.waterway) {
        waterAreas.push({
          id: `osm-water-${id}`,
          osmId: id,
          name: tags.name ?? null,
          kind: tags.waterway ?? tags.natural,
          coordinates: coords,
          points: local,
        });
      }
    } else if (elType === 'node' && typeof raw.lat === 'number' && typeof raw.lon === 'number') {
      const category = tags.amenity ?? tags.tourism ?? tags.railway ?? (tags.shop ? `shop:${tags.shop}` : 'poi');
      pois.push({
        id: `osm-node-${id}`,
        osmId: id,
        name: tags.name ?? null,
        category,
        address: [tags['addr:housenumber'], tags['addr:street'], tags['addr:postcode']].filter(Boolean).join(', ') || null,
        lat: Number((raw.lat as number).toFixed(6)),
        lon: Number((raw.lon as number).toFixed(6)),
        local: latLonToLocal(raw.lat as number, raw.lon as number, target.originLat, target.originLon),
      });
    }
  }

  const payload = {
    chunkId: target.chunkId,
    regionId: target.regionId,
    city: target.city,
    district: target.district,
    displayName: target.displayName,
    testCategory: target.testCategory,
    bounds: { south: target.south, west: target.west, north: target.north, east: target.east },
    origin: { lat: target.originLat, lon: target.originLon },
    metadata: {
      source: 'OpenStreetMap via Overpass API',
      attribution: '© OpenStreetMap contributors',
      licence: 'ODbL 1.0',
      licenceUrl: 'https://www.openstreetmap.org/copyright',
      osmTimestamp: data.osm3s?.timestamp_osm_base ?? new Date().toISOString(),
      fetchedAt: new Date().toISOString(),
      datasetVersion: target.regionId === 'england' ? 'england-261226' : 'scotland-261226',
      status: 'processed-playable-sample',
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

  const outPath = path.join(OUT_DIR, target.outputFile);
  fs.writeFileSync(outPath, JSON.stringify(payload), 'utf-8');
  const kb = Math.round(fs.statSync(outPath).size / 1024);
  console.log(`Saved ${target.outputFile} (${kb} KB): ${buildings.length} bldgs, ${roads.length} roads, ${waterAreas.length} water, ${pois.length} POIs`);
  return payload.counts;
}

async function main() {
  for (const t of TARGETS) {
    await fetchOne(t);
    await new Promise((r) => setTimeout(r, 900)); // polite rate limit spacing
  }
}

main().catch((err) => {
  console.error('Phase 02 region fetch failed:', err);
  process.exit(1);
});
