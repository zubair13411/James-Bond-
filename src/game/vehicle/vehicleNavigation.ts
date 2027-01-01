/**
 * Road-Aware Vehicle Navigation & Bounded NPC Traffic Simulation.
 *
 * Uses ONLY real validated `RoadNavigationGraph` edges where `vehicleAllowed === true`.
 * Never invents phantom roads, never sends traffic into buildings or pedestrian alleys,
 * respects oneway rules, junction speed reductions, safe following distance,
 * and enforces bounded 3-tier simulation LOD (`NEAR`, `MID`, `FAR`).
 */

import type { OsmArea, OsmBuilding, OsmRoad, WorldChunkData } from '../../shared/types/atlas';
import type { RoadGraphEdge, RoadGraphNode, RoadNavigationGraph } from '../../geospatial/roadGraph';
import type { SpatialHashGrid } from '../../geospatial/spatialIndex';
import { findCollidingBuildingIndexed } from '../../geospatial/transforms';
import { isVehicleFootprintInWater, type VehicleWorldSpatialIndex } from './roadSurface';
import type {
  VehicleCategory,
  VehicleCustomizationConfig,
  VehicleEntityState,
  VehicleLodTier,
} from './vehicleTypes';
import {
  createDefaultCustomization,
  createDefaultPhysicsConfigForModel,
} from './vehicleTypes';

function hashStr(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

function normalizeAngleDiff(target: number, current: number): number {
  let d = target - current;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function getHighwaySpeedLimitMps(highway: string): number {
  switch (highway) {
    case 'primary':
    case 'primary_link':
    case 'trunk':
      return 12.5; // ~45 km/h central arterial
    case 'secondary':
    case 'secondary_link':
    case 'tertiary':
    case 'tertiary_link':
      return 10.5; // ~38 km/h district avenue
    case 'residential':
    case 'unclassified':
      return 8.5; // ~30 km/h urban street
    case 'living_street':
    case 'service':
      return 5.5; // ~20 km/h lane
    default:
      return 9.0;
  }
}

export function getDrivableRoadEdges(roadGraph: RoadNavigationGraph): RoadGraphEdge[] {
  return roadGraph.getAllEdges().filter((e) => e.vehicleAllowed && e.lengthMeters >= 6);
}

/**
 * Computes a connected sequence of drivable `RoadGraphNode` IDs using vehicle mode
 * edges only. Never connects disconnected islands or pedestrian paths.
 */
export function planVehicleRoadRoute(
  startNodeId: string,
  goalNodeId: string,
  roadGraph: RoadNavigationGraph
): string[] {
  const path = roadGraph.findPath(startNodeId, goalNodeId, 'vehicle');
  return path ? path.nodeIds : [];
}

/**
 * Walks consecutive connected `vehicleAllowed` edges from a start node to create
 * an organic continuous traffic patrol loop without teleportation or off-road cuts.
 */
export function buildConnectedTrafficRoute(
  startNodeId: string,
  roadGraph: RoadNavigationGraph,
  seed: number,
  maxHops = 14
): string[] {
  const route: string[] = [startNodeId];
  let currId = startNodeId;
  let prevId: string | null = null;

  for (let hop = 0; hop < maxHops; hop++) {
    const node = roadGraph.getNode(currId);
    if (!node) break;
    const outgoing: string[] = [];

    for (const eid of node.edgeIds) {
      const edge = roadGraph.getEdge(eid);
      if (!edge || !edge.vehicleAllowed) continue;
      if (edge.fromNodeId === currId && edge.oneway !== '-1') {
        outgoing.push(edge.toNodeId);
      } else if (edge.toNodeId === currId && edge.oneway !== 'yes') {
        outgoing.push(edge.fromNodeId);
      }
    }

    if (outgoing.length === 0) break;
    const nonBacktrack = prevId && outgoing.length > 1 ? outgoing.filter((id) => id !== prevId) : outgoing;
    const nextId = nonBacktrack[(seed + hop * 7) % nonBacktrack.length];
    prevId = currId;
    currId = nextId;
    route.push(currId);
  }

  return route;
}

export interface TrafficSimulationContext {
  dt: number;
  gameTimeMinutes: number;
  weather: string;
  playerX: number;
  playerZ: number;
  playerVehicleId: string | null;
  allVehicles: ReadonlyArray<VehicleEntityState>;
  roadGraph: RoadNavigationGraph;
  buildingGrid: SpatialHashGrid<OsmBuilding>;
  waterAreas?: readonly OsmArea[];
  roads?: readonly OsmRoad[];
  worldIndex?: VehicleWorldSpatialIndex;
}

export const TRAFFIC_MODELS: Array<{
  modelId: VehicleEntityState['modelId'];
  category: VehicleCategory;
  name: string;
  paintIds: string[];
}> = [
  { modelId: 'amg-gt-r', category: 'sedan', name: 'AMG GT R', paintIds: ['graphite', 'midnight'] },
  { modelId: 'bmw-m4-competition', category: 'sedan', name: 'BMW M4 Competition', paintIds: ['silver', 'cold-steel'] },
  { modelId: 'bmw-m4', category: 'sedan', name: 'BMW M4', paintIds: ['cold-steel', 'graphite'] },
  { modelId: 'bugatti-brouillard', category: 'sedan', name: 'Bugatti Brouillard', paintIds: ['verde-metallic', 'racing-green'] },
  { modelId: 'heritage-silver-gt', category: 'sedan', name: 'Cold Steel Heritage GT', paintIds: ['cold-steel', 'silver'] },
  { modelId: 'london-taxi', category: 'taxi', name: 'Metropolitan Black Cab', paintIds: ['graphite'] },
  { modelId: 'london-taxi', category: 'taxi', name: 'London Heritage Gold Taxi', paintIds: ['heritage-gold'] },
  { modelId: 'service-van', category: 'service', name: 'Local Service Van', paintIds: ['silver', 'graphite'] },
];

interface RoadPolylineSample {
  x: number;
  z: number;
  tangentX: number;
  tangentZ: number;
}

export interface ParkedTrafficOptions {
  /** Maximum parked vehicles in the active streamed gameplay bubble. */
  maxVehicles?: number;
  /** Only streets within this radius of the player receive visible parked cars. */
  radiusMeters?: number;
  /** Keep the player's immediate spawn/interaction space clear. */
  playerClearanceMeters?: number;
}

function sampleRoadPolyline(points: Array<[number, number]>, progress: number): RoadPolylineSample | null {
  if (points.length < 2) return null;
  const lengths: number[] = [];
  let totalLength = 0;
  for (let index = 0; index < points.length - 1; index++) {
    const [ax, az] = points[index];
    const [bx, bz] = points[index + 1];
    const length = Math.hypot(bx - ax, bz - az);
    lengths.push(length);
    totalLength += length;
  }
  if (!Number.isFinite(totalLength) || totalLength < 18) return null;

  let remaining = clampRoadProgress(progress) * totalLength;
  for (let index = 0; index < lengths.length; index++) {
    const segmentLength = lengths[index];
    if (segmentLength < 0.001) continue;
    if (remaining <= segmentLength || index === lengths.length - 1) {
      const [ax, az] = points[index];
      const [bx, bz] = points[index + 1];
      const t = Math.max(0, Math.min(1, remaining / segmentLength));
      return {
        x: ax + (bx - ax) * t,
        z: az + (bz - az) * t,
        tangentX: (bx - ax) / segmentLength,
        tangentZ: (bz - az) / segmentLength,
      };
    }
    remaining -= segmentLength;
  }
  return null;
}

function clampRoadProgress(progress: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0.5));
}

/**
 * Adds two or three stationary, fully modelled vehicles to every eligible OSM
 * street in the active local gameplay bubble. The map's real road graph is the
 * authority: pedestrian-only paths and cycleways never receive car parking.
 *
 * This is deliberately streamed around the player, rather than constructing
 * hundreds of distant meshes for streets that are not currently being played.
 */
export function createParkedVehiclesForChunk(
  chunk: WorldChunkData,
  roadGraph: RoadNavigationGraph,
  buildingGrid: SpatialHashGrid<OsmBuilding>,
  playerX: number,
  playerZ: number,
  gameTimeMinutes: number,
  weather: string,
  existingVehicles: ReadonlyArray<VehicleEntityState> = [],
  options: ParkedTrafficOptions = {}
): VehicleEntityState[] {
  const maxVehicles = Math.max(0, Math.min(160, Math.floor(options.maxVehicles ?? 84)));
  const radiusMeters = Math.max(40, Math.min(500, options.radiusMeters ?? 220));
  const playerClearance = Math.max(4, options.playerClearanceMeters ?? 10);
  if (maxVehicles === 0) return [];

  const drivableRoadIds = new Set(getDrivableRoadEdges(roadGraph).map((edge) => edge.roadId));
  const seenRoadIds = new Set<string>();
  const eligibleRoads = chunk.roads.filter((road) => {
    const roadId = road.sourceRoadId ?? road.id;
    if (seenRoadIds.has(roadId)) return false;
    const eligible = drivableRoadIds.has(roadId) && !road.isPedestrian && !road.isCycleway && road.points.length >= 2;
    if (eligible) seenRoadIds.add(roadId);
    return eligible;
  });
  eligibleRoads.sort((a, b) => {
    const centreOf = (road: WorldChunkData['roads'][number]) => road.points.reduce(
      (sum, point) => ({ x: sum.x + point[0] / road.points.length, z: sum.z + point[1] / road.points.length }),
      { x: 0, z: 0 }
    );
    const ac = centreOf(a);
    const bc = centreOf(b);
    return Math.hypot(ac.x - playerX, ac.z - playerZ) - Math.hypot(bc.x - playerX, bc.z - playerZ);
  });
  const spawned: VehicleEntityState[] = [];
  const occupied = existingVehicles.filter((vehicle) => vehicle.lifecycle === 'ACTIVE');
  const lightsOn =
    gameTimeMinutes >= 1020 ||
    gameTimeMinutes < 390 ||
    weather === 'rain' ||
    weather === 'fog' ||
    weather === 'mist';

  for (const road of eligibleRoads) {
    if (spawned.length >= maxVehicles) break;
    const lineLength = road.points.slice(1).reduce((sum, point, index) =>
      sum + Math.hypot(point[0] - road.points[index][0], point[1] - road.points[index][1]), 0);
    if (!Number.isFinite(lineLength) || lineLength < 24) continue;

    const centre = road.points.reduce(
      (sum, point) => ({ x: sum.x + point[0] / road.points.length, z: sum.z + point[1] / road.points.length }),
      { x: 0, z: 0 }
    );
    if (Math.hypot(centre.x - playerX, centre.z - playerZ) > radiusMeters) continue;

    const slotProgress = lineLength >= 48 ? [0.2, 0.5, 0.8] : [0.34, 0.68];
    const roadSeed = hashStr(`${chunk.chunkId}:${road.osmId}`);
    const curbSide = roadSeed % 2 === 0 ? 1 : -1;
    const curbOffset = Math.max(1.75, Math.min(2.45, (Number.isFinite(road.width) ? road.width : 5) * 0.5 - 0.25));

    for (let slot = 0; slot < slotProgress.length && spawned.length < maxVehicles; slot++) {
      const sample = sampleRoadPolyline(road.points, slotProgress[slot]);
      if (!sample) continue;
      const x = sample.x + -sample.tangentZ * curbOffset * curbSide;
      const z = sample.z + sample.tangentX * curbOffset * curbSide;

      if (Math.hypot(x - playerX, z - playerZ) < playerClearance) continue;
      if (findCollidingBuildingIndexed(x, z, 2.45, buildingGrid)) continue;
      if (occupied.some((vehicle) => Math.hypot(vehicle.x - x, vehicle.z - z) < (vehicle.parked ? 7.0 : 4.8))) continue;
      if (spawned.some((vehicle) => Math.hypot(vehicle.x - x, vehicle.z - z) < 7.2)) continue;

      const seed = hashStr(`${road.osmId}:parked:${slot}`);
      const spec = TRAFFIC_MODELS[seed % TRAFFIC_MODELS.length];
      const paintId = spec.paintIds[(seed >>> 3) % spec.paintIds.length];
      const yaw = Math.atan2(-sample.tangentX, -sample.tangentZ);
      const physics = createDefaultPhysicsConfigForModel(spec.modelId, spec.category);
      if (isVehicleFootprintInWater(x, z, yaw, physics.halfWidthMeters, physics.halfLengthMeters, chunk.waterAreas, [road])) continue;
      spawned.push({
        id: `parked_${chunk.chunkId}_${road.osmId}_${slot}`,
        modelId: spec.modelId,
        displayName: spec.name,
        category: spec.category,
        chunkId: chunk.chunkId,
        persistent: false,
        lifecycle: 'ACTIVE',
        lod: 'MID',
        x,
        y: 0,
        z,
        yaw,
        speedMps: 0,
        steerAngleRad: 0,
        wheelSpinRad: 0,
        throttleInput: 0,
        brakeInput: 0,
        handbrakeEngaged: true,
        gear: 'P',
        engineRunning: false,
        parked: true,
        condition: 100,
        occupancy: 'none',
        driverId: null,
        lighting: {
          headlights: lightsOn,
          tailLights: lightsOn,
          brakeLights: false,
          reverseLights: false,
          leftIndicator: false,
          rightIndicator: false,
          interiorLight: false,
        },
        suspension: { pitchRad: 0, rollRad: 0, verticalBounceM: 0 },
        customization: createDefaultCustomization(paintId),
        physics,
        routeNodeIds: [],
        routeIndex: 0,
        targetSpeedMps: 0,
        trafficWaitTimer: 0,
        roadSurface: road.surface || 'asphalt',
      });
    }
  }
  return spawned;
}

export class VehicleTrafficController {
  private readonly maxTrafficVehicles: number;

  constructor(maxTrafficVehicles = 32) {
    this.maxTrafficVehicles = Math.max(1, Math.min(64, maxTrafficVehicles));
  }

  public computeDesiredTrafficCount(gameTimeMinutes: number, weather: string): number {
    const m = ((gameTimeMinutes % 1440) + 1440) % 1440;
    let mult = 1.0;
    if (m < 360 || m >= 1350) mult = 0.38; // night
    else if (m >= 1020 && m < 1260) mult = 0.85; // evening
    if (weather === 'rain' || weather === 'fog') mult *= 0.82;
    return Math.max(1, Math.round(this.maxTrafficVehicles * mult));
  }

  public createTrafficVehiclesForChunk(
    chunk: WorldChunkData,
    roadGraph: RoadNavigationGraph,
    buildingGrid: SpatialHashGrid<OsmBuilding>,
    playerX: number,
    playerZ: number,
    gameTimeMinutes: number,
    weather: string,
    existingVehicles: ReadonlyArray<VehicleEntityState> = []
  ): VehicleEntityState[] {
    const drivableEdges = getDrivableRoadEdges(roadGraph);
    if (drivableEdges.length === 0) return [];

    const targetCount = this.computeDesiredTrafficCount(gameTimeMinutes, weather);
    const spawned: VehicleEntityState[] = [];
    const usedNodes = new Set<string>();

    // Collect distinct candidate nodes on drivable roads away from buildings & immediate spawn point
    const candidateNodes: Array<{ node: RoadGraphNode; edge: RoadGraphEdge }> = [];
    for (const edge of drivableEdges) {
      const node = roadGraph.getNode(edge.fromNodeId);
      if (!node || usedNodes.has(node.id)) continue;
      if (Math.hypot(node.x - playerX, node.z - playerZ) < 18) continue;
      if (findCollidingBuildingIndexed(node.x, node.z, 2.2, buildingGrid)) continue;
      usedNodes.add(node.id);
      candidateNodes.push({ node, edge });
    }

    const stride = Math.max(1, Math.floor(candidateNodes.length / Math.max(1, targetCount)));
    for (let i = 0; i < candidateNodes.length && spawned.length < targetCount; i += stride) {
      const { node, edge } = candidateNodes[i];
      const seed = hashStr(`${chunk.chunkId}:${node.id}:${i}`);
      const route = buildConnectedTrafficRoute(node.id, roadGraph, seed, 16);
      if (route.length < 2) continue;

      const nextNode = roadGraph.getNode(route[1]);
      if (!nextNode) continue;

      // Ensure minimum spacing from previously spawned traffic cars
      if (spawned.some((v) => Math.hypot(v.x - node.x, v.z - node.z) < 14)) continue;
      if (existingVehicles.some((v) => v.lifecycle === 'ACTIVE' && Math.hypot(v.x - node.x, v.z - node.z) < 3.4)) continue;

      const spec = TRAFFIC_MODELS[seed % TRAFFIC_MODELS.length];
      const paintId = spec.paintIds[seed % spec.paintIds.length];
      const custom: VehicleCustomizationConfig = createDefaultCustomization(paintId);
      const yaw = Math.atan2(-(nextNode.x - node.x), -(nextNode.z - node.z));
      const headlightsOn = gameTimeMinutes >= 1020 || gameTimeMinutes < 390 || weather === 'rain' || weather === 'fog';
      const sourceRoad = chunk.roads.find((road) =>
        road.id === edge.roadId || road.sourceRoadId === edge.roadId || road.osmId === edge.osmId
      );
      if (isVehicleFootprintInWater(node.x, node.z, yaw, 1.0, 2.35, chunk.waterAreas, sourceRoad ? [sourceRoad] : [])) continue;

      spawned.push({
        id: `traffic_${chunk.chunkId}_${node.id}`,
        modelId: spec.modelId,
        displayName: spec.name,
        category: spec.category,
        chunkId: chunk.chunkId,
        persistent: false,
        lifecycle: 'ACTIVE',
        lod: 'MID',
        x: node.x,
        y: 0,
        z: node.z,
        yaw,
        speedMps: 0,
        steerAngleRad: 0,
        wheelSpinRad: 0,
        throttleInput: 0,
        brakeInput: 0,
        handbrakeEngaged: false,
        gear: 'D',
        engineRunning: true,
        parked: false,
        condition: 100,
        occupancy: 'npc',
        driverId: `driver_${chunk.chunkId}_${i}`,
        lighting: {
          headlights: headlightsOn,
          tailLights: headlightsOn,
          brakeLights: false,
          reverseLights: false,
          leftIndicator: false,
          rightIndicator: false,
          interiorLight: false,
        },
        suspension: { pitchRad: 0, rollRad: 0, verticalBounceM: 0 },
        customization: custom,
        physics: createDefaultPhysicsConfigForModel(spec.modelId, spec.category),
        routeNodeIds: route,
        routeIndex: 1,
        targetSpeedMps: getHighwaySpeedLimitMps(edge.highway),
        trafficWaitTimer: 0,
        roadSurface: sourceRoad?.surface || 'asphalt',
      });
    }

    return spawned;
  }

  public stepTraffic(ctx: TrafficSimulationContext): { nearCount: number; midCount: number; farCount: number } {
    const dt = Math.min(Math.max(ctx.dt, 0.001), 0.1);
    let nearCount = 0;
    let midCount = 0;
    let farCount = 0;

    const headlightsNeeded =
      ctx.gameTimeMinutes >= 1020 ||
      ctx.gameTimeMinutes < 390 ||
      ctx.weather === 'rain' ||
      ctx.weather === 'fog' ||
      ctx.weather === 'mist';

    for (const v of ctx.allVehicles) {
      if (v.occupancy !== 'npc' || v.lifecycle !== 'ACTIVE') continue;

      const distToPlayer = Math.hypot(v.x - ctx.playerX, v.z - ctx.playerZ);
      const nextLod: VehicleLodTier = distToPlayer < 48 ? 'NEAR' : distToPlayer < 130 ? 'MID' : 'FAR';
      v.lod = nextLod;
      if (nextLod === 'NEAR') nearCount++;
      else if (nextLod === 'MID') midCount++;
      else farCount++;

      v.lighting.headlights = headlightsNeeded;

      // FAR LOD vehicles pause heavy steering/collision math cleanly
      if (nextLod === 'FAR') {
        v.speedMps = Math.max(0, v.speedMps * 0.92);
        v.lighting.brakeLights = false;
        continue;
      }

      if (v.routeNodeIds.length < 2) continue;
      const targetNode = ctx.roadGraph.getNode(v.routeNodeIds[v.routeIndex]);
      if (!targetNode) {
        // Re-anchor cleanly onto nearest drivable road node if adjacent chunk unloaded
        const nearest = ctx.roadGraph.findNearestNode(v.x, v.z, 90, 'vehicle');
        if (nearest) {
          v.routeNodeIds = buildConnectedTrafficRoute(nearest.node.id, ctx.roadGraph, hashStr(v.id), 14);
          v.routeIndex = Math.min(1, Math.max(0, v.routeNodeIds.length - 1));
        }
        continue;
      }

      if (v.trafficWaitTimer > 0) {
        v.trafficWaitTimer = Math.max(0, v.trafficWaitTimer - dt);
        v.speedMps = Math.max(0, v.speedMps - 14 * dt);
        v.lighting.brakeLights = true;
        v.lighting.tailLights = true;
        continue;
      }

      const dx = targetNode.x - v.x;
      const dz = targetNode.z - v.z;
      const dist = Math.hypot(dx, dz);

      if (dist < 2.8) {
        v.routeIndex++;
        if (v.routeIndex >= v.routeNodeIds.length) {
          // Plan a fresh connected segment forward from current road junction
          const fresh = buildConnectedTrafficRoute(targetNode.id, ctx.roadGraph, hashStr(v.id) + Math.floor(ctx.gameTimeMinutes), 14);
          if (fresh.length >= 2) {
            v.routeNodeIds = fresh;
            v.routeIndex = 1;
          } else {
            v.routeNodeIds.reverse();
            v.routeIndex = 1;
          }
        } else if (targetNode.isJunction && (hashStr(`${v.id}:${v.routeIndex}`) % 4 === 0)) {
          // Realistic brief junction yield check
          v.trafficWaitTimer = 1.4;
        }
        continue;
      }

      const desiredYaw = Math.atan2(-dx, -dz);
      const yawErr = normalizeAngleDiff(desiredYaw, v.yaw);
      const turnRate = nextLod === 'NEAR' ? 2.6 : 1.9;
      v.yaw += Math.max(-turnRate * dt, Math.min(turnRate * dt, yawErr));
      v.steerAngleRad = Math.max(-0.42, Math.min(0.42, yawErr * 0.65));

      // Speed control: slow cleanly for sharp turns and maintain safe following distance
      const baseLimit = Math.min(v.targetSpeedMps, 11.5);
      let desiredSpeed = Math.abs(yawErr) > 0.45 ? baseLimit * 0.55 : baseLimit;
      if (ctx.weather === 'rain' || ctx.weather === 'fog') desiredSpeed *= 0.82;

      const fwdX = -Math.sin(v.yaw);
      const fwdZ = -Math.cos(v.yaw);

      // Safe following distance against ALL vehicles (traffic + player car) and standing player
      let obstacleAhead = false;
      for (const other of ctx.allVehicles) {
        if (other.id === v.id || other.lifecycle === 'DISPOSED') continue;
        const relX = other.x - v.x;
        const relZ = other.z - v.z;
        const along = relX * fwdX + relZ * fwdZ;
        if (along > 0 && along < 12.5) {
          const lateral = Math.abs(-relX * fwdZ + relZ * fwdX);
          if (lateral < 2.4) {
            obstacleAhead = true;
            if (along < 6.8) desiredSpeed = 0;
            else desiredSpeed = Math.min(desiredSpeed, Math.max(0, other.speedMps * 0.85));
            break;
          }
        }
      }

      if (!obstacleAhead && ctx.playerVehicleId === null) {
        const pRelX = ctx.playerX - v.x;
        const pRelZ = ctx.playerZ - v.z;
        const along = pRelX * fwdX + pRelZ * fwdZ;
        if (along > 0 && along < 9.5) {
          const lateral = Math.abs(-pRelX * fwdZ + pRelZ * fwdX);
          if (lateral < 2.1) {
            desiredSpeed = along < 5.2 ? 0 : Math.min(desiredSpeed, 2.5);
          }
        }
      }

      const speedDiff = desiredSpeed - v.speedMps;
      const accel = speedDiff >= 0 ? 4.2 : 9.5;
      v.speedMps = Math.max(0, v.speedMps + Math.sign(speedDiff) * Math.min(Math.abs(speedDiff), accel * dt));
      v.lighting.brakeLights = speedDiff < -0.6 || desiredSpeed < 0.25;
      v.lighting.tailLights = headlightsNeeded || v.lighting.brakeLights;
      v.lighting.leftIndicator = yawErr > 0.28;
      v.lighting.rightIndicator = yawErr < -0.28;

      const stepDist = v.speedMps * dt;
      if (stepDist > 0.001) {
        const nx = v.x + (-Math.sin(v.yaw)) * stepDist;
        const nz = v.z + (-Math.cos(v.yaw)) * stepDist;
        const hitWater = ctx.worldIndex
          ? ctx.worldIndex.isVehicleFootprintInWater(nx, nz, v.yaw, v.physics.halfWidthMeters, v.physics.halfLengthMeters)
          : isVehicleFootprintInWater(
              nx, nz, v.yaw, v.physics.halfWidthMeters, v.physics.halfLengthMeters,
              ctx.waterAreas ?? [], ctx.roads ?? []
            );
        if (hitWater) {
          v.speedMps = 0;
          v.lighting.brakeLights = true;
          v.trafficWaitTimer = 1.8;
        } else if (!findCollidingBuildingIndexed(nx, nz, 1.5, ctx.buildingGrid)) {
          v.x = nx;
          v.z = nz;
          v.wheelSpinRad = (v.wheelSpinRad + stepDist / v.physics.wheelRadiusMeters) % (Math.PI * 200);
        } else {
          v.speedMps = 0;
          v.trafficWaitTimer = 1.5;
        }
      }
    }

    return { nearCount, midCount, farCount };
  }
}
