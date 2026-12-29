import test from 'node:test';
import assert from 'node:assert/strict';
import { selectNearestBuildingVisualRecords, type BuildingVisualRecord } from '../../game/world/buildingGenerator';

function record(osmId: number, x: number, z: number): BuildingVisualRecord {
  return {
    osmId,
    category: 'office',
    center: [x, z],
    width: 18,
    depth: 12,
    height: 22,
    yaw: 0,
    sourceObjects: [],
  };
}

test('selects the closest compatible high-detail building records around the player', () => {
  const records = [
    record(100, 180, 0),
    record(101, 125, 0),
    record(102, 92, 0),
    record(103, 80, 0),
    record(104, 160, 0),
    record(105, 112, 0),
    record(106, 60, 0),
  ];

  const selected = selectNearestBuildingVisualRecords(records, 0, 0, 4);
  assert.deepEqual(selected.map((item) => item.osmId), [102, 105, 101, 104]);
});

test('uses stable OSM id ordering for equal-distance building records', () => {
  const records = [record(20, 100, 0), record(10, -100, 0), record(30, 0, 100)];
  const selected = selectNearestBuildingVisualRecords(records, 0, 0, 3);
  assert.deepEqual(selected.map((item) => item.osmId), [10, 20, 30]);
});

test('rejects invalid player coordinates and non-positive limits', () => {
  const records = [record(1, 0, 0)];
  assert.deepEqual(selectNearestBuildingVisualRecords(records, Number.NaN, 0), []);
  assert.deepEqual(selectNearestBuildingVisualRecords(records, 0, Number.POSITIVE_INFINITY), []);
  assert.deepEqual(selectNearestBuildingVisualRecords(records, 0, 0, 0), []);
  assert.deepEqual(selectNearestBuildingVisualRecords(records, 0, 0, 3, Number.NaN), []);
  assert.deepEqual(selectNearestBuildingVisualRecords(records, 0, 0, 3, -1), []);
});

test('filters records with invalid coordinates without disturbing valid candidates', () => {
  const invalid = record(1, Number.NaN, 0);
  const valid = record(2, 3, 4);
  assert.deepEqual(
    selectNearestBuildingVisualRecords([invalid, valid], 0, 0, 6, 0).map((item) => item.osmId),
    [2]
  );
});

test('keeps near-field geometry out of the distant GLB replacement tier', () => {
  const records = [record(1, 40, 0), record(2, 89.9, 0), record(3, 90, 0), record(4, 120, 0)];
  assert.deepEqual(
    selectNearestBuildingVisualRecords(records, 0, 0).map((item) => item.osmId),
    [3, 4]
  );
});

test('reselects the nearest distant building records when the player moves to another part of a chunk', () => {
  const records = [
    record(1, 110, 0),
    record(2, 145, 0),
    record(3, 700, 0),
    record(4, 740, 0),
    record(5, -610, 0),
    record(6, -650, 0),
    record(7, 360, 0),
  ];
  const east = selectNearestBuildingVisualRecords(records, 0, 0, 2, 90);
  const west = selectNearestBuildingVisualRecords(records, 590, 0, 2, 90);
  assert.deepEqual(east.map((item) => item.osmId), [1, 2]);
  assert.deepEqual(west.map((item) => item.osmId), [3, 4]);
  assert.notDeepEqual(east.map((item) => item.osmId), west.map((item) => item.osmId));
});

test('enforces one global six-building LOD budget across independently streamed chunks', () => {
  const chunkNear = [
    record(101, 110, 0), record(102, 120, 0), record(103, 130, 0),
    record(104, 140, 0), record(105, 150, 0), record(106, 160, 0),
  ];
  const chunkFar = [
    record(201, 95, 0), record(202, 100, 0), record(203, 600, 0),
  ];
  const selected = selectNearestBuildingVisualRecords(
    [...chunkNear, ...chunkFar],
    0,
    0,
    6,
    90
  );
  assert.equal(selected.length, 6);
  assert.deepEqual(selected.map((item) => item.osmId), [201, 202, 101, 102, 103, 104]);
});
