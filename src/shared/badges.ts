import type { DoctorRole, ScrubColor } from './types';

export type BadgeTier = 'bronze' | 'silver' | 'gold';

export type BadgeId =
  | 'primo_turno'
  | 'accettazione_br'
  | 'mano_ferma_br'
  | 'diagnosta_br'
  | 'triage_ag'
  | 'salva_vite_ag'
  | 'shock_ag'
  | 'farmacista_ag'
  | 'primario_or'
  | 'cuore_doro_or'
  | 'maestro_defib_or'
  | 'leggenda_or';

export type StatKey =
  | 'patientsSaved'
  | 'patientsCheckedIn'
  | 'ecgAttached'
  | 'defibShocks'
  | 'cprPerformed'
  | 'medsGiven'
  | 'totalScore';

export interface BadgeDef {
  id: BadgeId;
  name: string;
  tier: BadgeTier;
  description: string;
  hint: string;
  icon:
    | 'award'
    | 'clipboard'
    | 'heart'
    | 'activity'
    | 'zap'
    | 'pill'
    | 'shield'
    | 'crown'
    | 'star'
    | 'stethoscope';
  stat?: StatKey;
  target?: number;
}

export interface ProfileStats {
  patientsSaved: number;
  patientsCheckedIn: number;
  ecgAttached: number;
  defibShocks: number;
  cprPerformed: number;
  medsGiven: number;
  totalScore: number;
}

export interface PublicProfileData extends ProfileStats {
  uid: string;
  displayName: string;
  role: DoctorRole;
  scrubColor: ScrubColor;
  bio: string;
  isPublic: boolean;
  unlockedBadges: BadgeId[];
  featuredBadges: BadgeId[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export const PROFILE_CONSTRAINTS = {
  UID_MAX: 128,
  UID_PATTERN: /^[a-zA-Z0-9_-]+$/,
  NAME_MIN: 1,
  NAME_MAX: 24,
  BIO_MAX: 160,
  EMAIL_MAX: 160,
  MAX_UNLOCKED_BADGES: 12,
  MAX_FEATURED_BADGES: 3,
  MAX_STAT: 1_000_000,
  MAX_SCORE: 10_000_000,
} as const;

export const BADGE_DEFS: BadgeDef[] = [
  // BRONZO (4)
  {
    id: 'primo_turno',
    name: 'Primo Turno',
    tier: 'bronze',
    description: 'Hai creato il tuo account ufficiale in Pronto Soccorso Vivo.',
    hint: 'Crea un account',
    icon: 'stethoscope',
  },
  {
    id: 'accettazione_br',
    name: 'Accoglienza Rapida',
    tier: 'bronze',
    description: 'Hai effettuato il check-in manuale di almeno 3 pazienti.',
    hint: 'Check-in: 3 pazienti',
    icon: 'clipboard',
    stat: 'patientsCheckedIn',
    target: 3,
  },
  {
    id: 'diagnosta_br',
    name: 'Occhio Clinico',
    tier: 'bronze',
    description: 'Hai collegato il Monitor ECG ad almeno 2 pazienti.',
    hint: 'ECG collegati: 2',
    icon: 'activity',
    stat: 'ecgAttached',
    target: 2,
  },
  {
    id: 'mano_ferma_br',
    name: 'Mano Ferma',
    tier: 'bronze',
    description: 'Hai eseguito 10 compressioni RCP durante le emergenze.',
    hint: 'Compressioni RCP: 10',
    icon: 'heart',
    stat: 'cprPerformed',
    target: 10,
  },

  // ARGENTO (4)
  {
    id: 'triage_ag',
    name: 'Esperto Triage',
    tier: 'silver',
    description: 'Hai gestito l’accettazione manuale di 15 pazienti.',
    hint: 'Check-in: 15 pazienti',
    icon: 'clipboard',
    stat: 'patientsCheckedIn',
    target: 15,
  },
  {
    id: 'salva_vite_ag',
    name: 'Salva Vite',
    tier: 'silver',
    description: 'Hai stabilizzato e dimesso 5 pazienti con successo.',
    hint: 'Pazienti salvati: 5',
    icon: 'shield',
    stat: 'patientsSaved',
    target: 5,
  },
  {
    id: 'shock_ag',
    name: 'Scossa Precisa',
    tier: 'silver',
    description: 'Hai erogato 5 scariche con il defibrillatore.',
    hint: 'Scariche defib: 5',
    icon: 'zap',
    stat: 'defibShocks',
    target: 5,
  },
  {
    id: 'farmacista_ag',
    name: 'Chimico di Reparto',
    tier: 'silver',
    description: 'Hai somministrato 10 farmaci o presidi terapeutici.',
    hint: 'Farmaci/presidi: 10',
    icon: 'pill',
    stat: 'medsGiven',
    target: 10,
  },

  // ORO (4)
  {
    id: 'primario_or',
    name: 'Primario d’Urgenza',
    tier: 'gold',
    description: 'Hai salvato e dimesso almeno 20 pazienti critici.',
    hint: 'Pazienti salvati: 20',
    icon: 'crown',
    stat: 'patientsSaved',
    target: 20,
  },
  {
    id: 'cuore_doro_or',
    name: 'Cuore d’Oro',
    tier: 'gold',
    description: 'Hai eseguito 50 compressioni RCP nella tua carriera.',
    hint: 'Compressioni RCP: 50',
    icon: 'heart',
    stat: 'cprPerformed',
    target: 50,
  },
  {
    id: 'maestro_defib_or',
    name: 'Maestro Defibrillatore',
    tier: 'gold',
    description: 'Hai erogato 15 scariche con il defibrillatore.',
    hint: 'Scariche defib: 15',
    icon: 'zap',
    stat: 'defibShocks',
    target: 15,
  },
  {
    id: 'leggenda_or',
    name: 'Leggenda del Reparto',
    tier: 'gold',
    description: 'Hai raggiunto almeno 3.000 punti carriera totali.',
    hint: 'Punteggio totale: 3.000',
    icon: 'star',
    stat: 'totalScore',
    target: 3000,
  },
];

export const ALL_BADGE_IDS: BadgeId[] = BADGE_DEFS.map((b) => b.id);

export const BADGE_BY_ID: Record<BadgeId, BadgeDef> = BADGE_DEFS.reduce(
  (acc, b) => {
    acc[b.id] = b;
    return acc;
  },
  {} as Record<BadgeId, BadgeDef>
);

export const TIER_META: Record<
  BadgeTier,
  {
    label: string;
    shortLabel: string;
    ringClass: string;
    bgClass: string;
    textClass: string;
    badgeBg: string;
    hex: string;
    glow: string;
  }
> = {
  bronze: {
    label: 'Bronzo',
    shortLabel: 'Bronzo',
    ringClass: 'border-amber-700/80',
    bgClass: 'bg-gradient-to-br from-amber-800/45 via-orange-950/55 to-stone-900/80',
    textClass: 'text-amber-300',
    badgeBg: 'bg-gradient-to-br from-amber-600 to-orange-900 text-amber-100',
    hex: '#cd7f32',
    glow: 'shadow-[0_0_22px_rgba(205,127,50,0.3)]',
  },
  silver: {
    label: 'Argento',
    shortLabel: 'Argento',
    ringClass: 'border-slate-300/75',
    bgClass: 'bg-gradient-to-br from-slate-300/20 via-slate-600/35 to-slate-900/85',
    textClass: 'text-slate-200',
    badgeBg: 'bg-gradient-to-br from-slate-200 via-slate-400 to-slate-600 text-slate-950',
    hex: '#cbd5e1',
    glow: 'shadow-[0_0_22px_rgba(203,213,225,0.28)]',
  },
  gold: {
    label: 'Oro',
    shortLabel: 'Oro',
    ringClass: 'border-yellow-400/85',
    bgClass: 'bg-gradient-to-br from-yellow-400/25 via-amber-600/30 to-stone-950/85',
    textClass: 'text-yellow-300',
    badgeBg: 'bg-gradient-to-br from-yellow-300 via-amber-400 to-amber-600 text-slate-950',
    hex: '#facc15',
    glow: 'shadow-[0_0_26px_rgba(250,204,21,0.38)]',
  },
};

export function isBadgeId(val: unknown): val is BadgeId {
  return typeof val === 'string' && val in BADGE_BY_ID;
}

export function computeUnlockedBadges(stats: ProfileStats, existing: BadgeId[] = []): BadgeId[] {
  const set = new Set<BadgeId>(existing.filter(isBadgeId));
  set.add('primo_turno');
  for (const def of BADGE_DEFS) {
    if (def.stat && typeof def.target === 'number') {
      if ((stats[def.stat] || 0) >= def.target) {
        set.add(def.id);
      }
    }
  }
  return ALL_BADGE_IDS.filter((id) => set.has(id));
}

export function getBadgeProgress(def: BadgeDef, stats: ProfileStats, unlocked: boolean): {
  current: number;
  target: number;
  pct: number;
} {
  if (!def.stat || typeof def.target !== 'number') {
    return { current: unlocked ? 1 : 0, target: 1, pct: unlocked ? 100 : 0 };
  }
  const raw = Math.max(0, Math.floor(stats[def.stat] || 0));
  const current = Math.min(def.target, raw);
  const pct = Math.min(100, Math.round((current / def.target) * 100));
  return { current, target: def.target, pct };
}

export function countBadgesByTier(badgeIds: BadgeId[]): Record<BadgeTier, number> {
  const counts: Record<BadgeTier, number> = { bronze: 0, silver: 0, gold: 0 };
  for (const id of badgeIds) {
    const def = BADGE_BY_ID[id];
    if (def) counts[def.tier] += 1;
  }
  return counts;
}

export function getHighestTier(badgeIds: BadgeId[]): 'none' | BadgeTier {
  const counts = countBadgesByTier(badgeIds);
  if (counts.gold > 0) return 'gold';
  if (counts.silver > 0) return 'silver';
  if (counts.bronze > 0) return 'bronze';
  return 'none';
}
