import type { PatientSpriteId, ScrubColor } from '../shared/types';

export const ASSET_URLS = {
  lobbyBg: '/src/assets/images/lobby_hospital_bg_1798308148436.jpg',
  doctorMale: '/src/assets/images/doctor_male_sprite_1798308146147.jpg',
  patientMale: '/src/assets/images/patient_male_sprite_1798308146693.jpg',
  patientFemale: '/src/assets/images/patient_female_sprite_1798308147875.jpg',
  patientElderly: '/src/assets/images/patient_elderly_sprite_1798308149125.jpg',
};

export interface ProcessedSprite {
  canvas: HTMLCanvasElement;
  portraitDataUrl: string;
  aspect: number;
}

const doctorCache = new Map<ScrubColor, ProcessedSprite>();
const patientCache = new Map<PatientSpriteId, ProcessedSprite>();
let loadingPromise: Promise<void> | null = null;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(e);
    img.src = src;
  });
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
    else if (max === gn) h = ((bn - rn) / d + 2) / 6;
    else h = ((rn - gn) / d + 4) / 6;
  }
  return [h * 360, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hn = ((h % 360) + 360) % 360 / 360;
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue2rgb = (t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  return [
    Math.round(hue2rgb(hn + 1 / 3) * 255),
    Math.round(hue2rgb(hn) * 255),
    Math.round(hue2rgb(hn - 1 / 3) * 255),
  ];
}

/**
 * Flood-fills pure white exterior pixels from all 4 borders so the doctor's white coat
 * remains 100% opaque while the background becomes crisply transparent.
 */
function removeExteriorWhite(
  img: HTMLImageElement,
  scrubTint?: ScrubColor,
  targetHeight = 520
): ProcessedSprite {
  const scale = targetHeight / img.height;
  const w = Math.round(img.width * scale);
  const h = targetHeight;

  const work = document.createElement('canvas');
  work.width = w;
  work.height = h;
  const ctx = work.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, w, h);

  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;

  const isBgCandidate = (idx: number): boolean => {
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    // Pure or nearly pure white/off-white exterior
    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    return minC > 228 && maxC - minC < 18;
  };

  const visited = new Uint8Array(w * h);
  const stack: number[] = [];

  const pushIfBg = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const p = y * w + x;
    if (visited[p]) return;
    if (isBgCandidate(p * 4)) {
      visited[p] = 1;
      stack.push(p);
    }
  };

  for (let x = 0; x < w; x++) {
    pushIfBg(x, 0);
    pushIfBg(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    pushIfBg(0, y);
    pushIfBg(w - 1, y);
  }

  while (stack.length > 0) {
    const p = stack.pop()!;
    const x = p % w;
    const y = (p - x) / w;
    data[p * 4 + 3] = 0;
    pushIfBg(x + 1, y);
    pushIfBg(x - 1, y);
    pushIfBg(x, y + 1);
    pushIfBg(x, y - 1);
  }

  // Soft 1px edge feathering on pixels adjacent to removed background
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      if (visited[p]) continue;
      const idx = p * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const lum = (r + g + b) / 3;
      const adjBg =
        visited[p - 1] || visited[p + 1] || visited[p - w] || visited[p + w];
      if (adjBg && lum > 205) {
        data[idx + 3] = Math.round(Math.max(0, 255 - (lum - 205) * 4.5));
      }
    }
  }

  // Optional realistic scrub-uniform recolor (only affects saturated teal scrub pixels!)
  if (scrubTint && scrubTint !== 'teal') {
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 40) continue;
      const [hue, sat, lum] = rgbToHsl(data[i], data[i + 1], data[i + 2]);
      // Doctor's original scrubs are teal/cyan-green around hue 155..205
      if (hue >= 152 && hue <= 208 && sat > 0.22 && lum > 0.14 && lum < 0.62) {
        let newHue = hue;
        let newSat = sat;
        let newLum = lum;
        if (scrubTint === 'navy') {
          newHue = hue + 36;
          newSat = Math.min(0.7, sat * 1.1);
          newLum = lum * 0.92;
        } else if (scrubTint === 'burgundy') {
          newHue = 348 + (hue - 180) * 0.3;
          newSat = Math.min(0.68, sat * 1.15);
          newLum = lum * 0.88;
        } else if (scrubTint === 'slate') {
          newHue = 215;
          newSat = sat * 0.18;
          newLum = lum * 0.95;
        }
        const [nr, ng, nb] = hslToRgb(newHue, newSat, newLum);
        data[i] = nr;
        data[i + 1] = ng;
        data[i + 2] = nb;
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);

  // Compute tight bounding box
  let minX = w;
  let minY = h;
  let maxX = 0;
  let maxY = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] > 20) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  const cw = Math.max(1, maxX - minX + 1);
  const ch = Math.max(1, maxY - minY + 1);
  const cropped = document.createElement('canvas');
  cropped.width = cw;
  cropped.height = ch;
  cropped.getContext('2d')!.drawImage(work, minX, minY, cw, ch, 0, 0, cw, ch);

  // Upper bust/face portrait crop for beds & triage clipboard
  const pCanvas = document.createElement('canvas');
  pCanvas.width = 160;
  pCanvas.height = 160;
  const pCtx = pCanvas.getContext('2d')!;
  const cropSide = Math.min(cw, ch * 0.42);
  const sx = (cw - cropSide) / 2;
  const sy = 0;
  pCtx.drawImage(cropped, sx, sy, cropSide, cropSide, 0, 0, 160, 160);

  return {
    canvas: cropped,
    portraitDataUrl: pCanvas.toDataURL('image/png'),
    aspect: cw / ch,
  };
}

export function ensureSpritesLoaded(): Promise<void> {
  if (loadingPromise) return loadingPromise;
  loadingPromise = (async () => {
    try {
      const [docImg, pMale, pFemale, pElderly] = await Promise.all([
        loadImage(ASSET_URLS.doctorMale),
        loadImage(ASSET_URLS.patientMale),
        loadImage(ASSET_URLS.patientFemale),
        loadImage(ASSET_URLS.patientElderly),
      ]);

      doctorCache.set('teal', removeExteriorWhite(docImg, 'teal', 460));
      doctorCache.set('navy', removeExteriorWhite(docImg, 'navy', 460));
      doctorCache.set('burgundy', removeExteriorWhite(docImg, 'burgundy', 460));
      doctorCache.set('slate', removeExteriorWhite(docImg, 'slate', 460));

      patientCache.set('patient_male', removeExteriorWhite(pMale, undefined, 450));
      patientCache.set('patient_female', removeExteriorWhite(pFemale, undefined, 440));
      patientCache.set('patient_elderly', removeExteriorWhite(pElderly, undefined, 445));
    } catch (err) {
      console.warn('Errore caricamento sprite realistici:', err);
    }
  })();
  return loadingPromise;
}

export function getDoctorSprite(color: ScrubColor): ProcessedSprite | null {
  return doctorCache.get(color) || doctorCache.get('teal') || null;
}

export function getPatientSprite(id: PatientSpriteId): ProcessedSprite | null {
  return patientCache.get(id) || patientCache.get('patient_male') || null;
}
