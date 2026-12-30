import fs from 'node:fs';
import path from 'node:path';
import type {
  RegionReleaseManifest,
  WorldReleaseManifest,
} from '../../src/shared/types/worldContract';

export function buildWorldReleaseManifest(
  regionManifests: RegionReleaseManifest[],
  worldVersion: string
): WorldReleaseManifest {
  if (!worldVersion.trim()) throw new Error('A non-empty world version is required.');
  const regions: WorldReleaseManifest['regions'] = {};

  for (const region of regionManifests) {
    const pmtiles = region.pmtilesAssets.find((asset) => asset.assetKind === 'custom-osm');
    regions[region.regionId] = {
      pmtilesUrl: pmtiles?.pmtilesUrl ?? '',
      sha256: pmtiles?.sha256,
      sourceTimestamp: region.sourceTimestamp,
      datasetVersion: region.datasetVersion,
      processingState: region.processingState,
      publicationState: region.publicationState,
      bounds: region.bounds,
      featureCounts: region.featureCounts,
      chunksCount: region.chunks.length,
      regionManifestUrl: `/api/world/regions/${region.regionId}/manifest`,
      assetKind: 'custom-osm',
    };
  }

  return {
    schemaVersion: '2.3.0',
    worldVersion,
    version: worldVersion,
    sourceMode: 'LOCAL_FULL_DATA',
    sourceLicence: 'ODbL 1.0',
    attribution: '© OpenStreetMap contributors',
    updatedAt: new Date().toISOString(),
    regions,
  };
}

export function buildWorldReleaseManifestFromDirectory(outDir: string, worldVersion: string): WorldReleaseManifest {
  const manifests: RegionReleaseManifest[] = [];
  for (const regionId of ['england', 'scotland'] as const) {
    const manifestPath = path.join(outDir, regionId, 'manifests', 'region_manifest.json');
    if (!fs.existsSync(manifestPath)) continue;
    const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as RegionReleaseManifest;
    if (parsed.regionId !== regionId || !Array.isArray(parsed.chunks) || !Array.isArray(parsed.pmtilesAssets)) {
      throw new Error(`Invalid ${regionId} region release manifest at ${manifestPath}`);
    }
    manifests.push(parsed);
  }
  if (manifests.length === 0) throw new Error('No region_manifest.json files found for England or Scotland.');
  return buildWorldReleaseManifest(manifests, worldVersion);
}

function getArg(args: string[], flag: string): string | undefined {
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : undefined;
}

const isEntry = process.argv[1]?.includes('build-world-release-manifest');
if (isEntry) {
  const args = process.argv.slice(2);
  const outDir = path.resolve(getArg(args, '--out') ?? '/data/out');
  const worldVersion = getArg(args, '--version') ?? 'v1';
  try {
    const manifest = buildWorldReleaseManifestFromDirectory(outDir, worldVersion);
    const outputPath = path.join(outDir, 'manifest.json');
    fs.writeFileSync(outputPath, JSON.stringify(manifest, null, 2));
    console.log(JSON.stringify({
      outputPath,
      worldVersion,
      regions: Object.keys(manifest.regions),
      chunkCounts: Object.fromEntries(
        Object.entries(manifest.regions).map(([regionId, region]) => [regionId, region?.chunksCount ?? 0])
      ),
    }, null, 2));
  } catch (error) {
    console.error('World release manifest generation failed:', error);
    process.exit(1);
  }
}
