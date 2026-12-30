import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  classifyOsmTags,
  parseGeoJsonSeqLine,
  processCanonicalGeoJsonSeq,
} from '../../../scripts/geography/build-gameplay-chunks';

test('polygon features are assigned using the same open-ring centroid as runtime ownership', () => {
  const parsed = parseGeoJsonSeqLine(JSON.stringify({
    properties: { '@id': 101, '@type': 'way', building: 'yes' },
    geometry: {
      type: 'Polygon',
      coordinates: [[
        [-0.1, 51.5],
        [-0.099, 51.5],
        [-0.099, 51.501],
        [-0.1, 51.501],
        [-0.1, 51.5],
      ]],
    },
  }));
  assert.ok(parsed);
  assert.ok(Math.abs(parsed.lon - -0.0995) < 1e-9);
  assert.ok(Math.abs(parsed.lat - 51.5005) < 1e-9);
});

test('runtime conversion emits every populated chunk with a bounded file-handle budget', async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'atlas-runtime-chunks-'));
  try {
    const input = path.join(root, 'england.geojsonseq');
    const output = path.join(root, 'out');
    const feature = (id: number, west: number, south: number) => ({
      properties: { '@id': id, '@type': 'way', building: 'yes', name: `Building ${id}` },
      geometry: {
        type: 'Polygon',
        coordinates: [[
          [west, south],
          [west + 0.001, south],
          [west + 0.001, south + 0.001],
          [west, south + 0.001],
          [west, south],
        ]],
      },
    });
    writeFileSync(input, [
      JSON.stringify(feature(101, -0.1, 51.5)),
      JSON.stringify(feature(202, -2.24, 53.48)),
    ].join('\n') + '\n');

    const report = await processCanonicalGeoJsonSeq({
      regionId: 'england',
      inputPath: input,
      outDir: output,
      datasetVersion: 'test-v1',
      emitRuntimeChunks: true,
      maxChunks: 1,
    });

    const runtimeDir = path.join(output, 'runtime_chunks');
    const files = readdirSync(runtimeDir).filter((name) => name.endsWith('.json'));
    assert.equal(report.counts.chunkCount, 2);
    assert.equal(report.emittedChunkFiles, 2);
    assert.equal(files.length, 2);
    const regionManifest = JSON.parse(readFileSync(path.join(output, 'manifests', 'region_manifest.json'), 'utf8'));
    assert.equal(regionManifest.regionId, 'england');
    assert.equal(regionManifest.coverageComplete, false);
    assert.equal(regionManifest.chunks.length, 2);
    assert.ok(regionManifest.chunks.every((entry: { apiUrl: string; r2Key: string }) =>
      entry.apiUrl.startsWith('/api/world/chunks/test-v1/england/chunks/') &&
      entry.r2Key.startsWith('atlas/world/test-v1/england/chunks/')
    ));
    const chunks = files.map((name) => JSON.parse(readFileSync(path.join(runtimeDir, name), 'utf8')));
    assert.deepEqual(chunks.map((chunk) => chunk.buildings.length).sort(), [1, 1]);
    assert.ok(chunks.every((chunk) => chunk.roads.length === 0));
    assert.equal(readdirSync(output).includes('.runtime-source'), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('road ways crossing cell boundaries are emitted into each intersected runtime chunk', async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'atlas-crossing-road-'));
  try {
    const input = path.join(root, 'roads.geojsonseq');
    const output = path.join(root, 'out');
    writeFileSync(input, JSON.stringify({
      properties: { '@id': 9001, '@type': 'way', highway: 'primary', name: 'Cross-cell Road' },
      geometry: {
        type: 'LineString',
        coordinates: [[-0.005, 51.5], [0.015, 51.5]],
      },
    }) + '\n');

    const report = await processCanonicalGeoJsonSeq({
      regionId: 'england',
      inputPath: input,
      outDir: output,
      datasetVersion: 'test-road-v1',
      emitRuntimeChunks: true,
      maxChunks: 1,
    });

    const runtimeDir = path.join(output, 'runtime_chunks');
    const files = readdirSync(runtimeDir).filter((name) => name.endsWith('.json'));
    assert.equal(report.counts.chunkCount, 3);
    assert.equal(files.length, 3);
    const chunks = files.map((name) => JSON.parse(readFileSync(path.join(runtimeDir, name), 'utf8')));
    assert.ok(chunks.every((chunk) => chunk.roads.length === 1));
    assert.ok(chunks.every((chunk) => chunk.roads[0].osmId === 9001));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('landuse tags are classified as natural world features', () => {
  assert.equal(classifyOsmTags({ landuse: 'grass' }), 'natural');
});

test('runtime conversion retains water-only chunks instead of dropping non-road features', async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'atlas-water-chunk-'));
  try {
    const input = path.join(root, 'water.geojsonseq');
    const output = path.join(root, 'out');
    writeFileSync(input, JSON.stringify({
      properties: { '@id': 7001, '@type': 'way', natural: 'water', name: 'Test Pond' },
      geometry: {
        type: 'Polygon',
        coordinates: [[
          [-0.1, 51.5],
          [-0.099, 51.5],
          [-0.099, 51.501],
          [-0.1, 51.501],
          [-0.1, 51.5],
        ]],
      },
    }) + '\n');

    const report = await processCanonicalGeoJsonSeq({
      regionId: 'england',
      inputPath: input,
      outDir: output,
      datasetVersion: 'test-water-v1',
      emitRuntimeChunks: true,
    });

    const runtimeDir = path.join(output, 'runtime_chunks');
    const files = readdirSync(runtimeDir).filter((name) => name.endsWith('.json'));
    assert.equal(report.emittedChunkFiles, 1);
    assert.equal(files.length, 1);
    const chunk = JSON.parse(readFileSync(path.join(runtimeDir, files[0]), 'utf8'));
    assert.equal(chunk.waterAreas.length, 1);
    assert.equal(chunk.waterAreas[0].name, 'Test Pond');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('multipolygon building parts are emitted to the cells that own each polygon', async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'atlas-multipolygon-'));
  try {
    const input = path.join(root, 'multipolygon.geojsonseq');
    const output = path.join(root, 'out');
    const polygon = (west: number, south: number) => [[
      [west, south],
      [west + 0.001, south],
      [west + 0.001, south + 0.001],
      [west, south + 0.001],
      [west, south],
    ]];
    writeFileSync(input, JSON.stringify({
      properties: { '@id': 8800, '@type': 'relation', building: 'yes', name: 'Split Complex' },
      geometry: {
        type: 'MultiPolygon',
        coordinates: [polygon(-0.1, 51.5), polygon(-2.24, 53.48)],
      },
    }) + '\n');

    const report = await processCanonicalGeoJsonSeq({
      regionId: 'england',
      inputPath: input,
      outDir: output,
      datasetVersion: 'test-multipolygon-v1',
      emitRuntimeChunks: true,
      maxChunks: 1,
    });

    const runtimeDir = path.join(output, 'runtime_chunks');
    const files = readdirSync(runtimeDir).filter((name) => name.endsWith('.json'));
    assert.equal(report.counts.chunkCount, 2);
    assert.equal(files.length, 2);
    const chunks = files.map((name) => JSON.parse(readFileSync(path.join(runtimeDir, name), 'utf8')));
    assert.deepEqual(chunks.map((chunk) => chunk.buildings.length).sort(), [1, 1]);
    assert.ok(chunks.every((chunk) => chunk.buildings[0].osmId === 8800));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
