import * as THREE from 'three';
import { computeWetnessMaterialParams } from './graphicsConfig';

export interface FacadePbrSet {
  albedo: THREE.CanvasTexture;
  normal: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
  emissive: THREE.CanvasTexture;
}

export interface WorldMaterialLibrary {
  // Architectural walls
  portlandStone: THREE.MeshStandardMaterial;
  bathStone: THREE.MeshStandardMaterial;
  victorianBrick: THREE.MeshStandardMaterial;
  edinburghSandstone: THREE.MeshStandardMaterial;
  stuccoPlaster: THREE.MeshStandardMaterial;
  modernGlass: THREE.MeshStandardMaterial;
  commercialStorefront: THREE.MeshStandardMaterial;
  plinthStone: THREE.MeshStandardMaterial;
  corniceTrim: THREE.MeshStandardMaterial;
  awningCanvasDark: THREE.MeshStandardMaterial;
  awningCanvasBurgundy: THREE.MeshStandardMaterial;
  // Roofs
  roofSlate: THREE.MeshStandardMaterial;
  roofZinc: THREE.MeshStandardMaterial;
  roofTerracotta: THREE.MeshStandardMaterial;
  roofHvacMetal: THREE.MeshStandardMaterial;
  // Streets & terrain
  asphalt: THREE.MeshPhysicalMaterial;
  pavement: THREE.MeshPhysicalMaterial;
  kerbConcrete: THREE.MeshStandardMaterial;
  roadMarking: THREE.MeshStandardMaterial;
  railSteel: THREE.MeshStandardMaterial;
  grass: THREE.MeshStandardMaterial;
  soil: THREE.MeshStandardMaterial;
  rock: THREE.MeshStandardMaterial;
  concrete: THREE.MeshStandardMaterial;
  wood: THREE.MeshStandardMaterial;
  fabric: THREE.MeshPhysicalMaterial;
  water: THREE.MeshPhysicalMaterial;
  // Vegetation & street furniture
  bark: THREE.MeshStandardMaterial;
  foliageDark: THREE.MeshStandardMaterial;
  foliageMid: THREE.MeshStandardMaterial;
  ironMetal: THREE.MeshStandardMaterial;
  brassAccent: THREE.MeshStandardMaterial;
  lampGlass: THREE.MeshStandardMaterial;
  doorGlow: THREE.MeshStandardMaterial;
  windowGlassDark: THREE.MeshStandardMaterial;
  // Helper textures
  contactShadow: THREE.CanvasTexture;
  waterNormal: THREE.DataTexture;
  // Dynamic environment hooks
  applyAtmosphereState: (params: {
    wetness: number;
    windowEmissiveIntensity: number;
    lampEmissiveIntensity: number;
  }) => void;
  updateWater: (elapsedSec: number) => void;
  setAnisotropy: (value: number) => void;
  dispose: () => void;
}

function makeCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createNormalTextureFromHeight(
  height: Float32Array,
  size: number,
  strength: number,
  repeatX = 1,
  repeatY = 1
): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const idx = (x: number, y: number) => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return wy * size + wx;
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const hL = height[idx(x - 1, y)];
      const hR = height[idx(x + 1, y)];
      const hD = height[idx(x, y - 1)];
      const hU = height[idx(x, y + 1)];
      const dx = (hL - hR) * strength;
      const dy = (hD - hU) * strength;
      const invLen = 1 / Math.hypot(dx, dy, 1);
      const o = (y * size + x) * 4;
      data[o] = Math.round(((dx * invLen) * 0.5 + 0.5) * 255);
      data[o + 1] = Math.round(((dy * invLen) * 0.5 + 0.5) * 255);
      data[o + 2] = Math.round((invLen * 0.5 + 0.5) * 255);
      data[o + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function finalizeColorTexture(
  canvas: HTMLCanvasElement,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  return tex;
}

function finalizeLinearTexture(
  canvas: HTMLCanvasElement,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  return tex;
}

function buildFacadeSet(options: {
  size: number;
  baseRgb: [number, number, number];
  mortarRgb: [number, number, number];
  trimRgb: [number, number, number];
  brickMode?: boolean;
  curtainWall?: boolean;
  cols: number;
  rows: number;
  seed: number;
  anisotropy: number;
}): { albedo: THREE.CanvasTexture; normal: THREE.DataTexture; roughness: THREE.CanvasTexture; emissive: THREE.CanvasTexture } {
  const { size, baseRgb, mortarRgb, trimRgb, brickMode, curtainWall, cols, rows, seed, anisotropy } = options;
  const rand = mulberry32(seed);
  const [albedoC, aCtx] = makeCanvas(size);
  const [roughC, rCtx] = makeCanvas(size);
  const [emisC, eCtx] = makeCanvas(size);
  const height = new Float32Array(size * size);

  const fillHeight = (x0: number, y0: number, w: number, h: number, val: number) => {
    const ix0 = Math.max(0, Math.floor(x0));
    const iy0 = Math.max(0, Math.floor(y0));
    const ix1 = Math.min(size, Math.ceil(x0 + w));
    const iy1 = Math.min(size, Math.ceil(y0 + h));
    for (let y = iy0; y < iy1; y++) {
      const row = y * size;
      for (let x = ix0; x < ix1; x++) {
        height[row + x] = val;
      }
    }
  };

  // Base fill
  aCtx.fillStyle = `rgb(${baseRgb[0]},${baseRgb[1]},${baseRgb[2]})`;
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = curtainWall ? '#404040' : '#d2d2d2';
  rCtx.fillRect(0, 0, size, size);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, size, size);
  height.fill(0.55);

  if (curtainWall) {
    // Architectural steel/glass spandrel panels
    const cellW = size / cols;
    const cellH = size / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const px = c * cellW;
        const py = r * cellH;
        const tone = Math.round((rand() - 0.5) * 14);
        const lit = rand() > 0.62;
        const coolSky = 34 + tone;
        aCtx.fillStyle = lit ? '#8e7e5c' : `rgb(${22 + Math.max(0, tone)},${coolSky + 8},${coolSky + 24})`;
        aCtx.fillRect(px + 3, py + 4, cellW - 6, cellH * 0.72);
        // Subtle diagonal sky reflection gradient inside glass
        if (!lit) {
          const g = aCtx.createLinearGradient(px, py, px + cellW, py + cellH * 0.72);
          g.addColorStop(0, 'rgba(180,210,235,0.20)');
          g.addColorStop(0.5, 'rgba(20,32,44,0.0)');
          g.addColorStop(1, 'rgba(255,255,255,0.08)');
          aCtx.fillStyle = g;
          aCtx.fillRect(px + 3, py + 4, cellW - 6, cellH * 0.72);
        }
        rCtx.fillStyle = '#222222';
        rCtx.fillRect(px + 3, py + 4, cellW - 6, cellH * 0.72);
        fillHeight(px + 3, py + 4, cellW - 6, cellH * 0.72, 0.35);

        if (lit) {
          const warmth = rand() > 0.4 ? '#f2c879' : '#d7e3f4';
          eCtx.fillStyle = warmth;
          eCtx.fillRect(px + 4, py + 5, cellW - 8, cellH * 0.7);
          // Interior horizontal venetian blinds line
          eCtx.fillStyle = 'rgba(0,0,0,0.22)';
          eCtx.fillRect(px + 4, py + 5, cellW - 8, cellH * 0.14);
        }

        // Aluminum mullion & spandrel band
        aCtx.fillStyle = `rgb(${trimRgb[0]},${trimRgb[1]},${trimRgb[2]})`;
        aCtx.fillRect(px, py + cellH * 0.76, cellW, cellH * 0.24);
        aCtx.fillRect(px, py, 3, cellH);
        rCtx.fillStyle = '#707070';
        rCtx.fillRect(px, py + cellH * 0.76, cellW, cellH * 0.24);
        fillHeight(px, py + cellH * 0.76, cellW, cellH * 0.24, 0.72);
        fillHeight(px, py, 3, cellH, 0.8);
      }
    }
  } else {
    // Stone courses or Victorian brickwork
    const courseH = brickMode ? Math.max(6, size / 40) : Math.max(12, size / 20);
    const blockW = brickMode ? Math.max(14, size / 18) : Math.max(24, size / 10);
    for (let y = 0; y < size; y += courseH) {
      const rowIdx = Math.round(y / courseH);
      const offset = (rowIdx % 2) * (blockW * 0.5);
      for (let x = -offset; x < size; x += blockW) {
        const delta = Math.round((rand() - 0.5) * (brickMode ? 26 : 16));
        const r = Math.min(255, Math.max(0, baseRgb[0] + delta));
        const g = Math.min(255, Math.max(0, baseRgb[1] + Math.round(delta * 0.85)));
        const b = Math.min(255, Math.max(0, baseRgb[2] + Math.round(delta * 0.75)));
        aCtx.fillStyle = `rgb(${r},${g},${b})`;
        aCtx.fillRect(x + 1, y + 1, blockW - 2, courseH - 2);
        const rTone = 195 + Math.round((rand() - 0.5) * 32);
        rCtx.fillStyle = `rgb(${rTone},${rTone},${rTone})`;
        rCtx.fillRect(x + 1, y + 1, blockW - 2, courseH - 2);
        fillHeight(x + 1, y + 1, blockW - 2, courseH - 2, 0.58 + (rand() - 0.5) * 0.14);
      }
      // Mortar joint
      aCtx.fillStyle = `rgb(${mortarRgb[0]},${mortarRgb[1]},${mortarRgb[2]})`;
      aCtx.fillRect(0, y, size, 1);
      fillHeight(0, y, size, 1, 0.34);
    }

    // Subtle rain-wash vertical grime streaks under cornices
    const cellW = size / cols;
    const cellH = size / rows;
    for (let r = 0; r < rows; r++) {
      // Stringcourse band
      aCtx.fillStyle = `rgb(${trimRgb[0]},${trimRgb[1]},${trimRgb[2]})`;
      aCtx.fillRect(0, r * cellH, size, Math.max(4, size * 0.016));
      fillHeight(0, r * cellH, size, Math.max(4, size * 0.016), 0.88);
      aCtx.fillStyle = 'rgba(0,0,0,0.18)';
      aCtx.fillRect(0, r * cellH + Math.max(4, size * 0.016), size, 3);

      for (let c = 0; c < cols; c++) {
        const wx = c * cellW + cellW * 0.21;
        const wy = r * cellH + cellH * 0.22;
        const ww = cellW * 0.58;
        const wh = cellH * 0.58;

        // Carved stone architrave frame + keystone
        aCtx.fillStyle = `rgb(${trimRgb[0]},${trimRgb[1]},${trimRgb[2]})`;
        aCtx.fillRect(wx - 4, wy - 4, ww + 8, wh + 8);
        fillHeight(wx - 4, wy - 4, ww + 8, wh + 8, 0.82);

        // Recessed shadow surround
        aCtx.fillStyle = 'rgba(10,12,16,0.55)';
        aCtx.fillRect(wx - 1, wy - 1, ww + 2, wh + 2);
        fillHeight(wx - 1, wy - 1, ww + 2, wh + 2, 0.2);

        // Sash glass
        const lit = rand() > 0.62;
        const warmGlow = rand() > 0.35;
        if (lit) {
          aCtx.fillStyle = warmGlow ? '#8b734a' : '#737f8c';
          eCtx.fillStyle = warmGlow ? '#f5ca7a' : '#dce6f5';
          eCtx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
          // Curtain shadow suggestion
          eCtx.fillStyle = 'rgba(0,0,0,0.28)';
          eCtx.fillRect(wx + 2, wy + 2, (ww - 4) * 0.22, wh - 4);
          eCtx.fillRect(wx + 2 + (ww - 4) * 0.78, wy + 2, (ww - 4) * 0.22, wh - 4);
        } else {
          const g = aCtx.createLinearGradient(wx, wy, wx, wy + wh);
          g.addColorStop(0, '#1f2b38');
          g.addColorStop(0.55, '#131b24');
          g.addColorStop(1, '#26313e');
          aCtx.fillStyle = g;
        }
        aCtx.fillRect(wx + 1, wy + 1, ww - 2, wh - 2);
        rCtx.fillStyle = '#1e1e1e';
        rCtx.fillRect(wx + 1, wy + 1, ww - 2, wh - 2);
        fillHeight(wx + 1, wy + 1, ww - 2, wh - 2, 0.14);

        // Crisp sash mullions
        aCtx.fillStyle = '#e2ddd2';
        aCtx.fillRect(wx + ww * 0.48, wy, Math.max(2, size * 0.006), wh);
        aCtx.fillRect(wx, wy + wh * 0.46, ww, Math.max(2, size * 0.006));
        eCtx.fillStyle = '#000000';
        eCtx.fillRect(wx + ww * 0.48, wy, Math.max(2, size * 0.006), wh);
        eCtx.fillRect(wx, wy + wh * 0.46, ww, Math.max(2, size * 0.006));

        // Projecting sill
        aCtx.fillStyle = `rgb(${Math.min(255, trimRgb[0] + 10)},${Math.min(255, trimRgb[1] + 10)},${Math.min(255, trimRgb[2] + 8)})`;
        aCtx.fillRect(wx - 5, wy + wh + 2, ww + 10, 5);
        aCtx.fillStyle = 'rgba(0,0,0,0.34)';
        aCtx.fillRect(wx - 5, wy + wh + 7, ww + 10, 3);
        fillHeight(wx - 5, wy + wh + 2, ww + 10, 5, 0.94);
      }
    }
  }

  return {
    albedo: finalizeColorTexture(albedoC, anisotropy),
    normal: createNormalTextureFromHeight(height, size, 4.2),
    roughness: finalizeLinearTexture(roughC, anisotropy),
    emissive: finalizeColorTexture(emisC, anisotropy),
  };
}

function buildStorefrontSet(size: number, anisotropy: number) {
  const [albedoC, aCtx] = makeCanvas(size);
  const [roughC, rCtx] = makeCanvas(size);
  const [emisC, eCtx] = makeCanvas(size);
  const height = new Float32Array(size * size);
  height.fill(0.75);

  aCtx.fillStyle = '#25282e';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#787878';
  rCtx.fillRect(0, 0, size, size);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, size, size);

  // Upper signage fascia
  aCtx.fillStyle = '#1b1d22';
  aCtx.fillRect(0, 0, size, size * 0.22);
  aCtx.fillStyle = '#c6a667';
  aCtx.fillRect(0, size * 0.2, size, 4);

  // 3 wide bay display windows
  const bays = 3;
  const bayW = size / bays;
  for (let b = 0; b < bays; b++) {
    const x = b * bayW + 10;
    const y = size * 0.28;
    const w = bayW - 20;
    const h = size * 0.56;
    const g = aCtx.createLinearGradient(x, y, x, y + h);
    g.addColorStop(0, '#1e252e');
    g.addColorStop(0.55, '#594732');
    g.addColorStop(1, '#2a241d');
    aCtx.fillStyle = g;
    aCtx.fillRect(x, y, w, h);
    rCtx.fillStyle = '#1a1a1a';
    rCtx.fillRect(x, y, w, h);
    eCtx.fillStyle = b === 1 ? '#ffd796' : '#d6b479';
    eCtx.fillRect(x + 3, y + 3, w - 6, h - 6);
    for (let ry = Math.floor(y); ry < Math.min(size, Math.ceil(y + h)); ry++) {
      for (let rx = Math.floor(x); rx < Math.min(size, Math.ceil(x + w)); rx++) {
        height[ry * size + rx] = 0.22;
      }
    }
    // Kickplate stone base
    aCtx.fillStyle = '#383634';
    aCtx.fillRect(b * bayW, size * 0.85, bayW, size * 0.15);
    aCtx.fillStyle = '#4f5155';
    aCtx.fillRect(b * bayW, size * 0.22, 6, size * 0.65);
  }

  return {
    albedo: finalizeColorTexture(albedoC, anisotropy),
    normal: createNormalTextureFromHeight(height, size, 3.8),
    roughness: finalizeLinearTexture(roughC, anisotropy),
    emissive: finalizeColorTexture(emisC, anisotropy),
  };
}

function buildAsphaltSet(size: number, anisotropy: number) {
  const rand = mulberry32(901);
  const [albedoC, aCtx] = makeCanvas(size);
  const [roughC, rCtx] = makeCanvas(size);
  const height = new Float32Array(size * size);

  const img = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const x = i % size;
    const y = (i / size) | 0;
    const grain = (rand() - 0.5) * 8;
    // Organic longitudinal tire-wear & subtle aggregate variation (no regular polka-dot grid)
    const u = (x / size) * Math.PI * 2;
    const v = (y / size) * Math.PI * 2;
    const tireTrack = Math.sin(u * 2.0) * 3.5 + Math.cos(u * 4.0 + 0.6) * 1.5;
    const patch =
      Math.sin(u * 1.0 + v * 1.0) * 0.45 +
      Math.cos(u * 2.0 - v * 3.0) * 0.35 +
      Math.sin(u * 5.0 + v * 2.0) * 0.2;
    const base = Math.max(16, Math.min(44, Math.round(28 + grain + tireTrack + patch * 3.0)));
    const p = i * 4;
    img.data[p] = base;
    img.data[p + 1] = base + 1;
    img.data[p + 2] = base + 3;
    img.data[p + 3] = 255;

    // Smoothly varying aggregate roughness (185..242)
    const rv = Math.max(168, Math.min(244, Math.round(218 + patch * 20 + grain)));
    rImg.data[p] = rv;
    rImg.data[p + 1] = rv;
    rImg.data[p + 2] = rv;
    rImg.data[p + 3] = 255;

    height[i] = 0.5 + grain / 110 + patch * 0.03;
  }
  aCtx.putImageData(img, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Procedural road wear: fractured hairline cracks, old gum marks and
  // asphalt-repair seams are baked into the PBR surface maps, not floating
  // planes. This keeps the detail stable at every viewing distance.
  const wearRand = mulberry32(0x51a7);
  const stampDepression = (ax: number, ay: number, bx: number, by: number, radius: number) => {
    const minX = Math.max(0, Math.floor(Math.min(ax, bx) - radius - 1));
    const maxX = Math.min(size - 1, Math.ceil(Math.max(ax, bx) + radius + 1));
    const minY = Math.max(0, Math.floor(Math.min(ay, by) - radius - 1));
    const maxY = Math.min(size - 1, Math.ceil(Math.max(ay, by) + radius + 1));
    const dx = bx - ax;
    const dy = by - ay;
    const lengthSq = Math.max(1e-6, dx * dx + dy * dy);
    for (let py = minY; py <= maxY; py++) {
      for (let px = minX; px <= maxX; px++) {
        const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSq));
        const distance = Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
        if (distance < radius) {
          const falloff = 1 - distance / radius;
          const index = py * size + px;
          height[index] -= 0.065 * falloff;
        }
      }
    }
  };

  for (let crack = 0; crack < 10; crack++) {
    const segments = 3 + Math.floor(wearRand() * 5);
    let x = wearRand() * size;
    let y = wearRand() * size;
    const crackWidth = 0.9 + wearRand() * 1.6;
    aCtx.beginPath();
    aCtx.moveTo(x, y);
    const points: Array<[number, number]> = [[x, y]];
    for (let step = 0; step < segments; step++) {
      const angle = (wearRand() - 0.5) * 1.8 + (crack % 2 === 0 ? 0.22 : 1.18);
      const length = size * (0.018 + wearRand() * 0.027);
      x += Math.cos(angle) * length;
      y += Math.sin(angle) * length;
      points.push([x, y]);
      aCtx.lineTo(x, y);
    }
    aCtx.strokeStyle = 'rgba(5,7,9,0.82)';
    aCtx.lineWidth = crackWidth;
    aCtx.lineCap = 'round';
    aCtx.lineJoin = 'round';
    aCtx.stroke();
    aCtx.beginPath();
    aCtx.moveTo(points[0][0] + 0.8, points[0][1] - 0.6);
    for (const point of points.slice(1)) aCtx.lineTo(point[0] + 0.8, point[1] - 0.6);
    aCtx.strokeStyle = 'rgba(105,111,116,0.22)';
    aCtx.lineWidth = 0.7;
    aCtx.stroke();
    for (let index = 0; index < points.length - 1; index++) {
      const a = points[index];
      const b = points[index + 1];
      stampDepression(a[0], a[1], b[0], b[1], crackWidth + 1.8);
    }
  }

  // Flattened, translucent gum smears with a slightly polished roughness map.
  for (let gum = 0; gum < 18; gum++) {
    const x = wearRand() * size;
    const y = wearRand() * size;
    const rx = 3 + wearRand() * 10;
    const ry = 2 + wearRand() * 6;
    const gradient = aCtx.createRadialGradient(x, y, 0, x, y, Math.max(rx, ry));
    gradient.addColorStop(0, 'rgba(7,9,11,0.54)');
    gradient.addColorStop(0.62, 'rgba(9,11,13,0.26)');
    gradient.addColorStop(1, 'rgba(9,11,13,0)');
    aCtx.save();
    aCtx.translate(x, y);
    aCtx.rotate((wearRand() - 0.5) * 1.2);
    aCtx.scale(1, ry / Math.max(rx, 1));
    aCtx.fillStyle = gradient;
    aCtx.beginPath();
    aCtx.ellipse(0, 0, rx, rx, 0, 0, Math.PI * 2);
    aCtx.fill();
    aCtx.restore();
    rCtx.save();
    rCtx.translate(x, y);
    rCtx.rotate((wearRand() - 0.5) * 1.2);
    rCtx.scale(1, ry / Math.max(rx, 1));
    rCtx.fillStyle = 'rgba(94,94,94,0.48)';
    rCtx.beginPath();
    rCtx.ellipse(0, 0, rx, rx, 0, 0, Math.PI * 2);
    rCtx.fill();
    rCtx.restore();
  }

  // A few irregular patch repairs break up the otherwise uniform road tile.
  for (let patchIndex = 0; patchIndex < 5; patchIndex++) {
    const cx = size * (0.12 + wearRand() * 0.76);
    const cy = size * (0.12 + wearRand() * 0.76);
    const rx = size * (0.018 + wearRand() * 0.018);
    const ry = size * (0.008 + wearRand() * 0.014);
    const rotation = (wearRand() - 0.5) * 0.8;
    const points: Array<[number, number]> = [];
    for (let corner = 0; corner < 7; corner++) {
      const angle = (corner / 7) * Math.PI * 2;
      const wobble = 0.78 + wearRand() * 0.38;
      const px = Math.cos(angle) * rx * wobble;
      const py = Math.sin(angle) * ry * wobble;
      points.push([
        cx + px * Math.cos(rotation) - py * Math.sin(rotation),
        cy + px * Math.sin(rotation) + py * Math.cos(rotation),
      ]);
    }
    aCtx.beginPath();
    aCtx.moveTo(points[0][0], points[0][1]);
    points.slice(1).forEach(([px, py]) => aCtx.lineTo(px, py));
    aCtx.closePath();
    aCtx.fillStyle = 'rgba(8,10,12,0.34)';
    aCtx.fill();
    aCtx.strokeStyle = 'rgba(92,98,103,0.22)';
    aCtx.lineWidth = 1.2;
    aCtx.stroke();
    rCtx.beginPath();
    rCtx.moveTo(points[0][0], points[0][1]);
    points.slice(1).forEach(([px, py]) => rCtx.lineTo(px, py));
    rCtx.closePath();
    rCtx.fillStyle = 'rgba(145,145,145,0.42)';
    rCtx.fill();
  }

  return {
    albedo: finalizeColorTexture(albedoC, anisotropy, 0.2, 0.2),
    roughness: finalizeLinearTexture(roughC, anisotropy, 0.2, 0.2),
    normal: createNormalTextureFromHeight(height, size, 0.78, 0.2, 0.2),
  };
}

function buildPavementSet(size: number, anisotropy: number) {
  const rand = mulberry32(412);
  const [albedoC, aCtx] = makeCanvas(size);
  const [roughC, rCtx] = makeCanvas(size);
  const height = new Float32Array(size * size);
  height.fill(0.62);

  aCtx.fillStyle = '#2d2c29';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#dcdcdc';
  rCtx.fillRect(0, 0, size, size);

  const rowH = size / 8;
  const colW = size / 4;
  for (let r = 0; r < 8; r++) {
    const off = (r % 2) * (colW * 0.5);
    for (let c = -1; c <= 4; c++) {
      const x = c * colW + off;
      const y = r * rowH;
      const shade = 56 + Math.round((rand() - 0.5) * 16);
      aCtx.fillStyle = `rgb(${shade},${shade - 2},${shade - 4})`;
      aCtx.fillRect(x + 2, y + 2, colW - 4, rowH - 4);
      const rTone = 205 + Math.round((rand() - 0.5) * 28);
      rCtx.fillStyle = `rgb(${rTone},${rTone},${rTone})`;
      rCtx.fillRect(x + 2, y + 2, colW - 4, rowH - 4);
    }
    const gy = Math.floor(r * rowH);
    for (let d = 0; d < 2; d++) {
      const yy = (gy + d) % size;
      for (let x = 0; x < size; x++) height[yy * size + x] = 0.28;
    }
  }

  return {
    albedo: finalizeColorTexture(albedoC, anisotropy, 1, 1),
    roughness: finalizeLinearTexture(roughC, anisotropy, 1, 1),
    normal: createNormalTextureFromHeight(height, size, 2.2, 1, 1),
  };
}

function buildPlinthSet(size: number, anisotropy: number) {
  const rand = mulberry32(613);
  const [albedoC, aCtx] = makeCanvas(size);
  const height = new Float32Array(size * size);
  height.fill(0.65);

  aCtx.fillStyle = '#5c574f';
  aCtx.fillRect(0, 0, size, size);

  const courseH = size / 8;
  const blockW = size / 4;
  for (let r = 0; r < 8; r++) {
    const off = (r % 2) * (blockW * 0.5);
    for (let c = -1; c <= 4; c++) {
      const x = c * blockW + off;
      const y = r * courseH;
      const d = Math.round((rand() - 0.5) * 16);
      aCtx.fillStyle = `rgb(${102 + d},${96 + d},${86 + d})`;
      aCtx.fillRect(x + 2, y + 2, blockW - 4, courseH - 4);
      aCtx.fillStyle = 'rgba(0,0,0,0.22)';
      aCtx.fillRect(x, y, blockW, 2);
      aCtx.fillRect(x, y, 2, courseH);
    }
    const gy = Math.floor(r * courseH);
    for (let x = 0; x < size; x++) height[gy * size + x] = 0.3;
  }

  // Subtle recessed dark ground-floor arcade windows so plinths read as grand London stone bases
  const bays = 3;
  const bayW = size / bays;
  for (let b = 0; b < bays; b++) {
    const wx = b * bayW + bayW * 0.24;
    const wy = size * 0.18;
    const ww = bayW * 0.52;
    const wh = size * 0.58;
    aCtx.fillStyle = '#3c3a36';
    aCtx.fillRect(wx - 4, wy - 4, ww + 8, wh + 8);
    aCtx.fillStyle = '#141d26';
    aCtx.fillRect(wx, wy, ww, wh);
    aCtx.fillStyle = '#6e6a61';
    aCtx.fillRect(wx + ww * 0.48, wy, 2, wh);
    aCtx.fillRect(wx, wy + wh * 0.45, ww, 2);
    for (let py = Math.floor(wy); py < Math.min(size, Math.ceil(wy + wh)); py++) {
      for (let px = Math.floor(wx); px < Math.min(size, Math.ceil(wx + ww)); px++) {
        height[py * size + px] = 0.18;
      }
    }
  }

  return {
    albedo: finalizeColorTexture(albedoC, anisotropy, 1, 1),
    normal: createNormalTextureFromHeight(height, size, 3.4, 1, 1),
  };
}

function buildSimpleNoiseSet(
  size: number,
  rgb: [number, number, number],
  variance: number,
  seed: number,
  anisotropy: number,
  repeat = 4
) {
  const rand = mulberry32(seed);
  const [albedoC, aCtx] = makeCanvas(size);
  const img = aCtx.getImageData(0, 0, size, size);
  const height = new Float32Array(size * size);
  for (let i = 0; i < size * size; i++) {
    const n = (rand() - 0.5) * variance;
    const p = i * 4;
    img.data[p] = Math.max(0, Math.min(255, Math.round(rgb[0] + n)));
    img.data[p + 1] = Math.max(0, Math.min(255, Math.round(rgb[1] + n * 0.92)));
    img.data[p + 2] = Math.max(0, Math.min(255, Math.round(rgb[2] + n * 0.85)));
    img.data[p + 3] = 255;
    height[i] = 0.5 + n / Math.max(12, variance * 2);
  }
  aCtx.putImageData(img, 0, 0);
  return {
    albedo: finalizeColorTexture(albedoC, anisotropy, repeat, repeat),
    normal: createNormalTextureFromHeight(height, size, 2.0, repeat, repeat),
  };
}

function buildFabricSet(size: number, anisotropy: number) {
  const [albedoC, aCtx] = makeCanvas(size);
  const image = aCtx.createImageData(size, size);
  const height = new Float32Array(size * size);
  const rand = mulberry32(0xF4B1C);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const warp = Math.sin((x / size) * Math.PI * 2 * 42);
      const weft = Math.sin((y / size) * Math.PI * 2 * 38);
      const crossing = Math.abs(warp * weft);
      const lint = (rand() - 0.5) * 8;
      const thread = (warp + weft) * 2.6 + crossing * 4.4 + lint;
      const p = (y * size + x) * 4;
      const base = [91, 89, 84];
      image.data[p] = Math.max(0, Math.min(255, Math.round(base[0] + thread)));
      image.data[p + 1] = Math.max(0, Math.min(255, Math.round(base[1] + thread * 0.96)));
      image.data[p + 2] = Math.max(0, Math.min(255, Math.round(base[2] + thread * 0.9)));
      image.data[p + 3] = 255;
      height[y * size + x] = 0.5 + (thread / 160);
    }
  }
  aCtx.putImageData(image, 0, 0);
  return {
    albedo: finalizeColorTexture(albedoC, anisotropy, 6, 6),
    normal: createNormalTextureFromHeight(height, size, 1.65, 6, 6),
  };
}

function buildWaterNormalTexture(size: number): THREE.DataTexture {
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2;
      const v = (y / size) * Math.PI * 2;
      height[y * size + x] =
        0.5 +
        Math.sin(u * 4 + v * 2) * 0.16 +
        Math.cos(u * 3 - v * 5) * 0.14 +
        Math.sin(u * 7 + v * 6) * 0.08;
    }
  }
  return createNormalTextureFromHeight(height, size, 2.6, 5, 5);
}

function buildContactShadowTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128);
  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  grad.addColorStop(0, 'rgba(0,0,0,0.58)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.22)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

export function createWorldMaterialLibrary(
  renderer: THREE.WebGLRenderer,
  requestedTextureSize = 512
): WorldMaterialLibrary {
  const textureSize = Math.max(256, Math.min(1024, Math.round(requestedTextureSize / 128) * 128));
  const detailTextureSize = Math.max(128, Math.floor(textureSize / 2));
  const maxAniso = Math.min(16, renderer.capabilities.getMaxAnisotropy() || 1);

  const portlandTex = buildFacadeSet({
    size: textureSize,
    baseRgb: [168, 159, 142],
    mortarRgb: [112, 105, 92],
    trimRgb: [194, 185, 168],
    cols: 4,
    rows: 4,
    seed: 101,
    anisotropy: maxAniso,
  });
  const bathTex = buildFacadeSet({
    size: textureSize,
    baseRgb: [176, 156, 126],
    mortarRgb: [122, 108, 86],
    trimRgb: [204, 188, 158],
    cols: 3,
    rows: 4,
    seed: 155,
    anisotropy: maxAniso,
  });
  const brickTex = buildFacadeSet({
    size: textureSize,
    baseRgb: [118, 72, 58],
    mortarRgb: [132, 125, 114],
    trimRgb: [184, 174, 156],
    brickMode: true,
    cols: 4,
    rows: 4,
    seed: 217,
    anisotropy: maxAniso,
  });
  const edinburghTex = buildFacadeSet({
    size: textureSize,
    baseRgb: [124, 114, 98],
    mortarRgb: [82, 75, 65],
    trimRgb: [152, 140, 122],
    cols: 3,
    rows: 4,
    seed: 311,
    anisotropy: maxAniso,
  });
  const stuccoTex = buildFacadeSet({
    size: textureSize,
    baseRgb: [192, 186, 174],
    mortarRgb: [148, 142, 132],
    trimRgb: [212, 206, 194],
    cols: 3,
    rows: 3,
    seed: 404,
    anisotropy: maxAniso,
  });
  const glassTex = buildFacadeSet({
    size: textureSize,
    baseRgb: [46, 58, 70],
    mortarRgb: [30, 38, 46],
    trimRgb: [84, 94, 106],
    curtainWall: true,
    cols: 5,
    rows: 5,
    seed: 509,
    anisotropy: maxAniso,
  });

  const storefrontTex = buildStorefrontSet(textureSize, maxAniso);
  const plinthTex = buildPlinthSet(textureSize, maxAniso);
  const asphaltTex = buildAsphaltSet(textureSize, maxAniso);
  const pavementTex = buildPavementSet(textureSize, maxAniso);
  const grassTex = buildSimpleNoiseSet(detailTextureSize, [46, 74, 48], 26, 701, maxAniso, 10);
  const soilTex = buildSimpleNoiseSet(detailTextureSize, [74, 60, 48], 22, 709, maxAniso, 8);
  const rockTex = buildSimpleNoiseSet(detailTextureSize, [92, 92, 90], 28, 719, maxAniso, 5);
  const woodTex = buildSimpleNoiseSet(detailTextureSize, [88, 66, 46], 20, 727, maxAniso, 4);
  const fabricTex = buildFabricSet(detailTextureSize, maxAniso);
  const slateTex = buildSimpleNoiseSet(detailTextureSize, [52, 56, 62], 18, 733, maxAniso, 4);
  const waterNormal = buildWaterNormalTexture(detailTextureSize);
  const contactShadow = buildContactShadowTexture();

  const facadeMaterials: THREE.MeshStandardMaterial[] = [];
  const makeFacadeMat = (
    set: ReturnType<typeof buildFacadeSet>,
    roughness: number,
    metalness: number,
    normalScale = 0.75
  ) => {
    const m = new THREE.MeshStandardMaterial({
      map: set.albedo,
      normalMap: set.normal,
      normalScale: new THREE.Vector2(normalScale, normalScale),
      roughnessMap: set.roughness,
      roughness,
      metalness,
      envMapIntensity: 0.35,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: set.emissive,
      emissiveIntensity: 0.85,
    });
    facadeMaterials.push(m);
    return m;
  };

  const portlandStone = makeFacadeMat(portlandTex, 0.9, 0.03, 0.85);
  const bathStone = makeFacadeMat(bathTex, 0.9, 0.03, 0.8);
  const victorianBrick = makeFacadeMat(brickTex, 0.92, 0.02, 0.95);
  const edinburghSandstone = makeFacadeMat(edinburghTex, 0.92, 0.03, 0.9);
  const stuccoPlaster = makeFacadeMat(stuccoTex, 0.88, 0.02, 0.55);
  const modernGlass = new THREE.MeshPhysicalMaterial({
    map: glassTex.albedo,
    normalMap: glassTex.normal,
    normalScale: new THREE.Vector2(0.28, 0.28),
    roughnessMap: glassTex.roughness,
    emissiveMap: glassTex.emissive,
    color: 0xd9e5ee,
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: 0.52,
    roughness: 0.22,
    metalness: 0.42,
    clearcoat: 0.92,
    clearcoatRoughness: 0.12,
    reflectivity: 0.86,
    envMapIntensity: 1.0,
    side: THREE.DoubleSide,
  });

  const commercialStorefront = new THREE.MeshStandardMaterial({
    map: storefrontTex.albedo,
    normalMap: storefrontTex.normal,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughnessMap: storefrontTex.roughness,
    roughness: 0.65,
    metalness: 0.18,
    envMapIntensity: 0.32,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: storefrontTex.emissive,
    emissiveIntensity: 1.05,
  });
  facadeMaterials.push(commercialStorefront);

  const asphalt = new THREE.MeshPhysicalMaterial({
    map: asphaltTex.albedo,
    normalMap: asphaltTex.normal,
    normalScale: new THREE.Vector2(0.18, 0.18),
    roughnessMap: asphaltTex.roughness,
    color: 0x52575e,
    roughness: 0.94,
    metalness: 0.02,
    clearcoat: 0.0,
    clearcoatRoughness: 0.55,
    envMapIntensity: 0.18,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });

  const pavement = new THREE.MeshPhysicalMaterial({
    map: pavementTex.albedo,
    normalMap: pavementTex.normal,
    normalScale: new THREE.Vector2(0.32, 0.32),
    roughnessMap: pavementTex.roughness,
    color: 0x666460,
    roughness: 0.95,
    metalness: 0.02,
    clearcoat: 0.0,
    clearcoatRoughness: 0.72,
    envMapIntensity: 0.14,
  });

  const kerbConcrete = new THREE.MeshStandardMaterial({
    color: 0x5c5954,
    normalMap: rockTex.normal,
    normalScale: new THREE.Vector2(0.28, 0.28),
    roughness: 0.9,
    metalness: 0.02,
    envMapIntensity: 0.18,
  });

  const roadMarking = new THREE.MeshStandardMaterial({
    color: 0xc2b8a0,
    roughness: 0.78,
    metalness: 0.0,
    transparent: true,
    opacity: 0.72,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -3,
  });

  const lampGlass = new THREE.MeshStandardMaterial({
    color: 0xffe4ad,
    emissive: 0xffba60,
    emissiveIntensity: 1.85,
    roughness: 0.15,
    metalness: 0.08,
  });

  const doorGlow = new THREE.MeshStandardMaterial({
    color: 0xe6ca8c,
    emissive: 0xc6a667,
    emissiveIntensity: 1.4,
    roughness: 0.28,
    metalness: 0.18,
  });

  const waterWaveTime = { value: 0 };
  const water = new THREE.MeshPhysicalMaterial({
    color: 0x162938,
    normalMap: waterNormal,
    normalScale: new THREE.Vector2(0.48, 0.48),
    roughness: 0.13,
    metalness: 0.28,
    clearcoat: 0.92,
    clearcoatRoughness: 0.1,
    envMapIntensity: 0.72,
  });
  // Low-amplitude multi-frequency vertex displacement makes rivers visibly undulate;
  // the animated normal map supplies the finer wind-driven ripples.
  water.onBeforeCompile = (shader) => {
    shader.uniforms.uAtlasWaterTime = waterWaveTime;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      '#include <common>\nuniform float uAtlasWaterTime;'
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
        float atlasWaveA = sin(position.x * 0.19 + position.z * 0.08 + uAtlasWaterTime * 0.92);
        float atlasWaveB = cos(position.z * 0.16 - position.x * 0.11 + uAtlasWaterTime * 0.71);
        float atlasRipple = sin((position.x + position.z) * 0.52 + uAtlasWaterTime * 1.8);
        transformed.y += atlasWaveA * 0.042 + atlasWaveB * 0.027 + atlasRipple * 0.009;
      `
    );
  };
  water.customProgramCacheKey = () => 'atlas-river-wave-displacement-v1';

  const plinthStone = new THREE.MeshStandardMaterial({
    map: plinthTex.albedo,
    normalMap: plinthTex.normal,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughness: 0.86,
    metalness: 0.04,
    envMapIntensity: 0.22,
  });
  const corniceTrim = new THREE.MeshStandardMaterial({ color: 0xbcb3a3, roughness: 0.82, metalness: 0.04 });
  const awningCanvasDark = new THREE.MeshStandardMaterial({ color: 0x1d2b28, roughness: 0.92, metalness: 0.0 });
  const awningCanvasBurgundy = new THREE.MeshStandardMaterial({ color: 0x4d2224, roughness: 0.92, metalness: 0.0 });
  const roofSlate = new THREE.MeshStandardMaterial({
    map: slateTex.albedo,
    normalMap: slateTex.normal,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.84,
    metalness: 0.12,
  });
  const roofZinc = new THREE.MeshStandardMaterial({ color: 0x4b5158, roughness: 0.56, metalness: 0.55 });
  const roofTerracotta = new THREE.MeshStandardMaterial({ color: 0x734538, roughness: 0.86, metalness: 0.04 });
  const roofHvacMetal = new THREE.MeshStandardMaterial({ color: 0x62676d, roughness: 0.46, metalness: 0.65 });
  const railSteel = new THREE.MeshStandardMaterial({ color: 0x60656d, metalness: 0.78, roughness: 0.34 });
  const grass = new THREE.MeshStandardMaterial({
    map: grassTex.albedo,
    normalMap: grassTex.normal,
    normalScale: new THREE.Vector2(0.4, 0.4),
    roughness: 0.95,
    metalness: 0.0,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const soil = new THREE.MeshStandardMaterial({ map: soilTex.albedo, normalMap: soilTex.normal, roughness: 0.96 });
  const rock = new THREE.MeshStandardMaterial({ map: rockTex.albedo, normalMap: rockTex.normal, roughness: 0.92 });
  const concrete = new THREE.MeshStandardMaterial({
    map: rockTex.albedo,
    normalMap: rockTex.normal,
    normalScale: new THREE.Vector2(0.58, 0.58),
    roughness: 0.93,
    metalness: 0.015,
    color: 0xb4b5b1,
  });
  const wood = new THREE.MeshStandardMaterial({ map: woodTex.albedo, normalMap: woodTex.normal, roughness: 0.76 });
  const fabric = new THREE.MeshPhysicalMaterial({
    map: fabricTex.albedo,
    normalMap: fabricTex.normal,
    normalScale: new THREE.Vector2(0.32, 0.32),
    color: 0xc0b9ae,
    roughness: 0.92,
    metalness: 0,
    sheen: 0.26,
    sheenRoughness: 0.96,
    clearcoat: 0.015,
  });
  const bark = new THREE.MeshStandardMaterial({ color: 0x3b2f26, roughness: 0.94, metalness: 0.0 });
  const foliageDark = new THREE.MeshStandardMaterial({ color: 0x263a2a, roughness: 0.88, metalness: 0.0 });
  const foliageMid = new THREE.MeshStandardMaterial({ color: 0x334d34, roughness: 0.85, metalness: 0.0 });
  const ironMetal = new THREE.MeshStandardMaterial({ color: 0x1a1e23, roughness: 0.4, metalness: 0.82 });
  const brassAccent = new THREE.MeshStandardMaterial({ color: 0xc2a162, roughness: 0.28, metalness: 0.88 });
  const windowGlassDark = new THREE.MeshStandardMaterial({ color: 0x15202b, roughness: 0.14, metalness: 0.4 });

  const allColorTextures: THREE.Texture[] = [
    portlandTex.albedo,
    portlandTex.emissive,
    bathTex.albedo,
    bathTex.emissive,
    brickTex.albedo,
    brickTex.emissive,
    edinburghTex.albedo,
    edinburghTex.emissive,
    stuccoTex.albedo,
    stuccoTex.emissive,
    glassTex.albedo,
    glassTex.emissive,
    storefrontTex.albedo,
    storefrontTex.emissive,
    plinthTex.albedo,
    asphaltTex.albedo,
    pavementTex.albedo,
    grassTex.albedo,
    soilTex.albedo,
    rockTex.albedo,
    woodTex.albedo,
    fabricTex.albedo,
    slateTex.albedo,
  ];
  const allDataTextures: THREE.Texture[] = [
    portlandTex.normal,
    portlandTex.roughness,
    bathTex.normal,
    bathTex.roughness,
    brickTex.normal,
    brickTex.roughness,
    edinburghTex.normal,
    edinburghTex.roughness,
    stuccoTex.normal,
    stuccoTex.roughness,
    glassTex.normal,
    glassTex.roughness,
    storefrontTex.normal,
    storefrontTex.roughness,
    plinthTex.normal,
    asphaltTex.normal,
    asphaltTex.roughness,
    pavementTex.normal,
    pavementTex.roughness,
    grassTex.normal,
    soilTex.normal,
    rockTex.normal,
    woodTex.normal,
    fabricTex.normal,
    slateTex.normal,
    waterNormal,
    contactShadow,
  ];

  const allMaterials: THREE.Material[] = [
    portlandStone,
    bathStone,
    victorianBrick,
    edinburghSandstone,
    stuccoPlaster,
    modernGlass,
    commercialStorefront,
    plinthStone,
    corniceTrim,
    awningCanvasDark,
    awningCanvasBurgundy,
    roofSlate,
    roofZinc,
    roofTerracotta,
    roofHvacMetal,
    asphalt,
    pavement,
    kerbConcrete,
    roadMarking,
    railSteel,
    grass,
    soil,
    rock,
    concrete,
    wood,
    fabric,
    water,
    bark,
    foliageDark,
    foliageMid,
    ironMetal,
    brassAccent,
    lampGlass,
    doorGlow,
    windowGlassDark,
  ];

  return {
    portlandStone,
    bathStone,
    victorianBrick,
    edinburghSandstone,
    stuccoPlaster,
    modernGlass,
    commercialStorefront,
    plinthStone,
    corniceTrim,
    awningCanvasDark,
    awningCanvasBurgundy,
    roofSlate,
    roofZinc,
    roofTerracotta,
    roofHvacMetal,
    asphalt,
    pavement,
    kerbConcrete,
    roadMarking,
    railSteel,
    grass,
    soil,
    rock,
    concrete,
    wood,
    fabric,
    water,
    bark,
    foliageDark,
    foliageMid,
    ironMetal,
    brassAccent,
    lampGlass,
    doorGlow,
    windowGlassDark,
    contactShadow,
    waterNormal,
    applyAtmosphereState({ wetness, windowEmissiveIntensity, lampEmissiveIntensity }) {
      const wet = computeWetnessMaterialParams(wetness);
      asphalt.roughness = wet.asphaltRoughness;
      asphalt.metalness = wet.asphaltMetalness;
      asphalt.clearcoat = wet.asphaltClearcoat;
      asphalt.clearcoatRoughness = wet.asphaltClearcoatRoughness;
      asphalt.color.setHex(wet.asphaltTintHex);

      pavement.roughness = wet.pavementRoughness;
      pavement.clearcoat = wet.pavementClearcoat;
      pavement.clearcoatRoughness = wet.pavementClearcoatRoughness;
      pavement.color.setHex(wet.pavementTintHex);

      kerbConcrete.roughness = wet.kerbRoughness;

      for (const fm of facadeMaterials) {
        fm.emissiveIntensity = windowEmissiveIntensity;
      }
      lampGlass.emissiveIntensity = lampEmissiveIntensity;
    },
    updateWater(elapsedSec: number) {
      waterWaveTime.value = elapsedSec;
      waterNormal.offset.set(elapsedSec * 0.052, elapsedSec * 0.031);
      waterNormal.repeat.set(8.5, 6.5);
    },
    setAnisotropy(value: number) {
      const clamped = Math.max(1, Math.min(16, Math.round(value)));
      for (const tex of allColorTextures) {
        if (tex.anisotropy !== clamped) {
          tex.anisotropy = clamped;
          tex.needsUpdate = true;
        }
      }
    },
    dispose() {
      for (const m of allMaterials) m.dispose();
      for (const t of allColorTextures) t.dispose();
      for (const t of allDataTextures) t.dispose();
    },
  };
}
