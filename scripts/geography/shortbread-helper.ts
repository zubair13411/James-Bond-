/**
 * Project Atlas Phase 02.2 — Shortbread Archive Format Inspector & Conversion Contract
 *
 * Detects the actual archive format from magic bytes & file path before running
 * any conversion:
 *  - SQLite3 / MBTiles -> eligible for `pmtiles convert INPUT.mbtiles OUTPUT.pmtiles`
 *  - Gzip / TAR.GZ -> do NOT force MBTiles conversion; extract & inspect tile tree
 *  - Directory -> serve/pack explicitly as vector tile tree
 *
 * Reminder: Shortbread vector tiles are strictly for the MapLibre visual map layer,
 * NOT canonical OSM gameplay records (buildings/tags/interiors/collision).
 */

import fs from 'node:fs';

export type ShortbreadArchiveKind = 'mbtiles' | 'tar-gz' | 'tile-directory' | 'unknown';

export interface ShortbreadInspectionResult {
  kind: ShortbreadArchiveKind;
  eligibleForPmTilesConvert: boolean;
  recommendedCommand: string | null;
  usage: 'maplibre-visual-only';
  warnings: string[];
}

const SQLITE_MAGIC = 'SQLite format 3\u0000';

export function detectShortbreadFormatFromBytes(
  header: Uint8Array,
  fileName: string
): ShortbreadInspectionResult {
  const lower = fileName.toLowerCase();
  const warnings = [
    'Shortbread tiles are for MapLibre visualization ONLY and must not replace canonical OSM gameplay records.',
  ];

  // Check SQLite3 magic header (16 bytes)
  if (header.length >= 16) {
    const ascii = String.fromCharCode(...header.subarray(0, 16));
    if (ascii === SQLITE_MAGIC) {
      return {
        kind: 'mbtiles',
        eligibleForPmTilesConvert: true,
        recommendedCommand: `pmtiles convert "${fileName}" "${fileName.replace(/\.mbtiles$/i, '')}.pmtiles"`,
        usage: 'maplibre-visual-only',
        warnings,
      };
    }
  }

  // Check gzip magic bytes (0x1f, 0x8b)
  if (header.length >= 2 && header[0] === 0x1f && header[1] === 0x8b) {
    warnings.push('Archive is gzip-compressed (likely .tar.gz); do not pass directly to `pmtiles convert`.');
    return {
      kind: 'tar-gz',
      eligibleForPmTilesConvert: false,
      recommendedCommand: null,
      usage: 'maplibre-visual-only',
      warnings,
    };
  }

  if (lower.endsWith('.mbtiles')) {
    warnings.push('File extension is .mbtiles but SQLite3 header magic was not detected (corrupt or incomplete download).');
    return {
      kind: 'unknown',
      eligibleForPmTilesConvert: false,
      recommendedCommand: null,
      usage: 'maplibre-visual-only',
      warnings,
    };
  }

  warnings.push('Unrecognized Shortbread archive format; inspect file manually before conversion.');
  return {
    kind: 'unknown',
    eligibleForPmTilesConvert: false,
    recommendedCommand: null,
    usage: 'maplibre-visual-only',
    warnings,
  };
}

export function inspectShortbreadPath(targetPath: string): ShortbreadInspectionResult {
  if (!fs.existsSync(targetPath)) {
    return {
      kind: 'unknown',
      eligibleForPmTilesConvert: false,
      recommendedCommand: null,
      usage: 'maplibre-visual-only',
      warnings: [`Path not found: ${targetPath}`],
    };
  }
  const stat = fs.statSync(targetPath);
  if (stat.isDirectory()) {
    return {
      kind: 'tile-directory',
      eligibleForPmTilesConvert: false,
      recommendedCommand: null,
      usage: 'maplibre-visual-only',
      warnings: [
        'Directory of vector tiles detected; do not force `pmtiles convert` directly on a directory.',
        'Serve via static R2 prefix or pack according to tile spec after confirming metadata.json.',
      ],
    };
  }
  const fd = fs.openSync(targetPath, 'r');
  const buf = Buffer.alloc(16);
  fs.readSync(fd, buf, 0, 16, 0);
  fs.closeSync(fd);
  return detectShortbreadFormatFromBytes(buf, targetPath);
}

const isEntry = process.argv[1]?.includes('shortbread-helper');
if (isEntry) {
  const target = process.argv[2];
  if (!target) {
    console.error('Usage: npx tsx scripts/geography/shortbread-helper.ts <archive-or-dir>');
    process.exit(1);
  }
  const res = inspectShortbreadPath(target);
  console.log(JSON.stringify(res, null, 2));
  if (!res.eligibleForPmTilesConvert && res.kind === 'unknown') process.exit(1);
}
