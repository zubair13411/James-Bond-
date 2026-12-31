/**
 * Deterministic Living-City NPC AI, Navigation, Social Crowd & Simulation LOD Controller.
 *
 * Pure TypeScript (zero Three.js / DOM dependencies) so the complete AI loop—
 * schedules, destination routing via RoadNavigationGraph A*, obstacle avoidance,
 * crowd separation, NPC-to-NPC conversations, weather reactions, interrupt/recovery,
 * population lifecycle, and save/load—runs identically in browser, headless tests,
 * and future Windows desktop builds.
 */

import type {
  NpcCategory,
  NpcLodTier,
  PedestrianObstacle,
  OsmBuilding,
  RegionId,
  WeatherMode,
  WorldChunkData,
} from '../../shared/types/atlas';
import type { RoadNavigationGraph } from '../../geospatial/roadGraph';
import type { SpatialHashGrid } from '../../geospatial/spatialIndex';
import { findCollidingBuildingIndexed } from '../../geospatial/transforms';
import type { NpcDestinationRegistry } from './npcDestinations';
import { getCityIdentityProfile, getCityPedestrianRole } from '../world/cityIdentity';
import type { NpcEventBus } from './npcEvents';
import type { NpcMemoryStore } from './npcMemory';
import {
  buildRoleSchedule,
  computeTargetAmbientPopulation,
  resolveRoutineDirective,
  selectPopulationProfileForChunk,
} from './npcSchedules';
import type { NpcScheduleBlock } from './scheduleTypes';
import type {
  NpcBehaviourState,
  NpcDestination,
  NpcEntityState,
  NpcPersistedRecord,
  NpcWorldEvent,
} from './npcTypes';

function normalizeAngleDiff(target: number, current: number): number {
  let d = target - current;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function deterministicHash(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

const NPC_COLLISION_RADIUS = 0.48;

/**
 * Returns the nearest static or moving obstacle whose ground-plane footprint
 * overlaps a pedestrian's clearance circle.
 */
export function findCollidingPedestrianObstacleIndexed(
  x: number,
  z: number,
  pedestrianRadius: number,
  obstacleGrid?: SpatialHashGrid<PedestrianObstacle>,
  dynamicObstacles: readonly PedestrianObstacle[] = []
): PedestrianObstacle | null {
  const candidates = new Set<PedestrianObstacle>(
    obstacleGrid ? obstacleGrid.queryRadius(x, z, pedestrianRadius + 2.25) : []
  );
  for (const obstacle of dynamicObstacles) candidates.add(obstacle);

  let nearest: PedestrianObstacle | null = null;
  let nearestDistanceSq = Infinity;
  for (const obstacle of candidates) {
    const dx = x - obstacle.x;
    const dz = z - obstacle.z;
    const minDistance = pedestrianRadius + obstacle.radius;
    const distanceSq = dx * dx + dz * dz;
    if (distanceSq < minDistance * minDistance && distanceSq < nearestDistanceSq) {
      nearest = obstacle;
      nearestDistanceSq = distanceSq;
    }
  }
  return nearest;
}

export interface NpcSimulationStepContext {
  dt: number;
  gameTimeMinutes: number;
  weather: WeatherMode;
  playerX: number;
  playerZ: number;
  roadGraph: RoadNavigationGraph;
  buildingGrid: SpatialHashGrid<OsmBuilding>;
  pedestrianObstacleGrid?: SpatialHashGrid<PedestrianObstacle>;
  dynamicObstacles?: readonly PedestrianObstacle[];
  destinationRegistry: NpcDestinationRegistry;
  eventBus: NpcEventBus;
  memoryStore: NpcMemoryStore;
  maxPathfindsPerTick?: number;
}

export interface NpcDecisionResult {
  behaviour: NpcBehaviourState;
  destinationId: string | null;
  activityLabel: string;
  waitSeconds: number;
  animation: NpcEntityState['animation'];
}

export class NpcSimulationController {
  private readonly entities = new Map<string, NpcEntityState>();
  private readonly schedules = new Map<string, NpcScheduleBlock[]>();
  private readonly unsubscribeFns: Array<() => void> = [];
  private lastWeather: WeatherMode | null = null;
  private lastTimeBucket = -1;
  private socialCheckAccum = 0;
  private eventBound = false;

  public bindEvents(eventBus: NpcEventBus): void {
    if (this.eventBound) return;
    this.eventBound = true;
    const unsub = eventBus.subscribe(
      ['weather_changed', 'time_phase_changed', 'mission_updated', 'public_event'],
      (evt) => this.handleWorldEvent(evt, eventBus)
    );
    this.unsubscribeFns.push(unsub);
  }

  public dispose(): void {
    for (const fn of this.unsubscribeFns) fn();
    this.unsubscribeFns.length = 0;
    this.eventBound = false;
    this.entities.clear();
    this.schedules.clear();
  }

  public registerEntity(
    entity: NpcEntityState,
    customSchedule?: NpcScheduleBlock[],
    variant = 0
  ): NpcEntityState {
    // Prevent duplicate identity instances — update environment/lifecycle gracefully if already present
    const existing = this.entities.get(entity.id);
    if (existing) {
      existing.lifecycle = 'ACTIVE';
      existing.chunkId = entity.chunkId;
      existing.environment = { ...entity.environment };
      return existing;
    }

    entity.lifecycle = 'SPAWNING';
    const sched = customSchedule ?? buildRoleSchedule(entity.category, entity.chunkId, variant);
    this.schedules.set(entity.id, sched);
    entity.lifecycle = 'ACTIVE';
    this.entities.set(entity.id, entity);
    return entity;
  }

  public getEntity(id: string): NpcEntityState | undefined {
    return this.entities.get(id);
  }

  public getAllEntities(): NpcEntityState[] {
    return Array.from(this.entities.values());
  }

  public getActiveEntities(): NpcEntityState[] {
    const out: NpcEntityState[] = [];
    for (const e of this.entities.values()) {
      if (e.lifecycle !== 'DESPAWNED' && e.lifecycle !== 'FAILED') out.push(e);
    }
    return out;
  }

  public removeEntity(id: string): boolean {
    const e = this.entities.get(id);
    if (!e) return false;
    e.lifecycle = 'DESPAWNING';
    if (e.conversationPartnerId) {
      const partner = this.entities.get(e.conversationPartnerId);
      if (partner && partner.conversationPartnerId === id) {
        this.endSocialConversation(partner);
      }
    }
    e.lifecycle = 'DESPAWNED';
    this.schedules.delete(id);
    return this.entities.delete(id);
  }

  public clearChunkEntities(chunkId: string): string[] {
    const removed: string[] = [];
    for (const e of Array.from(this.entities.values())) {
      if (e.chunkId === chunkId) {
        this.removeEntity(e.id);
        removed.push(e.id);
      }
    }
    return removed;
  }

  public beginPlayerInteraction(npcId: string, playerX: number, playerZ: number): boolean {
    const npc = this.entities.get(npcId);
    if (!npc || npc.lifecycle === 'DESPAWNED' || npc.lifecycle === 'FAILED') return false;

    if (npc.conversationPartnerId) {
      const partner = this.entities.get(npc.conversationPartnerId);
      if (partner) this.endSocialConversation(partner);
      npc.conversationPartnerId = null;
    }

    // Preserve previous routine state so the NPC recovers seamlessly after dialogue
    if (npc.behaviour !== 'conversing') {
      npc.previousBehaviour = npc.behaviour;
      npc.previousDestinationId = npc.destinationId;
    }
    npc.lifecycle = 'INTERACTING';
    npc.behaviour = 'conversing';
    npc.animation = 'converse';
    npc.speed = 0;
    npc.targetYaw = Math.atan2(-(playerX - npc.x), -(playerZ - npc.z));
    npc.activityLabel = 'Speaking with visitor';
    return true;
  }

  public endPlayerInteraction(npcId: string): void {
    const npc = this.entities.get(npcId);
    if (!npc || npc.lifecycle === 'DESPAWNED') return;
    npc.lifecycle = 'ACTIVE';
    npc.behaviour = npc.previousBehaviour ?? 'standing';
    npc.destinationId = npc.previousDestinationId ?? npc.destinationId;
    npc.previousBehaviour = null;
    npc.previousDestinationId = null;
    npc.decisionCooldown = 0.8;
    npc.conversationCooldown = 14;
    npc.animation = npc.path.length > npc.pathIdx ? 'walk' : 'idle';
  }

  public handleWorldEvent(event: NpcWorldEvent, eventBus: NpcEventBus): void {
    for (const npc of this.entities.values()) {
      if (npc.lifecycle === 'DESPAWNED' || npc.lifecycle === 'FAILED' || npc.lifecycle === 'INTERACTING') {
        continue;
      }
      if (event.chunkId && npc.chunkId !== event.chunkId) continue;
      if (
        typeof event.x === 'number' &&
        typeof event.z === 'number' &&
        typeof event.radiusMeters === 'number'
      ) {
        if (Math.hypot(npc.x - event.x, npc.z - event.z) > event.radiusMeters) continue;
      }
      if (!eventBus.canNpcReact(npc.id, event.type)) continue;

      if (event.type === 'weather_changed' && event.weather === 'rain') {
        if (npc.behaviour !== 'sheltering' && npc.category !== 'service') {
          npc.previousBehaviour = npc.behaviour;
          npc.previousDestinationId = npc.destinationId;
          npc.behaviour = 'sheltering';
          npc.activityLabel = 'Seeking shelter from rain';
          npc.decisionCooldown = 0; // evaluate shelter route promptly
          eventBus.markNpcReacted(npc.id, event.type, 18000);
        }
      } else if (event.type === 'weather_changed' && event.weather !== 'rain') {
        if (npc.behaviour === 'sheltering') {
          npc.behaviour = npc.previousBehaviour ?? 'walking';
          npc.destinationId = npc.previousDestinationId;
          npc.previousBehaviour = null;
          npc.previousDestinationId = null;
          npc.decisionCooldown = 0;
          eventBus.markNpcReacted(npc.id, event.type, 12000);
        }
      } else if (event.type === 'time_phase_changed') {
        // Stagger schedule re-evaluation smoothly so not every NPC turns around at once
        npc.decisionCooldown = Math.min(npc.decisionCooldown, 0.5 + (deterministicHash(npc.id) % 40) * 0.1);
        eventBus.markNpcReacted(npc.id, event.type, 15000);
      } else if (event.type === 'public_event') {
        if (event.priority >= 6 && npc.lod !== 'FAR') {
          npc.previousBehaviour = npc.behaviour;
          npc.behaviour = 'observing';
          npc.activityLabel = 'Observing nearby activity';
          npc.waitTimer = 3.5;
          npc.animation = 'idle';
          if (typeof event.x === 'number' && typeof event.z === 'number') {
            npc.targetYaw = Math.atan2(-(event.x - npc.x), -(event.z - npc.z));
          }
          eventBus.markNpcReacted(npc.id, event.type, 20000);
        }
      }
    }
  }

  public evaluateDecision(
    npc: NpcEntityState,
    ctx: NpcSimulationStepContext
  ): NpcDecisionResult {
    // Active player interaction always takes top priority
    if (npc.lifecycle === 'INTERACTING') {
      return {
        behaviour: 'conversing',
        destinationId: npc.destinationId,
        activityLabel: 'Speaking with visitor',
        waitSeconds: 0,
        animation: 'converse',
      };
    }

    const sched = this.schedules.get(npc.id) ?? [];
    const directive = resolveRoutineDirective(sched, ctx.gameTimeMinutes);

    // Rain reaction: prefer covered / enterable building destinations
    if (ctx.weather === 'rain' && npc.category !== 'service') {
      const shelter = ctx.destinationRegistry.findNearestAvailable(npc.x, npc.z, {
        chunkId: npc.chunkId,
        activity: 'sheltering',
      });
      if (shelter) {
        return {
          behaviour: 'sheltering',
          destinationId: shelter.id,
          activityLabel: `Sheltering near ${shelter.name}`,
          waitSeconds: 10,
          animation: 'walk',
        };
      }
    }

    // Choose real destination aligned with active time-based schedule
    let dest: NpcDestination | null = null;
    for (const kind of directive.preferredDestinations) {
      const candidates = ctx.destinationRegistry.findDestinations({
        chunkId: npc.chunkId,
        kinds: [kind],
        onlyAvailable: true,
      });
      if (candidates.length > 0) {
        const idx =
          (deterministicHash(npc.id) + Math.floor(ctx.gameTimeMinutes / 45) + npc.pathFailedCount) %
          candidates.length;
        dest = candidates[idx];
        break;
      }
    }

    // Fallback: any available real destination in chunk
    if (!dest) {
      dest = ctx.destinationRegistry.findNearestAvailable(npc.x, npc.z, {
        chunkId: npc.chunkId,
        excludeId: npc.destinationId ?? undefined,
      });
    }

    const waitBase = directive.behaviour === 'visiting_public' || directive.behaviour === 'shopping' ? 7 : 4.5;
    return {
      behaviour: directive.behaviour,
      destinationId: dest?.id ?? null,
      activityLabel: dest ? `${directive.block.label} · ${dest.name}` : directive.block.label,
      waitSeconds: waitBase + (deterministicHash(npc.id) % 5),
      animation: 'walk',
    };
  }

  public planPathToDestination(
    npc: NpcEntityState,
    dest: NpcDestination,
    roadGraph: RoadNavigationGraph,
    buildingGrid: SpatialHashGrid<OsmBuilding>,
    pedestrianObstacleGrid?: SpatialHashGrid<PedestrianObstacle>,
    dynamicObstacles: readonly PedestrianObstacle[] = []
  ): Array<[number, number]> {
    const startNode = roadGraph.findNearestNode(npc.x, npc.z, 95, 'pedestrian');
    const goalNode = roadGraph.findNearestNode(dest.x, dest.z, 95, 'pedestrian');

    if (startNode && goalNode) {
      const res = roadGraph.findPath(startNode.node.id, goalNode.node.id, 'pedestrian');
      if (res && res.nodeIds.length >= 2) {
        const pts: Array<[number, number]> = [];
        for (const nid of res.nodeIds) {
          const n = roadGraph.getNode(nid);
          if (!n) continue;
          // Ensure waypoint stays outside solid building footprints
          if (
            !findCollidingBuildingIndexed(n.x, n.z, 0.72, buildingGrid) &&
            !findCollidingPedestrianObstacleIndexed(n.x, n.z, NPC_COLLISION_RADIUS, pedestrianObstacleGrid, dynamicObstacles)
          ) {
            pts.push([n.x, n.z]);
          }
        }
        if (pts.length >= 2) return pts;
      }
    }

    // Sensible walkable fallback: direct midpoint + goal clamped clear of buildings
    const dx = dest.x - npc.x;
    const dz = dest.z - npc.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 3) {
      const approachX = dest.x - (dx / dist) * Math.min(8, dist * 0.25);
      const approachZ = dest.z - (dz / dist) * Math.min(8, dist * 0.25);
      if (
        !findCollidingBuildingIndexed(approachX, approachZ, 0.72, buildingGrid) &&
        !findCollidingPedestrianObstacleIndexed(approachX, approachZ, NPC_COLLISION_RADIUS, pedestrianObstacleGrid, dynamicObstacles)
      ) {
        return [
          [npc.x, npc.z],
          [approachX, approachZ],
        ];
      }
    }
    return [];
  }

  private endSocialConversation(npc: NpcEntityState): void {
    npc.conversationPartnerId = null;
    npc.conversationCooldown = 16 + (deterministicHash(npc.id) % 10);
    if (npc.behaviour === 'conversing' && npc.lifecycle !== 'INTERACTING') {
      npc.behaviour = npc.previousBehaviour ?? 'walking';
      npc.destinationId = npc.previousDestinationId ?? npc.destinationId;
      npc.previousBehaviour = null;
      npc.previousDestinationId = null;
      npc.animation = npc.path.length > npc.pathIdx ? 'walk' : 'idle';
      npc.waitTimer = 0;
    }
  }

  public step(ctx: NpcSimulationStepContext): {
    nearCount: number;
    midCount: number;
    farCount: number;
    pathfindsUsed: number;
  } {
    const dt = Math.min(Math.max(ctx.dt, 0.001), 0.1);
    const maxPathfinds = ctx.maxPathfindsPerTick ?? 3;
    let pathfindsUsed = 0;
    let nearCount = 0;
    let midCount = 0;
    let farCount = 0;

    // Emit weather / time phase transitions once per actual change
    if (this.lastWeather !== null && this.lastWeather !== ctx.weather) {
      ctx.eventBus.emit({
        type: 'weather_changed',
        priority: 7,
        gameTimeMinutes: ctx.gameTimeMinutes,
        weather: ctx.weather,
      });
    }
    this.lastWeather = ctx.weather;

    const bucket = Math.floor(((ctx.gameTimeMinutes % 1440) + 1440) % 1440 / 30);
    if (this.lastTimeBucket !== -1 && this.lastTimeBucket !== bucket) {
      ctx.destinationRegistry.updateAvailability(ctx.gameTimeMinutes, ctx.weather);
      ctx.eventBus.emit({
        type: 'time_phase_changed',
        priority: 4,
        gameTimeMinutes: ctx.gameTimeMinutes,
        weather: ctx.weather,
      });
    }
    this.lastTimeBucket = bucket;

    const activeList = this.getActiveEntities();

    // Update each NPC according to its distance-based Simulation LOD
    for (const npc of activeList) {
      npc.environment.gameTimeMinutes = ctx.gameTimeMinutes;
      npc.environment.weather = ctx.weather;

      const distToPlayer = Math.hypot(npc.x - ctx.playerX, npc.z - ctx.playerZ);
      const nextLod: NpcLodTier = distToPlayer < 26 ? 'NEAR' : distToPlayer < 80 ? 'MID' : 'FAR';
      npc.lod = nextLod;
      if (nextLod === 'NEAR') nearCount++;
      else if (nextLod === 'MID') midCount++;
      else farCount++;

      npc.decisionCooldown = Math.max(0, npc.decisionCooldown - dt);
      npc.conversationCooldown = Math.max(0, npc.conversationCooldown - dt);
      npc.greetingTimer = Math.max(0, npc.greetingTimer - dt);
      npc.stateTimer += dt;

      // Active player conversation holds NPC still facing player
      if (npc.lifecycle === 'INTERACTING') {
        npc.animation = 'converse';
        npc.speed = 0;
        const turnDelta = normalizeAngleDiff(npc.targetYaw, npc.yaw);
        npc.yaw += turnDelta * Math.min(1, dt * 6);
        continue;
      }

      // Active NPC-to-NPC conversation with guaranteed exit timer
      if (npc.conversationPartnerId) {
        npc.waitTimer -= dt;
        npc.animation = 'converse';
        npc.speed = 0;
        const partner = this.entities.get(npc.conversationPartnerId);
        if (!partner || npc.waitTimer <= 0 || partner.lifecycle === 'INTERACTING') {
          this.endSocialConversation(npc);
          if (partner && partner.conversationPartnerId === npc.id) {
            this.endSocialConversation(partner);
          }
        } else {
          npc.targetYaw = Math.atan2(-(partner.x - npc.x), -(partner.z - npc.z));
          npc.yaw += normalizeAngleDiff(npc.targetYaw, npc.yaw) * Math.min(1, dt * 5);
        }
        continue;
      }

      // Distant NPCs run lightweight schedule progression only (zero pathfinding/collision overhead)
      if (nextLod === 'FAR') {
        npc.decisionAccum += dt;
        if (npc.decisionAccum >= 2.0) {
          npc.decisionAccum = 0;
          const sched = this.schedules.get(npc.id) ?? [];
          const dir = resolveRoutineDirective(sched, ctx.gameTimeMinutes);
          npc.behaviour = dir.behaviour;
          npc.activityLabel = dir.block.label;
          npc.animation = 'idle';
        }
        continue;
      }

      // Waiting at a destination (bench / shop / cafe / bus stop / observing)
      if (npc.waitTimer > 0) {
        npc.waitTimer -= dt;
        npc.speed = 0;
        if (npc.behaviour === 'sitting') npc.animation = 'sit';
        else if (npc.greetingTimer > 0) npc.animation = 'greet';
        else npc.animation = 'idle';
        npc.lifecycle = 'IDLE';
        continue;
      }

      // Path following with smooth turning & obstacle check
      if (npc.path.length > 0 && npc.pathIdx < npc.path.length) {
        const [tx, tz] = npc.path[npc.pathIdx];
        const dx = tx - npc.x;
        const dz = tz - npc.z;
        const d = Math.hypot(dx, dz);
        if (d < 1.35) {
          npc.pathIdx++;
          if (npc.pathIdx >= npc.path.length) {
            // Reached destination! Perform destination activity
            const dest = ctx.destinationRegistry.getById(npc.destinationId);
            npc.path = [];
            npc.pathIdx = 0;
            npc.pathFailedCount = 0;
            npc.speed = 0;
            npc.lifecycle = 'IDLE';
            npc.waitTimer = dest?.kind === 'park' || dest?.kind === 'cafe' ? 9 : 5.5;
            if (dest?.supportedActivities.includes('sitting') && (deterministicHash(npc.id) % 3 === 0)) {
              npc.behaviour = 'sitting';
              npc.animation = 'sit';
              npc.activityLabel = `Resting near ${dest.name}`;
            } else if (dest?.kind === 'shop') {
              npc.behaviour = 'shopping';
              npc.animation = 'idle';
              npc.activityLabel = `Browsing ${dest.name}`;
            } else if (dest?.kind === 'transport') {
              npc.behaviour = 'waiting';
              npc.animation = 'idle';
              npc.activityLabel = `Waiting at ${dest.name}`;
            } else if (dest) {
              npc.animation = 'idle';
              npc.activityLabel = `At ${dest.name}`;
            }
            if (npc.isImportant && dest) {
              ctx.memoryStore.addMemory(npc.id, {
                kind: 'location_visit',
                summary: `Visited ${dest.name}.`,
                gameTimeMinutes: ctx.gameTimeMinutes,
                relevance: 0.35,
                persistent: false,
                ttlGameMinutes: 180,
                tag: `visit_${dest.id}`,
              });
            }
            continue;
          }
        } else {
          // Pairwise crowd separation / yielding for NEAR NPCs so they never stack
          let sepX = 0;
          let sepZ = 0;
          if (nextLod === 'NEAR') {
            for (const other of activeList) {
              if (other.id === npc.id) continue;
              const ox = npc.x - other.x;
              const oz = npc.z - other.z;
              const od = Math.hypot(ox, oz);
              if (od > 0.01 && od < 1.35) {
                const push = (1.35 - od) / 1.35;
                sepX += (ox / od) * push * 0.65;
                sepZ += (oz / od) * push * 0.65;
              }
            }
          }

          const dirX = dx / d + sepX;
          const dirZ = dz / d + sepZ;
          const dirLen = Math.hypot(dirX, dirZ) || 1;
          const speedMult = ctx.weather === 'rain' ? 1.18 : 1.0;
          const moveSpeed = npc.baseSpeed * speedMult;
          const stepDist = Math.min(d, moveSpeed * dt);
          const nx = npc.x + (dirX / dirLen) * stepDist;
          const nz = npc.z + (dirZ / dirLen) * stepDist;

          const hitBuilding = findCollidingBuildingIndexed(nx, nz, 0.72, ctx.buildingGrid);
          const hitStreetObstacle = findCollidingPedestrianObstacleIndexed(
            nx,
            nz,
            NPC_COLLISION_RADIUS,
            ctx.pedestrianObstacleGrid,
            ctx.dynamicObstacles
          );

          if (!hitBuilding && !hitStreetObstacle) {
            npc.x = nx;
            npc.z = nz;
            npc.speed = moveSpeed;
            npc.lifecycle = 'MOVING';
            npc.targetYaw = Math.atan2(-(dirX / dirLen), -(dirZ / dirLen));
            npc.yaw += normalizeAngleDiff(npc.targetYaw, npc.yaw) * Math.min(1, dt * 6.5);
            npc.walkPhase += stepDist * 3.1;
            npc.animation = speedMult > 1.15 && npc.behaviour === 'sheltering' ? 'run' : 'walk';
          } else if (hitStreetObstacle) {
            // Treat street furniture, tree trunks and active vehicles as solid
            // footprints. Walk around the nearest obstruction instead of
            // repeatedly clearing the route or passing through its mesh.
            const awayX = npc.x - hitStreetObstacle.x;
            const awayZ = npc.z - hitStreetObstacle.z;
            const awayLength = Math.hypot(awayX, awayZ);
            const angle = (deterministicHash(npc.id) % 6283) / 1000;
            const normalX = awayLength > 0.001 ? awayX / awayLength : Math.cos(angle);
            const normalZ = awayLength > 0.001 ? awayZ / awayLength : Math.sin(angle);
            const safeRadius = hitStreetObstacle.radius + NPC_COLLISION_RADIUS + 0.035;
            const baseX = awayLength < safeRadius ? hitStreetObstacle.x + normalX * safeRadius : npc.x;
            const baseZ = awayLength < safeRadius ? hitStreetObstacle.z + normalZ * safeRadius : npc.z;
            const tangentA = { x: -normalZ, z: normalX };
            const tangentB = { x: normalZ, z: -normalX };
            const forwardX = dirX / dirLen;
            const forwardZ = dirZ / dirLen;
            const scoreA = tangentA.x * forwardX + tangentA.z * forwardZ;
            const scoreB = tangentB.x * forwardX + tangentB.z * forwardZ;
            const tangentOptions = scoreA === scoreB
              ? (deterministicHash(npc.id) % 2 === 0 ? [tangentA, tangentB] : [tangentB, tangentA])
              : scoreA > scoreB ? [tangentA, tangentB] : [tangentB, tangentA];

            let detoured = false;
            for (const tangent of tangentOptions) {
              let candidateX = baseX + tangent.x * stepDist;
              let candidateZ = baseZ + tangent.z * stepDist;
              const radialX = candidateX - hitStreetObstacle.x;
              const radialZ = candidateZ - hitStreetObstacle.z;
              const radialLength = Math.hypot(radialX, radialZ);
              if (radialLength < safeRadius && radialLength > 0.001) {
                candidateX = hitStreetObstacle.x + (radialX / radialLength) * safeRadius;
                candidateZ = hitStreetObstacle.z + (radialZ / radialLength) * safeRadius;
              }

              const blockedByBuilding = findCollidingBuildingIndexed(candidateX, candidateZ, NPC_COLLISION_RADIUS, ctx.buildingGrid);
              const blockedByOtherObstacle = findCollidingPedestrianObstacleIndexed(
                candidateX,
                candidateZ,
                NPC_COLLISION_RADIUS,
                ctx.pedestrianObstacleGrid,
                ctx.dynamicObstacles
              );
              if (blockedByBuilding || blockedByOtherObstacle) continue;

              const moveX = candidateX - npc.x;
              const moveZ = candidateZ - npc.z;
              const moveLength = Math.hypot(moveX, moveZ);
              if (moveLength < 0.01) continue;
              npc.x = candidateX;
              npc.z = candidateZ;
              npc.speed = moveSpeed * 0.82;
              npc.lifecycle = 'MOVING';
              npc.targetYaw = Math.atan2(-moveX, -moveZ);
              npc.yaw += normalizeAngleDiff(npc.targetYaw, npc.yaw) * Math.min(1, dt * 6.5);
              npc.walkPhase += moveLength * 3.1;
              npc.animation = speedMult > 1.15 && npc.behaviour === 'sheltering' ? 'run' : 'walk';
              detoured = true;
              break;
            }

            if (!detoured) {
              npc.speed = 0;
              npc.lifecycle = 'IDLE';
              npc.animation = 'idle';
              npc.pathFailedCount = Math.min(5, npc.pathFailedCount + 1);
              npc.decisionCooldown = Math.max(npc.decisionCooldown, 0.2);
            }
          } else {
            // Building footprint hit — discard this route and replan around it.
            npc.path = [];
            npc.pathIdx = 0;
            npc.pathFailedCount = Math.min(5, npc.pathFailedCount + 1);
            npc.decisionCooldown = 0.6;
            npc.speed = 0;
            npc.animation = 'idle';
          }
          continue;
        }
      }

      // Need a new decision (strictly cooldown-gated & pathfind-budgeted!)
      if (npc.decisionCooldown <= 0 && pathfindsUsed < maxPathfinds) {
        const decision = this.evaluateDecision(npc, ctx);
        npc.behaviour = decision.behaviour;
        npc.destinationId = decision.destinationId;
        npc.activityLabel = decision.activityLabel;
        npc.decisionCooldown = 4.5 + (deterministicHash(npc.id) % 4);
        npc.stateTimer = 0;

        const dest = ctx.destinationRegistry.getById(decision.destinationId);
        if (dest) {
          pathfindsUsed++;
          const path = this.planPathToDestination(
            npc,
            dest,
            ctx.roadGraph,
            ctx.buildingGrid,
            ctx.pedestrianObstacleGrid,
            ctx.dynamicObstacles
          );
          if (path.length >= 2) {
            npc.path = path;
            npc.pathIdx = 1;
            npc.lifecycle = 'MOVING';
            npc.animation = 'walk';
          } else {
            npc.pathFailedCount = Math.min(5, npc.pathFailedCount + 1);
            npc.waitTimer = 2.5;
            npc.lifecycle = 'IDLE';
            npc.animation = 'idle';
          }
        } else {
          npc.waitTimer = decision.waitSeconds;
          npc.lifecycle = 'IDLE';
          npc.animation = 'idle';
        }
      }
    }

    // Periodic NPC-to-NPC social conversation pairing (throttled ~0.5Hz)
    this.socialCheckAccum += dt;
    if (this.socialCheckAccum >= 2.0) {
      this.socialCheckAccum = 0;
      this.tryPairSocialConversations(activeList);
    }

    return { nearCount, midCount, farCount, pathfindsUsed };
  }

  private tryPairSocialConversations(activeList: NpcEntityState[]): void {
    const eligible = activeList.filter(
      (n) =>
        n.lod === 'NEAR' &&
        n.lifecycle !== 'INTERACTING' &&
        !n.conversationPartnerId &&
        n.conversationCooldown <= 0 &&
        n.behaviour !== 'sheltering' &&
        n.behaviour !== 'going_to_work'
    );
    for (let i = 0; i < eligible.length; i++) {
      const a = eligible[i];
      if (a.conversationPartnerId) continue;
      for (let j = i + 1; j < eligible.length; j++) {
        const b = eligible[j];
        if (b.conversationPartnerId) continue;
        const d = Math.hypot(a.x - b.x, a.z - b.z);
        if (d >= 1.2 && d <= 3.1) {
          const duration = 6.5 + (deterministicHash(a.id + b.id) % 5);
          a.previousBehaviour = a.behaviour;
          a.previousDestinationId = a.destinationId;
          b.previousBehaviour = b.behaviour;
          b.previousDestinationId = b.destinationId;
          a.conversationPartnerId = b.id;
          b.conversationPartnerId = a.id;
          a.behaviour = 'conversing';
          b.behaviour = 'conversing';
          a.animation = 'converse';
          b.animation = 'converse';
          a.waitTimer = duration;
          b.waitTimer = duration;
          a.activityLabel = `Chatting with ${b.name}`;
          b.activityLabel = `Chatting with ${a.name}`;
          return; // max 1 new pair per evaluation tick to keep crowds organic
        }
      }
    }
  }

  /**
   * Computes deterministic district-aware ambient population count based on time & weather.
   */
  public getDesiredAmbientCount(
    chunk: WorldChunkData,
    gameTimeMinutes: number,
    weather: WeatherMode,
    densityCap?: number
  ): number {
    const profile = selectPopulationProfileForChunk(chunk.chunkId, chunk.counts.buildings, chunk.city);
    return computeTargetAmbientPopulation(profile, gameTimeMinutes, weather, densityCap);
  }

  /**
   * Deterministically picks a civilian role from the district population profile.
   */
  public pickRoleForSpawn(chunk: WorldChunkData, index: number): { category: NpcCategory; role: string } {
    const profile = selectPopulationProfileForChunk(chunk.chunkId, chunk.counts.buildings, chunk.city);
    const seed = (deterministicHash(`${chunk.chunkId}:${index}`) % 100) / 100;
    const { civilian, office, commercial } = profile.roleWeights;
    const category: 'civilian' | 'office' | 'commercial' | 'service' =
      seed < civilian ? 'civilian' :
      seed < civilian + office ? 'office' :
      seed < civilian + office + commercial ? 'commercial' : 'service';
    const region: RegionId = /edinburgh|glasgow|inverness|scotland/i.test(`${chunk.chunkId} ${chunk.city}`) ? 'scotland' : 'england';
    return { category, role: getCityPedestrianRole(chunk.city, region, category, index) };
  }

  public exportImportantNpcRecords(memoryStore: NpcMemoryStore): Record<string, NpcPersistedRecord> {
    const out: Record<string, NpcPersistedRecord> = {};
    for (const npc of this.entities.values()) {
      if (!npc.isImportant) continue;
      out[npc.id] = memoryStore.exportPersistedRecord(
        npc.id,
        npc.chunkId,
        npc.behaviour,
        npc.destinationId,
        npc.activityLabel,
        npc.flags
      );
    }
    return out;
  }

  public importImportantNpcRecords(
    records: Record<string, NpcPersistedRecord> | undefined,
    memoryStore: NpcMemoryStore
  ): number {
    if (!records || typeof records !== 'object') return 0;
    let count = 0;
    for (const rec of Object.values(records)) {
      if (!memoryStore.importPersistedRecord(rec)) continue;
      const live = this.entities.get(rec.id);
      if (live) {
        live.flags = { ...(rec.flags ?? {}) };
        live.behaviour = rec.lastBehaviour ?? live.behaviour;
        live.destinationId = rec.lastDestinationId ?? live.destinationId;
        if (rec.lastActivityLabel) live.activityLabel = rec.lastActivityLabel;
      }
      count++;
    }
    return count;
  }
}

export function getRegionNpcGreeting(regionId: RegionId, role: string, cityName = ''): string {
  if (!cityName) {
    return regionId === 'scotland'
      ? `${role} on the move — brisk air along the Old Town ridge today.`
      : `${role} passing through central London — steady pace along the main road.`;
  }
  const city = getCityIdentityProfile(cityName, regionId);
  const greetings: Record<string, string> = {
    london: 'The river traffic is busy today; the streets never seem to slow down.',
    edinburgh: 'A brisk day on the closes — the Old Town always has another story.',
    manchester: 'The centre is lively; there is always somewhere new opening.',
    glasgow: 'Fine day for a walk through the city — mind the weather by the river.',
    york: 'The old streets are busy with visitors this afternoon.',
    cotswolds: 'A quiet village day; the footpaths are lovely after the rain.',
    inverness: 'The river is looking clear today, with the Highlands beyond the town.',
    'historic-england': 'A pleasant day in the town centre; the market is drawing a crowd.',
    'historic-scotland': 'A cool day in town, with the hills visible beyond the rooftops.',
  };
  return `${role}: ${greetings[city.id] ?? 'Good day to be out in the district.'}`;
}
