import * as THREE from 'three';
import type { OsmBuilding, RegionId } from '../../shared/types/atlas';
import type { WorldMaterialLibrary } from './materials';
import { getCityIdentityProfile } from './cityIdentity';

export type BuildingMaterialStyle =
  | 'portland-stone'
  | 'bath-stone'
  | 'victorian-brick'
  | 'edinburgh-sandstone'
  | 'stucco-plaster'
  | 'modern-glass'
  | 'concrete'
  | 'timber-clad';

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
  hasBalconies: boolean;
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

export interface BuildingVisualRecord {
  osmId: number;
  category: OsmBuilding['category'];
  center: [number, number];
  width: number;
  depth: number;
  height: number;
  yaw: number;
  sourceObjects: THREE.Object3D[];
}

export interface BuiltBuildingsResult {
  group: THREE.Group;
  detailObjects: THREE.Object3D[];
  entranceMarkers: THREE.Mesh[];
  visualRecords: BuildingVisualRecord[];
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

/**
 * Resolve explicit OpenStreetMap building:material values before applying
 * city-style variation. Unknown or generic values deliberately return null.
 */
export function mapOsmMaterialToStyle(
  materialTag: string | null | undefined,
  regionId: RegionId
): BuildingMaterialStyle | null {
  const value = String(materialTag ?? '').trim().toLowerCase().replace(/[_-]+/g, ' ');
  if (!value || ['yes', 'building', 'unknown', 'stone'].includes(value)) return null;

  if (/brick|terracotta|clay masonry/.test(value)) return 'victorian-brick';
  if (/portland limestone|portland stone|limestone|ashlar/.test(value)) return 'portland-stone';
  if (/bath stone|oolitic/.test(value)) return 'bath-stone';
  if (/sandstone|granite|whinstone|slate masonry/.test(value)) return 'edinburgh-sandstone';
  if (/concrete|reinforced concrete|precast|brutalist/.test(value)) return 'concrete';
  if (/timber|wood|cedar|shingle|larch|oak cladding/.test(value)) return 'timber-clad';
  if (/glass|curtain wall|glazed/.test(value)) return 'modern-glass';
  if (/plaster|stucco|render|roughcast/.test(value)) return 'stucco-plaster';
  if (/aluminium|aluminum|metal|steel|zinc/.test(value)) return 'modern-glass';

  // Generic regional stone tags keep the local architectural palette.
  if (/masonry|stonework/.test(value)) {
    return regionId === 'scotland' ? 'edinburgh-sandstone' : 'portland-stone';
  }
  return null;
}

export function computeBuildingArchitectureSpec(
  building: OsmBuilding,
  regionId: RegionId,
  cityName?: string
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
      hasBalconies: false,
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

  const cityProfile = getCityIdentityProfile(cityName ?? '', regionId);
  let materialStyle: BuildingMaterialStyle;
  const explicitMaterialStyle = mapOsmMaterialToStyle(building.material, regionId);
  if (explicitMaterialStyle) {
    materialStyle = explicitMaterialStyle;
  } else if (cityName) {
    const materials = cityProfile.facadeMaterials;
    if (building.category === 'office' && seed % 3 !== 0 && materials.includes('modern-glass')) {
      materialStyle = 'modern-glass';
    } else if (building.category === 'government' || building.category === 'civic' || building.category === 'museum') {
      const civic = materials.filter((style) => style === 'portland-stone' || style === 'bath-stone' || style === 'edinburgh-sandstone');
      const palette = civic.length > 0 ? civic : materials;
      materialStyle = palette[seed % palette.length] as BuildingMaterialStyle;
    } else {
      materialStyle = materials[seed % materials.length] as BuildingMaterialStyle;
    }
  } else if (building.category === 'office' && (seed % 3 !== 0)) {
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
  } else if (cityName) {
    const roofs = cityProfile.roofStyles;
    const shapedRoof = building.roofShape === 'mansard' || building.roofShape === 'hipped' || building.roofShape === 'gabled';
    const preferred = shapedRoof ? roofs.filter((style) => style === 'mansard-slate' || style === 'terracotta-cap') : roofs;
    const palette = preferred.length > 0 ? preferred : roofs;
    roofVariation = palette[seed % palette.length] as RoofVariation;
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
    hasBalconies:
      (building.category === 'residential' || building.category === 'hotel') &&
      height >= 10.5 &&
      seed % 3 !== 1,
    hasRooftopUnits: height >= 8.0 && seed % 2 === 0,
    materialStyle,
    roofVariation,
    entranceEdge,
  };
}

export interface BuildingAssetFit {
  compatible: boolean;
  widthFit: number;
  depthFit: number;
  heightFit: number;
}

/** Pure category-aware footprint fit for the original local high-detail GLB set. */
export function evaluateBuildingAssetFit(
  category: OsmBuilding['category'],
  width: number,
  depth: number,
  height: number,
  rectangularity: number
): BuildingAssetFit {
  const isRetailFrontage = category === 'retail' || category === 'commercial';
  let predictedWidth: number;
  let predictedDepth: number;
  let predictedHeight: number;

  if (category === 'hotel') {
    predictedWidth = height * (22.6 / 25.3);
    predictedDepth = height * (16.4 / 25.3);
    predictedHeight = height;
  } else if (category === 'residential') {
    predictedWidth = height * (11.7 / 20.0);
    predictedDepth = height * (9.6 / 20.0);
    predictedHeight = height;
  } else if (category === 'office') {
    predictedWidth = height * (19.2 / 37.6);
    predictedDepth = height * (16.8 / 37.6);
    predictedHeight = height;
  } else if (isRetailFrontage) {
    predictedWidth = width;
    predictedDepth = width * (9.0 / 12.9);
    predictedHeight = width * (7.6 / 12.9);
  } else {
    predictedWidth = height * (1.29 / 1.88);
    predictedDepth = height * (1.15 / 1.88);
    predictedHeight = height;
  }

  const widthFit = width / Math.max(0.01, predictedWidth);
  const depthFit = depth / Math.max(0.01, predictedDepth);
  const heightFit = height / Math.max(0.01, predictedHeight);
  const minimumHeight = isRetailFrontage ? 5.5 : 9.5;
  const compatible =
    Number.isFinite(width) &&
    Number.isFinite(depth) &&
    Number.isFinite(height) &&
    Number.isFinite(rectangularity) &&
    rectangularity >= 0.82 &&
    height >= minimumHeight &&
    height <= 38 &&
    width >= 7 &&
    width <= 24 &&
    depth >= 6 &&
    depth <= 19 &&
    widthFit >= 0.72 &&
    widthFit <= 1.35 &&
    depthFit >= 0.72 &&
    depthFit <= 1.35 &&
    heightFit >= 0.72 &&
    heightFit <= 1.35;

  return { compatible, widthFit, depthFit, heightFit };
}

export interface FacadeModuleLayout {
  bayCount: number;
  pilasterFractions: number[];
  floorBandFractions: number[];
}

/** Deterministic bay-and-floor module layout shared by London facade kits. */
export function computeFacadeModuleLayout(edgeLength: number, floorCount: number): FacadeModuleLayout {
  if (!Number.isFinite(edgeLength) || edgeLength < 6 || !Number.isFinite(floorCount) || floorCount < 1) {
    return { bayCount: 0, pilasterFractions: [], floorBandFractions: [] };
  }
  const bays = Math.max(1, Math.min(7, Math.floor((edgeLength - 1.8) / 2.8)));
  const floors = Math.max(1, Math.min(5, Math.floor(floorCount)));
  return {
    bayCount: bays,
    pilasterFractions: Array.from({ length: Math.max(0, bays - 1) }, (_, index) => (index + 1) / bays),
    floorBandFractions: Array.from({ length: Math.max(0, floors - 1) }, (_, index) => (index + 1) / floors),
  };
}

function addDetailedFacadeWindows(
  spec: BuildingArchitectureSpec,
  materials: WorldMaterialLibrary,
  castShadows: boolean
): THREE.Object3D[] {
  if (spec.footprint.length < 3 || spec.upperHeight < 2.8) return [];

  const centroid = spec.footprint.reduce(
    (acc, point) => [acc[0] + point[0] / spec.footprint.length, acc[1] + point[1] / spec.footprint.length] as [number, number],
    [0, 0] as [number, number]
  );
  const edges = spec.footprint.map((a, index) => {
    const b = spec.footprint[(index + 1) % spec.footprint.length];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    return { a, dx, dz, length: Math.hypot(dx, dz) };
  }).filter((edge) => edge.length >= 6).sort((a, b) => b.length - a.length).slice(0, 4);
  if (edges.length === 0) return [];

  const frameMatrices: THREE.Matrix4[] = [];
  const glassMatrices: THREE.Matrix4[] = [];
  const sillMatrices: THREE.Matrix4[] = [];
  const balconySlabMatrices: THREE.Matrix4[] = [];
  const balconyFrontRailMatrices: THREE.Matrix4[] = [];
  const balconySideRailMatrices: THREE.Matrix4[] = [];
  const balconyPostMatrices: THREE.Matrix4[] = [];
  const pilasterMatrices: THREE.Matrix4[] = [];
  const stringCourseMatrices: THREE.Matrix4[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const position = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const matrix = new THREE.Matrix4();

  for (const edge of edges) {
    const nx0 = -edge.dz / edge.length;
    const nz0 = edge.dx / edge.length;
    const midX = edge.a[0] + edge.dx * 0.5;
    const midZ = edge.a[1] + edge.dz * 0.5;
    const pointsOutward = (midX - centroid[0]) * nx0 + (midZ - centroid[1]) * nz0;
    const nx = pointsOutward >= 0 ? nx0 : -nx0;
    const nz = pointsOutward >= 0 ? nz0 : -nz0;
    const yaw = Math.atan2(nx, nz);
    const floorCount = Math.max(1, Math.min(5, Math.floor(spec.upperHeight / 3.05)));
    const moduleLayout = computeFacadeModuleLayout(edge.length, floorCount);
    const count = moduleLayout.bayCount;
    const windowHeight = Math.min(1.52, (spec.upperHeight / floorCount) * 0.58);

    // Reusable stone/brick vertical piers sit between window bays; horizontal
    // string courses align with floor plates. Both are instanced per building.
    if (spec.materialStyle !== 'modern-glass') {
      for (const fraction of moduleLayout.pilasterFractions) {
        const t = Math.min(0.96, Math.max(0.04, fraction));
        position.set(
          edge.a[0] + edge.dx * t + nx * 0.13,
          spec.baseHeight + spec.upperHeight * 0.5,
          edge.a[1] + edge.dz * t + nz * 0.13
        );
        quaternion.setFromAxisAngle(up, yaw);
        scale.set(0.16, spec.upperHeight, 0.24);
        matrix.compose(position, quaternion, scale);
        pilasterMatrices.push(matrix.clone());
      }
      for (const fraction of moduleLayout.floorBandFractions) {
        position.set(
          midX + nx * 0.14,
          spec.baseHeight + spec.upperHeight * fraction,
          midZ + nz * 0.14
        );
        quaternion.setFromAxisAngle(up, yaw);
        scale.set(Math.max(1, edge.length - 0.24), 0.105, 0.25);
        matrix.compose(position, quaternion, scale);
        stringCourseMatrices.push(matrix.clone());
      }
    }
    const windowWidth = Math.min(1.16, (edge.length - 1.4) / (count * 1.7));

    for (let floor = 0; floor < floorCount; floor++) {
      const y = spec.baseHeight + ((floor + 0.5) / floorCount) * spec.upperHeight;
      if (y + windowHeight * 0.56 > spec.height - 0.28) continue;
      for (let index = 0; index < count; index++) {
        const t = (index + 1) / (count + 1);
        const x = edge.a[0] + edge.dx * t + nx * 0.12;
        const z = edge.a[1] + edge.dz * t + nz * 0.12;
        const scaleX = windowWidth * (0.9 + ((spec.seed + index + floor) % 3) * 0.06);
        const scaleY = windowHeight * (0.92 + ((spec.seed + floor) % 2) * 0.04);

        position.set(x, y, z);
        quaternion.setFromAxisAngle(up, yaw);
        scale.set(scaleX, scaleY, 0.14);
        matrix.compose(position, quaternion, scale);
        frameMatrices.push(matrix.clone());

        position.set(x + nx * 0.085, y, z + nz * 0.085);
        scale.set(scaleX * 0.76, scaleY * 0.78, 0.045);
        matrix.compose(position, quaternion, scale);
        glassMatrices.push(matrix.clone());

        position.set(x + nx * 0.12, y - scaleY * 0.55, z + nz * 0.12);
        scale.set(scaleX * 1.2, 0.075, 0.24);
        matrix.compose(position, quaternion, scale);
        sillMatrices.push(matrix.clone());

        // Select a restrained subset of upper-floor residential/hotel windows for balconies.
        if (spec.hasBalconies && floor > 0 && (spec.seed + index + floor * 2) % 4 === 0) {
          const balconyWidth = Math.max(1.05, scaleX * 1.34);
          const balconyDepth = 0.62;
          const balconyY = y - scaleY * 0.58 - 0.055;
          const balconyX = x + nx * 0.42;
          const balconyZ = z + nz * 0.42;
          const tangentX = Math.cos(yaw);
          const tangentZ = -Math.sin(yaw);

          position.set(balconyX, balconyY, balconyZ);
          scale.set(balconyWidth, 0.075, balconyDepth);
          matrix.compose(position, quaternion, scale);
          balconySlabMatrices.push(matrix.clone());

          position.set(
            balconyX + nx * balconyDepth * 0.46,
            balconyY + 0.52,
            balconyZ + nz * balconyDepth * 0.46
          );
          scale.set(balconyWidth, 0.06, 0.045);
          matrix.compose(position, quaternion, scale);
          balconyFrontRailMatrices.push(matrix.clone());

          for (const side of [-1, 1]) {
            position.set(
              balconyX + tangentX * side * balconyWidth * 0.5,
              balconyY + 0.27,
              balconyZ + tangentZ * side * balconyWidth * 0.5
            );
            scale.set(0.045, 0.055, balconyDepth);
            matrix.compose(position, quaternion, scale);
            balconySideRailMatrices.push(matrix.clone());
          }

          for (let post = 0; post <= 4; post++) {
            const offset = (post / 4 - 0.5) * balconyWidth;
            position.set(
              balconyX + tangentX * offset + nx * balconyDepth * 0.46,
              balconyY + 0.27,
              balconyZ + tangentZ * offset + nz * balconyDepth * 0.46
            );
            scale.set(0.038, 0.54, 0.038);
            matrix.compose(position, quaternion, scale);
            balconyPostMatrices.push(matrix.clone());
          }
        }
      }
    }
  }

  if (frameMatrices.length === 0) return [];
  const frameGeo = new THREE.BoxGeometry(1, 1, 1);
  const glassGeo = new THREE.BoxGeometry(1, 1, 1);
  const sillGeo = new THREE.BoxGeometry(1, 1, 1);
  const frames = new THREE.InstancedMesh(frameGeo, materials.corniceTrim, frameMatrices.length);
  const glazing = new THREE.InstancedMesh(glassGeo, materials.modernGlass, glassMatrices.length);
  const sills = new THREE.InstancedMesh(sillGeo, materials.plinthStone, sillMatrices.length);
  const balconySlabs = balconySlabMatrices.length
    ? new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), materials.plinthStone, balconySlabMatrices.length)
    : null;
  const balconyFrontRails = balconyFrontRailMatrices.length
    ? new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), materials.ironMetal, balconyFrontRailMatrices.length)
    : null;
  const balconySideRails = balconySideRailMatrices.length
    ? new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), materials.ironMetal, balconySideRailMatrices.length)
    : null;
  const balconyPosts = balconyPostMatrices.length
    ? new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), materials.ironMetal, balconyPostMatrices.length)
    : null;
  frames.name = `facade-window-frames-${spec.id}`;
  glazing.name = `facade-glazing-${spec.id}`;
  sills.name = `facade-window-sills-${spec.id}`;
  frameMatrices.forEach((entry, index) => frames.setMatrixAt(index, entry));
  glassMatrices.forEach((entry, index) => glazing.setMatrixAt(index, entry));
  sillMatrices.forEach((entry, index) => sills.setMatrixAt(index, entry));
  balconySlabMatrices.forEach((entry, index) => balconySlabs?.setMatrixAt(index, entry));
  balconyFrontRailMatrices.forEach((entry, index) => balconyFrontRails?.setMatrixAt(index, entry));
  balconySideRailMatrices.forEach((entry, index) => balconySideRails?.setMatrixAt(index, entry));
  balconyPostMatrices.forEach((entry, index) => balconyPosts?.setMatrixAt(index, entry));

  const meshes: THREE.Object3D[] = [frames, glazing, sills];
  if (pilasterMatrices.length > 0) {
    const pilasters = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      materials.corniceTrim,
      pilasterMatrices.length
    );
    pilasters.name = `facade-pilasters-${spec.id}`;
    pilasterMatrices.forEach((entry, index) => pilasters.setMatrixAt(index, entry));
    pilasters.instanceMatrix.needsUpdate = true;
    pilasters.computeBoundingSphere();
    meshes.push(pilasters);
  }
  if (stringCourseMatrices.length > 0) {
    const courses = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      materials.corniceTrim,
      stringCourseMatrices.length
    );
    courses.name = `facade-string-courses-${spec.id}`;
    stringCourseMatrices.forEach((entry, index) => courses.setMatrixAt(index, entry));
    courses.instanceMatrix.needsUpdate = true;
    courses.computeBoundingSphere();
    meshes.push(courses);
  }
  if (balconySlabs) meshes.push(balconySlabs);
  if (balconyFrontRails) meshes.push(balconyFrontRails);
  if (balconySideRails) meshes.push(balconySideRails);
  if (balconyPosts) meshes.push(balconyPosts);

  for (const mesh of meshes) {
    if (mesh instanceof THREE.InstancedMesh) mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = castShadows;
    mesh.receiveShadow = true;
    mesh.userData.photorealisticDetailObject = true;
  }
  return meshes;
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

interface OrientedFootprintBounds {
  center: [number, number];
  width: number;
  depth: number;
  yaw: number;
  rectangularity: number;
}

function computeOrientedFootprintBounds(footprint: Array<[number, number]>): OrientedFootprintBounds | null {
  if (footprint.length < 3) return null;
  let polygonArea2 = 0;
  for (let i = 0; i < footprint.length; i++) {
    const a = footprint[i];
    const b = footprint[(i + 1) % footprint.length];
    polygonArea2 += a[0] * b[1] - b[0] * a[1];
  }
  const polygonArea = Math.abs(polygonArea2) * 0.5;
  if (polygonArea < 1) return null;

  let best: {
    area: number;
    minU: number;
    maxU: number;
    minV: number;
    maxV: number;
    cos: number;
    sin: number;
  } | null = null;

  for (let i = 0; i < footprint.length; i++) {
    const a = footprint[i];
    const b = footprint[(i + 1) % footprint.length];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const length = Math.hypot(dx, dz);
    if (length < 0.5) continue;
    const cos = dx / length;
    const sin = dz / length;
    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;
    for (const [x, z] of footprint) {
      const u = x * cos + z * sin;
      const v = -x * sin + z * cos;
      minU = Math.min(minU, u);
      maxU = Math.max(maxU, u);
      minV = Math.min(minV, v);
      maxV = Math.max(maxV, v);
    }
    const area = (maxU - minU) * (maxV - minV);
    if (area > 0 && (!best || area < best.area)) {
      best = { area, minU, maxU, minV, maxV, cos, sin };
    }
  }

  if (!best) return null;
  let width = best.maxU - best.minU;
  let depth = best.maxV - best.minV;
  const midU = (best.minU + best.maxU) * 0.5;
  const midV = (best.minV + best.maxV) * 0.5;
  const centerX = midU * best.cos - midV * best.sin;
  const centerZ = midU * best.sin + midV * best.cos;
  let yaw = -Math.atan2(best.sin, best.cos);
  if (depth > width) {
    const oldWidth = width;
    width = depth;
    depth = oldWidth;
    yaw -= Math.PI * 0.5;
  }
  return {
    center: [centerX, centerZ],
    width,
    depth,
    yaw,
    rectangularity: polygonArea / best.area,
  };
}

/**
 * Select the closest LOD-eligible OSM buildings for the authored GLB tier.
 * Near-field procedural geometry remains canonical; the imported replacement
 * is mounted only beyond the engine's 90m transition threshold.
 */
export function selectNearestBuildingVisualRecords(
  records: readonly BuildingVisualRecord[],
  playerX: number,
  playerZ: number,
  limit = 6,
  minimumDistance = 90
): BuildingVisualRecord[] {
  if (
    !Number.isFinite(playerX) ||
    !Number.isFinite(playerZ) ||
    !Number.isFinite(limit) ||
    limit <= 0 ||
    !Number.isFinite(minimumDistance) ||
    minimumDistance < 0
  ) {
    return [];
  }
  const maxRecords = Math.floor(limit);
  const minimumDistanceSquared = minimumDistance * minimumDistance;
  return records
    .filter((record) =>
      Number.isFinite(record.center[0]) &&
      Number.isFinite(record.center[1]) &&
      Number.isFinite(record.osmId)
    )
    .map((record) => {
      const dx = record.center[0] - playerX;
      const dz = record.center[1] - playerZ;
      return { record, distanceSquared: dx * dx + dz * dz };
    })
    .filter(({ distanceSquared }) => distanceSquared >= minimumDistanceSquared)
    .sort((a, b) =>
      a.distanceSquared - b.distanceSquared ||
      a.record.osmId - b.record.osmId
    )
    .slice(0, maxRecords)
    .map(({ record }) => record);
}

export function buildBuildingsForChunk(
  buildings: OsmBuilding[],
  regionId: RegionId,
  materials: WorldMaterialLibrary,
  castShadows: boolean,
  cityName?: string
): BuiltBuildingsResult {
  const group = new THREE.Group();
  group.name = 'chunk-buildings';
  const detailObjects: THREE.Object3D[] = [];
  const entranceMarkers: THREE.Mesh[] = [];
  const visualRecords: BuildingVisualRecord[] = [];
  let validCount = 0;
  let skippedCount = 0;

  const wallMap: Record<BuildingMaterialStyle, THREE.MeshStandardMaterial> = {
    'portland-stone': materials.portlandStone,
    'bath-stone': materials.bathStone,
    'victorian-brick': materials.victorianBrick,
    'edinburgh-sandstone': materials.edinburghSandstone,
    'stucco-plaster': materials.stuccoPlaster,
    'modern-glass': materials.modernGlass,
    concrete: materials.concrete,
    'timber-clad': materials.wood,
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
    const spec = computeBuildingArchitectureSpec(b, regionId, cityName);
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
    const replacementSourceObjects: THREE.Object3D[] = [baseMesh];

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
    replacementSourceObjects.push(upperMesh);

    // Instanced sash windows, projecting stone sills and reflective glazing add
    // a consistent architectural scale cue without creating one draw call per pane.
    const facadeWindows = addDetailedFacadeWindows(spec, materials, castShadows);
    facadeWindows.forEach((mesh) => {
      group.add(mesh);
      replacementSourceObjects.push(mesh);
      detailObjects.push(mesh);
    });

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
      capMesh.userData.photorealisticDetailObject = true;
      detailObjects.push(capMesh);
      replacementSourceObjects.push(capMesh);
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
        canopy.userData.photorealisticDetailObject = true;
        detailObjects.push(canopy);
        replacementSourceObjects.push(canopy);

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
        awning.userData.photorealisticDetailObject = true;
        detailObjects.push(awning);
        replacementSourceObjects.push(awning);
      }
    }

    // A realistic four-storey CC0 city asset is used only for clean, compatible office/commercial footprints.
    // OSM geometry remains the source of truth for ground-level collision, entrances, and world placement.
    if (!spec.hasRooftopUnits &&
        (b.category === 'office' || b.category === 'commercial' || b.category === 'retail' || b.category === 'hotel' || b.category === 'residential')) {
      const bounds = computeOrientedFootprintBounds(spec.footprint);
      if (bounds) {
        const fit = evaluateBuildingAssetFit(
          b.category,
          bounds.width,
          bounds.depth,
          spec.height,
          bounds.rectangularity
        );
        const compatible = fit.compatible;

        if (compatible) {
          replacementSourceObjects.forEach((obj) => {
            obj.userData.photorealisticLodSource = true;
          });
          visualRecords.push({
            osmId: spec.osmId,
            category: b.category,
            center: bounds.center,
            width: bounds.width,
            depth: bounds.depth,
            height: spec.height,
            yaw: bounds.yaw,
            sourceObjects: replacementSourceObjects,
          });
        }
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

  return { group, detailObjects, entranceMarkers, visualRecords, validCount, skippedCount };
}
