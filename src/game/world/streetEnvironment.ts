import * as THREE from 'three';
import type { OsmArea, OsmBuilding, OsmRoad } from '../../shared/types/atlas';
import { findCollidingBuilding } from '../../geospatial/transforms';
import type { RegionId } from '../../shared/types/atlas';
import type { WorldMaterialLibrary } from './materials';
import { getCityIdentityProfile, type CityTreeSpecies } from './cityIdentity';

export interface StreetEnvironmentResult {
  group: THREE.Group;
  detailObjects: THREE.Object3D[];
  lampLightPositions: Array<[number, number]>;
  lampPlacements: Array<{ x: number; z: number; yaw: number }>;
  benchPlacements: Array<{ x: number; z: number; yaw: number }>;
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
  const busStopPlacements: Array<{ x: number; z: number; yaw: number }> = [];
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
              busStopPlacements.push({ x: sx, z: sz, yaw });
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

  return { group, detailObjects, lampLightPositions, lampPlacements, benchPlacements };
}
