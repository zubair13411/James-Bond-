/**
 * Project Atlas Phase 02.1 — Streaming Canonical GeoJSONSeq -> Chunk Index & Validation Report
 *
 * Designed to process multi-gigabyte England & Scotland RFC 8142 GeoJSONSeq files
 * produced by `osmium export` using constant-memory streaming (`readline`), without
 * loading entire countries into RAM.
 *
 * Usage:
 *   npx tsx scripts/geography/build-gameplay-chunks.ts \
 *     --region england \
 *     --input /data/out/england/canonical/england-canonical.geojsonseq \
 *     --out /data/out/england \
 *     --version v1 \
 *     --pmtiles /data/out/england/pmtiles/england-v1.pmtiles \
 *     [--emit-chunks] [--emit-runtime-chunks] [--max-open-files 64]
 */

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import crypto from 'node:crypto';
import { assignChunkKey, assignOverlappingChunks, CHUNK_GRID_DEG } from './partitioner';
import { convertFeaturesToWorldChunk, type RawIngestionFeature } from '../../src/geospatial/ingestion';
import type { ChunkManifestEntry, PmtilesAssetEntry, RegionReleaseManifest } from '../../src/shared/types/worldContract';

export type FeatureCategory = 'roads' | 'buildings' | 'transport' | 'natural' | 'places' | 'settlements';

export interface ParsedGeoFeature {
  stableKey: string;
  osmId: number;
  osmType: 'node' | 'way' | 'relation';
  category: FeatureCategory;
  lat: number;
  lon: number;
  name: string | null;
  tags: Record<string, unknown>;
  geometry: { type: string; coordinates: unknown };
}

export function classifyOsmTags(tags: Record<string, unknown>): FeatureCategory | null {
  if (tags.building) return 'buildings';
  if (tags.highway) return 'roads';
  if (tags.railway) return 'transport';
  if (tags.waterway || tags.natural || tags.leisure || tags.landuse) return 'natural';
  if (tags.place) return 'settlements';
  if (tags.amenity || tags.tourism || tags.shop) return 'places';
  return null;
}

function extractRepresentativeLonLat(geometry: { type: string; coordinates: unknown }): [number, number] | null {
  const c = geometry.coordinates;
  if (!Array.isArray(c) || c.length === 0) return null;
  if (geometry.type === 'Point' && typeof c[0] === 'number' && typeof c[1] === 'number') {
    return [c[0], c[1]];
  }
  if (geometry.type === 'LineString' || geometry.type === 'MultiPoint') {
    const first = c[0];
    if (Array.isArray(first) && typeof first[0] === 'number' && typeof first[1] === 'number') {
      return [first[0], first[1]];
    }
  }
  if (geometry.type === 'Polygon') {
    const ring = c[0];
    if (!Array.isArray(ring)) return null;
    const points = ring.filter(
      (point): point is [number, number] =>
        Array.isArray(point) && typeof point[0] === 'number' && typeof point[1] === 'number'
    );
    if (points.length > 1 && points[0][0] === points[points.length - 1][0] && points[0][1] === points[points.length - 1][1]) points.pop();
    if (points.length < 3) return null;
    const sum = points.reduce<[number, number]>(
      (acc, point) => [acc[0] + point[0], acc[1] + point[1]],
      [0, 0]
    );
    // Match ingestion.ts's outer-ring centroid rule so buildings are written
    // to the same 0.01-degree cell that later accepts their ownership.
    return [sum[0] / points.length, sum[1] / points.length];
  }
  if (geometry.type === 'MultiPolygon') {
    const polygon = c[0];
    const ring = Array.isArray(polygon) ? polygon[0] : null;
    if (!Array.isArray(ring)) return null;
    const points = ring.filter(
      (point): point is [number, number] =>
        Array.isArray(point) && typeof point[0] === 'number' && typeof point[1] === 'number'
    );
    if (points.length > 1 && points[0][0] === points[points.length - 1][0] && points[0][1] === points[points.length - 1][1]) points.pop();
    if (points.length < 3) return null;
    const sum = points.reduce<[number, number]>(
      (acc, point) => [acc[0] + point[0], acc[1] + point[1]],
      [0, 0]
    );
    return [sum[0] / points.length, sum[1] / points.length];
  }
  if (geometry.type === 'MultiLineString') {
    const line = c[0];
    const first = Array.isArray(line) ? line[0] : null;
    if (Array.isArray(first) && typeof first[0] === 'number' && typeof first[1] === 'number') {
      return [first[0], first[1]];
    }
  }
  return null;
}

/**
 * Parses one line from RFC 8142 GeoJSONSeq output emitted by `osmium export`.
 * Returns null for empty lines, non-categorized features, or missing OSM IDs.
 */
export function parseGeoJsonSeqLine(rawLine: string): ParsedGeoFeature | null {
  const cleaned = rawLine.replace(/^\u001e/, '').trim();
  if (!cleaned) return null;

  let feat: Record<string, unknown>;
  try {
    feat = JSON.parse(cleaned) as Record<string, unknown>;
  } catch {
    return null;
  }

  const geometry = feat.geometry as { type?: string; coordinates?: unknown } | undefined;
  const props = (feat.properties ?? {}) as Record<string, unknown>;
  if (!geometry?.type || geometry.coordinates === undefined) return null;

  const rawId = props['@id'] ?? props.id ?? feat.id;
  const osmId = typeof rawId === 'number' ? rawId : Number(rawId);
  if (!Number.isFinite(osmId) || osmId <= 0) return null;

  const rawType = String(props['@type'] ?? props.type ?? 'way').toLowerCase();
  const osmType: ParsedGeoFeature['osmType'] =
    rawType === 'node' || rawType === 'relation' ? rawType : 'way';

  const category = classifyOsmTags(props);
  if (!category) return null;

  const lonLat = extractRepresentativeLonLat({ type: geometry.type, coordinates: geometry.coordinates });
  if (!lonLat) return null;

  return {
    stableKey: `${osmType}-${osmId}`,
    osmId,
    osmType,
    category,
    lon: lonLat[0],
    lat: lonLat[1],
    name: typeof props.name === 'string' ? props.name : null,
    tags: props,
    geometry: { type: geometry.type, coordinates: geometry.coordinates },
  };
}

function getPolygonPartChunkKeys(
  geometry: { type: string; coordinates: unknown },
  regionId: 'england' | 'scotland',
  datasetVersion: string
): ReturnType<typeof assignChunkKey>[] {
  if (geometry.type !== 'MultiPolygon' || !Array.isArray(geometry.coordinates)) return [];
  const keys = new Map<string, ReturnType<typeof assignChunkKey>>();
  for (const polygon of geometry.coordinates) {
    const ring = Array.isArray(polygon) ? polygon[0] : null;
    if (!Array.isArray(ring)) continue;
    const points = ring.filter(
      (point): point is [number, number] =>
        Array.isArray(point) && typeof point[0] === 'number' && typeof point[1] === 'number'
    );
    if (points.length > 1 && points[0][0] === points[points.length - 1][0] && points[0][1] === points[points.length - 1][1]) points.pop();
    if (points.length < 3) continue;
    const sum = points.reduce<[number, number]>(
      (acc, point) => [acc[0] + point[0], acc[1] + point[1]],
      [0, 0]
    );
    const key = assignChunkKey(
      sum[1] / points.length,
      sum[0] / points.length,
      regionId,
      datasetVersion,
      CHUNK_GRID_DEG
    );
    keys.set(key.id, key);
  }
  return [...keys.values()];
}

function getGeometryBounds(geometry: { type: string; coordinates: unknown }): {
  south: number;
  west: number;
  north: number;
  east: number;
} | null {
  const points: Array<[number, number]> = [];
  const visit = (value: unknown): void => {
    if (!Array.isArray(value)) return;
    if (value.length >= 2 && typeof value[0] === 'number' && typeof value[1] === 'number') {
      points.push([value[0], value[1]]);
      return;
    }
    for (const child of value) visit(child);
  };
  visit(geometry.coordinates);
  if (points.length === 0) return null;
  return {
    west: Math.min(...points.map(([lon]) => lon)),
    east: Math.max(...points.map(([lon]) => lon)),
    south: Math.min(...points.map(([, lat]) => lat)),
    north: Math.max(...points.map(([, lat]) => lat)),
  };
}

export interface ChunkStatsEntry {
  chunkId: string;
  regionId: 'england' | 'scotland';
  gridX: number;
  gridY: number;
  r2Prefix: string;
  roads: number;
  buildings: number;
  transport: number;
  natural: number;
  places: number;
  settlements: number;
  total: number;
}

export interface RegionValidationReport {
  regionId: 'england' | 'scotland';
  datasetVersion: string;
  generatedAt: string;
  sourceFile: string;
  counts: Record<FeatureCategory, number> & { totalProcessed: number; skippedLines: number; chunkCount: number };
  chunkGridDeg: number;
  pmtiles?: {
    path: string;
    sizeBytes: number;
    sha256: string;
    r2Key: string;
    publicApiUrl: string;
  };
  sampleChunks: ChunkStatsEntry[];
  emittedChunkFiles: number;
}

async function sha256File(filePath: string): Promise<string> {
  const hash = crypto.createHash('sha256');
  const stream = fs.createReadStream(filePath);
  for await (const chunk of stream) {
    hash.update(chunk);
  }
  return hash.digest('hex');
}

export async function processCanonicalGeoJsonSeq(opts: {
  regionId: 'england' | 'scotland';
  inputPath: string;
  outDir: string;
  datasetVersion: string;
  pmtilesPath?: string;
  emitChunks?: boolean;
  emitRuntimeChunks?: boolean;
  maxChunks?: number; // Backward-compatible alias for maxOpenFiles.
  maxOpenFiles?: number;
  coverageComplete?: boolean;
  osmTimestamp?: string;
}): Promise<RegionValidationReport> {
  const manifestsDir = path.join(opts.outDir, 'manifests');
  const chunksDir = path.join(opts.outDir, 'chunks');
  fs.mkdirSync(manifestsDir, { recursive: true });
  if (opts.emitChunks) fs.mkdirSync(chunksDir, { recursive: true });

  const counts: Record<FeatureCategory, number> = {
    roads: 0,
    buildings: 0,
    transport: 0,
    natural: 0,
    places: 0,
    settlements: 0,
  };
  let totalProcessed = 0;
  let skippedLines = 0;

  const chunkMap = new Map<string, ChunkStatsEntry>();
  // A bounded LRU of open file descriptors lets national processing emit every
  // populated chunk without retaining every feature or opening thousands of files.
  const requestedOpenFiles = opts.maxOpenFiles ?? opts.maxChunks ?? 64;
  const maxOpenFiles = Number.isFinite(requestedOpenFiles) && requestedOpenFiles > 0
    ? Math.max(1, Math.floor(requestedOpenFiles))
    : 64;
  const spoolDir = opts.emitChunks ? chunksDir : path.join(opts.outDir, '.runtime-source');
  if (opts.emitChunks || opts.emitRuntimeChunks) {
    fs.rmSync(spoolDir, { recursive: true, force: true });
    fs.mkdirSync(spoolDir, { recursive: true });
  }
  const openFiles = new Map<string, { fd: number; lastUsed: number }>();
  let fileUseClock = 0;

  const appendChunkRecord = (chunkId: string, record: RawIngestionFeature): void => {
    const line = JSON.stringify(record) + '\n';
    let handle = openFiles.get(chunkId);
    if (!handle) {
      if (openFiles.size >= maxOpenFiles) {
        let oldestKey: string | undefined;
        let oldestUse = Number.POSITIVE_INFINITY;
        for (const [key, value] of openFiles) {
          if (value.lastUsed < oldestUse) {
            oldestKey = key;
            oldestUse = value.lastUsed;
          }
        }
        if (oldestKey) {
          const oldest = openFiles.get(oldestKey);
          if (oldest) fs.closeSync(oldest.fd);
          openFiles.delete(oldestKey);
        }
      }
      const fd = fs.openSync(path.join(spoolDir, `${chunkId}.ndjson`), 'a');
      handle = { fd, lastUsed: 0 };
      openFiles.set(chunkId, handle);
    }
    handle.lastUsed = ++fileUseClock;
    fs.writeSync(handle.fd, line);
  };

  const rl = readline.createInterface({
    input: fs.createReadStream(opts.inputPath, { encoding: 'utf8' }),
    crlfDelay: Infinity,
  });

  for await (const line of rl) {
    const parsed = parseGeoJsonSeqLine(line);
    if (!parsed) {
      if (line.trim()) skippedLines++;
      continue;
    }

    counts[parsed.category]++;
    totalProcessed++;

    const ck = assignChunkKey(parsed.lat, parsed.lon, opts.regionId, opts.datasetVersion, CHUNK_GRID_DEG);
    // OSM road ways often cross several cells. Write them to every intersected
    // cell so the runtime converter can retain the local segment in each chunk.
    const roadBounds = parsed.category === 'roads' ? getGeometryBounds(parsed.geometry) : null;
    const multiPolygonKeys =
      parsed.category === 'buildings' && parsed.geometry.type === 'MultiPolygon'
        ? getPolygonPartChunkKeys(parsed.geometry, opts.regionId, opts.datasetVersion)
        : [];
    const chunkKeys = roadBounds
      ? assignOverlappingChunks(roadBounds, opts.regionId, opts.datasetVersion, CHUNK_GRID_DEG)
      : multiPolygonKeys.length > 0
        ? multiPolygonKeys
        : [ck];

    for (const chunkKey of chunkKeys) {
      let entry = chunkMap.get(chunkKey.id);
      if (!entry) {
        entry = {
          chunkId: chunkKey.id,
          regionId: opts.regionId,
          gridX: chunkKey.gridX,
          gridY: chunkKey.gridY,
          r2Prefix: chunkKey.r2Prefix,
          roads: 0,
          buildings: 0,
          transport: 0,
          natural: 0,
          places: 0,
          settlements: 0,
          total: 0,
        };
        chunkMap.set(chunkKey.id, entry);
      }
      entry[parsed.category]++;
      entry.total++;

      if (opts.emitChunks || opts.emitRuntimeChunks) {
        appendChunkRecord(chunkKey.id, {
          id: parsed.stableKey,
          osmId: parsed.osmId,
          osmType: parsed.osmType,
          category: parsed.category,
          name: parsed.name,
          tags: parsed.tags,
          geometry: parsed.geometry,
        });
      }
    }
  }

  for (const handle of openFiles.values()) fs.closeSync(handle.fd);
  openFiles.clear();

  const generatedAt = new Date().toISOString();
  let pmtilesMeta: RegionValidationReport['pmtiles'];
  if (opts.pmtilesPath && fs.existsSync(opts.pmtilesPath)) {
    const stat = fs.statSync(opts.pmtilesPath);
    const sha256 = await sha256File(opts.pmtilesPath);
    const fileName = path.basename(opts.pmtilesPath);
    const r2Key = `atlas/world/${opts.datasetVersion}/${opts.regionId}/pmtiles/${fileName}`;
    pmtilesMeta = {
      path: opts.pmtilesPath,
      sizeBytes: stat.size,
      sha256,
      r2Key,
      publicApiUrl: `/api/world/pmtiles/${opts.datasetVersion}/${opts.regionId}/pmtiles/${fileName}`,
    };
  }

  let runtimeEmittedCount = 0;
  const runtimeManifestChunks: ChunkManifestEntry[] = [];
  let runtimeFeatureTotals = { buildings: 0, enterableBuildings: 0, roads: 0, railways: 0, greenAreas: 0, waterAreas: 0, pois: 0 };
  if (opts.emitRuntimeChunks) {
    const runtimeDir = path.join(opts.outDir, 'runtime_chunks');
    fs.rmSync(runtimeDir, { recursive: true, force: true });
    fs.mkdirSync(runtimeDir, { recursive: true });
    for (const entry of chunkMap.values()) {
      const sourcePath = path.join(spoolDir, `${entry.chunkId}.ndjson`);
      if (!fs.existsSync(sourcePath)) continue;
      const features: RawIngestionFeature[] = [];
      const chunkReader = readline.createInterface({
        input: fs.createReadStream(sourcePath, { encoding: 'utf8' }),
        crlfDelay: Infinity,
      });
      for await (const line of chunkReader) {
        if (!line.trim()) continue;
        try {
          features.push(JSON.parse(line) as RawIngestionFeature);
        } catch {
          skippedLines++;
        }
      }
      if (features.length === 0) continue;

      const west = Number((entry.gridX * CHUNK_GRID_DEG).toFixed(6));
      const south = Number((entry.gridY * CHUNK_GRID_DEG).toFixed(6));
      const converted = convertFeaturesToWorldChunk({
        chunkId: `${opts.regionId}-${entry.chunkId}`,
        regionId: opts.regionId,
        city: opts.regionId === 'england' ? 'England' : 'Scotland',
        district: entry.chunkId,
        displayName: `${opts.regionId.toUpperCase()} ${entry.chunkId}`,
        bounds: {
          south,
          west,
          north: Number((south + CHUNK_GRID_DEG).toFixed(6)),
          east: Number((west + CHUNK_GRID_DEG).toFixed(6)),
        },
        features,
        source: path.basename(opts.inputPath),
        datasetVersion: opts.datasetVersion,
        osmTimestamp: opts.osmTimestamp,
        enforceBoundsOwnership: true,
      });
      const runtimeCounts = converted.chunk.counts;
      const runtimeFeatureCount = runtimeCounts.buildings + runtimeCounts.roads + runtimeCounts.railways + runtimeCounts.greenAreas + runtimeCounts.waterAreas + runtimeCounts.pois;
      if (runtimeFeatureCount > 0) {
        const fileName = `${converted.chunk.chunkId}.json`;
        const payload = JSON.stringify(converted.chunk);
        const runtimePath = path.join(runtimeDir, fileName);
        fs.writeFileSync(runtimePath, payload);
        const sha256 = crypto.createHash('sha256').update(payload).digest('hex');
        const counts = converted.chunk.counts;
        const total = counts.buildings + counts.roads + counts.railways + counts.greenAreas + counts.waterAreas + counts.pois;
        runtimeFeatureTotals.buildings += counts.buildings;
        runtimeFeatureTotals.enterableBuildings += counts.enterableBuildings;
        runtimeFeatureTotals.roads += counts.roads;
        runtimeFeatureTotals.railways += counts.railways;
        runtimeFeatureTotals.greenAreas += counts.greenAreas;
        runtimeFeatureTotals.waterAreas += counts.waterAreas;
        runtimeFeatureTotals.pois += counts.pois;
        runtimeManifestChunks.push({
          chunkId: converted.chunk.chunkId,
          regionId: opts.regionId,
          city: converted.chunk.city,
          district: converted.chunk.district,
          displayName: converted.chunk.displayName,
          bounds: converted.chunk.bounds,
          r2Key: `atlas/world/${opts.datasetVersion}/${opts.regionId}/chunks/${fileName}`,
          apiUrl: `/api/world/chunks/${opts.datasetVersion}/${opts.regionId}/chunks/${fileName}`,
          sha256,
          sizeBytes: Buffer.byteLength(payload),
          counts: {
            buildings: counts.buildings,
            enterableBuildings: counts.enterableBuildings,
            roads: counts.roads,
            railways: counts.railways,
            greenAreas: counts.greenAreas,
            waterAreas: counts.waterAreas,
            pois: counts.pois,
            total,
          },
          processingState: 'READY_LOCAL',
        });
        runtimeEmittedCount++;
      }
    }
    if (!opts.emitChunks) fs.rmSync(spoolDir, { recursive: true, force: true });
  }

  if (opts.emitRuntimeChunks) {
    const chunkBounds = [...chunkMap.values()];
    const rawBounds = chunkBounds.reduce(
      (acc, entry) => ({
        south: Math.min(acc.south, entry.gridY * CHUNK_GRID_DEG),
        west: Math.min(acc.west, entry.gridX * CHUNK_GRID_DEG),
        north: Math.max(acc.north, (entry.gridY + 1) * CHUNK_GRID_DEG),
        east: Math.max(acc.east, (entry.gridX + 1) * CHUNK_GRID_DEG),
      }),
      { south: Number.POSITIVE_INFINITY, west: Number.POSITIVE_INFINITY, north: Number.NEGATIVE_INFINITY, east: Number.NEGATIVE_INFINITY }
    );
    const bounds = chunkBounds.length > 0
      ? {
          south: Number(rawBounds.south.toFixed(6)),
          west: Number(rawBounds.west.toFixed(6)),
          north: Number(rawBounds.north.toFixed(6)),
          east: Number(rawBounds.east.toFixed(6)),
        }
      : { south: 0, west: 0, north: 0, east: 0 };
    const pmtilesAssets: PmtilesAssetEntry[] = pmtilesMeta
      ? [{
          regionId: opts.regionId,
          assetKind: 'custom-osm',
          pmtilesUrl: pmtilesMeta.publicApiUrl,
          r2Key: pmtilesMeta.r2Key,
          sizeBytes: pmtilesMeta.sizeBytes,
          sha256: pmtilesMeta.sha256,
          sourceTimestamp: opts.osmTimestamp ?? generatedAt,
          minZoom: 4,
          maxZoom: 15,
          vectorLayers: [opts.regionId],
          publicationState: 'READY_LOCAL',
        }]
      : [];
    const regionManifest: RegionReleaseManifest = {
      manifestVersion: '2.3.0',
      worldVersion: opts.datasetVersion,
      regionId: opts.regionId,
      datasetVersion: opts.datasetVersion,
      sourceTimestamp: opts.osmTimestamp ?? generatedAt,
      sourceLicence: 'ODbL 1.0',
      attribution: '© OpenStreetMap contributors',
      bounds,
      processingState: 'READY_LOCAL',
      publicationState: 'READY_LOCAL',
      coverageComplete: opts.coverageComplete === true,
      featureCounts: {
        buildings: runtimeFeatureTotals.buildings,
        enterableBuildings: runtimeFeatureTotals.enterableBuildings,
        roads: runtimeFeatureTotals.roads,
        railways: runtimeFeatureTotals.railways,
        greenAreas: runtimeFeatureTotals.greenAreas,
        waterAreas: runtimeFeatureTotals.waterAreas,
        pois: runtimeFeatureTotals.pois,
        places: counts.places,
        settlements: counts.settlements,
        total: runtimeFeatureTotals.buildings + runtimeFeatureTotals.roads + runtimeFeatureTotals.railways + runtimeFeatureTotals.greenAreas + runtimeFeatureTotals.waterAreas + runtimeFeatureTotals.pois,
      },
      chunks: runtimeManifestChunks,
      pmtilesAssets,
      updatedAt: generatedAt,
    };
    fs.writeFileSync(
      path.join(manifestsDir, 'region_manifest.json'),
      JSON.stringify(regionManifest, null, 2)
    );
  }

  const indexPath = path.join(manifestsDir, 'chunk_index.jsonl');
  const idxStream = fs.createWriteStream(indexPath, { encoding: 'utf8' });
  const sortedEntries = Array.from(chunkMap.values()).sort((a, b) => b.total - a.total);
  for (const e of sortedEntries) {
    idxStream.write(JSON.stringify(e) + '\n');
  }
  await new Promise<void>((resolve) => idxStream.end(() => resolve()));

  const report: RegionValidationReport = {
    regionId: opts.regionId,
    datasetVersion: opts.datasetVersion,
    generatedAt,
    sourceFile: opts.inputPath,
    counts: {
      ...counts,
      totalProcessed,
      skippedLines,
      chunkCount: chunkMap.size,
    },
    chunkGridDeg: CHUNK_GRID_DEG,
    pmtiles: pmtilesMeta,
    sampleChunks: sortedEntries.slice(0, 10),
    emittedChunkFiles: (opts.emitChunks ? chunkMap.size : 0) + runtimeEmittedCount,
  };

  fs.writeFileSync(path.join(manifestsDir, 'validation_report.json'), JSON.stringify(report, null, 2));

  if (pmtilesMeta) {
    const partialManifest = {
      version: opts.datasetVersion,
      updatedAt: report.generatedAt,
      regions: {
        [opts.regionId]: {
          pmtilesUrl: pmtilesMeta.publicApiUrl,
          r2Key: pmtilesMeta.r2Key,
          sizeBytes: pmtilesMeta.sizeBytes,
          sha256: pmtilesMeta.sha256,
        },
      },
    };
    fs.writeFileSync(
      path.join(manifestsDir, `${opts.regionId}_manifest_fragment.json`),
      JSON.stringify(partialManifest, null, 2)
    );
  }

  return report;
}

function getArg(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx !== -1 ? args[idx + 1] : undefined;
}

const isEntry = process.argv[1]?.includes('build-gameplay-chunks');
if (isEntry) {
  const args = process.argv.slice(2);
  const regionArg = getArg(args, '--region');
  const inputPath = getArg(args, '--input');
  const outDir = getArg(args, '--out');
  const datasetVersion = getArg(args, '--version') ?? 'v1';
  const pmtilesPath = getArg(args, '--pmtiles');
  const emitChunks = args.includes('--emit-chunks');
  const emitRuntimeChunks = args.includes('--emit-runtime-chunks');
  const coverageComplete = args.includes('--coverage-complete');
  const osmTimestamp = getArg(args, '--osm-timestamp');
  const maxOpenFilesRaw = getArg(args, '--max-open-files') ?? getArg(args, '--max-chunks');
  const maxOpenFiles = maxOpenFilesRaw ? Number(maxOpenFilesRaw) : undefined;

  if ((regionArg !== 'england' && regionArg !== 'scotland') || !inputPath || !outDir) {
    console.error(
      'Usage: npx tsx scripts/geography/build-gameplay-chunks.ts --region <england|scotland> --input <canonical.geojsonseq> --out <dir> [--version v1] [--pmtiles <file>] [--emit-chunks] [--emit-runtime-chunks] [--max-open-files N]'
    );
    process.exit(1);
  }

  processCanonicalGeoJsonSeq({
    regionId: regionArg,
    inputPath: path.resolve(inputPath),
    outDir: path.resolve(outDir),
    datasetVersion,
    pmtilesPath: pmtilesPath ? path.resolve(pmtilesPath) : undefined,
    emitChunks,
    emitRuntimeChunks,
    maxOpenFiles,
    coverageComplete,
    osmTimestamp,
  })
    .then((report) => {
      console.log(JSON.stringify(report, null, 2));
    })
    .catch((err) => {
      console.error('Chunk builder error:', err);
      process.exit(1);
    });
}
