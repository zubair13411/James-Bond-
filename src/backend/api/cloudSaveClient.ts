/**
 * Project Atlas Phase 02 — Cloudflare Backend Client (D1 Cloud Saves & R2 Manifest)
 *
 * Gracefully degrades to Local Cache Mode / Sample OSM Mode when running inside
 * local Vite dev or before Cloudflare D1/R2 bindings are provisioned.
 * Keeps bearer session token strictly in JS memory (never localStorage).
 */

import type { SaveSlotPayload, WorldChunkData } from '../../shared/types/atlas';
import type {
  RegionReleaseManifest,
  WorldReleaseManifest,
  WorldStatusResponse,
} from '../../shared/types/worldContract';

export interface BackendHealthStatus {
  reachable: boolean;
  environment: string | null;
  d1Bound: boolean;
  r2Bound: boolean;
  staticWorldDataAvailable: boolean;
  manifestVersion: string | null;
}

export type PublishedWorldManifest = WorldReleaseManifest;

export interface CloudSaveSummary {
  slot_id: string;
  slot_number: number;
  label: string;
  region_id: 'england' | 'scotland';
  chunk_id: string;
  version: number;
  schema_version: string;
  payload_bytes: number;
  updated_at: string;
}

let inMemorySessionToken: string | null = null;

async function safeFetchJson<T>(
  url: string,
  init?: RequestInit
): Promise<{ ok: true; status: number; data: T } | { ok: false; status: number; error: string; body?: unknown }> {
  try {
    const res = await fetch(url, init);
    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.includes('application/json')) {
      return { ok: false, status: res.status, error: 'NON_JSON_RESPONSE' };
    }
    const body = (await res.json()) as unknown;
    if (!res.ok) {
      const errCode =
        body && typeof body === 'object' && 'error' in body
          ? String((body as { error: unknown }).error)
          : `HTTP_${res.status}`;
      return { ok: false, status: res.status, error: errCode, body };
    }
    return { ok: true, status: res.status, data: body as T };
  } catch {
    return { ok: false, status: 0, error: 'BACKEND_UNREACHABLE' };
  }
}

export async function probeBackendHealth(): Promise<BackendHealthStatus> {
  const [healthRes, worldStatusRes] = await Promise.all([
    safeFetchJson<{
      service?: string;
      environment?: string;
      d1Bound?: boolean;
      r2Bound?: boolean;
      manifestVersion?: string;
    }>('/api/health'),
    safeFetchJson<WorldStatusResponse>('/api/world/status'),
  ]);

  if (!healthRes.ok || healthRes.data.service !== 'project-atlas-api') {
    return {
      reachable: false,
      environment: null,
      d1Bound: false,
      r2Bound: false,
      staticWorldDataAvailable: false,
      manifestVersion: null,
    };
  }
  return {
    reachable: true,
    environment: healthRes.data.environment ?? null,
    d1Bound: Boolean(healthRes.data.d1Bound),
    r2Bound: Boolean(healthRes.data.r2Bound),
    staticWorldDataAvailable: worldStatusRes.ok && Boolean(worldStatusRes.data.staticWorldDataAvailable),
    manifestVersion: healthRes.data.manifestVersion ?? null,
  };
}

export async function fetchPublishedWorldManifest(): Promise<PublishedWorldManifest | null> {
  const res = await safeFetchJson<PublishedWorldManifest>('/api/world/manifest');
  if (!res.ok || !res.data?.regions) return null;
  return res.data;
}

export async function fetchWorldStatus(): Promise<WorldStatusResponse | null> {
  const res = await safeFetchJson<WorldStatusResponse>('/api/world/status');
  if (!res.ok || !res.data?.regions) return null;
  return res.data;
}

export async function fetchRegionManifest(regionId: 'england' | 'scotland'): Promise<RegionReleaseManifest | null> {
  const res = await safeFetchJson<RegionReleaseManifest>(`/api/world/regions/${regionId}/manifest`);
  if (!res.ok || !res.data?.chunks) return null;
  return res.data;
}

export async function fetchRemoteWorldChunk(chunkApiUrl: string): Promise<WorldChunkData | null> {
  // Full R2 and legacy releases use the Worker API. R2-free releases point to
  // immutable JSON files under /_world-data/, which Cloudflare serves directly
  // without invoking the Worker for every streamed chunk.
  if (
    !chunkApiUrl.startsWith('/api/world/chunks/') &&
    !chunkApiUrl.startsWith('/_world-data/')
  ) return null;
  const res = await safeFetchJson<WorldChunkData>(chunkApiUrl);
  if (!res.ok || !res.data?.chunkId || !Array.isArray(res.data.buildings)) return null;
  return res.data;
}

function authHeaders(): HeadersInit {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'project-atlas-client',
  };
  if (inMemorySessionToken) {
    headers.Authorization = `Bearer ${inMemorySessionToken}`;
  }
  return headers;
}

export async function ensureGuestCloudSession(): Promise<{ ok: boolean; error?: string }> {
  if (inMemorySessionToken) return { ok: true };
  const res = await safeFetchJson<{ token: string }>('/api/player/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'project-atlas-client' },
    credentials: 'include',
  });
  if (!res.ok || !res.data?.token) {
    return { ok: false, error: res.ok ? 'MISSING_TOKEN' : res.error };
  }
  inMemorySessionToken = res.data.token;
  return { ok: true };
}

export async function listCloudSaves(): Promise<CloudSaveSummary[] | null> {
  const session = await ensureGuestCloudSession();
  if (!session.ok) return null;
  const res = await safeFetchJson<{ saves: CloudSaveSummary[] }>('/api/player/saves', {
    method: 'GET',
    headers: authHeaders(),
    credentials: 'include',
  });
  if (!res.ok) return null;
  return res.data.saves;
}

export async function pushCloudSave(
  save: SaveSlotPayload,
  expectedVersion?: number | null
): Promise<
  | { ok: true; slotId: string; version: number; updatedAt: string }
  | { ok: false; conflict: boolean; error: string; currentVersion?: number }
> {
  const session = await ensureGuestCloudSession();
  if (!session.ok) {
    return { ok: false, conflict: false, error: session.error ?? 'SESSION_FAILED' };
  }
  const res = await safeFetchJson<{ slotId: string; version: number; updatedAt: string }>(
    '/api/player/saves',
    {
      method: 'POST',
      headers: authHeaders(),
      credentials: 'include',
      body: JSON.stringify({
        slotNumber: save.slotNumber,
        label: save.label,
        regionId: save.regionId,
        chunkId: save.chunkId,
        position: save.position,
        schemaVersion: save.schemaVersion,
        expectedVersion: expectedVersion ?? null,
        payload: save,
      }),
    }
  );
  if (!res.ok) {
    const conflictVersion =
      res.status === 409 && res.body && typeof res.body === 'object' && 'currentVersion' in res.body
        ? Number((res.body as { currentVersion: unknown }).currentVersion)
        : undefined;
    return { ok: false, conflict: res.status === 409, error: res.error, currentVersion: conflictVersion };
  }
  return { ok: true, ...res.data };
}

export async function deleteCloudSave(slotId: string): Promise<boolean> {
  const session = await ensureGuestCloudSession();
  if (!session.ok) return false;
  const res = await safeFetchJson<{ deleted: boolean }>(`/api/player/saves/${encodeURIComponent(slotId)}`, {
    method: 'DELETE',
    headers: authHeaders(),
    credentials: 'include',
  });
  return res.ok && res.data.deleted;
}
