import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { DEFAULT_ASSET_MANIFEST } from '../../game/assets/assetPipeline';


function readGeneratedGlbJson(file: string): {
  asset: { version: string };
  meshes: Array<{ primitives: Array<{ attributes: Record<string, unknown> }> }>;
  materials: Array<{ pbrMetallicRoughness?: { baseColorFactor?: number[] }; emissiveFactor?: number[] }>;
  nodes: Array<{ children: number[] }>;
  accessors: Array<{ type: string; max?: number[]; min?: number[] }>;
} {
  const bytes = readFileSync(file);
  assert.equal(bytes.readUInt32LE(0), 0x46546c67);
  assert.equal(bytes.readUInt32LE(4), 2);
  assert.equal(bytes.readUInt32LE(8), bytes.length);
  const jsonLength = bytes.readUInt32LE(12);
  assert.equal(bytes.readUInt32LE(16), 0x4e4f534a);
  return JSON.parse(bytes.subarray(20, 20 + jsonLength).toString('utf8').trim());
}

test('original London hotel asset is a valid self-contained GLB 2.0 with PBR materials', () => {
  const file = path.resolve(process.cwd(), 'public/models/london-luxury-hotel.glb');
  assert.equal(existsSync(file), true, 'pretest should generate the London hotel GLB');
  const bytes = readFileSync(file);
  assert.ok(bytes.length > 100_000, 'hotel asset should contain geometry and embedded textures');
  assert.equal(bytes.readUInt32LE(0), 0x46546c67, 'GLB magic');
  assert.equal(bytes.readUInt32LE(4), 2, 'GLB version');
  assert.equal(bytes.readUInt32LE(8), bytes.length, 'GLB declared length');

  let offset = 12;
  const jsonLength = bytes.readUInt32LE(offset);
  assert.equal(bytes.readUInt32LE(offset + 4), 0x4e4f534a, 'JSON chunk type');
  offset += 8;
  const gltf = JSON.parse(bytes.subarray(offset, offset + jsonLength).toString('utf8').trim()) as {
    asset: { version: string };
    meshes: Array<{ primitives: Array<{ attributes: Record<string, unknown> }> }>;
    materials: Array<{
      pbrMetallicRoughness?: { baseColorTexture?: unknown; metallicRoughnessTexture?: unknown };
      normalTexture?: unknown;
    }>;
    images: Array<{ bufferView: number; mimeType: string }>;
    nodes: Array<{ children: number[] }>;
    buffers: Array<{ byteLength: number }>;
  };
  offset += jsonLength;
  const binaryLength = bytes.readUInt32LE(offset);
  assert.equal(bytes.readUInt32LE(offset + 4), 0x004e4942, 'BIN chunk type');
  offset += 8;
  assert.ok(offset + binaryLength <= bytes.length, 'binary chunk must fit in file');

  assert.equal(gltf.asset.version, '2.0');
  assert.ok(gltf.meshes.length >= 4);
  assert.ok(gltf.materials.length >= 4);
  assert.ok(gltf.nodes[0].children.length === gltf.meshes.length);
  assert.ok(gltf.images.length >= gltf.materials.length * 3);
  assert.ok(gltf.images.every((image: { bufferView: number; mimeType: string }) => Number.isInteger(image.bufferView) && image.mimeType === 'image/png'));
  assert.ok(gltf.materials.every((material: { pbrMetallicRoughness?: { baseColorTexture?: unknown; metallicRoughnessTexture?: unknown }; normalTexture?: unknown }) =>
    material.pbrMetallicRoughness?.baseColorTexture &&
    material.pbrMetallicRoughness?.metallicRoughnessTexture &&
    material.normalTexture
  ));
  assert.ok(gltf.meshes.every((mesh: { primitives: Array<{ attributes: Record<string, unknown> }> }) => mesh.primitives.length > 0 && mesh.primitives[0].attributes.POSITION !== undefined));
  assert.ok(gltf.buffers[0].byteLength <= binaryLength);
});


test('original London hotel bedroom set is a valid self-contained GLB with multiple furniture materials', () => {
  const file = path.resolve(process.cwd(), 'public/models/london-hotel-bedroom-set.glb');
  assert.equal(existsSync(file), true, 'pretest should generate the bedroom set GLB');
  const bytes = readFileSync(file);
  assert.ok(bytes.length > 100_000);
  assert.equal(bytes.readUInt32LE(0), 0x46546c67);
  assert.equal(bytes.readUInt32LE(4), 2);
  assert.equal(bytes.readUInt32LE(8), bytes.length);
  let offset = 12;
  const jsonLength = bytes.readUInt32LE(offset);
  assert.equal(bytes.readUInt32LE(offset + 4), 0x4e4f534a);
  offset += 8;
  const gltf = JSON.parse(bytes.subarray(offset, offset + jsonLength).toString('utf8').trim()) as {
    asset: { version: string };
    meshes: Array<{ primitives: Array<{ attributes: Record<string, unknown> }> }>;
    materials: Array<{
      pbrMetallicRoughness?: { baseColorTexture?: unknown; metallicRoughnessTexture?: unknown };
      normalTexture?: unknown;
    }>;
    images: Array<{ bufferView: number; mimeType: string }>;
    nodes: Array<{ children: number[] }>;
  };
  assert.equal(gltf.asset.version, '2.0');
  assert.ok(gltf.meshes.length >= 4);
  assert.ok(gltf.materials.length >= 4);
  assert.equal(gltf.nodes[0].children.length, gltf.meshes.length);
  assert.ok(gltf.images.length >= gltf.materials.length * 3);
  assert.ok(gltf.materials.every((material: { pbrMetallicRoughness?: { baseColorTexture?: unknown; metallicRoughnessTexture?: unknown }; normalTexture?: unknown }) =>
    material.pbrMetallicRoughness?.baseColorTexture &&
    material.pbrMetallicRoughness?.metallicRoughnessTexture &&
    material.normalTexture
  ));
  assert.ok(gltf.materials.some((material: { emissiveFactor?: number[] }) =>
    material.emissiveFactor?.some((value) => value > 0)
  ), 'bedside lamp diffusers should retain emissive PBR material factors');
});

test('Elizabeth Tower landmark GLB is generated locally with detailed PBR material meshes', () => {
  const file = path.resolve(process.cwd(), 'public/models/london-elizabeth-tower.glb');
  assert.equal(existsSync(file), true, 'pretest should generate the Elizabeth Tower landmark GLB');
  const bytes = readFileSync(file);
  assert.ok(bytes.length > 100_000);
  const gltf = readGeneratedGlbJson(file);
  assert.equal(gltf.asset.version, '2.0');
  assert.ok(gltf.meshes.length >= 5);
  assert.ok(gltf.materials.length >= 5);
  assert.equal(gltf.nodes[0].children.length, gltf.meshes.length);
  assert.ok(gltf.images.length >= gltf.materials.length * 3);
  assert.ok(gltf.materials.every((material: { pbrMetallicRoughness?: { baseColorTexture?: unknown; metallicRoughnessTexture?: unknown }; normalTexture?: unknown }) =>
    material.pbrMetallicRoughness?.baseColorTexture &&
    material.pbrMetallicRoughness?.metallicRoughnessTexture &&
    material.normalTexture
  ));
  const maxHeight = Math.max(...gltf.accessors.filter((accessor) => accessor.type === 'VEC3').map((accessor) => accessor.max?.[1] ?? 0));
  assert.ok(maxHeight > 98, 'Elizabeth Tower GLB should retain its roughly 99m architectural height');
});

test('Tower Bridge GLB is generated locally with PBR stone, steel, glass and road meshes', () => {
  const file = path.resolve(process.cwd(), 'public/models/london-tower-bridge.glb');
  assert.equal(existsSync(file), true, 'pretest should generate the Tower Bridge landmark GLB');
  const bytes = readFileSync(file);
  assert.ok(bytes.length > 100_000);
  const gltf = readGeneratedGlbJson(file);
  assert.equal(gltf.asset.version, '2.0');
  assert.ok(gltf.meshes.length >= 4);
  assert.ok(gltf.materials.length >= 5);
  assert.ok(gltf.images.length >= gltf.materials.length * 3);
  const positionAccessors = gltf.accessors.filter((accessor) => accessor.type === 'VEC3');
  const minZ = Math.min(...positionAccessors.map((accessor) => accessor.min?.[2] ?? 0));
  const maxZ = Math.max(...positionAccessors.map((accessor) => accessor.max?.[2] ?? 0));
  assert.ok(maxZ - minZ > 240, 'Tower Bridge GLB should preserve its long horizontal span');
  const maxY = Math.max(...positionAccessors.map((accessor) => accessor.max?.[1] ?? 0));
  assert.ok(maxY > 60, 'Tower Bridge GLB should preserve the towers and pedestrian walkways');
});

test('original London street-lamp and park-bench GLBs are generated locally with distinct PBR meshes', () => {
  const lampFile = path.resolve(process.cwd(), 'public/models/london-victorian-street-lamp.glb');
  const benchFile = path.resolve(process.cwd(), 'public/models/london-park-bench.glb');
  assert.equal(existsSync(lampFile), true);
  assert.equal(existsSync(benchFile), true);

  for (const file of [lampFile, benchFile]) {
    const bytes = readFileSync(file);
    assert.ok(bytes.length > 8_000);
    const gltf = readGeneratedGlbJson(file);
    assert.equal(gltf.asset.version, '2.0');
    assert.ok(gltf.meshes.length >= 3);
    assert.ok(gltf.materials.length >= 4);
    assert.equal(gltf.nodes[0].children.length, gltf.meshes.length);
    assert.ok(gltf.meshes.every((mesh) =>
      mesh.primitives.length > 0 && mesh.primitives[0].attributes.POSITION !== undefined
    ));
  }
});


test('London architectural, bedroom and street-furniture manifest entries are same-origin assets', () => {
  const expected = new Map([
    ['building-realistic-city', '/models/london-luxury-hotel.glb'],
    ['landmark-elizabeth-tower', '/models/london-elizabeth-tower.glb'],
    ['landmark-tower-bridge', '/models/london-tower-bridge.glb'],
    ['interior-hotel-room', '/models/london-hotel-bedroom-set.glb'],
    ['street-victorian-lamp', '/models/london-victorian-street-lamp.glb'],
    ['street-park-bench', '/models/london-park-bench.glb'],
  ]);
  for (const [id, url] of expected) {
    const entry = DEFAULT_ASSET_MANIFEST.find((asset) => asset.id === id);
    assert.ok(entry, `manifest entry ${id} should exist`);
    assert.equal(entry.url, url);
    assert.equal(entry.provenance.license, 'PROPRIETARY-ORIGINAL');
    assert.equal(entry.provenance.verifiedOriginal, true);
  }
});
