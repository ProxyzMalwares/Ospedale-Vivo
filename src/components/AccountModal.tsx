import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Award,
  Check,
  Eye,
  EyeOff,
  Globe,
  LogIn,
  LogOut,
  Search,
  Shield,
  User,
  Users,
  X,
} from 'lucide-react';
import { useAccount, type OtherProfileResult } from '../contexts/AccountContext';
import {
  BADGE_BY_ID,
  BADGE_DEFS,
  countBadgesByTier,
  getHighestTier,
  PROFILE_CONSTRAINTS,
  TIER_META,
  type BadgeId,
  type BadgeTier,
  type PublicProfileData,
} from '../shared/badges';
import { DOCTOR_ROLES, SCRUB_COLORS } from '../shared/hospitalData';
import type { DoctorRole, ScrubColor } from '../shared/types';
import { BadgeCard, BadgeIcon, TierChip } from './BadgeCard';

export type AccountModalTab = 'profile' | 'inventory' | 'directory';

interface AccountModalProps {
  isOpen: boolean;
  initialTab?: AccountModalTab;
  viewUid?: string | null;
  onSelectViewUid: (uid: string | null) => void;
  onClose: () => void;
  onProfileSynced?: (profile: PublicProfileData) => void;
}

function TierSummaryBar({ badgeIds }: { badgeIds: BadgeId[] }) {
  const counts = countBadgesByTier(badgeIds);
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <div className="px-2.5 py-1 rounded-xl bg-amber-900/40 border border-amber-700/60 text-amber-200 font-bold flex items-center gap-1.5 tabular-nums">
        <span className="w-2.5 h-2.5 rounded-full bg-gradient-to-br from-amber-400 to-orange-700" />
        <span>Bronzo: {counts.bronze}/4</span>
      </div>
      <div className="px-2.5 py-1 rounded-xl bg-slate-700/40 border border-slate-400/50 text-slate-100 font-bold flex items-center gap-1.5 tabular-nums">
        <span className="w-2.5 h-2.5 rounded-full bg-gradient-to-br from-slate-100 to-slate-500" />
        <span>Argento: {counts.silver}/4</span>
      </div>
      <div className="px-2.5 py-1 rounded-xl bg-yellow-500/20 border border-yellow-400/60 text-yellow-200 font-bold flex items-center gap-1.5 tabular-nums">
        <span className="w-2.5 h-2.5 rounded-full bg-gradient-to-br from-yellow-200 to-amber-500" />
        <span>Oro: {counts.gold}/4</span>
      </div>
    </div>
  );
}

function CareerStatsGrid({ data }: { data: PublicProfileData }) {
  const items = [
    { label: 'Pazienti salvati', value: data.patientsSaved, accent: 'text-emerald-300' },
    { label: 'Check-In fatti', value: data.patientsCheckedIn, accent: 'text-sky-300' },
    { label: 'Monitor ECG', value: data.ecgAttached, accent: 'text-teal-300' },
    { label: 'Defibrillazioni', value: data.defibShocks, accent: 'text-amber-300' },
    { label: 'Compressioni RCP', value: data.cprPerformed, accent: 'text-rose-300' },
    { label: 'Farmaci dati', value: data.medsGiven, accent: 'text-violet-300' },
    { label: 'Punti carriera', value: data.totalScore, accent: 'text-yellow-300' },
    { label: 'Badge totali', value: `${data.unlockedBadges.length}/${BADGE_DEFS.length}`, accent: 'text-white' },
  ];
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
      {items.map((st) => (
        <div
          key={st.label}
          className="rounded-xl bg-white/[0.04] border border-white/10 px-3 py-2.5"
        >
          <div className={`text-lg font-black tabular-nums leading-tight ${st.accent}`}>
            {st.value}
          </div>
          <div className="text-[10.5px] text-white/55 mt-0.5 truncate">{st.label}</div>
        </div>
      ))}
    </div>
  );
}

function FeaturedBadgesRow({ featuredIds }: { featuredIds: BadgeId[] }) {
  const slots: Array<BadgeId | null> = [
    featuredIds[0] || null,
    featuredIds[1] || null,
    featuredIds[2] || null,
  ];
  return (
    <div className="grid grid-cols-3 gap-2.5">
      {slots.map((id, idx) => {
        if (!id || !BADGE_BY_ID[id]) {
          return (
            <div
              key={`empty-${idx}`}
              className="rounded-xl border border-dashed border-white/15 bg-black/20 p-2.5 flex flex-col items-center justify-center gap-1 min-h-[76px]"
            >
              <Award className="w-4 h-4 text-white/25" />
              <span className="text-[10px] text-white/35">Slot libero</span>
            </div>
          );
        }
        const def = BADGE_BY_ID[id];
        const meta = TIER_META[def.tier];
        return (
          <div
            key={id}
            className={`rounded-xl border ${meta.ringClass} ${meta.bgClass} ${meta.glow} p-2.5 flex flex-col items-center justify-center gap-1 text-center min-h-[76px]`}
          >
            <div className={`w-8 h-8 rounded-lg ${meta.badgeBg} flex items-center justify-center shadow`}>
              <BadgeIcon icon={def.icon} className="w-4 h-4" />
            </div>
            <span className="text-[10.5px] font-bold text-white leading-tight line-clamp-1">
              {def.name}
            </span>
            <span className={`text-[9px] font-black uppercase ${meta.textClass}`}>
              {meta.label}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function AccountModal({
  isOpen,
  initialTab = 'profile',
  viewUid = null,
  onSelectViewUid,
  onClose,
  onProfileSynced,
}: AccountModalProps) {
  const {
    user,
    profile,
    authBusy,
    authError,
    signInWithGoogle,
    signOutAccount,
    updateProfilePresentation,
    fetchOtherProfile,
    fetchPublicDirectory,
    clearAuthError,
  } = useAccount();

  const [tab, setTab] = useState<AccountModalTab>(initialTab);
  const [tierFilter, setTierFilter] = useState<'all' | BadgeTier>('all');
  const [ownedFilter, setOwnedFilter] = useState<'all' | 'unlocked' | 'locked'>('all');

  // Editable own profile state
  const [editName, setEditName] = useState('');
  const [editRole, setEditRole] = useState<DoctorRole>('Medico di Urgenza');
  const [editColor, setEditColor] = useState<ScrubColor>('teal');
  const [editBio, setEditBio] = useState('');
  const [editPublic, setEditPublic] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  // Other player viewer state
  const [otherResult, setOtherResult] = useState<OtherProfileResult | null>(null);
  const [otherLoading, setOtherLoading] = useState(false);

  // Directory state
  const [directory, setDirectory] = useState<PublicProfileData[]>([]);
  const [dirLoading, setDirLoading] = useState(false);
  const [dirQuery, setDirQuery] = useState('');

  const viewingOther = Boolean(viewUid && viewUid !== profile?.uid);

  useEffect(() => {
    if (isOpen) {
      setTab(initialTab);
    }
  }, [isOpen, initialTab]);

  // Keep form synced with loaded profile
  useEffect(() => {
    if (profile && isOpen) {
      setEditName(profile.displayName);
      setEditRole(profile.role);
      setEditColor(profile.scrubColor);
      setEditBio(profile.bio);
      setEditPublic(profile.isPublic);
    }
  }, [profile, isOpen]);

  // Load another player's profile whenever viewUid changes
  useEffect(() => {
    if (!isOpen || !viewUid || viewUid === profile?.uid) {
      setOtherResult(null);
      return;
    }
    let cancelled = false;
    setOtherLoading(true);
    setOtherResult(null);
    fetchOtherProfile(viewUid).then((res) => {
      if (!cancelled) {
        setOtherResult(res);
        setOtherLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, viewUid, profile?.uid, user?.uid, fetchOtherProfile]);

  // Load public doctors directory when tab is opened
  useEffect(() => {
    if (!isOpen || viewingOther || tab !== 'directory' || !user) return;
    let cancelled = false;
    setDirLoading(true);
    fetchPublicDirectory().then((list) => {
      if (!cancelled) {
        setDirectory(list);
        setDirLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, viewingOther, tab, user, fetchPublicDirectory]);

  const filteredDirectory = useMemo(() => {
    const q = dirQuery.trim().toLowerCase();
    if (!q) return directory;
    return directory.filter(
      (d) => d.displayName.toLowerCase().includes(q) || d.role.toLowerCase().includes(q)
    );
  }, [directory, dirQuery]);

  const filterBadges = (target: PublicProfileData) => {
    const unlockedSet = new Set(target.unlockedBadges);
    return BADGE_DEFS.filter((b) => {
      if (tierFilter !== 'all' && b.tier !== tierFilter) return false;
      const isUnlocked = unlockedSet.has(b.id);
      if (ownedFilter === 'unlocked' && !isUnlocked) return false;
      if (ownedFilter === 'locked' && isUnlocked) return false;
      return true;
    });
  };

  if (!isOpen) return null;

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedNotice(false);
    const ok = await updateProfilePresentation({
      displayName: editName,
      role: editRole,
      scrubColor: editColor,
      bio: editBio,
      isPublic: editPublic,
    });
    setSaving(false);
    if (ok) {
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 2400);
      if (profile && onProfileSynced) {
        onProfileSynced({
          ...profile,
          displayName: editName.trim() || profile.displayName,
          role: editRole,
          scrubColor: editColor,
          bio: editBio.trim(),
          isPublic: editPublic,
        });
      }
    }
  };

  const handleToggleFeatured = async (badgeId: BadgeId) => {
    if (!profile) return;
    const isAlready = profile.featuredBadges.includes(badgeId);
    const nextFeatured = isAlready
      ? profile.featuredBadges.filter((id) => id !== badgeId)
      : [...profile.featuredBadges, badgeId].slice(0, PROFILE_CONSTRAINTS.MAX_FEATURED_BADGES);
    const ok = await updateProfilePresentation({ featuredBadges: nextFeatured });
    if (ok && onProfileSynced) {
      onProfileSynced({ ...profile, featuredBadges: nextFeatured });
    }
  };

  const handleGoogleSignIn = async () => {
    const signed = await signInWithGoogle();
    if (signed && onProfileSynced) {
      onProfileSynced(signed);
    }
  };

  const avatarRingClass = (tier: 'none' | BadgeTier) => {
    if (tier === 'gold') return 'ring-2 ring-yellow-400 shadow-[0_0_20px_rgba(250,204,21,0.45)]';
    if (tier === 'silver') return 'ring-2 ring-slate-200 shadow-[0_0_16px_rgba(203,213,225,0.35)]';
    if (tier === 'bronze') return 'ring-2 ring-amber-600 shadow-[0_0_16px_rgba(205,127,50,0.35)]';
    return 'ring-1 ring-white/25';
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 sm:p-5 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="liquid-glass-dark w-full max-w-3xl max-h-[90vh] rounded-3xl border border-white/20 flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-white/10">
          <div className="flex items-center gap-2.5 min-w-0">
            {viewingOther && (
              <button
                onClick={() => onSelectViewUid(null)}
                className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer shrink-0"
                title="Torna al mio account"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-extrabold text-white truncate">
                {viewingOther ? 'Profilo Medico' : 'Account & Inventario Badge'}
              </h2>
              <p className="text-[11px] text-white/55 truncate">
                {viewingOther
                  ? 'Visualizzazione pubblica della carriera e delle medaglie'
                  : 'I tuoi progressi e badge di bronzo, argento e oro restano salvati sempre'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl text-white/60 hover:text-white hover:bg-white/10 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Auth Error Banner */}
        {authError && (
          <div className="mx-5 mt-4 rounded-xl bg-red-950/75 border border-red-500/50 px-3.5 py-2.5 text-xs text-red-100 flex items-center justify-between gap-2">
            <span>{authError}</span>
            <button onClick={clearAuthError} className="text-red-200 hover:text-white cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* VIEW 1: Inspecting another player's profile */}
        {viewingOther ? (
          <div className="flex-1 overflow-y-auto clinical-scroll p-5 space-y-5">
            {otherLoading ? (
              <div className="py-16 text-center text-sm text-white/65">
                Caricamento profilo medico...
              </div>
            ) : otherResult?.status === 'auth_required' ? (
              <div className="py-12 max-w-md mx-auto text-center space-y-4">
                <div className="w-14 h-14 mx-auto rounded-2xl bg-teal-500/20 border border-teal-300/40 flex items-center justify-center">
                  <Shield className="w-7 h-7 text-teal-300" />
                </div>
                <h3 className="text-lg font-extrabold text-white">
                  Accedi per vedere gli altri profili
                </h3>
                <p className="text-xs text-white/65 leading-relaxed">
                  Crea o accedi al tuo account Google gratuito per ispezionare l’inventario badge e le statistiche degli altri medici in reparto.
                </p>
                <button
                  onClick={handleGoogleSignIn}
                  disabled={authBusy}
                  className="px-5 py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 text-sm font-extrabold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <LogIn className="w-4 h-4" />
                  <span>{authBusy ? 'Accesso in corso...' : 'Accedi con Google'}</span>
                </button>
              </div>
            ) : otherResult?.status === 'private' ? (
              <div className="py-14 text-center space-y-2">
                <EyeOff className="w-8 h-8 text-white/40 mx-auto" />
                <p className="text-sm font-bold text-white">Profilo privato</p>
                <p className="text-xs text-white/55">
                  Questo medico ha scelto di nascondere il proprio profilo pubblico.
                </p>
              </div>
            ) : otherResult?.status === 'not_found' ? (
              <div className="py-14 text-center space-y-2">
                <User className="w-8 h-8 text-white/40 mx-auto" />
                <p className="text-sm font-bold text-white">Account non trovato</p>
                <p className="text-xs text-white/55">
                  Questo giocatore potrebbe star giocando come ospite senza account registrato.
                </p>
              </div>
            ) : otherResult?.status === 'error' ? (
              <div className="py-14 text-center text-sm text-red-200">
                {otherResult.message}
              </div>
            ) : otherResult?.status === 'ok' ? (
              (() => {
                const other = otherResult.profile;
                const highest = getHighestTier(other.unlockedBadges);
                const badges = filterBadges(other);
                return (
                  <>
                    {/* Header card */}
                    <div className="rounded-2xl bg-white/[0.04] border border-white/15 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="flex items-center gap-3.5 min-w-0">
                        <div
                          className={`w-14 h-14 rounded-2xl flex items-center justify-center text-xl font-black text-white shrink-0 ${avatarRingClass(
                            highest
                          )}`}
                          style={{ backgroundColor: SCRUB_COLORS[other.scrubColor].hex }}
                        >
                          {other.displayName.slice(0, 1).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="text-lg font-extrabold text-white truncate">
                              {other.displayName}
                            </h3>
                            <TierChip tier={highest} />
                          </div>
                          <p className="text-xs text-teal-300 font-semibold">{other.role}</p>
                          {other.bio && (
                            <p className="text-xs text-white/65 mt-1 leading-snug">{other.bio}</p>
                          )}
                        </div>
                      </div>
                      <TierSummaryBar badgeIds={other.unlockedBadges} />
                    </div>

                    {/* Featured Medals */}
                    <div className="space-y-2">
                      <h4 className="text-xs font-bold text-white/75 uppercase tracking-wider">
                        Badge in Vetrina
                      </h4>
                      <FeaturedBadgesRow featuredIds={other.featuredBadges} />
                    </div>

                    {/* Stats */}
                    <div className="space-y-2">
                      <h4 className="text-xs font-bold text-white/75 uppercase tracking-wider">
                        Statistiche di Carriera
                      </h4>
                      <CareerStatsGrid data={other} />
                    </div>

                    {/* Read-only full badge inventory */}
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <h4 className="text-xs font-bold text-white/75 uppercase tracking-wider">
                          Inventario Badge ({other.unlockedBadges.length}/{BADGE_DEFS.length})
                        </h4>
                        <div className="flex items-center gap-1">
                          {(['all', 'bronze', 'silver', 'gold'] as const).map((tf) => (
                            <button
                              key={tf}
                              onClick={() => setTierFilter(tf)}
                              className={`px-2.5 py-1 rounded-lg text-[10.5px] font-bold cursor-pointer transition ${
                                tierFilter === tf
                                  ? 'bg-teal-500 text-slate-950'
                                  : 'bg-white/10 text-white/70 hover:text-white'
                              }`}
                            >
                              {tf === 'all' ? 'Tutti' : TIER_META[tf].label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                        {badges.map((def) => (
                          <BadgeCard
                            key={def.id}
                            def={def}
                            unlocked={other.unlockedBadges.includes(def.id)}
                            stats={other}
                            featured={other.featuredBadges.includes(def.id)}
                          />
                        ))}
                      </div>
                    </div>
                  </>
                );
              })()
            ) : null}
          </div>
        ) : !user || !profile ? (
          /* VIEW 2: Guest Sign-In / Create Account Prompt */
          <div className="flex-1 overflow-y-auto clinical-scroll p-6 sm:p-8 flex flex-col items-center justify-center text-center gap-5">
            <div className="flex items-center gap-3">
              {(['bronze', 'silver', 'gold'] as BadgeTier[]).map((t) => (
                <div
                  key={t}
                  className={`w-14 h-14 rounded-2xl border ${TIER_META[t].ringClass} ${TIER_META[t].badgeBg} ${TIER_META[t].glow} flex items-center justify-center`}
                >
                  <Award className="w-7 h-7" />
                </div>
              ))}
            </div>
            <div className="max-w-md space-y-2">
              <h3 className="text-xl font-extrabold text-white">
                Crea il tuo Account Medico Permanente
              </h3>
              <p className="text-xs sm:text-sm text-white/70 leading-relaxed">
                Accedi una sola volta con Google per salvare per sempre il tuo profilo, i tuoi punteggi, sbloccare tutti i <strong>12 badge di Bronzo, Argento e Oro</strong> e visitare il profilo degli altri giocatori online.
              </p>
            </div>
            <button
              onClick={handleGoogleSignIn}
              disabled={authBusy}
              className="px-6 py-3 rounded-2xl bg-gradient-to-r from-teal-400 to-cyan-400 hover:brightness-110 text-slate-950 text-sm font-black shadow-lg flex items-center gap-2.5 cursor-pointer transition disabled:opacity-50"
            >
              <LogIn className="w-4 h-4" />
              <span>{authBusy ? 'Connessione in corso...' : 'Accedi / Crea Account con Google'}</span>
            </button>
            <p className="text-[11px] text-white/45">
              La tua email resta privata e non viene mai mostrata agli altri giocatori.
            </p>
          </div>
        ) : (
          /* VIEW 3: Signed-in own account with 3 tabs */
          <>
            {/* Navigation Tabs */}
            <div className="flex items-center gap-1.5 px-5 pt-3.5 pb-2 border-b border-white/10 overflow-x-auto">
              {[
                { id: 'profile' as const, label: 'Il Mio Profilo', icon: User },
                {
                  id: 'inventory' as const,
                  label: `Inventario Badge (${profile.unlockedBadges.length}/${BADGE_DEFS.length})`,
                  icon: Award,
                },
                { id: 'directory' as const, label: 'Altri Medici', icon: Users },
              ].map((item) => {
                const Icon = item.icon;
                const active = tab === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => setTab(item.id)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-teal-500/25 border border-teal-300/50 text-teal-100'
                        : 'bg-white/5 border border-transparent text-white/65 hover:text-white hover:bg-white/10'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex-1 overflow-y-auto clinical-scroll p-5 space-y-5">
              {tab === 'profile' && (
                <>
                  {/* Profile Hero */}
                  <div className="rounded-2xl bg-white/[0.04] border border-white/15 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div
                        className={`w-14 h-14 rounded-2xl flex items-center justify-center text-xl font-black text-white shrink-0 ${avatarRingClass(
                          getHighestTier(profile.unlockedBadges)
                        )}`}
                        style={{ backgroundColor: SCRUB_COLORS[profile.scrubColor].hex }}
                      >
                        {profile.displayName.slice(0, 1).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-lg font-extrabold text-white truncate">
                            {profile.displayName}
                          </h3>
                          <TierChip tier={getHighestTier(profile.unlockedBadges)} />
                        </div>
                        <p className="text-xs text-teal-300 font-semibold">{profile.role}</p>
                        <p className="text-[11px] text-white/45 truncate mt-0.5">
                          Account collegato · {profile.isPublic ? 'Profilo pubblico' : 'Profilo privato'}
                        </p>
                      </div>
                    </div>
                    <button
                      onClick={() => void signOutAccount()}
                      className="px-3 py-2 rounded-xl bg-white/10 hover:bg-red-500/25 border border-white/15 hover:border-red-400/40 text-xs font-bold text-white/85 hover:text-red-100 flex items-center gap-1.5 cursor-pointer self-start sm:self-center shrink-0"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Esci</span>
                    </button>
                  </div>

                  <TierSummaryBar badgeIds={profile.unlockedBadges} />

                  {/* Featured Badges Showcase */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-bold text-white/75 uppercase tracking-wider">
                        Vetrina Profilo (max 3 badge)
                      </h4>
                      <button
                        onClick={() => setTab('inventory')}
                        className="text-[11px] font-bold text-teal-300 hover:text-teal-200 cursor-pointer"
                      >
                        Gestisci nell’Inventario →
                      </button>
                    </div>
                    <FeaturedBadgesRow featuredIds={profile.featuredBadges} />
                  </div>

                  {/* Career Stats */}
                  <div className="space-y-2">
                    <h4 className="text-xs font-bold text-white/75 uppercase tracking-wider">
                      Statistiche Salvate
                    </h4>
                    <CareerStatsGrid data={profile} />
                  </div>

                  {/* Edit Form */}
                  <form
                    onSubmit={handleSaveProfile}
                    className="rounded-2xl bg-black/25 border border-white/10 p-4 space-y-3.5"
                  >
                    <h4 className="text-xs font-bold text-white uppercase tracking-wider">
                      Personalizza Account
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-white/60 mb-1">
                          Nome del medico
                        </label>
                        <input
                          type="text"
                          maxLength={PROFILE_CONSTRAINTS.NAME_MAX}
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          className="w-full rounded-xl bg-white/10 border border-white/15 px-3 py-2 text-xs text-white focus:outline-none focus:border-teal-300/60"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-white/60 mb-1">
                          Ruolo preferito
                        </label>
                        <select
                          value={editRole}
                          onChange={(e) => setEditRole(e.target.value as DoctorRole)}
                          className="w-full rounded-xl bg-slate-900 border border-white/15 px-3 py-2 text-xs text-white focus:outline-none focus:border-teal-300/60 cursor-pointer"
                        >
                          {DOCTOR_ROLES.map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div>
                      <div className="text-[11px] font-semibold text-white/60 mb-1.5">
                        Colore divisa
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {(Object.keys(SCRUB_COLORS) as ScrubColor[]).map((k) => {
                          const active = editColor === k;
                          return (
                            <button
                              key={k}
                              type="button"
                              onClick={() => setEditColor(k)}
                              className={`px-2.5 py-2 rounded-xl border text-xs font-semibold flex items-center gap-2 cursor-pointer transition ${
                                active
                                  ? 'bg-white/15 border-teal-300 text-white'
                                  : 'bg-white/5 border-white/10 text-white/65 hover:text-white'
                              }`}
                            >
                              <span
                                className="w-3 h-3 rounded-sm shrink-0"
                                style={{ backgroundColor: SCRUB_COLORS[k].hex }}
                              />
                              <span className="truncate">{SCRUB_COLORS[k].label.split(' ')[0]}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-white/60 mb-1">
                        Bio breve ({editBio.length}/{PROFILE_CONSTRAINTS.BIO_MAX})
                      </label>
                      <textarea
                        rows={2}
                        maxLength={PROFILE_CONSTRAINTS.BIO_MAX}
                        value={editBio}
                        onChange={(e) => setEditBio(e.target.value)}
                        placeholder="Es. Specialista in rianimazione e defibrillazione rapida!"
                        className="w-full rounded-xl bg-white/10 border border-white/15 px-3 py-2 text-xs text-white placeholder-white/35 focus:outline-none focus:border-teal-300/60 resize-none"
                      />
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                      <button
                        type="button"
                        onClick={() => setEditPublic((v) => !v)}
                        className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-2 cursor-pointer transition ${
                          editPublic
                            ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-100'
                            : 'bg-white/5 border-white/15 text-white/70'
                        }`}
                      >
                        {editPublic ? (
                          <Globe className="w-3.5 h-3.5 text-emerald-300" />
                        ) : (
                          <EyeOff className="w-3.5 h-3.5 text-white/50" />
                        )}
                        <span>
                          {editPublic
                            ? 'Profilo visibile agli altri medici'
                            : 'Profilo privato (nascosto)'}
                        </span>
                      </button>

                      <button
                        type="submit"
                        disabled={saving || !editName.trim()}
                        className="px-5 py-2 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {savedNotice ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>Salvato!</span>
                          </>
                        ) : (
                          <span>{saving ? 'Salvataggio...' : 'Salva modifiche'}</span>
                        )}
                      </button>
                    </div>
                  </form>
                </>
              )}

              {tab === 'inventory' && (
                <>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <TierSummaryBar badgeIds={profile.unlockedBadges} />
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(['all', 'bronze', 'silver', 'gold'] as const).map((tf) => (
                        <button
                          key={tf}
                          onClick={() => setTierFilter(tf)}
                          className={`px-2.5 py-1 rounded-lg text-[10.5px] font-bold cursor-pointer transition ${
                            tierFilter === tf
                              ? 'bg-teal-500 text-slate-950'
                              : 'bg-white/10 text-white/70 hover:text-white'
                          }`}
                        >
                          {tf === 'all' ? 'Tutti' : TIER_META[tf].label}
                        </button>
                      ))}
                      <span className="text-white/25 mx-0.5">|</span>
                      {(['all', 'unlocked', 'locked'] as const).map((of) => (
                        <button
                          key={of}
                          onClick={() => setOwnedFilter(of)}
                          className={`px-2.5 py-1 rounded-lg text-[10.5px] font-bold cursor-pointer transition ${
                            ownedFilter === of
                              ? 'bg-white/25 text-white'
                              : 'bg-white/5 text-white/55 hover:text-white'
                          }`}
                        >
                          {of === 'all' ? 'Stato: Tutti' : of === 'unlocked' ? 'Sbloccati' : 'Bloccati'}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                    {filterBadges(profile).map((def) => {
                      const unlocked = profile.unlockedBadges.includes(def.id);
                      const featured = profile.featuredBadges.includes(def.id);
                      return (
                        <BadgeCard
                          key={def.id}
                          def={def}
                          unlocked={unlocked}
                          stats={profile}
                          featured={featured}
                          canToggleFeatured
                          featuredFull={profile.featuredBadges.length >= PROFILE_CONSTRAINTS.MAX_FEATURED_BADGES}
                          onToggleFeatured={() => void handleToggleFeatured(def.id)}
                        />
                      );
                    })}
                  </div>
                </>
              )}

              {tab === 'directory' && (
                <>
                  <div className="relative">
                    <Search className="w-4 h-4 text-white/40 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={dirQuery}
                      onChange={(e) => setDirQuery(e.target.value)}
                      placeholder="Cerca un medico per nome o ruolo..."
                      className="w-full rounded-xl bg-white/10 border border-white/15 pl-10 pr-4 py-2 text-xs text-white placeholder-white/40 focus:outline-none focus:border-teal-300/60"
                    />
                  </div>

                  {dirLoading ? (
                    <div className="py-12 text-center text-xs text-white/60">
                      Caricamento elenco medici pubblici...
                    </div>
                  ) : filteredDirectory.length === 0 ? (
                    <div className="py-12 text-center text-xs text-white/55">
                      Nessun medico trovato con questa ricerca.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {filteredDirectory.map((docItem) => {
                        const isMe = docItem.uid === profile.uid;
                        const counts = countBadgesByTier(docItem.unlockedBadges);
                        const highest = getHighestTier(docItem.unlockedBadges);
                        return (
                          <button
                            key={docItem.uid}
                            type="button"
                            onClick={() => {
                              if (isMe) {
                                setTab('profile');
                              } else {
                                onSelectViewUid(docItem.uid);
                              }
                            }}
                            className="text-left rounded-2xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/12 hover:border-teal-300/45 p-3.5 transition flex items-center gap-3 cursor-pointer"
                          >
                            <div
                              className={`w-11 h-11 rounded-xl flex items-center justify-center text-sm font-black text-white shrink-0 ${avatarRingClass(
                                highest
                              )}`}
                              style={{ backgroundColor: SCRUB_COLORS[docItem.scrubColor].hex }}
                            >
                              {docItem.displayName.slice(0, 1).toUpperCase()}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="text-xs font-extrabold text-white truncate">
                                  {docItem.displayName}
                                  {isMe ? ' (Tu)' : ''}
                                </span>
                                <TierChip tier={highest} />
                              </div>
                              <div className="text-[11px] text-white/55 truncate">{docItem.role}</div>
                              <div className="flex items-center gap-2 mt-1 text-[10px] font-mono-tabular">
                                <span className="text-amber-300">B:{counts.bronze}</span>
                                <span className="text-slate-200">A:{counts.silver}</span>
                                <span className="text-yellow-300">O:{counts.gold}</span>
                                <span className="text-white/40">· {docItem.totalScore} pt</span>
                              </div>
                            </div>
                            <Eye className="w-4 h-4 text-teal-300/80 shrink-0" />
                          </button>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
