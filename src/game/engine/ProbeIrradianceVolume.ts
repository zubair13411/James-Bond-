import * as THREE from 'three';
import { LightProbeGridWebGL } from 'three/addons/lighting/LightProbeGridWebGL.js';
import type { WorldChunkData } from '../../shared/types/atlas';

export const CITY_IRRADIANCE_PROBE_LAYOUT = Object.freeze({
  width: 1400,
  height: 72,
  depth: 1400,
  x: 45,
  y: 10,
  z: 100,
});

export interface CityIrradianceVolume {
  grid: LightProbeGridWebGL;
  probeCount: number;
  dispose: () => void;
}

function pointInPolygon(x: number, z: number, polygon: Array<[number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, zi] = polygon[i];
    const [xj, zj] = polygon[j];
    const intersects = (zi > z) !== (zj > z) &&
      x < ((xj - xi) * (z - zi)) / ((zj - zi) || 1e-8) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

function buildUrbanDensityField(chunk: WorldChunkData, size: number, minX: number, minZ: number, width: number, depth: number) {
  const occupancy = new Uint8Array(size * size);
  const heightSum = new Float32Array(size * size);
  const heightCount = new Uint8Array(size * size);
  const cellX = width / size;
  const cellZ = depth / size;

  for (const building of chunk.buildings) {
    const footprint = building.footprint;
    if (!footprint || footprint.length < 3) continue;
    const xs = footprint.map((point) => point[0]);
    const zs = footprint.map((point) => point[1]);
    const x0 = Math.max(0, Math.floor((Math.min(...xs) - minX) / cellX));
    const x1 = Math.min(size - 1, Math.ceil((Math.max(...xs) - minX) / cellX));
    const z0 = Math.max(0, Math.floor((Math.min(...zs) - minZ) / cellZ));
    const z1 = Math.min(size - 1, Math.ceil((Math.max(...zs) - minZ) / cellZ));
    const buildingHeight = THREE.MathUtils.clamp(Number(building.height) || 9, 3, 180);
    for (let iz = z0; iz <= z1; iz++) {
      for (let ix = x0; ix <= x1; ix++) {
        const x = minX + (ix + 0.5) * cellX;
        const z = minZ + (iz + 0.5) * cellZ;
        if (!pointInPolygon(x, z, footprint)) continue;
        const index = iz * size + ix;
        occupancy[index] = Math.min(255, occupancy[index] + 1);
        heightSum[index] += buildingHeight;
        heightCount[index] = Math.min(255, heightCount[index] + 1);
      }
    }
  }
  return { occupancy, heightSum, heightCount, cellX, cellZ };
}

function sampleCityOcclusion(
  field: ReturnType<typeof buildUrbanDensityField>,
  size: number,
  minX: number,
  minZ: number,
  x: number,
  z: number
): { occlusion: number; localHeight: number } {
  const ix = THREE.MathUtils.clamp(Math.floor((x - minX) / field.cellX), 0, size - 1);
  const iz = THREE.MathUtils.clamp(Math.floor((z - minZ) / field.cellZ), 0, size - 1);
  let occupied = 0;
  let height = 0;
  let samples = 0;
  for (let dz = -2; dz <= 2; dz++) {
    for (let dx = -2; dx <= 2; dx++) {
      const sx = ix + dx;
      const sz = iz + dz;
      if (sx < 0 || sz < 0 || sx >= size || sz >= size) continue;
      const index = sz * size + sx;
      const count = field.occupancy[index];
      occupied += Math.min(1, count * 0.42);
      if (field.heightCount[index] > 0) {
        height += field.heightSum[index] / field.heightCount[index];
      }
      samples++;
    }
  }
  const density = samples > 0 ? occupied / samples : 0;
  const meanHeight = samples > 0 ? height / samples : 0;
  return {
    occlusion: THREE.MathUtils.clamp(density * 2.6 + (meanHeight / 100) * 0.12, 0, 0.58),
    localHeight: meanHeight,
  };
}

function packProbeSHAtlas(
  resolutionX: number,
  resolutionY: number,
  resolutionZ: number,
  width: number,
  depth: number,
  minX: number,
  minZ: number,
  chunk: WorldChunkData
): THREE.Data3DTexture {
  const atlasDepth = 7 * (resolutionZ + 2);
  const data = new Float32Array(resolutionX * resolutionY * atlasDepth * 4);
  const field = buildUrbanDensityField(chunk, 140, minX, minZ, width, depth);
  const sunDir = new THREE.Vector3(-0.38, 0.84, 0.39).normalize();
  const scotland = chunk.regionId === 'scotland';
  const groundTint = scotland ? new THREE.Color(0.22, 0.27, 0.24) : new THREE.Color(0.28, 0.23, 0.18);
  const skyTint = scotland ? new THREE.Color(0.42, 0.49, 0.58) : new THREE.Color(0.52, 0.57, 0.63);

  const writeTexel = (slot: number, x: number, y: number, z: number, rgba: readonly [number, number, number, number]) => {
    const atlasZ = slot * (resolutionZ + 2) + z + 1;
    const offset = ((atlasZ * resolutionY + y) * resolutionX + x) * 4;
    data[offset] = rgba[0];
    data[offset + 1] = rgba[1];
    data[offset + 2] = rgba[2];
    data[offset + 3] = rgba[3];
  };

  const coefficientSlots: Array<Array<[number, number, number, number]>> =
    Array.from({ length: 7 }, () => new Array(resolutionX * resolutionY * resolutionZ));
  for (let iy = 0; iy < resolutionY; iy++) {
    const y = (iy + 0.5) * (CITY_IRRADIANCE_PROBE_LAYOUT.height / resolutionY);
    const altitude = THREE.MathUtils.clamp(y / CITY_IRRADIANCE_PROBE_LAYOUT.height, 0, 1);
    for (let iz = 0; iz < resolutionZ; iz++) {
      const z = minZ + (iz + 0.5) * (depth / resolutionZ);
      for (let ix = 0; ix < resolutionX; ix++) {
        const x = minX + (ix + 0.5) * (width / resolutionX);
        const urban = sampleCityOcclusion(field, 140, minX, minZ, x, z);
        const canyonFactor = urban.occlusion;
        const heightFactor = THREE.MathUtils.clamp(urban.localHeight / 70, 0, 1);
        const skyVisibility = THREE.MathUtils.clamp(1 - canyonFactor * (0.52 + heightFactor * 0.55), 0.2, 1);
        const groundBounce = (1 - altitude) * (0.045 + canyonFactor * 0.065);
        const sky = skyTint.clone().multiplyScalar(0.19 * skyVisibility);
        const bounce = groundTint.clone().multiplyScalar(groundBounce);
        const ambient = sky.add(bounce);
        const direct = new THREE.Color(1.0, 0.86, 0.68)
          .multiplyScalar(0.095 * skyVisibility * (0.45 + (1 - altitude) * 0.55));

        // L2 SH coefficient vectors for a broad sky lobe plus a softened sun lobe.
        // Match the projection normalization used by LightProbeGridWebGL:
        // a constant radiance field projects to Y00 * 4π = 3.5449077.
        // A softened sun lobe contributes directional L1/L2 coefficients.
        const c0 = ambient.clone().add(direct.clone().multiplyScalar(0.10)).multiplyScalar(3.5449077);
        const sunLobeScale = 0.12 * Math.PI * 4;
        const c1 = direct.clone().multiplyScalar(sunLobeScale * 0.488603 * sunDir.y);
        const c2 = direct.clone().multiplyScalar(sunLobeScale * 0.488603 * sunDir.z);
        const c3 = direct.clone().multiplyScalar(sunLobeScale * 0.488603 * sunDir.x);
        const c4 = direct.clone().multiplyScalar(sunLobeScale * 1.092548 * sunDir.x * sunDir.y);
        const c5 = direct.clone().multiplyScalar(sunLobeScale * 1.092548 * sunDir.y * sunDir.z);
        const c6 = direct.clone().multiplyScalar(sunLobeScale * 0.315392 * (3 * sunDir.z * sunDir.z - 1));
        const c7 = direct.clone().multiplyScalar(sunLobeScale * 1.092548 * sunDir.x * sunDir.z);
        const c8 = direct.clone().multiplyScalar(sunLobeScale * 0.546274 * (sunDir.x * sunDir.x - sunDir.y * sunDir.y));

        const slots: Array<[number, number, number, number]> = [
          [c0.r, c0.g, c0.b, c1.r],
          [c1.g, c1.b, c2.r, c2.g],
          [c2.b, c3.r, c3.g, c3.b],
          [c4.r, c4.g, c4.b, c5.r],
          [c5.g, c5.b, c6.r, c6.g],
          [c6.b, c7.r, c7.g, c7.b],
          [c8.r, c8.g, c8.b, 0],
        ];
        const probeIndex = (iy * resolutionZ + iz) * resolutionX + ix;
        for (let slot = 0; slot < 7; slot++) coefficientSlots[slot][probeIndex] = slots[slot];
      }
    }
  }

  // Each SH sub-volume receives one copied border slice at either end,
  // preventing trilinear sampling from bleeding between adjacent coefficient bands.
  for (let slot = 0; slot < 7; slot++) {
    const values = coefficientSlots[slot];
    for (let iy = 0; iy < resolutionY; iy++) {
      for (let iz = 0; iz < resolutionZ; iz++) {
        for (let ix = 0; ix < resolutionX; ix++) {
          const rgba = values[(iy * resolutionZ + iz) * resolutionX + ix];
          writeTexel(slot, ix, iy, iz, rgba);
        }
      }
      const firstOffset = ((slot * (resolutionZ + 2) * resolutionY + iy) * resolutionX) * 4;
      const lastOffset = (((slot * (resolutionZ + 2) + resolutionZ + 1) * resolutionY + iy) * resolutionX) * 4;
      for (let ix = 0; ix < resolutionX; ix++) {
        const f = values[(iy * resolutionZ) * resolutionX + ix];
        const l = values[(iy * resolutionZ + resolutionZ - 1) * resolutionX + ix];
        const fi = firstOffset + ix * 4;
        const li = lastOffset + ix * 4;
        data[fi] = f[0]; data[fi + 1] = f[1]; data[fi + 2] = f[2]; data[fi + 3] = f[3];
        data[li] = l[0]; data[li + 1] = l[1]; data[li + 2] = l[2]; data[li + 3] = l[3];
      }
    }
  }

  const halfData = new Uint16Array(data.length);
  for (let i = 0; i < data.length; i++) halfData[i] = THREE.DataUtils.toHalfFloat(data[i]);
  const texture = new THREE.Data3DTexture(halfData, resolutionX, resolutionY, atlasDepth);
  texture.format = THREE.RGBAFormat;
  texture.type = THREE.HalfFloatType;
  texture.colorSpace = THREE.NoColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.wrapR = THREE.ClampToEdgeWrapping;
  texture.unpackAlignment = 1;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Creates a 45,000-cell L2 SH irradiance field. Values are an analytic
 * sky/sun + OSM urban-occlusion approximation, not a stochastic path-traced bake.
 * Three.js WebGLRenderer samples the 3D SH atlas for MeshStandard/Physical materials.
 */
export function createCityIrradianceVolume(scene: THREE.Scene, chunk: WorldChunkData): CityIrradianceVolume {
  const { width, height, depth, x, y, z } = CITY_IRRADIANCE_PROBE_LAYOUT;
  const minX = -width * 0.5;
  const minZ = -depth * 0.5;
  const texture = packProbeSHAtlas(x, y, z, width, depth, minX, minZ, chunk);
  const grid = new LightProbeGridWebGL(width, height, depth, x, y, z);
  grid.position.set(0, height * 0.5, 0);
  grid.intensity = 0.52;
  grid.priority = 2;
  grid.updateBoundingBox();
  grid.texture = texture;
  scene.add(grid);

  let disposed = false;
  return {
    grid,
    probeCount: x * y * z,
    dispose() {
      if (disposed) return;
      disposed = true;
      scene.remove(grid);
      texture.dispose();
    },
  };
}
