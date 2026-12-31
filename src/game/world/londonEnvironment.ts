import * as THREE from 'three';
import type { OsmArea, OsmRoad, RegionId } from '../../shared/types/atlas';
import { latLonToLocal } from '../../geospatial/transforms';

export const LONDON_SHOWCASE_ANCHORS = {
  elizabethTower: { lat: 51.5007, lon: -0.1246 },
  palaceOfWestminster: { lat: 51.4997, lon: -0.1247 },
  westminsterAbbey: { lat: 51.4993, lon: -0.1273 },
  westminsterBridgeNorth: { lat: 51.5014, lon: -0.1218 },
  westminsterBridgeSouth: { lat: 51.4994, lon: -0.1219 },
  londonEye: { lat: 51.5033, lon: -0.1195 },
  trafalgarSquare: { lat: 51.5080, lon: -0.1281 },
  nelsonsColumn: { lat: 51.5081, lon: -0.1281 },
  nationalGallery: { lat: 51.5088, lon: -0.1282 },
  cafeTerrace: { lat: 51.5076, lon: -0.1265 },
  buckinghamPalace: { lat: 51.5014, lon: -0.1419 },
  towerBridgeNorth: { lat: 51.5067, lon: -0.0756 },
  towerBridgeSouth: { lat: 51.5045, lon: -0.0752 },
  mi6Headquarters: { lat: 51.4873, lon: -0.1248 },
} as const;

type LocalPoint = { x: number; z: number };
type RouteSample = { x: number; z: number; yaw: number };

export interface LondonEnvironmentController {
  group: THREE.Group;
  /** Exact Thames centerline used by the rendered 94 m river mesh, for vehicle collision. */
  getCollisionWaterAreas(): OsmArea[];
  update(deltaSeconds: number): void;
  /** Replace the procedural fallback bus while preserving its live road-route transform. */
  replaceBusModel(template: THREE.Object3D): boolean;
  setWetness(wetness: number): void;
  dispose(): void;
}

export function isLondonShowcaseLocation(
  cityName: string,
  chunkId: string,
  regionId: RegionId
): boolean {
  if (regionId !== 'england') return false;
  const key = (cityName + ' ' + chunkId).toLowerCase();
  return key.includes('london') || key.includes('westminster') || key.includes('trafalgar') || key.includes('whitehall');
}

function toLocal(lat: number, lon: number, originLat: number, originLon: number): LocalPoint {
  const point = latLonToLocal(lat, lon, originLat, originLon);
  return { x: point.x, z: point.z };
}

function addMesh(
  parent: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  position: THREE.Vector3,
  rotation?: THREE.Euler
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.copy(position);
  if (rotation) mesh.rotation.copy(rotation);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function addBox(
  parent: THREE.Object3D,
  material: THREE.Material,
  width: number,
  height: number,
  depth: number,
  x: number,
  y: number,
  z: number,
  rotationY = 0
): THREE.Mesh {
  return addMesh(
    parent,
    new THREE.BoxGeometry(width, height, depth),
    material,
    new THREE.Vector3(x, y, z),
    new THREE.Euler(0, rotationY, 0)
  );
}

function addRod(
  parent: THREE.Object3D,
  from: THREE.Vector3,
  to: THREE.Vector3,
  radius: number,
  material: THREE.Material,
  segments = 8
): THREE.Mesh {
  const direction = new THREE.Vector3().subVectors(to, from);
  const length = direction.length();
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, length, segments), material);
  mesh.position.copy(from).add(to).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function addInstances(
  parent: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  transforms: Array<{ x: number; y: number; z: number; sx?: number; sy?: number; sz?: number; ry?: number }>
): THREE.InstancedMesh | null {
  if (transforms.length === 0) return null;
  const mesh = new THREE.InstancedMesh(geometry, material, transforms.length);
  const dummy = new THREE.Object3D();
  transforms.forEach((item, index) => {
    dummy.position.set(item.x, item.y, item.z);
    dummy.rotation.set(0, item.ry ?? 0, 0);
    dummy.scale.set(item.sx ?? 1, item.sy ?? 1, item.sz ?? 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(index, dummy.matrix);
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function addClockFace(parent: THREE.Object3D, z: number, rotationY: number, materials: ReturnType<typeof makeMaterials>): void {
  const face = new THREE.Group();
  face.position.set(0, 69.5, z);
  face.rotation.y = rotationY;
  parent.add(face);
  addMesh(face, new THREE.CircleGeometry(4.5, 48), materials.dial, new THREE.Vector3(0, 0, 0.035));
  addMesh(face, new THREE.TorusGeometry(4.66, 0.24, 10, 64), materials.gold, new THREE.Vector3(0, 0, 0.08));
  const ticks: Array<{ x: number; y: number; z: number; ry: number }> = [];
  for (let i = 0; i < 12; i++) {
    const angle = (i / 12) * Math.PI * 2;
    ticks.push({ x: Math.sin(angle) * 3.82, y: Math.cos(angle) * 3.82, z: 0.11, ry: 0 });
  }
  const markerGeo = new THREE.BoxGeometry(0.17, 0.48, 0.09);
  const markerMesh = new THREE.InstancedMesh(markerGeo, materials.gold, ticks.length);
  const dummy = new THREE.Object3D();
  ticks.forEach((tick, index) => {
    dummy.position.set(tick.x, tick.y, tick.z);
    dummy.rotation.z = -Math.atan2(tick.x, tick.y);
    dummy.updateMatrix();
    markerMesh.setMatrixAt(index, dummy.matrix);
  });
  markerMesh.instanceMatrix.needsUpdate = true;
  face.add(markerMesh);
  addBox(face, materials.clockHands, 0.16, 2.75, 0.08, 0, 0.45, 0.16);
  const minuteHand = addBox(face, materials.clockHands, 0.13, 3.5, 0.08, 0.55, -0.15, 0.17);
  minuteHand.rotation.z = -0.23;
  addMesh(face, new THREE.SphereGeometry(0.22, 12, 8), materials.gold, new THREE.Vector3(0, 0, 0.23));
}

interface ProceduralMasonryTextureSet {
  albedo: THREE.DataTexture;
  normal: THREE.DataTexture;
  roughness: THREE.DataTexture;
  dispose(): void;
}

function hashPixel(x: number, y: number, seed: number): number {
  let value = Math.imul(x + seed * 17, 374761393) + Math.imul(y + seed * 31, 668265263);
  value = Math.imul(value ^ (value >>> 13), 1274126177);
  value ^= value >>> 16;
  return (value >>> 0) / 4294967295;
}

function createProceduralMasonryTextures(
  kind: 'limestone' | 'brick',
  seed: number
): ProceduralMasonryTextureSet {
  // Deterministic 128px DataTextures work in browser and in Node-based
  // regression tests; no DOM canvas or external texture request is needed.
  const size = 128;
  const rgba = size * size * 4;
  const albedoPixels = new Uint8Array(rgba);
  const roughnessPixels = new Uint8Array(rgba);
  const heights = new Float32Array(size * size);
  const blockWidth = 32;
  const blockHeight = kind === 'brick' ? 16 : 32;
  const mortarWidth = kind === 'brick' ? 1.8 : 2.2;
  const mortarHeight = kind === 'brick' ? 1.6 : 2.2;
  const base = kind === 'brick' ? [126, 69, 54] : [184, 174, 154];

  for (let y = 0; y < size; y++) {
    const row = Math.floor(y / blockHeight);
    const rowOffset = row % 2 === 0 ? 0 : blockWidth * 0.5;
    for (let x = 0; x < size; x++) {
      const localX = (x + rowOffset) % blockWidth;
      const localY = y % blockHeight;
      const isMortar = localX < mortarWidth || localY < mortarHeight;
      const blockX = Math.floor((x + rowOffset) / blockWidth) % (size / blockWidth);
      const blockRows = size / blockHeight;
      const blockRow = row % blockRows;
      const blockSeed = seed + blockRow * 37 + blockX * 101;
      const blockVariation = (hashPixel(blockX, blockRow, seed) - 0.5) * (kind === 'brick' ? 24 : 17);
      const grain = (hashPixel(x, y, seed + 7919) - 0.5) * (kind === 'brick' ? 15 : 12);
      const fine = (hashPixel(x * 3 + 5, y * 5 + 11, seed + 104729) - 0.5) * 7;
      const mortarNoise = (hashPixel(x + 13, y + 29, seed + 17) - 0.5) * 12;
      const shade = isMortar ? -34 + mortarNoise : blockVariation + grain + fine;
      const index = (y * size + x);
      const p = index * 4;
      for (let channel = 0; channel < 3; channel++) {
        albedoPixels[p + channel] = Math.max(0, Math.min(255, Math.round(base[channel] + shade * (channel === 0 ? 1 : channel === 1 ? 0.96 : 0.9))));
      }
      albedoPixels[p + 3] = 255;
      const rough = isMortar ? 224 : kind === 'brick' ? 205 : 216;
      const roughVariation = (hashPixel(x, y, seed + 53) - 0.5) * 28;
      roughnessPixels[p] = roughnessPixels[p + 1] = roughnessPixels[p + 2] = Math.max(0, Math.min(255, rough + roughVariation));
      roughnessPixels[p + 3] = 255;
      heights[index] = isMortar
        ? 0.28 + hashPixel(x, y, blockSeed + 13) * 0.035
        : 0.58 + hashPixel(x, y, blockSeed + 29) * 0.13;
    }
  }

  const normalPixels = new Uint8Array(rgba);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const left = heights[y * size + ((x + size - 1) % size)];
      const right = heights[y * size + ((x + 1) % size)];
      const up = heights[((y + size - 1) % size) * size + x];
      const down = heights[((y + 1) % size) * size + x];
      const nx = -(right - left) * 2.8;
      const ny = -(down - up) * 2.8;
      const inverseLength = 1 / Math.max(0.0001, Math.hypot(nx, ny, 1));
      const p = (y * size + x) * 4;
      normalPixels[p] = Math.round((nx * inverseLength * 0.5 + 0.5) * 255);
      normalPixels[p + 1] = Math.round((ny * inverseLength * 0.5 + 0.5) * 255);
      normalPixels[p + 2] = Math.round((inverseLength * 0.5 + 0.5) * 255);
      normalPixels[p + 3] = 255;
    }
  }

  const makeTexture = (pixels: Uint8Array, color: boolean): THREE.DataTexture => {
    const texture = new THREE.DataTexture(pixels, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    // Match approximate real-world masonry dimensions: limestone courses are
    // larger ashlar blocks, while the brick map uses tighter running-bond units.
    texture.repeat.set(kind === 'brick' ? 12 : 24, kind === 'brick' ? 3 : 8);
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.anisotropy = 8;
    texture.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    texture.needsUpdate = true;
    return texture;
  };

  const albedo = makeTexture(albedoPixels, true);
  const normal = makeTexture(normalPixels, false);
  const roughness = makeTexture(roughnessPixels, false);
  let disposed = false;
  return {
    albedo,
    normal,
    roughness,
    dispose() {
      if (disposed) return;
      disposed = true;
      albedo.dispose();
      normal.dispose();
      roughness.dispose();
    },
  };
}

function createLondonWaterNormalTexture(size = 128): THREE.DataTexture {
  const pixels = new Uint8Array(size * size * 4);
  const heights = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2;
      const v = (y / size) * Math.PI * 2;
      const broad = Math.sin(u * 2.1 + v * 1.2) * 0.12 + Math.cos(u * 1.4 - v * 2.2) * 0.1;
      const ripples = Math.sin(u * 7.0 + v * 3.0) * 0.045 + Math.cos(u * 5.0 - v * 8.0) * 0.035;
      const cross = Math.sin(u * 13.0 + Math.cos(v * 6.0)) * 0.014;
      heights[y * size + x] = 0.5 + broad + ripples + cross;
    }
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const left = heights[y * size + ((x + size - 1) % size)];
      const right = heights[y * size + ((x + 1) % size)];
      const up = heights[((y + size - 1) % size) * size + x];
      const down = heights[((y + 1) % size) * size + x];
      const nx = -(right - left) * 4.2;
      const ny = -(down - up) * 4.2;
      const inverse = 1 / Math.max(0.0001, Math.hypot(nx, ny, 1));
      const p = (y * size + x) * 4;
      pixels[p] = Math.round((nx * inverse * 0.5 + 0.5) * 255);
      pixels[p + 1] = Math.round((ny * inverse * 0.5 + 0.5) * 255);
      pixels[p + 2] = Math.round((inverse * 0.5 + 0.5) * 255);
      pixels[p + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(pixels, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(7, 7);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function makeMaterials() {
  const limestone = createProceduralMasonryTextures('limestone', 37);
  const brick = createProceduralMasonryTextures('brick', 71);
  const waterNormal = createLondonWaterNormalTexture();
  const waterWaveTime = { value: 0 };
  const stone = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: limestone.albedo,
    normalMap: limestone.normal,
    normalScale: new THREE.Vector2(0.38, 0.38),
    roughnessMap: limestone.roughness,
    roughness: 0.88,
    metalness: 0.015,
    envMapIntensity: 0.48,
  });
  const paleStone = new THREE.MeshPhysicalMaterial({
    color: 0xe5ddcd,
    map: limestone.albedo,
    normalMap: limestone.normal,
    normalScale: new THREE.Vector2(0.3, 0.3),
    roughnessMap: limestone.roughness,
    roughness: 0.84,
    metalness: 0.01,
    envMapIntensity: 0.48,
  });
  const stoneShadow = new THREE.MeshPhysicalMaterial({
    color: 0xaaa69b,
    map: limestone.albedo,
    normalMap: limestone.normal,
    normalScale: new THREE.Vector2(0.34, 0.34),
    roughnessMap: limestone.roughness,
    roughness: 0.91,
    metalness: 0.01,
    envMapIntensity: 0.38,
  });
  const brickMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: brick.albedo,
    normalMap: brick.normal,
    normalScale: new THREE.Vector2(0.42, 0.42),
    roughnessMap: brick.roughness,
    roughness: 0.86,
    metalness: 0.01,
    envMapIntensity: 0.42,
  });
  return {
    stone,
    paleStone,
    stoneShadow,
    brick: brickMaterial,
    roof: new THREE.MeshStandardMaterial({ color: 0x303c42, roughness: 0.82 }),
    darkWindow: new THREE.MeshPhysicalMaterial({ color: 0x111d25, roughness: 0.22, metalness: 0.18, clearcoat: 0.5 }),
    dial: new THREE.MeshStandardMaterial({ color: 0xe4dfce, roughness: 0.62 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xb08a49, metalness: 0.82, roughness: 0.25 }),
    clockHands: new THREE.MeshStandardMaterial({ color: 0x26313b, metalness: 0.55, roughness: 0.34 }),
    iron: new THREE.MeshStandardMaterial({ color: 0x20272a, metalness: 0.72, roughness: 0.35 }),
    bronze: new THREE.MeshStandardMaterial({ color: 0x4b493b, metalness: 0.72, roughness: 0.42 }),
    bridgeIron: new THREE.MeshStandardMaterial({ color: 0x244b46, metalness: 0.76, roughness: 0.34 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x263f4a, roughness: 0.16, metalness: 0.22, transparent: true, opacity: 0.88, clearcoat: 0.72 }),
    redBus: new THREE.MeshPhysicalMaterial({ color: 0xb31320, roughness: 0.34, metalness: 0.12, clearcoat: 0.48 }),
    cream: new THREE.MeshStandardMaterial({ color: 0xe7e1d2, roughness: 0.66 }),
    cafeGreen: new THREE.MeshStandardMaterial({ color: 0x253e38, roughness: 0.72 }),
    table: new THREE.MeshStandardMaterial({ color: 0x24272a, metalness: 0.5, roughness: 0.42 }),
    water: (() => {
      const material = new THREE.MeshPhysicalMaterial({
        color: 0x385568,
        normalMap: waterNormal,
        normalScale: new THREE.Vector2(0.5, 0.5),
        roughness: 0.15,
        metalness: 0.24,
        clearcoat: 0.94,
        clearcoatRoughness: 0.08,
        envMapIntensity: 0.95,
      });
      material.onBeforeCompile = (shader) => {
        shader.uniforms.uLondonRiverTime = waterWaveTime;
        shader.vertexShader = shader.vertexShader.replace(
          '#include <common>',
          '#include <common>\\nuniform float uLondonRiverTime;'
        );
        shader.vertexShader = shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
            float thamesLongWave = sin(position.x * 0.035 + position.z * 0.12 + uLondonRiverTime * 0.48);
            float thamesCrossWave = cos(position.z * 0.085 - position.x * 0.028 + uLondonRiverTime * 0.34);
            float thamesRipple = sin((position.x - position.z) * 0.2 + uLondonRiverTime * 1.25);
            transformed.y += thamesLongWave * 0.075 + thamesCrossWave * 0.038 + thamesRipple * 0.012;
          `
        );
      };
      material.customProgramCacheKey = () => 'atlas-thames-wave-displacement-v1';
      return material;
    })(),
    waterWaveTime,
    road: new THREE.MeshPhysicalMaterial({ color: 0x292d31, roughness: 0.72, metalness: 0.08, clearcoat: 0.18, clearcoatRoughness: 0.28 }),
    setWetness(wetness: number) {
      const amount = THREE.MathUtils.clamp(Number.isFinite(wetness) ? wetness : 0, 0, 1);
      stone.roughness = 0.88 - amount * 0.28;
      (stone as THREE.MeshPhysicalMaterial).clearcoat = 0.04 + amount * 0.48;
      paleStone.roughness = 0.84 - amount * 0.23;
      paleStone.clearcoat = 0.03 + amount * 0.42;
      stoneShadow.roughness = 0.91 - amount * 0.2;
      stoneShadow.clearcoat = 0.02 + amount * 0.32;
      brickMaterial.roughness = 0.86 - amount * 0.22;
      brickMaterial.clearcoat = 0.02 + amount * 0.36;
      const road = this.road;
      road.roughness = 0.72 - amount * 0.36;
      road.clearcoat = 0.18 + amount * 0.58;
      road.clearcoatRoughness = 0.28 - amount * 0.16;
    },
    disposeTextures() {
      limestone.dispose();
      brick.dispose();
      waterNormal.dispose();
    },
  };
}

function buildElizabethTower(parent: THREE.Object3D, anchor: LocalPoint, materials: ReturnType<typeof makeMaterials>): void {
  const tower = new THREE.Group();
  tower.name = 'elizabeth-tower';
  tower.position.set(anchor.x, 0, anchor.z);
  parent.add(tower);

  addBox(tower, materials.stoneShadow, 17, 3.6, 17, 0, 1.8, 0);
  addBox(tower, materials.paleStone, 15.2, 4.2, 15.2, 0, 5.5, 0);
  addBox(tower, materials.stone, 12.4, 48, 12.4, 0, 31.6, 0);
  addBox(tower, materials.paleStone, 13.4, 3.6, 13.4, 0, 56.2, 0);
  addBox(tower, materials.stoneShadow, 14.2, 2.2, 14.2, 0, 59, 0);
  addBox(tower, materials.paleStone, 13.4, 10.5, 13.4, 0, 65.2, 0);
  addBox(tower, materials.stone, 14.7, 2.2, 14.7, 0, 71.4, 0);

  const shaftWindows = Array.from({ length: 8 }, (_, index) => {
    const y = 12 + index * 5.7;
    return [
      { x: 0, y, z: 6.23, sx: 0.65, sy: 2.35, sz: 1 },
      { x: 0, y, z: -6.23, sx: 0.65, sy: 2.35, sz: 1 },
      { x: 6.23, y, z: 0, sx: 1, sy: 2.35, sz: 0.65 },
      { x: -6.23, y, z: 0, sx: 1, sy: 2.35, sz: 0.65 },
    ];
  }).flat();
  addInstances(tower, new THREE.BoxGeometry(1, 1, 0.16), materials.darkWindow, shaftWindows);

  addClockFace(tower, 6.78, 0, materials);
  addClockFace(tower, -6.78, Math.PI, materials);
  const eastFace = new THREE.Group();
  eastFace.position.set(6.78, 69.5, 0);
  eastFace.rotation.y = Math.PI / 2;
  tower.add(eastFace);
  addMesh(eastFace, new THREE.CircleGeometry(4.5, 48), materials.dial, new THREE.Vector3(0, 0, 0.035));
  addMesh(eastFace, new THREE.TorusGeometry(4.66, 0.24, 10, 64), materials.gold, new THREE.Vector3(0, 0, 0.08));
  addBox(eastFace, materials.clockHands, 0.16, 2.75, 0.08, 0, 0.45, 0.16);
  addBox(eastFace, materials.clockHands, 0.13, 3.5, 0.08, 0.55, -0.15, 0.17);
  const westFace = eastFace.clone();
  westFace.position.x = -6.78;
  westFace.rotation.y = -Math.PI / 2;
  tower.add(westFace);

  for (const x of [-5.8, 5.8]) {
    for (const z of [-5.8, 5.8]) {
      const pinnacle = new THREE.Group();
      pinnacle.position.set(x, 73, z);
      tower.add(pinnacle);
      addMesh(pinnacle, new THREE.ConeGeometry(1.4, 7, 4), materials.roof, new THREE.Vector3(0, 3.5, 0));
      addBox(pinnacle, materials.paleStone, 1.5, 3.4, 1.5, 0, -1.2, 0);
    }
  }
  addMesh(tower, new THREE.ConeGeometry(6.6, 17, 4), materials.roof, new THREE.Vector3(0, 81.2, 0));
  addMesh(tower, new THREE.ConeGeometry(0.65, 4.8, 8), materials.gold, new THREE.Vector3(0, 92.1, 0));
}

function buildPalaceOfWestminster(parent: THREE.Object3D, anchor: LocalPoint, materials: ReturnType<typeof makeMaterials>): void {
  const palace = new THREE.Group();
  palace.name = 'palace-of-westminster';
  palace.position.set(anchor.x, 0, anchor.z);
  parent.add(palace);
  addBox(palace, materials.stone, 246, 31, 39, 0, 15.5, 0);
  addBox(palace, materials.paleStone, 250, 1.5, 42, 0, 31, 0);
  addBox(palace, materials.stoneShadow, 248, 1.1, 41, 0, 1.2, 0);

  const windows: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number }> = [];
  const mullions: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number }> = [];
  for (let index = 0; index < 38; index++) {
    const x = -116 + index * 6.25;
    for (const side of [-1, 1]) {
      windows.push({ x, y: 19, z: side * 19.7, sx: 1.42, sy: 7.1, sz: 0.16 });
      windows.push({ x, y: 8.6, z: side * 19.7, sx: 1.15, sy: 4.7, sz: 0.16 });
      mullions.push({ x: x - 2.7, y: 16.2, z: side * 20.1, sx: 0.44, sy: 27, sz: 0.52 });
      mullions.push({ x: x + 2.7, y: 16.2, z: side * 20.1, sx: 0.44, sy: 27, sz: 0.52 });
    }
  }
  addInstances(palace, new THREE.BoxGeometry(1, 1, 1), materials.darkWindow, windows);
  addInstances(palace, new THREE.BoxGeometry(1, 1, 1), materials.paleStone, mullions);

  const roofTowers: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number }> = [];
  for (let index = 0; index < 17; index++) {
    const x = -112 + index * 14;
    roofTowers.push({ x, y: 33.8, z: -15.5, sx: 1.4, sy: 5.2, sz: 1.4 });
    roofTowers.push({ x, y: 33.8, z: 15.5, sx: 1.4, sy: 5.2, sz: 1.4 });
  }
  addInstances(palace, new THREE.BoxGeometry(1, 1, 1), materials.stoneShadow, roofTowers);
  for (const x of [-111, 111]) {
    const turret = new THREE.Group();
    turret.position.set(x, 32, 0);
    palace.add(turret);
    addBox(turret, materials.paleStone, 17, 16, 17, 0, 7.5, 0);
    addMesh(turret, new THREE.ConeGeometry(11, 14, 4), materials.roof, new THREE.Vector3(0, 22, 0));
  }
  const roof = new THREE.Mesh(new THREE.BoxGeometry(240, 1.2, 34), materials.roof);
  roof.position.y = 32.4;
  palace.add(roof);
}

function buildWestminsterAbbey(parent: THREE.Object3D, anchor: LocalPoint, materials: ReturnType<typeof makeMaterials>): void {
  const abbey = new THREE.Group();
  abbey.name = 'westminster-abbey';
  abbey.position.set(anchor.x, 0, anchor.z);
  parent.add(abbey);
  addBox(abbey, materials.paleStone, 104, 24, 30, 0, 12, 0);
  addBox(abbey, materials.roof, 104, 5, 26, 0, 26, 0);
  for (let index = 0; index < 14; index++) {
    const x = -47 + index * 7.2;
    addBox(abbey, materials.stoneShadow, 1.2, 15, 1.2, x, 8, 15.2);
    addBox(abbey, materials.stoneShadow, 1.2, 15, 1.2, x, 8, -15.2);
  }
  for (const x of [-43, 43]) {
    const tower = new THREE.Group();
    tower.position.set(x, 0, 0);
    abbey.add(tower);
    addBox(tower, materials.stone, 15, 43, 15, 0, 21.5, 0);
    addBox(tower, materials.paleStone, 17, 2, 17, 0, 43, 0);
    addMesh(tower, new THREE.ConeGeometry(10, 15, 4), materials.roof, new THREE.Vector3(0, 51.5, 0));
  }
  for (const side of [-1, 1]) {
    for (let index = 0; index < 9; index++) {
      const x = -40 + index * 10;
      addMesh(abbey, new THREE.ConeGeometry(1.3, 7, 4), materials.roof, new THREE.Vector3(x, 31.5, side * 12.6));
    }
  }
}

function buildLondonEye(parent: THREE.Object3D, anchor: LocalPoint, materials: ReturnType<typeof makeMaterials>): THREE.Group {
  const eye = new THREE.Group();
  eye.name = 'london-eye';
  eye.position.set(anchor.x, 0, anchor.z);
  parent.add(eye);

  const rotor = new THREE.Group();
  rotor.name = 'london-eye-rotor';
  rotor.position.set(0, 62, 0);
  eye.add(rotor);
  addMesh(rotor, new THREE.TorusGeometry(58, 0.82, 8, 144), materials.iron, new THREE.Vector3(0, 0, 0));
  addMesh(rotor, new THREE.SphereGeometry(2.6, 16, 12), materials.gold, new THREE.Vector3(0, 0, 0));
  for (let index = 0; index < 32; index++) {
    const angle = (index / 32) * Math.PI * 2;
    const length = 55;
    const cx = Math.cos(angle) * length * 0.5;
    const cy = Math.sin(angle) * length * 0.5;
    const cylinder = new THREE.CylinderGeometry(0.18, 0.18, length, 6);
    const spoke = new THREE.Mesh(cylinder, materials.iron);
    spoke.position.set(cx, cy, 0);
    spoke.rotation.z = Math.PI / 2 - angle;
    rotor.add(spoke);
  }
  for (let index = 0; index < 32; index++) {
    const angle = (index / 32) * Math.PI * 2;
    const pod = new THREE.Group();
    pod.position.set(Math.cos(angle) * 57.8, Math.sin(angle) * 57.8, 0);
    pod.rotation.z = angle;
    rotor.add(pod);
    addMesh(pod, new THREE.BoxGeometry(2.8, 2.1, 2.2), materials.glass, new THREE.Vector3(0, 0, 0));
    addBox(pod, materials.iron, 2.9, 0.18, 2.3, 0, -1.08, 0);
  }
  addRod(eye, new THREE.Vector3(-12, 1.8, 4.5), new THREE.Vector3(0, 62, 0), 0.72, materials.iron, 12);
  addRod(eye, new THREE.Vector3(12, 1.8, -4.5), new THREE.Vector3(0, 62, 0), 0.72, materials.iron, 12);
  addBox(eye, materials.stoneShadow, 43, 2, 22, 0, 1, 0);
  return rotor;
}

function buildNelsonsColumn(parent: THREE.Object3D, anchor: LocalPoint, materials: ReturnType<typeof makeMaterials>): void {
  const column = new THREE.Group();
  column.name = 'nelsons-column';
  column.position.set(anchor.x, 0, anchor.z);
  parent.add(column);
  addBox(column, materials.stoneShadow, 13, 2.5, 13, 0, 1.25, 0);
  addBox(column, materials.stone, 9.4, 3, 9.4, 0, 4, 0);
  addMesh(column, new THREE.CylinderGeometry(2.3, 2.9, 39, 18, 1), materials.paleStone, new THREE.Vector3(0, 24.5, 0));
  addMesh(column, new THREE.CylinderGeometry(3.2, 2.4, 2.8, 16), materials.stone, new THREE.Vector3(0, 45.3, 0));
  addMesh(column, new THREE.BoxGeometry(5.4, 1.2, 5.4), materials.stoneShadow, new THREE.Vector3(0, 47, 0));
  const statue = new THREE.Group();
  statue.position.set(0, 48, 0);
  column.add(statue);
  addMesh(statue, new THREE.CapsuleGeometry(0.62, 2.2, 4, 8), materials.bronze, new THREE.Vector3(0, 2.2, 0));
  addMesh(statue, new THREE.SphereGeometry(0.58, 10, 8), materials.bronze, new THREE.Vector3(0, 3.9, 0));
  addRod(statue, new THREE.Vector3(-0.4, 2.6, 0), new THREE.Vector3(-1.3, 3.3, 0.2), 0.12, materials.bronze);
  addRod(statue, new THREE.Vector3(0.4, 2.6, 0), new THREE.Vector3(1.0, 3.6, 0), 0.12, materials.bronze);

  for (let index = 0; index < 4; index++) {
    const angle = (index / 4) * Math.PI * 2;
    const lion = new THREE.Group();
    lion.position.set(Math.cos(angle) * 6, 0.8, Math.sin(angle) * 6);
    lion.rotation.y = -angle;
    column.add(lion);
    addMesh(lion, new THREE.SphereGeometry(1.7, 14, 10), materials.bronze, new THREE.Vector3(0, 0.9, 0));
    addMesh(lion, new THREE.SphereGeometry(1.05, 12, 8), materials.bronze, new THREE.Vector3(0, 1.65, -1.0));
    addMesh(lion, new THREE.SphereGeometry(0.22, 8, 6), materials.gold, new THREE.Vector3(-0.42, 2.0, -1.8));
    addMesh(lion, new THREE.SphereGeometry(0.22, 8, 6), materials.gold, new THREE.Vector3(0.42, 2.0, -1.8));
  }
}

function buildNationalGallery(parent: THREE.Object3D, anchor: LocalPoint, materials: ReturnType<typeof makeMaterials>): void {
  const gallery = new THREE.Group();
  gallery.name = 'national-gallery';
  gallery.position.set(anchor.x, 0, anchor.z);
  parent.add(gallery);
  addBox(gallery, materials.paleStone, 116, 18, 29, 0, 9, 0);
  addBox(gallery, materials.stone, 120, 2.2, 33, 0, 18.5, 0);
  addMesh(gallery, new THREE.ConeGeometry(65, 10, 4), materials.paleStone, new THREE.Vector3(0, 23, 0));
  const columns: Array<{ x: number; y: number; z: number }> = [];
  for (let index = 0; index < 18; index++) {
    const x = -52 + index * 6.1;
    columns.push({ x, y: 9, z: 15.3 });
    columns.push({ x, y: 9, z: -15.3 });
  }
  addInstances(gallery, new THREE.CylinderGeometry(0.65, 0.8, 16, 10), materials.paleStone, columns);
  addBox(gallery, materials.stoneShadow, 118, 1.1, 2, 0, 18.4, 15.8);
}

function buildWestminsterBridge(
  parent: THREE.Object3D,
  northAnchor: LocalPoint,
  southAnchor: LocalPoint,
  materials: ReturnType<typeof makeMaterials>
): void {
  const bridge = new THREE.Group();
  bridge.name = 'westminster-bridge';
  const dx = southAnchor.x - northAnchor.x;
  const dz = southAnchor.z - northAnchor.z;
  const length = Math.hypot(dx, dz);
  if (!Number.isFinite(length) || length < 80) return;

  bridge.position.set(
    (northAnchor.x + southAnchor.x) * 0.5,
    0,
    (northAnchor.z + southAnchor.z) * 0.5
  );
  bridge.rotation.y = Math.atan2(dx, dz);
  parent.add(bridge);

  const deckY = 6.7;
  const deckWidth = 18;
  addBox(bridge, materials.stoneShadow, deckWidth + 1.6, 1.15, length + 5, 0, deckY, 0);
  addBox(bridge, materials.bridgeIron, deckWidth + 2.2, 1.0, length + 2, 0, deckY - 1.05, 0);
  addBox(bridge, materials.road, 13.2, 0.11, length - 2, 0, deckY + 0.61, 0);
  for (const side of [-1, 1]) {
    addBox(bridge, materials.paleStone, 2.0, 0.25, length - 2, side * 8.0, deckY + 0.7, 0);
    addBox(bridge, materials.bridgeIron, 0.22, 1.72, length - 2, side * 8.9, deckY + 1.45, 0);
    addBox(bridge, materials.bridgeIron, 0.28, 0.22, length - 2, side * 8.9, deckY + 2.28, 0);

    // Repeating balusters preserve a readable bridge silhouette without
    // creating hundreds of individual draw calls.
    const balusters: Array<{ x: number; y: number; z: number }> = [];
    const count = Math.max(12, Math.floor(length / 3.2));
    for (let index = 0; index <= count; index++) {
      balusters.push({
        x: side * 8.9,
        y: deckY + 1.42,
        z: -length * 0.48 + (index / count) * length * 0.96,
      });
    }
    addInstances(
      bridge,
      new THREE.CylinderGeometry(0.055, 0.07, 1, 7),
      materials.bridgeIron,
      balusters
    );

    // Curved longitudinal arch ribs and vertical hangers.
    const archPoints: THREE.Vector3[] = [];
    const archSegments = 28;
    for (let index = 0; index <= archSegments; index++) {
      const t = index / archSegments;
      const z = -length * 0.46 + t * length * 0.92;
      const rise = Math.sin(t * Math.PI) * Math.min(8.5, length * 0.035);
      archPoints.push(new THREE.Vector3(side * 6.9, deckY + 2.35 + rise, z));
    }
    for (let index = 1; index < archPoints.length; index++) {
      addRod(bridge, archPoints[index - 1], archPoints[index], 0.19, materials.bridgeIron, 8);
    }
    for (let index = 2; index < archSegments; index += 2) {
      const point = archPoints[index];
      const hangerBottom = new THREE.Vector3(side * 7.95, deckY + 2.15, point.z);
      addRod(bridge, hangerBottom, point, 0.065, materials.bridgeIron, 6);
    }
  }

  // Bridge piers are set beneath the deck, clear of the central navigation line.
  for (const fraction of [-0.3, 0.3]) {
    for (const side of [-1, 1]) {
      const pier = new THREE.Mesh(
        new THREE.BoxGeometry(2.8, 5.5, 3.6),
        materials.stoneShadow
      );
      pier.position.set(side * 5.3, 2.0, fraction * length);
      pier.castShadow = true;
      pier.receiveShadow = true;
      bridge.add(pier);
    }
  }

  // Period-appropriate lanterns provide repeated warm points along the span.
  const lanternPositions: Array<{ x: number; y: number; z: number }> = [];
  for (const side of [-1, 1]) {
    for (let index = 0; index < 8; index++) {
      lanternPositions.push({
        x: side * 7.75,
        y: deckY + 3.15,
        z: -length * 0.42 + index * (length * 0.84 / 7),
      });
    }
  }
  addInstances(
    bridge,
    new THREE.CylinderGeometry(0.07, 0.09, 2.15, 8),
    materials.iron,
    lanternPositions.map((point) => ({ ...point, y: deckY + 1.65 }))
  );
  addInstances(
    bridge,
    new THREE.SphereGeometry(0.22, 10, 8),
    materials.gold,
    lanternPositions
  );
  bridge.userData.landmark = 'Westminster Bridge';
}

function buildBuckinghamPalace(
  parent: THREE.Object3D,
  anchor: LocalPoint,
  materials: ReturnType<typeof makeMaterials>
): void {
  const palace = new THREE.Group();
  palace.name = 'buckingham-palace';
  palace.position.set(anchor.x, 0, anchor.z);
  parent.add(palace);

  const width = 132;
  const depth = 46;
  const height = 30;
  addBox(palace, materials.paleStone, width, height, depth, 0, height * 0.5, 0);
  addBox(palace, materials.stone, width + 2.5, 2.1, depth + 2, 0, 15.5, 0);
  addBox(palace, materials.paleStone, width + 5, 1.45, depth + 4, 0, 30.3, 0);
  addBox(palace, materials.stoneShadow, width + 4, 0.65, depth + 3, 0, 3, 0);

  const windows: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number }> = [];
  const balconyRails: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number }> = [];
  for (let floor = 0; floor < 3; floor++) {
    const y = 7.4 + floor * 8.4;
    for (let bay = 0; bay < 28; bay++) {
      const x = -60 + bay * (120 / 27);
      const windowWidth = floor === 2 ? 1.65 : 1.42;
      windows.push({ x, y, z: depth * 0.5 + 0.13, sx: windowWidth, sy: floor === 2 ? 3.1 : 3.7, sz: 0.18 });
      if (floor < 2) {
        windows.push({ x, y, z: -depth * 0.5 - 0.13, sx: windowWidth, sy: 3.6, sz: 0.18 });
      }
    }
  }
  addInstances(palace, new THREE.BoxGeometry(1, 1, 1), materials.darkWindow, windows);

  // Central balcony, pilasters and royal portico provide the recognizable
  // long-fronted palace rhythm without pretending to be a surveyed scan.
  addBox(palace, materials.stoneShadow, 28, 1.2, 5.2, 0, 18.1, depth * 0.5 + 1.7);
  addBox(palace, materials.paleStone, 30, 1.0, 1.4, 0, 20.4, depth * 0.5 + 2.1);
  for (let index = 0; index < 11; index++) {
    const x = -14 + index * 2.8;
    addBox(palace, materials.paleStone, 0.32, 4.0, 0.32, x, 22.4, depth * 0.5 + 2.0);
  }
  const pilasters: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number }> = [];
  for (let bay = 0; bay < 27; bay++) {
    const x = -62 + bay * (124 / 26);
    pilasters.push({ x, y: 15.5, z: depth * 0.5 + 0.42, sx: 0.42, sy: 25, sz: 0.52 });
  }
  addInstances(palace, new THREE.BoxGeometry(1, 1, 1), materials.paleStone, pilasters);
  balconyRails.push({ x: 0, y: 19.2, z: depth * 0.5 + 2.2, sx: 29, sy: 0.18, sz: 0.22 });
  addInstances(palace, new THREE.BoxGeometry(1, 1, 1), materials.iron, balconyRails);

  // Roof balustrade and pavilion caps.
  for (const x of [-56, -28, 28, 56]) {
    addBox(palace, materials.paleStone, 10, 3.4, 9, x, 32.3, 0);
    addMesh(palace, new THREE.ConeGeometry(6.4, 4.2, 4), materials.roof, new THREE.Vector3(x, 36.2, 0));
  }
  for (let index = 0; index < 40; index++) {
    const x = -62 + index * (124 / 39);
    addBox(palace, materials.stoneShadow, 0.42, 1.15, 0.55, x, 31.55, depth * 0.5 + 2.2);
  }
  addRod(palace, new THREE.Vector3(0, 31, -2), new THREE.Vector3(0, 41, -2), 0.085, materials.iron, 8);
  const flag = addMesh(
    palace,
    new THREE.PlaneGeometry(2.8, 1.45),
    materials.redBus,
    new THREE.Vector3(1.35, 39.5, -2)
  );
  flag.name = 'palace-flag-cloth';
  flag.rotation.y = Math.PI * 0.5;
  palace.userData.landmark = 'Buckingham Palace';
}

function buildTowerBridge(
  parent: THREE.Object3D,
  northAnchor: LocalPoint,
  southAnchor: LocalPoint,
  materials: ReturnType<typeof makeMaterials>
): void {
  const bridge = new THREE.Group();
  bridge.name = 'tower-bridge';
  const dx = southAnchor.x - northAnchor.x;
  const dz = southAnchor.z - northAnchor.z;
  const length = Math.hypot(dx, dz);
  if (!Number.isFinite(length) || length < 150) return;
  bridge.position.set(
    (northAnchor.x + southAnchor.x) * 0.5,
    0,
    (northAnchor.z + southAnchor.z) * 0.5
  );
  bridge.rotation.y = Math.atan2(dx, dz);
  parent.add(bridge);

  const deckY = 7.6;
  const towerSpacing = 35;
  addBox(bridge, materials.bridgeIron, 19.5, 1.15, length + 4, 0, deckY - 0.45, 0);
  addBox(bridge, materials.road, 13.5, 0.15, length - 2, 0, deckY + 0.18, 0);
  for (const side of [-1, 1]) {
    addBox(bridge, materials.paleStone, 2.3, 0.48, length - 3, side * 8.0, deckY + 0.34, 0);
    addBox(bridge, materials.bridgeIron, 0.22, 1.35, length - 4, side * 9.05, deckY + 1.1, 0);
    for (let index = 0; index < Math.floor(length / 3.5); index++) {
      const z = -length * 0.48 + index * 3.5;
      addBox(bridge, materials.bridgeIron, 0.12, 0.86, 0.12, side * 9.05, deckY + 1.0, z);
    }
  }

  for (const z of [-towerSpacing, towerSpacing]) {
    const tower = new THREE.Group();
    tower.name = z < 0 ? 'tower-bridge-north-tower' : 'tower-bridge-south-tower';
    tower.position.set(0, 0, z);
    bridge.add(tower);
    addBox(tower, materials.paleStone, 18, 42, 19, 0, 28.5, 0);
    addBox(tower, materials.stoneShadow, 19.5, 2.0, 20.5, 0, 8.8, 0);
    addBox(tower, materials.paleStone, 20.5, 2.2, 21.5, 0, 49.5, 0);
    addBox(tower, materials.bridgeIron, 17, 2.0, 18, 0, 51.5, 0);
    addBox(tower, materials.paleStone, 14, 5.5, 15, 0, 55.0, 0);
    for (const side of [-1, 1]) {
      addMesh(tower, new THREE.ConeGeometry(4.8, 8, 4), materials.roof, new THREE.Vector3(side * 5.8, 61, 0));
    }
    for (const side of [-1, 1]) {
      addBox(tower, materials.darkWindow, 3.1, 12, 0.2, side * 5.4, 30, 9.62);
      addBox(tower, materials.darkWindow, 0.2, 12, 3.1, 9.12, 30, side * 5.2);
    }
    for (let floor = 0; floor < 5; floor++) {
      for (const side of [-1, 1]) {
        addBox(tower, materials.darkWindow, 1.25, 2.5, 0.18, side * 4.2, 13 + floor * 6.2, 9.62);
        addBox(tower, materials.darkWindow, 0.18, 2.5, 1.25, 9.12, 13 + floor * 6.2, side * 4.2);
      }
    }
  }

  // High-level pedestrian walkways between the two towers.
  for (const side of [-1, 1]) {
    addBox(bridge, materials.bridgeIron, 3.8, 0.7, towerSpacing * 2, side * 6.7, 49.5, 0);
    addBox(bridge, materials.glass, 0.16, 3.4, towerSpacing * 2, side * 8.55, 51.2, 0);
    addBox(bridge, materials.iron, 0.22, 0.24, towerSpacing * 2, side * 8.55, 53.0, 0);
    for (let index = 0; index <= 14; index++) {
      const z = -towerSpacing + index * (towerSpacing * 2 / 14);
      addBox(bridge, materials.bridgeIron, 0.08, 1.4, 0.08, side * 8.55, 50.8, z);
    }
  }

  // Long diagonal suspension members from the towers to the bank approaches.
  for (const side of [-1, 1]) {
    for (const direction of [-1, 1]) {
      const start = new THREE.Vector3(side * 5.8, 55.5, direction * towerSpacing);
      const end = new THREE.Vector3(side * 7.6, deckY + 2.4, direction * length * 0.48);
      addRod(bridge, start, end, 0.18, materials.bridgeIron, 10);
      for (let step = 1; step <= 8; step++) {
        const t = step / 9;
        const cablePoint = start.clone().lerp(end, t);
        const hangerBottom = new THREE.Vector3(side * 8.1, deckY + 1.8, cablePoint.z);
        addRod(bridge, hangerBottom, cablePoint, 0.055, materials.bridgeIron, 6);
      }
    }
  }

  for (const z of [-towerSpacing, towerSpacing]) {
    addBox(bridge, materials.stoneShadow, 4.2, 5.0, 7.5, 0, 3.2, z);
  }
  bridge.userData.landmark = 'Tower Bridge';
}

function buildMi6Headquarters(
  parent: THREE.Object3D,
  anchor: LocalPoint,
  materials: ReturnType<typeof makeMaterials>
): void {
  const building = new THREE.Group();
  building.name = 'mi6-headquarters';
  building.position.set(anchor.x, 0, anchor.z);
  parent.add(building);

  const tiers = [
    { width: 70, depth: 58, y: 6, height: 12 },
    { width: 61, depth: 52, y: 17, height: 11 },
    { width: 52, depth: 46, y: 27.5, height: 10 },
    { width: 44, depth: 40, y: 37, height: 9 },
    { width: 35, depth: 33, y: 45.5, height: 8 },
  ];
  for (const [index, tier] of tiers.entries()) {
    addBox(building, materials.stone, tier.width, tier.height, tier.depth, 0, tier.y, 0);
    addBox(building, materials.stoneShadow, tier.width + 1.5, 0.55, tier.depth + 1.5, 0, tier.y + tier.height * 0.5, 0);
    const windows: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number }> = [];
    const columns = 12 - index;
    for (let floor = 0; floor < 2; floor++) {
      for (let column = 0; column < columns; column++) {
        const x = -tier.width * 0.42 + column * (tier.width * 0.84 / Math.max(1, columns - 1));
        const y = tier.y - tier.height * 0.25 + floor * 3.2;
        windows.push({ x, y, z: tier.depth * 0.5 + 0.08, sx: 1.65, sy: 1.95, sz: 0.12 });
        windows.push({ x, y, z: -tier.depth * 0.5 - 0.08, sx: 1.65, sy: 1.95, sz: 0.12 });
      }
    }
    addInstances(building, new THREE.BoxGeometry(1, 1, 1), materials.darkWindow, windows);
    building.userData.tierCount = tiers.length;
  }
  addBox(building, materials.bridgeIron, 54, 1.1, 42, 0, 2.0, 0);
  addBox(building, materials.glass, 21, 2.6, 1.6, 0, 5.4, 29.7);
  for (const side of [-1, 1]) {
    addBox(building, materials.paleStone, 3.2, 1.5, 9, side * 30.5, 1.1, 0);
  }
  building.userData.landmark = 'Vauxhall Cross / SIS Building inspired headquarters';
}

function createRiverGeometry(points: LocalPoint[], halfWidth: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  for (let index = 0; index < points.length; index++) {
    const prev = points[Math.max(0, index - 1)];
    const next = points[Math.min(points.length - 1, index + 1)];
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const length = Math.max(0.001, Math.hypot(dx, dz));
    const nx = -dz / length;
    const nz = dx / length;
    const point = points[index];
    positions.push(point.x + nx * halfWidth, 0.08, point.z + nz * halfWidth);
    positions.push(point.x - nx * halfWidth, 0.08, point.z - nz * halfWidth);
    if (index < points.length - 1) {
      const base = index * 2;
      indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function polylineLength(points: LocalPoint[]): number {
  let total = 0;
  for (let index = 1; index < points.length; index++) {
    total += Math.hypot(points[index].x - points[index - 1].x, points[index].z - points[index - 1].z);
  }
  return total;
}

function samplePolyline(points: LocalPoint[], distance: number): RouteSample | null {
  if (points.length < 2) return null;
  let remaining = Math.max(0, distance);
  for (let index = 1; index < points.length; index++) {
    const a = points[index - 1];
    const b = points[index];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const segmentLength = Math.hypot(dx, dz);
    if (segmentLength < 0.01) continue;
    if (remaining <= segmentLength || index === points.length - 1) {
      const t = THREE.MathUtils.clamp(remaining / segmentLength, 0, 1);
      return { x: a.x + dx * t, z: a.z + dz * t, yaw: Math.atan2(dx, dz) };
    }
    remaining -= segmentLength;
  }
  const first = points[0];
  const second = points[1];
  return { x: first.x, z: first.z, yaw: Math.atan2(second.x - first.x, second.z - first.z) };
}

function pointToSegmentDistance(
  point: LocalPoint,
  start: LocalPoint,
  end: LocalPoint
): number {
  const dx = end.x - start.x;
  const dz = end.z - start.z;
  const lengthSquared = dx * dx + dz * dz;
  if (lengthSquared < 1e-8) return Math.hypot(point.x - start.x, point.z - start.z);
  const t = THREE.MathUtils.clamp(
    ((point.x - start.x) * dx + (point.z - start.z) * dz) / lengthSquared,
    0,
    1
  );
  return Math.hypot(point.x - (start.x + dx * t), point.z - (start.z + dz * t));
}

function nearestDrivableRoad(roads: OsmRoad[], target: LocalPoint): LocalPoint[] | null {
  let best: { points: LocalPoint[]; score: number } | null = null;
  for (const road of roads) {
    if (road.points.length < 2 || road.isPedestrian || road.isCycleway) continue;
    if (['footway', 'path', 'pedestrian', 'steps', 'cycleway'].includes(road.highway)) continue;
    const points = road.points
      .filter(([x, z]) => Number.isFinite(x) && Number.isFinite(z))
      .map(([x, z]) => ({ x, z }));
    if (points.length < 2) continue;
    const length = polylineLength(points);
    if (length < 70) continue;

    let nearest = Infinity;
    for (let index = 1; index < points.length; index++) {
      nearest = Math.min(nearest, pointToSegmentDistance(target, points[index - 1], points[index]));
    }
    const score = nearest + Math.max(0, 110 - length) * 0.25;
    if (!best || score < best.score) best = { points, score };
  }
  return best && best.score < 90 ? best.points : null;
}

function buildRedDoubleDecker(parent: THREE.Object3D, route: LocalPoint[], materials: ReturnType<typeof makeMaterials>): {
  group: THREE.Group;
  route: LocalPoint[];
  length: number;
} | null {
  const length = polylineLength(route);
  if (route.length < 2 || length < 70) return null;
  const bus = new THREE.Group();
  bus.name = 'london-double-decker-bus';
  parent.add(bus);
  addBox(bus, materials.redBus, 2.55, 1.25, 11.7, 0, 1.3, 0);
  addBox(bus, materials.redBus, 2.42, 1.2, 10.5, 0, 3.1, 0.2);
  addBox(bus, materials.cream, 2.2, 0.16, 11.1, 0, 3.82, 0.2);

  const sideWindows: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number }> = [];
  for (let floor = 0; floor < 2; floor++) {
    const y = floor === 0 ? 1.95 : 3.35;
    for (let index = 0; index < 7; index++) {
      const z = -4.5 + index * 1.45;
      sideWindows.push({ x: 1.29, y, z, sx: 0.12, sy: 0.66, sz: 0.98 });
      sideWindows.push({ x: -1.29, y, z, sx: 0.12, sy: 0.66, sz: 0.98 });
    }
  }
  addInstances(bus, new THREE.BoxGeometry(1, 1, 1), materials.glass, sideWindows);
  addBox(bus, materials.glass, 2.14, 0.78, 0.14, 0, 2.05, -5.92);
  addBox(bus, materials.glass, 2.14, 0.78, 0.14, 0, 3.35, -5.32);
  addBox(bus, materials.redBus, 0.22, 2.15, 0.18, -0.94, 2.25, 5.95);
  addBox(bus, materials.redBus, 0.22, 2.15, 0.18, 0.94, 2.25, 5.95);
  for (const x of [-1.1, 1.1]) {
    for (const z of [-3.8, 3.8]) {
      const wheel = addMesh(bus, new THREE.CylinderGeometry(0.53, 0.53, 0.28, 18), materials.iron, new THREE.Vector3(x, 0.58, z));
      wheel.rotation.z = Math.PI / 2;
      addMesh(bus, new THREE.CylinderGeometry(0.26, 0.26, 0.3, 12), materials.gold, new THREE.Vector3(x * 1.01, 0.58, z));
    }
  }
  addBox(bus, materials.redBus, 0.5, 2.2, 0.24, 0, 2.15, -5.94);
  return { group: bus, route, length };
}

function buildThamesBoat(parent: THREE.Object3D, materials: ReturnType<typeof makeMaterials>, name: string): THREE.Group {
  const boat = new THREE.Group();
  boat.name = name;
  parent.add(boat);
  addBox(boat, materials.cream, 3.6, 0.9, 13.2, 0, 0.62, 0);
  addBox(boat, materials.redBus, 2.9, 0.32, 2.2, 0, 1.18, 3.3);
  addBox(boat, materials.glass, 2.95, 1.35, 4.6, 0, 1.55, -0.5);
  addBox(boat, materials.cream, 3.1, 0.25, 4.9, 0, 2.25, -0.5);
  for (const side of [-1, 1]) {
    for (let index = 0; index < 5; index++) {
      addBox(boat, materials.glass, 0.08, 0.68, 1.1, side * 1.82, 1.1, -4.6 + index * 1.8);
    }
  }
  return boat;
}

function buildCafeTerrace(parent: THREE.Object3D, anchor: LocalPoint, materials: ReturnType<typeof makeMaterials>): void {
  const cafe = new THREE.Group();
  cafe.name = 'west-end-cafe-terrace';
  cafe.position.set(anchor.x, 0, anchor.z);
  parent.add(cafe);
  // A visible masonry rear facade makes this terrace read as a fixed West End
  // storefront rather than free-floating furniture.
  addBox(cafe, materials.brick, 10.2, 3.2, 0.42, 0, 1.6, -3.92);
  addBox(cafe, materials.cafeGreen, 10, 0.42, 3, 0, 3.1, -2.1);
  for (const x of [-4.5, -2.2, 2.2, 4.5]) {
    addBox(cafe, materials.iron, 0.16, 3.1, 0.16, x, 1.55, -2.1);
  }
  addBox(cafe, materials.cafeGreen, 10.3, 0.3, 3.3, 0, 1.72, -2.1);
  addBox(cafe, materials.cream, 8.4, 2.3, 0.2, 0, 4.4, -3.8);
  for (const x of [-3.0, 0, 3.0]) {
    addMesh(cafe, new THREE.CylinderGeometry(0.65, 0.68, 0.16, 18), materials.table, new THREE.Vector3(x, 0.9, 2.7));
    addRod(cafe, new THREE.Vector3(x, 0.05, 2.7), new THREE.Vector3(x, 0.87, 2.7), 0.08, materials.iron);
    for (const side of [-1, 1]) {
      addBox(cafe, materials.iron, 0.72, 0.16, 0.72, x + side * 1.0, 0.48, 2.7);
      addBox(cafe, materials.iron, 0.72, 0.75, 0.14, x + side * 1.0, 0.82, 3.0);
    }
  }
}

/**
 * Thames centreline reference points sampled at recognised central London
 * crossings, ordered west-to-east from Vauxhall to Tower Bridge. This keeps
 * the authored water ribbon aligned with the real river corridor instead of
 * drawing a short, misplaced strip south of the City.
 */
export const LONDON_THAMES_CENTERLINE: ReadonlyArray<readonly [number, number]> = [
  [51.48750, -0.12694], // Vauxhall Bridge
  [51.49444, -0.12306], // Lambeth Bridge
  [51.50080, -0.12190], // Westminster Bridge
  [51.50610, -0.12000], // Hungerford / Golden Jubilee Bridges
  [51.50860, -0.11690], // Waterloo Bridge
  [51.50980, -0.10440], // Blackfriars Bridge
  [51.51017, -0.09844], // Millennium Bridge
  [51.50890, -0.09440], // Southwark Bridge
  [51.50806, -0.08778], // London Bridge
  [51.50554, -0.07534], // Tower Bridge
];

function findThamesRoute(originLat: number, originLon: number): LocalPoint[] {
  return LONDON_THAMES_CENTERLINE.map(([lat, lon]) =>
    toLocal(lat, lon, originLat, originLon)
  );
}

export function buildLondonEnvironment(options: {
  cityName: string;
  chunkId: string;
  regionId: RegionId;
  originLat: number;
  originLon: number;
  roads: OsmRoad[];
}): LondonEnvironmentController | null {
  if (!isLondonShowcaseLocation(options.cityName, options.chunkId, options.regionId)) return null;

  const materials = makeMaterials();
  const group = new THREE.Group();
  group.name = 'london-showcase-environment';
  const landmark = (anchor: { lat: number; lon: number }) => toLocal(anchor.lat, anchor.lon, options.originLat, options.originLon);

  buildElizabethTower(group, landmark(LONDON_SHOWCASE_ANCHORS.elizabethTower), materials);
  buildPalaceOfWestminster(group, landmark(LONDON_SHOWCASE_ANCHORS.palaceOfWestminster), materials);
  buildWestminsterAbbey(group, landmark(LONDON_SHOWCASE_ANCHORS.westminsterAbbey), materials);
  const wheelRotor = buildLondonEye(group, landmark(LONDON_SHOWCASE_ANCHORS.londonEye), materials);
  buildNelsonsColumn(group, landmark(LONDON_SHOWCASE_ANCHORS.nelsonsColumn), materials);
  buildNationalGallery(group, landmark(LONDON_SHOWCASE_ANCHORS.nationalGallery), materials);
  buildWestminsterBridge(
    group,
    landmark(LONDON_SHOWCASE_ANCHORS.westminsterBridgeNorth),
    landmark(LONDON_SHOWCASE_ANCHORS.westminsterBridgeSouth),
    materials
  );
  buildCafeTerrace(group, landmark(LONDON_SHOWCASE_ANCHORS.cafeTerrace), materials);
  buildBuckinghamPalace(group, landmark(LONDON_SHOWCASE_ANCHORS.buckinghamPalace), materials);
  buildTowerBridge(
    group,
    landmark(LONDON_SHOWCASE_ANCHORS.towerBridgeNorth),
    landmark(LONDON_SHOWCASE_ANCHORS.towerBridgeSouth),
    materials
  );
  buildMi6Headquarters(group, landmark(LONDON_SHOWCASE_ANCHORS.mi6Headquarters), materials);

  const thamesRoute = findThamesRoute(options.originLat, options.originLon);
  const river = new THREE.Mesh(createRiverGeometry(thamesRoute, 94), materials.water);
  river.name = 'thames-river';
  river.receiveShadow = true;
  river.frustumCulled = false;
  group.add(river);

  const boats = [
    { group: buildThamesBoat(group, materials, 'thames-river-bus-west'), distance: 45, speed: 2.4 },
    { group: buildThamesBoat(group, materials, 'thames-river-bus-east'), distance: 420, speed: 1.9 },
  ];
  const riverLength = polylineLength(thamesRoute);
  const trafalgar = landmark(LONDON_SHOWCASE_ANCHORS.trafalgarSquare);
  const busRoute = nearestDrivableRoad(options.roads, trafalgar);
  const bus = busRoute ? buildRedDoubleDecker(group, busRoute, materials) : null;

  for (const boat of boats) {
    const sample = samplePolyline(thamesRoute, boat.distance);
    if (sample) {
      boat.group.position.set(sample.x, 0.13, sample.z);
      boat.group.rotation.y = sample.yaw;
    }
  }
  if (bus) {
    const sample = samplePolyline(bus.route, 8);
    if (sample) {
      bus.group.position.set(sample.x, 0, sample.z);
      bus.group.rotation.y = sample.yaw;
    }
  }

  let boatClock = 0;
  let busClock = 8;
  const thamesCollisionArea: OsmArea = {
    id: 'london-thames-water-collision',
    osmId: -51000001,
    name: 'River Thames',
    kind: 'thames-river',
    coordinates: [],
    points: thamesRoute.map((point) => [point.x, point.z] as [number, number]),
  };

  return {
    group,
    getCollisionWaterAreas(): OsmArea[] {
      return [thamesCollisionArea];
    },
    replaceBusModel(template: THREE.Object3D): boolean {
      if (!bus) return false;
      const visual = template.clone(true);
      visual.name = 'high-detail-london-double-decker-bus';
      const initialBounds = new THREE.Box3().setFromObject(visual);
      const initialSize = initialBounds.getSize(new THREE.Vector3());
      if (
        initialSize.x <= 0 ||
        initialSize.y <= 0 ||
        initialSize.z <= 0 ||
        !Number.isFinite(initialSize.x + initialSize.y + initialSize.z)
      ) return false;

      visual.scale.set(
        2.55 / initialSize.x,
        4.3 / initialSize.y,
        11.7 / initialSize.z
      );
      visual.updateMatrixWorld(true);
      const bounds = new THREE.Box3().setFromObject(visual);
      const center = bounds.getCenter(new THREE.Vector3());
      visual.position.set(-center.x, -bounds.min.y, -center.z);
      visual.traverse((node) => {
        const mesh = node as THREE.Mesh;
        if (!mesh.isMesh) return;
        // Give this live route instance private geometry so chunk teardown or
        // later replacement cannot dispose the cached GLB template buffers.
        mesh.geometry = mesh.geometry.clone();
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      });

      for (const child of [...bus.group.children]) {
        bus.group.remove(child);
        child.traverse((node) => {
          const mesh = node as THREE.Mesh;
          if (mesh.isMesh) mesh.geometry.dispose();
        });
      }
      bus.group.add(visual);
      return true;
    },
    update(deltaSeconds: number) {
      const dt = Math.max(0, Math.min(deltaSeconds, 0.1));
      materials.waterWaveTime.value += dt;
      // Scroll the tiled Thames normal map at two different axes to avoid a
      // visibly static river surface while retaining stable world geometry.
      const riverNormal = materials.water.normalMap;
      if (riverNormal) {
        riverNormal.offset.x = (riverNormal.offset.x + dt * 0.012) % 1;
        riverNormal.offset.y = (riverNormal.offset.y + dt * 0.006) % 1;
      }
      wheelRotor.rotation.z -= dt * 0.018;
      boatClock = (boatClock + dt) % Math.max(1, riverLength * 2);
      for (let index = 0; index < boats.length; index++) {
        const boat = boats[index];
        const rawDistance = boat.distance + boatClock * boat.speed;
        const cycle = Math.max(1, riverLength * 2);
        const wrapped = rawDistance % cycle;
        const reverse = wrapped > riverLength;
        const distance = reverse ? cycle - wrapped : wrapped;
        const sample = samplePolyline(thamesRoute, distance);
        if (!sample) continue;
        boat.group.position.set(sample.x, 0.13 + Math.sin(boatClock * 1.7 + index) * 0.035, sample.z);
        boat.group.rotation.y = sample.yaw + (reverse ? Math.PI : 0);
      }
      if (bus) {
        const cycle = Math.max(1, bus.length * 2);
        busClock = (busClock + dt * 4.2) % cycle;
        const reverse = busClock > bus.length;
        const distance = reverse ? cycle - busClock : busClock;
        const sample = samplePolyline(bus.route, distance);
        if (sample) {
          bus.group.position.set(sample.x, 0, sample.z);
          bus.group.rotation.y = sample.yaw + (reverse ? Math.PI : 0);
        }
      }
    },
    setWetness(wetness: number) {
      materials.setWetness(wetness);
    },
    dispose() {
      materials.disposeTextures();
    },
  };
}
