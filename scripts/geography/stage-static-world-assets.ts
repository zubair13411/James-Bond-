import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  isValidRegionReleaseManifest,
  isValidWorldReleaseManifest,
  type RegionReleaseManifest,
  type WorldReleaseManifest,
} from '../../src/shared/types/worldContract';

export const WORKERS_FREE_STATIC_ASSET_FILE_LIMIT = 20_000;
export const WORKERS_STATIC_ASSET_MAX_FILE_BYTES = 25 * 1024 * 1024;
// Leave room for the game's own JS/CSS/GLB/menu assets in the same Worker version.
export const DEFAULT_WORLD_STATIC_ASSET_BUDGET = 18_000;

export interface StaticWorldStageOptions {
  maxAssetFiles?: number;
  maxFileBytes?: number;
}

export interface GeofabrikSourceVerification {
  regionId: 'england' | 'scotland';
  sourceUrl: string;
  md5Url: string;
  expectedMd5: string;
  actualMd5: string;
  sha256: string;
  fileSizeBytes: number;
  osmTimestamp: string | null;
  md5Verified: boolean;
  verified: boolean;
  verifiedAt: string;
}


export interface StaticWorldStageReport {
  outputDirectory: string;
  worldVersion: string;
  regions: Array<'england' | 'scotland'>;
  chunkFiles: number;
  staticAssetFiles: number;
  totalBytes: number;
  largestChunkBytes: number;
  pmtilesIncluded: false;
  sourceLicence: string;
  sourcePbfFilesVerified: number;
}

function sha256File(filePath: string): string {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

function readJson<T>(filePath: string): T {
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as unknown;
  } catch (error) {
    throw new Error(`Invalid JSON in ${filePath}: ${error instanceof Error ? error.message : String(error)}`);
  }
  return parsed as T;
}

function verifyGeofabrikSource(
  inputRoot: string,
  regionId: 'england' | 'scotland'
): { verification: GeofabrikSourceVerification; manifestPath: string } {
  const sourceManifestPath = path.join(inputRoot, regionId, 'manifests', 'source_verification.json');
  const md5Path = path.join(inputRoot, regionId, 'manifests', 'source.md5');
  const sha256Path = path.join(inputRoot, regionId, 'manifests', 'source.sha256');
  if (!fs.existsSync(sourceManifestPath) || !fs.existsSync(md5Path) || !fs.existsSync(sha256Path)) {
    throw new Error(`${regionId} is missing source verification JSON or checksum sidecars.`);
  }

  const verification = readJson<GeofabrikSourceVerification>(sourceManifestPath);
  const expectedSourceUrl = regionId === 'england'
    ? 'https://download.geofabrik.de/europe/united-kingdom/england-latest.osm.pbf'
    : 'https://download.geofabrik.de/europe/united-kingdom/scotland-latest.osm.pbf';
  const md5Sidecar = fs.readFileSync(md5Path, 'utf8').trim().split(' ')[0]?.toLowerCase();
  const shaSidecar = fs.readFileSync(sha256Path, 'utf8').trim().split(' ')[0]?.toLowerCase();

  if (
    verification.regionId !== regionId ||
    verification.sourceUrl !== expectedSourceUrl ||
    verification.md5Url !== `${expectedSourceUrl}.md5` ||
    verification.md5Verified !== true ||
    verification.verified !== true ||
    !/^[a-f0-9]{32}$/.test(verification.expectedMd5) ||
    verification.expectedMd5.toLowerCase() !== verification.actualMd5.toLowerCase() ||
    verification.actualMd5.toLowerCase() !== md5Sidecar ||
    !/^[a-f0-9]{64}$/i.test(verification.sha256) ||
    verification.sha256.toLowerCase() !== shaSidecar ||
    !Number.isSafeInteger(verification.fileSizeBytes) ||
    verification.fileSizeBytes <= 0
  ) {
    throw new Error(`${regionId} source PBF provenance is not a verified official Geofabrik checksum record.`);
  }

  return { verification, manifestPath: sourceManifestPath };
}

function safeOutputPath(root: string, relativePath: string): string {
  const resolvedRoot = path.resolve(root);
  const resolvedPath = path.resolve(resolvedRoot, relativePath);
  if (resolvedPath === resolvedRoot || !resolvedPath.startsWith(resolvedRoot + path.sep)) {
    throw new Error(`Static world asset path escapes output directory: ${relativePath}`);
  }
  return resolvedPath;
}

function normaliseRegionManifest(
  manifest: RegionReleaseManifest,
  regionId: 'england' | 'scotland'
): RegionReleaseManifest {
  return {
    ...manifest,
    regionId,
    publicationState: 'PUBLISHED',
    // Direct static paths bypass Worker execution for every streamed JSON chunk.
    chunks: manifest.chunks.map((entry) => ({
      ...entry,
      // The caller validates the atlas/world/ prefix before staging each key.
      apiUrl: `/_world-data/${entry.r2Key.slice('atlas/world/'.length)}`,
    })),
    // PMTiles are deliberately omitted from the free static-asset release.
    pmtilesAssets: [],
  };
}

/**
 * Stage an all-or-nothing England + Scotland world release for Workers Static Assets.
 *
 * Input layout is produced by process-full-region.sh:
 *   <input>/manifest.json
 *   <input>/england/manifests/region_manifest.json
 *   <input>/england/runtime_chunks/*.json
 *   <input>/scotland/manifests/region_manifest.json
 *   <input>/scotland/runtime_chunks/*.json
 *
 * The output is placed under public/_world-data by default so Vite copies it
 * into dist and the Worker's existing ASSETS binding can serve it without R2.
 * Only small JSON gameplay chunks are staged; PMTiles archives are excluded.
 */
export function stageStaticWorldAssets(
  inputDirectory: string,
  outputDirectory: string,
  options: StaticWorldStageOptions = {}
): StaticWorldStageReport {
  const inputRoot = path.resolve(inputDirectory);
  const outputRoot = path.resolve(outputDirectory);
  const maxAssetFiles = Math.max(1, Math.floor(options.maxAssetFiles ?? DEFAULT_WORLD_STATIC_ASSET_BUDGET));
  const maxFileBytes = Math.max(1, Math.floor(options.maxFileBytes ?? WORKERS_STATIC_ASSET_MAX_FILE_BYTES));

  if (!fs.existsSync(inputRoot) || !fs.statSync(inputRoot).isDirectory()) {
    throw new Error(`World processing directory does not exist: ${inputRoot}`);
  }
  if (
    outputRoot === inputRoot ||
    outputRoot.startsWith(inputRoot + path.sep) ||
    inputRoot.startsWith(outputRoot + path.sep)
  ) {
    throw new Error('Static output directory and processed input directory must not contain one another.');
  }

  const stagingRoot = `${outputRoot}.staging-${process.pid}`;
  const backupRoot = `${outputRoot}.previous-${process.pid}`;
  fs.rmSync(stagingRoot, { recursive: true, force: true });
  fs.mkdirSync(stagingRoot, { recursive: true });

  try {
  const worldManifestPath = path.join(inputRoot, 'manifest.json');
  if (!fs.existsSync(worldManifestPath)) {
    throw new Error(`Combined world manifest is missing: ${worldManifestPath}`);
  }
  const worldManifest = readJson<WorldReleaseManifest>(worldManifestPath);
  if (!isValidWorldReleaseManifest(worldManifest)) {
    throw new Error('Combined world manifest failed schema validation.');
  }
  if (!worldManifest.regions.england || !worldManifest.regions.scotland) {
    throw new Error('A static full-world release requires both England and Scotland manifests.');
  }

  const stagedRegions: Array<'england' | 'scotland'> = [];
  const stagedChunkPaths = new Set<string>();
  let totalBytes = 0;
  let largestChunkBytes = 0;
  let chunkFiles = 0;
  let sourcePbfFilesVerified = 0;

  for (const regionId of ['england', 'scotland'] as const) {
    const regionManifestPath = path.join(inputRoot, regionId, 'manifests', 'region_manifest.json');
    if (!fs.existsSync(regionManifestPath)) {
      throw new Error(`Missing ${regionId} region manifest: ${regionManifestPath}`);
    }

    const sourceVerification = verifyGeofabrikSource(inputRoot, regionId);
    sourcePbfFilesVerified++;
    const regionManifest = readJson<RegionReleaseManifest>(regionManifestPath);
    if (!isValidRegionReleaseManifest(regionManifest) || regionManifest.regionId !== regionId) {
      throw new Error(`${regionId} region manifest failed schema or region validation.`);
    }
    if (regionManifest.datasetVersion !== worldManifest.version) {
      throw new Error(`${regionId} dataset version ${regionManifest.datasetVersion} does not match combined world version ${worldManifest.version}.`);
    }
    if (regionManifest.coverageComplete !== true) {
      throw new Error(`${regionId} coverage is partial; refusing to publish a country-level world release.`);
    }
    if (regionManifest.processingState !== 'READY_LOCAL') {
      throw new Error(`${regionId} processing state is ${regionManifest.processingState}; expected READY_LOCAL.`);
    }
    if (regionManifest.chunks.length === 0) {
      throw new Error(`${regionId} contains no runtime gameplay chunks.`);
    }

    const runtimeDirectory = path.join(inputRoot, regionId, 'runtime_chunks');
    if (!fs.existsSync(runtimeDirectory)) {
      throw new Error(`${regionId} runtime chunk directory is missing: ${runtimeDirectory}`);
    }

    for (const entry of regionManifest.chunks) {
      if (entry.regionId !== regionId) {
        throw new Error(`Chunk ${entry.chunkId} is assigned to ${entry.regionId}, not ${regionId}.`);
      }
      const expectedPrefix = `atlas/world/${regionManifest.datasetVersion}/${regionId}/chunks/`;
      if (!entry.r2Key.startsWith(expectedPrefix)) {
        throw new Error(`Chunk ${entry.chunkId} has an unexpected storage key: ${entry.r2Key}`);
      }
      const relativeKey = entry.r2Key.slice('atlas/world/'.length);
      const fileName = relativeKey.slice(expectedPrefix.length - 'atlas/world/'.length);
      if (!/^[a-z0-9._-]+\.json$/i.test(fileName)) {
        throw new Error(`Chunk ${entry.chunkId} has an unsafe JSON filename: ${fileName}`);
      }
      const sourcePath = path.join(runtimeDirectory, fileName);
      if (!fs.existsSync(sourcePath) || !fs.statSync(sourcePath).isFile()) {
        throw new Error(`Runtime chunk file is missing: ${sourcePath}`);
      }

      const stat = fs.statSync(sourcePath);
      if (stat.size <= 0 || stat.size > maxFileBytes) {
        throw new Error(`Chunk ${entry.chunkId} size ${stat.size} is outside the allowed 1..${maxFileBytes} byte range.`);
      }
      if (!Number.isSafeInteger(entry.sizeBytes) || entry.sizeBytes !== stat.size) {
        throw new Error(`Chunk ${entry.chunkId} must declare its exact byte size: manifest=${entry.sizeBytes}, file=${stat.size}.`);
      }
      if (typeof entry.sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(entry.sha256)) {
        throw new Error(`Chunk ${entry.chunkId} is missing a valid SHA-256 digest.`);
      }
      const actualSha256 = sha256File(sourcePath);
      if (actualSha256.toLowerCase() !== entry.sha256.toLowerCase()) {
        throw new Error(`Chunk ${entry.chunkId} SHA-256 mismatch.`);
      }

      const targetPath = safeOutputPath(stagingRoot, relativeKey);
      if (stagedChunkPaths.has(relativeKey)) {
        throw new Error(`Duplicate static chunk path: ${relativeKey}`);
      }
      stagedChunkPaths.add(relativeKey);
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
      fs.copyFileSync(sourcePath, targetPath);
      totalBytes += stat.size;
      largestChunkBytes = Math.max(largestChunkBytes, stat.size);
      chunkFiles++;
    }

    const stagedRegion = normaliseRegionManifest(regionManifest, regionId);
    const regionOutPath = safeOutputPath(stagingRoot, `regions/${regionId}/manifest.json`);
    fs.mkdirSync(path.dirname(regionOutPath), { recursive: true });
    fs.writeFileSync(regionOutPath, JSON.stringify(stagedRegion, null, 2));
    totalBytes += fs.statSync(regionOutPath).size;

    const sourceVerificationOut = safeOutputPath(stagingRoot, `regions/${regionId}/source_verification.json`);
    fs.copyFileSync(sourceVerification.manifestPath, sourceVerificationOut);
    totalBytes += fs.statSync(sourceVerificationOut).size;

    stagedRegions.push(regionId);

    const worldRegion = worldManifest.regions[regionId]!;
    worldRegion.pmtilesUrl = '';
    delete worldRegion.sha256;
    worldRegion.datasetVersion = regionManifest.datasetVersion;
    worldRegion.sourceTimestamp = regionManifest.sourceTimestamp;
    worldRegion.processingState = regionManifest.processingState;
    worldRegion.publicationState = 'PUBLISHED';
    worldRegion.bounds = regionManifest.bounds;
    worldRegion.featureCounts = regionManifest.featureCounts;
    worldRegion.chunksCount = regionManifest.chunks.length;
    worldRegion.regionManifestUrl = `/api/world/regions/${regionId}/manifest`;
    worldRegion.assetKind = 'custom-osm';
  }

  const staticAssetFiles = chunkFiles + stagedRegions.length * 2 + 1;
  if (staticAssetFiles > maxAssetFiles) {
    throw new Error(`Static world release needs ${staticAssetFiles} files; configured budget is ${maxAssetFiles}.`);
  }

  worldManifest.sourceMode = 'PUBLISHED_WORLD';
  worldManifest.updatedAt = new Date().toISOString();
  const worldManifestOut = safeOutputPath(stagingRoot, 'manifest.json');
  fs.writeFileSync(worldManifestOut, JSON.stringify(worldManifest, null, 2));
  totalBytes += fs.statSync(worldManifestOut).size;

  // Atomically replace an existing release only after all source chunks,
  // manifests, checksums and deployment limits have passed.
  fs.mkdirSync(path.dirname(outputRoot), { recursive: true });
  let hasPreviousRelease = false;
  if (fs.existsSync(outputRoot)) {
    fs.rmSync(backupRoot, { recursive: true, force: true });
    fs.renameSync(outputRoot, backupRoot);
    hasPreviousRelease = true;
  }
  try {
    fs.renameSync(stagingRoot, outputRoot);
  } catch (error) {
    if (hasPreviousRelease && fs.existsSync(backupRoot) && !fs.existsSync(outputRoot)) {
      fs.renameSync(backupRoot, outputRoot);
    }
    throw error;
  }
  if (hasPreviousRelease) {
    // The new release is already active. A cleanup failure should not mark a
    // successful swap as failed; the old directory can be removed separately.
    try {
      fs.rmSync(backupRoot, { recursive: true, force: true });
    } catch {
      // Keep the verified new release active and preserve the leftover backup.
    }
  }

  return {
    outputDirectory: outputRoot,
    worldVersion: worldManifest.worldVersion,
    regions: stagedRegions,
    chunkFiles,
    staticAssetFiles,
    totalBytes,
    largestChunkBytes,
    pmtilesIncluded: false,
    sourceLicence: worldManifest.sourceLicence,
    sourcePbfFilesVerified,
  };
  } catch (error) {
    fs.rmSync(stagingRoot, { recursive: true, force: true });
    throw error;
  }
}

function getArg(args: string[], flag: string): string | undefined {
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : undefined;
}

const isEntry = process.argv[1]?.includes('stage-static-world-assets');
if (isEntry) {
  const args = process.argv.slice(2);
  const inputDirectory = path.resolve(getArg(args, '--input') ?? './build/atlas-out');
  const outputDirectory = path.resolve(getArg(args, '--out') ?? './public/_world-data');
  const maxAssetFiles = Number(getArg(args, '--max-assets') ?? DEFAULT_WORLD_STATIC_ASSET_BUDGET);
  const maxFileBytes = Number(getArg(args, '--max-file-bytes') ?? WORKERS_STATIC_ASSET_MAX_FILE_BYTES);

  try {
    const report = stageStaticWorldAssets(inputDirectory, outputDirectory, { maxAssetFiles, maxFileBytes });
    console.log(JSON.stringify(report, null, 2));
  } catch (error) {
    console.error('Static world asset staging failed:', error);
    process.exit(1);
  }
}
