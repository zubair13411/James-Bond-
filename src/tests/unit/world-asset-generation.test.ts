import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { DEFAULT_ASSET_MANIFEST } from '../../game/assets/assetPipeline';


type GeneratedGlb = {
  asset: { version: string };
  meshes: Array<{ primitives: Array<{ attributes: Record<string, unknown> }> }>;
  materials: Array<{
    pbrMetallicRoughness?: {
      baseColorTexture?: unknown;
      metallicRoughnessTexture?: unknown;
      baseColorFactor?: number[];
    };
    normalTexture?: unknown;
    emissiveFactor?: number[];
  }>;
  images: Array<{ bufferView: number; mimeType: string }>;
  nodes: Array<{ children: number[]; extras?: Record<string, unknown> }>;
  buffers?: Array<{ byteLength: number }>;
  binaryChunkByteLength?: number;
  accessors: Array<{ type: string; max?: number[]; min?: number[] }>;
};

function readGeneratedGlbJson(file: string): GeneratedGlb {
  const bytes = readFileSync(file);
  assert.equal(bytes.readUInt32LE(0), 0x46546c67);
  assert.equal(bytes.readUInt32LE(4), 2);
  assert.equal(bytes.readUInt32LE(8), bytes.length);
  const jsonLength = bytes.readUInt32LE(12);
  assert.equal(bytes.readUInt32LE(16), 0x4e4f534a);
  const binaryHeaderOffset = 20 + jsonLength;
  const binaryChunkByteLength = bytes.readUInt32LE(binaryHeaderOffset);
  const gltf = JSON.parse(bytes.subarray(20, binaryHeaderOffset).toString('utf8').trim()) as GeneratedGlb;
  gltf.binaryChunkByteLength = binaryChunkByteLength;
  return gltf;
}

test('original London hotel asset is a valid self-contained GLB 2.0 with PBR materials', () => {
  const file = path.resolve(process.cwd(), 'public/models/london-luxury-hotel.glb');
  assert.equal(existsSync(file), true, 'pretest should generate the London hotel GLB');
  const bytes = readFileSync(file);
  assert.ok(bytes.length > 100_000, 'hotel asset should contain geometry and embedded textures');
  assert.equal(bytes.readUInt32LE(0), 0x46546c67, 'GLB magic');
  assert.equal(bytes.readUInt32LE(4), 2, 'GLB version');
  assert.equal(bytes.readUInt32LE(8), bytes.length, 'GLB declared length');

  const gltf = readGeneratedGlbJson(file);
  assert.equal(gltf.asset.version, '2.0');
  assert.ok(gltf.meshes.length >= 4);
  assert.ok(gltf.materials.length >= 4);
  assert.ok(gltf.nodes[0].children.length === gltf.meshes.length);
  assert.ok(gltf.images.length >= gltf.materials.length * 3);
  assert.ok(gltf.images.every((image) => Number.isInteger(image.bufferView) && image.mimeType === 'image/png'));
  assert.ok(gltf.materials.every((material) =>
    material.pbrMetallicRoughness?.baseColorTexture &&
    material.pbrMetallicRoughness?.metallicRoughnessTexture &&
    material.normalTexture
  ));
  assert.ok(gltf.meshes.every((mesh: { primitives: Array<{ attributes: Record<string, unknown> }> }) => mesh.primitives.length > 0 && mesh.primitives[0].attributes.POSITION !== undefined));
  assert.ok(gltf.buffers?.[0]?.byteLength !== undefined && gltf.buffers[0].byteLength <= (gltf.binaryChunkByteLength ?? 0));
});


test('original London hotel bedroom set is a valid self-contained GLB with multiple furniture materials', () => {
  const file = path.resolve(process.cwd(), 'public/models/london-hotel-bedroom-set.glb');
  assert.equal(existsSync(file), true, 'pretest should generate the bedroom set GLB');
  const bytes = readFileSync(file);
  assert.ok(bytes.length > 100_000);
  assert.equal(bytes.readUInt32LE(0), 0x46546c67);
  assert.equal(bytes.readUInt32LE(4), 2);
  assert.equal(bytes.readUInt32LE(8), bytes.length);
  const gltf = readGeneratedGlbJson(file);
  assert.equal(gltf.asset.version, '2.0');
  assert.ok(gltf.meshes.length >= 4);
  assert.ok(gltf.materials.length >= 4);
  assert.equal(gltf.nodes[0].children.length, gltf.meshes.length);
  assert.ok(gltf.images.length >= gltf.materials.length * 3);
  assert.ok(gltf.images.length >= gltf.materials.length * 3);
  assert.ok(gltf.materials.every((material) =>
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

test('London retail storefront GLB is generated locally with glazed display bays and frontage details', () => {
  const file = path.resolve(process.cwd(), 'public/models/london-retail-storefront.glb');
  assert.equal(existsSync(file), true, 'pretest should generate the London retail storefront GLB');
  const bytes = readFileSync(file);
  assert.ok(bytes.length > 50_000);
  const gltf = readGeneratedGlbJson(file);
  assert.equal(gltf.asset.version, '2.0');
  assert.ok(gltf.meshes.length >= 4);
  assert.ok(gltf.materials.length >= 5);
  assert.ok(gltf.images.length >= gltf.materials.length * 3);
  const positions = gltf.accessors.filter((accessor) => accessor.type === 'VEC3');
  const maxX = Math.max(...positions.map((accessor) => accessor.max?.[0] ?? 0));
  const maxY = Math.max(...positions.map((accessor) => accessor.max?.[1] ?? 0));
  assert.ok(maxX > 6);
  assert.ok(maxY > 7.0);
});

test('Modern London office GLB is generated locally with curtain-wall facade and roof plant', () => {
  const file = path.resolve(process.cwd(), 'public/models/london-modern-office.glb');
  assert.equal(existsSync(file), true, 'pretest should generate the modern office GLB');
  const bytes = readFileSync(file);
  assert.ok(bytes.length > 100_000);
  const gltf = readGeneratedGlbJson(file);
  assert.equal(gltf.asset.version, '2.0');
  assert.ok(gltf.meshes.length >= 4);
  assert.ok(gltf.materials.length >= 5);
  assert.ok(gltf.images.length >= gltf.materials.length * 3);
  const maxY = Math.max(...gltf.accessors.filter((accessor) => accessor.type === 'VEC3').map((accessor) => accessor.max?.[1] ?? 0));
  assert.ok(maxY > 37, 'office crown and rooftop plant should retain their full height');
});

test('Victorian London townhouse GLB is generated locally with brick facade and mansard roof detail', () => {
  const file = path.resolve(process.cwd(), 'public/models/london-victorian-townhouse.glb');
  assert.equal(existsSync(file), true, 'pretest should generate the Victorian townhouse GLB');
  const bytes = readFileSync(file);
  assert.ok(bytes.length > 100_000);
  const gltf = readGeneratedGlbJson(file);
  assert.equal(gltf.asset.version, '2.0');
  assert.ok(gltf.meshes.length >= 4);
  assert.ok(gltf.materials.length >= 5);
  assert.ok(gltf.images.length >= gltf.materials.length * 3);
  const maxY = Math.max(...gltf.accessors.filter((accessor) => accessor.type === 'VEC3').map((accessor) => accessor.max?.[1] ?? 0));
  assert.ok(maxY > 19.5, 'townhouse should retain its multi-storey height and roof detail');
});

test('Thames passenger boat GLB is generated locally with a complete PBR cabin and hull', () => {
  const file = path.resolve(process.cwd(), 'public/models/london-thames-passenger-boat.glb');
  assert.equal(existsSync(file), true, 'pretest should generate the Thames passenger boat GLB');
  const bytes = readFileSync(file);
  assert.ok(bytes.length > 50_000);
  const gltf = readGeneratedGlbJson(file);
  assert.equal(gltf.asset.version, '2.0');
  assert.ok(gltf.meshes.length >= 4);
  assert.ok(gltf.materials.length >= 5);
  assert.ok(gltf.images.length >= gltf.materials.length * 3);
  const positions = gltf.accessors.filter((accessor) => accessor.type === 'VEC3');
  const maxZ = Math.max(...positions.map((accessor) => accessor.max?.[2] ?? 0));
  const minZ = Math.min(...positions.map((accessor) => accessor.min?.[2] ?? 0));
  assert.ok(maxZ - minZ > 12.5, 'passenger boat should retain its 13m hull length');
});

test('Westminster Abbey GLB is generated locally with twin towers and a long Gothic nave', () => {
  const file = path.resolve(process.cwd(), 'public/models/london-westminster-abbey.glb');
  assert.equal(existsSync(file), true, 'pretest should generate the Westminster Abbey GLB');
  const bytes = readFileSync(file);
  assert.ok(bytes.length > 100_000);
  const gltf = readGeneratedGlbJson(file);
  assert.equal(gltf.asset.version, '2.0');
  assert.ok(gltf.meshes.length >= 4);
  assert.ok(gltf.materials.length >= 5);
  assert.ok(gltf.images.length >= gltf.materials.length * 3);
  const positions = gltf.accessors.filter((accessor) => accessor.type === 'VEC3');
  const maxX = Math.max(...positions.map((accessor) => accessor.max?.[0] ?? 0));
  const minX = Math.min(...positions.map((accessor) => accessor.min?.[0] ?? 0));
  const maxY = Math.max(...positions.map((accessor) => accessor.max?.[1] ?? 0));
  assert.ok(maxX - minX > 100, 'Abbey nave should retain its full longitudinal length');
  assert.ok(maxY > 59, 'Abbey twin towers should retain their spire height');
});

test('National Gallery GLB is generated locally with a neoclassical colonnade and pediment', () => {
  const file = path.resolve(process.cwd(), 'public/models/london-national-gallery.glb');
  assert.equal(existsSync(file), true, 'pretest should generate the National Gallery GLB');
  const bytes = readFileSync(file);
  assert.ok(bytes.length > 100_000);
  const gltf = readGeneratedGlbJson(file);
  assert.equal(gltf.asset.version, '2.0');
  assert.ok(gltf.meshes.length >= 4);
  assert.ok(gltf.materials.length >= 5);
  assert.ok(gltf.images.length >= gltf.materials.length * 3);
  const maxY = Math.max(...gltf.accessors.filter((accessor) => accessor.type === 'VEC3').map((accessor) => accessor.max?.[1] ?? 0));
  assert.ok(maxY > 31, 'front pediment and roof pavilion details should retain full height');
});

test('Palace of Westminster GLB is generated locally with a long PBR Gothic Revival facade', () => {
  const file = path.resolve(process.cwd(), 'public/models/london-palace-of-westminster.glb');
  assert.equal(existsSync(file), true, 'pretest should generate the Palace of Westminster GLB');
  const bytes = readFileSync(file);
  assert.ok(bytes.length > 100_000);
  const gltf = readGeneratedGlbJson(file);
  assert.equal(gltf.asset.version, '2.0');
  assert.ok(gltf.meshes.length >= 4);
  assert.ok(gltf.materials.length >= 5);
  assert.ok(gltf.images.length >= gltf.materials.length * 3);
  const positions = gltf.accessors.filter((accessor) => accessor.type === 'VEC3');
  const maxX = Math.max(...positions.map((accessor) => accessor.max?.[0] ?? 0));
  const minX = Math.min(...positions.map((accessor) => accessor.min?.[0] ?? 0));
  const maxY = Math.max(...positions.map((accessor) => accessor.max?.[1] ?? 0));
  assert.ok(maxX - minX > 240, 'palace facade should retain approximately 246m frontage');
  assert.ok(maxY > 57, 'roof towers and turrets should retain their skyline height');
});

test('Buckingham Palace GLB is generated locally with a long limestone facade and PBR windows', () => {
  const file = path.resolve(process.cwd(), 'public/models/london-buckingham-palace.glb');
  assert.equal(existsSync(file), true, 'pretest should generate the Buckingham Palace GLB');
  const bytes = readFileSync(file);
  assert.ok(bytes.length > 100_000);
  const gltf = readGeneratedGlbJson(file);
  assert.equal(gltf.asset.version, '2.0');
  assert.ok(gltf.meshes.length >= 4);
  assert.ok(gltf.materials.length >= 5);
  assert.ok(gltf.images.length >= gltf.materials.length * 3);
  const positions = gltf.accessors.filter((accessor) => accessor.type === 'VEC3');
  const maxX = Math.max(...positions.map((accessor) => accessor.max?.[0] ?? 0));
  const minX = Math.min(...positions.map((accessor) => accessor.min?.[0] ?? 0));
  assert.ok(maxX - minX > 130, 'palace facade should be approximately 132m wide');
  const maxY = Math.max(...positions.map((accessor) => accessor.max?.[1] ?? 0));
  assert.ok(maxY > 38, 'palace rooftop should retain its parapet/finial height');
});

test('Vauxhall headquarters GLB is generated locally with stepped glass facade tiers', () => {
  const file = path.resolve(process.cwd(), 'public/models/london-vauxhall-sis-headquarters.glb');
  assert.equal(existsSync(file), true, 'pretest should generate the Vauxhall headquarters GLB');
  const bytes = readFileSync(file);
  assert.ok(bytes.length > 100_000);
  const gltf = readGeneratedGlbJson(file);
  assert.equal(gltf.asset.version, '2.0');
  assert.ok(gltf.meshes.length >= 4);
  assert.ok(gltf.materials.length >= 5);
  assert.ok(gltf.images.length >= gltf.materials.length * 3);
  const maxY = Math.max(...gltf.accessors.filter((accessor) => accessor.type === 'VEC3').map((accessor) => accessor.max?.[1] ?? 0));
  assert.ok(maxY > 52, 'SIS-inspired building should retain its five stepped tiers');
});

test('London Eye wheel GLB is generated locally with a full 32-capsule radial assembly', () => {
  const file = path.resolve(process.cwd(), 'public/models/london-eye-wheel.glb');
  assert.equal(existsSync(file), true, 'pretest should generate the London Eye wheel GLB');
  const bytes = readFileSync(file);
  assert.ok(bytes.length > 100_000);
  const gltf = readGeneratedGlbJson(file);
  assert.equal(gltf.asset.version, '2.0');
  assert.ok(gltf.meshes.length >= 4);
  assert.ok(gltf.materials.length >= 5);
  assert.equal(gltf.nodes[0].children.length, gltf.meshes.length);
  assert.ok(gltf.images.length >= gltf.materials.length * 3);
  const positionAccessors = gltf.accessors.filter((accessor) => accessor.type === 'VEC3');
  const minX = Math.min(...positionAccessors.map((accessor) => accessor.min?.[0] ?? 0));
  const maxX = Math.max(...positionAccessors.map((accessor) => accessor.max?.[0] ?? 0));
  const minY = Math.min(...positionAccessors.map((accessor) => accessor.min?.[1] ?? 0));
  const maxY = Math.max(...positionAccessors.map((accessor) => accessor.max?.[1] ?? 0));
  assert.ok(maxX - minX >= 115, 'wheel should retain full 116m diameter');
  assert.ok(maxY - minY >= 115, 'wheel should retain full 116m diameter');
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


test('Project Atlas modern traffic sedan is a valid self-contained PBR GLB with a complete road-car silhouette', () => {
  const file = path.resolve(process.cwd(), 'public/models/project-atlas-modern-sedan.glb');
  assert.equal(existsSync(file), true, 'pretest should generate the original traffic sedan GLB');
  const bytes = readFileSync(file);
  assert.ok(bytes.length > 60_000, 'vehicle asset should contain geometry and embedded PBR maps');
  const gltf = readGeneratedGlbJson(file);
  assert.equal(gltf.asset.version, '2.0');
  assert.ok(gltf.meshes.length >= 6);
  assert.ok(gltf.materials.length >= 7);
  assert.equal(gltf.nodes[0].children.length, gltf.meshes.length);
  assert.ok(gltf.images.length >= gltf.materials.length * 3);
  assert.ok(gltf.materials.every((material) =>
    material.pbrMetallicRoughness?.baseColorTexture &&
    material.pbrMetallicRoughness?.metallicRoughnessTexture &&
    material.normalTexture
  ));
  const positionAccessors = gltf.accessors.filter((accessor) => accessor.type === 'VEC3');
  const minX = Math.min(...positionAccessors.map((accessor) => accessor.min?.[0] ?? 0));
  const maxX = Math.max(...positionAccessors.map((accessor) => accessor.max?.[0] ?? 0));
  const minY = Math.min(...positionAccessors.map((accessor) => accessor.min?.[1] ?? 0));
  const maxY = Math.max(...positionAccessors.map((accessor) => accessor.max?.[1] ?? 0));
  const minZ = Math.min(...positionAccessors.map((accessor) => accessor.min?.[2] ?? 0));
  const maxZ = Math.max(...positionAccessors.map((accessor) => accessor.max?.[2] ?? 0));
  assert.ok(maxX - minX > 2.05 && maxX - minX < 2.4, 'vehicle should preserve a roughly 2.2m width');
  assert.ok(maxY - minY > 1.45 && maxY - minY < 1.8, 'vehicle should preserve a low executive-car roofline');
  assert.ok(maxZ - minZ > 4.4 && maxZ - minZ < 4.7, 'vehicle should preserve its 4.5m road-car length');
});

test('runtime GLB manifest URLs are same-origin or intentionally procedural', () => {
  const external = DEFAULT_ASSET_MANIFEST.filter((asset) =>
    typeof asset.url === 'string' && !asset.url.startsWith('/')
  );
  assert.deepEqual(external.map((asset) => asset.id), [],
    'runtime GLB loads must not depend on third-party CDN CORS or availability');
});

test('London luxury hotel lobby GLB contains self-contained PBR reception, lounge and chandelier assemblies', () => {
  const file = path.resolve(process.cwd(), 'public/models/london-hotel-lobby-set.glb');
  assert.equal(existsSync(file), true, 'pretest should generate the original hotel lobby GLB');
  const bytes = readFileSync(file);
  assert.ok(bytes.length > 70_000, 'lobby asset should include substantial geometry and embedded material maps');
  const gltf = readGeneratedGlbJson(file);
  assert.equal(gltf.asset.version, '2.0');
  assert.ok(gltf.meshes.length >= 7);
  assert.ok(gltf.materials.length >= 7);
  assert.equal(gltf.nodes[0].children.length, gltf.meshes.length);
  assert.ok(gltf.images.length >= gltf.materials.length * 3);
  assert.ok(gltf.materials.every((material) =>
    material.pbrMetallicRoughness?.baseColorTexture &&
    material.pbrMetallicRoughness?.metallicRoughnessTexture &&
    material.normalTexture
  ));
  const positions = gltf.accessors.filter((accessor) => accessor.type === 'VEC3');
  const minX = Math.min(...positions.map((accessor) => accessor.min?.[0] ?? 0));
  const maxX = Math.max(...positions.map((accessor) => accessor.max?.[0] ?? 0));
  const maxY = Math.max(...positions.map((accessor) => accessor.max?.[1] ?? 0));
  const minZ = Math.min(...positions.map((accessor) => accessor.min?.[2] ?? 0));
  const maxZ = Math.max(...positions.map((accessor) => accessor.max?.[2] ?? 0));
  assert.ok(maxX - minX >= 8.0 && maxX - minX <= 8.3, 'lobby set should preserve its 8.1m footprint');
  assert.ok(maxY >= 3.3, 'lobby chandelier should preserve the tall public-room silhouette');
  assert.ok(maxZ - minZ >= 4.7, 'lobby set should preserve its reception and seating depth');
});

test('London restaurant dining GLB contains a PBR table-and-chair set with embedded material maps', () => {
  const file = path.resolve(process.cwd(), 'public/models/london-restaurant-dining-set.glb');
  assert.equal(existsSync(file), true, 'pretest should generate the original restaurant dining GLB');
  const bytes = readFileSync(file);
  assert.ok(bytes.length > 70_000, 'dining asset should include furniture geometry and embedded PBR maps');
  const gltf = readGeneratedGlbJson(file);
  assert.equal(gltf.asset.version, '2.0');
  assert.ok(gltf.meshes.length >= 7);
  assert.ok(gltf.materials.length >= 7);
  assert.equal(gltf.nodes[0].children.length, gltf.meshes.length);
  assert.ok(gltf.images.length >= gltf.materials.length * 3);
  assert.ok(gltf.materials.every((material) =>
    material.pbrMetallicRoughness?.baseColorTexture &&
    material.pbrMetallicRoughness?.metallicRoughnessTexture &&
    material.normalTexture
  ));
  const positions = gltf.accessors.filter((accessor) => accessor.type === 'VEC3');
  const minX = Math.min(...positions.map((accessor) => accessor.min?.[0] ?? 0));
  const maxX = Math.max(...positions.map((accessor) => accessor.max?.[0] ?? 0));
  const minY = Math.min(...positions.map((accessor) => accessor.min?.[1] ?? 0));
  const maxY = Math.max(...positions.map((accessor) => accessor.max?.[1] ?? 0));
  const minZ = Math.min(...positions.map((accessor) => accessor.min?.[2] ?? 0));
  const maxZ = Math.max(...positions.map((accessor) => accessor.max?.[2] ?? 0));
  assert.ok(maxX - minX >= 7.2 && maxX - minX <= 7.5, 'dining set should preserve its approximately 7.4m room-scale span');
  assert.ok(maxY - minY >= 2.7 && maxY - minY <= 3.1, 'pendants should fit within a standard restaurant ceiling');
  assert.ok(maxZ - minZ >= 4.5 && maxZ - minZ <= 7.5, `dining set should preserve a room-scale table and banquette layout (measured ${(maxZ - minZ).toFixed(3)}m)`);
});

test('London Underground concourse GLB includes PBR service desks, seating, route map and safety markings', () => {
  const file = path.resolve(process.cwd(), 'public/models/london-underground-concourse-set.glb');
  assert.equal(existsSync(file), true, 'pretest should generate the original underground concourse GLB');
  const bytes = readFileSync(file);
  assert.ok(bytes.length > 70_000, 'station asset should include fixture geometry and embedded PBR material maps');
  const gltf = readGeneratedGlbJson(file);
  assert.equal(gltf.asset.version, '2.0');
  assert.ok(gltf.meshes.length >= 7);
  assert.ok(gltf.materials.length >= 7);
  assert.equal(gltf.nodes[0].children.length, gltf.meshes.length);
  assert.ok(gltf.images.length >= gltf.materials.length * 3);
  assert.ok(gltf.materials.every((material) =>
    material.pbrMetallicRoughness?.baseColorTexture &&
    material.pbrMetallicRoughness?.metallicRoughnessTexture &&
    material.normalTexture
  ));
  const positions = gltf.accessors.filter((accessor) => accessor.type === 'VEC3');
  const minX = Math.min(...positions.map((accessor) => accessor.min?.[0] ?? 0));
  const maxX = Math.max(...positions.map((accessor) => accessor.max?.[0] ?? 0));
  const minY = Math.min(...positions.map((accessor) => accessor.min?.[1] ?? 0));
  const maxY = Math.max(...positions.map((accessor) => accessor.max?.[1] ?? 0));
  const minZ = Math.min(...positions.map((accessor) => accessor.min?.[2] ?? 0));
  const maxZ = Math.max(...positions.map((accessor) => accessor.max?.[2] ?? 0));
  assert.ok(maxX - minX >= 9.8 && maxX - minX <= 10.1, 'station set should preserve its approximately 10m footprint');
  assert.ok(maxY - minY >= 3.2 && maxY - minY <= 3.4, 'station light poles should fit the designed concourse ceiling height');
  assert.ok(maxZ - minZ >= 7.3 && maxZ - minZ <= 7.5, 'station set should preserve its circulation and information-wall depth');
});

test('London safehouse control-wall GLB includes embedded PBR display, evidence-board and cabinet materials', () => {
  const file = path.resolve(process.cwd(), 'public/models/london-safehouse-control-wall.glb');
  assert.equal(existsSync(file), true, 'pretest should generate the original safehouse control-wall GLB');
  const bytes = readFileSync(file);
  assert.ok(bytes.length > 70_000, 'safehouse asset should include layered fixtures and embedded PBR maps');
  const gltf = readGeneratedGlbJson(file);
  assert.equal(gltf.asset.version, '2.0');
  assert.ok(gltf.meshes.length >= 7);
  assert.ok(gltf.materials.length >= 7);
  assert.equal(gltf.nodes[0].children.length, gltf.meshes.length);
  assert.ok(gltf.images.length >= gltf.materials.length * 3);
  assert.ok(gltf.materials.every((material) =>
    material.pbrMetallicRoughness?.baseColorTexture &&
    material.pbrMetallicRoughness?.metallicRoughnessTexture &&
    material.normalTexture
  ));
  const positions = gltf.accessors.filter((accessor) => accessor.type === 'VEC3');
  const minX = Math.min(...positions.map((accessor) => accessor.min?.[0] ?? 0));
  const maxX = Math.max(...positions.map((accessor) => accessor.max?.[0] ?? 0));
  const minY = Math.min(...positions.map((accessor) => accessor.min?.[1] ?? 0));
  const maxY = Math.max(...positions.map((accessor) => accessor.max?.[1] ?? 0));
  const minZ = Math.min(...positions.map((accessor) => accessor.min?.[2] ?? 0));
  const maxZ = Math.max(...positions.map((accessor) => accessor.max?.[2] ?? 0));
  assert.ok(maxX - minX >= 8.4 && maxX - minX <= 8.6, 'safehouse wall should preserve its 8.5m span');
  assert.ok(maxY - minY >= 3.0 && maxY - minY <= 3.35, `safehouse wall should fit a 3.6m operations-room ceiling (measured ${(maxY - minY).toFixed(3)}m)`);
  assert.ok(maxZ - minZ >= 0.85 && maxZ - minZ <= 1.0, 'safehouse wall should remain a shallow wall-mounted assembly');
});

test('London executive office interior GLB contains embedded PBR boardroom, workstation and reception geometry', () => {
  const file = path.resolve(process.cwd(), 'public/models/london-modern-office-interior.glb');
  assert.equal(existsSync(file), true, 'pretest should generate the original office interior GLB');
  const bytes = readFileSync(file);
  assert.ok(bytes.length > 70_000, 'office asset should include furniture geometry and embedded PBR material maps');
  const gltf = readGeneratedGlbJson(file);
  assert.equal(gltf.asset.version, '2.0');
  assert.ok(gltf.meshes.length >= 7);
  assert.ok(gltf.materials.length >= 7);
  assert.equal(gltf.nodes[0].children.length, gltf.meshes.length);
  assert.ok(gltf.images.length >= gltf.materials.length * 3);
  assert.ok(gltf.materials.every((material) =>
    material.pbrMetallicRoughness?.baseColorTexture &&
    material.pbrMetallicRoughness?.metallicRoughnessTexture &&
    material.normalTexture
  ));
  const positions = gltf.accessors.filter((accessor) => accessor.type === 'VEC3');
  const minX = Math.min(...positions.map((accessor) => accessor.min?.[0] ?? 0));
  const maxX = Math.max(...positions.map((accessor) => accessor.max?.[0] ?? 0));
  const maxY = Math.max(...positions.map((accessor) => accessor.max?.[1] ?? 0));
  const minZ = Math.min(...positions.map((accessor) => accessor.min?.[2] ?? 0));
  const maxZ = Math.max(...positions.map((accessor) => accessor.max?.[2] ?? 0));
  assert.ok(maxX - minX >= 7.7 && maxX - minX <= 8.0, 'office furniture should fit within an 8m span');
  assert.ok(maxY >= 3.0 && maxY <= 3.5, 'office lighting should fit a 3.8m room ceiling');
  assert.ok(maxZ - minZ >= 5.0 && maxZ - minZ <= 6.0, 'office set should preserve boardroom and reception depth');
});

test('London private members salon GLB contains PBR marble, velvet, walnut, brass and architectural lighting', () => {
  const file = path.resolve(process.cwd(), 'public/models/london-private-lounge-interior.glb');
  assert.equal(existsSync(file), true, 'pretest should generate the original private lounge interior GLB');
  const bytes = readFileSync(file);
  assert.ok(bytes.length > 70_000, 'salon asset should include architectural and furniture geometry with embedded PBR maps');
  const gltf = readGeneratedGlbJson(file);
  assert.equal(gltf.asset.version, '2.0');
  assert.ok(gltf.meshes.length >= 7);
  assert.ok(gltf.materials.length >= 7);
  assert.equal(gltf.nodes[0].extras?.fictionalDecorOnly, true);
  assert.equal(gltf.nodes[0].extras?.noWageringMechanics, true);
  assert.equal(gltf.nodes[0].children.length, gltf.meshes.length);
  assert.ok(gltf.images.length >= gltf.materials.length * 3);
  assert.ok(gltf.materials.every((material) =>
    material.pbrMetallicRoughness?.baseColorTexture &&
    material.pbrMetallicRoughness?.metallicRoughnessTexture &&
    material.normalTexture
  ));
  const positions = gltf.accessors.filter((accessor) => accessor.type === 'VEC3');
  const minX = Math.min(...positions.map((accessor) => accessor.min?.[0] ?? 0));
  const maxX = Math.max(...positions.map((accessor) => accessor.max?.[0] ?? 0));
  const maxY = Math.max(...positions.map((accessor) => accessor.max?.[1] ?? 0));
  const minZ = Math.min(...positions.map((accessor) => accessor.min?.[2] ?? 0));
  const maxZ = Math.max(...positions.map((accessor) => accessor.max?.[2] ?? 0));
  assert.ok(maxX - minX >= 7.8 && maxX - minX <= 8.2, 'salon set should preserve its 8m architectural span');
  assert.ok(maxY >= 3.3 && maxY <= 3.8, 'salon chandelier should fit below its tall ceiling');
  assert.ok(maxZ - minZ >= 5.5 && maxZ - minZ <= 6.2, 'salon set should preserve its seating and feature-wall depth');
});

test('London double-decker bus GLB contains two passenger decks, cabin geometry and embedded PBR materials', () => {
  const file = path.resolve(process.cwd(), 'public/models/project-atlas-london-double-decker-bus.glb');
  assert.equal(existsSync(file), true, 'pretest should generate the original London bus GLB');
  const bytes = readFileSync(file);
  assert.ok(bytes.length > 90_000, 'bus asset should include two decks, seating, poles, wheels and embedded PBR maps');
  const gltf = readGeneratedGlbJson(file);
  assert.equal(gltf.asset.version, '2.0');
  assert.ok(gltf.meshes.length >= 7);
  assert.ok(gltf.materials.length >= 7);
  assert.equal(gltf.nodes[0].extras?.category, 'london-double-decker-bus');
  assert.equal(gltf.nodes[0].extras?.forwardAxis, '+Z');
  assert.equal(gltf.nodes[0].extras?.twoPassengerDecks, true);
  assert.equal(gltf.nodes[0].children.length, gltf.meshes.length);
  assert.ok(gltf.images.length >= gltf.materials.length * 3);
  assert.ok(gltf.materials.every((material) =>
    material.pbrMetallicRoughness?.baseColorTexture &&
    material.pbrMetallicRoughness?.metallicRoughnessTexture &&
    material.normalTexture
  ));
  const positions = gltf.accessors.filter((accessor) => accessor.type === 'VEC3');
  const minX = Math.min(...positions.map((accessor) => accessor.min?.[0] ?? 0));
  const maxX = Math.max(...positions.map((accessor) => accessor.max?.[0] ?? 0));
  const minY = Math.min(...positions.map((accessor) => accessor.min?.[1] ?? 0));
  const maxY = Math.max(...positions.map((accessor) => accessor.max?.[1] ?? 0));
  const minZ = Math.min(...positions.map((accessor) => accessor.min?.[2] ?? 0));
  const maxZ = Math.max(...positions.map((accessor) => accessor.max?.[2] ?? 0));
  assert.ok(maxX - minX >= 2.6 && maxX - minX <= 2.9, 'bus width should include wheel/hub assemblies');
  assert.ok(maxY - minY >= 3.6 && maxY - minY <= 4.5, `bus geometry should preserve its two-deck silhouette (measured ${(maxY - minY).toFixed(3)}m)`);
  assert.ok(maxZ - minZ >= 11.7 && maxZ - minZ <= 12.0, 'bus geometry should preserve its long double-decker-bus footprint');
});

test('London architectural, bedroom and street-furniture manifest entries are same-origin assets', () => {
  const expected = new Map([
    ['building-realistic-city', '/models/london-luxury-hotel.glb'],
    ['building-victorian-townhouse', '/models/london-victorian-townhouse.glb'],
    ['building-modern-office', '/models/london-modern-office.glb'],
    ['building-retail-storefront', '/models/london-retail-storefront.glb'],
    ['landmark-elizabeth-tower', '/models/london-elizabeth-tower.glb'],
    ['transport-thames-passenger-boat', '/models/london-thames-passenger-boat.glb'],
    ['vehicle-realistic-modern-sedan', '/models/project-atlas-modern-sedan.glb'],
    ['vehicle-london-double-decker', '/models/project-atlas-london-double-decker-bus.glb'],
    ['landmark-buckingham-palace', '/models/london-buckingham-palace.glb'],
    ['landmark-palace-of-westminster', '/models/london-palace-of-westminster.glb'],
    ['landmark-national-gallery', '/models/london-national-gallery.glb'],
    ['landmark-westminster-abbey', '/models/london-westminster-abbey.glb'],
    ['landmark-vauxhall-headquarters', '/models/london-vauxhall-sis-headquarters.glb'],
    ['landmark-london-eye', '/models/london-eye-wheel.glb'],
    ['landmark-tower-bridge', '/models/london-tower-bridge.glb'],
    ['interior-hotel-room', '/models/london-hotel-bedroom-set.glb'],
    ['interior-hotel-lobby', '/models/london-hotel-lobby-set.glb'],
    ['interior-restaurant-dining', '/models/london-restaurant-dining-set.glb'],
    ['interior-underground-station', '/models/london-underground-concourse-set.glb'],
    ['interior-safehouse-control-wall', '/models/london-safehouse-control-wall.glb'],
    ['interior-modern-office', '/models/london-modern-office-interior.glb'],
    ['interior-private-lounge', '/models/london-private-lounge-interior.glb'],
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
