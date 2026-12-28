import * as THREE from 'three';

/**
 * Generates zero-404 procedural PBR CanvasTextures for historic London limestone,
 * Edinburgh sandstone, damp asphalt, paved sidewalks, and interior timber/stone.
 */
export interface ProceduralTexturePack {
  londonFacade: THREE.CanvasTexture;
  edinburghFacade: THREE.CanvasTexture;
  modernFacade: THREE.CanvasTexture;
  asphalt: THREE.CanvasTexture;
  pavement: THREE.CanvasTexture;
  woodFloor: THREE.CanvasTexture;
  stoneBump: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  setAnisotropy: (value: number) => void;
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function buildFacadeTexture(
  baseHex: string,
  trimHex: string,
  windowDark: string,
  windowLit: string,
  cols: number,
  rows: number,
  maxAnisotropy: number,
  seed: number
): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle stone masonry courses
  ctx.strokeStyle = 'rgba(0,0,0,0.16)';
  ctx.lineWidth = 1;
  for (let y = 0; y < 256; y += 16) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
    const offset = ((y / 16) % 2) * 16;
    for (let x = offset; x < 256; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + 16);
      ctx.stroke();
    }
  }

  // Cornice horizontal bands
  const cellH = 256 / rows;
  const cellW = 256 / cols;
  ctx.fillStyle = trimHex;
  for (let r = 0; r < rows; r++) {
    ctx.fillRect(0, r * cellH, 256, 3);
  }

  // Recessed sash windows with deterministic subtle warm interior glow
  let hash = seed;
  const rand = () => {
    hash = (hash * 1664525 + 1013904223) >>> 0;
    return hash / 4294967296;
  };

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const wx = c * cellW + cellW * 0.22;
      const wy = r * cellH + cellH * 0.2;
      const ww = cellW * 0.56;
      const wh = cellH * 0.6;
      // Window frame surround
      ctx.fillStyle = trimHex;
      ctx.fillRect(wx - 2, wy - 2, ww + 4, wh + 4);
      // Glass pane
      const isLit = rand() > 0.66;
      ctx.fillStyle = isLit ? windowLit : windowDark;
      ctx.fillRect(wx, wy, ww, wh);
      // Mullion crossbars
      ctx.fillStyle = 'rgba(20, 20, 22, 0.55)';
      ctx.fillRect(wx + ww * 0.48, wy, 2, wh);
      ctx.fillRect(wx, wy + wh * 0.48, ww, 2);
      // Sill
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.fillRect(wx - 3, wy + wh + 2, ww + 6, 3);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function buildAsphaltTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#202226';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4200; i++) {
    const x = (i * 73) % 256;
    const y = (i * 151) % 256;
    const v = 24 + ((i * 29) % 26);
    ctx.fillStyle = `rgb(${v},${v + 1},${v + 3})`;
    ctx.fillRect(x, y, 2, 2);
  }
  // Subtle damp specular streaks
  ctx.fillStyle = 'rgba(130, 145, 165, 0.05)';
  ctx.fillRect(0, 48, 256, 26);
  ctx.fillRect(0, 178, 256, 18);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 8);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function buildPavementTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#333432';
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = 'rgba(10, 10, 12, 0.45)';
  ctx.lineWidth = 2;
  for (let y = 0; y < 256; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
    const off = ((y / 32) % 2) * 32;
    for (let x = off; x < 256; x += 64) {
      const shade = 46 + (((x + y) * 13) % 14);
      ctx.fillStyle = `rgb(${shade},${shade - 1},${shade - 3})`;
      ctx.fillRect(x + 2, y + 2, 60, 28);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 16);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function buildWoodFloorTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#473628';
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 32) {
    const shade = ((y / 32) % 3) * 8;
    ctx.fillStyle = `rgb(${72 + shade},${54 + Math.round(shade * 0.7)},${38 + Math.round(shade * 0.5)})`;
    ctx.fillRect(0, y + 1, 256, 30);
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillRect(0, y, 256, 1);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function buildStoneBumpTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128, 128);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 1800; i++) {
    const x = (i * 47) % 128;
    const y = (i * 89) % 128;
    const v = 96 + ((i * 37) % 64);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(x, y, 2, 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  return tex;
}

function buildContactShadowTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128, 128);
  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  grad.addColorStop(0, 'rgba(0,0,0,0.55)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.22)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  return tex;
}

export function createProceduralTextures(renderer: THREE.WebGLRenderer): ProceduralTexturePack {
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy() || 1);
  const londonFacade = buildFacadeTexture('#9A9385', '#B5AEA0', '#1C2630', '#C9A462', 4, 4, aniso, 101);
  const edinburghFacade = buildFacadeTexture('#70685B', '#877E6F', '#19212A', '#C8A05B', 3, 4, aniso, 202);
  const modernFacade = buildFacadeTexture('#3A434E', '#576270', '#1E2C3A', '#B59B69', 5, 6, aniso, 303);
  const asphalt = buildAsphaltTexture(aniso);
  const pavement = buildPavementTexture(aniso);
  const woodFloor = buildWoodFloorTexture(aniso);
  const stoneBump = buildStoneBumpTexture();
  const contactShadow = buildContactShadowTexture();

  return {
    londonFacade,
    edinburghFacade,
    modernFacade,
    asphalt,
    pavement,
    woodFloor,
    stoneBump,
    contactShadow,
    setAnisotropy(value: number) {
      const clamped = Math.max(1, Math.min(16, Math.round(value)));
      for (const tex of [londonFacade, edinburghFacade, modernFacade, asphalt, pavement, woodFloor]) {
        if (tex.anisotropy !== clamped) {
          tex.anisotropy = clamped;
          tex.needsUpdate = true;
        }
      }
    },
    dispose() {
      londonFacade.dispose();
      edinburghFacade.dispose();
      modernFacade.dispose();
      asphalt.dispose();
      pavement.dispose();
      woodFloor.dispose();
      stoneBump.dispose();
      contactShadow.dispose();
    },
  };
}
