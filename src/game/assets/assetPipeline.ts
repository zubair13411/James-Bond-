import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinnedScene } from 'three/addons/utils/SkeletonUtils.js';

export type AssetCategory =
  | 'building'
  | 'street-furniture'
  | 'vegetation'
  | 'vehicle'
  | 'prop'
  | 'environment'
  | 'character';

export interface AssetProvenance {
  source: string;
  author: string;
  license: 'CC0-1.0' | 'CC-BY-4.0' | 'MIT' | 'PROPRIETARY-ORIGINAL' | 'PROCEDURAL-IN-ENGINE';
  licenseUrl?: string;
  verifiedOriginal: boolean;
}

export interface AssetManifestEntry {
  id: string;
  category: AssetCategory;
  url: string | null; // null means procedural fallback is canonical
  fallbackKind: 'lamp' | 'tree' | 'bench' | 'bollard' | 'sedan' | 'generic';
  lodDistances?: [number, number, number];
  provenance: AssetProvenance;
}

export interface AssetLoadProgress {
  loaded: number;
  total: number;
  activeAssetId: string | null;
}

export interface AssetLoadResult {
  id: string;
  object: THREE.Object3D;
  source: 'gltf' | 'procedural-fallback';
  attempts: number;
  animations?: THREE.AnimationClip[];
  error?: string;
}

export interface AssetPipelineStats {
  registeredCount: number;
  cachedGltfCount: number;
  failedCount: number;
  inFlightCount: number;
  disposed: boolean;
}

export const DEFAULT_ASSET_MANIFEST: readonly AssetManifestEntry[] = [
  {
    id: 'prop-victorian-lamp',
    category: 'street-furniture',
    url: null,
    fallbackKind: 'lamp',
    lodDistances: [28, 70, 160],
    provenance: {
      source: 'Procedural in-engine streetlamp assembly',
      author: 'Engine Asset System',
      license: 'PROCEDURAL-IN-ENGINE',
      verifiedOriginal: true,
    },
  },
  {
    id: 'prop-london-plane-tree',
    category: 'vegetation',
    url: null,
    fallbackKind: 'tree',
    lodDistances: [35, 85, 220],
    provenance: {
      source: 'Procedural multi-tier canopy tree',
      author: 'Engine Asset System',
      license: 'PROCEDURAL-IN-ENGINE',
      verifiedOriginal: true,
    },
  },
  {
    id: 'prop-park-bench',
    category: 'street-furniture',
    url: null,
    fallbackKind: 'bench',
    lodDistances: [20, 55, 120],
    provenance: {
      source: 'Procedural timber and cast-iron bench',
      author: 'Engine Asset System',
      license: 'PROCEDURAL-IN-ENGINE',
      verifiedOriginal: true,
    },
  },
  {
    id: 'prop-cast-iron-bollard',
    category: 'street-furniture',
    url: null,
    fallbackKind: 'bollard',
    lodDistances: [18, 45, 95],
    provenance: {
      source: 'Procedural Whitehall cast-iron bollard',
      author: 'Engine Asset System',
      license: 'PROCEDURAL-IN-ENGINE',
      verifiedOriginal: true,
    },
  },
  {
    id: 'character-realistic-man',
    category: 'character',
    url: 'https://mint.gg/free-3d-models/download/realistic-man.glb',
    fallbackKind: 'generic',
    lodDistances: [22, 58, 140],
    provenance: {
      source: 'Mint Free 3D Library — Realistic Man',
      author: 'Mint',
      license: 'CC0-1.0',
      licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
      verifiedOriginal: true,
    },
  },
  {
    id: 'character-realistic-woman',
    category: 'character',
    url: 'https://mint.gg/free-3d-models/download/realistic-woman.glb',
    fallbackKind: 'generic',
    lodDistances: [22, 58, 140],
    provenance: {
      source: 'Mint Free 3D Library — Realistic Woman',
      author: 'Mint',
      license: 'CC0-1.0',
      licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
      verifiedOriginal: true,
    },
  },
  {
    id: 'vehicle-realistic-modern-sedan',
    category: 'vehicle',
    url: 'https://cdn.mint.gg/owned-artifacts/a60a5a2cef62fb81063937cdadca51d8dce06bd6f2336c466f22bbfd9282a922',
    fallbackKind: 'sedan',
    lodDistances: [32, 88, 150],
    provenance: {
      source: 'Mint Free 3D Library — Realistic Modern Car',
      author: 'Mint',
      license: 'CC0-1.0',
      licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
      verifiedOriginal: true,
    },
  },
  {
    id: 'interior-hotel-room',
    category: 'prop',
    url: 'https://mint.gg/free-3d-models/download/hotel-room-interior.glb',
    fallbackKind: 'generic',
    lodDistances: [8, 24, 60],
    provenance: {
      source: 'Mint Free 3D Library — Hotel Room Interior',
      author: 'Mint',
      license: 'CC0-1.0',
      licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
      verifiedOriginal: true,
    },
  },
  {
    id: 'street-victorian-lamp',
    category: 'street-furniture',
    url: 'https://mint.gg/free-3d-models/download/victorian-street-lamp.glb',
    fallbackKind: 'lamp',
    lodDistances: [18, 45, 110],
    provenance: {
      source: 'Mint Free 3D Library — Victorian Street Lamp',
      author: 'Mint',
      license: 'CC0-1.0',
      licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
      verifiedOriginal: true,
    },
  },
  {
    id: 'street-park-bench',
    category: 'street-furniture',
    url: 'https://mint.gg/free-3d-models/download/park-bench.glb',
    fallbackKind: 'bench',
    lodDistances: [14, 36, 90],
    provenance: {
      source: 'Mint Free 3D Library — Park Bench',
      author: 'Mint',
      license: 'CC0-1.0',
      licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
      verifiedOriginal: true,
    },
  },
  {
    id: 'building-realistic-city',
    category: 'building',
    url: 'https://mint.gg/free-3d-models/download/realistic-city-building.glb',
    fallbackKind: 'generic',
    lodDistances: [75, 115, 190],
    provenance: {
      source: 'Mint Free 3D Library — Realistic City Building',
      author: 'Mint',
      license: 'CC0-1.0',
      licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
      verifiedOriginal: true,
    },
  },
  {
    id: 'vehicle-executive-sedan',
    category: 'vehicle',
    url: null,
    fallbackKind: 'sedan',
    lodDistances: [30, 90, 220],
    provenance: {
      source: 'Procedural composite sedan',
      author: 'Engine Asset System',
      license: 'PROCEDURAL-IN-ENGINE',
      verifiedOriginal: true,
    },
  },
];

export function validateAssetManifestEntry(entry: unknown): entry is AssetManifestEntry {
  if (!entry || typeof entry !== 'object') return false;
  const e = entry as Partial<AssetManifestEntry>;
  if (typeof e.id !== 'string' || !e.id.trim()) return false;
  if (typeof e.category !== 'string') return false;
  if (e.url !== null && (typeof e.url !== 'string' || !e.url.trim())) return false;
  if (!e.provenance || typeof e.provenance !== 'object') return false;
  if (typeof e.provenance.source !== 'string' || typeof e.provenance.author !== 'string') return false;
  if (typeof e.provenance.license !== 'string') return false;
  if (typeof e.provenance.verifiedOriginal !== 'boolean') return false;
  return true;
}

export interface AssetPipelineOptions {
  maxRetries?: number;
  loaderFn?: (url: string) => Promise<THREE.Object3D>;
  fallbackFactory?: (entry: AssetManifestEntry) => THREE.Object3D;
  onProgress?: (progress: AssetLoadProgress) => void;
}

function defaultFallbackObject(entry: AssetManifestEntry): THREE.Object3D {
  const g = new THREE.Group();
  g.name = `fallback-${entry.id}`;
  const mat = new THREE.MeshStandardMaterial({ color: 0x3b3d42, roughness: 0.78, metalness: 0.15 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.8, 0.6), mat);
  body.position.y = 0.4;
  g.add(body);
  return g;
}

export function disposeObject3DResources(root: THREE.Object3D): void {
  const disposedGeometries = new Set<THREE.BufferGeometry>();
  const disposedMaterials = new Set<THREE.Material>();
  const disposedTextures = new Set<THREE.Texture>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) {
      if (mesh.geometry && !disposedGeometries.has(mesh.geometry)) {
        disposedGeometries.add(mesh.geometry);
        mesh.geometry.dispose();
      }
      const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
      for (const m of mats) {
        if (disposedMaterials.has(m)) continue;
        disposedMaterials.add(m);
        // GLTFLoader materials own their texture maps; dispose each shared map once.
        for (const value of Object.values(m)) {
          const texture = value as THREE.Texture | null;
          if (texture?.isTexture && !disposedTextures.has(texture)) {
            disposedTextures.add(texture);
            texture.dispose();
          }
        }
        m.dispose();
      }
    }
  });
}

/**
 * Real GLB/GLTF Asset Pipeline with deduplicated in-flight loading, caching,
 * bounded retry, provenance validation, procedural fallback, and safe disposal.
 */
export class AssetPipeline {
  private registry = new Map<string, AssetManifestEntry>();
  private cache = new Map<string, THREE.Object3D>();
  private animationCache = new Map<string, THREE.AnimationClip[]>();
  private gltfAnimations = new WeakMap<THREE.Object3D, THREE.AnimationClip[]>();
  private inFlight = new Map<string, Promise<AssetLoadResult>>();
  private failedIds = new Set<string>();
  private maxRetries: number;
  private gltfLoader: GLTFLoader | null = null;
  private loaderFn: (url: string) => Promise<THREE.Object3D>;
  private fallbackFactory: (entry: AssetManifestEntry) => THREE.Object3D;
  private onProgress?: (progress: AssetLoadProgress) => void;
  private disposed = false;

  constructor(initialManifest: readonly AssetManifestEntry[] = DEFAULT_ASSET_MANIFEST, options: AssetPipelineOptions = {}) {
    this.maxRetries = Math.max(0, Math.min(4, options.maxRetries ?? 2));
    this.fallbackFactory = options.fallbackFactory ?? defaultFallbackObject;
    this.onProgress = options.onProgress;
    this.loaderFn = options.loaderFn ?? ((url) => this.loadViaGltfLoader(url));

    for (const entry of initialManifest) {
      this.register(entry);
    }
  }

  private async loadViaGltfLoader(url: string): Promise<THREE.Object3D> {
    if (!this.gltfLoader) {
      this.gltfLoader = new GLTFLoader();
    }
    return new Promise<THREE.Object3D>((resolve, reject) => {
      this.gltfLoader!.load(
        url,
        (gltf: GLTF) => {
          this.gltfAnimations.set(gltf.scene, gltf.animations.map((clip) => clip.clone()));
          resolve(gltf.scene);
        },
        undefined,
        (err: unknown) => reject(err instanceof Error ? err : new Error(String(err)))
      );
    });
  }

  public register(entry: AssetManifestEntry): boolean {
    if (!validateAssetManifestEntry(entry)) return false;
    this.registry.set(entry.id, entry);
    return true;
  }

  public getEntry(id: string): AssetManifestEntry | undefined {
    return this.registry.get(id);
  }

  public listEntries(): AssetManifestEntry[] {
    return Array.from(this.registry.values());
  }

  public getStats(): AssetPipelineStats {
    return {
      registeredCount: this.registry.size,
      cachedGltfCount: this.cache.size,
      failedCount: this.failedIds.size,
      inFlightCount: this.inFlight.size,
      disposed: this.disposed,
    };
  }

  public async load(id: string): Promise<AssetLoadResult> {
    if (this.disposed) {
      throw new Error('AssetPipeline has been disposed');
    }
    const entry = this.registry.get(id);
    if (!entry) {
      const synthetic: AssetManifestEntry = {
        id,
        category: 'prop',
        url: null,
        fallbackKind: 'generic',
        provenance: {
          source: 'Missing manifest fallback',
          author: 'Engine Asset System',
          license: 'PROCEDURAL-IN-ENGINE',
          verifiedOriginal: true,
        },
      };
      return {
        id,
        object: this.fallbackFactory(synthetic),
        source: 'procedural-fallback',
        attempts: 0,
        animations: [],
        error: `Asset "${id}" not found in manifest`,
      };
    }

    // Canonical procedural asset (no external 404 request)
    if (!entry.url) {
      return {
        id,
        object: this.fallbackFactory(entry),
        source: 'procedural-fallback',
        attempts: 1,
        animations: [],
      };
    }

    // Cache hit (return clone so callers can transform independently)
    const cached = this.cache.get(id);
    if (cached) {
      return {
        id,
        object: cloneSkinnedScene(cached),
        source: 'gltf',
        attempts: 0,
        animations: (this.animationCache.get(id) ?? []).map((clip) => clip.clone()),
      };
    }

    // Deduplicate concurrent in-flight loads
    const existing = this.inFlight.get(id);
    if (existing) {
      const res = await existing;
      return {
        ...res,
        object: res.source === 'gltf' ? cloneSkinnedScene(res.object) : this.fallbackFactory(entry),
        animations: (res.animations ?? []).map((clip) => clip.clone()),
      };
    }

    const promise = this.performLoadWithRetry(entry);
    this.inFlight.set(id, promise);
    try {
      const res = await promise;
      return {
        ...res,
        object: res.source === 'gltf' ? cloneSkinnedScene(res.object) : res.object,
        animations: (res.animations ?? []).map((clip) => clip.clone()),
      };
    } finally {
      this.inFlight.delete(id);
    }
  }

  private async performLoadWithRetry(entry: AssetManifestEntry): Promise<AssetLoadResult> {
    let lastError = 'Unknown asset load failure';
    const maxAttempts = this.maxRetries + 1;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const obj = await this.loaderFn(entry.url!);
        if (this.disposed) {
          disposeObject3DResources(obj);
          throw new Error('AssetPipeline disposed during load');
        }
        const animations = this.gltfAnimations.get(obj) ?? [];
        this.cache.set(entry.id, obj);
        this.animationCache.set(entry.id, animations);
        this.failedIds.delete(entry.id);
        this.onProgress?.({
          loaded: this.cache.size,
          total: this.registry.size,
          activeAssetId: entry.id,
        });
        return {
          id: entry.id,
          object: obj,
          source: 'gltf',
          attempts: attempt,
          animations: animations.map((clip) => clip.clone()),
        };
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
      }
    }

    this.failedIds.add(entry.id);
    return {
      id: entry.id,
      object: this.fallbackFactory(entry),
      source: 'procedural-fallback',
      attempts: maxAttempts,
      animations: [],
      error: lastError,
    };
  }

  public dispose(): void {
    this.disposed = true;
    for (const obj of this.cache.values()) {
      disposeObject3DResources(obj);
    }
    this.cache.clear();
    this.animationCache.clear();
    this.inFlight.clear();
    this.failedIds.clear();
  }
}
