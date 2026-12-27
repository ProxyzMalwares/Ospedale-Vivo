import * as THREE from 'three';
import { RHYTHM_INFO } from '../shared/hospitalData';
import type { CardiacRhythm } from '../shared/types';

export interface PbrTextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

function hash2(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * Generates seamless 1024x1024 glossy poured-resin/linoleum hospital floor
 * (matching reference: creamy off-white polished corridor with soft mineral mottling)
 */
export function createFloorPbr1024(
  baseHex: string,
  maxAnisotropy: number,
  repeatX: number,
  repeatZ: number,
  withTileJoints = false
): PbrTextureSet {
  const S = 1024;
  const cAlbedo = document.createElement('canvas');
  cAlbedo.width = S;
  cAlbedo.height = S;
  const ctxA = cAlbedo.getContext('2d')!;
  ctxA.fillStyle = baseHex;
  ctxA.fillRect(0, 0, S, S);

  // Soft cloudy terrazzo / resin tonal variation
  for (let i = 0; i < 420; i++) {
    const x = hash2(i, 1.7) * S;
    const y = hash2(3.1, i) * S;
    const r = 28 + hash2(i, i * 0.5) * 90;
    const light = i % 2 === 0;
    // Wrap clouds across texture boundaries so repeated flooring has no visible seams.
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
      const px = x + ox, py = y + oy;
      if (px + r < 0 || py + r < 0 || px - r > S || py - r > S) continue;
      const grad = ctxA.createRadialGradient(px, py, 2, px, py, r);
      grad.addColorStop(0, light ? 'rgba(255,255,255,0.055)' : 'rgba(100,116,139,0.032)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      ctxA.fillStyle = grad;
      ctxA.fillRect(px - r, py - r, r * 2, r * 2);
    }
  }

  // Fine mineral flecks characteristic of real commercial hospital vinyl/linoleum
  for (let k = 0; k < 2800; k++) {
    const px = hash2(k * 1.13, 5.7) * S;
    const py = hash2(7.3, k * 1.37) * S;
    const sz = 1 + hash2(k, 2.2) * 2.2;
    ctxA.fillStyle =
      k % 3 === 0
        ? 'rgba(255,255,255,0.22)'
        : k % 3 === 1
        ? 'rgba(71,85,105,0.07)'
        : 'rgba(148,163,184,0.11)';
    ctxA.fillRect(px, py, sz, sz);
  }

  const cNorm = document.createElement('canvas');
  cNorm.width = S;
  cNorm.height = S;
  const ctxN = cNorm.getContext('2d')!;
  ctxN.fillStyle = 'rgb(128,128,255)';
  ctxN.fillRect(0, 0, S, S);
  // Low-amplitude aggregate relief breaks up perfectly flat specular highlights.
  for (let i = 0; i < 14000; i++) {
    const x = hash2(i, 11.2) * (S - 3);
    const y = hash2(19.4, i) * (S - 3);
    ctxN.fillStyle = i % 2 ? 'rgb(133,125,255)' : 'rgb(123,131,255)';
    ctxN.fillRect(x, y, 1 + hash2(i, 6.2) * 2, 1 + hash2(i, 8.3) * 2);
  }

  const cRough = document.createElement('canvas');
  cRough.width = S;
  cRough.height = S;
  const ctxR = cRough.getContext('2d')!;
  // Satin-polished vinyl has a broad highlight rather than a perfect mirror finish.
  ctxR.fillStyle = 'rgb(86,86,86)';
  ctxR.fillRect(0, 0, S, S);

  // Subtle scuff streaks for realistic polish variation
  for (let i = 0; i < 60; i++) {
    const y = hash2(i, 9.1) * S;
    ctxR.fillStyle = `rgba(92,92,92,${(0.08 + hash2(i, 3.3) * 0.14).toFixed(2)})`;
    ctxR.fillRect(0, y, S, 6 + hash2(i, 4.4) * 18);
  }

  if (withTileJoints) {
    const tiles = 4;
    const step = S / tiles;
    ctxA.strokeStyle = 'rgba(71,85,105,0.14)';
    ctxA.lineWidth = 2;
    ctxR.strokeStyle = 'rgb(145,145,145)';
    ctxR.lineWidth = 3;
    for (let i = 0; i <= tiles; i++) {
      const p = i * step;
      ctxA.beginPath();
      ctxA.moveTo(p, 0);
      ctxA.lineTo(p, S);
      ctxA.moveTo(0, p);
      ctxA.lineTo(S, p);
      ctxA.stroke();
      ctxR.strokeRect(p, 0, 2, S);
      ctxR.strokeRect(0, p, S, 2);
      ctxN.fillStyle = 'rgb(96,128,245)';
      ctxN.fillRect(p - 1, 0, 3, S);
      ctxN.fillStyle = 'rgb(128,96,245)';
      ctxN.fillRect(0, p - 1, S, 3);
    }
  }

  const configure = (canvas: HTMLCanvasElement, isColor: boolean) => {
    const tex = new THREE.CanvasTexture(canvas);
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatZ);
    tex.anisotropy = maxAnisotropy;
    return tex;
  };

  return {
    map: configure(cAlbedo, true),
    normalMap: configure(cNorm, false),
    roughnessMap: configure(cRough, false),
  };
}

/**
 * Generates exact Reference Image 1 Italian Hospital Corridor Wall (1024x1024):
 * Sky-blue plaster, wide crisp white crash bumper rail, deep steel-blue cove baseboard!
 */
export function createCorridorWallPbr1024(maxAnisotropy: number): PbrTextureSet {
  const S = 1024;
  const cA = document.createElement('canvas');
  cA.width = S;
  cA.height = S;
  const ctx = cA.getContext('2d')!;

  // Upper & lower Italian hospital sky-blue painted plaster with subtle ambient occlusion
  const skyGrad = ctx.createLinearGradient(0, 0, 0, S);
  skyGrad.addColorStop(0, '#8DB4D0'); // ceiling contact AO
  skyGrad.addColorStop(0.12, '#A7CCE3');
  skyGrad.addColorStop(0.56, '#A1C7DF');
  skyGrad.addColorStop(0.91, '#8EB5D0');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, S, S);

  // Subtle architectural plaster roller stipple
  for (let i = 0; i < 18000; i++) {
    const x = hash2(i, 1.3) * S;
    const y = hash2(2.7, i) * S;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.068)' : 'rgba(25,55,85,0.036)';
    ctx.fillRect(x, y, 2, 2);
  }

  // Wide white horizontal hygienic crash bumper rail (waist height)
  ctx.fillStyle = 'rgba(22,48,74,0.22)';
  ctx.fillRect(0, S * 0.564, S, S * 0.011);
  ctx.fillStyle = '#F5F8FA';
  ctx.fillRect(0, S * 0.575, S, S * 0.115);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, S * 0.575, S, 8);
  const bShadow = ctx.createLinearGradient(0, S * 0.69, 0, S * 0.735);
  bShadow.addColorStop(0, 'rgba(22,48,74,0.28)');
  bShadow.addColorStop(1, 'rgba(22,48,74,0)');
  ctx.fillStyle = bShadow;
  ctx.fillRect(0, S * 0.69, S, S * 0.045);

  // Deep clinical blue cove baseboard skirting
  ctx.fillStyle = '#2A507A';
  ctx.fillRect(0, S * 0.915, S, S * 0.085);
  ctx.fillStyle = '#4B78A8';
  ctx.fillRect(0, S * 0.915, S, 6);

  // Normal map (bumper rail bevel + plaster micro-relief)
  const cN = document.createElement('canvas');
  cN.width = S;
  cN.height = S;
  const ctxN = cN.getContext('2d')!;
  ctxN.fillStyle = 'rgb(128,128,255)';
  ctxN.fillRect(0, 0, S, S);
  for (let i = 0; i < 6500; i++) {
    const x = hash2(i * 1.9, 4.1) * S;
    const y = hash2(3.7, i * 1.7) * S;
    ctxN.fillStyle = i % 2 === 0 ? 'rgb(138,134,252)' : 'rgb(118,122,252)';
    ctxN.fillRect(x, y, 3, 3);
  }
  ctxN.fillStyle = 'rgb(128,62,235)';
  ctxN.fillRect(0, S * 0.572, S, 12);
  ctxN.fillStyle = 'rgb(128,194,235)';
  ctxN.fillRect(0, S * 0.688, S, 14);
  ctxN.fillStyle = 'rgb(128,80,240)';
  ctxN.fillRect(0, S * 0.913, S, 10);

  // Roughness map: matte plaster (180), semi-gloss PVC rail (72), glossy blue baseboard (48)
  const cR = document.createElement('canvas');
  cR.width = S;
  cR.height = S;
  const ctxR = cR.getContext('2d')!;
  ctxR.fillStyle = 'rgb(180,180,180)';
  ctxR.fillRect(0, 0, S, S);
  ctxR.fillStyle = 'rgb(72,72,72)';
  ctxR.fillRect(0, S * 0.575, S, S * 0.115);
  ctxR.fillStyle = 'rgb(48,48,48)';
  ctxR.fillRect(0, S * 0.915, S, S * 0.085);

  const mkTex = (canvas: HTMLCanvasElement, isColor: boolean) => {
    const t = new THREE.CanvasTexture(canvas);
    if (isColor) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.ClampToEdgeWrapping;
    t.anisotropy = maxAnisotropy;
    return t;
  };

  return {
    map: mkTex(cA, true),
    normalMap: mkTex(cN, false),
    roughnessMap: mkTex(cR, false),
  };
}

/**
 * Generates exact Reference Image 2 Clean Clinical White ICU Room Wall (1024x1024 PBR)
 */
export function createWallPbr1024(maxAnisotropy: number): PbrTextureSet {
  const S = 1024;
  const cA = document.createElement('canvas');
  cA.width = S;
  cA.height = S;
  const ctx = cA.getContext('2d')!;

  const g = ctx.createLinearGradient(0, 0, 0, S);
  g.addColorStop(0, '#DCE4EB');
  g.addColorStop(0.14, '#F3F7FA');
  g.addColorStop(0.86, '#EAF0F4');
  g.addColorStop(1, '#D6DFE6');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);

  for (let i = 0; i < 12000; i++) {
    const x = hash2(i, 5.1) * S;
    const y = hash2(6.3, i) * S;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(51,65,85,0.025)';
    ctx.fillRect(x, y, 2, 2);
  }

  ctx.strokeStyle = 'rgba(71,85,105,0.11)';
  ctx.lineWidth = 3;
  for (let x = 256; x < S; x += 256) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, S);
    ctx.stroke();
  }

  ctx.fillStyle = '#E2EBF2';
  ctx.fillRect(0, S * 0.62, S, S * 0.06);
  ctx.fillStyle = '#3B6F9C';
  ctx.fillRect(0, S * 0.618, S, 7);

  ctx.fillStyle = '#2A507A';
  ctx.fillRect(0, S * 0.925, S, S * 0.075);

  const cN = document.createElement('canvas');
  cN.width = S;
  cN.height = S;
  const ctxN = cN.getContext('2d')!;
  ctxN.fillStyle = 'rgb(128,128,255)';
  ctxN.fillRect(0, 0, S, S);
  ctxN.fillStyle = 'rgb(128,84,242)';
  ctxN.fillRect(0, S * 0.618, S, 9);
  for (let x = 256; x < S; x += 256) {
    ctxN.fillStyle = 'rgb(96,128,242)';
    ctxN.fillRect(x - 1, 0, 3, S);
  }

  const cR = document.createElement('canvas');
  cR.width = S;
  cR.height = S;
  const ctxR = cR.getContext('2d')!;
  ctxR.fillStyle = 'rgb(172,172,172)';
  ctxR.fillRect(0, 0, S, S);
  ctxR.fillStyle = 'rgb(80,80,80)';
  ctxR.fillRect(0, S * 0.62, S, S * 0.06);
  ctxR.fillStyle = 'rgb(52,52,52)';
  ctxR.fillRect(0, S * 0.925, S, S * 0.075);

  const mkTex = (canvas: HTMLCanvasElement, isColor: boolean) => {
    const t = new THREE.CanvasTexture(canvas);
    if (isColor) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.ClampToEdgeWrapping;
    t.anisotropy = maxAnisotropy;
    return t;
  };

  return {
    map: mkTex(cA, true),
    normalMap: mkTex(cN, false),
    roughnessMap: mkTex(cR, false),
  };
}

/**
 * Generates exact Reference Image 1 Paneled Hospital Door (white frame + 2 tall blue inset panels)
 */
export function createHospitalDoorTexture1024(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
} {
  const W = 512;
  const H = 1024;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;

  // White lacquered door frame
  ctx.fillStyle = '#EEF2F5';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#B8C5CE';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, W - 6, H - 6);

  // Two tall inset deep steel-blue panels (exact Image 1!)
  const panels = [
    [62, 68, W - 124, 418],
    [62, 542, W - 124, 404],
  ];
  for (const [px, py, pw, ph] of panels) {
    ctx.fillStyle = '#1E466E';
    ctx.fillRect(px - 8, py - 8, pw + 16, ph + 16);
    const pg = ctx.createLinearGradient(px, py, px + pw, py + ph);
    pg.addColorStop(0, '#326A99');
    pg.addColorStop(1, '#224F7A');
    ctx.fillStyle = pg;
    ctx.fillRect(px, py, pw, ph);
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 4;
    ctx.strokeRect(px + 6, py + 6, pw - 12, ph - 12);
  }

  // Dark steel hinge knuckles on left edge
  ctx.fillStyle = '#0F172A';
  for (const hy of [140, 512, 870]) {
    ctx.fillRect(4, hy, 20, 48);
  }

  // Door kickplate along bottom
  ctx.fillStyle = '#CBD5E1';
  ctx.fillRect(24, H - 48, W - 48, 44);

  const cN = document.createElement('canvas');
  cN.width = W;
  cN.height = H;
  const ctxN = cN.getContext('2d')!;
  ctxN.fillStyle = 'rgb(128,128,255)';
  ctxN.fillRect(0, 0, W, H);
  for (const [px, py, pw, ph] of panels) {
    ctxN.fillStyle = 'rgb(128,70,235)';
    ctxN.fillRect(px, py, pw, 10);
    ctxN.fillStyle = 'rgb(128,185,235)';
    ctxN.fillRect(px, py + ph - 10, pw, 10);
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = maxAnisotropy;

  const normalMap = new THREE.CanvasTexture(cN);
  normalMap.anisotropy = maxAnisotropy;

  return { map, normalMap };
}

/**
 * Generates exact Reference Image 2 ICU Medical Headwall Console Panel
 * (white aluminum rail, medical gas outlets O2 / AIR / VAC, electrical outlets, blue indicators)
 */
export function createHeadwallConsoleTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const W = 1024;
  const H = 384;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;

  // White molded aluminum console body
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#FFFFFF');
  bg.addColorStop(0.5, '#E9EFF4');
  bg.addColorStop(1, '#D3DCE3');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Top & bottom trim grooves
  ctx.fillStyle = '#94A3B8';
  ctx.fillRect(0, 0, W, 10);
  ctx.fillRect(0, H - 10, W, 10);

  // Horizontal blue medical rail band
  ctx.fillStyle = '#1D5E96';
  ctx.fillRect(28, 36, 90, 96);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 38px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('ICU', 38, 98);

  // Equipment rail groove
  ctx.fillStyle = '#64748B';
  ctx.fillRect(28, 162, W - 56, 18);
  ctx.fillStyle = '#CBD5E1';
  ctx.fillRect(28, 168, W - 56, 6);

  // Medical gas outlets (O2, ARIA, VUOTO)
  const gases = [
    { x: 220, label: 'O2', col: '#0EA5E9' },
    { x: 350, label: 'O2', col: '#0EA5E9' },
    { x: 480, label: 'ARIA', col: '#F59E0B' },
    { x: 610, label: 'VAC', col: '#10B981' },
  ];
  for (const gas of gases) {
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.roundRect(gas.x - 42, 42, 84, 92, 12);
    ctx.fill();
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.fillStyle = gas.col;
    ctx.beginPath();
    ctx.arc(gas.x, 86, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1E293B';
    ctx.beginPath();
    ctx.arc(gas.x, 86, 9, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#0F172A';
    ctx.font = '700 18px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(gas.label, gas.x, 126);
  }

  // Emergency red/white electrical sockets on right side
  for (let i = 0; i < 4; i++) {
    const sx = 735 + i * 64;
    ctx.fillStyle = i < 2 ? '#DC2626' : '#E2E8F0';
    ctx.fillRect(sx, 224, 48, 66);
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 3;
    ctx.strokeRect(sx, 224, 48, 66);
    ctx.fillStyle = '#0F172A';
    ctx.beginPath();
    ctx.arc(sx + 16, 256, 4, 0, Math.PI * 2);
    ctx.arc(sx + 32, 256, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  // Nurse call green LED indicator + pressure dial
  ctx.fillStyle = '#10B981';
  ctx.beginPath();
  ctx.arc(760, 86, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#0F172A';
  ctx.font = '700 20px "DM Sans", system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('Gas Medicali · 230V', 160, 266);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Generates realistic pleated vertical hospital privacy curtain (Reference Image 2)
 */
export function createPrivacyCurtainPbr(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
} {
  const W = 512;
  const H = 1024;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;

  const cN = document.createElement('canvas');
  cN.width = W;
  cN.height = H;
  const ctxN = cN.getContext('2d')!;

  for (let x = 0; x < W; x++) {
    const wave = Math.sin((x / W) * Math.PI * 16);
    const shade = 216 + wave * 28;
    const r = Math.round(shade - 6);
    const g = Math.round(shade + 4);
    const b = Math.round(shade + 16);
    ctx.fillStyle = `rgb(${Math.min(255, r)},${Math.min(255, g)},${Math.min(255, b)})`;
    ctx.fillRect(x, 0, 1, H);

    // Normal X slope for real specular fold lighting!
    const slope = Math.cos((x / W) * Math.PI * 16);
    const nx = Math.round(128 + slope * 85);
    ctxN.fillStyle = `rgb(${nx},128,235)`;
    ctxN.fillRect(x, 0, 1, H);
  }

  // Subtle woven linen grain
  for (let y = 0; y < H; y += 4) {
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.fillRect(0, y, W, 1);
  }

  // Top perforated mesh strip typical of hospital curtains
  ctx.fillStyle = 'rgba(180,198,214,0.45)';
  ctx.fillRect(0, 0, W, 72);

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = maxAnisotropy;

  const normalMap = new THREE.CanvasTexture(cN);
  normalMap.anisotropy = maxAnisotropy;

  return { map, normalMap };
}

/**
 * Generates bright smooth white Italian Hospital Ceiling with crisp square recessed LED panels (Image 1!)
 */
export function createCeiling1024(
  maxAnisotropy: number,
  repeatX: number,
  repeatZ: number
): {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
} {
  const S = 1024;
  const cA = document.createElement('canvas');
  cA.width = S;
  cA.height = S;
  const ctx = cA.getContext('2d')!;

  const cE = document.createElement('canvas');
  cE.width = S;
  cE.height = S;
  const ctxE = cE.getContext('2d')!;

  ctx.fillStyle = '#E8EEF3';
  ctx.fillRect(0, 0, S, S);
  ctxE.fillStyle = '#000000';
  ctxE.fillRect(0, 0, S, S);

  // Subtle acoustic grid lines
  ctx.strokeStyle = 'rgba(148,163,184,0.22)';
  ctx.lineWidth = 3;
  for (let i = 0; i <= 4; i++) {
    const p = i * 256;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, S);
    ctx.moveTo(0, p);
    ctx.lineTo(S, p);
    ctx.stroke();
  }

  // Crisp square recessed ceiling LED diffuser panels (exact Image 1!)
  const ledSquares = [
    [356, 356, 312, 312],
  ];
  for (const [x, y, w, h] of ledSquares) {
    ctx.fillStyle = '#CBD5E1';
    ctx.fillRect(x - 14, y - 14, w + 28, h + 28);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(x, y, w, h);
    ctxE.fillStyle = '#F7FBFF';
    ctxE.fillRect(x, y, w, h);
  }

  const map = new THREE.CanvasTexture(cA);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repeatX, repeatZ);
  map.anisotropy = maxAnisotropy;

  const emissiveMap = new THREE.CanvasTexture(cE);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.repeat.set(repeatX, repeatZ);
  emissiveMap.anisotropy = maxAnisotropy;

  return { map, emissiveMap };
}

/**
 * Framed Italian Hospital Wall Plaque / Certificate / Notice (Image 1!)
 */
export function createWallPlaqueTexture(
  variant: number,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const W = 384;
  const H = 512;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;

  // Dark metallic frame
  ctx.fillStyle = '#1E293B';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = variant % 3 === 0 ? '#E8ECEF' : '#F8FAFC';
  ctx.fillRect(18, 18, W - 36, H - 36);

  if (variant % 3 === 0) {
    // Gold/blue hospital accreditation certificate
    ctx.strokeStyle = '#1D5E96';
    ctx.lineWidth = 6;
    ctx.strokeRect(36, 36, W - 72, H - 72);
    ctx.fillStyle = '#1D5E96';
    ctx.font = '800 30px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('CERTIFICATO', W / 2, 118);
    ctx.fillStyle = '#64748B';
    ctx.font = '600 20px "DM Sans", system-ui, sans-serif';
    ctx.fillText('Qualità Ospedaliera', W / 2, 162);
    for (let y = 215; y < 380; y += 28) {
      ctx.fillStyle = '#94A3B8';
      ctx.fillRect(68, y, W - 136, 8);
    }
    ctx.fillStyle = '#0D9488';
    ctx.beginPath();
    ctx.arc(W / 2, 420, 28, 0, Math.PI * 2);
    ctx.fill();
  } else if (variant % 3 === 1) {
    // Hand hygiene protocol poster
    ctx.fillStyle = '#0284C7';
    ctx.fillRect(18, 18, W - 36, 88);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 26px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('IGIENE MANI', W / 2, 72);
    ctx.fillStyle = '#334155';
    ctx.font = '600 20px "DM Sans", system-ui, sans-serif';
    const steps = ['1. Bagnare', '2. Sapone 40s', '3. Sciacquare', '4. Disinfettare'];
    steps.forEach((st, idx) => {
      ctx.fillStyle = '#E0F2FE';
      ctx.fillRect(42, 134 + idx * 80, W - 84, 58);
      ctx.fillStyle = '#0C4A6E';
      ctx.textAlign = 'left';
      ctx.fillText(st, 66, 170 + idx * 80);
    });
  } else {
    // BLS / Defibrillator Quick Protocol
    ctx.fillStyle = '#DC2626';
    ctx.fillRect(18, 18, W - 36, 88);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 26px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('BLSD · ARRESTO', W / 2, 72);
    ctx.fillStyle = '#FEF2F2';
    ctx.fillRect(40, 130, W - 80, 320);
    ctx.fillStyle = '#7F1D1D';
    ctx.font = '700 22px "IBM Plex Mono", monospace';
    ctx.fillText('1. CODE BLUE', W / 2, 195);
    ctx.fillText('2. RCP 30:2', W / 2, 260);
    ctx.fillText('3. DEFIB 200J', W / 2, 325);
    ctx.fillText('4. ADRENALINA', W / 2, 390);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Glowing green Italian USCITA emergency exit sign
 */
export function createExitSignTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 192;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#059669';
  ctx.fillRect(0, 0, 512, 192);
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 10;
  ctx.strokeRect(12, 12, 488, 168);

  // Simple crisp exit doorway icon
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(48, 42, 64, 108);
  ctx.fillStyle = '#059669';
  ctx.fillRect(62, 58, 36, 76);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 68px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText('USCITA', 148, 98);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createBrushedSteel1024(maxAnisotropy: number): THREE.CanvasTexture {
  const S = 1024;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#CBD5E1';
  ctx.fillRect(0, 0, S, S);
  for (let y = 0; y < S; y++) {
    const a = 0.04 + hash2(y, 3.1) * 0.09;
    ctx.fillStyle = y % 2 === 0 ? `rgba(255,255,255,${a})` : `rgba(30,41,59,${a * 0.7})`;
    ctx.fillRect(0, y, S, 1);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createFabricTexture1024(baseHex: string, maxAnisotropy: number): THREE.CanvasTexture {
  const S = 1024;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, S, S);
  for (let y = 0; y < S; y += 6) {
    ctx.fillStyle = y % 12 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.035)';
    ctx.fillRect(0, y, S, 3);
  }
  for (let x = 0; x < S; x += 6) {
    ctx.fillStyle = x % 12 === 0 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.025)';
    ctx.fillRect(x, 0, 3, S);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createSignTexture(
  title: string,
  subtitle: string,
  accentHex: string,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, 1024, 256);
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 1016, 248);

  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 0, 42, 256);

  ctx.fillStyle = '#0F172A';
  ctx.font = '800 72px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, 78, 98);

  ctx.fillStyle = '#475569';
  ctx.font = '600 40px "DM Sans", system-ui, sans-serif';
  ctx.fillText(subtitle, 78, 178);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createNameTagTexture(
  name: string,
  sub: string,
  bgHex: string,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 128);

  ctx.fillStyle = bgHex;
  ctx.beginPath();
  ctx.roundRect(10, 10, 492, 108, 26);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.34)';
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 40px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(name.slice(0, 20), 256, 62);

  ctx.fillStyle = 'rgba(241,245,249,0.88)';
  ctx.font = '600 25px "DM Sans", system-ui, sans-serif';
  ctx.fillText(sub.slice(0, 28), 256, 98);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export interface LiveEcgScreen {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
  update: (rhythm: CardiacRhythm, hr: number, spo2: number, timeSec: number) => void;
}

export function createLiveEcgScreen(maxAnisotropy: number): LiveEcgScreen {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 296;
  const ctx = canvas.getContext('2d')!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;

  let lastDraw = 0;

  const update = (rhythm: CardiacRhythm, hr: number, spo2: number, timeSec: number) => {
    if (timeSec - lastDraw < 0.08) return;
    lastDraw = timeSec;
    const info = RHYTHM_INFO[rhythm];

    // Match reference Image 2 clinical dark-blue/slate monitor UI
    ctx.fillStyle = '#071422';
    ctx.fillRect(0, 0, 512, 296);

    ctx.strokeStyle = 'rgba(56,189,248,0.16)';
    ctx.lineWidth = 2;
    for (let x = 0; x < 512; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 296);
      ctx.stroke();
    }
    for (let y = 0; y < 296; y += 48) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(512, y);
      ctx.stroke();
    }

    ctx.fillStyle = info.color;
    ctx.font = '700 28px "IBM Plex Mono", monospace';
    ctx.fillText(info.short.slice(0, 14), 18, 42);
    ctx.fillStyle = '#38BDF8';
    ctx.fillText(`SpO2 ${Math.round(spo2)}%`, 320, 42);

    ctx.beginPath();
    ctx.strokeStyle = info.color;
    ctx.lineWidth = 5;
    const midY = 148;
    for (let i = 0; i <= 72; i++) {
      const px = 16 + (i / 72) * 480;
      const t = timeSec * 2.3 + i * 0.13;
      let dy = 0;
      if (rhythm === 'ASYSTOLE') {
        dy = Math.sin(t * 2) * 2.2;
      } else if (rhythm === 'VF') {
        dy = Math.sin(t * 10) * 32 + Math.cos(t * 17) * 24;
      } else if (rhythm === 'PVT') {
        dy = Math.sin(t * 11.5) * 44 + Math.sin(t * 23) * 12;
      } else {
        const rate = rhythm === 'SVT' ? 2.6 : rhythm === 'BRADY' ? 0.55 : 1.1;
        const p = (t * rate) % 1;
        if (p > 0.25 && p < 0.34) dy = -12;
        else if (p >= 0.4 && p < 0.44) dy = 16;
        else if (p >= 0.44 && p < 0.48) dy = -60;
        else if (p >= 0.48 && p < 0.53) dy = 28;
        else if (rhythm === 'STEMI' && p >= 0.53 && p < 0.65) dy = -22;
        else if (p >= 0.66 && p < 0.78) dy = -14;
      }
      if (i === 0) ctx.moveTo(px, midY + dy);
      else ctx.lineTo(px, midY + dy);
    }
    ctx.stroke();

    ctx.fillStyle = '#F8FAFC';
    ctx.font = '700 40px "IBM Plex Mono", monospace';
    ctx.fillText(hr > 0 ? `FC ${Math.round(hr)}` : 'FC --', 18, 268);
    if (info.arrest) {
      ctx.fillStyle = '#EF4444';
      ctx.fillText('CODE BLUE', 260, 268);
    }

    texture.needsUpdate = true;
  };

  return { canvas, ctx, texture, update };
}

export function createSoftShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 118);
  grad.addColorStop(0, 'rgba(15,28,44,0.48)');
  grad.addColorStop(0.55, 'rgba(15,28,44,0.18)');
  grad.addColorStop(1, 'rgba(15,28,44,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
