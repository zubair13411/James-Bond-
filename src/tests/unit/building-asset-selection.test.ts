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
    record(101, 8, 0),
    record(102, 25, 0),
    record(103, -3, 0),
    record(104, 42, 0),
    record(105, 12, 0),
    record(106, 60, 0),
  ];

  const selected = selectNearestBuildingVisualRecords(records, 0, 0, 4);
  assert.deepEqual(selected.map((item) => item.osmId), [103, 101, 105, 102]);
});

test('uses stable OSM id ordering for equal-distance building records', () => {
  const records = [record(20, 5, 0), record(10, -5, 0), record(30, 0, 5)];
  const selected = selectNearestBuildingVisualRecords(records, 0, 0, 3);
  assert.deepEqual(selected.map((item) => item.osmId), [10, 20, 30]);
});

test('rejects invalid player coordinates and non-positive limits', () => {
  const records = [record(1, 0, 0)];
  assert.deepEqual(selectNearestBuildingVisualRecords(records, Number.NaN, 0), []);
  assert.deepEqual(selectNearestBuildingVisualRecords(records, 0, Number.POSITIVE_INFINITY), []);
  assert.deepEqual(selectNearestBuildingVisualRecords(records, 0, 0, 0), []);
});

test('filters records with invalid coordinates without disturbing valid candidates', () => {
  const invalid = record(1, Number.NaN, 0);
  const valid = record(2, 3, 4);
  assert.deepEqual(
    selectNearestBuildingVisualRecords([invalid, valid], 0, 0).map((item) => item.osmId),
    [2]
  );
});
