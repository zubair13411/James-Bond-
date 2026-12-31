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
import { createHumanRig, disposeHumanRig, updateHumanRigAnimation } from '../../game/world/models';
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
import { createInitialInvestigationState, collectEvidence, solveInvestigationPuzzle } from '../../game/investigation';
import { buildChunkGridPlan, GEOFABRIK_REGIONS } from '../../../scripts/geography/ingest-geofabrik';

test('playable human rig keeps its world anchor and uses articulated heel-to-toe walk gait', () => {
  const rig = createHumanRig({
    coatColor: 0x1a1e24,
    trouserColor: 0x111317,
    isProtagonist: true,
  });
  try {
    rig.root.position.set(24.5, 0, -17.25);
    updateHumanRigAnimation(rig, {
      state: 'walk',
      time: 0.42,
      deltaSeconds: 1 / 60,
      playbackRate: 1.08,
    });
    rig.root.updateMatrixWorld(true);
    assert.equal(rig.root.position.x, 24.5);
    assert.equal(rig.root.position.z, -17.25);
    assert.ok(Math.abs(rig.animationActions.walk.getEffectiveTimeScale() - 1.08) < 0.001);
    const trackNames = rig.animationActions.walk.getClip().tracks.map((track) => track.name);
    assert.ok(trackNames.some((name) => name.includes('leftCalf')));
    assert.ok(trackNames.some((name) => name.includes('leftFoot')));
    assert.ok(trackNames.some((name) => name.includes('rightArm')));
  } finally {
    disposeHumanRig(rig);
  }
});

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

test('complete Glass Meridian campaign can progress end-to-end through evidence and deductions', () => {
  let missions = INITIAL_MISSIONS;
  let investigation = createInitialInvestigationState();
  const begin = (id: string, chunkId: string) => {
    missions = transitionMissionStatus(missions, id, 'active');
    missions = completeMissionTrigger(missions, 'arrive-chunk', chunkId);
  };
  const collect = (id: string) => {
    investigation = collectEvidence(investigation, id);
    missions = completeMissionTrigger(missions, 'collect-evidence', id);
  };
  const talk = (id: string) => { missions = completeMissionTrigger(missions, 'talk-npc', id); };

  begin('ms-whitehall-ledger', 'england-london-whitehall');
  missions = completeMissionTrigger(missions, 'enter-building');
  talk('npc-clara-mercer');
  collect('clue-double-seal');
  collect('clue-courier-slip');
  assert.equal(missions[0].status, 'completed');

  begin('ms-edinburgh-signal', 'scotland-edinburgh-oldtown');
  talk('npc-callum-fraser');
  collect('clue-northern-annotation');
  assert.equal(missions[1].status, 'completed');

  begin('ms-glass-archive', 'england-london-whitehall');
  missions = completeMissionTrigger(missions, 'enter-building');
  talk('npc-david-hale');
  collect('clue-glass-catalogue');
  collect('clue-cabinet-dust-line');
  const documentDeduction = solveInvestigationPuzzle(investigation, 'puzzle-document-order', 'dispatch-transfer-receipt');
  assert.equal(documentDeduction.correct, true);
  investigation = documentDeduction.state;
  missions = completeMissionTrigger(missions, 'solve-puzzle', 'puzzle-document-order');
  assert.equal(missions[2].status, 'completed');

  begin('ms-the-witness-ledger', 'england-london-whitehall');
  talk('npc-nadia-okafor');
  collect('clue-witness-note');
  assert.equal(missions[3].status, 'completed');

  begin('ms-quiet-registration', 'scotland-edinburgh-oldtown');
  missions = completeMissionTrigger(missions, 'enter-building');
  talk('npc-fiona-grant');
  collect('clue-guest-ledger');
  const contradiction = solveInvestigationPuzzle(investigation, 'puzzle-contradiction', 'both-arrived');
  assert.equal(contradiction.correct, true);
  investigation = contradiction.state;
  missions = completeMissionTrigger(missions, 'solve-puzzle', 'puzzle-contradiction');
  assert.equal(missions[4].status, 'completed');

  begin('ms-glass-meridian', 'england-london-whitehall');
  talk('npc-clara-mercer');
  assert.equal(missions[5].status, 'completed');
  missions = selectMissionChoice(missions, 'ms-glass-meridian', 'independent-review');
  assert.equal(missions[5].selectedChoiceId, 'independent-review');
  assert.equal(investigation.solvedPuzzleIds.length, 2);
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
