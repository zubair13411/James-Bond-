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
  fallbackKind: 'lamp' | 'tree' | 'bench' | 'bollard' | 'sedan' | 'building' | 'hotel-room' | 'generic';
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
    id: 'vehicle-realistic-modern-sedan',
    category: 'vehicle',
    url: '/models/project-atlas-modern-sedan.glb',
    fallbackKind: 'sedan',
    lodDistances: [32, 88, 150],
    provenance: {
      source: 'Project Atlas original self-hosted PBR executive traffic sedan GLB',
      author: 'Project Atlas Vehicle Asset Generator',
      license: 'PROPRIETARY-ORIGINAL',
      verifiedOriginal: true,
    },
  },
  {
    id: 'vehicle-london-double-decker',
    category: 'vehicle',
    url: '/models/project-atlas-london-double-decker-bus.glb',
    fallbackKind: 'generic',
    lodDistances: [45, 110, 210],
    provenance: {
      source: 'Project Atlas original London double-decker passenger bus PBR GLB',
      author: 'Project Atlas Transport Asset Generator',
      license: 'PROPRIETARY-ORIGINAL',
      verifiedOriginal: true,
    },
  },
  {
    id: 'interior-hotel-room',
    category: 'prop',
    url: '/models/london-hotel-bedroom-set.glb',
    fallbackKind: 'hotel-room',
    lodDistances: [8, 24, 60],
    provenance: {
      source: 'Project Atlas original London luxury hotel bedroom furniture GLB',
      author: 'Project Atlas Asset Generator',
      license: 'PROPRIETARY-ORIGINAL',
      verifiedOriginal: true,
    },
  },
  {
    id: 'interior-hotel-lobby',
    category: 'prop',
    url: '/models/london-hotel-lobby-set.glb',
    fallbackKind: 'generic',
    lodDistances: [8, 24, 60],
    provenance: {
      source: 'Project Atlas original London luxury hotel lobby PBR furniture and joinery GLB',
      author: 'Project Atlas Interior Asset Generator',
      license: 'PROPRIETARY-ORIGINAL',
      verifiedOriginal: true,
    },
  },
  {
    id: 'interior-restaurant-dining',
    category: 'prop',
    url: '/models/london-restaurant-dining-set.glb',
    fallbackKind: 'generic',
    lodDistances: [8, 24, 60],
    provenance: {
      source: 'Project Atlas original London fine-dining furniture PBR GLB',
      author: 'Project Atlas Interior Asset Generator',
      license: 'PROPRIETARY-ORIGINAL',
      verifiedOriginal: true,
    },
  },
  {
    id: 'interior-underground-station',
    category: 'prop',
    url: '/models/london-underground-concourse-set.glb',
    fallbackKind: 'generic',
    lodDistances: [8, 24, 60],
    provenance: {
      source: 'Project Atlas original London Underground-inspired concourse PBR GLB',
      author: 'Project Atlas Interior Asset Generator',
      license: 'PROPRIETARY-ORIGINAL',
      verifiedOriginal: true,
    },
  },
  {
    id: 'interior-safehouse-control-wall',
    category: 'prop',
    url: '/models/london-safehouse-control-wall.glb',
    fallbackKind: 'generic',
    lodDistances: [8, 24, 60],
    provenance: {
      source: 'Project Atlas original fictional safehouse control-wall PBR GLB',
      author: 'Project Atlas Interior Asset Generator',
      license: 'PROPRIETARY-ORIGINAL',
      verifiedOriginal: true,
    },
  },
  {
    id: 'interior-modern-office',
    category: 'prop',
    url: '/models/london-modern-office-interior.glb',
    fallbackKind: 'generic',
    lodDistances: [8, 24, 60],
    provenance: {
      source: 'Project Atlas original executive office boardroom and workstation PBR GLB',
      author: 'Project Atlas Interior Asset Generator',
      license: 'PROPRIETARY-ORIGINAL',
      verifiedOriginal: true,
    },
  },
  {
    id: 'interior-private-lounge',
    category: 'prop',
    url: '/models/london-private-lounge-interior.glb',
    fallbackKind: 'generic',
    lodDistances: [8, 24, 60],
    provenance: {
      source: 'Project Atlas original fictional private members salon PBR GLB',
      author: 'Project Atlas Interior Asset Generator',
      license: 'PROPRIETARY-ORIGINAL',
      verifiedOriginal: true,
    },
  },
  {
    id: 'street-victorian-lamp',
    category: 'street-furniture',
    url: '/models/london-victorian-street-lamp.glb',
    fallbackKind: 'lamp',
    lodDistances: [18, 45, 110],
    provenance: {
      source: 'Project Atlas original London Victorian street lamp GLB',
      author: 'Project Atlas Asset Generator',
      license: 'PROPRIETARY-ORIGINAL',
      verifiedOriginal: true,
    },
  },
  {
    id: 'street-park-bench',
    category: 'street-furniture',
    url: '/models/london-park-bench.glb',
    fallbackKind: 'bench',
    lodDistances: [14, 36, 90],
    provenance: {
      source: 'Project Atlas original London cast-iron and oak park bench GLB',
      author: 'Project Atlas Asset Generator',
      license: 'PROPRIETARY-ORIGINAL',
      verifiedOriginal: true,
    },
  },
  {
    id: 'landmark-buckingham-palace',
    category: 'building',
    url: '/models/london-buckingham-palace.glb',
    fallbackKind: 'building',
    lodDistances: [130, 240, 430],
    provenance: {
      source: 'Project Atlas original Buckingham Palace PBR landmark GLB',
      author: 'Project Atlas Landmark Asset Generator',
      license: 'PROPRIETARY-ORIGINAL',
      verifiedOriginal: true,
    },
  },
  {
    id: 'landmark-palace-of-westminster',
    category: 'building',
    url: '/models/london-palace-of-westminster.glb',
    fallbackKind: 'building',
    lodDistances: [120, 240, 430],
    provenance: {
      source: 'Project Atlas original Palace of Westminster PBR landmark GLB',
      author: 'Project Atlas Landmark Asset Generator',
      license: 'PROPRIETARY-ORIGINAL',
      verifiedOriginal: true,
    },
  },
  {
    id: 'landmark-westminster-abbey',
    category: 'building',
    url: '/models/london-westminster-abbey.glb',
    fallbackKind: 'building',
    lodDistances: [90, 180, 360],
    provenance: {
      source: 'Project Atlas original Westminster Abbey PBR landmark GLB',
      author: 'Project Atlas Landmark Asset Generator',
      license: 'PROPRIETARY-ORIGINAL',
      verifiedOriginal: true,
    },
  },
  {
    id: 'landmark-vauxhall-headquarters',
    category: 'building',
    url: '/models/london-vauxhall-sis-headquarters.glb',
    fallbackKind: 'building',
    lodDistances: [90, 180, 360],
    provenance: {
      source: 'Project Atlas original Vauxhall SIS-inspired headquarters PBR GLB',
      author: 'Project Atlas Landmark Asset Generator',
      license: 'PROPRIETARY-ORIGINAL',
      verifiedOriginal: true,
    },
  },
  {
    id: 'landmark-national-gallery',
    category: 'building',
    url: '/models/london-national-gallery.glb',
    fallbackKind: 'building',
    lodDistances: [90, 180, 360],
    provenance: {
      source: 'Project Atlas original National Gallery PBR landmark GLB',
      author: 'Project Atlas Landmark Asset Generator',
      license: 'PROPRIETARY-ORIGINAL',
      verifiedOriginal: true,
    },
  },
  {
    id: 'landmark-london-eye',
    category: 'building',
    url: '/models/london-eye-wheel.glb',
    fallbackKind: 'building',
    lodDistances: [80, 160, 320],
    provenance: {
      source: 'Project Atlas original London Eye rotating wheel PBR GLB',
      author: 'Project Atlas Landmark Asset Generator',
      license: 'PROPRIETARY-ORIGINAL',
      verifiedOriginal: true,
    },
  },
  {
    id: 'landmark-tower-bridge',
    category: 'building',
    url: '/models/london-tower-bridge.glb',
    fallbackKind: 'building',
    lodDistances: [120, 220, 400],
    provenance: {
      source: 'Project Atlas original Tower Bridge PBR landmark GLB',
      author: 'Project Atlas Landmark Asset Generator',
      license: 'PROPRIETARY-ORIGINAL',
      verifiedOriginal: true,
    },
  },
  {
    id: 'transport-thames-passenger-boat',
    category: 'vehicle',
    url: '/models/london-thames-passenger-boat.glb',
    fallbackKind: 'generic',
    lodDistances: [20, 55, 120],
    provenance: {
      source: 'Project Atlas original Thames passenger boat PBR GLB',
      author: 'Project Atlas Transport Asset Generator',
      license: 'PROPRIETARY-ORIGINAL',
      verifiedOriginal: true,
    },
  },
  {
    id: 'landmark-elizabeth-tower',
    category: 'building',
    url: '/models/london-elizabeth-tower.glb',
    fallbackKind: 'building',
    lodDistances: [120, 220, 400],
    provenance: {
      source: 'Project Atlas original Elizabeth Tower PBR landmark GLB',
      author: 'Project Atlas Landmark Asset Generator',
      license: 'PROPRIETARY-ORIGINAL',
      verifiedOriginal: true,
    },
  },
  {
    id: 'building-retail-storefront',
    category: 'building',
    url: '/models/london-retail-storefront.glb',
    fallbackKind: 'building',
    lodDistances: [24, 65, 145],
    provenance: {
      source: 'Project Atlas original London retail storefront PBR GLB',
      author: 'Project Atlas Architecture Asset Generator',
      license: 'PROPRIETARY-ORIGINAL',
      verifiedOriginal: true,
    },
  },
  {
    id: 'building-victorian-townhouse',
    category: 'building',
    url: '/models/london-victorian-townhouse.glb',
    fallbackKind: 'building',
    lodDistances: [45, 100, 210],
    provenance: {
      source: 'Project Atlas original Victorian London townhouse PBR GLB',
      author: 'Project Atlas Architecture Asset Generator',
      license: 'PROPRIETARY-ORIGINAL',
      verifiedOriginal: true,
    },
  },
  {
    id: 'building-modern-office',
    category: 'building',
    url: '/models/london-modern-office.glb',
    fallbackKind: 'building',
    lodDistances: [65, 135, 270],
    provenance: {
      source: 'Project Atlas original modern London office PBR GLB',
      author: 'Project Atlas Architecture Asset Generator',
      license: 'PROPRIETARY-ORIGINAL',
      verifiedOriginal: true,
    },
  },
  {
    id: 'building-realistic-city',
    category: 'building',
    url: '/models/london-luxury-hotel.glb',
    fallbackKind: 'building',
    lodDistances: [75, 115, 190],
    provenance: {
      source: 'Project Atlas original procedural London Mayfair Grand Hotel GLB',
      author: 'Project Atlas Asset Generator',
      license: 'PROPRIETARY-ORIGINAL',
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
  const fallbackKinds = ['lamp', 'tree', 'bench', 'bollard', 'sedan', 'building', 'hotel-room', 'generic'];
  if (typeof e.fallbackKind !== 'string' || !fallbackKinds.includes(e.fallbackKind)) return false;
  return true;
}

export interface AssetPipelineOptions {
  maxRetries?: number;
  loaderFn?: (url: string) => Promise<THREE.Object3D>;
  fallbackFactory?: (entry: AssetManifestEntry) => THREE.Object3D;
  onProgress?: (progress: AssetLoadProgress) => void;
}

export function createProceduralFallbackObject(entry: AssetManifestEntry): THREE.Group {
  const root = new THREE.Group();
  root.name = `fallback-${entry.id}`;
  root.userData.assetId = entry.id;
  root.userData.assetSource = 'procedural-fallback';

  const makeMaterial = (
    color: number,
    roughness = 0.72,
    metalness = 0.06,
    extra: Partial<THREE.MeshPhysicalMaterialParameters> = {}
  ) => new THREE.MeshPhysicalMaterial({ color, roughness, metalness, ...extra });

  const iron = makeMaterial(0x20272b, 0.38, 0.78);
  const darkIron = makeMaterial(0x11171b, 0.46, 0.7);
  const stone = makeMaterial(0x9a927f, 0.9, 0.02);
  const paleStone = makeMaterial(0xc0b7a4, 0.86, 0.02);
  const wood = makeMaterial(0x60472f, 0.82, 0.01);
  const glass = makeMaterial(0x1d303d, 0.16, 0.32, { transparent: true, opacity: 0.88, clearcoat: 0.8 });
  const rubber = makeMaterial(0x141619, 0.92, 0.01);
  const redPaint = makeMaterial(0x6f2025, 0.3, 0.2, { clearcoat: 0.72, clearcoatRoughness: 0.2 });
  const warmLight = new THREE.MeshStandardMaterial({
    color: 0xffd69a,
    emissive: 0xffa94f,
    emissiveIntensity: 1.65,
    roughness: 0.22,
  });

  const add = (
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    position: THREE.Vector3,
    rotation?: THREE.Euler
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.copy(position);
    if (rotation) mesh.rotation.copy(rotation);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    root.add(mesh);
    return mesh;
  };
  const box = (
    width: number,
    height: number,
    depth: number,
    x: number,
    y: number,
    z: number,
    material: THREE.Material
  ) => add(
    new THREE.BoxGeometry(width, height, depth),
    material,
    new THREE.Vector3(x, y, z)
  );

  switch (entry.fallbackKind) {
    case 'lamp': {
      add(new THREE.CylinderGeometry(0.24, 0.3, 0.12, 16), iron, new THREE.Vector3(0, 0.06, 0));
      add(new THREE.CylinderGeometry(0.045, 0.075, 3.65, 12), iron, new THREE.Vector3(0, 1.93, 0));
      add(new THREE.CylinderGeometry(0.16, 0.24, 0.24, 12), darkIron, new THREE.Vector3(0, 3.72, 0));
      add(new THREE.SphereGeometry(0.17, 12, 10), warmLight, new THREE.Vector3(0, 3.95, 0));
      add(new THREE.ConeGeometry(0.38, 0.35, 12), iron, new THREE.Vector3(0, 4.16, 0));
      add(new THREE.TorusGeometry(0.22, 0.035, 7, 16), paleStone, new THREE.Vector3(0, 3.76, 0));
      break;
    }
    case 'tree': {
      add(new THREE.CylinderGeometry(0.18, 0.32, 4.2, 10), makeMaterial(0x49372b, 0.96), new THREE.Vector3(0, 2.1, 0));
      const foliage = makeMaterial(0x314b35, 0.92, 0);
      const crowns = [
        { x: 0, y: 4.6, z: 0, r: 1.65 },
        { x: -0.92, y: 4.0, z: 0.18, r: 1.22 },
        { x: 0.88, y: 4.15, z: -0.12, r: 1.28 },
        { x: 0.12, y: 5.3, z: -0.16, r: 1.12 },
      ];
      crowns.forEach((crown, index) => {
        const mesh = add(
          new THREE.IcosahedronGeometry(crown.r, 2),
          foliage,
          new THREE.Vector3(crown.x, crown.y, crown.z)
        );
        mesh.scale.set(1.05, 0.86 + index * 0.025, 0.98);
      });
      break;
    }
    case 'bench': {
      box(1.75, 0.14, 0.48, 0, 0.52, 0, wood);
      box(1.78, 0.12, 0.09, 0, 0.92, -0.22, wood);
      for (const x of [-0.72, 0.72]) {
        add(new THREE.BoxGeometry(0.1, 0.52, 0.1), iron, new THREE.Vector3(x, 0.28, -0.13));
        add(new THREE.BoxGeometry(0.1, 0.52, 0.1), iron, new THREE.Vector3(x, 0.28, 0.13));
        add(new THREE.BoxGeometry(0.1, 0.72, 0.1), iron, new THREE.Vector3(x, 0.78, -0.22));
        add(new THREE.SphereGeometry(0.095, 8, 6), paleStone, new THREE.Vector3(x, 1.2, -0.22));
      }
      for (let slat = 0; slat < 5; slat++) {
        box(1.72, 0.055, 0.075, 0, 0.61, -0.17 + slat * 0.085, wood);
      }
      break;
    }
    case 'bollard': {
      add(new THREE.CylinderGeometry(0.28, 0.34, 0.12, 14), iron, new THREE.Vector3(0, 0.06, 0));
      add(new THREE.CylinderGeometry(0.13, 0.2, 0.82, 14), iron, new THREE.Vector3(0, 0.52, 0));
      add(new THREE.CylinderGeometry(0.18, 0.18, 0.12, 14), paleStone, new THREE.Vector3(0, 0.91, 0));
      add(new THREE.SphereGeometry(0.17, 12, 8), iron, new THREE.Vector3(0, 1.04, 0));
      break;
    }
    case 'sedan': {
      box(1.92, 0.62, 4.45, 0, 0.73, 0, redPaint);
      box(1.66, 0.78, 2.18, 0, 1.36, -0.36, redPaint);
      box(1.56, 0.58, 0.07, 0, 1.42, 0.76, glass);
      box(1.5, 0.52, 0.07, 0, 1.39, -1.43, glass);
      for (const side of [-1, 1]) {
        box(0.07, 0.55, 0.9, side * 0.84, 1.38, -0.36, glass);
        for (const z of [-1.42, 1.42]) {
          const wheel = add(
            new THREE.CylinderGeometry(0.37, 0.37, 0.22, 18),
            rubber,
            new THREE.Vector3(side * 0.97, 0.48, z),
            new THREE.Euler(0, 0, Math.PI / 2)
          );
          wheel.name = 'fallback-vehicle-wheel';
          add(
            new THREE.CylinderGeometry(0.19, 0.19, 0.235, 12),
            iron,
            new THREE.Vector3(side * 0.99, 0.48, z),
            new THREE.Euler(0, 0, Math.PI / 2)
          );
        }
        box(0.12, 0.18, 0.32, side * 0.74, 0.83, 2.22, warmLight);
        box(0.1, 0.16, 0.28, side * 0.76, 0.85, -2.22, redPaint);
      }
      box(0.3, 0.14, 0.12, 0, 1.84, -1.3, darkIron);
      break;
    }
    case 'building': {
      const width = 18;
      const depth = 13;
      const height = 15;
      box(width, height, depth, 0, height * 0.5, 0, stone);
      box(width + 0.8, 0.6, depth + 0.8, 0, 0.32, 0, paleStone);
      box(width + 1.0, 0.55, depth + 1.0, 0, height + 0.25, 0, paleStone);
      const windows: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number }> = [];
      for (let floor = 0; floor < 4; floor++) {
        for (let bay = 0; bay < 5; bay++) {
          const x = -7.1 + bay * 3.55;
          const y = 2.45 + floor * 3.05;
          windows.push({ x, y, z: depth * 0.5 + 0.08, sx: 1.5, sy: 1.8, sz: 0.12 });
          windows.push({ x, y, z: -depth * 0.5 - 0.08, sx: 1.5, sy: 1.8, sz: 0.12 });
        }
      }
      for (const side of [-1, 1]) {
        for (let bay = 0; bay < 3; bay++) {
          for (let floor = 0; floor < 4; floor++) {
            windows.push({ x: side * (width * 0.5 + 0.08), y: 2.45 + floor * 3.05, z: -4 + bay * 4, sx: 0.12, sy: 1.8, sz: 1.7 });
          }
        }
      }
      const instance = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), glass, windows.length);
      const dummy = new THREE.Object3D();
      windows.forEach((window, index) => {
        dummy.position.set(window.x, window.y, window.z);
        dummy.scale.set(window.sx, window.sy, window.sz);
        dummy.updateMatrix();
        instance.setMatrixAt(index, dummy.matrix);
      });
      instance.instanceMatrix.needsUpdate = true;
      instance.castShadow = true;
      instance.receiveShadow = true;
      root.add(instance);
      box(2.1, 3.3, 0.2, 0, 1.65, depth * 0.5 + 0.12, darkIron);
      for (const x of [-width * 0.5 + 1.2, width * 0.5 - 1.2]) {
        box(0.3, height + 0.3, 0.42, x, height * 0.5, depth * 0.5 + 0.16, paleStone);
      }
      break;
    }
    case 'hotel-room': {
      const fabric = makeMaterial(0x888075, 0.94, 0, { sheen: 0.22, sheenRoughness: 0.96 });
      const darkWood = makeMaterial(0x35291f, 0.66, 0.04, { clearcoat: 0.18 });
      const brass = makeMaterial(0xb29158, 0.3, 0.86);
      const floor = makeMaterial(0x766b5b, 0.88);
      box(3.7, 0.16, 4.5, 0, 0.08, 0, floor);
      box(2.3, 0.38, 3.25, 0, 0.34, 0, darkWood);
      box(2.26, 0.25, 3.2, 0, 0.64, 0, fabric);
      box(2.22, 0.09, 1.65, 0, 0.81, 0.74, makeMaterial(0xc3beb2, 0.98));
      for (const x of [-0.62, 0.62]) box(0.75, 0.18, 0.48, x, 0.86, -1.12, makeMaterial(0xe3ddd0, 0.98));
      box(2.5, 1.75, 0.18, 0, 1.22, -1.62, darkWood);
      for (const side of [-1, 1]) {
        box(0.58, 0.12, 0.58, side * 1.55, 0.62, -1.25, darkWood);
        add(new THREE.CylinderGeometry(0.04, 0.05, 0.62, 10), brass, new THREE.Vector3(side * 1.55, 0.99, -1.25));
        add(new THREE.SphereGeometry(0.13, 10, 8), warmLight, new THREE.Vector3(side * 1.55, 1.37, -1.25));
      }
      box(3.25, 1.15, 0.07, 0, 1.95, -2.17, glass);
      for (const side of [-1, 1]) {
        box(0.12, 2.0, 0.18, side * 1.72, 1.1, -2.12, fabric);
      }
      box(0.15, 2.8, 0.15, 0, 1.45, -2.05, paleStone);
      break;
    }
    case 'generic':
    default: {
      box(0.6, 0.8, 0.6, 0, 0.4, 0, stone);
      break;
    }
  }

  root.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
  });
  return root;
}

function defaultFallbackObject(entry: AssetManifestEntry): THREE.Object3D {
  return createProceduralFallbackObject(entry);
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
  private fallbackObjects = new Set<THREE.Object3D>();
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

  private createFallback(entry: AssetManifestEntry): THREE.Object3D {
    const object = this.fallbackFactory(entry);
    this.fallbackObjects.add(object);
    return object;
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
        object: this.createFallback(synthetic),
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
        object: this.createFallback(entry),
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
        object: res.source === 'gltf' ? cloneSkinnedScene(res.object) : this.createFallback(entry),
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

    if (this.disposed) {
      throw new Error('AssetPipeline disposed before procedural fallback could be created');
    }
    this.failedIds.add(entry.id);
    return {
      id: entry.id,
      object: this.createFallback(entry),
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
    for (const obj of this.fallbackObjects) {
      disposeObject3DResources(obj);
    }
    this.cache.clear();
    this.fallbackObjects.clear();
    this.animationCache.clear();
    this.inFlight.clear();
    this.failedIds.clear();
  }
}
