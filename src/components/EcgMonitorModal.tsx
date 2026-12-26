import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  HeartPulse,
  Zap,
  X,
  Syringe,
  CheckCircle2,
  AlertTriangle,
  MonitorCheck,
  Volume2,
  VolumeX,
  Hand,
} from 'lucide-react';
import { BEDS, ITEMS, RHYTHM_INFO, TRIAGE_INFO } from '../shared/hospitalData';
import type { CardiacRhythm, ItemType, Patient, Player } from '../shared/types';
import { getPatientSprite } from '../game/spriteProcessor';
import { soundEngine } from '../game/soundEngine';

interface EcgMonitorModalProps {
  patient: Patient;
  localPlayer: Player;
  onClose: () => void;
  onAttachEcg: (patientId: string) => void;
  onPlaceDefib: (patientId: string) => void;
  onShock: (patientId: string, energy: number) => void;
  onCpr: (patientId: string) => void;
  onUseItem: (patientId: string, item: ItemType) => void;
  onDischarge: (patientId: string) => void;
}

function sampleEcg(rhythm: CardiacRhythm, t: number): number {
  if (rhythm === 'ASYSTOLE') {
    return Math.sin(t * 2.1) * 0.025 + Math.cos(t * 5.7) * 0.015;
  }
  if (rhythm === 'VF') {
    return (
      Math.sin(t * 17.3) * 0.42 +
      Math.sin(t * 27.1) * 0.31 +
      Math.cos(t * 39.4) * 0.18 +
      Math.sin(t * 9.8) * 0.24
    );
  }
  if (rhythm === 'PVT') {
    // Rapid wide monomorphic ventricular tachycardia
    const phase = (t * 3.45) % 1;
    if (phase < 0.25) return phase * 4 * 0.85;
    if (phase < 0.5) return 0.85 - (phase - 0.25) * 4 * 1.65;
    if (phase < 0.78) return -0.8 + (phase - 0.5) * 3.2 * 0.6;
    return -0.2 + (phase - 0.78) * 0.9;
  }

  // Organized P-QRS-T rhythms (SINUS, PEA, BRADY, SVT, STEMI)
  const beatHz =
    rhythm === 'SVT'
      ? 3.1
      : rhythm === 'BRADY'
      ? 0.55
      : rhythm === 'PEA'
      ? 0.85
      : rhythm === 'STEMI'
      ? 1.75
      : 1.25;
  const p = (t * beatHz) % 1;

  // P wave
  if (rhythm !== 'SVT' && p >= 0.08 && p < 0.18) {
    return Math.sin(((p - 0.08) / 0.1) * Math.PI) * 0.14;
  }
  // Q dip
  if (p >= 0.22 && p < 0.25) {
    return -((p - 0.22) / 0.03) * 0.18;
  }
  // R spike
  if (p >= 0.25 && p < 0.285) {
    return -0.18 + ((p - 0.25) / 0.035) * 1.22;
  }
  if (p >= 0.285 && p < 0.32) {
    return 1.04 - ((p - 0.285) / 0.035) * 1.44;
  }
  // S recovery
  if (p >= 0.32 && p < 0.35) {
    return -0.4 + ((p - 0.32) / 0.03) * (rhythm === 'STEMI' ? 0.78 : 0.4);
  }
  // STEMI ST-segment elevation ("tombstone"!)
  if (rhythm === 'STEMI' && p >= 0.35 && p < 0.53) {
    return 0.38 + Math.sin(((p - 0.35) / 0.18) * Math.PI) * 0.22;
  }
  // Normal T wave
  if (p >= 0.44 && p < 0.62) {
    return Math.sin(((p - 0.44) / 0.18) * Math.PI) * 0.28;
  }
  return 0;
}

function samplePleth(patient: Patient, t: number): number {
  if (!patient.hasPulse) {
    return Math.sin(t * 3) * 0.02;
  }
  const beatHz = Math.max(0.5, (patient.hr || 75) / 60);
  const p = (t * beatHz) % 1;
  if (p < 0.18) return Math.sin((p / 0.18) * (Math.PI / 2)) * 0.9;
  if (p < 0.42) return 0.9 - ((p - 0.18) / 0.24) * 0.45;
  if (p < 0.55) return 0.45 + Math.sin(((p - 0.42) / 0.13) * Math.PI) * 0.12;
  return Math.max(0, 0.45 * (1 - (p - 0.55) / 0.45));
}

export function EcgMonitorModal({
  patient,
  localPlayer,
  onClose,
  onAttachEcg,
  onPlaceDefib,
  onShock,
  onCpr,
  onUseItem,
  onDischarge,
}: EcgMonitorModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [energy, setEnergy] = useState<number>(200);
  const [chargeState, setChargeState] = useState<'idle' | 'charging' | 'ready'>('idle');
  const [shockFlash, setShockFlash] = useState(false);
  const [muted, setMuted] = useState(soundEngine.isMuted());
  const chargeTimerRef = useRef<number | null>(null);
  const patientRef = useRef(patient);
  patientRef.current = patient;

  const bed = BEDS.find((b) => b.id === patient.bedId);
  const rInfo = RHYTHM_INFO[patient.rhythm];
  const sprite = getPatientSprite(patient.sprite);
  const hasDefibAvailable = patient.defibPlaced || localPlayer.heldItems.includes('defibrillatore');
  const holdingEcg = localPlayer.heldItems.includes('monitor_ecg');
  const holdingDefib = localPlayer.heldItems.includes('defibrillatore');

  // Keyboard shortcuts: Space for CPR when ECG modal open, Escape to close
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.code === 'Space' && patientRef.current.status === 'IN_BED') {
        e.preventDefault();
        soundEngine.playCprClick();
        onCpr(patientRef.current.id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, onCpr]);

  useEffect(() => {
    return () => {
      if (chargeTimerRef.current) window.clearTimeout(chargeTimerRef.current);
    };
  }, []);

  // Periodic heart beep / critical alarm audio when monitor attached
  useEffect(() => {
    if (!patient.ecgAttached || patient.status === 'DECEASED' || patient.status === 'DISCHARGED') return;

    const r = patient.rhythm;
    if (r === 'ASYSTOLE') {
      soundEngine.playFlatlineTone();
      const iv = window.setInterval(() => soundEngine.playFlatlineTone(), 950);
      return () => window.clearInterval(iv);
    }
    if (r === 'VF' || r === 'PVT') {
      soundEngine.playCriticalAlarm();
      const iv = window.setInterval(() => soundEngine.playCriticalAlarm(), 1100);
      return () => window.clearInterval(iv);
    }
    if (r === 'PEA') {
      const iv = window.setInterval(() => soundEngine.playCriticalAlarm(), 1800);
      return () => window.clearInterval(iv);
    }

    const bpm = Math.max(30, Math.min(200, patient.hr || 75));
    const ms = Math.round(60000 / bpm);
    const iv = window.setInterval(() => soundEngine.playHeartBeep(patient.spo2), ms);
    return () => window.clearInterval(iv);
  }, [patient.ecgAttached, patient.rhythm, patient.hr, patient.spo2, patient.status]);

  // Real-time 60 FPS sweeping medical ECG waveform renderer
  useEffect(() => {
    if (!patient.ecgAttached) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    let raf = 0;
    let sweepX = 0;
    let simTime = 0;
    let lastTs = performance.now();
    let prevEcgY = h * 0.34;
    let prevPlethY = h * 0.72;
    let prevRespY = h * 0.89;

    // Initial clinical grid
    const drawGrid = () => {
      ctx.fillStyle = '#03080E';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(20, 184, 166, 0.08)';
      ctx.lineWidth = 1;
      for (let gx = 0; gx < w; gx += 28) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, h);
        ctx.stroke();
      }
      for (let gy = 0; gy < h; gy += 28) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(w, gy);
        ctx.stroke();
      }
    };
    drawGrid();

    const loop = (ts: number) => {
      const dt = Math.min(0.05, (ts - lastTs) / 1000);
      lastTs = ts;
      const p = patientRef.current;
      const info = RHYTHM_INFO[p.rhythm];

      const pxPerSec = 148;
      const steps = Math.max(1, Math.round(dt * pxPerSec));

      for (let s = 0; s < steps; s++) {
        simTime += 1 / pxPerSec;
        const nextX = (sweepX + 1) % w;

        // Erase sweep bar ahead
        ctx.fillStyle = '#03080E';
        ctx.fillRect(nextX, 0, 18, h);
        // Restore grid lines cleanly inside erase zone
        if (nextX % 28 === 0) {
          ctx.strokeStyle = 'rgba(20, 184, 166, 0.08)';
          ctx.beginPath();
          ctx.moveTo(nextX, 0);
          ctx.lineTo(nextX, h);
          ctx.stroke();
        }
        for (let gy = 0; gy < h; gy += 28) {
          ctx.fillStyle = 'rgba(20, 184, 166, 0.08)';
          ctx.fillRect(nextX, gy, 18, 1);
        }

        if (nextX > sweepX) {
          // Trace 1: ECG Lead II
          const ecgVal = sampleEcg(p.rhythm, simTime);
          const ecgY = h * 0.34 - ecgVal * 52;
          ctx.strokeStyle = info.color;
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.moveTo(sweepX, prevEcgY);
          ctx.lineTo(nextX, ecgY);
          ctx.stroke();
          prevEcgY = ecgY;

          // Trace 2: SpO2 Plethysmograph
          const plethVal = samplePleth(p, simTime);
          const plethY = h * 0.72 - plethVal * 32;
          ctx.strokeStyle = '#38BDF8';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(sweepX, prevPlethY);
          ctx.lineTo(nextX, plethY);
          ctx.stroke();
          prevPlethY = plethY;

          // Trace 3: Respiration
          const respHz = p.rr > 0 ? p.rr / 60 : 0;
          const respVal = respHz > 0 ? Math.sin(simTime * respHz * Math.PI * 2) * 10 : 0;
          const respY = h * 0.89 - respVal;
          ctx.strokeStyle = '#FDE047';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(sweepX, prevRespY);
          ctx.lineTo(nextX, respY);
          ctx.stroke();
          prevRespY = respY;
        } else {
          prevEcgY = h * 0.34;
          prevPlethY = h * 0.72;
          prevRespY = h * 0.89;
        }

        sweepX = nextX;
      }

      // Sweep cursor
      ctx.fillStyle = 'rgba(248, 250, 252, 0.25)';
      ctx.fillRect(sweepX + 1, 0, 2, h);

      raf = requestAnimationFrame(loop);
    };

    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [patient.ecgAttached]);

  const handleCharge = () => {
    if (chargeState !== 'idle') return;
    setChargeState('charging');
    soundEngine.playDefibCharge();
    chargeTimerRef.current = window.setTimeout(() => {
      setChargeState('ready');
    }, 1150);
  };

  const handleShock = () => {
    if (chargeState !== 'ready') return;
    soundEngine.playDefibShock();
    setShockFlash(true);
    window.setTimeout(() => setShockFlash(false), 380);
    setChargeState('idle');
    onShock(patient.id, energy);
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    soundEngine.setMuted(next);
  };

  const isArrest = RHYTHM_INFO[patient.rhythm].arrest && patient.status === 'IN_BED';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
      <div
        className={`liquid-glass-dark relative w-full max-w-5xl rounded-3xl overflow-hidden ${
          isArrest && patient.ecgAttached ? 'animate-alert-border border-red-400/80' : ''
        }`}
      >
        {shockFlash && (
          <div className="pointer-events-none absolute inset-0 z-30 bg-white animate-shock-flash" />
        )}

        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-5 py-3.5 bg-[#111B25] border-b border-slate-800">
          <div className="flex items-center gap-3 min-w-0">
            {sprite && (
              <img
                src={sprite.portraitDataUrl}
                alt={patient.name}
                className="w-11 h-11 rounded-xl object-cover bg-slate-800 shrink-0"
              />
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-sm text-slate-400">
                <span className="font-semibold text-slate-100 text-base truncate">
                  {patient.name}
                </span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{patient.age} anni</span>
                {bed && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">{bed.label}</span>
                  </>
                )}
              </div>
              <div className="flex items-center gap-2 text-xs text-slate-400">
                {patient.assignedTriage && (
                  <span style={{ color: TRIAGE_INFO[patient.assignedTriage].color }} className="font-semibold">
                    {TRIAGE_INFO[patient.assignedTriage].label}
                  </span>
                )}
                <span aria-hidden="true">·</span>
                <span className="truncate">{patient.symptoms}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={toggleMute}
              className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
              title={muted ? 'Attiva audio monitor' : 'Disattiva audio monitor'}
            >
              {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <button
              onClick={onClose}
              className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
              title="Chiudi (Esc)"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Main Body */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-0">
          {/* Left: ECG Monitor Screen */}
          <div className="lg:col-span-8 p-5 border-b lg:border-b-0 lg:border-r border-slate-800 space-y-4">
            {!patient.ecgAttached ? (
              <div className="h-72 rounded-xl bg-[#050A0F] border border-dashed border-slate-700 flex flex-col items-center justify-center text-center p-6">
                <MonitorCheck className="w-12 h-12 text-amber-400 mb-3" />
                <h3 className="text-lg font-bold text-slate-100">Monitor ECG non collegato</h3>
                <p className="text-sm text-slate-400 max-w-md mt-1.5">
                  Per leggere il tracciato cardiaco e rilevare Fibrillazione Ventricolare, Asistolia,
                  TV senza polso o STEMI devi collegare un Monitor ECG dalla{' '}
                  <strong className="text-slate-200">Sala Attrezzature</strong>.
                </p>
                {holdingEcg ? (
                  <button
                    onClick={() => {
                      soundEngine.playPickup();
                      onAttachEcg(patient.id);
                    }}
                    className="mt-5 px-5 py-2.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-sm transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Collega Monitor ECG al paziente
                  </button>
                ) : (
                  <p className="mt-4 text-xs font-medium text-amber-300">
                    Vai in Sala Attrezzature (in basso al centro), prendi “Monitor ECG” e torna qui.
                  </p>
                )}
              </div>
            ) : (
              <div className="rounded-xl overflow-hidden border border-slate-800 bg-[#03080E]">
                <div className="flex items-center justify-between px-4 py-2 bg-[#09121B] border-b border-slate-800">
                  <div className="flex items-center gap-2 text-xs font-mono-tabular">
                    <span className="text-slate-400">DERIVAZIONE II · 25 mm/s</span>
                    <span aria-hidden="true" className="text-slate-600">·</span>
                    <span style={{ color: rInfo.color }} className="font-bold">
                      {rInfo.label}
                    </span>
                  </div>
                  <span
                    className={`text-xs font-semibold ${
                      patient.hasPulse ? 'text-emerald-400' : 'text-red-400'
                    }`}
                  >
                    {patient.hasPulse ? 'Polso presente' : 'Polso ASSENTE'}
                  </span>
                </div>
                <canvas ref={canvasRef} width={680} height={240} className="w-full h-56 block" />
                <div className="grid grid-cols-4 gap-3 px-4 py-3 bg-[#09121B] border-t border-slate-800">
                  <div>
                    <div className="text-[11px] text-slate-400">FC (bpm)</div>
                    <div
                      className="text-2xl font-bold font-mono-tabular"
                      style={{ color: rInfo.color }}
                    >
                      {patient.hr > 0 ? Math.round(patient.hr) : '--'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">SpO2 (%)</div>
                    <div className="text-2xl font-bold font-mono-tabular text-sky-400">
                      {Math.round(patient.spo2)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">PA (mmHg)</div>
                    <div className="text-2xl font-bold font-mono-tabular text-slate-100">
                      {patient.bpSys > 0 ? `${Math.round(patient.bpSys)}/${Math.round(patient.bpDia)}` : '0/0'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">FR (atti/m)</div>
                    <div className="text-2xl font-bold font-mono-tabular text-amber-300">
                      {Math.round(patient.rr)}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Clinical note & guidance */}
            <div className="rounded-xl bg-[#111B25] border border-slate-800 px-4 py-3 flex items-start gap-3">
              {isArrest ? (
                <AlertTriangle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
              ) : patient.status === 'STABILIZED' ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <Activity className="w-5 h-5 text-teal-400 shrink-0 mt-0.5" />
              )}
              <div className="text-xs leading-relaxed">
                <div className="font-semibold text-slate-100">{patient.conditionNote}</div>
                {patient.ecgAttached && (
                  <div className="text-slate-400 mt-1">{rInfo.guidance}</div>
                )}
              </div>
            </div>

            {/* Defibrillator Console */}
            <div className="rounded-xl bg-[#111B25] border border-slate-800 p-4">
              <div className="flex items-center justify-between gap-4 flex-wrap">
                <div className="flex items-center gap-2">
                  <Zap className="w-4 h-4 text-red-400" />
                  <h4 className="text-sm font-bold text-slate-100">Defibrillatore Manuale Bifasico</h4>
                </div>
                {!hasDefibAvailable ? (
                  <span className="text-xs text-amber-300">
                    Prendi un Defibrillatore dalla Sala Attrezzature
                  </span>
                ) : !patient.defibPlaced && holdingDefib ? (
                  <button
                    onClick={() => {
                      soundEngine.playPickup();
                      onPlaceDefib(patient.id);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-red-600/20 hover:bg-red-600/30 border border-red-500/40 text-red-200 text-xs font-semibold cursor-pointer whitespace-nowrap"
                  >
                    Posiziona fisso al letto
                  </button>
                ) : (
                  <span className="text-xs text-emerald-400 font-medium">Pronto al letto</span>
                )}
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                {[120, 150, 200, 360].map((j) => (
                  <button
                    key={j}
                    disabled={!hasDefibAvailable || chargeState !== 'idle'}
                    onClick={() => setEnergy(j)}
                    className={`px-3 py-1.5 rounded-md text-xs font-mono-tabular font-bold transition-colors cursor-pointer disabled:opacity-40 ${
                      energy === j
                        ? 'bg-amber-400 text-slate-950'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    {j}J
                  </button>
                ))}

                <div className="flex-1" />

                <button
                  disabled={
                    !hasDefibAvailable ||
                    !patient.ecgAttached ||
                    chargeState !== 'idle' ||
                    patient.status !== 'IN_BED'
                  }
                  onClick={handleCharge}
                  className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-35 text-slate-950 font-bold text-xs transition-colors cursor-pointer whitespace-nowrap"
                >
                  {chargeState === 'charging'
                    ? 'Caricamento...'
                    : chargeState === 'ready'
                    ? `Carico ${energy}J`
                    : 'Carica'}
                </button>

                <button
                  disabled={chargeState !== 'ready' || patient.status !== 'IN_BED'}
                  onClick={handleShock}
                  className={`px-5 py-2 rounded-lg font-bold text-xs transition-colors cursor-pointer whitespace-nowrap ${
                    chargeState === 'ready'
                      ? 'bg-red-600 hover:bg-red-500 text-white shadow-lg shadow-red-600/30'
                      : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                  }`}
                >
                  Scarica (Shock)
                </button>
              </div>
            </div>
          </div>

          {/* Right: CPR, Held Medications & Discharge */}
          <div className="lg:col-span-4 p-5 flex flex-col gap-4 bg-[#0E1720]">
            {/* Stability */}
            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="text-slate-400 font-medium">Stabilità clinica</span>
                <span className="font-mono-tabular font-bold text-slate-100">
                  {Math.round(patient.stability)}%
                </span>
              </div>
              <div className="h-2.5 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full transition-all duration-200"
                  style={{
                    width: `${Math.max(0, Math.min(100, patient.stability))}%`,
                    backgroundColor:
                      patient.stability > 65
                        ? '#10B981'
                        : patient.stability > 35
                        ? '#F59E0B'
                        : '#EF4444',
                  }}
                />
              </div>
            </div>

            {/* RCP button */}
            <button
              disabled={patient.status !== 'IN_BED'}
              onClick={() => {
                soundEngine.playCprClick();
                onCpr(patient.id);
              }}
              className="w-full py-3 px-4 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-40 active:scale-[0.98] text-white font-bold text-sm transition-all flex items-center justify-center gap-2 cursor-pointer"
            >
              <HeartPulse className="w-4 h-4" />
              <span>Esegui RCP (Spazio)</span>
              <span className="font-mono-tabular text-xs opacity-80">· {patient.cprCount}</span>
            </button>

            {/* Held items to administer */}
            <div>
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-300 mb-2">
                <Hand className="w-3.5 h-3.5 text-slate-400" />
                <span>Presidi e farmaci in mano ({localPlayer.heldItems.length}/2)</span>
              </div>
              {localPlayer.heldItems.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-700 p-3 text-xs text-slate-400">
                  Mani vuote. Vai in Sala Attrezzature o in Farmacia per prendere Monitor ECG,
                  Defibrillatore, Adrenalina, Amiodarone o Kit Trauma.
                </div>
              ) : (
                <div className="space-y-2">
                  {localPlayer.heldItems.map((item, idx) => {
                    const def = ITEMS[item];
                    return (
                      <button
                        key={`${item}-${idx}`}
                        disabled={patient.status !== 'IN_BED'}
                        onClick={() => {
                          soundEngine.playPickup();
                          onUseItem(patient.id, item);
                        }}
                        className="w-full text-left px-3 py-2.5 rounded-lg bg-[#162330] hover:bg-[#1D2E3F] border border-slate-700/80 transition-colors flex items-center justify-between gap-2 cursor-pointer disabled:opacity-40"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-100 truncate">
                            {def.shortLabel}
                            {def.dosage ? ` · ${def.dosage}` : ''}
                          </div>
                          <div className="text-[11px] text-slate-400 truncate">
                            {item === 'monitor_ecg'
                              ? 'Collega al paziente'
                              : item === 'defibrillatore'
                              ? 'Posiziona al letto'
                              : 'Somministra ora'}
                          </div>
                        </div>
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: def.color }}
                        />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Already administered / checklist */}
            <div className="flex-1 min-h-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-300 mb-2">
                <Syringe className="w-3.5 h-3.5 text-slate-400" />
                <span>Terapie somministrate</span>
              </div>
              <div className="text-xs text-slate-400 space-y-1 max-h-28 overflow-y-auto clinical-scroll">
                <div className="flex items-center justify-between">
                  <span>Monitor ECG</span>
                  <span className={patient.ecgAttached ? 'text-emerald-400 font-semibold' : 'text-slate-500'}>
                    {patient.ecgAttached ? 'Collegato' : 'Da collegare'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Ossigeno O2</span>
                  <span className={patient.oxygenGiven ? 'text-emerald-400 font-semibold' : 'text-slate-500'}>
                    {patient.oxygenGiven ? 'Attivo' : '—'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Kit Trauma</span>
                  <span className={patient.traumaTreated ? 'text-emerald-400 font-semibold' : 'text-slate-500'}>
                    {patient.traumaTreated ? 'Applicato' : '—'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Fisiologica IV</span>
                  <span className={patient.ivGiven ? 'text-emerald-400 font-semibold' : 'text-slate-500'}>
                    {patient.ivGiven ? 'In corso' : '—'}
                  </span>
                </div>
                {patient.medsGiven
                  .filter((m) => !['ossigeno', 'kit_trauma', 'fisiologica'].includes(m))
                  .map((m) => (
                    <div key={m} className="flex items-center justify-between">
                      <span>{ITEMS[m].shortLabel}</span>
                      <span className="text-emerald-400 font-semibold">Fatto</span>
                    </div>
                  ))}
              </div>
            </div>

            {/* Discharge CTA when stabilized */}
            {patient.status === 'STABILIZED' && (
              <button
                onClick={() => {
                  soundEngine.playChimeSuccess();
                  onDischarge(patient.id);
                  onClose();
                }}
                className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm transition-colors cursor-pointer"
              >
                Dimetti Paziente (+300 pt)
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
