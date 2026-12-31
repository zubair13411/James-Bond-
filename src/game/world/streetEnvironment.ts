import * as THREE from 'three';
import type { OsmArea, OsmBuilding, OsmRoad } from '../../shared/types/atlas';
import { findCollidingBuilding } from '../../geospatial/transforms';
import type { RegionId } from '../../shared/types/atlas';
import type { WorldMaterialLibrary } from './materials';
import type { PedestrianObstacle } from '../npc/npcTypes';
import { getCityIdentityProfile, type CityTreeSpecies } from './cityIdentity';

export interface StreetSteamSystem {
  points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  emitterPositions: THREE.Vector3[];
  positions: Float32Array;
  velocities: Float32Array;
  ages: Float32Array;
  lifetimes: Float32Array;
  alpha: Float32Array;
  sizes: Float32Array;
  emitterIndices: Uint8Array;
}

export interface StreetEnvironmentResult {
  group: THREE.Group;
  detailObjects: THREE.Object3D[];
  lampLightPositions: Array<[number, number]>;
  lampPlacements: Array<{ x: number; z: number; yaw: number }>;
  benchPlacements: Array<{ x: number; z: number; yaw: number }>;
  pedestrianObstacles: PedestrianObstacle[];
  steamSystem: StreetSteamSystem | null;
}

function createStreetNameTexture(name: string, districtName = ''): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const context = canvas.getContext('2d');
  if (!context) return null;

  context.fillStyle = '#173b5b';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.strokeStyle = '#f4f1e8';
  context.lineWidth = 7;
  context.strokeRect(7, 7, canvas.width - 14, canvas.height - 14);
  const streetName = name.trim().toUpperCase().slice(0, 34) || 'LONDON STREET';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillStyle = '#fffdf6';
  context.font = '600 39px Arial, sans-serif';
  context.fillText(streetName, 256, districtName ? 51 : 64, 466);
  if (districtName) {
    context.fillStyle = '#dce7ed';
    context.font = '500 17px Arial, sans-serif';
    context.fillText(districtName.toUpperCase().slice(0, 46), 256, 96, 464);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

function buildRibbonGeometry(
  points: Array<[number, number]>,
  width: number,
  y: number,
  lateralOffset = 0
): THREE.BufferGeometry | null {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const half = width * 0.5;
  let dist = 0;

  for (let i = 0; i < points.length; i++) {
    const [px, pz] = points[i];
    let dx = 0;
    let dz = 0;
    if (i < points.length - 1) {
      dx += points[i + 1][0] - px;
      dz += points[i + 1][1] - pz;
    }
    if (i > 0) {
      dx += px - points[i - 1][0];
      dz += pz - points[i - 1][1];
      dist += Math.hypot(px - points[i - 1][0], pz - points[i - 1][1]);
    }
    const len = Math.hypot(dx, dz) || 1;
    const nx = -dz / len;
    const nz = dx / len;
    const cx = px + nx * lateralOffset;
    const cz = pz + nz * lateralOffset;

    positions.push(cx + nx * half, y, cz + nz * half);
    positions.push(cx - nx * half, y, cz - nz * half);
    uvs.push(0, dist * 0.16);
    uvs.push(Math.max(0.5, width * 0.18), dist * 0.16);

    if (i > 0) {
      const base = (i - 1) * 2;
      indices.push(base, base + 2, base + 1);
      indices.push(base + 1, base + 2, base + 3);
    }
  }

  if (indices.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildInstancedTransformList(
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  matrices: THREE.Matrix4[],
  name: string,
  colors?: THREE.Color[],
  castShadow = false
): THREE.InstancedMesh | null {
  if (matrices.length === 0) {
    geo.dispose();
    return null;
  }
  const inst = new THREE.InstancedMesh(geo, mat, matrices.length);
  inst.name = name;
  inst.castShadow = castShadow;
  inst.receiveShadow = true;
  for (let i = 0; i < matrices.length; i++) {
    inst.setMatrixAt(i, matrices[i]);
    if (colors && colors[i]) {
      inst.setColorAt(i, colors[i]);
    }
  }
  inst.instanceMatrix.needsUpdate = true;
  if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  inst.computeBoundingSphere();
  return inst;
}

export function createStreetSteamSystem(emitterPositions: THREE.Vector3[]): StreetSteamSystem | null {
  if (emitterPositions.length === 0) return null;
  const particlesPerEmitter = 9;
  const count = emitterPositions.length * particlesPerEmitter;
  const positions = new Float32Array(count * 3);
  const velocities = new Float32Array(count * 3);
  const ages = new Float32Array(count);
  const lifetimes = new Float32Array(count);
  const alpha = new Float32Array(count);
  const sizes = new Float32Array(count);
  const emitterIndices = new Uint8Array(count);

  for (let i = 0; i < count; i++) {
    const emitterIndex = Math.floor(i / particlesPerEmitter);
    const emitter = emitterPositions[emitterIndex];
    const seed = (i * 73 + emitterIndex * 131) >>> 0;
    const jitterX = ((seed % 17) / 17 - 0.5) * 0.12;
    const jitterZ = (((seed >>> 3) % 19) / 19 - 0.5) * 0.12;
    positions[i * 3] = emitter.x + jitterX;
    positions[i * 3 + 1] = emitter.y;
    positions[i * 3 + 2] = emitter.z + jitterZ;
    velocities[i * 3] = ((seed % 11) / 11 - 0.5) * 0.13;
    velocities[i * 3 + 1] = 0.26 + (seed % 5) * 0.045;
    velocities[i * 3 + 2] = (((seed >>> 5) % 13) / 13 - 0.5) * 0.12;
    ages[i] = (i % 3) * 0.12;
    lifetimes[i] = 1.8 + (seed % 7) * 0.16;
    alpha[i] = 0;
    sizes[i] = 0.16;
    emitterIndices[i] = emitterIndex;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: `
      attribute float aAlpha;
      attribute float aSize;
      varying float vAlpha;
      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * (240.0 / max(1.0, -mvPosition.z));
        gl_Position = projectionMatrix * mvPosition;
        vAlpha = aAlpha;
      }
    `,
    fragmentShader: `
      varying float vAlpha;
      void main() {
        vec2 p = gl_PointCoord - vec2(0.5);
        float radius = length(p);
        float softEdge = 1.0 - smoothstep(0.12, 0.5, radius);
        float alpha = softEdge * vAlpha;
        gl_FragColor = vec4(vec3(0.72, 0.77, 0.80), alpha);
      }
    `,
  });
  const points = new THREE.Points(geometry, material);
  points.name = 'street-steam-particles';
  points.frustumCulled = false;
  points.visible = false;
  points.renderOrder = 3;
  return { points, emitterPositions, positions, velocities, ages, lifetimes, alpha, sizes, emitterIndices };
}

export function updateStreetSteam(system: StreetSteamSystem, deltaSeconds: number, intensity: number): void {
  const strength = Math.max(0, Math.min(1, Number.isFinite(intensity) ? intensity : 0));
  system.points.visible = strength > 0.015;
  if (!system.points.visible) return;
  const dt = Math.max(0, Math.min(0.08, deltaSeconds));
  for (let i = 0; i < system.ages.length; i++) {
    const emitter = system.emitterPositions[system.emitterIndices[i]];
    system.ages[i] += dt;
    if (system.ages[i] >= system.lifetimes[i]) {
      system.ages[i] = 0;
      system.positions[i * 3] = emitter.x;
      system.positions[i * 3 + 1] = emitter.y;
      system.positions[i * 3 + 2] = emitter.z;
    }
    const age = system.ages[i];
    const progress = Math.min(1, age / system.lifetimes[i]);
    system.positions[i * 3] += system.velocities[i * 3] * dt;
    system.positions[i * 3 + 1] += system.velocities[i * 3 + 1] * dt;
    system.positions[i * 3 + 2] += system.velocities[i * 3 + 2] * dt;
    system.alpha[i] = strength * Math.sin(progress * Math.PI) * 0.22;
    system.sizes[i] = 0.14 + progress * 0.27;
  }
  (system.points.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  (system.points.geometry.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
  (system.points.geometry.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
}

export function updateStreetTrafficSignals(root: THREE.Object3D, elapsedSeconds: number): void {
  const elapsed = Number.isFinite(elapsedSeconds) ? Math.max(0, elapsedSeconds) : 0;
  root.traverse((node) => {
    if (!node.userData.crossingSignal) return;
    const offset = Number(node.userData.phaseOffsetSeconds ?? 0);
    const phase = ((elapsed + offset) % 30 + 30) % 30;
    const redActive = phase < 16;
    const greenActive = phase >= 16 && phase < 28;
    const amberActive = phase >= 14 && phase < 16 || phase >= 28;
    node.traverse((child) => {
      const color = child.userData.signalColor as 'red' | 'amber' | 'green' | undefined;
      if (!color) return;
      const material = (child as THREE.Mesh).material as THREE.MeshStandardMaterial;
      if (!material?.isMaterial || !('emissiveIntensity' in material)) return;
      const active =
        color === 'red' ? redActive :
        color === 'amber' ? amberActive :
        greenActive;
      material.emissiveIntensity = active
        ? Number(child.userData.activeEmissiveIntensity ?? 0.7)
        : Number(child.userData.inactiveEmissiveIntensity ?? 0.035);
    });
  });
}

export function updateStreetPuddles(root: THREE.Object3D, wetness: number): void {
  const strength = THREE.MathUtils.clamp(Number.isFinite(wetness) ? wetness : 0, 0, 1);
  root.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh || !mesh.userData.streetPuddle) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    mesh.visible = strength > 0.08;
    for (const material of materials) {
      if (!material.userData.streetPuddle) continue;
      const maxOpacity = Number(material.userData.maxWetOpacity ?? 0.52);
      material.opacity = maxOpacity * Math.pow(strength, 1.18);
      material.visible = mesh.visible;
    }
  });
}

export function buildStreetEnvironmentForChunk(
  roads: OsmRoad[],
  buildings: OsmBuilding[],
  greenAreas: OsmArea[],
  materials: WorldMaterialLibrary,
  options: { castShadows: boolean; spawnLampLights: boolean; cityName?: string; regionId?: RegionId }
): StreetEnvironmentResult {
  const cityProfile = getCityIdentityProfile(options.cityName ?? '', options.regionId ?? 'england');
  const group = new THREE.Group();
  group.name = 'chunk-streets-and-furniture';
  const detailObjects: THREE.Object3D[] = [];
  const lampLightPositions: Array<[number, number]> = [];

  const lampPlacements: Array<{ x: number; z: number; yaw: number }> = [];
  const bollardPlacements: Array<{ x: number; z: number }> = [];
  const benchPlacements: Array<{ x: number; z: number; yaw: number }> = [];
  const treePlacements: Array<{ x: number; z: number; scale: number; tint: number; species: CityTreeSpecies }> = [];
  const busStopPlacements: Array<{ x: number; z: number; yaw: number; roadName: string | null }> = [];
  const trafficLightPlacements: Array<{ x: number; z: number; yaw: number }> = [];
  const streetSignPlacements: Array<{ x: number; z: number; yaw: number; name: string }> = [];
  const puddlePlacements: Array<{ x: number; z: number; yaw: number; scale: number; seed: number }> = [];
  const steamEmitterPositions: THREE.Vector3[] = [];
  const steamVentMatrices: THREE.Matrix4[] = [];
  const dashMatrices: THREE.Matrix4[] = [];

  const _m = new THREE.Matrix4();
  const _p = new THREE.Vector3();
  const _q = new THREE.Quaternion();
  const _s = new THREE.Vector3();
  const _up = new THREE.Vector3(0, 1, 0);

  const isNearAnyRoadCenter = (x: number, z: number, minPad = 2.6): boolean => {
    for (let i = 0; i < roads.length; i += 1) {
      const r = roads[i];
      if (r.highway === 'footway' || r.highway === 'path') continue;
      for (let j = 0; j < r.points.length - 1; j++) {
        const [ax, az] = r.points[j];
        const [bx, bz] = r.points[j + 1];
        const abx = bx - ax;
        const abz = bz - az;
        const len2 = abx * abx + abz * abz;
        if (len2 < 0.1) continue;
        const t = Math.max(0, Math.min(1, ((x - ax) * abx + (z - az) * abz) / len2));
        const px = ax + abx * t;
        const pz = az + abz * t;
        if (Math.hypot(x - px, z - pz) < r.width * 0.5 + minPad) return true;
      }
    }
    return false;
  };

  for (const road of roads) {
    if (road.points.length < 2) continue;
    const isFoot =
      road.highway === 'footway' ||
      road.highway === 'path' ||
      road.highway === 'steps' ||
      road.highway === 'pedestrian';
    const isMajor =
      road.highway === 'primary' || road.highway === 'secondary' || road.highway === 'trunk' || road.highway === 'tertiary';

    // Rainwater collects in shallow, irregular depressions on wider
    // streets. The meshes are always streamed with the road and their
    // opacity is driven by the active weather state below.
    if (!isFoot && isMajor && road.width >= 6 && puddlePlacements.length < 24) {
      for (const fraction of [0.28, 0.7]) {
        if (puddlePlacements.length >= 24) break;
        const a = road.points[0];
        const b = road.points[road.points.length - 1];
        const dx = b[0] - a[0];
        const dz = b[1] - a[1];
        const len = Math.hypot(dx, dz);
        if (len < 36 || Math.abs(a[0]) > 190 || Math.abs(a[1]) > 190) continue;
        const yaw = Math.atan2(dx, dz);
        const nx = -dz / len;
        const nz = dx / len;
        const side = fraction > 0.5 ? -1 : 1;
        puddlePlacements.push({
          x: a[0] + dx * fraction + nx * side * road.width * 0.18,
          z: a[1] + dz * fraction + nz * side * road.width * 0.18,
          yaw,
          scale: 0.82 + ((road.osmId + Math.round(fraction * 100)) % 7) * 0.065,
          seed: road.osmId + Math.round(fraction * 1000),
        });
      }
    }

    // Road surface ribbon
    const roadGeo = buildRibbonGeometry(road.points, road.width, isFoot ? 0.08 : 0.05);
    if (!roadGeo) continue;
    const roadMesh = new THREE.Mesh(roadGeo, isFoot ? materials.pavement : materials.asphalt);
    roadMesh.receiveShadow = true;
    group.add(roadMesh);

    if (!isFoot && (isMajor || road.width >= 5.5)) {
      // Raised kerbs flanking both sides of road
      const kerbOffset = road.width * 0.5 + 0.22;
      for (const side of [-1, 1]) {
        const kerbGeo = buildRibbonGeometry(road.points, 0.36, 0.095, side * kerbOffset);
        if (kerbGeo) {
          const kMesh = new THREE.Mesh(kerbGeo, materials.kerbConcrete);
          kMesh.receiveShadow = true;
          group.add(kMesh);
          detailObjects.push(kMesh);
        }
      }

      // Dashed centerline markings & crosswalk bars near intersections
      for (let i = 0; i < road.points.length - 1; i++) {
        const [ax, az] = road.points[i];
        const [bx, bz] = road.points[i + 1];
        const dx = bx - ax;
        const dz = bz - az;
        const len = Math.hypot(dx, dz);
        if (len < 6) continue;
        const yaw = Math.atan2(dx, dz);
        const nx = -dz / len;
        const nz = dx / len;

        if (isMajor) {
          const dashCount = Math.min(18, Math.floor(len / 5.5));
          for (let d = 1; d < dashCount; d++) {
            const t = d / dashCount;
            _p.set(ax + dx * t, 0.068, az + dz * t);
            _q.setFromAxisAngle(_up, yaw);
            _s.set(0.18, 1, 2.2);
            _m.compose(_p, _q, _s);
            dashMatrices.push(_m.clone());
          }
        }

        // Crosswalk zebra stripes near start of long major road segment
        if (i === 0 && isMajor && len > 18 && Math.abs(ax) < 160 && Math.abs(az) < 160) {
          const cwDist = 4.2;
          const cx = ax + (dx / len) * cwDist;
          const cz = az + (dz / len) * cwDist;
          const stripes = Math.max(4, Math.min(7, Math.floor(road.width / 1.3)));
          for (let s = 0; s < stripes; s++) {
            const off = (s - (stripes - 1) * 0.5) * 1.05;
            _p.set(cx + nx * off, 0.069, cz + nz * off);
            _q.setFromAxisAngle(_up, yaw);
            _s.set(0.45, 1, 2.6);
            _m.compose(_p, _q, _s);
            dashMatrices.push(_m.clone());
          }

          // A signal pair belongs to the actual marked crossing, not every
          // arbitrary road vertex. Cap density to keep city chunks GPU-safe.
          if (trafficLightPlacements.length < 16) {
            const signalOffset = road.width * 0.5 + 1.0;
            for (const side of [-1, 1]) {
              const tx = cx + nx * signalOffset * side;
              const tz = cz + nz * signalOffset * side;
              if (!findCollidingBuilding(tx, tz, 0.55, buildings)) {
                trafficLightPlacements.push({ x: tx, z: tz, yaw: yaw + (side > 0 ? Math.PI : 0) });
              }
            }
          }
        }

        // Streetlamps, bollards, benches & bus stops deterministically along road edges
        if (Math.abs(ax) < 190 && Math.abs(az) < 190) {
          if (lampPlacements.length < cityProfile.lampBudget && len > 10 && i % 2 === 0) {
            const side = (lampPlacements.length % 2 === 0 ? 1 : -1) * (road.width * 0.5 + 1.15);
            const lx = ax + dx * 0.5 + nx * side;
            const lz = az + dz * 0.5 + nz * side;
            if (!findCollidingBuilding(lx, lz, 0.75, buildings)) {
              lampPlacements.push({ x: lx, z: lz, yaw });
              if (options.spawnLampLights && lampLightPositions.length < 4 && isMajor) {
                lampLightPositions.push([lx, lz]);
              }
            }
          }

          if (isMajor && bollardPlacements.length < 48 && len > 12) {
            for (const f of [0.22, 0.32, 0.42]) {
              const bxPos = ax + dx * f + nx * (road.width * 0.5 + 0.58);
              const bzPos = az + dz * f + nz * (road.width * 0.5 + 0.58);
              if (!findCollidingBuilding(bxPos, bzPos, 0.45, buildings)) {
                bollardPlacements.push({ x: bxPos, z: bzPos });
              }
            }
          }

          if (isMajor && benchPlacements.length < cityProfile.benchBudget && len > 20 && i === 0) {
            const side = -1 * (road.width * 0.5 + 1.7);
            const px = ax + dx * 0.65 + nx * side;
            const pz = az + dz * 0.65 + nz * side;
            if (!findCollidingBuilding(px, pz, 1.1, buildings)) {
              benchPlacements.push({ x: px, z: pz, yaw: yaw + Math.PI * 0.5 });
            }
          }

          if (isMajor && busStopPlacements.length < cityProfile.busStopBudget && len > 28 && i === 0) {
            const side = road.width * 0.5 + 1.85;
            const sx = ax + dx * 0.38 + nx * side;
            const sz = az + dz * 0.38 + nz * side;
            if (!findCollidingBuilding(sx, sz, 1.8, buildings)) {
              busStopPlacements.push({ x: sx, z: sz, yaw, roadName: road.name });
            }
          }

          if (isMajor && road.name && streetSignPlacements.length < 24 && len > 24 && i === 0) {
            const side = -1 * (road.width * 0.5 + 1.25);
            const sx = ax + dx * 0.24 + nx * side;
            const sz = az + dz * 0.24 + nz * side;
            if (!findCollidingBuilding(sx, sz, 0.55, buildings)) {
              streetSignPlacements.push({ x: sx, z: sz, yaw, name: road.name });
            }
          }

          // Road manholes with subtle steam are placed sparingly on major streets.
          if (
            isMajor &&
            len > 34 &&
            steamEmitterPositions.length < 8 &&
            ((road.osmId + i * 3) % 4 === 0)
          ) {
            const t = 0.35 + ((road.osmId + i) % 30) / 100;
            const vx = ax + dx * t;
            const vz = az + dz * t;
            const separated = steamEmitterPositions.every((existing) =>
              Math.hypot(existing.x - vx, existing.z - vz) > 18
            );
            if (separated && !findCollidingBuilding(vx, vz, 0.42, buildings)) {
              const emitter = new THREE.Vector3(vx, 0.085, vz);
              steamEmitterPositions.push(emitter);
              _p.copy(emitter);
              _q.setFromAxisAngle(_up, 0);
              _s.set(1, 1, 1);
              _m.compose(_p, _q, _s);
              steamVentMatrices.push(_m.clone());
            }
          }
        }
      }
    }
  }

  // City-specific park planting: varied species and denser rural greenery.
  for (const area of greenAreas) {
    if (!area.footprint || area.footprint.length < 3) continue;
    let cx = 0;
    let cz = 0;
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const [x, z] of area.footprint) {
      cx += x;
      cz += z;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
    }
    cx /= area.footprint.length;
    cz /= area.footprint.length;
    const maxRadius = Math.max(2.6, Math.min(8.5, Math.min(maxX - minX, maxZ - minZ) * 0.38));
    for (let t = 0; t < cityProfile.parkTreeCount; t++) {
      const angle = (((t * 137.5) + (area.osmId % 97)) % 360) * Math.PI / 180;
      const radius = Math.min(maxRadius, 2.4 + (t % 4) * 1.35);
      const tx = cx + Math.cos(angle) * radius;
      const tz = cz + Math.sin(angle) * radius;
      if (!findCollidingBuilding(tx, tz, 1.8, buildings) && !isNearAnyRoadCenter(tx, tz, 0.8)) {
        treePlacements.push({
          x: tx,
          z: tz,
          scale: 0.78 + ((t * 37 + area.osmId) % 13) * 0.035,
          tint: (t % 4) * 0.045,
          species: cityProfile.treeSpecies[(t + area.osmId) % cityProfile.treeSpecies.length],
        });
      }
    }
  }

  // Instanced road dashes & crosswalk bars
  const dashGeo = new THREE.PlaneGeometry(1, 1);
  dashGeo.rotateX(-Math.PI / 2);
  const dashInst = buildInstancedTransformList(dashGeo, materials.roadMarking, dashMatrices, 'road-markings-instanced');
  if (dashInst) {
    group.add(dashInst);
    detailObjects.push(dashInst);
  }

  // Instanced Victorian streetlamps (multi-part: base/pole/collar/cap + emissive glass)
  if (lampPlacements.length > 0) {
    const poleMats: THREE.Matrix4[] = [];
    const baseMats: THREE.Matrix4[] = [];
    const lanternMats: THREE.Matrix4[] = [];
    const capMats: THREE.Matrix4[] = [];

    for (const lp of lampPlacements) {
      _q.setFromAxisAngle(_up, lp.yaw);
      _s.set(1, 1, 1);

      _p.set(lp.x, 0.4, lp.z);
      _m.compose(_p, _q, _s);
      baseMats.push(_m.clone());

      _p.set(lp.x, 2.55, lp.z);
      _m.compose(_p, _q, _s);
      poleMats.push(_m.clone());

      _p.set(lp.x, 4.55, lp.z);
      _m.compose(_p, _q, _s);
      lanternMats.push(_m.clone());

      _p.set(lp.x, 4.92, lp.z);
      _m.compose(_p, _q, _s);
      capMats.push(_m.clone());
    }

    const bInst = buildInstancedTransformList(
      new THREE.CylinderGeometry(0.18, 0.28, 0.8, 8),
      materials.ironMetal,
      baseMats,
      'lamps-base'
    );
    const pInst = buildInstancedTransformList(
      new THREE.CylinderGeometry(0.06, 0.1, 3.6, 8),
      materials.ironMetal,
      poleMats,
      'lamps-pole',
      undefined,
      options.castShadows
    );
    const lInst = buildInstancedTransformList(
      new THREE.CylinderGeometry(0.24, 0.16, 0.48, 6),
      materials.lampGlass,
      lanternMats,
      'lamps-glass'
    );
    const cInst = buildInstancedTransformList(
      new THREE.ConeGeometry(0.32, 0.28, 6),
      materials.ironMetal,
      capMats,
      'lamps-cap'
    );
    for (const inst of [bInst, pInst, lInst, cInst]) {
      if (inst) {
        group.add(inst);
        detailObjects.push(inst);
      }
    }
  }

  // Irregular shallow water surfaces use the shared water normal map but
  // their own per-chunk physical materials so weather can control opacity.
  for (const [index, placement] of puddlePlacements.entries()) {
    const shape = new THREE.Shape();
    const vertexCount = 11;
    for (let vertex = 0; vertex < vertexCount; vertex++) {
      const angle = (vertex / vertexCount) * Math.PI * 2;
      const noise = 0.78 + (((placement.seed + vertex * 37) >>> 0) % 23) / 100;
      const x = Math.cos(angle) * 1.25 * placement.scale * noise;
      const y = Math.sin(angle) * 0.48 * placement.scale * noise;
      if (vertex === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    }
    shape.closePath();
    const geometry = new THREE.ShapeGeometry(shape, 2);
    geometry.rotateX(-Math.PI / 2);
    geometry.computeVertexNormals();
    const material = materials.water.clone();
    material.color.setHex(0x657783);
    material.roughness = 0.12;
    material.metalness = 0.08;
    material.clearcoat = 1;
    material.clearcoatRoughness = 0.035;
    material.transparent = true;
    material.opacity = 0;
    material.depthWrite = false;
    material.userData.streetPuddle = true;
    material.userData.maxWetOpacity = 0.52;
    const puddle = new THREE.Mesh(geometry, material);
    puddle.name = `road-puddle-${index + 1}`;
    puddle.position.set(placement.x, 0.064, placement.z);
    puddle.rotation.y = placement.yaw;
    puddle.renderOrder = 2;
    puddle.visible = false;
    puddle.userData.streetPuddle = true;
    puddle.castShadow = false;
    puddle.receiveShadow = true;
    group.add(puddle);
    detailObjects.push(puddle);
  }

  // UK-style traffic signals: dark cast-iron mast, signal head and three
  // emissive lenses. These are placed only at generated zebra crossings.
  if (trafficLightPlacements.length > 0) {
    const poleGeometry = new THREE.CylinderGeometry(0.075, 0.105, 4.0, 10);
    const armGeometry = new THREE.CylinderGeometry(0.045, 0.045, 1.05, 8);
    const housingGeometry = new THREE.BoxGeometry(0.34, 1.06, 0.3);
    const poleMaterial = materials.ironMetal;
    const redLens = new THREE.MeshStandardMaterial({
      color: 0x641b1c, emissive: 0xff2424, emissiveIntensity: 0.72, roughness: 0.24,
    });
    const amberLens = new THREE.MeshStandardMaterial({
      color: 0x6e4b13, emissive: 0xffb52a, emissiveIntensity: 0.42, roughness: 0.24,
    });
    const greenLens = new THREE.MeshStandardMaterial({
      color: 0x16472a, emissive: 0x22cf68, emissiveIntensity: 0.12, roughness: 0.24,
    });
    for (let index = 0; index < trafficLightPlacements.length; index++) {
      const placement = trafficLightPlacements[index];
      const signal = new THREE.Group();
      signal.name = `traffic-signal-${index + 1}`;
      signal.position.set(placement.x, 0, placement.z);
      signal.rotation.y = placement.yaw;
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.14, 12), poleMaterial);
      base.position.y = 0.07;
      const pole = new THREE.Mesh(poleGeometry, poleMaterial);
      pole.position.y = 2.0;
      const arm = new THREE.Mesh(armGeometry, poleMaterial);
      arm.rotation.z = Math.PI * 0.5;
      arm.position.set(-0.37, 3.72, 0);
      const housing = new THREE.Mesh(housingGeometry, poleMaterial);
      housing.position.set(-0.85, 3.48, 0);
      signal.add(base, pole, arm, housing);

      const signalLenses: Array<{ color: 'red' | 'amber' | 'green'; material: THREE.Material }> = [
        { color: 'red', material: redLens },
        { color: 'amber', material: amberLens },
        { color: 'green', material: greenLens },
      ];
      for (const [lensIndex, descriptor] of signalLenses.entries()) {
        const lens = new THREE.Mesh(new THREE.SphereGeometry(0.105, 12, 10), descriptor.material);
        lens.name = `traffic-signal-lens-${descriptor.color}`;
        lens.userData.signalColor = descriptor.color;
        lens.userData.activeEmissiveIntensity =
          descriptor.color === 'red' ? 0.82 : descriptor.color === 'amber' ? 0.68 : 0.72;
        lens.userData.inactiveEmissiveIntensity = 0.035;
        lens.position.set(-0.85, 3.84 - lensIndex * 0.34, 0.164);
        signal.add(lens);
      }
      signal.userData.crossingSignal = true;
      signal.userData.phaseOffsetSeconds = (index * 7.5) % 30;
      signal.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.castShadow = options.castShadows;
          mesh.receiveShadow = true;
        }
      });
      group.add(signal);
      detailObjects.push(signal);
      signal.userData.crossingSignal = true;
    }
    // Lens geometries and local materials are unique to this chunk's signals;
    // chunk disposal owns them through the group traversal.
  }

  // Blue-and-white London street-name plates attached to compact iron posts.
  for (const [index, sign] of streetSignPlacements.entries()) {
    const post = new THREE.Group();
    post.name = `street-name-sign-${index + 1}`;
    post.position.set(sign.x, 0, sign.z);
    post.rotation.y = sign.yaw;
    const plate = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.46, 0.09), materials.ironMetal);
    plate.position.set(0, 3.12, 0);
    const nameTexture = createStreetNameTexture(sign.name, options.cityName ?? 'Westminster');
    const faceMaterial = nameTexture
      ? new THREE.MeshBasicMaterial({ map: nameTexture, color: 0xffffff, toneMapped: false })
      : materials.modernGlass;
    const face = new THREE.Mesh(new THREE.BoxGeometry(1.53, 0.34, 0.025), faceMaterial);
    face.position.set(0, 3.12, 0.058);
    face.userData.streetName = sign.name;
    const topRule = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.025, 0.012), materials.brassAccent);
    topRule.position.set(0, 3.27, 0.08);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.075, 3.0, 8), materials.ironMetal);
    pole.position.y = 1.48;
    post.add(plate, face, topRule, pole);
    post.userData.streetName = sign.name;
    post.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = options.castShadows;
        mesh.receiveShadow = true;
      }
    });
    group.add(post);
    detailObjects.push(post);
  }

  // Instanced cast-iron bollards
  if (bollardPlacements.length > 0) {
    const bolMats: THREE.Matrix4[] = [];
    for (const bp of bollardPlacements) {
      _p.set(bp.x, 0.48, bp.z);
      _q.identity();
      _s.set(1, 1, 1);
      _m.compose(_p, _q, _s);
      bolMats.push(_m.clone());
    }
    const bolInst = buildInstancedTransformList(
      new THREE.CylinderGeometry(0.09, 0.12, 0.96, 8),
      materials.ironMetal,
      bolMats,
      'bollards-instanced'
    );
    if (bolInst) {
      group.add(bolInst);
      detailObjects.push(bolInst);
    }
  }

  // Instanced park/street benches (timber seat/back + iron legs)
  if (benchPlacements.length > 0) {
    const seatMats: THREE.Matrix4[] = [];
    const backMats: THREE.Matrix4[] = [];
    for (const bp of benchPlacements) {
      _q.setFromAxisAngle(_up, bp.yaw);
      _s.set(1, 1, 1);
      _p.set(bp.x, 0.46, bp.z);
      _m.compose(_p, _q, _s);
      seatMats.push(_m.clone());

      _p.set(bp.x - Math.sin(bp.yaw) * 0.2, 0.82, bp.z - Math.cos(bp.yaw) * 0.2);
      _m.compose(_p, _q, _s);
      backMats.push(_m.clone());
    }
    const sInst = buildInstancedTransformList(new THREE.BoxGeometry(1.75, 0.1, 0.48), materials.wood, seatMats, 'benches-seat');
    const bkInst = buildInstancedTransformList(new THREE.BoxGeometry(1.75, 0.38, 0.08), materials.wood, backMats, 'benches-back');
    for (const inst of [sInst, bkInst]) {
      if (inst) {
        group.add(inst);
        detailObjects.push(inst);
      }
    }
  }

  // Composite bus stop shelters along major roads
  for (const bs of busStopPlacements) {
    const shelter = new THREE.Group();
    shelter.name = 'bus-stop-shelter';
    shelter.userData.servedRoadName = bs.roadName;
    shelter.position.set(bs.x, 0, bs.z);
    shelter.rotation.y = bs.yaw;

    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.12, 3.6), materials.ironMetal);
    roof.position.y = 2.45;
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.1, 3.4), materials.windowGlassDark);
    panel.position.set(0.66, 1.22, 0);
    const signBar = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.42, 0.72), materials.brassAccent);
    signBar.position.set(-0.62, 2.72, -1.55);
    shelter.add(roof, panel, signBar);
    for (const pz of [-1.55, 1.55]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 2.45, 8), materials.ironMetal);
      post.position.set(0.6, 1.225, pz);
      shelter.add(post);
    }
    group.add(shelter);
    detailObjects.push(shelter);
  }

  // Instanced trunks plus separate plane, conifer, birch and ornamental canopy silhouettes.
  if (treePlacements.length > 0) {
    const trunkMatrices: THREE.Matrix4[] = [];
    const canopyMatrices: Record<CityTreeSpecies, THREE.Matrix4[]> = {
      plane: [], conifer: [], birch: [], ornamental: [],
    };
    const canopyColors: Record<CityTreeSpecies, THREE.Color[]> = {
      plane: [], conifer: [], birch: [], ornamental: [],
    };

    for (const tp of treePlacements) {
      _q.identity();
      _p.set(tp.x, 1.55 * tp.scale, tp.z);
      _s.set(tp.species === 'conifer' ? 0.78 : 1, tp.species === 'conifer' ? 1.18 : 1, tp.species === 'conifer' ? 0.78 : 1);
      _m.compose(_p, _q, _s);
      trunkMatrices.push(_m.clone());

      const color = new THREE.Color(tp.species === 'conifer' ? 0x284234 : 0x2d452f);
      color.offsetHSL(tp.tint * 0.45, 0, tp.tint);
      canopyColors[tp.species].push(color);
      const crownY = tp.species === 'conifer' ? 3.55 : tp.species === 'birch' ? 3.45 : 3.85;
      _p.set(tp.x, crownY * tp.scale, tp.z);
      _s.set(tp.species === 'conifer' ? tp.scale * 0.88 : tp.scale,
        tp.species === 'conifer' ? tp.scale * 1.22 : tp.scale * 0.92,
        tp.species === 'conifer' ? tp.scale * 0.88 : tp.scale);
      _m.compose(_p, _q, _s);
      canopyMatrices[tp.species].push(_m.clone());
    }

    const trunk = buildInstancedTransformList(
      new THREE.CylinderGeometry(0.16, 0.29, 3.1, 7),
      materials.bark,
      trunkMatrices,
      'trees-trunk',
      undefined,
      options.castShadows
    );
    if (trunk) { group.add(trunk); detailObjects.push(trunk); }

    const geometryBySpecies: Record<CityTreeSpecies, THREE.BufferGeometry> = {
      plane: new THREE.IcosahedronGeometry(1.8, 1),
      conifer: new THREE.ConeGeometry(1.7, 3.8, 8),
      birch: new THREE.SphereGeometry(1.55, 9, 7),
      ornamental: new THREE.DodecahedronGeometry(1.55, 1),
    };
    for (const species of ['plane', 'conifer', 'birch', 'ornamental'] as const) {
      if (canopyMatrices[species].length === 0) {
        geometryBySpecies[species].dispose();
        continue;
      }
      const canopy = buildInstancedTransformList(
        geometryBySpecies[species],
        species === 'conifer' ? materials.foliageDark : materials.foliageMid,
        canopyMatrices[species],
        `trees-${species}-canopy`,
        canopyColors[species],
        options.castShadows
      );
      if (canopy) { group.add(canopy); detailObjects.push(canopy); }
    }
  }

  if (steamVentMatrices.length > 0) {
    const ventGeo = new THREE.RingGeometry(0.22, 0.34, 18);
    ventGeo.rotateX(-Math.PI / 2);
    const vents = new THREE.InstancedMesh(ventGeo, materials.ironMetal, steamVentMatrices.length);
    vents.name = 'street-steam-manhole-vents';
    steamVentMatrices.forEach((entry, index) => vents.setMatrixAt(index, entry));
    vents.instanceMatrix.needsUpdate = true;
    vents.computeBoundingSphere();
    group.add(vents);
    detailObjects.push(vents);
  }

  const pedestrianObstacles: PedestrianObstacle[] = [
    ...lampPlacements.map((p, index) => ({ id: `lamp-${index}`, x: p.x, z: p.z, radius: 0.42 })),
    ...bollardPlacements.map((p, index) => ({ id: `bollard-${index}`, x: p.x, z: p.z, radius: 0.24 })),
    ...benchPlacements.map((p, index) => ({ id: `bench-${index}`, x: p.x, z: p.z, radius: 1.02 })),
    ...busStopPlacements.map((p, index) => ({ id: `bus-stop-${index}`, x: p.x, z: p.z, radius: 1.78 })),
    ...trafficLightPlacements.map((p, index) => ({ id: `traffic-signal-${index}`, x: p.x, z: p.z, radius: 0.38 })),
    ...streetSignPlacements.map((p, index) => ({ id: `street-sign-${index}`, x: p.x, z: p.z, radius: 0.3 })),
    ...treePlacements.map((p, index) => ({ id: `tree-${index}`, x: p.x, z: p.z, radius: 0.38 * p.scale })),
  ];

  const steamSystem = createStreetSteamSystem(steamEmitterPositions);
  if (steamSystem) group.add(steamSystem.points);

  return { group, detailObjects, lampLightPositions, lampPlacements, benchPlacements, pedestrianObstacles, steamSystem };
}
