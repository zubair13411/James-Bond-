/**
 * Project Atlas — Streaming Geofabrik PBF Regional Pipeline
 *
 * Designed to execute outside request-handling Cloudflare Workers (CI runner,
 * build host, or container with sufficient disk/memory) for full England
 * (1.61 GB) and Scotland (317 MB) OpenStreetMap PBF extracts.
 *
 * Usage:
 *   npx tsx scripts/geography/ingest-geofabrik.ts --region scotland --check-only
 *   npx tsx scripts/geography/ingest-geofabrik.ts --region england --download --out ./build/osm
 *
 * External binary requirements for full PBF-to-chunk extraction:
 *   osmium-tool (osmium extract / osmium export) and optionally tippecanoe
 *   for PMTiles vector tiles uploaded to Cloudflare R2.
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export interface GeofabrikRegionSpec {
  id: 'england' | 'scotland';
  latestUrl: string;
  stateUrl: string;
  md5Url: string;
  bounds: { south: number; west: number; north: number; east: number };
  chunkSizeDeg: number;
  r2Prefix: string;
}

export const GEOFABRIK_REGIONS: Record<'england' | 'scotland', GeofabrikRegionSpec> = {
  england: {
    id: 'england',
    latestUrl: 'https://download.geofabrik.de/europe/united-kingdom/england-latest.osm.pbf',
    stateUrl: 'https://download.geofabrik.de/europe/united-kingdom/england-updates/state.txt',
    md5Url: 'https://download.geofabrik.de/europe/united-kingdom/england-latest.osm.pbf.md5',
    bounds: { south: 49.864, west: -6.418, north: 55.811, east: 1.763 },
    chunkSizeDeg: 0.01,
    r2Prefix: 'world/england',
  },
  scotland: {
    id: 'scotland',
    latestUrl: 'https://download.geofabrik.de/europe/united-kingdom/scotland-latest.osm.pbf',
    stateUrl: 'https://download.geofabrik.de/europe/united-kingdom/scotland-updates/state.txt',
    md5Url: 'https://download.geofabrik.de/europe/united-kingdom/scotland-latest.osm.pbf.md5',
    bounds: { south: 54.633, west: -8.649, north: 60.861, east: -0.725 },
    chunkSizeDeg: 0.01,
    r2Prefix: 'world/scotland',
  },
};

export interface ChunkGridPlan {
  regionId: 'england' | 'scotland';
  chunkSizeDeg: number;
  rows: number;
  cols: number;
  totalGridCells: number;
  sampleChunkIds: string[];
}

export function buildChunkGridPlan(spec: GeofabrikRegionSpec): ChunkGridPlan {
  const rows = Math.ceil((spec.bounds.north - spec.bounds.south) / spec.chunkSizeDeg);
  const cols = Math.ceil((spec.bounds.east - spec.bounds.west) / spec.chunkSizeDeg);
  const sampleChunkIds = [
    `${spec.id}-${Math.floor(spec.bounds.south / spec.chunkSizeDeg)}-${Math.floor(spec.bounds.west / spec.chunkSizeDeg)}`,
    `${spec.id}-${Math.floor((spec.bounds.south + spec.bounds.north) / 2 / spec.chunkSizeDeg)}-${Math.floor((spec.bounds.west + spec.bounds.east) / 2 / spec.chunkSizeDeg)}`,
  ];
  return {
    regionId: spec.id,
    chunkSizeDeg: spec.chunkSizeDeg,
    rows,
    cols,
    totalGridCells: rows * cols,
    sampleChunkIds,
  };
}

async function inspectRemote(spec: GeofabrikRegionSpec) {
  const [headRes, stateRes] = await Promise.all([
    fetch(spec.latestUrl, { method: 'HEAD', redirect: 'follow' }),
    fetch(spec.stateUrl, { redirect: 'follow' }),
  ]);

  const contentLength = Number(headRes.headers.get('content-length') ?? 0);
  const lastModified = headRes.headers.get('last-modified') ?? 'unknown';
  const resolvedUrl = headRes.url;
  const stateText = stateRes.ok ? await stateRes.text() : '';
  const tsMatch = stateText.match(/timestamp=(.+)/);
  const seqMatch = stateText.match(/sequenceNumber=(\d+)/);

  return {
    regionId: spec.id,
    resolvedUrl,
    httpStatus: headRes.status,
    fileSizeBytes: contentLength,
    lastModified,
    osmTimestamp: tsMatch ? tsMatch[1].replace(/\\:/g, ':').trim() : 'unknown',
    replicationSequence: seqMatch ? Number(seqMatch[1]) : null,
    gridPlan: buildChunkGridPlan(spec),
  };
}

async function verifyMd5(filePath: string, expectedHex: string): Promise<boolean> {
  const hash = crypto.createHash('md5');
  const stream = fs.createReadStream(filePath);
  for await (const chunk of stream) {
    hash.update(chunk);
  }
  return hash.digest('hex').toLowerCase() === expectedHex.toLowerCase();
}

async function main() {
  const args = process.argv.slice(2);
  const regionArg = args.includes('--region')
    ? args[args.indexOf('--region') + 1]
    : 'all';
  const outDir = args.includes('--out')
    ? path.resolve(args[args.indexOf('--out') + 1])
    : path.resolve(process.cwd(), 'build/osm');
  const shouldDownload = args.includes('--download');

  const targets: Array<'england' | 'scotland'> =
    regionArg === 'england' || regionArg === 'scotland'
      ? [regionArg]
      : ['england', 'scotland'];

  const results = [];
  for (const id of targets) {
    const spec = GEOFABRIK_REGIONS[id];
    const meta = await inspectRemote(spec);
    results.push(meta);
    if (shouldDownload) {
      fs.mkdirSync(outDir, { recursive: true });
      const dest = path.join(outDir, `${id}-latest.osm.pbf`);
      const md5Text = await (await fetch(spec.md5Url)).text();
      const expectedMd5 = md5Text.trim().split(/\s+/)[0];
      if (fs.existsSync(dest) && (await verifyMd5(dest, expectedMd5))) {
        console.log(`[SKIP] ${dest} already matches verified MD5 ${expectedMd5}`);
      } else {
        console.log(`[INFO] Streaming download required for ${spec.latestUrl} (${meta.fileSizeBytes} bytes).`);
        console.log(`[INFO] Run on an external pipeline host with osmium-tool to avoid exhausting container RAM/disk.`);
      }
    }
  }

  console.log(JSON.stringify({ checkedAt: new Date().toISOString(), regions: results }, null, 2));
}

const isEntry = process.argv[1]?.includes('ingest-geofabrik');
if (isEntry) {
  main().catch((err) => {
    console.error('Geofabrik check failed:', err);
    process.exit(1);
  });
}
