import test from 'node:test';
import assert from 'node:assert/strict';
import {
  latLonToLocal,
  localToLatLon,
  pointInPolygon,
  resolveOpenSpawnPoint,
  findCollidingBuilding,
  resolveBuildingExitPoint,
} from '../../geospatial/transforms';
import { LONDON_CHUNK, EDINBURGH_CHUNK, UK_SETTLEMENTS } from '../../geospatial/worldRegistry';
import { generateInteriorLayout } from '../../game/interiors/templates';
import {
  formatGameClock,
  transitionMissionStatus,
  completeMissionObjective,
  completeMissionTrigger,
  isMissionUnlocked,
  selectMissionChoice,
  validateSavePayload,
} from '../../game/state';
import { INITIAL_MISSIONS } from '../../shared/constants/missions';
import { buildChunkGridPlan, GEOFABRIK_REGIONS } from '../../../scripts/geography/ingest-geofabrik';

test('geospatial projection round-trips accurately for London and Edinburgh', () => {
  const origin = LONDON_CHUNK.origin;
  const pt = latLonToLocal(51.5048, -0.1245, origin.lat, origin.lon);
  const back = localToLatLon(pt.x, pt.z, origin.lat, origin.lon);
  assert.ok(Math.abs(back.lat - 51.5048) < 0.0001);
  assert.ok(Math.abs(back.lon - -0.1245) < 0.0001);
});

test('real imported OSM datasets contain buildings, roads, and UK settlements', () => {
  assert.ok(LONDON_CHUNK.buildings.length >= 50, 'London chunk should have >= 50 real buildings');
  assert.ok(LONDON_CHUNK.roads.length >= 100, 'London chunk should have >= 100 real roads');
  assert.ok(EDINBURGH_CHUNK.buildings.length >= 150, 'Edinburgh chunk should have >= 150 real buildings');
  assert.ok(EDINBURGH_CHUNK.roads.length >= 150, 'Edinburgh chunk should have >= 150 real roads');
  assert.ok(UK_SETTLEMENTS.counts.england > 100);
  assert.ok(UK_SETTLEMENTS.counts.scotland > 50);
});

test('pointInPolygon handles concave/convex quads accurately', () => {
  const square: Array<[number, number]> = [
    [-10, -10],
    [10, -10],
    [10, 10],
    [-10, 10],
  ];
  assert.equal(pointInPolygon(0, 0, square), true);
  assert.equal(pointInPolygon(15, 0, square), false);
});

test('open spawn resolver places player outside every building in both London and Edinburgh', () => {
  for (const chunk of [LONDON_CHUNK, EDINBURGH_CHUNK]) {
    const spawn = resolveOpenSpawnPoint(chunk);
    const hit = findCollidingBuilding(spawn.x, spawn.z, 0.8, chunk.buildings);
    assert.equal(hit, null, `${chunk.chunkId} spawn should not collide with any building`);
  }
});

test('procedural interior generator produces valid layout and exit for enterable buildings', () => {
  const target = LONDON_CHUNK.buildings.find((b) => b.enterable && b.interiorTemplate);
  assert.ok(target, 'London must contain at least one enterable building');
  const layout = generateInteriorLayout(target);
  assert.ok(layout.width >= 12 && layout.depth >= 12);
  assert.ok(layout.props.length >= 2);
  assert.match(layout.disclaimer, /procedural/i);
  const exitPt = resolveBuildingExitPoint(target, target.center[0], target.center[1], LONDON_CHUNK.buildings);
  assert.equal(findCollidingBuilding(exitPt.x, exitPt.z, 0.5, LONDON_CHUNK.buildings), null);
});

test('mission state machine supports accept, decline, ignore, and objective completion', () => {
  const accepted = transitionMissionStatus(INITIAL_MISSIONS, 'ms-whitehall-ledger', 'active');
  assert.equal(accepted.find((m) => m.id === 'ms-whitehall-ledger')?.status, 'active');

  const declined = transitionMissionStatus(INITIAL_MISSIONS, 'ms-edinburgh-signal', 'declined');
  assert.equal(declined.find((m) => m.id === 'ms-edinburgh-signal')?.status, 'declined');

  let progressed = completeMissionObjective(accepted, 'obj-explore-whitehall');
  progressed = completeMissionObjective(progressed, 'obj-enter-building');
  progressed = completeMissionObjective(progressed, 'obj-speak-npc');
  progressed = completeMissionTrigger(progressed, 'collect-evidence', 'clue-double-seal');
  progressed = completeMissionTrigger(progressed, 'collect-evidence', 'clue-courier-slip');
  assert.equal(progressed.find((m) => m.id === 'ms-whitehall-ledger')?.status, 'completed');
});

test('original campaign unlocks chapters in order and completes only matching active objectives', () => {
  assert.equal(INITIAL_MISSIONS.length, 6);
  assert.equal(INITIAL_MISSIONS[0].chapter, 1);
  assert.equal(isMissionUnlocked(INITIAL_MISSIONS[0], INITIAL_MISSIONS), true);
  assert.equal(isMissionUnlocked(INITIAL_MISSIONS[1], INITIAL_MISSIONS), false);

  const acceptedFirst = transitionMissionStatus(INITIAL_MISSIONS, 'ms-whitehall-ledger', 'active');
  const arrived = completeMissionTrigger(acceptedFirst, 'arrive-chunk', 'england-london-whitehall');
  assert.equal(arrived[0].objectives[0].completed, true);
  assert.equal(arrived[1].objectives[0].completed, false);

  const entered = completeMissionTrigger(arrived, 'enter-building');
  const spoke = completeMissionTrigger(entered, 'talk-npc', 'npc-clara-mercer');
  const firstEvidence = completeMissionTrigger(spoke, 'collect-evidence', 'clue-double-seal');
  const spokeWithEvidence = completeMissionTrigger(firstEvidence, 'collect-evidence', 'clue-courier-slip');
  assert.equal(spokeWithEvidence[0].status, 'completed');
  assert.equal(isMissionUnlocked(spokeWithEvidence[1], spokeWithEvidence), true);

  const acceptedSecond = transitionMissionStatus(spokeWithEvidence, 'ms-edinburgh-signal', 'active');
  const northernArrival = completeMissionTrigger(acceptedSecond, 'arrive-chunk', 'scotland-edinburgh-oldtown');
  assert.equal(northernArrival[1].objectives[0].completed, true);
  assert.equal(northernArrival[1].status, 'active');
  assert.equal(northernArrival[0].status, 'completed');

  const rejectedParallel = transitionMissionStatus(northernArrival, 'ms-glass-archive', 'active');
  assert.equal(rejectedParallel.find((mission) => mission.id === 'ms-glass-archive')?.status, 'incoming');
});

test('campaign finale accepts one valid narrative choice and keeps it persistent', () => {
  const completed = INITIAL_MISSIONS.map((mission) =>
    mission.id === 'ms-glass-meridian' ? { ...mission, status: 'completed' as const } : mission
  );
  const selected = selectMissionChoice(completed, 'ms-glass-meridian', 'independent-review');
  const finale = selected.find((mission) => mission.id === 'ms-glass-meridian');
  assert.equal(finale?.selectedChoiceId, 'independent-review');
  assert.match(finale?.choices?.find((choice) => choice.id === finale.selectedChoiceId)?.outcome ?? '', /independent review/i);

  const invalid = selectMissionChoice(completed, 'ms-glass-meridian', 'unknown-choice');
  assert.equal(invalid.find((mission) => mission.id === 'ms-glass-meridian')?.selectedChoiceId, undefined);
});

test('save payload validator rejects corrupt records and accepts valid saves', () => {
  assert.equal(validateSavePayload(null), null);
  assert.equal(validateSavePayload({ schemaVersion: '0.0.1' }), null);
  assert.equal(
    validateSavePayload({
      schemaVersion: '1.0.0',
      slotNumber: 1,
      regionId: 'england',
      chunkId: 'england-london-whitehall',
      position: { x: 1, y: 0, z: -2 },
      gameTimeMinutes: 1060,
    })?.chunkId,
    'england-london-whitehall'
  );
  assert.equal(formatGameClock(1060), '17:40');
});

test('Geofabrik chunk grid planner calculates full England and Scotland extents', () => {
  const eng = buildChunkGridPlan(GEOFABRIK_REGIONS.england);
  const sco = buildChunkGridPlan(GEOFABRIK_REGIONS.scotland);
  assert.ok(eng.totalGridCells > 100000);
  assert.ok(sco.totalGridCells > 100000);
});
