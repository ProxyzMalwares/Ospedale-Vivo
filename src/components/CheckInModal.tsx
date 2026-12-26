import { useEffect, useMemo, useState } from 'react';
import { ClipboardCheck, BedDouble, X } from 'lucide-react';
import { BEDS, ROOMS, TRIAGE_INFO } from '../shared/hospitalData';
import type { Patient, TriageCode, WorldState } from '../shared/types';
import { getPatientSprite } from '../game/spriteProcessor';
import { soundEngine } from '../game/soundEngine';

interface CheckInModalProps {
  patient: Patient;
  world: WorldState;
  onClose: () => void;
  onConfirmCheckIn: (patientId: string, triage: TriageCode, bedId: string) => void;
}

const TRIAGE_ORDER: TriageCode[] = ['ROSSO', 'GIALLO', 'VERDE', 'BIANCO'];

export function CheckInModal({
  patient,
  world,
  onClose,
  onConfirmCheckIn,
}: CheckInModalProps) {
  const occupiedBeds = useMemo(
    () =>
      new Set(
        Object.values(world.patients)
          .filter(
            (p) =>
              p.bedId &&
              (p.status === 'WALKING_TO_BED' || p.status === 'IN_BED' || p.status === 'STABILIZED')
          )
          .map((p) => p.bedId!)
      ),
    [world.patients]
  );

  const firstFree = BEDS.find((b) => !occupiedBeds.has(b.id));
  const [selectedTriage, setSelectedTriage] = useState<TriageCode>('GIALLO');
  const [selectedBedId, setSelectedBedId] = useState<string>(firstFree?.id || '');
  const sprite = getPatientSprite(patient.sprite);

  // Auto-select a free bed if the currently selected bed gets occupied or freed up
  useEffect(() => {
    if (!selectedBedId || occupiedBeds.has(selectedBedId)) {
      const nextFree = BEDS.find((b) => !occupiedBeds.has(b.id));
      setSelectedBedId(nextFree?.id || '');
    }
  }, [occupiedBeds, selectedBedId]);

  const handleConfirm = () => {
    if (!selectedBedId || occupiedBeds.has(selectedBedId)) return;
    soundEngine.playChimeSuccess();
    onConfirmCheckIn(patient.id, selectedTriage, selectedBedId);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-sm">
      <div className="liquid-glass-dark w-full max-w-2xl rounded-3xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 bg-white/[0.04] border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <ClipboardCheck className="w-5 h-5 text-teal-400" />
            <div>
              <h2 className="text-base font-bold text-slate-100">Check-In Manuale · Accettazione</h2>
              <p className="text-xs text-slate-400">
                Valuta il paziente, assegna il codice triage e scegli il letto disponibile.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* Patient Realistic Portrait & Intake Info */}
          <div className="flex gap-4 items-start bg-[#131F2B] rounded-xl p-4 border border-slate-800">
            {sprite && (
              <img
                src={sprite.portraitDataUrl}
                alt={patient.name}
                className="w-20 h-20 rounded-xl object-cover bg-slate-800 shrink-0"
              />
            )}
            <div className="space-y-1.5 min-w-0">
              <div className="flex items-center gap-2 text-sm text-slate-400">
                <span className="text-lg font-bold text-slate-100">{patient.name}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{patient.age} anni</span>
                <span aria-hidden="true">·</span>
                <span>{patient.sex === 'M' ? 'Uomo' : 'Donna'}</span>
              </div>
              <p className="text-sm text-slate-200 leading-snug">{patient.symptoms}</p>
              <p className="text-xs text-amber-300/90 leading-snug">
                Osservazione iniziale: {patient.visualCue}
              </p>
            </div>
          </div>

          {/* Step 1: Triage Code */}
          <div>
            <div className="text-xs font-semibold text-slate-300 mb-2">
              1. Assegna Codice Triage
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {TRIAGE_ORDER.map((code) => {
                const info = TRIAGE_INFO[code];
                const active = selectedTriage === code;
                return (
                  <button
                    key={code}
                    onClick={() => setSelectedTriage(code)}
                    className={`p-3 rounded-xl text-left border transition-colors cursor-pointer ${
                      active
                        ? 'border-white/70 bg-slate-800'
                        : 'border-slate-800 bg-[#131F2B] hover:border-slate-700'
                    }`}
                  >
                    <div className="text-xs font-bold" style={{ color: info.color }}>
                      {info.short}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-1 leading-tight">
                      {info.desc}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Step 2: Assign Room / Bed */}
          <div>
            <div className="flex items-center justify-between text-xs font-semibold text-slate-300 mb-2">
              <span className="flex items-center gap-1.5">
                <BedDouble className="w-3.5 h-3.5 text-slate-400" />
                2. Scegli Stanza e Letto di destinazione
              </span>
              <span className="text-slate-400 font-normal">
                Liberi: {BEDS.length - occupiedBeds.size}/{BEDS.length}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 max-h-48 overflow-y-auto clinical-scroll pr-1">
              {BEDS.map((bed) => {
                const isOccupied = occupiedBeds.has(bed.id);
                const room = ROOMS.find((r) => r.id === bed.roomId);
                const active = selectedBedId === bed.id;
                return (
                  <button
                    key={bed.id}
                    disabled={isOccupied}
                    onClick={() => setSelectedBedId(bed.id)}
                    className={`px-3.5 py-2.5 rounded-xl border text-left transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      active
                        ? 'bg-teal-600/20 border-teal-400 text-slate-100'
                        : 'bg-[#131F2B] border-slate-800 hover:border-slate-700 text-slate-200'
                    }`}
                  >
                    <div className="text-xs font-bold flex items-center justify-between">
                      <span>{bed.label}</span>
                      <span className="text-[11px] font-normal text-slate-400">
                        {isOccupied ? 'Occupato' : 'Libero'}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 truncate mt-0.5">
                      {room?.shortName}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Actions */}
          <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-800">
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-sm font-medium text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
            >
              Annulla
            </button>
            <button
              disabled={!selectedBedId}
              onClick={handleConfirm}
              className="px-5 py-2.5 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-40 text-white font-bold text-sm transition-colors cursor-pointer whitespace-nowrap"
            >
              Conferma Check-In e Invia al Letto
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
