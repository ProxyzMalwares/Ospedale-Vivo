import {
  AMBULANCE_ENTRY,
  BEDS,
  ITEMS,
  RECEPTION_DESK,
  RHYTHM_INFO,
  ROOMS,
  SCRUB_COLORS,
  STATIONS,
  TRIAGE_INFO,
  WALLS,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../shared/hospitalData';
import type {
  BedDef,
  ItemType,
  Patient,
  Player,
  StationDef,
  WorldState,
} from '../shared/types';
import { getDoctorSprite, getPatientSprite } from './spriteProcessor';

export interface InteractionTarget {
  kind: 'patient_checkin' | 'bed' | 'station';
  id: string;
  label: string;
  sublabel?: string;
  x: number;
  y: number;
}

export interface RenderOptions {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  cameraX: number;
  cameraY: number;
  zoom: number;
  world: WorldState;
  localPlayerId: string;
  timeSec: number;
  nearestTarget: InteractionTarget | null;
  walkTarget: { x: number; y: number } | null;
}

// Pre-render static hospital floor/architecture onto an offscreen canvas for silky 60fps
let staticMapCanvas: HTMLCanvasElement | null = null;

function getStaticMap(): HTMLCanvasElement {
  if (staticMapCanvas) return staticMapCanvas;
  const c = document.createElement('canvas');
  c.width = WORLD_WIDTH;
  c.height = WORLD_HEIGHT;
  const ctx = c.getContext('2d')!;

  // Exterior surrounding apron
  ctx.fillStyle = '#0F1820';
  ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

  // Ambulance driveway bay at bottom-left entrance
  ctx.fillStyle = '#1E293B';
  ctx.fillRect(140, 1120, 250, 60);
  ctx.strokeStyle = '#F59E0B';
  ctx.lineWidth = 3;
  ctx.setLineDash([12, 10]);
  ctx.strokeRect(156, 1130, 218, 42);
  ctx.setLineDash([]);

  // Render each room's realistic tiled floor
  for (const r of ROOMS) {
    ctx.save();
    ctx.fillStyle = r.floorColor;
    ctx.fillRect(r.x, r.y, r.w, r.h);

    // Subtle ceramic tile grid
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.065)';
    ctx.lineWidth = 1;
    const ts = r.tileSize;
    for (let x = r.x; x <= r.x + r.w; x += ts) {
      ctx.beginPath();
      ctx.moveTo(x, r.y);
      ctx.lineTo(x, r.y + r.h);
      ctx.stroke();
    }
    for (let y = r.y; y <= r.y + r.h; y += ts) {
      ctx.beginPath();
      ctx.moveTo(r.x, y);
      ctx.lineTo(r.x + r.w, y);
      ctx.stroke();
    }

    // Subtle overhead soft fluorescent light sheen
    const grad = ctx.createRadialGradient(
      r.x + r.w / 2,
      r.y + r.h / 2,
      20,
      r.x + r.w / 2,
      r.y + r.h / 2,
      Math.max(r.w, r.h) * 0.6
    );
    grad.addColorStop(0, 'rgba(255,255,255,0.28)');
    grad.addColorStop(1, 'rgba(15,23,42,0.04)');
    ctx.fillStyle = grad;
    ctx.fillRect(r.x, r.y, r.w, r.h);

    // Inner colored room zone border strip
    ctx.strokeStyle = r.accentColor + '40';
    ctx.lineWidth = 3;
    ctx.strokeRect(r.x + 12, r.y + 12, r.w - 24, r.h - 24);

    // Clean room floor signage
    if (r.type !== 'corridor') {
      ctx.fillStyle = '#0F172A';
      ctx.globalAlpha = 0.78;
      ctx.font = '700 18px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(r.name, r.x + 24, r.y + 42);
      ctx.globalAlpha = 0.52;
      ctx.font = '500 12px "DM Sans", sans-serif';
      ctx.fillText(r.subtitle, r.x + 24, r.y + 60);
      ctx.globalAlpha = 1;
    } else {
      // Corridor directional lane guide lines
      ctx.strokeStyle = 'rgba(13, 148, 136, 0.22)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(90, 560);
      ctx.lineTo(1830, 560);
      ctx.stroke();

      ctx.fillStyle = 'rgba(15,23,42,0.34)';
      ctx.font = '600 14px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('← Shock Room & Accettazione', 380, 545);
      ctx.fillText('Cardiologia · Attrezzature & Farmacia', 960, 545);
      ctx.fillText('Sala Traumi & Medicina →', 1540, 545);
    }

    ctx.restore();
  }

  // Sliding door threshold mats
  const doorThresholds = [
    { x: 260, y: 412, w: 160, h: 16, color: '#DC2626' },
    { x: 880, y: 412, w: 160, h: 16, color: '#0284C7' },
    { x: 1500, y: 412, w: 160, h: 16, color: '#D97706' },
    { x: 200, y: 696, w: 180, h: 16, color: '#0D9488' },
    { x: 640, y: 696, w: 180, h: 16, color: '#DC2626' },
    { x: 1070, y: 696, w: 180, h: 16, color: '#7C3AED' },
    { x: 1540, y: 696, w: 180, h: 16, color: '#059669' },
  ];
  for (const d of doorThresholds) {
    ctx.fillStyle = '#CBD5E1';
    ctx.fillRect(d.x, d.y, d.w, d.h);
    ctx.fillStyle = d.color + '80';
    ctx.fillRect(d.x, d.y + 6, d.w, 4);
  }

  // Ambulance entrance threshold
  ctx.fillStyle = '#0D9488';
  ctx.fillRect(205, 1118, 120, 18);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 11px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('INGRESSO PS', 265, 1131);

  // Waiting room chairs in Accettazione
  for (let i = 0; i < 4; i++) {
    const cx = 100 + i * 44;
    const cy = 1048;
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.roundRect(cx, cy, 34, 34, 6);
    ctx.fill();
    ctx.fillStyle = '#0D9488';
    ctx.beginPath();
    ctx.roundRect(cx + 3, cy + 16, 28, 15, 4);
    ctx.fill();
  }

  // Decorative plants in corners
  const plants = [
    { x: 465, y: 1075 },
    { x: 100, y: 745 },
    { x: 1815, y: 1075 },
    { x: 960, y: 455 },
  ];
  for (const pl of plants) {
    ctx.fillStyle = 'rgba(15,23,42,0.16)';
    ctx.beginPath();
    ctx.ellipse(pl.x, pl.y + 8, 20, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#78716C';
    ctx.beginPath();
    ctx.arc(pl.x, pl.y, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#15803D';
    for (let a = 0; a < 6; a++) {
      const ang = (a / 6) * Math.PI * 2;
      ctx.beginPath();
      ctx.ellipse(
        pl.x + Math.cos(ang) * 11,
        pl.y + Math.sin(ang) * 10 - 3,
        9,
        5,
        ang,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }
    ctx.fillStyle = '#22C55E';
    ctx.beginPath();
    ctx.arc(pl.x, pl.y - 4, 6, 0, Math.PI * 2);
    ctx.fill();
  }

  // Reception Desk (manual check-in counter)
  ctx.save();
  ctx.fillStyle = 'rgba(15,23,42,0.18)';
  ctx.fillRect(RECEPTION_DESK.x + 6, RECEPTION_DESK.y + 8, RECEPTION_DESK.w, RECEPTION_DESK.h);
  ctx.fillStyle = '#1E293B';
  ctx.beginPath();
  ctx.roundRect(RECEPTION_DESK.x, RECEPTION_DESK.y, RECEPTION_DESK.w, RECEPTION_DESK.h, 8);
  ctx.fill();
  // Polished teal stone top
  ctx.fillStyle = '#F8FAFC';
  ctx.beginPath();
  ctx.roundRect(RECEPTION_DESK.x + 4, RECEPTION_DESK.y + 4, RECEPTION_DESK.w - 8, 18, 4);
  ctx.fill();
  ctx.fillStyle = '#0D9488';
  ctx.fillRect(RECEPTION_DESK.x + 12, RECEPTION_DESK.y + RECEPTION_DESK.h - 10, RECEPTION_DESK.w - 24, 6);
  // Computer monitors on desk
  for (const mx of [RECEPTION_DESK.x + 56, RECEPTION_DESK.x + 190]) {
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(mx, RECEPTION_DESK.y + 12, 42, 22);
    ctx.fillStyle = '#0EA5E9';
    ctx.fillRect(mx + 3, RECEPTION_DESK.y + 15, 36, 16);
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 12px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('CHECK-IN MANUALE', RECEPTION_DESK.x + RECEPTION_DESK.w / 2, RECEPTION_DESK.y + 34);
  ctx.restore();

  // Architectural Walls & Glass Partitions
  for (const w of WALLS) {
    ctx.save();
    // Cast drop shadow
    ctx.fillStyle = 'rgba(15, 23, 42, 0.14)';
    ctx.fillRect(w.x + 4, w.y + 6, w.w, w.h);

    if (w.isGlass) {
      ctx.fillStyle = 'rgba(186, 230, 253, 0.55)';
      ctx.fillRect(w.x, w.y + 3, w.w, w.h - 6);
      ctx.fillStyle = '#475569';
      ctx.fillRect(w.x, w.y, w.w, 3);
      ctx.fillRect(w.x, w.y + w.h - 3, w.w, 3);
      // Vertical aluminum mullions
      for (let mx = w.x; mx <= w.x + w.w; mx += 72) {
        ctx.fillStyle = '#334155';
        ctx.fillRect(mx, w.y, 4, w.h);
      }
    } else {
      ctx.fillStyle = '#1E293B';
      ctx.fillRect(w.x, w.y, w.w, w.h);
      ctx.fillStyle = '#334155';
      ctx.fillRect(w.x + 2, w.y + 2, Math.max(0, w.w - 4), Math.max(0, w.h - 8));
    }
    ctx.restore();
  }

  // Static medical stations (equipment racks & pharmacy cabinets)
  for (const st of STATIONS) {
    drawStationBase(ctx, st);
  }

  staticMapCanvas = c;
  return c;
}

function drawStationBase(ctx: CanvasRenderingContext2D, st: StationDef) {
  ctx.save();
  ctx.fillStyle = 'rgba(15,23,42,0.16)';
  ctx.beginPath();
  ctx.roundRect(st.x + 5, st.y + 7, st.w, st.h, 10);
  ctx.fill();

  const isEq = st.kind === 'equipment';
  ctx.fillStyle = isEq ? '#1E293B' : '#312E81';
  ctx.beginPath();
  ctx.roundRect(st.x, st.y, st.w, st.h, 10);
  ctx.fill();

  ctx.fillStyle = isEq ? '#F8FAFC' : '#F5F3FF';
  ctx.beginPath();
  ctx.roundRect(st.x + 5, st.y + 5, st.w - 10, st.h - 16, 6);
  ctx.fill();

  // Accent stripe
  ctx.fillStyle = isEq ? '#DC2626' : '#7C3AED';
  ctx.fillRect(st.x + 12, st.y + st.h - 10, st.w - 24, 5);

  // Miniature equipment/vials on top of cabinet
  const count = Math.min(st.items.length, 6);
  if (st.w > st.h) {
    const gap = (st.w - 30) / count;
    for (let i = 0; i < count; i++) {
      const it = ITEMS[st.items[i]];
      const ix = st.x + 22 + i * gap;
      const iy = st.y + 15;
      ctx.fillStyle = it.color;
      ctx.beginPath();
      ctx.roundRect(ix, iy, 28, 28, 5);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 8px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(it.shortLabel.slice(0, 4).toUpperCase(), ix + 14, iy + 18);
    }
  } else {
    const gap = (st.h - 26) / Math.min(st.items.length, 4);
    for (let i = 0; i < Math.min(st.items.length, 4); i++) {
      const it = ITEMS[st.items[i]];
      const ix = st.x + 18;
      const iy = st.y + 12 + i * gap;
      ctx.fillStyle = it.color;
      ctx.beginPath();
      ctx.roundRect(ix, iy, 32, 18, 4);
      ctx.fill();
    }
  }

  // Station label plaque below/above
  ctx.fillStyle = '#0F172A';
  ctx.font = '700 11px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(st.label, st.x + st.w / 2, st.y + st.h + 17);
  ctx.restore();
}

function drawMiniEcgWave(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  rhythm: Patient['rhythm'],
  timeSec: number
) {
  const info = RHYTHM_INFO[rhythm];
  ctx.save();
  // Monitor housing
  ctx.fillStyle = '#0F172A';
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 6);
  ctx.fill();
  ctx.strokeStyle = info.arrest ? '#EF4444' : '#334155';
  ctx.lineWidth = info.arrest ? 2 : 1;
  ctx.stroke();

  // Inner dark screen
  ctx.fillStyle = '#020617';
  ctx.fillRect(x + 4, y + 4, w - 8, h - 14);

  ctx.beginPath();
  ctx.strokeStyle = info.color;
  ctx.lineWidth = 1.6;
  const midY = y + (h - 14) / 2 + 4;
  const samples = 38;
  for (let i = 0; i <= samples; i++) {
    const px = x + 6 + (i / samples) * (w - 12);
    const t = timeSec * 2.2 + i * 0.16;
    let dy = 0;
    if (rhythm === 'ASYSTOLE') {
      dy = Math.sin(t * 1.4) * 0.7;
    } else if (rhythm === 'VF') {
      dy = Math.sin(t * 9.5) * 6 + Math.sin(t * 15.2) * 4.5 + Math.cos(t * 21.1) * 2.5;
    } else if (rhythm === 'PVT') {
      dy = Math.sin(t * 11) * 8.5 + Math.sin(t * 22) * 2;
    } else {
      const rate = rhythm === 'SVT' ? 2.4 : rhythm === 'BRADY' ? 0.55 : 1.05;
      const p = (t * rate) % 1;
      if (p > 0.3 && p < 0.36) dy = -2.5;
      else if (p >= 0.42 && p < 0.45) dy = 3;
      else if (p >= 0.45 && p < 0.49) dy = -11;
      else if (p >= 0.49 && p < 0.53) dy = 5;
      else if (rhythm === 'STEMI' && p >= 0.53 && p < 0.64) dy = -4.2;
      else if (p >= 0.65 && p < 0.76) dy = -3;
    }
    if (i === 0) ctx.moveTo(px, midY + dy);
    else ctx.lineTo(px, midY + dy);
  }
  ctx.stroke();

  ctx.fillStyle = info.color;
  ctx.font = '700 8px "IBM Plex Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText(info.short.slice(0, 10), x + w / 2, y + h - 3);
  ctx.restore();
}

function drawBed(
  ctx: CanvasRenderingContext2D,
  bed: BedDef,
  occupant: Patient | undefined,
  timeSec: number,
  isHighlighted: boolean
) {
  ctx.save();
  // Drop shadow
  ctx.fillStyle = 'rgba(15,23,42,0.16)';
  ctx.beginPath();
  ctx.roundRect(bed.x + 6, bed.y + 8, bed.w, bed.h, 10);
  ctx.fill();

  // Steel bed frame
  ctx.fillStyle = isHighlighted ? '#0D9488' : '#334155';
  ctx.beginPath();
  ctx.roundRect(bed.x - 3, bed.y - 3, bed.w + 6, bed.h + 6, 12);
  ctx.fill();

  // Mattress
  ctx.fillStyle = '#F8FAFC';
  ctx.beginPath();
  ctx.roundRect(bed.x, bed.y, bed.w, bed.h, 9);
  ctx.fill();

  // Pillow
  ctx.fillStyle = '#E2E8F0';
  ctx.beginPath();
  ctx.roundRect(bed.x + 8, bed.y + 16, 36, bed.h - 32, 6);
  ctx.fill();

  // Hospital blanket
  const blanketColor =
    bed.roomType === 'shock'
      ? '#FCA5A5'
      : bed.roomType === 'trauma'
      ? '#FCD34D'
      : bed.roomType === 'cardio'
      ? '#7DD3FC'
      : '#6EE7B7';

  // Side rails
  ctx.fillStyle = '#94A3B8';
  ctx.fillRect(bed.x + 36, bed.y - 4, 82, 4);
  ctx.fillRect(bed.x + 36, bed.y + bed.h, 82, 4);

  // IV Stand next to bed head
  ctx.fillStyle = '#64748B';
  ctx.beginPath();
  ctx.arc(bed.x - 16, bed.y + 18, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = occupant?.ivGiven ? '#38BDF8' : '#E2E8F0';
  ctx.beginPath();
  ctx.roundRect(bed.x - 21, bed.y + 9, 10, 14, 3);
  ctx.fill();

  // Draw realistic patient lying in bed!
  if (occupant && occupant.status !== 'WALKING_TO_BED') {
    const breath = occupant.hasPulse ? Math.sin(timeSec * 2.6) * 1.6 : 0;
    const sprite = getPatientSprite(occupant.sprite);

    // Subtle blanket body volume
    ctx.fillStyle = blanketColor;
    ctx.beginPath();
    ctx.roundRect(bed.x + 56, bed.y + 10 - breath * 0.4, bed.w - 64, bed.h - 20 + breath * 0.8, 8);
    ctx.fill();
    // Folded white top edge of sheet
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(bed.x + 56, bed.y + 12, 14, bed.h - 24);

    // ECG chest electrode dots when attached!
    if (occupant.ecgAttached) {
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(bed.x + 62, bed.y + 30);
      ctx.lineTo(bed.x + bed.w + 14, bed.y + 22);
      ctx.stroke();
      ctx.fillStyle = '#0EA5E9';
      ctx.beginPath();
      ctx.arc(bed.x + 61, bed.y + 30, 3.5, 0, Math.PI * 2);
      ctx.arc(bed.x + 61, bed.y + 56, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Realistic patient portrait head resting on the pillow!
    if (sprite) {
      ctx.save();
      const headCx = bed.x + 34;
      const headCy = bed.y + bed.h / 2;
      ctx.beginPath();
      ctx.arc(headCx, headCy, 25, 0, Math.PI * 2);
      ctx.clip();
      // Draw upper face crop from the realistic generated illustration
      ctx.drawImage(sprite.canvas, 0, 0, sprite.canvas.width, sprite.canvas.height * 0.34, headCx - 29, headCy - 27, 58, 56);
      ctx.restore();

      // Subtle rim + oxygen mask if applied
      ctx.strokeStyle = occupant.hasPulse ? 'rgba(15,23,42,0.22)' : 'rgba(220,38,38,0.85)';
      ctx.lineWidth = occupant.hasPulse ? 1.5 : 2.5;
      ctx.beginPath();
      ctx.arc(bed.x + 34, bed.y + bed.h / 2, 25, 0, Math.PI * 2);
      ctx.stroke();

      if (occupant.oxygenGiven) {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.55)';
        ctx.beginPath();
        ctx.ellipse(bed.x + 34, bed.y + bed.h / 2 + 12, 10, 8, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Attached ECG Monitor cart right next to bed!
    if (occupant.ecgAttached) {
      drawMiniEcgWave(ctx, bed.x + bed.w + 8, bed.y + 2, 74, 46, occupant.rhythm, timeSec);
    }

    // Placed Defibrillator cart right next to bed!
    if (occupant.defibPlaced) {
      ctx.fillStyle = '#DC2626';
      ctx.beginPath();
      ctx.roundRect(bed.x + bed.w + 10, bed.y + 54, 46, 32, 5);
      ctx.fill();
      ctx.fillStyle = '#FEF08A';
      ctx.font = '700 9px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText('DEFIB', bed.x + bed.w + 33, bed.y + 73);
    }

    // Patient status banner above bed
    const isArrest = RHYTHM_INFO[occupant.rhythm].arrest && occupant.status === 'IN_BED';
    const pulseAlpha = isArrest ? 0.72 + Math.sin(timeSec * 8) * 0.28 : 1;
    ctx.globalAlpha = pulseAlpha;
    const tagBg =
      occupant.status === 'STABILIZED'
        ? '#059669'
        : occupant.status === 'DECEASED'
        ? '#475569'
        : isArrest
        ? '#DC2626'
        : occupant.ecgAttached
        ? '#0F172A'
        : '#B45309';
    ctx.fillStyle = tagBg;
    ctx.beginPath();
    ctx.roundRect(bed.x + 4, bed.y - 29, bed.w - 8, 22, 6);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 10.5px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    const statusLabel =
      occupant.status === 'STABILIZED'
        ? `${occupant.name.split(' ')[0]} · STABILE`
        : occupant.status === 'DECEASED'
        ? `${occupant.name.split(' ')[0]} · DECEDUTO`
        : !occupant.ecgAttached
        ? `${occupant.name.split(' ')[0]} · COLLEGA ECG`
        : isArrest
        ? `${occupant.name.split(' ')[0]} · ${RHYTHM_INFO[occupant.rhythm].short}`
        : occupant.name;
    ctx.fillText(statusLabel, bed.x + bed.w / 2, bed.y - 14);
    ctx.globalAlpha = 1;

    // Stability mini bar
    ctx.fillStyle = 'rgba(15,23,42,0.75)';
    ctx.fillRect(bed.x + 6, bed.y + bed.h + 8, bed.w - 12, 6);
    ctx.fillStyle =
      occupant.stability > 65 ? '#10B981' : occupant.stability > 35 ? '#F59E0B' : '#EF4444';
    ctx.fillRect(
      bed.x + 6,
      bed.y + bed.h + 8,
      Math.max(2, ((bed.w - 12) * occupant.stability) / 100),
      6
    );
  } else {
    // Empty bed folded blanket
    ctx.fillStyle = blanketColor + 'AA';
    ctx.beginPath();
    ctx.roundRect(bed.x + 62, bed.y + 10, bed.w - 72, bed.h - 20, 8);
    ctx.fill();
    ctx.fillStyle = '#475569';
    ctx.font = '600 11px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${bed.id} · Libero`, bed.x + bed.w / 2 + 12, bed.y + bed.h / 2 + 4);
  }

  // Bed label under frame
  ctx.fillStyle = '#334155';
  ctx.font = '600 10px "DM Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(bed.label, bed.x + bed.w / 2, bed.y + bed.h + 28);

  ctx.restore();
}

function drawRealisticPerson(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  sprite: ReturnType<typeof getDoctorSprite>,
  heightPx: number,
  facing: number,
  walking: boolean,
  timeSec: number,
  name: string,
  subtitle: string,
  accentHex: string,
  heldItems: ItemType[] = [],
  triageBadge?: string
) {
  ctx.save();
  const bob = walking ? Math.abs(Math.sin(timeSec * 12)) * 5.5 : Math.sin(timeSec * 2.1 + x * 0.05) * 1.1;
  const tilt = walking ? Math.sin(timeSec * 12) * 0.04 : 0;

  // Soft realistic contact shadow on hospital floor
  ctx.fillStyle = 'rgba(15, 23, 42, 0.24)';
  ctx.beginPath();
  ctx.ellipse(x, y + 2, 23, 8.5, 0, 0, Math.PI * 2);
  ctx.fill();

  if (sprite) {
    const drawH = heightPx;
    const drawW = drawH * sprite.aspect;
    ctx.save();
    ctx.translate(x, y - bob);
    ctx.rotate(tilt);
    ctx.scale(facing < 0 ? -1 : 1, 1);
    ctx.drawImage(sprite.canvas, -drawW / 2, -drawH, drawW, drawH);
    ctx.restore();
  } else {
    // Graceful silhouette fallback while image loads
    ctx.fillStyle = accentHex;
    ctx.beginPath();
    ctx.roundRect(x - 16, y - 62, 32, 48, 8);
    ctx.fill();
  }

  // Carried equipment miniature beside doctor's hand!
  if (heldItems.length > 0) {
    heldItems.forEach((item, idx) => {
      const def = ITEMS[item];
      const ix = x + (facing < 0 ? -34 : 18) + idx * 14 * (facing < 0 ? -1 : 1);
      const iy = y - 48 - bob + idx * 6;
      ctx.fillStyle = '#0F172A';
      ctx.beginPath();
      ctx.roundRect(ix - 12, iy - 12, 24, 24, 5);
      ctx.fill();
      ctx.fillStyle = def.color;
      ctx.beginPath();
      ctx.roundRect(ix - 9, iy - 9, 18, 18, 3);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 6.5px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(def.shortLabel.slice(0, 3).toUpperCase(), ix, iy + 2.5);
    });
  }

  // Clean unboxed-feel dark translucent name plaque floating above head
  const topY = y - heightPx - 20 - bob;
  ctx.font = '700 11px "Plus Jakarta Sans", sans-serif';
  const tw = Math.max(ctx.measureText(name).width + 18, 64);
  ctx.fillStyle = triageBadge ? triageBadge : 'rgba(11, 18, 24, 0.84)';
  ctx.beginPath();
  ctx.roundRect(x - tw / 2, topY - 12, tw, 20, 6);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.fillText(name, x, topY + 2);

  if (subtitle) {
    ctx.font = '600 9.5px "DM Sans", sans-serif';
    ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
    ctx.fillText(subtitle, x, topY + 18);
  }

  ctx.restore();
}

export function computeNearestTarget(
  player: Player,
  world: WorldState
): InteractionTarget | null {
  const candidates: Array<InteractionTarget & { dist: number }> = [];

  // 1. Waiting check-in patients (HIGHEST priority near reception!)
  const waiting = Object.values(world.patients).filter((p) => p.status === 'WAITING_CHECKIN');
  for (const p of waiting) {
    const d = Math.hypot(player.x - p.x, player.y - (p.y - 30));
    const deskDist = Math.hypot(player.x - RECEPTION_DESK.interactX, player.y - RECEPTION_DESK.interactY);
    const effDist = Math.min(d, deskDist);
    if (effDist < 145) {
      candidates.push({
        kind: 'patient_checkin',
        id: p.id,
        label: `Check-In: ${p.name}`,
        sublabel: 'Premi E per triage manuale',
        x: p.x,
        y: p.y - 108,
        dist: effDist - (deskDist < 120 ? 20 : 0),
      });
    }
  }

  // 2. Hospital beds (empty or occupied)
  for (const b of BEDS) {
    const occupant = Object.values(world.patients).find(
      (p) =>
        p.bedId === b.id &&
        (p.status === 'IN_BED' || p.status === 'STABILIZED' || p.status === 'WALKING_TO_BED')
    );
    const d = Math.hypot(player.x - (b.x + b.w / 2), player.y - (b.y + b.h / 2));
    if (d < 145 && occupant) {
      candidates.push({
        kind: 'bed',
        id: b.id,
        label: occupant.ecgAttached
          ? `Monitor ECG · ${occupant.name}`
          : `Valuta / Collega ECG · ${occupant.name}`,
        sublabel: 'Premi E per aprire console clinica',
        x: b.x + b.w / 2,
        y: b.y - 42,
        dist: d,
      });
    }
  }

  // 3. Equipment & Pharmacy stations
  for (const st of STATIONS) {
    const cx = st.x + st.w / 2;
    const cy = st.y + st.h / 2;
    const d = Math.hypot(player.x - cx, player.y - cy);
    if (d < 155) {
      candidates.push({
        kind: 'station',
        id: st.id,
        label: st.label,
        sublabel: 'Premi E per prelevare presidi o farmaci',
        x: cx,
        y: st.y - 24,
        dist: d,
      });
    }
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.dist - b.dist);
  const top = candidates[0];
  return { kind: top.kind, id: top.id, label: top.label, sublabel: top.sublabel, x: top.x, y: top.y };
}

export function renderHospitalScene(opts: RenderOptions) {
  const { ctx, width, height, cameraX, cameraY, zoom, world, localPlayerId, timeSec, nearestTarget, walkTarget } = opts;
  ctx.save();
  ctx.fillStyle = '#0B1218';
  ctx.fillRect(0, 0, width, height);

  ctx.translate(width / 2, height / 2);
  ctx.scale(zoom, zoom);
  ctx.translate(-cameraX, -cameraY);

  // 1. Static hospital architecture canvas
  const map = getStaticMap();
  ctx.drawImage(map, 0, 0);

  // 2. Click-to-walk subtle floor marker
  if (walkTarget) {
    const r = 10 + Math.sin(timeSec * 8) * 3;
    ctx.strokeStyle = 'rgba(13, 148, 136, 0.72)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(walkTarget.x, walkTarget.y, r * 1.4, r * 0.7, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 3. Reception queue attention beacon if any patients await MANUAL check-in
  const waitingPatients = Object.values(world.patients).filter((p) => p.status === 'WAITING_CHECKIN');
  if (waitingPatients.length > 0) {
    const pulse = 0.55 + Math.sin(timeSec * 5) * 0.35;
    ctx.save();
    ctx.globalAlpha = pulse;
    ctx.strokeStyle = '#0D9488';
    ctx.lineWidth = 3;
    ctx.setLineDash([8, 6]);
    ctx.strokeRect(RECEPTION_DESK.x - 10, RECEPTION_DESK.y - 54, RECEPTION_DESK.w + 20, 175);
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  // 4. Beds & lying patients
  for (const bed of BEDS) {
    const occupant = Object.values(world.patients).find(
      (p) =>
        p.bedId === bed.id &&
        (p.status === 'IN_BED' || p.status === 'STABILIZED' || p.status === 'DECEASED' || p.status === 'WALKING_TO_BED')
    );
    const highlighted = nearestTarget?.kind === 'bed' && nearestTarget.id === bed.id;
    drawBed(ctx, bed, occupant, timeSec, highlighted);
  }

  // 5. Ambulance bay sign subtle light
  ctx.fillStyle = `rgba(239, 68, 68, ${0.12 + Math.abs(Math.sin(timeSec * 3.5)) * 0.25})`;
  ctx.beginPath();
  ctx.arc(AMBULANCE_ENTRY.x, AMBULANCE_ENTRY.y + 18, 22, 0, Math.PI * 2);
  ctx.fill();

  // 6. Y-sorted standing realistic characters (doctors + waiting/walking patients)
  type DrawItem = { y: number; draw: () => void };
  const drawList: DrawItem[] = [];

  for (const p of Object.values(world.patients)) {
    if (p.status === 'WAITING_CHECKIN' || p.status === 'WALKING_TO_BED') {
      const sprite = getPatientSprite(p.sprite);
      const isWaiting = p.status === 'WAITING_CHECKIN';
      drawList.push({
        y: p.y,
        draw: () =>
          drawRealisticPerson(
            ctx,
            p.x,
            p.y,
            sprite,
            106,
            p.facing,
            p.status === 'WALKING_TO_BED',
            timeSec,
            p.name.split(' ')[0],
            isWaiting ? 'ATTESA CHECK-IN' : 'VERSO IL LETTO',
            isWaiting ? '#D97706' : '#0284C7',
            [],
            isWaiting ? '#B45309' : p.assignedTriage ? TRIAGE_INFO[p.assignedTriage].bg : undefined
          ),
      });
    }
  }

  for (const pl of Object.values(world.players)) {
    const isLocal = pl.id === localPlayerId;
    const sprite = getDoctorSprite(pl.scrubColor);
    drawList.push({
      y: pl.y,
      draw: () => {
        if (isLocal) {
          ctx.save();
          ctx.strokeStyle = 'rgba(13, 148, 136, 0.72)';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.ellipse(pl.x, pl.y + 2, 27, 10.5, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
        drawRealisticPerson(
          ctx,
          pl.x,
          pl.y,
          sprite,
          118,
          pl.facing,
          pl.walking,
          timeSec,
          isLocal ? `${pl.name} (Tu)` : pl.name,
          pl.role,
          SCRUB_COLORS[pl.scrubColor].hex,
          pl.heldItems
        );
      },
    });
  }

  drawList.sort((a, b) => a.y - b.y);
  for (const d of drawList) d.draw();

  // 7. Highlighted interaction prompt bubble
  if (nearestTarget) {
    ctx.save();
    const bob = Math.sin(timeSec * 5) * 3;
    const tx = nearestTarget.x;
    const ty = nearestTarget.y + bob;
    ctx.font = '700 12.5px "Plus Jakarta Sans", sans-serif';
    const w = Math.max(ctx.measureText(nearestTarget.label).width + 52, 160);
    ctx.fillStyle = '#0B1218';
    ctx.strokeStyle = '#14B8A6';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(tx - w / 2, ty - 26, w, 34, 8);
    ctx.fill();
    ctx.stroke();

    // Keycap [E]
    ctx.fillStyle = '#14B8A6';
    ctx.beginPath();
    ctx.roundRect(tx - w / 2 + 8, ty - 19, 22, 20, 4);
    ctx.fill();
    ctx.fillStyle = '#0B1218';
    ctx.font = '800 12px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('E', tx - w / 2 + 19, ty - 5);

    ctx.fillStyle = '#F8FAFC';
    ctx.font = '700 12px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(nearestTarget.label, tx - w / 2 + 37, ty - 5);
    ctx.restore();
  }

  ctx.restore();
}
