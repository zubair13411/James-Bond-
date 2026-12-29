import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialInvestigationState, inspectEvidence, collectEvidence, connectEvidence, solveInvestigationPuzzle, isEvidenceAvailable, EVIDENCE_CATALOGUE, INVESTIGATION_PUZZLES } from '../../game/investigation';
import { INITIAL_MISSIONS } from '../../shared/constants/missions';
import { findNearbyInvestigationClue, generateInteriorLayout } from '../../game/interiors/templates';
import { LONDON_CHUNK, EDINBURGH_CHUNK } from '../../geospatial/worldRegistry';

test('evidence catalogue covers every category and all puzzle prerequisites resolve', () => {
  const categories = new Set(EVIDENCE_CATALOGUE.map((clue) => clue.category));
  for (const category of ['document', 'object', 'testimony', 'environment']) {
    assert.ok(categories.has(category as 'document' | 'object' | 'testimony' | 'environment'));
  }
  for (const clue of EVIDENCE_CATALOGUE) {
    assert.ok(INITIAL_MISSIONS.some((mission) => mission.id === clue.missionId), `Missing mission for ${clue.id}`);
  }
  for (const puzzle of INVESTIGATION_PUZZLES) {
    assert.ok(INITIAL_MISSIONS.some((mission) => mission.id === puzzle.missionId), `Missing mission for ${puzzle.id}`);
    for (const evidenceId of puzzle.requiredEvidenceIds) {
      assert.ok(EVIDENCE_CATALOGUE.some((clue) => clue.id === evidenceId), `Missing prerequisite ${evidenceId}`);
    }
  }
});

test('evidence inspection is recorded without collecting the item', () => {
  const state = inspectEvidence(createInitialInvestigationState(), 'clue-double-seal');
  assert.equal(state.clues['clue-double-seal'].inspected, true);
  assert.equal(state.clues['clue-double-seal'].collected, false);
});
test('evidence collection implies inspection and is idempotent', () => {
  const first = collectEvidence(createInitialInvestigationState(), 'clue-double-seal');
  const second = collectEvidence(first, 'clue-double-seal');
  assert.equal(second.clues['clue-double-seal'].inspected, true);
  assert.equal(second.clues['clue-double-seal'].collected, true);
});
test('relationship board only accepts two collected, distinct evidence items', () => {
  const empty = createInitialInvestigationState();
  assert.equal(connectEvidence(empty, 'clue-double-seal', 'clue-courier-slip', 'same route').links.length, 0);
  const collected = collectEvidence(collectEvidence(empty, 'clue-double-seal'), 'clue-courier-slip');
  const linked = connectEvidence(collected, 'clue-double-seal', 'clue-courier-slip', 'Both refer to the same hand-off.');
  assert.equal(linked.links.length, 1);
  assert.equal(connectEvidence(linked, 'clue-courier-slip', 'clue-double-seal', 'duplicate').links.length, 1);
});
test('document sequence puzzle only records the correct deduction', () => {
  const state = createInitialInvestigationState();
  const wrong = solveInvestigationPuzzle(state, 'puzzle-document-order', 'receipt-dispatch-transfer');
  assert.equal(wrong.correct, false);
  assert.equal(wrong.state.solvedPuzzleIds.length, 0);
  const blocked = solveInvestigationPuzzle(state, 'puzzle-document-order', 'dispatch-transfer-receipt');
  assert.equal(blocked.correct, false);
  const prepared = ['clue-courier-slip','clue-glass-catalogue','clue-double-seal','clue-cabinet-dust-line'].reduce((current,id)=>collectEvidence(current,id),state);
  const right = solveInvestigationPuzzle(prepared, 'puzzle-document-order', 'dispatch-transfer-receipt');
  assert.equal(right.correct, true);
  assert.deepEqual(right.state.solvedPuzzleIds, ['puzzle-document-order']);
});
test('contradiction puzzle records the contradiction only for the supported answer', () => {
  const state = createInitialInvestigationState();
  const wrong = solveInvestigationPuzzle(state, 'puzzle-contradiction', 'one-guest');
  assert.equal(wrong.correct, false);
  const prepared = ['clue-witness-note','clue-guest-ledger'].reduce((current,id)=>collectEvidence(current,id),state);
  const right = solveInvestigationPuzzle(prepared, 'puzzle-contradiction', 'both-arrived');
  assert.equal(right.correct, true);
  assert.ok(right.explanation.includes('no arrival record'));
});
test('unknown clue and puzzle ids cannot mutate investigation state', () => {
  const state = createInitialInvestigationState();
  assert.equal(inspectEvidence(state, 'not-a-clue'), state);
  assert.equal(collectEvidence(state, 'not-a-clue'), state);
  assert.equal(solveInvestigationPuzzle(state, 'not-a-puzzle', 'x').correct, false);
});

test('physical clue props are scoped to the authored campaign buildings and districts', () => {
  const londonSealOffice = LONDON_CHUNK.buildings.find((building) => building.id === 'osm-way-139806330');
  const londonArchiveOffice = LONDON_CHUNK.buildings.find((building) => building.id === 'osm-way-256497249');
  const londonCafe = LONDON_CHUNK.buildings.find((building) => building.id === 'osm-way-1457455332');
  const edinburghBookshop = EDINBURGH_CHUNK.buildings.find((building) => building.id === 'osm-way-42402002');
  const edinburghHotel = EDINBURGH_CHUNK.buildings.find((building) => building.id === 'osm-way-616305960');
  assert.ok(londonSealOffice && londonArchiveOffice && londonCafe && edinburghBookshop && edinburghHotel);

  const ids = (building: typeof londonSealOffice, chunkId: string) =>
    generateInteriorLayout(building!, chunkId).props.map((prop) => prop.investigationClueId).filter(Boolean);
  assert.ok(ids(londonSealOffice, LONDON_CHUNK.chunkId).includes('clue-double-seal'));
  assert.ok(ids(londonArchiveOffice, LONDON_CHUNK.chunkId).includes('clue-glass-catalogue'));
  assert.ok(ids(londonArchiveOffice, LONDON_CHUNK.chunkId).includes('clue-cabinet-dust-line'));
  assert.ok(ids(londonCafe, LONDON_CHUNK.chunkId).includes('clue-witness-note'));
  assert.ok(ids(londonCafe, LONDON_CHUNK.chunkId).includes('clue-courier-slip'));
  assert.ok(ids(edinburghBookshop, EDINBURGH_CHUNK.chunkId).includes('clue-northern-annotation'));
  assert.ok(ids(edinburghHotel, EDINBURGH_CHUNK.chunkId).includes('clue-guest-ledger'));

  assert.equal(ids(londonSealOffice, EDINBURGH_CHUNK.chunkId).length, 0);
  assert.equal(ids(edinburghHotel, LONDON_CHUNK.chunkId).length, 0);
});

test('nearest-clue interaction resolver selects a nearby evidence prop and rejects distant positions', () => {
  const cafe = LONDON_CHUNK.buildings.find((building) => building.id === 'osm-way-1457455332');
  assert.ok(cafe);
  const layout = generateInteriorLayout(cafe, LONDON_CHUNK.chunkId);
  const target = layout.props.find((prop) => prop.investigationClueId === 'clue-courier-slip');
  assert.ok(target);
  assert.equal(findNearbyInvestigationClue(layout, target.x, target.z)?.id, target.id);
  assert.equal(findNearbyInvestigationClue(layout, 1000, 1000), null);
});

test('evidence release follows the active campaign chapter', () => {
  const clue = EVIDENCE_CATALOGUE.find((item) => item.id === 'clue-double-seal');
  assert.ok(clue);
  assert.equal(isEvidenceAvailable(clue, INITIAL_MISSIONS), false);
  const active = INITIAL_MISSIONS.map((mission) =>
    mission.id === clue.missionId ? { ...mission, status: 'active' as const } : mission
  );
  assert.equal(isEvidenceAvailable(clue, active), true);
});
