import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialInvestigationState, inspectEvidence, collectEvidence, connectEvidence, solveInvestigationPuzzle } from '../../game/investigation';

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
  const prepared = ['clue-courier-slip','clue-glass-catalogue','clue-double-seal'].reduce((current,id)=>collectEvidence(current,id),state);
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
