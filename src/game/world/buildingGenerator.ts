import * as THREE from 'three';
import type { OsmBuilding, RegionId } from '../../shared/types/atlas';
import type { WorldMaterialLibrary } from './materials';

export type BuildingMaterialStyle =
  | 'portland-stone'
  | 'bath-stone'
  | 'victorian-brick'
  | 'edinburgh-sandstone'
  | 'stucco-plaster'
  | 'modern-glass';

export type RoofVariation = 'flat-parapet' | 'mansard-slate' | 'terracotta-cap' | 'zinc-crown';

export interface BuildingArchitectureSpec {
  id: string;
  osmId: number;
  seed: number;
  valid: boolean;
  footprint: Array<[number, number]>;
  height: number;
  baseHeight: number;
  upperHeight: number;
  hasStorefront: boolean;
  hasAwning: boolean;
  hasCornice: boolean;
  hasRooftopUnits: boolean;
  materialStyle: BuildingMaterialStyle;
  roofVariation: RoofVariation;
  entranceEdge: {
    mx: number;
    mz: number;
    nx: number;
    nz: number;
    yaw: number;
    width: number;
  } | null;
}

export interface BuiltBuildingsResult {
  group: THREE.Group;
  detailObjects: THREE.Object3D[];
  entranceMarkers: THREE.Mesh[];
  validCount: number;
  skippedCount: number;
}

function hashSeed(input: number): number {
  let h = (input ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

export function sanitizeFootprint(footprint: Array<[number, number]>): Array<[number, number]> {
  if (!Array.isArray(footprint) || footprint.length < 3) return [];
  const cleaned: Array<[number, number]> = [];
  for (const pt of footprint) {
    if (!Array.isArray(pt) || pt.length < 2) continue;
    const x = pt[0];
    const z = pt[1];
    if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
    const prev = cleaned[cleaned.length - 1];
    if (!prev || Math.hypot(x - prev[0], z - prev[1]) > 0.25) {
      cleaned.push([x, z]);
    }
  }
  if (cleaned.length >= 2) {
    const first = cleaned[0];
    const last = cleaned[cleaned.length - 1];
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) < 0.25) {
      cleaned.pop();
    }
  }
  if (cleaned.length < 3) return [];
  // Signed area check to skip collinear / zero-area degenerate footprints
  let area2 = 0;
  for (let i = 0; i < cleaned.length; i++) {
    const a = cleaned[i];
    const b = cleaned[(i + 1) % cleaned.length];
    area2 += a[0] * b[1] - b[0] * a[1];
  }
  if (Math.abs(area2) < 2.0) return [];
  // Ensure consistent winding
  if (area2 < 0) cleaned.reverse();
  return cleaned;
}

export function computeBuildingArchitectureSpec(
  building: OsmBuilding,
  regionId: RegionId
): BuildingArchitectureSpec {
  const seed = hashSeed(building.osmId || building.id.length * 131);
  const footprint = sanitizeFootprint(building.footprint);
  const rawHeight = Number.isFinite(building.height) ? building.height : 12;
  const height = Math.max(4.2, Math.min(180, rawHeight));

  if (footprint.length < 3) {
    return {
      id: building.id,
      osmId: building.osmId,
      seed,
      valid: false,
      footprint: [],
      height,
      baseHeight: 0,
      upperHeight: height,
      hasStorefront: false,
      hasAwning: false,
      hasCornice: false,
      hasRooftopUnits: false,
      materialStyle: 'portland-stone',
      roofVariation: 'flat-parapet',
      entranceEdge: null,
    };
  }

  const isCommercial =
    building.category === 'cafe' ||
    building.category === 'restaurant' ||
    building.category === 'retail' ||
    building.category === 'hotel' ||
    building.category === 'commercial';

  const baseHeight = Math.min(height * 0.42, isCommercial ? 4.2 : 3.4);
  const upperHeight = Math.max(1.2, height - baseHeight);

  let materialStyle: BuildingMaterialStyle;
  if (building.category === 'office' && (seed % 3 !== 0)) {
    materialStyle = 'modern-glass';
  } else if (regionId === 'scotland') {
    materialStyle = seed % 5 === 0 ? 'victorian-brick' : 'edinburgh-sandstone';
  } else if (building.category === 'government' || building.category === 'civic' || building.category === 'museum') {
    materialStyle = seed % 3 === 0 ? 'bath-stone' : 'portland-stone';
  } else if (building.category === 'residential') {
    const r = seed % 4;
    materialStyle = r === 0 ? 'victorian-brick' : r === 1 ? 'stucco-plaster' : r === 2 ? 'bath-stone' : 'portland-stone';
  } else {
    const r = seed % 4;
    materialStyle = r === 0 ? 'portland-stone' : r === 1 ? 'victorian-brick' : r === 2 ? 'bath-stone' : 'stucco-plaster';
  }

  let roofVariation: RoofVariation = 'flat-parapet';
  if (materialStyle === 'modern-glass') {
    roofVariation = 'zinc-crown';
  } else if (building.roofShape === 'mansard' || building.roofShape === 'hipped' || building.roofShape === 'gabled') {
    roofVariation = seed % 3 === 0 ? 'terracotta-cap' : 'mansard-slate';
  } else if (seed % 3 === 0) {
    roofVariation = 'mansard-slate';
  } else if (seed % 5 === 0) {
    roofVariation = 'zinc-crown';
  }

  let entranceEdge: BuildingArchitectureSpec['entranceEdge'] = null;
  if (footprint.length >= 2) {
    // Pick longest street-facing edge deterministically for awning/entrance canopy
    let bestIdx = 0;
    let bestLen = 0;
    for (let i = 0; i < Math.min(footprint.length, 4); i++) {
      const a = footprint[i];
      const b = footprint[(i + 1) % footprint.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len > bestLen) {
        bestLen = len;
        bestIdx = i;
      }
    }
    const a = footprint[building.enterable ? 0 : bestIdx];
    const b = footprint[building.enterable ? 1 : (bestIdx + 1) % footprint.length];
    const mx = (a[0] + b[0]) * 0.5;
    const mz = (a[1] + b[1]) * 0.5;
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz) || 1;
    let nx = -dz / len;
    let nz = dx / len;
    const outDist = Math.hypot(mx + nx * 1.4 - building.center[0], mz + nz * 1.4 - building.center[1]);
    const inDist = Math.hypot(mx - building.center[0], mz - building.center[1]);
    if (outDist < inDist) {
      nx = -nx;
      nz = -nz;
    }
    entranceEdge = {
      mx,
      mz,
      nx,
      nz,
      yaw: Math.atan2(dx, dz),
      width: Math.min(len * 0.65, isCommercial ? 5.2 : 2.8),
    };
  }

  return {
    id: building.id,
    osmId: building.osmId,
    seed,
    valid: true,
    footprint,
    height,
    baseHeight,
    upperHeight,
    hasStorefront: isCommercial && height >= 6.5,
    hasAwning: isCommercial && Boolean(entranceEdge && entranceEdge.width >= 2.2),
    hasCornice: height >= 7.0,
    hasRooftopUnits: height >= 8.0 && seed % 2 === 0,
    materialStyle,
    roofVariation,
    entranceEdge,
  };
}

function makeShapeFromFootprint(
  fp: Array<[number, number]>,
  holes?: Array<Array<[number, number]>>
): THREE.Shape {
  const shape = new THREE.Shape();
  for (let i = 0; i < fp.length; i++) {
    const [x, z] = fp[i];
    if (i === 0) shape.moveTo(x, -z);
    else shape.lineTo(x, -z);
  }
  shape.closePath();
  if (holes && holes.length > 0) {
    for (const ring of holes) {
      if (ring.length < 3) continue;
      const holePath = new THREE.Path();
      for (let i = 0; i < ring.length; i++) {
        const [x, z] = ring[i];
        if (i === 0) holePath.moveTo(x, -z);
        else holePath.lineTo(x, -z);
      }
      holePath.closePath();
      shape.holes.push(holePath);
    }
  }
  return shape;
}

function applyBoxWorldUvScale(geo: THREE.BufferGeometry, scaleU: number, scaleV: number): void {
  const uv = geo.attributes.uv;
  if (!uv) return;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * scaleU, uv.getY(i) * scaleV);
  }
  uv.needsUpdate = true;
}

export function buildBuildingsForChunk(
  buildings: OsmBuilding[],
  regionId: RegionId,
  materials: WorldMaterialLibrary,
  castShadows: boolean
): BuiltBuildingsResult {
  const group = new THREE.Group();
  group.name = 'chunk-buildings';
  const detailObjects: THREE.Object3D[] = [];
  const entranceMarkers: THREE.Mesh[] = [];
  let validCount = 0;
  let skippedCount = 0;

  const wallMap: Record<BuildingMaterialStyle, THREE.MeshStandardMaterial> = {
    'portland-stone': materials.portlandStone,
    'bath-stone': materials.bathStone,
    'victorian-brick': materials.victorianBrick,
    'edinburgh-sandstone': materials.edinburghSandstone,
    'stucco-plaster': materials.stuccoPlaster,
    'modern-glass': materials.modernGlass,
  };
  const roofMap: Record<RoofVariation, THREE.MeshStandardMaterial> = {
    'flat-parapet': materials.roofSlate,
    'mansard-slate': materials.roofSlate,
    'terracotta-cap': materials.roofTerracotta,
    'zinc-crown': materials.roofZinc,
  };

  // Shared micro-geometries reused across all buildings in chunk
  const hvacGeo = new THREE.BoxGeometry(1.7, 0.95, 1.3);
  const chimneyGeo = new THREE.BoxGeometry(0.75, 1.8, 0.75);
  const doorCanopyGeo = new THREE.BoxGeometry(2.6, 0.16, 1.25);
  const markerGeo = new THREE.BoxGeometry(1.8, 0.08, 0.72);
  const parapetPositions: Array<{ cx: number; cz: number; y: number; sx: number; sz: number }> = [];
  const hvacTransforms: THREE.Matrix4[] = [];
  const chimneyTransforms: THREE.Matrix4[] = [];
  const _m = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _p = new THREE.Vector3();
  const _s = new THREE.Vector3();

  for (const b of buildings) {
    const spec = computeBuildingArchitectureSpec(b, regionId);
    if (!spec.valid) {
      skippedCount++;
      continue;
    }
    validCount++;

    const shape = makeShapeFromFootprint(spec.footprint, b.holes);
    const roofMat = roofMap[spec.roofVariation];
    const upperWallMat = wallMap[spec.materialStyle];
    const baseWallMat = spec.hasStorefront ? materials.commercialStorefront : materials.plinthStone;

    // 1. Ground-floor base / commercial storefront band
    const baseGeo = new THREE.ExtrudeGeometry(shape, {
      depth: spec.baseHeight,
      bevelEnabled: false,
    });
    baseGeo.rotateX(-Math.PI / 2);
    applyBoxWorldUvScale(baseGeo, spec.hasStorefront ? 0.1 : 0.08, spec.hasStorefront ? 1 / Math.max(2.5, spec.baseHeight) : 0.08);
    const baseMesh = new THREE.Mesh(baseGeo, [materials.corniceTrim, baseWallMat]);
    baseMesh.name = `bldg-base-${spec.id}`;
    baseMesh.userData.osmId = spec.osmId;
    baseMesh.castShadow = castShadows;
    baseMesh.receiveShadow = true;
    group.add(baseMesh);

    // 2. Upper facade volume with varied architectural materials
    const upperGeo = new THREE.ExtrudeGeometry(shape, {
      depth: spec.upperHeight,
      bevelEnabled: spec.hasCornice && spec.materialStyle !== 'modern-glass',
      bevelThickness: spec.hasCornice ? 0.16 : 0,
      bevelSize: spec.hasCornice ? 0.18 : 0,
      bevelSegments: 1,
    });
    upperGeo.rotateX(-Math.PI / 2);
    applyBoxWorldUvScale(upperGeo, 0.075, 0.075);
    const upperMesh = new THREE.Mesh(upperGeo, [roofMat, upperWallMat]);
    upperMesh.position.y = spec.baseHeight;
    upperMesh.name = `bldg-${spec.id}`;
    upperMesh.userData.osmId = spec.osmId;
    upperMesh.castShadow = castShadows;
    upperMesh.receiveShadow = true;
    group.add(upperMesh);

    // 3. Cornice / parapet crown rim (subtle stepped roof silhouette)
    if (spec.hasCornice) {
      const capHeight = spec.roofVariation === 'mansard-slate' || spec.roofVariation === 'terracotta-cap' ? 1.55 : 0.52;
      const capGeo = new THREE.ExtrudeGeometry(shape, {
        depth: capHeight,
        bevelEnabled: true,
        bevelThickness: spec.roofVariation === 'mansard-slate' ? 0.48 : 0.12,
        bevelSize: spec.roofVariation === 'mansard-slate' ? -0.45 : 0.24,
        bevelSegments: 1,
      });
      capGeo.rotateX(-Math.PI / 2);
      const capMesh = new THREE.Mesh(
        capGeo,
        spec.roofVariation === 'flat-parapet' ? materials.corniceTrim : roofMat
      );
      capMesh.position.y = spec.height + (spec.hasCornice && spec.materialStyle !== 'modern-glass' ? 0.12 : 0);
      capMesh.receiveShadow = true;
      group.add(capMesh);
      detailObjects.push(capMesh);
    }

    // 4. Rooftop mechanical units / chimney stacks batched via InstancedMesh
    if (spec.hasRooftopUnits) {
      const rx = b.center[0] + ((spec.seed % 5) - 2) * 0.85;
      const rz = b.center[1] + (((spec.seed >> 3) % 5) - 2) * 0.85;
      const topY = spec.height + (spec.roofVariation === 'mansard-slate' ? 1.55 : 0.55);
      if (spec.materialStyle === 'modern-glass' || spec.seed % 3 === 0) {
        _p.set(rx, topY + 0.45, rz);
        _q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, ((spec.seed % 4) * Math.PI) / 2);
        _s.set(0.8 + (spec.seed % 3) * 0.25, 0.85 + (spec.seed % 2) * 0.3, 0.85);
        _m.compose(_p, _q, _s);
        hvacTransforms.push(_m.clone());
      } else {
        _p.set(rx, topY + 0.85, rz);
        _q.identity();
        _s.set(1, 0.8 + (spec.seed % 3) * 0.25, 1);
        _m.compose(_p, _q, _s);
        chimneyTransforms.push(_m.clone());
      }
      parapetPositions.push({ cx: rx, cz: rz, y: topY, sx: 1, sz: 1 });
    }

    // 5. Commercial awnings & projecting entrance canopies
    if (spec.entranceEdge && (spec.hasAwning || b.enterable)) {
      const e = spec.entranceEdge;
      if (b.enterable) {
        const canopy = new THREE.Mesh(doorCanopyGeo, materials.ironMetal);
        canopy.position.set(e.mx + e.nx * 0.6, 3.05, e.mz + e.nz * 0.6);
        canopy.rotation.y = e.yaw;
        group.add(canopy);
        detailObjects.push(canopy);

        const marker = new THREE.Mesh(markerGeo, materials.doorGlow);
        marker.position.set(e.mx + e.nx * 0.58, 0.14, e.mz + e.nz * 0.58);
        marker.rotation.y = e.yaw;
        marker.name = `entrance-${spec.id}`;
        group.add(marker);
        entranceMarkers.push(marker);
      } else if (spec.hasAwning) {
        const awningMat = spec.seed % 2 === 0 ? materials.awningCanvasDark : materials.awningCanvasBurgundy;
        const awningGeo = new THREE.BoxGeometry(Math.min(4.6, e.width), 0.14, 1.35);
        const awning = new THREE.Mesh(awningGeo, awningMat);
        awning.position.set(e.mx + e.nx * 0.65, 3.2, e.mz + e.nz * 0.65);
        awning.rotation.y = e.yaw;
        awning.rotation.x = 0.22;
        group.add(awning);
        detailObjects.push(awning);
      }
    }
  }

  if (hvacTransforms.length > 0) {
    const hvacInst = new THREE.InstancedMesh(hvacGeo, materials.roofHvacMetal, hvacTransforms.length);
    hvacInst.name = 'rooftop-hvac-instanced';
    hvacTransforms.forEach((m, i) => hvacInst.setMatrixAt(i, m));
    hvacInst.instanceMatrix.needsUpdate = true;
    hvacInst.computeBoundingSphere();
    group.add(hvacInst);
    detailObjects.push(hvacInst);
  } else {
    hvacGeo.dispose();
  }

  if (chimneyTransforms.length > 0) {
    const chimInst = new THREE.InstancedMesh(chimneyGeo, materials.victorianBrick, chimneyTransforms.length);
    chimInst.name = 'rooftop-chimneys-instanced';
    chimneyTransforms.forEach((m, i) => chimInst.setMatrixAt(i, m));
    chimInst.instanceMatrix.needsUpdate = true;
    chimInst.computeBoundingSphere();
    group.add(chimInst);
    detailObjects.push(chimInst);
  } else {
    chimneyGeo.dispose();
  }

  return { group, detailObjects, entranceMarkers, validCount, skippedCount };
}
