/**
 * Project Atlas Phase 02.2 — Checkpoint Ledger, Resource Safety & Country Manifest Assembler
 *
 * Supports restartable, one-region-at-a-time processing:
 *  - Atomic checkpoint writes (tmp + rename) so failures never corrupt validated outputs
 *  - Skip already validated regions whose source checksum matches
 *  - Retry failed or interrupted regions cleanly
 *  - Conservative RAM / disk / Docker memory safety gate
 *  - Authoritative country-level manifest only marked COMPLETE when every required
 *    region passes validation and coverage checks report zero gaps
 */

import fs from 'node:fs';
import path from 'node:path';
import type { CoverageBoundaryCheckResult } from './geofabrik-catalogue';

export type JobStatus =
  | 'pending'
  | 'downloading'
  | 'validating'
  | 'processing'
  | 'completed'
  | 'failed'
  | 'skipped-valid';

export interface RegionCheckpointRecord {
  jobId: string;
  country: 'england' | 'scotland';
  sourceUrl: string;
  sourceVersion: string;
  sourceMd5: string | null;
  sourceSha256: string | null;
  inputByteSize: number;
  status: JobStatus;
  processedAt: string;
  toolVersions: Record<string, string>;
  outputFiles: Array<{ path: string; sizeBytes: number; sha256: string }>;
  featureCounts: {
    roads: number;
    buildings: number;
    transport: number;
    natural: number;
    places: number;
    settlements: number;
    total: number;
  };
  chunkCount: number;
  peakMemoryMb: number | null;
  failureDetails: string | null;
  attempts: number;
}

export interface ResourceSafetyInput {
  availableRamMb: number;
  freeDiskGb: number;
  dockerMemoryLimitMb?: number | null;
  minRamMb: number;
  minDiskGb: number;
}

export interface ResourceSafetyResult {
  safe: boolean;
  effectiveRamMb: number;
  reasons: string[];
}

export function evaluateResourceSafety(input: ResourceSafetyInput): ResourceSafetyResult {
  const effectiveRamMb =
    typeof input.dockerMemoryLimitMb === 'number' && input.dockerMemoryLimitMb > 0
      ? Math.min(input.availableRamMb, input.dockerMemoryLimitMb)
      : input.availableRamMb;

  const reasons: string[] = [];
  if (effectiveRamMb < input.minRamMb) {
    reasons.push(
      `Effective RAM ${effectiveRamMb} MB is below required safety threshold ${input.minRamMb} MB.`
    );
  }
  if (input.freeDiskGb < input.minDiskGb) {
    reasons.push(
      `Free disk ${input.freeDiskGb.toFixed(1)} GB is below required safety threshold ${input.minDiskGb} GB.`
    );
  }
  return {
    safe: reasons.length === 0,
    effectiveRamMb,
    reasons,
  };
}

export function sanitizeJobId(jobId: string): string | null {
  if (!/^[a-z0-9][a-z0-9\-_]{1,80}$/i.test(jobId)) return null;
  return jobId.toLowerCase();
}

export function checkpointFilePath(processingRoot: string, country: 'england' | 'scotland', jobId: string): string {
  const safeId = sanitizeJobId(jobId);
  if (!safeId) throw new Error(`Invalid jobId: ${jobId}`);
  return path.join(processingRoot, country, 'checkpoints', `${safeId}.checkpoint.json`);
}

export function writeCheckpointAtomic(
  processingRoot: string,
  record: RegionCheckpointRecord
): string {
  const dest = checkpointFilePath(processingRoot, record.country, record.jobId);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const tmp = `${dest}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(record, null, 2), 'utf8');
  fs.renameSync(tmp, dest);
  return dest;
}

export function readCheckpoint(
  processingRoot: string,
  country: 'england' | 'scotland',
  jobId: string
): RegionCheckpointRecord | null {
  const dest = checkpointFilePath(processingRoot, country, jobId);
  if (!fs.existsSync(dest)) return null;
  try {
    return JSON.parse(fs.readFileSync(dest, 'utf8')) as RegionCheckpointRecord;
  } catch {
    return null;
  }
}

export function listCheckpoints(
  processingRoot: string,
  country: 'england' | 'scotland'
): RegionCheckpointRecord[] {
  const dir = path.join(processingRoot, country, 'checkpoints');
  if (!fs.existsSync(dir)) return [];
  const records: RegionCheckpointRecord[] = [];
  for (const name of fs.readdirSync(dir).sort()) {
    if (!name.endsWith('.checkpoint.json')) continue;
    try {
      records.push(JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')) as RegionCheckpointRecord);
    } catch {
      // Ignore corrupt partial files safely
    }
  }
  return records;
}

export function shouldSkipCompletedJob(
  existing: RegionCheckpointRecord | null,
  expectedSourceMd5: string | null,
  outputMustExist = false
): boolean {
  if (!existing) return false;
  if (existing.status !== 'completed' && existing.status !== 'skipped-valid') return false;
  if (expectedSourceMd5 && existing.sourceMd5 && existing.sourceMd5.toLowerCase() !== expectedSourceMd5.toLowerCase()) {
    return false;
  }
  if (outputMustExist && existing.outputFiles.length > 0) {
    return existing.outputFiles.every((f) => fs.existsSync(f.path));
  }
  return true;
}

export function shouldRetryJob(existing: RegionCheckpointRecord | null): boolean {
  if (!existing) return true;
  return (
    existing.status === 'pending' ||
    existing.status === 'failed' ||
    existing.status === 'downloading' ||
    existing.status === 'validating' ||
    existing.status === 'processing'
  );
}

export interface CountryDatasetManifest {
  country: 'england' | 'scotland';
  datasetVersion: string;
  generatedAt: string;
  status: 'COMPLETE' | 'PARTIAL' | 'EMPTY';
  publishReady: boolean;
  totalRequiredJobs: number;
  completedJobs: number;
  failedJobs: string[];
  missingJobs: string[];
  totals: {
    roads: number;
    buildings: number;
    transport: number;
    natural: number;
    places: number;
    settlements: number;
    totalFeatures: number;
    totalChunks: number;
    peakMemoryObservedMb: number | null;
  };
  coverage: CoverageBoundaryCheckResult;
  jobs: Array<{
    jobId: string;
    status: JobStatus;
    sourceMd5: string | null;
    chunkCount: number;
    totalFeatures: number;
    peakMemoryMb: number | null;
  }>;
}

export function assembleCountryManifest(
  country: 'england' | 'scotland',
  datasetVersion: string,
  requiredJobIds: string[],
  checkpoints: RegionCheckpointRecord[],
  coverage: CoverageBoundaryCheckResult
): CountryDatasetManifest {
  const byId = new Map<string, RegionCheckpointRecord>();
  for (const cp of checkpoints) byId.set(cp.jobId.toLowerCase(), cp);

  const totals = {
    roads: 0,
    buildings: 0,
    transport: 0,
    natural: 0,
    places: 0,
    settlements: 0,
    totalFeatures: 0,
    totalChunks: 0,
    peakMemoryObservedMb: null as number | null,
  };

  const completedIds: string[] = [];
  const failedIds: string[] = [];
  const missingIds: string[] = [];
  const jobs: CountryDatasetManifest['jobs'] = [];

  for (const rawId of requiredJobIds) {
    const id = rawId.toLowerCase();
    const cp = byId.get(id);
    if (!cp) {
      missingIds.push(id);
      jobs.push({ jobId: id, status: 'pending', sourceMd5: null, chunkCount: 0, totalFeatures: 0, peakMemoryMb: null });
      continue;
    }
    if (cp.status === 'completed' || cp.status === 'skipped-valid') {
      completedIds.push(id);
      totals.roads += cp.featureCounts.roads;
      totals.buildings += cp.featureCounts.buildings;
      totals.transport += cp.featureCounts.transport;
      totals.natural += cp.featureCounts.natural;
      totals.places += cp.featureCounts.places;
      totals.settlements += cp.featureCounts.settlements;
      totals.totalFeatures += cp.featureCounts.total;
      totals.totalChunks += cp.chunkCount;
      if (typeof cp.peakMemoryMb === 'number') {
        totals.peakMemoryObservedMb =
          totals.peakMemoryObservedMb === null
            ? cp.peakMemoryMb
            : Math.max(totals.peakMemoryObservedMb, cp.peakMemoryMb);
      }
    } else if (cp.status === 'failed') {
      failedIds.push(id);
      missingIds.push(id);
    } else {
      missingIds.push(id);
    }
    jobs.push({
      jobId: id,
      status: cp.status,
      sourceMd5: cp.sourceMd5,
      chunkCount: cp.chunkCount,
      totalFeatures: cp.featureCounts.total,
      peakMemoryMb: cp.peakMemoryMb,
    });
  }

  const allComplete =
    requiredJobIds.length > 0 &&
    missingIds.length === 0 &&
    failedIds.length === 0 &&
    coverage.complete;

  const status: CountryDatasetManifest['status'] =
    completedIds.length === 0 ? 'EMPTY' : allComplete ? 'COMPLETE' : 'PARTIAL';

  return {
    country,
    datasetVersion,
    generatedAt: new Date().toISOString(),
    status,
    publishReady: allComplete,
    totalRequiredJobs: requiredJobIds.length,
    completedJobs: completedIds.length,
    failedJobs: failedIds,
    missingJobs: missingIds,
    totals,
    coverage,
    jobs,
  };
}
