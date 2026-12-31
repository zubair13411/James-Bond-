import test from 'node:test';
import assert from 'node:assert/strict';
import type { OsmBuilding } from '../../shared/types/atlas';
import { RoadNavigationGraph } from '../../geospatial/roadGraph';
import { polygonBounds2D, SpatialHashGrid } from '../../geospatial/spatialIndex';
import { findCollidingBuildingIndexed } from '../../geospatial/transforms';
import { EDINBURGH_CHUNK, LONDON_CHUNK } from '../../geospatial/worldRegistry';
import {
  computeDisposition,
  createInitialRelationship,
  NpcMemoryStore,
} from '../../game/npc/npcMemory';
import { NpcEventBus } from '../../game/npc/npcEvents';
import { NpcDestinationRegistry } from '../../game/npc/npcDestinations';
import {
  buildRoleSchedule,
  computeTargetAmbientPopulation,
  DISTRICT_POPULATION_PROFILES,
  resolveRoutineDirective,
  selectPopulationProfileForChunk,
} from '../../game/npc/npcSchedules';
import { NpcDialogueEngine } from '../../game/npc/npcDialogue';
import {
  findCollidingPedestrianObstacleIndexed,
  getRegionNpcGreeting,
  NpcSimulationController,
} from '../../game/npc/npcBrain';
import type { NpcEntityState, PedestrianObstacle } from '../../game/npc/npcTypes';

function makeNpcEntity(overrides: Partial<NpcEntityState> = {}): NpcEntityState {
  const id = overrides.id ?? 'npc-test-1';
  const chunkId = overrides.chunkId ?? LONDON_CHUNK.chunkId;
  return {
    id,
    profileId: overrides.profileId,
    name: overrides.name ?? 'Test Citizen',
    role: overrides.role ?? 'Local Resident',
    category: overrides.category ?? 'civilian',
    isImportant: overrides.isImportant ?? false,
    chunkId,
    appearance: overrides.appearance ?? {
      coatColor: 0x334155,
      trouserColor: 0x1e293b,
      skinColor: 0xe0ac69,
      hairColor: 0x2c221e,
    },
    x: overrides.x ?? 0,
    z: overrides.z ?? 0,
    yaw: overrides.yaw ?? 0,
    targetYaw: overrides.targetYaw ?? 0,
    baseSpeed: overrides.baseSpeed ?? 1.35,
    speed: 0,
    lifecycle: overrides.lifecycle ?? 'NOT_INITIALIZED',
    behaviour: overrides.behaviour ?? 'standing',
    previousBehaviour: null,
    animation: overrides.animation ?? 'idle',
    animationBlend: 0,
    walkPhase: 0,
    lod: 'NEAR',
    interactable: true,
    activityLabel: overrides.activityLabel ?? 'Out and About',
    destinationId: null,
    previousDestinationId: null,
    path: [],
    pathIdx: 0,
    pathFailedCount: 0,
    decisionCooldown: overrides.decisionCooldown ?? 0,
    stateTimer: 0,
    waitTimer: 0,
    conversationPartnerId: null,
    conversationCooldown: overrides.conversationCooldown ?? 0,
    greetingTimer: 0,
    animAccum: 0,
    decisionAccum: 0,
    environment: overrides.environment ?? {
      chunkId,
      regionId: 'england',
      gameTimeMinutes: 600,
      weather: 'overcast',
      sheltered: false,
      insideBuildingId: null,
    },
    flags: overrides.flags ? { ...overrides.flags } : {},
    error: null,
  };
}

function buildWorldFixture() {
  const roadGraph = new RoadNavigationGraph();
  roadGraph.addRoads(LONDON_CHUNK.roads, LONDON_CHUNK.chunkId);
  const buildingGrid = new SpatialHashGrid<OsmBuilding>(24);
  for (const b of LONDON_CHUNK.buildings) {
    if (b.footprint && b.footprint.length >= 3) {
      buildingGrid.insert(b, polygonBounds2D(b.footprint, 0.5));
    }
  }
  const destinationRegistry = new NpcDestinationRegistry();
  destinationRegistry.registerChunk(LONDON_CHUNK);
  destinationRegistry.updateAvailability(600, 'overcast');
  return { roadGraph, buildingGrid, destinationRegistry };
}

test('NPC memory store: disposition thresholds, tag dedup, bounded eviction, TTL pruning, legacy migration', () => {
  assert.equal(computeDisposition(-2, 0), 'reserved');
  assert.equal(computeDisposition(0, 0), 'neutral');
  assert.equal(computeDisposition(2, 1), 'warm');
  assert.equal(computeDisposition(5, 3), 'trusted');
  assert.equal(createInitialRelationship(99, -4).trust, 10);
  assert.equal(createInitialRelationship(99, -4).encounters, 0);

  const store = new NpcMemoryStore(6);
  store.ensureNpc('npc-clara', 0, 0);
  store.updateRelationship('npc-clara', {
    trustDelta: 2,
    familiarityDelta: 1,
    encounterDelta: 1,
    gameTimeMinutes: 600,
  });
  assert.equal(store.getRelationship('npc-clara').disposition, 'warm');

  // Tag deduplication refreshes existing record instead of duplicating
  store.addMemory('npc-clara', {
    kind: 'introduction',
    summary: 'Initial intro',
    gameTimeMinutes: 600,
    relevance: 0.7,
    persistent: true,
    tag: 'intro',
  });
  store.addMemory('npc-clara', {
    kind: 'introduction',
    summary: 'Updated intro',
    gameTimeMinutes: 620,
    relevance: 0.9,
    persistent: true,
    tag: 'intro',
  });
  assert.equal(store.getMemoryCount('npc-clara'), 1);
  assert.equal(store.getMostRelevantMemory('npc-clara')?.summary, 'Updated intro');

  // Bounded eviction keeps persistent memories over lower-relevance session memories
  for (let i = 0; i < 8; i++) {
    store.addMemory('npc-clara', {
      kind: 'location_visit',
      summary: `Session note ${i}`,
      gameTimeMinutes: 620 + i,
      relevance: 0.2,
      persistent: false,
      ttlGameMinutes: 30,
    });
  }
  assert.equal(store.getMemoryCount('npc-clara'), 6);
  assert.equal(store.hasMemoryTag('npc-clara', 'intro'), true);

  // TTL pruning expires old session-only memories while keeping persistent ones
  const pruned = store.pruneExpired('npc-clara', 900);
  assert.ok(pruned >= 1);
  assert.equal(store.hasMemoryTag('npc-clara', 'intro'), true);

  // Export & import persisted record round-trip
  const exported = store.exportPersistedRecord(
    'npc-clara',
    LONDON_CHUNK.chunkId,
    'walking',
    'dest-1',
    'District Rounds',
    { asked_courier: true }
  );
  const store2 = new NpcMemoryStore(6);
  assert.equal(store2.importPersistedRecord(exported), true);
  assert.equal(store2.importPersistedRecord(null), false);
  assert.equal(store2.getRelationship('npc-clara').trust, 2);
  assert.equal(store2.hasMemoryTag('npc-clara', 'intro'), true);

  // Legacy v1.0.0 npcMemory migration
  const store3 = new NpcMemoryStore();
  const migrated = store3.importLegacyNpcMemoryMap({
    'npc-hale': { encounters: 3, trustScore: 4, notes: ['Met near Whitehall'] },
  });
  assert.equal(migrated, 1);
  assert.equal(store3.getRelationship('npc-hale').disposition, 'trusted');
  assert.equal(store3.getMostRelevantMemory('npc-hale')?.summary, 'Met near Whitehall');
});

test('NPC event bus: filtering, deduplication, cooldowns, fault isolation, unsubscribe cleanup', () => {
  const bus = new NpcEventBus();
  const seen: string[] = [];

  const unsub1 = bus.subscribe(
    ['weather_changed', 'public_event'],
    (evt) => {
      seen.push(evt.id);
    },
    LONDON_CHUNK.chunkId
  );
  // Throwing subscriber must not stall delivery to others
  bus.subscribe(['weather_changed'], () => {
    throw new Error('subscriber fault');
  });

  bus.emit({
    id: 'evt-rain-1',
    type: 'weather_changed',
    priority: 7,
    chunkId: LONDON_CHUNK.chunkId,
    gameTimeMinutes: 700,
    weather: 'rain',
    createdAtMs: 1000,
  });
  // Duplicate ID within 500ms is dropped
  bus.emit({
    id: 'evt-rain-1',
    type: 'weather_changed',
    priority: 7,
    chunkId: LONDON_CHUNK.chunkId,
    gameTimeMinutes: 700,
    weather: 'rain',
    createdAtMs: 1100,
  });
  // Different chunk filtered out
  bus.emit({
    id: 'evt-other-chunk',
    type: 'public_event',
    priority: 8,
    chunkId: EDINBURGH_CHUNK.chunkId,
    gameTimeMinutes: 705,
    createdAtMs: 1200,
  });

  assert.deepEqual(seen, ['evt-rain-1']);
  assert.equal(bus.canNpcReact('npc-1', 'weather_changed', 1000), true);
  bus.markNpcReacted('npc-1', 'weather_changed', 5000, 1000);
  assert.equal(bus.canNpcReact('npc-1', 'weather_changed', 3000), false);
  assert.equal(bus.canNpcReact('npc-1', 'weather_changed', 6500), true);

  unsub1();
  assert.equal(bus.subscriptionCount, 1);
  bus.clear();
  assert.equal(bus.subscriptionCount, 0);
});

test('NPC schedules and district population profiles across time and weather', () => {
  const categories = ['commercial', 'office', 'service', 'story', 'civilian'] as const;
  for (const cat of categories) {
    const sched = buildRoleSchedule(cat, LONDON_CHUNK.chunkId, 1);
    assert.ok(sched.length >= 6);
    for (const sampleMinute of [120, 480, 720, 1140, 1380]) {
      const dir = resolveRoutineDirective(sched, sampleMinute);
      assert.ok(dir.preferredDestinations.length >= 1);
      assert.ok(dir.paceMultiplier > 0);
    }
  }

  // Night shift service worker remains on patrolling duty at 02:00
  const serviceSched = buildRoleSchedule('service', LONDON_CHUNK.chunkId, 0);
  assert.equal(resolveRoutineDirective(serviceSched, 120).block.activity, 'patrolling');

  const civic = selectPopulationProfileForChunk(LONDON_CHUNK.chunkId, LONDON_CHUNK.counts.buildings);
  assert.equal(civic.profileId, DISTRICT_POPULATION_PROFILES.civic.profileId);

  const dayClear = computeTargetAmbientPopulation(civic, 720, 'clear');
  const dayRain = computeTargetAmbientPopulation(civic, 720, 'rain');
  const nightClear = computeTargetAmbientPopulation(civic, 120, 'clear');
  assert.ok(dayClear > dayRain, 'Rain should reduce outdoor ambient population');
  assert.ok(dayClear > nightClear, 'Night should reduce outdoor ambient population');
  assert.ok(nightClear >= 2);
});

test('NPC destination registry indexes real Whitehall features and never invents interiors', () => {
  const reg = new NpcDestinationRegistry();
  const count = reg.registerChunk(LONDON_CHUNK);
  assert.ok(count > 0);
  assert.equal(reg.size, count);

  const all = reg.getAll();
  const enterableCount = all.filter((d) => d.enterable).length;
  const chunkEnterableCount = LONDON_CHUNK.buildings.filter((b) => b.enterable).length;
  assert.equal(enterableCount, chunkEnterableCount);

  // Midday opens more destinations than 03:00
  const middayOpen = reg.updateAvailability(720, 'clear');
  const nightOpen = reg.updateAvailability(180, 'rain');
  assert.ok(middayOpen >= nightOpen);

  // Removing chunk clears all its destinations cleanly
  reg.removeChunk(LONDON_CHUNK.chunkId);
  assert.equal(reg.size, 0);
});

test('NPC branching dialogue engine produces distinct trust, flag, memory, journal, objective, and repeat outcomes', () => {
  const mem = new NpcMemoryStore();
  const engine = new NpcDialogueEngine(mem);
  const clara = makeNpcEntity({
    id: 'npc-clara-mercer',
    profileId: 'npc-clara-mercer',
    name: 'Clara Mercer',
    role: 'Civic Archivist',
    category: 'story',
    isImportant: true,
    activityLabel: 'District Rounds',
  });

  // First conversation: choose polite intro -> courier inquiry
  const start1 = engine.startConversation(clara, 'Hello there.', 'Follow up text.', 600);
  assert.equal(start1.encounters, 1);
  assert.equal(start1.rememberedNote, null);
  assert.ok(start1.choices.length === 3);

  const introRes = engine.selectChoice(clara, 'introduce', 601);
  assert.ok(introRes && !introRes.ended);
  assert.equal(introRes.trustChanged, 2);
  assert.equal(clara.flags.introduced, true);

  const askRes = engine.selectChoice(clara, 'ask-after-intro', 602);
  assert.ok(askRes && !askRes.ended);
  assert.equal(askRes.outcome.completeObjectiveId, 'obj-speak-npc');
  assert.ok(mem.hasMemoryTag(clara.id, 'clara_courier'));
  engine.endConversation();

  // Repeat conversation recognizes prior encounter & shows remembered note
  const start2 = engine.startConversation(clara, 'Hello again.', 'Follow up text.', 660);
  assert.equal(start2.encounters, 2);
  assert.ok(start2.rememberedNote !== null);
  assert.match(start2.text, /Back again/i);
  assert.ok(start2.trust >= 3);

  // Brusque dismissal produces negative trust delta
  const dismissRes = engine.selectChoice(clara, 'dismiss', 661);
  assert.ok(dismissRes && dismissRes.ended);
  assert.equal(dismissRes.trustChanged, -1);

  // Ambient civilian dialogue does not persist long-term records
  const amb = makeNpcEntity({ id: 'amb-1', name: 'Resident', isImportant: false });
  engine.startConversation(amb, 'Hi', 'Bye', 700);
  const ambRes = engine.selectChoice(amb, 'ask-directions', 701);
  assert.ok(ambRes && !ambRes.ended);
  assert.equal(
    mem.getMemories(amb.id).every((m) => !m.persistent),
    true
  );
});

test('pedestrians collide with street fixtures and vehicles, then steer around static obstacles', () => {
  const { roadGraph, destinationRegistry } = buildWorldFixture();
  const buildingGrid = new SpatialHashGrid<OsmBuilding>(24);
  const pedestrianObstacleGrid = new SpatialHashGrid<PedestrianObstacle>(16);
  const start = roadGraph.getAllNodes().find((node) =>
    !findCollidingBuildingIndexed(node.x, node.z, 0.9, buildingGrid)
  );
  assert.ok(start, 'test requires a valid open road-graph node');

  const lampPost: PedestrianObstacle = {
    id: 'test-lamp-post',
    x: start.x + 2,
    z: start.z,
    radius: 0.48,
  };
  pedestrianObstacleGrid.insert(lampPost, {
    minX: lampPost.x - lampPost.radius,
    minZ: lampPost.z - lampPost.radius,
    maxX: lampPost.x + lampPost.radius,
    maxZ: lampPost.z + lampPost.radius,
  });

  const parkedCar: PedestrianObstacle = {
    id: 'test-parked-car',
    x: start.x + 12,
    z: start.z,
    radius: 2.35,
  };
  assert.equal(
    findCollidingPedestrianObstacleIndexed(
      parkedCar.x,
      parkedCar.z,
      0.48,
      pedestrianObstacleGrid,
      [parkedCar]
    )?.id,
    parkedCar.id,
    'moving and parked vehicle hulls must be treated as solid pedestrian obstacles'
  );

  const sim = new NpcSimulationController();
  const npc = makeNpcEntity({
    id: 'npc-obstacle-avoidance',
    x: start.x,
    z: start.z,
    baseSpeed: 1.35,
    decisionCooldown: 10,
  });
  sim.registerEntity(npc);
  npc.path = [[start.x, start.z], [start.x + 6, start.z]];
  npc.pathIdx = 1;
  npc.lifecycle = 'MOVING';
  npc.waitTimer = 0;

  const eventBus = new NpcEventBus();
  const memoryStore = new NpcMemoryStore();
  for (let tick = 0; tick < 90; tick++) {
    sim.step({
      dt: 0.1,
      gameTimeMinutes: 660,
      weather: 'clear',
      playerX: start.x,
      playerZ: start.z,
      roadGraph,
      buildingGrid,
      pedestrianObstacleGrid,
      dynamicObstacles: [],
      destinationRegistry,
      eventBus,
      memoryStore,
      maxPathfindsPerTick: 0,
    });
  }

  const clearance = Math.hypot(npc.x - lampPost.x, npc.z - lampPost.z);
  assert.ok(
    clearance >= lampPost.radius + 0.48 - 0.02,
    `pedestrian entered a lamp-post collision radius (clearance=${clearance.toFixed(3)}m)`
  );
  assert.ok(Math.abs(npc.z - start.z) > 0.2, 'pedestrian should visibly detour around the lamp post');
  assert.ok(npc.x > lampPost.x + 0.7, 'pedestrian should continue its route after passing the obstacle');
});

test('NPC simulation controller: lifecycle, dedup, A* navigation, rain shelter, social exit, interrupt/recovery, LOD, persistence', () => {
  const { roadGraph, buildingGrid, destinationRegistry } = buildWorldFixture();
  const eventBus = new NpcEventBus();
  const memoryStore = new NpcMemoryStore();
  const sim = new NpcSimulationController();
  sim.bindEvents(eventBus);

  // Pick a real road node outside building footprints
  const roadNodes = roadGraph
    .getAllNodes()
    .filter((n) => !findCollidingBuildingIndexed(n.x, n.z, 0.8, buildingGrid));
  assert.ok(roadNodes.length >= 2);
  const spawn = roadNodes[0];

  const clara = makeNpcEntity({
    id: 'npc-clara-mercer',
    profileId: 'npc-clara-mercer',
    name: 'Clara Mercer',
    category: 'story',
    isImportant: true,
    x: spawn.x,
    z: spawn.z,
  });

  sim.registerEntity(clara);
  // Deduplication: re-registering same ID returns the same entity without doubling count
  sim.registerEntity(makeNpcEntity({ id: 'npc-clara-mercer', x: 99, z: 99 }));
  assert.equal(sim.getAllEntities().length, 1);
  assert.equal(clara.lifecycle, 'ACTIVE');

  // Register a nearby NPC (NEAR LOD) and a distant NPC (FAR LOD)
  const bob = makeNpcEntity({
    id: 'npc-bob',
    name: 'Bob',
    x: spawn.x + 1.8,
    z: spawn.z,
  });
  const farNpc = makeNpcEntity({
    id: 'npc-far',
    name: 'Distant',
    x: spawn.x + 140,
    z: spawn.z,
  });
  sim.registerEntity(bob);
  sim.registerEntity(farNpc);

  const baseCtx = {
    dt: 0.1,
    gameTimeMinutes: 660,
    weather: 'clear' as const,
    playerX: spawn.x,
    playerZ: spawn.z,
    roadGraph,
    buildingGrid,
    destinationRegistry,
    eventBus,
    memoryStore,
    maxPathfindsPerTick: 2,
  };

  // First step budgets pathfinds <= 2 and classifies 3-tier LOD properly
  const step1 = sim.step(baseCtx);
  assert.equal(step1.nearCount, 2);
  assert.equal(step1.farCount, 1);
  assert.ok(step1.pathfindsUsed <= 2);

  // Verify A* planning over real Whitehall road network
  const dest = destinationRegistry.findNearestAvailable(spawn.x, spawn.z, { chunkId: LONDON_CHUNK.chunkId });
  assert.ok(dest !== null);
  const path = sim.planPathToDestination(clara, dest, roadGraph, buildingGrid);
  assert.ok(Array.isArray(path));

  // Rain event switches eligible NPCs to sheltering
  eventBus.emit({
    type: 'weather_changed',
    priority: 7,
    gameTimeMinutes: 665,
    weather: 'rain',
    createdAtMs: Date.now(),
  });
  assert.equal(clara.behaviour, 'sheltering');

  // Player interaction interrupts and then recovers previous behaviour
  const preBehaviour = clara.behaviour;
  assert.equal(sim.beginPlayerInteraction(clara.id, spawn.x + 2, spawn.z), true);
  assert.equal(clara.lifecycle, 'INTERACTING');
  assert.equal(clara.behaviour, 'conversing');
  sim.endPlayerInteraction(clara.id);
  assert.equal(clara.lifecycle, 'ACTIVE');
  assert.equal(clara.behaviour, preBehaviour);

  // NPC-to-NPC conversation pairing & guaranteed exit (no infinite loop)
  clara.behaviour = 'standing';
  bob.behaviour = 'standing';
  clara.path = [];
  bob.path = [];
  clara.waitTimer = 0;
  bob.waitTimer = 0;
  clara.conversationCooldown = 0;
  bob.conversationCooldown = 0;
  clara.decisionCooldown = 99;
  bob.decisionCooldown = 99;
  clara.x = spawn.x;
  clara.z = spawn.z;
  bob.x = spawn.x + 2.0;
  bob.z = spawn.z;

  // Trigger social check (accumulates to >= 2.0s)
  for (let i = 0; i < 22; i++) {
    sim.step({ ...baseCtx, weather: 'clear', dt: 0.1 });
  }
  assert.equal(clara.conversationPartnerId, bob.id);
  assert.equal(bob.conversationPartnerId, clara.id);

  // Advance enough time for conversation timer to finish cleanly
  for (let i = 0; i < 140; i++) {
    sim.step({ ...baseCtx, weather: 'clear', dt: 0.1 });
  }
  assert.equal(clara.conversationPartnerId, null);
  assert.equal(bob.conversationPartnerId, null);
  assert.ok(clara.conversationCooldown > 0);

  // Export/import important NPC state (ambient NPCs excluded)
  clara.flags.met_once = true;
  const exported = sim.exportImportantNpcRecords(memoryStore);
  assert.ok(exported['npc-clara-mercer']);
  assert.equal(exported['npc-bob'], undefined);

  const sim2 = new NpcSimulationController();
  const mem2 = new NpcMemoryStore();
  sim2.registerEntity(makeNpcEntity({ id: 'npc-clara-mercer', isImportant: true }));
  assert.equal(sim2.importImportantNpcRecords(exported, mem2), 1);
  assert.equal(sim2.getEntity('npc-clara-mercer')?.flags.met_once, true);

  // Chunk cleanup removes entities cleanly
  const removed = sim.clearChunkEntities(LONDON_CHUNK.chunkId);
  assert.equal(removed.length, 3);
  assert.equal(sim.getAllEntities().length, 0);

  // Region greeting helper
  assert.match(getRegionNpcGreeting('scotland', 'Archivist'), /Old Town/i);
  assert.match(getRegionNpcGreeting('england', 'Archivist'), /London/i);

  sim.dispose();
  assert.equal(eventBus.subscriptionCount, 0);
});
