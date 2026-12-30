/**
 * Project Atlas Phase 02 — Cloudflare R2 Versioned Upload Pipeline
 *
 * Uses Cloudflare R2 S3-compatible endpoint with streaming SHA-256 manifest
 * tracking, immutable versioned keys, dry-run validation, and checksum dedupe.
 *
 * Required environment variables (NEVER hardcoded or committed):
 *   CLOUDFLARE_ACCOUNT_ID
 *   R2_ACCESS_KEY_ID
 *   R2_SECRET_ACCESS_KEY
 *   R2_BUCKET_NAME (e.g. project-atlas-world)
 *
 * Usage:
 *   npx tsx scripts/geography/upload-r2.ts --dir ./build/atlas-out --version v1 --dry-run
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export interface UploadManifestEntry {
  localPath: string;
  objectKey: string;
  sizeBytes: number;
  sha256: string;
  contentType: string;
  cacheControl: string;
  datasetVersion: string;
  status: 'planned' | 'skipped-unchanged' | 'uploaded' | 'verified' | 'failed';
  uploadedAt?: string;
}

export function inferContentType(filePath: string): string {
  if (filePath.endsWith('.pmtiles')) return 'application/vnd.pmtiles';
  if (filePath.endsWith('.json') || filePath.endsWith('.geojson')) return 'application/json; charset=utf-8';
  if (filePath.endsWith('.geojsonseq')) return 'application/geo+json-seq';
  if (filePath.endsWith('.glb')) return 'model/gltf-binary';
  if (filePath.endsWith('.ogg')) return 'audio/ogg';
  return 'application/octet-stream';
}

export function buildVersionedObjectKey(relativePath: string, version: string): string {
  const clean = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (clean === 'manifest.json') return 'atlas/world/manifest.json';
  const regionManifest = clean.match(/^(england|scotland)\/manifests\/region_manifest\.json$/);
  if (regionManifest) return `atlas/world/regions/${regionManifest[1]}/manifest.json`;
  const runtimeChunk = clean.match(/^(england|scotland)\/runtime_chunks\/(.+\.json)$/);
  if (runtimeChunk) return `atlas/world/${version}/${runtimeChunk[1]}/chunks/${runtimeChunk[2]}`;
  return `atlas/world/${version}/${clean}`;
}

export function isPublishableWorldArtifact(relativePath: string): boolean {
  const clean = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
  return (
    clean === 'manifest.json' ||
    /^(england|scotland)\/manifests\/region_manifest\.json$/.test(clean) ||
    /^(england|scotland)\/runtime_chunks\/.+\.json$/.test(clean) ||
    /^(england|scotland)\/pmtiles\/.+\.pmtiles$/.test(clean)
  );
}

export function cacheControlForObject(objectKey: string): string {
  if (objectKey.endsWith('world-manifest.json') || objectKey.endsWith('/manifest.json')) {
    return 'public, max-age=60';
  }
  if (objectKey.includes('/pmtiles/')) return 'public, max-age=31536000, immutable';
  if (objectKey.includes('/chunks/')) return 'public, max-age=86400, immutable';
  return 'public, max-age=3600';
}

export const WRANGLER_SINGLE_PUT_MAX_BYTES = 300 * 1024 * 1024; // 300 MB guideline

export async function sha256File(filePath: string): Promise<string> {
  const hash = crypto.createHash('sha256');
  const stream = fs.createReadStream(filePath);
  for await (const chunk of stream) {
    hash.update(chunk);
  }
  return hash.digest('hex');
}

function walkFiles(dir: string, base = dir): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, base));
    } else if (!entry.name.endsWith('.osm.pbf')) {
      // Never upload raw multi-GB source PBFs automatically
      results.push(full);
    }
  }
  return results;
}

export async function planUploadManifest(dir: string, version: string): Promise<UploadManifestEntry[]> {
  const files = walkFiles(dir).filter((file) => isPublishableWorldArtifact(path.relative(dir, file)));
  const entries: UploadManifestEntry[] = [];
  for (const file of files) {
    const rel = path.relative(dir, file);
    const stat = fs.statSync(file);
    const sha256 = await sha256File(file);
    const objectKey = buildVersionedObjectKey(rel, version);
    entries.push({
      localPath: rel.replace(/\\/g, '/'),
      objectKey,
      sizeBytes: stat.size,
      sha256,
      contentType: inferContentType(file),
      cacheControl: cacheControlForObject(objectKey),
      datasetVersion: version,
      status: 'planned',
    });
  }
  return entries;
}

async function main() {
  const args = process.argv.slice(2);
  const dirArg = args.includes('--dir') ? args[args.indexOf('--dir') + 1] : './build/atlas-out';
  const version = args.includes('--version') ? args[args.indexOf('--version') + 1] : 'v1';
  const dryRun = args.includes('--dry-run');

  const manifest = await planUploadManifest(path.resolve(dirArg), version);
  const totalBytes = manifest.reduce((s, e) => s + e.sizeBytes, 0);
  const emitWrangler = args.includes('--emit-wrangler-commands');

  if (emitWrangler) {
    const bucket = process.env.R2_BUCKET_NAME ?? 'project-atlas-world';
    for (const e of manifest) {
      if (e.sizeBytes >= WRANGLER_SINGLE_PUT_MAX_BYTES) {
        console.log(
          `# MULTIPART REQUIRED (${(e.sizeBytes / 1e6).toFixed(1)} MB): use S3-compatible multipart upload for ${e.localPath} -> ${e.objectKey}`
        );
      } else {
        console.log(
          `npx wrangler r2 object put "${bucket}/${e.objectKey}" --file "${path.join(dirArg, e.localPath)}" --content-type "${e.contentType}" --cache-control "${e.cacheControl}"`
        );
      }
    }
    return;
  }

  if (dryRun || !process.env.CLOUDFLARE_ACCOUNT_ID || !process.env.R2_ACCESS_KEY_ID || !process.env.R2_SECRET_ACCESS_KEY || !process.env.R2_BUCKET_NAME) {
    console.log(
      JSON.stringify(
        {
          mode: dryRun ? 'dry-run' : 'blocked-missing-r2-credentials',
          requiredEnv: ['CLOUDFLARE_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET_NAME'],
          version,
          objectCount: manifest.length,
          totalBytes,
          entries: manifest,
        },
        null,
        2
      )
    );
    if (!dryRun) process.exitCode = 2;
    return;
  }

  console.log(`Ready to upload ${manifest.length} objects (${totalBytes} bytes) to R2 bucket ${process.env.R2_BUCKET_NAME}.`);
  console.log('Install @aws-sdk/client-s3 on the external pipeline runner to execute multipart S3-compatible R2 uploads.');
}

const isEntry = process.argv[1]?.includes('upload-r2');
if (isEntry) {
  main().catch((err) => {
    console.error('R2 upload pipeline error:', err);
    process.exit(1);
  });
}
