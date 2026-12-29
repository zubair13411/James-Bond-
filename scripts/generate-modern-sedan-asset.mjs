import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = path.join(root, 'public', 'models', 'project-atlas-modern-sedan.glb');
const size = 128;
const materials = [
  { name: 'Deep obsidian metallic paint', base: [23, 29, 35], kind: 'paint', rough: 0.24, metal: 0.72 },
  { name: 'Smoked laminated automotive glass', base: [24, 39, 49], kind: 'glass', rough: 0.13, metal: 0.28 },
  { name: 'Satin aluminium trim', base: [155, 164, 169], kind: 'metal', rough: 0.27, metal: 0.86 },
  { name: 'Performance tyre rubber', base: [20, 21, 22], kind: 'rubber', rough: 0.91, metal: 0.01 },
  { name: 'Graphite leather upholstery', base: [37, 39, 41], kind: 'leather', rough: 0.83, metal: 0.01 },
  { name: 'LED headlamp lens', base: [190, 210, 221], kind: 'lamp', rough: 0.2, metal: 0.08 },
  { name: 'Ruby rear lamp lens', base: [125, 18, 23], kind: 'tail', rough: 0.2, metal: 0.12 },
];
const geometry = materials.map(() => ({ p: [], n: [], uv: [], i: [] }));

function crc32(data) {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const name = Buffer.from(type);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(Buffer.concat([name, data])));
  return Buffer.concat([length, name, data, checksum]);
}
function encodePng(pixels) {
  const stride = size * 4 + 1;
  const raw = Buffer.alloc(stride * size);
  for (let y = 0; y < size; y++) {
    const row = y * stride;
    raw[row] = 0;
    Buffer.from(pixels.buffer, pixels.byteOffset + y * size * 4, size * 4).copy(raw, row + 1);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  header[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(raw, { level: 8 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}
function hash(x, y, seed) {
  let value = Math.imul(x + seed * 17, 374761393) + Math.imul(y + seed * 31, 668265263);
  value = Math.imul(value ^ (value >>> 13), 1274126177);
  return ((value ^ (value >>> 16)) >>> 0) / 4294967295;
}
function createTextureSet(material, seed) {
  const albedo = new Uint8Array(size * size * 4);
  const metalRough = new Uint8Array(size * size * 4);
  const heights = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const index = y * size + x;
      const offset = index * 4;
      const noise = (hash(x, y, seed) - 0.5) * 7;
      const grain = material.kind === 'rubber'
        ? Math.sin(y * 0.34 + Math.sin(x * 0.08) * 1.8) * 8
        : material.kind === 'leather'
          ? Math.sin(x * 0.34) * 1.8 + Math.sin(y * 0.31) * 1.8
          : material.kind === 'metal'
            ? Math.sin((x + y) * 0.14) * 4
            : noise;
      for (let channel = 0; channel < 3; channel++) {
        albedo[offset + channel] = Math.max(0, Math.min(255,
          Math.round(material.base[channel] + grain * (channel === 0 ? 1 : channel === 1 ? 0.97 : 0.93))));
      }
      albedo[offset + 3] = 255;
      metalRough[offset] = 255;
      metalRough[offset + 1] = Math.round(material.rough * 255);
      metalRough[offset + 2] = Math.round(material.metal * 255);
      metalRough[offset + 3] = 255;
      heights[index] = 0.5 + (grain + noise) / 180;
    }
  }
  const normal = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const left = heights[y * size + (x + size - 1) % size];
      const right = heights[y * size + (x + 1) % size];
      const up = heights[((y + size - 1) % size) * size + x];
      const down = heights[((y + 1) % size) * size + x];
      const nx = -(right - left) * 3.2;
      const ny = -(down - up) * 3.2;
      const inverseLength = 1 / Math.hypot(nx, ny, 1);
      const offset = (y * size + x) * 4;
      normal[offset] = Math.round((nx * inverseLength * 0.5 + 0.5) * 255);
      normal[offset + 1] = Math.round((ny * inverseLength * 0.5 + 0.5) * 255);
      normal[offset + 2] = Math.round((inverseLength * 0.5 + 0.5) * 255);
      normal[offset + 3] = 255;
    }
  }
  return { albedo: encodePng(albedo), normal: encodePng(normal), metalRough: encodePng(metalRough) };
}
function addFace(materialIndex, vertices, normal, uvScale = 1) {
  const group = geometry[materialIndex];
  const base = group.p.length / 3;
  const length = Math.hypot(normal[0], normal[1], normal[2]) || 1;
  const unit = normal.map((value) => value / length);
  const axes = Math.abs(unit[1]) > 0.7 ? [0, 2] : Math.abs(unit[0]) > 0.7 ? [2, 1] : [0, 1];
  const min = axes.map((axis) => Math.min(...vertices.map((vertex) => vertex[axis])));
  const max = axes.map((axis) => Math.max(...vertices.map((vertex) => vertex[axis])));
  for (const vertex of vertices) {
    group.p.push(vertex[0], vertex[1], vertex[2]);
    group.n.push(unit[0], unit[1], unit[2]);
    group.uv.push(
      (vertex[axes[0]] - min[0]) / Math.max(0.001, max[0] - min[0]) * uvScale,
      (vertex[axes[1]] - min[1]) / Math.max(0.001, max[1] - min[1]) * uvScale
    );
  }
  for (let index = 1; index < vertices.length - 1; index++) group.i.push(base, base + index, base + index + 1);
}
function addBox(material, cx, cy, cz, sx, sy, sz) {
  const x0 = cx - sx / 2, x1 = cx + sx / 2;
  const y0 = cy - sy / 2, y1 = cy + sy / 2;
  const z0 = cz - sz / 2, z1 = cz + sz / 2;
  addFace(material, [[x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1]], [0,0,1], Math.max(0.4, sx * 0.45));
  addFace(material, [[x1,y0,z0],[x0,y0,z0],[x0,y1,z0],[x1,y1,z0]], [0,0,-1], Math.max(0.4, sx * 0.45));
  addFace(material, [[x1,y0,z1],[x1,y0,z0],[x1,y1,z0],[x1,y1,z1]], [1,0,0], Math.max(0.4, sz * 0.45));
  addFace(material, [[x0,y0,z0],[x0,y0,z1],[x0,y1,z1],[x0,y1,z0]], [-1,0,0], Math.max(0.4, sz * 0.45));
  addFace(material, [[x0,y1,z1],[x1,y1,z1],[x1,y1,z0],[x0,y1,z0]], [0,1,0], Math.max(0.4, sx * 0.45));
  addFace(material, [[x0,y0,z0],[x1,y0,z0],[x1,y0,z1],[x0,y0,z1]], [0,-1,0], Math.max(0.4, sx * 0.45));
}
function addCylinderX(material, cx, cy, cz, radius, depth, segments = 28) {
  const x0 = cx - depth / 2, x1 = cx + depth / 2;
  for (let segment = 0; segment < segments; segment++) {
    const a = segment / segments * Math.PI * 2;
    const b = (segment + 1) / segments * Math.PI * 2;
    const y0 = cy + Math.cos(a) * radius, z0 = cz + Math.sin(a) * radius;
    const y1 = cy + Math.cos(b) * radius, z1 = cz + Math.sin(b) * radius;
    const normal = [0, Math.cos(a) + Math.cos(b), Math.sin(a) + Math.sin(b)];
    addFace(material, [[x0,y0,z0],[x1,y0,z0],[x1,y1,z1],[x0,y1,z1]], normal);
  }
  const left = [];
  const right = [];
  for (let segment = 0; segment < segments; segment++) {
    const angle = segment / segments * Math.PI * 2;
    const y = cy + Math.cos(angle) * radius;
    const z = cz + Math.sin(angle) * radius;
    left.push([x0, y, z]);
    right.push([x1, y, z]);
  }
  addFace(material, left.reverse(), [-1,0,0]);
  addFace(material, right, [1,0,0]);
}
function addWheel(side, z) {
  addCylinderX(3, side * 0.94, 0.43, z, 0.37, 0.25, 36);
  addCylinderX(2, side * 1.075, 0.43, z, 0.235, 0.03, 32);
  addCylinderX(2, side * 1.094, 0.43, z, 0.08, 0.035, 20);
  // Five visible spokes and a machined outer lip on both wheel faces.
  for (const faceSide of [-1, 1]) {
    const x = side * 1.094;
    for (let spoke = 0; spoke < 5; spoke++) {
      const angle = spoke / 5 * Math.PI * 2;
      const bar = { x: x + faceSide * 0.012, y: 0.43, z };
      const length = 0.18;
      const endY = bar.y + Math.cos(angle) * length;
      const endZ = bar.z + Math.sin(angle) * length;
      const midY = (bar.y + endY) / 2;
      const midZ = (bar.z + endZ) / 2;
      const dx = endY - bar.y, dz = endZ - bar.z;
      addBox(2, bar.x, midY, midZ, 0.025, 0.035, length);
      // Cross spokes are kept as clear geometry; wheel rotation is not required for parked LODs.
      if (Math.abs(dx) < 0.0001 || Math.abs(dz) < 0.0001) continue;
    }
  }
  addCylinderX(4, side * 0.87, 0.43, z, 0.28, 0.06, 32);
}
function addTaperedCabin() {
  const left = -0.66, right = 0.66;
  const frontBottom = 0.82, rearBottom = -1.47;
  const frontTop = 0.36, rearTop = -1.14;
  addFace(0, [[left,0.98,frontBottom],[right,0.98,frontBottom],[right,1.38,rearTop],[left,1.38,rearTop]], [0,0,1], 1.2);
  addFace(0, [[left,1.38,rearTop],[right,1.38,rearTop],[right,1.57,-0.72],[left,1.57,-0.72]], [0,1,0], 1.2);
  addFace(0, [[left,1.57,-0.72],[right,1.57,-0.72],[right,1.57,-0.52],[left,1.57,-0.52]], [0,1,0], 1.2);
  addFace(0, [[left,1.57,-0.52],[right,1.57,-0.52],[right,1.28,frontTop],[left,1.28,frontTop]], [0,0,1], 1.2);
  addFace(0, [[left,0.98,frontBottom],[left,1.28,frontTop],[left,1.57,-0.52],[left,1.38,rearTop]], [-1,0,0], 1.4);
  addFace(0, [[right,0.98,frontBottom],[right,1.38,rearTop],[right,1.57,-0.52],[right,1.28,frontTop]], [1,0,0], 1.4);
  // Front windscreen and rear screen; both are inset within the painted frame.
  addFace(1, [[-0.59,1.30,0.35],[0.59,1.30,0.35],[0.59,1.02,0.82],[-0.59,1.02,0.82]], [0,0.86,0.5], 1);
  addFace(1, [[-0.59,1.39,-1.15],[0.59,1.39,-1.15],[0.59,1.54,-0.73],[-0.59,1.54,-0.73]], [0,0.33,-0.94], 1);
  for (const side of [-1, 1]) {
    const x = side * 0.675;
    addFace(1, [[x,1.34,0.27],[x,1.54,-0.51],[x,1.34,-0.57],[x,1.04,0.76]], [side,0,0], 1);
    addFace(1, [[x,1.54,-0.51],[x,1.36,-1.11],[x,1.06,-1.38],[x,1.34,-0.57]], [side,0,0], 1);
    // Bright aluminium window surrounds and a fine B-pillar.
    addBox(2, x, 1.31, -0.6, 0.025, 0.55, 0.035);
    addBox(2, x, 1.37, -0.49, 0.035, 0.028, 1.08);
  }
}
const BODY = 0, GLASS = 1, CHROME = 2, TYRE = 3, LEATHER = 4, HEADLAMP = 5, TAILLAMP = 6;

// Lower monocoque, sculpted upper beltline, bonnet and rear deck.
addBox(BODY, 0, 0.66, -0.02, 1.88, 0.46, 4.36);
addBox(BODY, 0, 0.90, 1.28, 1.78, 0.27, 1.45);
addBox(BODY, 0, 0.88, -1.48, 1.76, 0.24, 1.12);
addBox(BODY, 0, 0.56, 0.02, 1.94, 0.15, 3.82);
addTaperedCabin();
addBox(BODY, 0, 1.59, -0.08, 1.28, 0.095, 1.22); // panoramic roof panel
addBox(BODY, 0, 0.63, 2.12, 1.99, 0.17, 0.18); // front bumper
addBox(BODY, 0, 0.63, -2.18, 1.98, 0.17, 0.18); // rear bumper
addBox(CHROME, 0, 0.62, 2.225, 0.92, 0.22, 0.045); // grille surround
addBox(3, 0, 0.62, 2.25, 0.74, 0.105, 0.03); // dark grille insert
for (const y of [0.59,0.65,0.71]) addBox(CHROME, 0, y, 2.27, 0.72, 0.012, 0.016);
addBox(BODY, 0, 0.84, 2.19, 1.18, 0.19, 0.035); // front splitter
addBox(HEADLAMP, 0, 0.91, 2.03, 1.35, 0.13, 0.055);
addBox(TAILLAMP, 0, 0.91, -2.055, 1.28, 0.105, 0.045);
addBox(CHROME, 0, 0.49, -2.255, 1.15, 0.035, 0.024); // rear diffuser trim
addBox(BODY, 0, 1.09, -2.07, 1.5, 0.12, 0.15); // subtle boot lip
for (const side of [-1,1]) {
  addBox(BODY, side * 0.915, 0.62, 0.02, 0.11, 0.25, 3.62); // sculpted side sill
  addBox(CHROME, side * 0.972, 0.57, 0.02, 0.018, 0.035, 3.35);
  addBox(BODY, side * 0.98, 0.95, 0.18, 0.16, 0.21, 0.36); // front haunch
  addBox(BODY, side * 0.98, 0.95, -1.38, 0.16, 0.21, 0.36); // rear haunch
  addBox(CHROME, side * 1.06, 1.14, 0.52, 0.18, 0.13, 0.34); // mirror body
  addBox(GLASS, side * 1.07, 1.15, 0.53, 0.12, 0.07, 0.23);
  addBox(CHROME, side * 0.97, 0.88, 1.63, 0.02, 0.055, 0.52); // front side marker
  addBox(TAILLAMP, side * 0.97, 0.88, -1.88, 0.025, 0.09, 0.52);
  // Fine wheel-arch lips and four multi-piece alloy wheels.
  for (const z of [-1.43,1.42]) {
    for (let segment = 0; segment < 20; segment++) {
      const angle = Math.PI * (segment / 19);
      const y = 0.43 + Math.cos(angle) * 0.405;
      const wheelZ = z + Math.sin(angle) * 0.405;
      addBox(CHROME, side * 0.985, y, wheelZ, 0.025, 0.045, 0.045);
    }
  }
  for (const z of [-1.43, 1.42]) addWheel(side, z);
  // Door cut-lines and flush handles.
  addBox(CHROME, side * 0.958, 0.98, -0.45, 0.018, 0.018, 0.3);
}

// Interior glimpses through the glass: dash, centre console, seats, headrests and wheel.
addBox(LEATHER, 0, 0.93, -0.18, 1.08, 0.12, 1.55);
addBox(LEATHER, 0, 1.05, 0.58, 1.13, 0.19, 0.18);
for (const side of [-1,1]) {
  addBox(LEATHER, side * 0.32, 0.86, 0.08, 0.48, 0.22, 0.56);
  addBox(LEATHER, side * 0.32, 1.16, -0.08, 0.47, 0.45, 0.18);
  addBox(LEATHER, side * 0.32, 1.39, -0.11, 0.34, 0.18, 0.12);
  addBox(LEATHER, side * 0.32, 0.86, -0.72, 0.45, 0.2, 0.55);
  addBox(LEATHER, side * 0.32, 1.13, -0.85, 0.44, 0.37, 0.16);
}
addBox(CHROME, 0, 1.05, 0.31, 0.08, 0.28, 0.42);
addBox(CHROME, 0, 1.14, 0.1, 0.16, 0.045, 0.28);
addCylinderX(CHROME, 0, 1.22, 0.84, 0.22, 0.035, 24);

// Pack geometry into a self-contained glTF 2.0 binary with embedded PBR textures.
function toBufferView(buffer, target) {
  const padding = (4 - (binaryLength % 4)) % 4;
  if (padding) {
    binaryParts.push(Buffer.alloc(padding));
    binaryLength += padding;
  }
  const index = bufferViews.length;
  bufferViews.push({ buffer: 0, byteOffset: binaryLength, byteLength: buffer.length, ...(target ? { target } : {}) });
  binaryParts.push(buffer);
  binaryLength += buffer.length;
  return index;
}
const binaryParts = [];
const bufferViews = [];
const accessors = [];
let binaryLength = 0;
function makeAccessor(array, componentType, type, count, target, addBounds = false) {
  const view = toBufferView(Buffer.from(array.buffer, array.byteOffset, array.byteLength), target);
  const accessor = { bufferView: view, componentType, type, count };
  if (addBounds) {
    const lanes = type === 'VEC3' ? 3 : type === 'VEC2' ? 2 : 1;
    const minimum = Array(lanes).fill(Infinity);
    const maximum = Array(lanes).fill(-Infinity);
    for (let i = 0; i < array.length; i += lanes) {
      for (let lane = 0; lane < lanes; lane++) {
        minimum[lane] = Math.min(minimum[lane], array[i + lane]);
        maximum[lane] = Math.max(maximum[lane], array[i + lane]);
      }
    }
    accessor.min = minimum;
    accessor.max = maximum;
  }
  accessors.push(accessor);
  return accessors.length - 1;
}
const images = [];
const textures = [];
const gltfMaterials = [];
for (let index = 0; index < materials.length; index++) {
  const material = materials[index];
  const maps = createTextureSet(material, 71 + index * 19);
  const addTexture = (bytes, suffix) => {
    const view = toBufferView(bytes);
    const imageIndex = images.length;
    images.push({ bufferView: view, mimeType: 'image/png', name: material.name + ' ' + suffix });
    const textureIndex = textures.length;
    textures.push({ sampler: 0, source: imageIndex, name: material.name + ' ' + suffix });
    return textureIndex;
  };
  const baseColor = addTexture(maps.albedo, 'albedo');
  const normal = addTexture(maps.normal, 'normal');
  const metallicRoughness = addTexture(maps.metalRough, 'metallic-roughness');
  gltfMaterials.push({
    name: material.name,
    pbrMetallicRoughness: {
      baseColorTexture: { index: baseColor },
      metallicRoughnessTexture: { index: metallicRoughness },
      metallicFactor: material.metal,
      roughnessFactor: material.rough,
    },
    normalTexture: { index: normal, scale: 0.78 },
    doubleSided: true,
    ...(index === HEADLAMP ? { emissiveFactor: [0.22, 0.28, 0.34] } : {}),
    ...(index === TAILLAMP ? { emissiveFactor: [0.4, 0.015, 0.02] } : {}),
  });
}
const meshes = [];
for (let index = 0; index < geometry.length; index++) {
  const part = geometry[index];
  if (part.i.length === 0) continue;
  const positions = new Float32Array(part.p);
  const normals = new Float32Array(part.n);
  const uvs = new Float32Array(part.uv);
  const indices = new Uint32Array(part.i);
  const positionAccessor = makeAccessor(positions, 5126, 'VEC3', positions.length / 3, 34962, true);
  const normalAccessor = makeAccessor(normals, 5126, 'VEC3', normals.length / 3, 34962);
  const uvAccessor = makeAccessor(uvs, 5126, 'VEC2', uvs.length / 2, 34962);
  const indexAccessor = makeAccessor(indices, 5125, 'SCALAR', indices.length, 34963);
  meshes.push({
    name: materials[index].name,
    primitives: [{
      attributes: { POSITION: positionAccessor, NORMAL: normalAccessor, TEXCOORD_0: uvAccessor },
      indices: indexAccessor,
      material: index,
      mode: 4,
    }],
  });
}
const binary = Buffer.concat(binaryParts);
const sceneChildren = meshes.map((_, index) => index + 1);
const gltf = {
  asset: { version: '2.0', generator: 'Project Atlas Original Modern Sedan Asset Generator' },
  scene: 0,
  scenes: [{ name: 'Project Atlas Modern Executive Sedan', nodes: [0] }],
  nodes: [
    { name: 'Project Atlas Modern Executive Sedan', children: sceneChildren, extras: {
      category: 'traffic-vehicle',
      origin: 'original-project-procedural-asset',
      dimensionsMeters: [2.14, 1.68, 4.52],
      forwardAxis: '+Z',
    }},
    ...meshes.map((mesh, index) => ({ name: mesh.name, mesh: index })),
  ],
  meshes,
  materials: gltfMaterials,
  textures,
  images,
  samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }],
  accessors,
  bufferViews,
  buffers: [{ byteLength: binary.length }],
};
const json = Buffer.from(JSON.stringify(gltf));
const jsonPadding = (4 - (json.length % 4)) % 4;
const binaryPadding = (4 - (binary.length % 4)) % 4;
const jsonChunk = Buffer.concat([json, Buffer.alloc(jsonPadding, 0x20)]);
const binaryChunk = Buffer.concat([binary, Buffer.alloc(binaryPadding)]);
const totalLength = 12 + 8 + jsonChunk.length + 8 + binaryChunk.length;
const header = Buffer.alloc(12);
header.writeUInt32LE(0x46546c67, 0);
header.writeUInt32LE(2, 4);
header.writeUInt32LE(totalLength, 8);
const jsonHeader = Buffer.alloc(8);
jsonHeader.writeUInt32LE(jsonChunk.length, 0);
jsonHeader.writeUInt32LE(0x4e4f534a, 4);
const binaryHeader = Buffer.alloc(8);
binaryHeader.writeUInt32LE(binaryChunk.length, 0);
binaryHeader.writeUInt32LE(0x004e4942, 4);
fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, Buffer.concat([header, jsonHeader, jsonChunk, binaryHeader, binaryChunk]));
console.log('Generated ' + output + ' (' + fs.statSync(output).size + ' bytes, ' + meshes.length + ' PBR mesh groups).');
