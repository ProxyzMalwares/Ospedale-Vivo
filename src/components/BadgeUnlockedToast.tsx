import { X } from 'lucide-react';
import { BADGE_BY_ID, TIER_META, type BadgeId } from '../shared/badges';
import { BadgeIcon } from './BadgeCard';

interface BadgeUnlockedToastProps {
  badgeIds: BadgeId[];
  onOpenInventory: () => void;
  onDismiss: () => void;
}

export function BadgeUnlockedToast({
  badgeIds,
  onOpenInventory,
  onDismiss,
}: BadgeUnlockedToastProps) {
  if (badgeIds.length === 0) return null;
  const first = BADGE_BY_ID[badgeIds[0]];
  if (!first) return null;
  const meta = TIER_META[first.tier];

  return (
    <div
      className={`fixed top-20 left-1/2 -translate-x-1/2 z-50 rounded-2xl border ${meta.ringClass} ${meta.bgClass} ${meta.glow} backdrop-blur-xl px-4 py-3 flex items-center gap-3 max-w-[92vw] shadow-2xl`}
    >
      <div className={`w-10 h-10 rounded-xl ${meta.badgeBg} flex items-center justify-center shrink-0 shadow`}>
        <BadgeIcon icon={first.icon} className="w-5 h-5" />
      </div>
      <div className="min-w-0">
        <div className={`text-[10px] font-black uppercase tracking-wider ${meta.textClass}`}>
          {badgeIds.length > 1
            ? `${badgeIds.length} nuovi badge sbloccati`
            : `Nuovo badge ${meta.label} sbloccato!`}
        </div>
        <div className="text-sm font-extrabold text-white truncate">{first.name}</div>
      </div>
      <button
        onClick={onOpenInventory}
        className="px-2.5 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-[11px] font-bold cursor-pointer whitespace-nowrap"
      >
        Inventario
      </button>
      <button
        onClick={onDismiss}
        className="p-1 text-white/60 hover:text-white cursor-pointer"
        aria-label="Chiudi notifica badge"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}
