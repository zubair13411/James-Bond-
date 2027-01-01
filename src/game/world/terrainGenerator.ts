import * as THREE from 'three';
import type { OsmBuilding, OsmRoad, WorldTerrainGrid } from '../../shared/types/atlas';
import { SpatialHashGrid } from '../../geospatial/spatialIndex';

export interface BuiltTerrainResult {
  group: THREE.Group;
  vertexCount: number;
  flatVertexCount: number;
  minHeightM: number;
  maxHeightM: number;
}

function pointToSegmentDistanceSquared(
  x: number,
  z: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): number {
  const dx = bx - ax;
  const dz = bz - az;
  const lengthSquared = dx * dx + dz * dz;
  if (lengthSquared < 1e-6) return (x - ax) ** 2 + (z - az) ** 2;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / lengthSquared));
  const px = ax + dx * t;
  const pz = az + dz * t;
  return (x - px) ** 2 + (z - pz) ** 2;
}

function pointInsideFootprint(x: number, z: number, footprint: Array<[number, number]>): boolean {
  if (footprint.length < 3) return false;
  let inside = false;
  for (let i = 0, j = footprint.length - 1; i < footprint.length; j = i++) {
    const [xi, zi] = footprint[i];
    const [xj, zj] = footprint[j];
    const crosses = (zi > z) !== (zj > z) &&
      x < ((xj - xi) * (z - zi)) / ((zj - zi) || 1e-9) + xi;
    if (crosses) inside = !inside;
  }
  return inside;
}

interface TerrainRoadSegment {
  a: [number, number];
  b: [number, number];
  clearanceSquared: number;
}

interface TerrainBuildingFootprint {
  building: OsmBuilding;
  radius: number;
}

function buildDevelopedSurfaceIndex(roads: OsmRoad[], buildings: OsmBuilding[]) {
  const roadGrid = new SpatialHashGrid<TerrainRoadSegment>(32);
  const buildingGrid = new SpatialHashGrid<TerrainBuildingFootprint>(32);

  for (const road of roads) {
    if (!road.points || road.points.length < 2) continue;
    const clearance = Math.max(5, (Number.isFinite(road.width) ? road.width : 4) * 0.5 + 9);
    for (let i = 0; i < road.points.length - 1; i++) {
      const a = road.points[i];
      const b = road.points[i + 1];
      if (!a || !b) continue;
      roadGrid.insert({ a, b, clearanceSquared: clearance * clearance }, {
        minX: Math.min(a[0], b[0]) - clearance,
        minZ: Math.min(a[1], b[1]) - clearance,
        maxX: Math.max(a[0], b[0]) + clearance,
        maxZ: Math.max(a[1], b[1]) + clearance,
      });
    }
  }

  for (const building of buildings) {
    const footprint = building.footprint;
    if (!footprint || footprint.length < 3) continue;
    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minZ = Number.POSITIVE_INFINITY;
    let maxZ = Number.NEGATIVE_INFINITY;
    for (const [x, z] of footprint) {
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
    }
    const radius = Math.max(7, Math.min(22, Math.max(maxX - minX, maxZ - minZ) * 0.5 + 5));
    buildingGrid.insert({ building, radius }, {
      minX: minX - radius,
      minZ: minZ - radius,
      maxX: maxX + radius,
      maxZ: maxZ + radius,
    });
  }

  return { roadGrid, buildingGrid };
}

function isDevelopedSurface(
  x: number,
  z: number,
  index: ReturnType<typeof buildDevelopedSurfaceIndex>
): boolean {
  for (const segment of index.roadGrid.queryRadius(x, z, 0.5)) {
    if (
      pointToSegmentDistanceSquared(x, z, segment.a[0], segment.a[1], segment.b[0], segment.b[1]) <=
      segment.clearanceSquared
    ) return true;
  }

  for (const candidate of index.buildingGrid.queryRadius(x, z, 0.5)) {
    const { building, radius } = candidate;
    if (pointInsideFootprint(x, z, building.footprint)) return true;
    if (Math.hypot(x - building.center[0], z - building.center[1]) <= radius) return true;
  }
  return false;
}

function sampleElevation(
  grid: WorldTerrainGrid,
  x: number,
  z: number,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number
): number {
  const pointIndex = (row: number, column: number) => row * grid.columns + column;
  const columnPosition = Math.max(0, Math.min(grid.columns - 1, ((x - minX) / Math.max(1e-6, maxX - minX)) * (grid.columns - 1)));
  // OSM/DEM query rows run south-to-north; Three.js Z decreases northward.
  const rowPosition = Math.max(0, Math.min(grid.rows - 1, ((maxZ - z) / Math.max(1e-6, maxZ - minZ)) * (grid.rows - 1)));
  const c0 = Math.floor(columnPosition);
  const c1 = Math.min(grid.columns - 1, c0 + 1);
  const r0 = Math.floor(rowPosition);
  const r1 = Math.min(grid.rows - 1, r0 + 1);
  const tx = columnPosition - c0;
  const tz = rowPosition - r0;
  const a = grid.points[pointIndex(r0, c0)].elevationM;
  const b = grid.points[pointIndex(r0, c1)].elevationM;
  const c = grid.points[pointIndex(r1, c0)].elevationM;
  const d = grid.points[pointIndex(r1, c1)].elevationM;
  const top = a + (b - a) * tx;
  const bottom = c + (d - c) * tx;
  return top + (bottom - top) * tz;
}

/**
 * Builds a real DEM-derived local terrain mesh. OSM streets and building plots
 * are flattened back to the authored zero-height gameplay plane, so existing
 * collision/navmesh systems remain aligned while parks and undeveloped ground
 * retain their sampled elevation relief.
 */
export function buildTerrainForChunk(
  terrain: WorldTerrainGrid | undefined,
  roads: OsmRoad[],
  buildings: OsmBuilding[],
  material: THREE.Material,
  subdivisions = 36
): BuiltTerrainResult | null {
  if (!terrain || terrain.columns < 2 || terrain.rows < 2 ||
      terrain.points.length !== terrain.columns * terrain.rows ||
      terrain.points.some((point) =>
        !Number.isFinite(point.x) || !Number.isFinite(point.z) || !Number.isFinite(point.elevationM)
      )) {
    return null;
  }

  const xs = terrain.points.map((point) => point.x);
  const zs = terrain.points.map((point) => point.z);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minZ = Math.min(...zs);
  const maxZ = Math.max(...zs);
  if (maxX - minX < 30 || maxZ - minZ < 30) return null;

  const segments = Math.max(8, Math.min(160, Math.floor(subdivisions)));
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const grassColor = new THREE.Color(0x567a4c);
  const drySoilColor = new THREE.Color(0x80694f);
  const exposedRockColor = new THREE.Color(0x858987);
  const cellX = Math.max(1, (maxX - minX) / Math.max(1, terrain.columns - 1));
  const cellZ = Math.max(1, (maxZ - minZ) / Math.max(1, terrain.rows - 1));
  let flatVertexCount = 0;
  let minHeightM = Number.POSITIVE_INFINITY;
  let maxHeightM = Number.NEGATIVE_INFINITY;
  const reference = terrain.referenceElevationM;
  const developedSurfaceIndex = buildDevelopedSurfaceIndex(roads, buildings);

  for (let row = 0; row <= segments; row++) {
    const z = minZ + ((maxZ - minZ) * row) / segments;
    for (let column = 0; column <= segments; column++) {
      const x = minX + ((maxX - minX) * column) / segments;
      const developed = isDevelopedSurface(x, z, developedSurfaceIndex);
      const rawHeight = sampleElevation(terrain, x, z, minX, maxX, minZ, maxZ) - reference;
      const height = developed ? 0 : Math.max(0, Math.min(1800, rawHeight));
      if (developed) flatVertexCount++;
      minHeightM = Math.min(minHeightM, height);
      maxHeightM = Math.max(maxHeightM, height);
      positions.push(x, height + 0.018, z);
      uvs.push((x - minX) / 12, (z - minZ) / 12);

      // Height and local DEM gradient drive a natural grass/soil/rock blend.
      // Developed surfaces retain the grass underlay because roads/buildings
      // are rendered above it by their dedicated materials.
      const west = sampleElevation(terrain, x - cellX, z, minX, maxX, minZ, maxZ) - reference;
      const east = sampleElevation(terrain, x + cellX, z, minX, maxX, minZ, maxZ) - reference;
      const south = sampleElevation(terrain, x, z - cellZ, minX, maxX, minZ, maxZ) - reference;
      const north = sampleElevation(terrain, x, z + cellZ, minX, maxX, minZ, maxZ) - reference;
      const riseX = (east - west) / (2 * cellX);
      const riseZ = (north - south) / (2 * cellZ);
      const slope = Math.atan(Math.hypot(riseX, riseZ));
      const soilBlend = THREE.MathUtils.smoothstep(height, 85, 420) * 0.34;
      const rockBlend = THREE.MathUtils.smoothstep(slope, 0.34, 0.82) * 0.82;
      const vertexColor = grassColor.clone().lerp(drySoilColor, soilBlend).lerp(exposedRockColor, rockBlend);
      colors.push(vertexColor.r, vertexColor.g, vertexColor.b);
    }
  }

  const stride = segments + 1;
  for (let row = 0; row < segments; row++) {
    for (let column = 0; column < segments; column++) {
      const a = row * stride + column;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      // South-to-north row ordering makes these wind upward in Three.js coordinates.
      indices.push(a, c, b, b, c, d);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();

  const terrainMaterial = material.clone();
  if (terrainMaterial instanceof THREE.MeshStandardMaterial) {
    terrainMaterial.vertexColors = true;
    terrainMaterial.needsUpdate = true;
  }
  const mesh = new THREE.Mesh(geometry, terrainMaterial);
  mesh.name = 'real-dem-terrain';
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.userData.terrainSource = terrain.source;
  mesh.userData.referenceElevationM = terrain.referenceElevationM;

  const group = new THREE.Group();
  group.name = 'chunk-real-dem-terrain';
  group.add(mesh);
  return {
    group,
    vertexCount: positions.length / 3,
    flatVertexCount,
    minHeightM,
    maxHeightM,
  };
}
