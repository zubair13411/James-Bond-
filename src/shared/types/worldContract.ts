/**
 * JAMES BOND — End-to-End World Data Contract (Phase 02.3)
 *
 * Single typed contract connecting:
 *   regional processing scripts -> canonical manifests -> local/remote R2 ->
 *   Cloudflare Worker APIs -> MapLibre GL JS -> Three.js AtlasEngine.
 *
 * Pure TypeScript (zero Node built-ins) so it works identically in Workers,
 * Vite/browser bundles, Node scripts, and unit tests.
 */

export type WorldLifecycleStatus =
  | 'NOT_STARTED'
  | 'PROCESSING'
  | 'VALIDATING'
  | 'READY_LOCAL'
  | 'UPLOADING'
  | 'PUBLISHED'
  | 'FAILED';

export type WorldSourceMode = 'SAMPLE_OSM' | 'LOCAL_FULL_DATA' | 'PUBLISHED_WORLD';

export interface WorldBounds {
  south: number;
  west: number;
  north: number;
  east: number;
}

export interface FeatureCountsSummary {
  buildings: number;
  enterableBuildings?: number;
  roads: number;
  railways?: number;
  transport?: number;
  greenAreas?: number;
  waterAreas?: number;
  natural?: number;
  pois?: number;
  places?: number;
  settlements?: number;
  total: number;
}

export interface PmtilesAssetEntry {
  regionId: 'england' | 'scotland';
  assetKind: 'custom-osm' | 'shortbread-visual-only';
  pmtilesUrl: string;
  r2Key: string;
  sizeBytes: number;
  sha256: string;
  sourceTimestamp: string;
  minZoom?: number;
  maxZoom?: number;
  vectorLayers?: string[];
  publicationState: WorldLifecycleStatus;
}

export interface ChunkManifestEntry {
  chunkId: string;
  regionId: 'england' | 'scotland';
  city?: string;
  district?: string;
  displayName?: string;
  bounds: WorldBounds;
  r2Key: string;
  apiUrl: string;
  sha256?: string;
  sizeBytes?: number;
  counts: FeatureCountsSummary;
  processingState: WorldLifecycleStatus;
}

export interface RegionReleaseManifest {
  manifestVersion: string;
  worldVersion: string;
  regionId: 'england' | 'scotland';
  datasetVersion: string;
  sourceTimestamp: string;
  sourceLicence: string;
  attribution: string;
  bounds: WorldBounds;
  processingState: WorldLifecycleStatus;
  publicationState: WorldLifecycleStatus;
  coverageComplete: boolean;
  featureCounts: FeatureCountsSummary;
  chunks: ChunkManifestEntry[];
  pmtilesAssets: PmtilesAssetEntry[];
  updatedAt: string;
}

export interface WorldReleaseManifest {
  schemaVersion: '2.3.0';
  worldVersion: string;
  version: string; // Backward-compatible alias for Phase 02 clients
  sourceMode: WorldSourceMode;
  sourceLicence: string;
  attribution: string;
  updatedAt: string;
  regions: {
    england?: {
      pmtilesUrl: string;
      sha256?: string;
      sourceTimestamp?: string;
      datasetVersion?: string;
      processingState?: WorldLifecycleStatus;
      publicationState?: WorldLifecycleStatus;
      bounds?: WorldBounds;
      featureCounts?: FeatureCountsSummary;
      chunksCount?: number;
      regionManifestUrl?: string;
      assetKind?: 'custom-osm' | 'shortbread-visual-only';
    };
    scotland?: {
      pmtilesUrl: string;
      sha256?: string;
      sourceTimestamp?: string;
      datasetVersion?: string;
      processingState?: WorldLifecycleStatus;
      publicationState?: WorldLifecycleStatus;
      bounds?: WorldBounds;
      featureCounts?: FeatureCountsSummary;
      chunksCount?: number;
      regionManifestUrl?: string;
      assetKind?: 'custom-osm' | 'shortbread-visual-only';
    };
  };
}

export interface WorldStatusResponse {
  environment: string;
  sourceMode: WorldSourceMode;
  d1Bound: boolean;
  r2Bound: boolean;
  /** True when release JSON chunks are bundled with the Worker static assets. */
  staticWorldDataAvailable?: boolean;
  /** Distinguishes R2, Worker static assets, and the bundled sample fallback. */
  worldDataStorage?: 'r2' | 'static-assets' | 'sample';
  manifestAvailable: boolean;
  manifestVersion: string | null;
  regions: Array<{
    regionId: 'england' | 'scotland';
    processingState: WorldLifecycleStatus;
    publicationState: WorldLifecycleStatus;
    pmtilesAvailable: boolean;
    chunksCount: number;
  }>;
  attribution: string;
}

export const WORLD_LIFECYCLE_STATUSES: ReadonlySet<string> = new Set<WorldLifecycleStatus>([
  'NOT_STARTED',
  'PROCESSING',
  'VALIDATING',
  'READY_LOCAL',
  'UPLOADING',
  'PUBLISHED',
  'FAILED',
]);

export function isValidRegionId(raw: string): raw is 'england' | 'scotland' {
  return raw === 'england' || raw === 'scotland';
}

export function isValidWorldReleaseManifest(raw: unknown): raw is WorldReleaseManifest {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.version !== 'string' || !obj.version.trim()) return false;
  if (!obj.regions || typeof obj.regions !== 'object') return false;
  return true;
}

export function isValidRegionReleaseManifest(raw: unknown): raw is RegionReleaseManifest {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  if (!isValidRegionId(String(obj.regionId ?? ''))) return false;
  if (typeof obj.datasetVersion !== 'string' || !obj.datasetVersion.trim()) return false;
  if (!WORLD_LIFECYCLE_STATUSES.has(String(obj.processingState ?? ''))) return false;
  if (!WORLD_LIFECYCLE_STATUSES.has(String(obj.publicationState ?? ''))) return false;
  if (!Array.isArray(obj.chunks) || !Array.isArray(obj.pmtilesAssets)) return false;
  return true;
}
