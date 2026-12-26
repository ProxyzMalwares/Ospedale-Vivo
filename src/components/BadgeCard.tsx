import {
  Activity,
  Award,
  ClipboardList,
  Crown,
  HeartPulse,
  Lock,
  Pill,
  ShieldCheck,
  Sparkles,
  Star,
  Stethoscope,
  Zap,
} from 'lucide-react';
import {
  getBadgeProgress,
  TIER_META,
  type BadgeDef,
  type BadgeTier,
  type ProfileStats,
} from '../shared/badges';

export function BadgeIcon({
  icon,
  className = 'w-5 h-5',
}: {
  icon: BadgeDef['icon'];
  className?: string;
}) {
  switch (icon) {
    case 'stethoscope':
      return <Stethoscope className={className} />;
    case 'clipboard':
      return <ClipboardList className={className} />;
    case 'heart':
      return <HeartPulse className={className} />;
    case 'activity':
      return <Activity className={className} />;
    case 'zap':
      return <Zap className={className} />;
    case 'pill':
      return <Pill className={className} />;
    case 'shield':
      return <ShieldCheck className={className} />;
    case 'crown':
      return <Crown className={className} />;
    case 'star':
      return <Star className={className} />;
    default:
      return <Award className={className} />;
  }
}

export function TierChip({ tier }: { tier: 'none' | BadgeTier }) {
  if (tier === 'none') return null;
  const meta = TIER_META[tier];
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${meta.badgeBg}`}
    >
      <Award className="w-2.5 h-2.5" />
      {meta.shortLabel}
    </span>
  );
}

interface BadgeCardProps {
  def: BadgeDef;
  unlocked: boolean;
  stats: ProfileStats;
  featured?: boolean;
  canToggleFeatured?: boolean;
  featuredFull?: boolean;
  onToggleFeatured?: () => void;
}

export function BadgeCard({
  def,
  unlocked,
  stats,
  featured = false,
  canToggleFeatured = false,
  featuredFull = false,
  onToggleFeatured,
}: BadgeCardProps) {
  const meta = TIER_META[def.tier];
  const progress = getBadgeProgress(def, stats, unlocked);

  return (
    <div
      className={`relative rounded-2xl border p-3.5 transition-all flex flex-col gap-2.5 ${
        unlocked
          ? `${meta.bgClass} ${meta.ringClass} ${meta.glow}`
          : 'bg-slate-950/60 border-white/10 opacity-75'
      }`}
    >
      <div className="flex items-start justify-between gap-2.5">
        <div
          className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 shadow-lg border ${
            unlocked
              ? `${meta.badgeBg} border-white/40`
              : 'bg-slate-900/90 border-white/10 text-slate-500'
          }`}
        >
          {unlocked ? (
            <BadgeIcon icon={def.icon} className="w-5 h-5" />
          ) : (
            <Lock className="w-4 h-4" />
          )}
        </div>
        <div className="flex flex-col items-end gap-1">
          <span
            className={`px-2 py-0.5 rounded-full text-[9.5px] font-black uppercase tracking-wider ${
              unlocked ? meta.badgeBg : 'bg-white/10 text-white/45'
            }`}
          >
            {meta.label}
          </span>
          {featured && (
            <span className="inline-flex items-center gap-0.5 text-[9.5px] font-bold text-teal-300">
              <Sparkles className="w-2.5 h-2.5" />
              Esposto
            </span>
          )}
        </div>
      </div>

      <div className="min-w-0">
        <h4 className={`text-xs font-extrabold truncate ${unlocked ? 'text-white' : 'text-white/65'}`}>
          {def.name}
        </h4>
        <p className="text-[11px] text-white/65 leading-snug mt-0.5 min-h-[30px]">
          {def.description}
        </p>
      </div>

      {/* Progress bar */}
      <div className="space-y-1 mt-auto">
        <div className="flex items-center justify-between text-[10px] font-mono-tabular">
          <span className={unlocked ? meta.textClass : 'text-white/45'}>
            {unlocked ? 'Sbloccato' : def.hint}
          </span>
          <span className="text-white/60">
            {progress.current}/{progress.target}
          </span>
        </div>
        <div className="h-1.5 w-full rounded-full bg-black/40 overflow-hidden">
          <div
            className="h-full rounded-full transition-all duration-300"
            style={{
              width: `${progress.pct}%`,
              backgroundColor: unlocked ? meta.hex : 'rgba(148,163,184,0.45)',
            }}
          />
        </div>
      </div>

      {canToggleFeatured && unlocked && onToggleFeatured && (
        <button
          type="button"
          onClick={onToggleFeatured}
          disabled={!featured && featuredFull}
          className={`w-full py-1.5 rounded-xl text-[10.5px] font-bold transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
            featured
              ? 'bg-teal-400/20 border border-teal-300/50 text-teal-200 hover:bg-teal-400/30'
              : 'bg-white/10 border border-white/15 text-white/85 hover:bg-white/20'
          }`}
        >
          {featured ? 'Rimuovi dalla vetrina' : featuredFull ? 'Vetrina piena (3/3)' : 'Esponi sul profilo'}
        </button>
      )}
    </div>
  );
}
