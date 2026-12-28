import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  isAllowedGeofabrikUrl,
  parseEnglandCatalogueHtml,
  parseSizeTextToBytes,
  SCOTLAND_SEQUENTIAL_BBOX_PLAN,
  validateCountryCoverage,
} from '../../../scripts/geography/geofabrik-catalogue';
import {
  assembleCountryManifest,
  evaluateResourceSafety,
  listCheckpoints,
  readCheckpoint,
  shouldRetryJob,
  shouldSkipCompletedJob,
  writeCheckpointAtomic,
  type RegionCheckpointRecord,
} from '../../../scripts/geography/checkpoint-ledger';
import { detectShortbreadFormatFromBytes } from '../../../scripts/geography/shortbread-helper';
import { deduplicateByOsmId } from '../../geospatial/streaming';

function makeCheckpoint(overrides: Partial<RegionCheckpointRecord> = {}): RegionCheckpointRecord {
  return {
    jobId: 'rutland',
    country: 'england',
    sourceUrl: 'https://download.geofabrik.de/europe/united-kingdom/england/rutland/rutland-latest.osm.pbf',
    sourceVersion: 'v1',
    sourceMd5: 'abc123',
    sourceSha256: 'deadbeef',
    inputByteSize: 1_900_000,
    status: 'completed',
    processedAt: '2026-12-27T14:00:00Z',
    toolVersions: { osmium: '1.14.0' },
    outputFiles: [],
    featureCounts: { roads: 100, buildings: 50, transport: 5, natural: 12, places: 4, settlements: 2, total: 173 },
    chunkCount: 8,
    peakMemoryMb: 512,
    failureDetails: null,
    attempts: 1,
    ...overrides,
  };
}

describe('Phase 02.2 — Dynamic Geofabrik Catalogue & Coverage Validation', () => {
  it('enforces strict HTTPS download.geofabrik.de URL allowlist', () => {
    assert.equal(isAllowedGeofabrikUrl('https://download.geofabrik.de/europe/united-kingdom/england/rutland/rutland-latest.osm.pbf'), true);
    assert.equal(isAllowedGeofabrikUrl('http://download.geofabrik.de/europe/united-kingdom/england/rutland/rutland-latest.osm.pbf'), false);
    assert.equal(isAllowedGeofabrikUrl('https://evil.example.com/rutland-latest.osm.pbf'), false);
    assert.equal(isAllowedGeofabrikUrl('not-a-url'), false);
  });

  it('parses England sub-region catalogue rows dynamically including Shortbread table metadata', () => {
    const sampleHtml = `
      <p>Also available: experimental <a href="https://download.geofabrik.de/europe/united-kingdom/england/england-shortbread-1.0.mbtiles">england-shortbread-1.0.mbtiles</a>.</p>
      <table id="subregions">
        <tr>
          <td><a href="england/rutland/rutland-latest.osm.pbf">Rutland</a></td>
          <td>1.9&nbsp;MB</td>
          <td><time datetime="2026-12-26T21:21:21Z">26 Dec</time></td>
        </tr>
        <tr>
          <td><a href="england/bristol/bristol-latest.osm.pbf">Bristol</a></td>
          <td>12.8 MB</td>
          <td><time datetime="2026-12-26T21:21:21Z">26 Dec</time></td>
        </tr>
        <tr>
          <td><a href="https://evil.example.com/england/fake/fake-latest.osm.pbf">Fake</a></td>
          <td>9.9 MB</td>
        </tr>
      </table>
      <table>
        <tr>
          <td><a href="england/england-shortbread-1.0.mbtiles">england-shortbread-1.0.mbtiles</a></td>
          <td>1.4&nbsp;GB</td>
          <td><time datetime="2026-12-27T03:51:53+00:00">27 Dec</time></td>
        </tr>
      </table>
    `;

    const parsed = parseEnglandCatalogueHtml(sampleHtml);
    assert.equal(parsed.regionCount, 2);
    assert.deepEqual(
      parsed.regions.map((r) => r.slug),
      ['bristol', 'rutland']
    );
    assert.equal(parsed.regions[1].reportedSizeText, '1.9 MB');
    assert.equal(parsed.regions[1].md5Url, 'https://download.geofabrik.de/europe/united-kingdom/england/rutland/rutland-latest.osm.pbf.md5');
    assert.equal(parsed.shortbread?.format, 'mbtiles');
    assert.equal(parsed.shortbread?.reportedSizeText, '1.4 GB');
    assert.equal(parsed.shortbread?.lastModified, '2026-12-27T03:51:53+00:00');
    assert.equal(parsed.shortbread?.experimental, true);
    assert.equal(parsed.shortbread?.usage, 'maplibre-visual-only');
  });

  it('parses human-readable file sizes to approximate bytes', () => {
    assert.equal(parseSizeTextToBytes('1.9&nbsp;MB'), Math.round(1.9 * 1024 * 1024));
    assert.equal(parseSizeTextToBytes('1.4 GB'), Math.round(1.4 * 1024 * 1024 * 1024));
    assert.equal(parseSizeTextToBytes('unknown'), null);
  });

  it('detects missing regions, failed regions, and bounding-box overlap risk pairs', () => {
    const target = { south: 49.8, west: -6.4, north: 55.8, east: 1.8 };
    const partial = validateCountryCoverage(
      'england',
      target,
      ['rutland', 'bristol', 'kent'],
      ['rutland'],
      ['kent'],
      {
        rutland: { south: 52.5, west: -0.9, north: 52.8, east: -0.4 },
        bristol: { south: 51.3, west: -2.8, north: 51.6, east: -2.4 },
        kent: { south: 50.9, west: 0.0, north: 51.5, east: 1.5 },
        eastSussex: { south: 50.7, west: -0.2, north: 51.1, east: 0.8 },
      }
    );
    assert.equal(partial.complete, false);
    assert.equal(partial.status, 'PARTIAL_COVERAGE');
    assert.deepEqual(partial.missingRegions, ['bristol', 'kent']);
    assert.deepEqual(partial.failedRegions, ['kent']);
    assert.deepEqual(partial.overlapRiskPairs, [['eastSussex', 'kent']]);

    const complete = validateCountryCoverage('england', target, ['rutland', 'bristol'], ['rutland', 'bristol'], []);
    assert.equal(complete.complete, true);
    assert.equal(complete.status, 'COMPLETE');
    assert.deepEqual(complete.missingRegions, []);
  });

  it('defines sequential Scotland bbox bands covering south to Shetland', () => {
    assert.equal(SCOTLAND_SEQUENTIAL_BBOX_PLAN.length, 5);
    const lats = SCOTLAND_SEQUENTIAL_BBOX_PLAN.map((j) => j.bbox.split(',').map(Number));
    const minLat = Math.min(...lats.map((b) => b[1]));
    const maxLat = Math.max(...lats.map((b) => b[3]));
    assert.ok(minLat <= 54.65);
    assert.ok(maxLat >= 60.8);
  });
});

describe('Phase 02.2 — Border Deduplication, Checkpoint Resume & Resource Safety', () => {
  it('deduplicates overlapping OSM features across adjacent regional extracts by osmId', () => {
    const regionA = [{ osmId: 101 }, { osmId: 102 }, { osmId: 103 }];
    const regionB = [{ osmId: 102 }, { osmId: 103 }, { osmId: 104 }];
    const seen = new Set(regionA.map((f) => f.osmId));
    const dedup = deduplicateByOsmId(regionB, seen);
    assert.deepEqual(dedup.unique, [{ osmId: 104 }]);
    assert.equal(dedup.duplicatesRemoved, 2);
    assert.deepEqual(dedup.duplicateIds, [102, 103]);
  });

  it('writes and reads checkpoints atomically and supports skip/retry rules', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-cp-'));
    try {
      const dummyOut = path.join(tmpRoot, 'rutland-report.json');
      fs.writeFileSync(dummyOut, '{}', 'utf8');

      const completed = makeCheckpoint({
        outputFiles: [{ path: dummyOut, sizeBytes: 2, sha256: 'abc' }],
      });
      writeCheckpointAtomic(tmpRoot, completed);

      const loaded = readCheckpoint(tmpRoot, 'england', 'rutland');
      assert.ok(loaded);
      assert.equal(loaded.jobId, 'rutland');
      assert.equal(shouldSkipCompletedJob(loaded, 'abc123', true), true);
      assert.equal(shouldSkipCompletedJob(loaded, 'different-md5', true), false);
      assert.equal(shouldRetryJob(loaded), false);

      // Removing output invalidates skip when outputMustExist=true
      fs.unlinkSync(dummyOut);
      assert.equal(shouldSkipCompletedJob(loaded, 'abc123', true), false);

      // Failed or interrupted checkpoints must retry
      const failed = makeCheckpoint({ jobId: 'bristol', status: 'failed', failureDetails: 'OOM' });
      writeCheckpointAtomic(tmpRoot, failed);
      assert.equal(shouldRetryJob(failed), true);
      assert.equal(shouldSkipCompletedJob(failed, null), false);

      assert.equal(listCheckpoints(tmpRoot, 'england').length, 2);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('evaluates RAM safety using the smaller of host RAM and Docker cgroup limit', () => {
    const bounded = evaluateResourceSafety({
      availableRamMb: 12000,
      dockerMemoryLimitMb: 1500,
      freeDiskGb: 50,
      minRamMb: 2048,
      minDiskGb: 10,
    });
    assert.equal(bounded.safe, false);
    assert.equal(bounded.effectiveRamMb, 1500);
    assert.equal(bounded.reasons.length, 1);

    const lowDisk = evaluateResourceSafety({
      availableRamMb: 8192,
      dockerMemoryLimitMb: 8192,
      freeDiskGb: 4.5,
      minRamMb: 2048,
      minDiskGb: 10,
    });
    assert.equal(lowDisk.safe, false);
    assert.ok(lowDisk.reasons[0].includes('Free disk'));

    const ok = evaluateResourceSafety({
      availableRamMb: 8192,
      dockerMemoryLimitMb: 6144,
      freeDiskGb: 40,
      minRamMb: 2048,
      minDiskGb: 10,
    });
    assert.equal(ok.safe, true);
    assert.equal(ok.effectiveRamMb, 6144);
  });

  it('assembles country manifest as EMPTY, PARTIAL, or COMPLETE honestly', () => {
    const bounds = { south: 49.8, west: -6.4, north: 55.8, east: 1.8 };
    const covPartial = validateCountryCoverage('england', bounds, ['rutland', 'bristol'], ['rutland'], []);
    const partial = assembleCountryManifest('england', 'v1', ['rutland', 'bristol'], [makeCheckpoint()], covPartial);
    assert.equal(partial.status, 'PARTIAL');
    assert.equal(partial.publishReady, false);
    assert.deepEqual(partial.missingJobs, ['bristol']);

    const covEmpty = validateCountryCoverage('england', bounds, ['rutland'], [], []);
    const empty = assembleCountryManifest('england', 'v1', ['rutland'], [], covEmpty);
    assert.equal(empty.status, 'EMPTY');
    assert.equal(empty.publishReady, false);

    const covFull = validateCountryCoverage('england', bounds, ['rutland', 'bristol'], ['rutland', 'bristol'], []);
    const full = assembleCountryManifest(
      'england',
      'v1',
      ['rutland', 'bristol'],
      [
        makeCheckpoint({ jobId: 'rutland', peakMemoryMb: 420 }),
        makeCheckpoint({
          jobId: 'bristol',
          peakMemoryMb: 890,
          featureCounts: { roads: 200, buildings: 100, transport: 10, natural: 20, places: 8, settlements: 1, total: 339 },
          chunkCount: 15,
        }),
      ],
      covFull
    );
    assert.equal(full.status, 'COMPLETE');
    assert.equal(full.publishReady, true);
    assert.equal(full.totals.totalFeatures, 512);
    assert.equal(full.totals.totalChunks, 23);
    assert.equal(full.totals.peakMemoryObservedMb, 890);
  });
});

describe('Phase 02.2 — Shortbread Archive Format Inspector', () => {
  it('accepts valid SQLite3 MBTiles magic bytes and enforces maplibre-visual-only usage', () => {
    const sqliteHeader = Buffer.from('SQLite format 3\0', 'ascii');
    const res = detectShortbreadFormatFromBytes(sqliteHeader, 'england-shortbread-1.0.mbtiles');
    assert.equal(res.kind, 'mbtiles');
    assert.equal(res.eligibleForPmTilesConvert, true);
    assert.equal(res.usage, 'maplibre-visual-only');
    assert.ok(res.recommendedCommand?.includes('pmtiles convert'));
  });

  it('rejects gzip tarballs and corrupt .mbtiles files from pmtiles convert', () => {
    const gzHeader = new Uint8Array([0x1f, 0x8b, 0x08, 0x00]);
    const gzRes = detectShortbreadFormatFromBytes(gzHeader, 'england-shortbread.tar.gz');
    assert.equal(gzRes.kind, 'tar-gz');
    assert.equal(gzRes.eligibleForPmTilesConvert, false);

    const badHeader = Buffer.from('NOT_A_SQLITE_DB!', 'ascii');
    const badRes = detectShortbreadFormatFromBytes(badHeader, 'corrupt-shortbread.mbtiles');
    assert.equal(badRes.kind, 'unknown');
    assert.equal(badRes.eligibleForPmTilesConvert, false);
    assert.ok(badRes.warnings.some((w) => w.includes('SQLite3 header magic')));
  });
});
