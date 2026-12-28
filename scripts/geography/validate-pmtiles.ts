/**
 * Project Atlas Phase 02 — PMTiles v3 Binary Header Validator
 *
 * Inspects actual PMTiles archive bytes (magic header, spec version, root dir,
 * bounds, zoom levels, tile count, SHA-256 checksum) without loading the entire
 * multi-gigabyte archive into memory.
 */

import fs from 'node:fs';
import crypto from 'node:crypto';

export interface PmTilesValidationResult {
  valid: boolean;
  filePath: string;
  sizeBytes: number;
  specVersion?: number;
  minZoom?: number;
  maxZoom?: number;
  clustered?: boolean;
  addressedTilesCount?: string;
  tileEntriesCount?: string;
  bounds?: { minLon: number; minLat: number; maxLon: number; maxLat: number };
  sha256?: string;
  error?: string;
}

/**
 * Validates the 127-byte PMTiles v3 binary header directly from a file descriptor
 * (or raw Uint8Array in unit tests).
 */
export function validatePmTilesHeaderBytes(header: Uint8Array, sizeBytes: number, filePath = 'memory'): PmTilesValidationResult {
  if (header.length < 127) {
    return { valid: false, filePath, sizeBytes, error: 'Header shorter than 127 bytes (truncated or invalid PMTiles)' };
  }
  const magic = Buffer.from(header.subarray(0, 7)).toString('ascii');
  if (magic !== 'PMTiles') {
    return { valid: false, filePath, sizeBytes, error: `Invalid magic bytes "${magic}" (expected "PMTiles")` };
  }
  const specVersion = header[7];
  if (specVersion !== 3) {
    return { valid: false, filePath, sizeBytes, specVersion, error: `Unsupported PMTiles spec version ${specVersion} (expected 3)` };
  }

  const dv = new DataView(header.buffer, header.byteOffset, header.byteLength);
  const addressedTiles = dv.getBigUint64(64, true);
  const tileEntries = dv.getBigUint64(72, true);
  const clustered = header[96] === 1;
  const minZoom = header[100];
  const maxZoom = header[101];
  const minLon = dv.getInt32(102, true) / 1e7;
  const minLat = dv.getInt32(106, true) / 1e7;
  const maxLon = dv.getInt32(110, true) / 1e7;
  const maxLat = dv.getInt32(114, true) / 1e7;

  if (minZoom > maxZoom) {
    return { valid: false, filePath, sizeBytes, specVersion, minZoom, maxZoom, error: 'Invalid zoom range (minZoom > maxZoom)' };
  }

  return {
    valid: true,
    filePath,
    sizeBytes,
    specVersion,
    minZoom,
    maxZoom,
    clustered,
    addressedTilesCount: addressedTiles.toString(),
    tileEntriesCount: tileEntries.toString(),
    bounds: { minLon, minLat, maxLon, maxLat },
  };
}

export async function validatePmTilesFile(filePath: string): Promise<PmTilesValidationResult> {
  if (!fs.existsSync(filePath)) {
    return { valid: false, filePath, sizeBytes: 0, error: 'File does not exist' };
  }
  const stat = fs.statSync(filePath);
  if (stat.size < 127) {
    return { valid: false, filePath, sizeBytes: stat.size, error: 'File smaller than PMTiles v3 header' };
  }
  const fd = fs.openSync(filePath, 'r');
  const buf = Buffer.alloc(127);
  fs.readSync(fd, buf, 0, 127, 0);
  fs.closeSync(fd);

  const parsed = validatePmTilesHeaderBytes(buf, stat.size, filePath);
  if (!parsed.valid) return parsed;

  // Stream SHA-256 checksum
  const hash = crypto.createHash('sha256');
  const stream = fs.createReadStream(filePath);
  for await (const chunk of stream) {
    hash.update(chunk);
  }
  return { ...parsed, sha256: hash.digest('hex') };
}

const isEntry = process.argv[1]?.includes('validate-pmtiles');
if (isEntry) {
  const file = process.argv[2];
  if (!file) {
    console.error('Usage: npx tsx scripts/geography/validate-pmtiles.ts <archive.pmtiles>');
    process.exit(1);
  }
  validatePmTilesFile(file).then((res) => {
    console.log(JSON.stringify(res, null, 2));
    if (!res.valid) process.exit(1);
  });
}
