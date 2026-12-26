import { Package, Pill, Trash2, X } from 'lucide-react';
import { ITEMS, MAX_HELD_ITEMS } from '../shared/hospitalData';
import type { ItemType, Player, StationDef } from '../shared/types';
import { soundEngine } from '../game/soundEngine';

interface StationModalProps {
  station: StationDef;
  localPlayer: Player;
  onClose: () => void;
  onPickup: (item: ItemType, stationId: string) => void;
  onDrop: (slotIndex: number) => void;
}

export function StationModal({
  station,
  localPlayer,
  onClose,
  onPickup,
  onDrop,
}: StationModalProps) {
  const isFull = localPlayer.heldItems.length >= MAX_HELD_ITEMS;
  const isPharmacy = station.kind === 'pharmacy';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-sm">
      <div className="liquid-glass-dark w-full max-w-2xl rounded-3xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 bg-white/[0.04] border-b border-white/10">
          <div className="flex items-center gap-2.5">
            {isPharmacy ? (
              <Pill className="w-5 h-5 text-violet-400" />
            ) : (
              <Package className="w-5 h-5 text-red-400" />
            )}
            <div>
              <h2 className="text-base font-bold text-slate-100">{station.label}</h2>
              <p className="text-xs text-slate-400">
                Puoi trasportare fino a {MAX_HELD_ITEMS} attrezzature o farmaci alla volta.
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
          {/* Player current hands */}
          <div className="bg-[#131F2B] rounded-xl p-3.5 border border-slate-800">
            <div className="text-xs font-semibold text-slate-400 mb-2">
              In mano ({localPlayer.heldItems.length}/{MAX_HELD_ITEMS})
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {[0, 1].map((slot) => {
                const held = localPlayer.heldItems[slot];
                if (!held) {
                  return (
                    <div
                      key={slot}
                      className="h-12 rounded-lg border border-dashed border-slate-700 flex items-center justify-center text-xs text-slate-500"
                    >
                      Slot libero
                    </div>
                  );
                }
                const def = ITEMS[held];
                return (
                  <div
                    key={slot}
                    className="h-12 px-3 rounded-lg bg-slate-800 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: def.color }}
                      />
                      <span className="text-xs font-bold text-slate-100 truncate">
                        {def.shortLabel}
                      </span>
                    </div>
                    <button
                      onClick={() => onDrop(slot)}
                      className="p-1.5 text-slate-400 hover:text-red-400 transition-colors cursor-pointer"
                      title="Lascia qui"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Available items */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-80 overflow-y-auto clinical-scroll pr-1">
            {station.items.map((itemId) => {
              const def = ITEMS[itemId];
              return (
                <button
                  key={itemId}
                  disabled={isFull}
                  onClick={() => {
                    soundEngine.playPickup();
                    onPickup(itemId, station.id);
                  }}
                  className="text-left p-3.5 rounded-xl bg-[#131F2B] hover:bg-[#192836] disabled:opacity-45 border border-slate-800 hover:border-slate-600 transition-colors cursor-pointer disabled:cursor-not-allowed"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-slate-100">{def.shortLabel}</span>
                    {def.dosage && (
                      <span className="text-[11px] font-mono-tabular text-slate-400">
                        {def.dosage}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-400 mt-1 leading-snug">{def.description}</p>
                </button>
              );
            })}
          </div>

          <div className="flex justify-end">
            <button
              onClick={onClose}
              className="px-5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-sm font-semibold transition-colors cursor-pointer"
            >
              Chiudi
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
