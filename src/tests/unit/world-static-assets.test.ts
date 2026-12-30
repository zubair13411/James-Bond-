import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  stageStaticWorldAssets,
  WORKERS_STATIC_ASSET_MAX_FILE_BYTES,
} from '../../../scripts/geography/stage-static-world-assets';

type RegionId = 'england' | 'scotland';

function writeFixture(
  root: string,
  options: { partialRegion?: RegionId; mutateChunk?: RegionId } = {}
): { version: string; output: string } {
  const version = 'v-static-fixture';
  const manifestRegions: Record<string, unknown> = {};
  fs.mkdirSync(root, { recursive: true });

  for (const regionId of ['england', 'scotland'] as const) {
    const chunkId = `${regionId}-fixture-cell`;
    const fileName = `${chunkId}.json`;
    const runtimeDir = path.join(root, regionId, 'runtime_chunks');
    const manifestsDir = path.join(root, regionId, 'manifests');
    fs.mkdirSync(runtimeDir, { recursive: true });
    fs.mkdirSync(manifestsDir, { recursive: true });

    const chunkContent = JSON.stringify({
      chunkId,
      regionId,
      city: regionId === 'england' ? 'England' : 'Scotland',
      buildings: [],
      roads: [],
    });
    const chunkPath = path.join(runtimeDir, fileName);
    fs.writeFileSync(chunkPath, chunkContent);
    const chunkSha256 = crypto.createHash('sha256').update(chunkContent).digest('hex');

    const r2Key = `atlas/world/${version}/${regionId}/chunks/${fileName}`;
    const apiUrl = `/api/world/chunks/${version}/${regionId}/chunks/${fileName}`;
    const bounds = { south: 50, west: -6, north: 61, east: 2 };
    const counts = {
      buildings: 1,
      roads: 0,
      railways: 0,
      greenAreas: 0,
      waterAreas: 0,
      pois: 0,
      total: 1,
    };
    const regionManifest = {
      manifestVersion: '2.3.0',
      worldVersion: version,
      regionId,
      datasetVersion: version,
      sourceTimestamp: '2026-12-29T00:00:00Z',
      sourceLicence: 'ODbL 1.0',
      attribution: '© OpenStreetMap contributors',
      bounds,
      processingState: 'READY_LOCAL',
      publicationState: 'READY_LOCAL',
      coverageComplete: options.partialRegion !== regionId,
      featureCounts: {
        buildings: 1,
        enterableBuildings: 0,
        roads: 0,
        railways: 0,
        greenAreas: 0,
        waterAreas: 0,
        pois: 0,
        total: 1,
      },
      chunks: [{
        chunkId,
        regionId,
        bounds,
        r2Key,
        apiUrl,
        sha256: chunkSha256,
        sizeBytes: Buffer.byteLength(chunkContent),
        counts,
        processingState: 'READY_LOCAL',
      }],
      pmtilesAssets: [],
      updatedAt: '2026-12-30T00:00:00Z',
    };
    fs.writeFileSync(
      path.join(manifestsDir, 'region_manifest.json'),
      JSON.stringify(regionManifest, null, 2)
    );

    const fakePbf = Buffer.from(`fixture-source-${regionId}`, 'utf8');
    const expectedMd5 = crypto.createHash('md5').update(fakePbf).digest('hex');
    const sourceSha256 = crypto.createHash('sha256').update(fakePbf).digest('hex');
    const sourceUrl = regionId === 'england'
      ? 'https://download.geofabrik.de/europe/united-kingdom/england-latest.osm.pbf'
      : 'https://download.geofabrik.de/europe/united-kingdom/scotland-latest.osm.pbf';
    const sourceVerification = {
      regionId,
      sourceUrl,
      md5Url: `${sourceUrl}.md5`,
      expectedMd5,
      actualMd5: expectedMd5,
      sha256: sourceSha256,
      fileSizeBytes: fakePbf.length,
      osmTimestamp: '2026-12-29T00:00:00Z',
      md5Verified: true,
      verified: true,
      verifiedAt: '2026-12-30T00:00:00Z',
    };
    fs.writeFileSync(
      path.join(manifestsDir, 'source_verification.json'),
      JSON.stringify(sourceVerification, null, 2)
    );
    fs.writeFileSync(path.join(manifestsDir, 'source.md5'), `${expectedMd5}  ${sourceUrl}\\n`);
    fs.writeFileSync(path.join(manifestsDir, 'source.sha256'), `${sourceSha256}  ${sourceUrl}\\n`);

    manifestRegions[regionId] = {
      pmtilesUrl: `/api/world/pmtiles/${regionId}`,
      datasetVersion: version,
      processingState: 'READY_LOCAL',
      publicationState: 'READY_LOCAL',
      chunksCount: 1,
      regionManifestUrl: `/api/world/regions/${regionId}/manifest`,
      assetKind: 'custom-osm',
    };
    if (options.mutateChunk === regionId) {
      fs.writeFileSync(chunkPath, chunkContent + '\nmodified');
    }
  }

  const worldManifest = {
    schemaVersion: '2.3.0',
    worldVersion: version,
    version,
    sourceMode: 'LOCAL_FULL_DATA',
    sourceLicence: 'ODbL 1.0',
    attribution: '© OpenStreetMap contributors',
    updatedAt: '2026-12-30T00:00:00Z',
    regions: manifestRegions,
  };
  fs.writeFileSync(path.join(root, 'manifest.json'), JSON.stringify(worldManifest, null, 2));
  return { version, output: path.join(path.dirname(root), 'public', '_world-data') };
}

function withFixture(
  options: Parameters<typeof writeFixture>[1],
  fn: (root: string, output: string, version: string) => void
): void {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-static-world-'));
  const input = path.join(tempRoot, 'processed');
  const fixture = writeFixture(input, options);
  try {
    fn(input, fixture.output, fixture.version);
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

test('stages only checksum-verified full-country chunks for Worker static assets', () => {
  withFixture({}, (input, output, version) => {
    const report = stageStaticWorldAssets(input, output);
    assert.equal(report.worldVersion, version);
    assert.deepEqual(report.regions, ['england', 'scotland']);
    assert.equal(report.chunkFiles, 2);
    assert.equal(report.staticAssetFiles, 7);
    assert.equal(report.pmtilesIncluded, false);\n    assert.equal(report.sourcePbfFilesVerified, 2);
    assert.ok(report.totalBytes > 0);
    assert.ok(report.largestChunkBytes <= WORKERS_STATIC_ASSET_MAX_FILE_BYTES);

    const world = JSON.parse(fs.readFileSync(path.join(output, 'manifest.json'), 'utf8'));
    assert.equal(world.sourceMode, 'PUBLISHED_WORLD');
    assert.equal(world.regions.england.pmtilesUrl, '');
    assert.equal(world.regions.scotland.pmtilesUrl, '');
    assert.equal(world.regions.england.publicationState, 'PUBLISHED');
    assert.equal(world.regions.scotland.publicationState, 'PUBLISHED');

    for (const regionId of ['england', 'scotland'] as const) {
      const regionManifest = JSON.parse(
        fs.readFileSync(path.join(output, 'regions', regionId, 'manifest.json'), 'utf8')
      );
      assert.equal(regionManifest.coverageComplete, true);
      assert.equal(regionManifest.publicationState, 'PUBLISHED');
      assert.deepEqual(regionManifest.pmtilesAssets, []);
      const sourceProof = JSON.parse(
        fs.readFileSync(path.join(output, 'regions', regionId, 'source_verification.json'), 'utf8')
      );
      assert.equal(sourceProof.verified, true);
      assert.equal(
        regionManifest.chunks[0].apiUrl,
        `/_world-data/${version}/${regionId}/chunks/${regionId}-fixture-cell.json`
      );
      const chunkFile = path.join(
        output,
        version,
        regionId,
        'chunks',
        `${regionId}-fixture-cell.json`
      );
      assert.ok(fs.existsSync(chunkFile));
    }
  });
});

test('refuses to publish when either country is only partially processed', () => {
  withFixture({ partialRegion: 'scotland' }, (input, output) => {
    assert.throws(
      () => stageStaticWorldAssets(input, output),
      /scotland coverage is partial/
    );
    assert.equal(fs.existsSync(output), false);
  });
});

test('refuses country publication without a verified official source checksum', () => {
  withFixture({}, (input, output) => {
    const sourcePath = path.join(input, 'scotland', 'manifests', 'source_verification.json');
    const source = JSON.parse(fs.readFileSync(sourcePath, 'utf8'));
    source.verified = false;
    source.md5Verified = false;
    fs.writeFileSync(sourcePath, JSON.stringify(source, null, 2));
    assert.throws(
      () => stageStaticWorldAssets(input, output),
      /verified official Geofabrik checksum record/
    );
    assert.equal(fs.existsSync(output), false);
  });
});

test('refuses to publish a chunk with a checksum mismatch', () => {
  withFixture({ mutateChunk: 'england' }, (input, output) => {
    assert.throws(
      () => stageStaticWorldAssets(input, output),
      /SHA-256 mismatch/
    );
  });
});

test('preserves an existing release when replacement staging fails', () => {
  withFixture({ mutateChunk: 'england' }, (input, output) => {
    fs.mkdirSync(output, { recursive: true });
    const previousMarker = path.join(output, 'previous-release.marker');
    fs.writeFileSync(previousMarker, 'previous-release-is-valid');

    assert.throws(
      () => stageStaticWorldAssets(input, output),
      /SHA-256 mismatch/
    );
    assert.equal(fs.readFileSync(previousMarker, 'utf8'), 'previous-release-is-valid');
    assert.equal(fs.existsSync(`${output}.staging-${process.pid}`), false);
    assert.equal(fs.existsSync(`${output}.previous-${process.pid}`), false);
  });
});

test('replaces an existing release only after all static assets validate', () => {
  withFixture({}, (input, output) => {
    fs.mkdirSync(output, { recursive: true });
    fs.writeFileSync(path.join(output, 'stale.marker'), 'old');
    const report = stageStaticWorldAssets(input, output);
    assert.equal(report.sourcePbfFilesVerified, 2);
    assert.equal(fs.existsSync(path.join(output, 'stale.marker')), false);
    assert.ok(fs.existsSync(path.join(output, 'manifest.json')));
    assert.equal(fs.existsSync(`${output}.previous-${process.pid}`), false);
  });
});

test('enforces per-file and total static-world asset budgets before release', () => {
  withFixture({}, (input, output) => {
    assert.throws(
      () => stageStaticWorldAssets(input, output, { maxFileBytes: 1 }),
      /outside the allowed/
    );
  });

  withFixture({}, (input, output) => {
    assert.throws(
      () => stageStaticWorldAssets(input, output, { maxAssetFiles: 4 }),
      /configured budget is 4/
    );
  });
});
