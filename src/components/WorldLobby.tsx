import { useEffect, useRef, useState } from 'react';
import { Plus, Users, X, ArrowRight, RefreshCw, Download, Award, User } from 'lucide-react';
import { DOCTOR_ROLES, SCRUB_COLORS } from '../shared/hospitalData';
import type { DoctorRole, ScrubColor, WorldSummary } from '../shared/types';
import { ASSET_URLS, ensureSpritesLoaded, getDoctorSprite } from '../game/spriteProcessor';
import { PWAInstallButton } from './PWAInstallButton';
import { useAccount } from '../contexts/AccountContext';
import { BADGE_DEFS, countBadgesByTier, getHighestTier } from '../shared/badges';
import { TierChip } from './BadgeCard';
import type { AccountModalTab } from './AccountModal';

interface WorldLobbyProps {
  worlds: WorldSummary[];
  connected: boolean;
  errorMessage: string | null;
  onDismissError: () => void;
  onRefresh: () => void;
  onJoinWorld: (worldId: string, playerName: string, role: DoctorRole, scrubColor: ScrubColor) => void;
  onCreateWorld: (
    worldName: string,
    description: string,
    maxPlayers: number,
    playerName: string,
    role: DoctorRole,
    scrubColor: ScrubColor
  ) => void;
  onOpenDownload?: () => void;
  onOpenAccount?: (tab?: AccountModalTab, viewUid?: string | null) => void;
}

const STORAGE_KEY = 'ps_vivo_profile_v1';

export function WorldLobby({
  worlds,
  connected,
  errorMessage,
  onDismissError,
  onRefresh,
  onJoinWorld,
  onCreateWorld,
  onOpenDownload,
  onOpenAccount,
}: WorldLobbyProps) {
  const { profile } = useAccount();
  const [playerName, setPlayerName] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      return typeof saved.name === 'string' && saved.name.trim() ? saved.name : 'Dott. Marco';
    } catch {
      return 'Dott. Marco';
    }
  });
  const [role, setRole] = useState<DoctorRole>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      return DOCTOR_ROLES.includes(saved.role) ? saved.role : 'Medico di Urgenza';
    } catch {
      return 'Medico di Urgenza';
    }
  });
  const [scrubColor, setScrubColor] = useState<ScrubColor>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      return saved.scrubColor && saved.scrubColor in SCRUB_COLORS ? saved.scrubColor : 'teal';
    } catch {
      return 'teal';
    }
  });

  const [filterMode, setFilterMode] = useState<'all' | 'populated'>('all');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newWorldName, setNewWorldName] = useState('');
  const [newWorldDesc, setNewWorldDesc] = useState('');
  const [newWorldMax, setNewWorldMax] = useState(8);
  const [spritesReady, setSpritesReady] = useState(false);
  const previewRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    ensureSpritesLoaded().then(() => setSpritesReady(true));
  }, []);

  // Sync lobby doctor fields with persistent account when loaded
  useEffect(() => {
    if (profile) {
      setPlayerName(profile.displayName);
      setRole(profile.role);
      setScrubColor(profile.scrubColor);
    }
  }, [profile]);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ name: playerName, role, scrubColor })
      );
    } catch {
      // ignore storage errors
    }
  }, [playerName, role, scrubColor]);

  // Draw live realistic doctor avatar preview matching chosen uniform color
  useEffect(() => {
    if (!spritesReady) return;
    const canvas = previewRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const sp = getDoctorSprite(scrubColor);
    if (!sp) return;
    const h = canvas.height - 16;
    const w = h * sp.aspect;
    ctx.drawImage(sp.canvas, (canvas.width - w) / 2, canvas.height - h - 6, w, h);
  }, [scrubColor, spritesReady]);

  const filteredWorlds = worlds.filter((w) =>
    filterMode === 'populated' ? w.playerCount > 0 : true
  );
  const totalOnline = worlds.reduce((acc, w) => acc + w.playerCount, 0);

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const safeWorld = newWorldName.trim() || `Turno di ${playerName.trim() || 'Dottore'}`;
    onCreateWorld(
      safeWorld,
      newWorldDesc.trim() || 'Reparto pronto soccorso aperto a tutti i medici online.',
      newWorldMax,
      playerName.trim() || 'Dott. Marco',
      role,
      scrubColor
    );
    setShowCreateModal(false);
    setNewWorldName('');
    setNewWorldDesc('');
  };

  return (
    <div className="relative min-h-screen w-full overflow-y-auto bg-[#0B1218]">
      {/* Realistic hospital corridor backdrop */}
      <img
        src={ASSET_URLS.lobbyBg}
        alt="Corridoio Pronto Soccorso moderno"
        referrerPolicy="no-referrer"
        className="fixed inset-0 h-full w-full object-cover opacity-35"
      />
      <div className="fixed inset-0 bg-gradient-to-br from-[#070D13]/95 via-[#0B1218]/88 to-[#0B1218]/92" />

      <div className="relative z-10 max-w-6xl mx-auto px-6 py-8 md:py-10 min-h-screen flex flex-col">
        {/* Clean 3-zone Liquid Glass top bar */}
        <header className="liquid-glass rounded-2xl flex items-center justify-between gap-8 px-5 py-3.5 mb-4">
          <div className="text-xl font-extrabold tracking-tight text-white whitespace-nowrap shrink-0">
            Pronto Soccorso Vivo
          </div>
          <nav className="hidden sm:flex items-center gap-6 text-sm text-white/80">
            <span className="whitespace-nowrap shrink-0 tabular-nums">
              {worlds.length} ospedali aperti
            </span>
            <span className="text-white/30" aria-hidden="true">·</span>
            <span className="whitespace-nowrap shrink-0 tabular-nums">
              {totalOnline} {totalOnline === 1 ? 'medico online' : 'medici online'}
            </span>
          </nav>
          <div className="flex items-center gap-2 shrink-0">
            {onOpenDownload && (
              <button
                onClick={onOpenDownload}
                className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs sm:text-sm font-semibold transition flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                title="Pagina Download Windows / MacOS / Android / iOS"
              >
                <Download className="w-4 h-4 text-sky-300" />
                <span className="hidden md:inline">Download App</span>
                <span className="md:hidden">App</span>
              </button>
            )}
            {onOpenAccount && (
              <button
                onClick={() => onOpenAccount(profile ? 'inventory' : 'profile', null)}
                className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs sm:text-sm font-semibold transition flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                title={profile ? 'Account e Inventario Badge' : 'Accedi o crea account'}
              >
                {profile ? (
                  <>
                    <Award className="w-4 h-4 text-yellow-300" />
                    <span className="hidden md:inline max-w-[110px] truncate">{profile.displayName}</span>
                    <span className="text-[11px] font-mono-tabular text-teal-200">
                      {profile.unlockedBadges.length}/{BADGE_DEFS.length}
                    </span>
                  </>
                ) : (
                  <>
                    <User className="w-4 h-4 text-teal-300" />
                    <span className="hidden sm:inline">Account</span>
                  </>
                )}
              </button>
            )}
            <PWAInstallButton />
            <button
              onClick={() => setShowCreateModal(true)}
              className="px-4 py-2 rounded-xl bg-teal-500/85 hover:bg-teal-400 text-slate-950 text-sm font-bold transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer shadow-lg"
            >
              <Plus className="w-4 h-4" />
              <span className="hidden sm:inline">Crea Nuovo Mondo</span>
              <span className="sm:hidden">Nuovo</span>
            </button>
          </div>
        </header>

        {errorMessage && (
          <div className="mt-5 px-4 py-3 rounded-xl bg-red-950/80 border border-red-700/60 text-red-100 text-sm flex items-center justify-between gap-3">
            <span>{errorMessage}</span>
            <button
              onClick={onDismissError}
              className="p-1 text-red-300 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Main 2-column split */}
        <main className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start flex-1">
          {/* Left: Hero copy + Realistic doctor profile setup */}
          <section className="lg:col-span-5 space-y-6">
            <div>
              <h1 className="text-3xl md:text-4xl font-extrabold tracking-tight text-white leading-tight">
                Gestisci il reparto con altri medici online.
              </h1>
              <p className="mt-3 text-sm md:text-base text-slate-300 leading-relaxed">
                Effettua il check-in manuale in Accettazione, porta i monitor ECG e il
                defibrillatore ai letti, riconosci fibrillazione ventricolare, TV senza polso o
                asistolia e somministra adrenalina e farmaci dalla farmacia di reparto.
              </p>
            </div>

            {/* Doctor Customization Card */}
            <div className="rounded-2xl bg-[#111A23]/92 border border-slate-800 p-5 space-y-4">
              <div className="flex gap-4 items-center">
                <div className="w-24 h-36 rounded-xl bg-gradient-to-b from-slate-800/80 to-slate-900 border border-slate-700/60 flex items-center justify-center overflow-hidden shrink-0">
                  <canvas ref={previewRef} width={96} height={144} className="w-full h-full" />
                </div>
                <div className="flex-1 space-y-3 min-w-0">
                  <div>
                    <label
                      htmlFor="doc-name"
                      className="block text-xs font-semibold text-slate-400 mb-1"
                    >
                      Nome del medico
                    </label>
                    <input
                      id="doc-name"
                      type="text"
                      maxLength={24}
                      value={playerName}
                      onChange={(e) => setPlayerName(e.target.value)}
                      placeholder="Es. Dott. Rossi"
                      className="w-full px-3 py-2 rounded-lg bg-[#0A1118] border border-slate-700 focus:border-teal-500 outline-none text-sm text-white"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="doc-role"
                      className="block text-xs font-semibold text-slate-400 mb-1"
                    >
                      Ruolo in reparto
                    </label>
                    <select
                      id="doc-role"
                      value={role}
                      onChange={(e) => setRole(e.target.value as DoctorRole)}
                      className="w-full px-3 py-2 rounded-lg bg-[#0A1118] border border-slate-700 focus:border-teal-500 outline-none text-sm text-white cursor-pointer"
                    >
                      {DOCTOR_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              <div>
                <div className="text-xs font-semibold text-slate-400 mb-2">Colore divisa</div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(Object.keys(SCRUB_COLORS) as ScrubColor[]).map((key) => {
                    const c = SCRUB_COLORS[key];
                    const active = scrubColor === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setScrubColor(key)}
                        className={`px-2.5 py-2 rounded-lg border text-xs font-medium transition-colors flex items-center gap-2 cursor-pointer whitespace-nowrap ${
                          active
                            ? 'bg-slate-800 border-teal-400 text-white'
                            : 'bg-[#0A1118] border-slate-800 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <span
                          className="w-3 h-3 rounded-sm shrink-0"
                          style={{ backgroundColor: c.hex }}
                        />
                        <span className="truncate">{c.label.split(' ')[0]}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Account & Badge Inventory Quick Strip */}
              {onOpenAccount && (
                <div className="pt-3 border-t border-slate-800/80">
                  {profile ? (
                    (() => {
                      const counts = countBadgesByTier(profile.unlockedBadges);
                      const highest = getHighestTier(profile.unlockedBadges);
                      return (
                        <div className="flex flex-col gap-2.5">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-xs font-bold text-white">Account salvato</span>
                              <TierChip tier={highest} />
                            </div>
                            <div className="flex items-center gap-2 text-[11px] font-mono-tabular">
                              <span className="text-amber-300">B:{counts.bronze}</span>
                              <span className="text-slate-200">A:{counts.silver}</span>
                              <span className="text-yellow-300">O:{counts.gold}</span>
                            </div>
                          </div>
                          <div className="grid grid-cols-3 gap-2">
                            <button
                              type="button"
                              onClick={() => onOpenAccount('profile', null)}
                              className="py-1.5 px-2 rounded-lg bg-[#0A1118] hover:bg-slate-800 border border-slate-700 text-[11px] font-semibold text-slate-200 cursor-pointer"
                            >
                              Profilo
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenAccount('inventory', null)}
                              className="py-1.5 px-2 rounded-lg bg-teal-500/20 hover:bg-teal-500/30 border border-teal-400/40 text-[11px] font-bold text-teal-200 cursor-pointer"
                            >
                              Badge ({profile.unlockedBadges.length})
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenAccount('directory', null)}
                              className="py-1.5 px-2 rounded-lg bg-[#0A1118] hover:bg-slate-800 border border-slate-700 text-[11px] font-semibold text-slate-200 cursor-pointer"
                            >
                              Altri Medici
                            </button>
                          </div>
                        </div>
                      );
                    })()
                  ) : (
                    <button
                      type="button"
                      onClick={() => onOpenAccount('profile', null)}
                      className="w-full py-2.5 px-3 rounded-xl bg-gradient-to-r from-teal-500/20 to-cyan-500/20 hover:from-teal-500/30 hover:to-cyan-500/30 border border-teal-400/35 text-xs font-bold text-teal-100 flex items-center justify-center gap-2 cursor-pointer transition"
                    >
                      <Award className="w-4 h-4 text-yellow-300" />
                      <span>Crea Account e sblocca i Badge</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </section>

          {/* Right: Live Multiplayer Worlds Directory */}
          <section className="lg:col-span-7 space-y-4">
            <div className="flex items-center justify-between gap-4 flex-wrap">
              <div>
                <h2 className="text-xl font-bold text-white">Mondi Attivi</h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  {connected
                    ? 'Elenco aggiornato in tempo reale di tutti gli ospedali aperti.'
                    : 'Connessione al server multiplayer in corso...'}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1 p-1 rounded-lg bg-[#111A23] border border-slate-800">
                  <button
                    onClick={() => setFilterMode('all')}
                    className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      filterMode === 'all'
                        ? 'bg-slate-700 text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Tutti ({worlds.length})
                  </button>
                  <button
                    onClick={() => setFilterMode('populated')}
                    className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      filterMode === 'populated'
                        ? 'bg-slate-700 text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Con giocatori
                  </button>
                </div>
                <button
                  onClick={onRefresh}
                  className="p-2 rounded-lg bg-[#111A23] hover:bg-slate-800 border border-slate-800 text-slate-300 transition-colors cursor-pointer"
                  title="Aggiorna elenco"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
              </div>
            </div>

            {filteredWorlds.length === 0 ? (
              <div className="rounded-2xl bg-[#111A23]/90 border border-slate-800 p-8 text-center">
                <Users className="w-8 h-8 text-slate-500 mx-auto mb-2" />
                <p className="text-sm font-semibold text-slate-200">
                  Nessun ospedale ha giocatori online in questo momento.
                </p>
                <p className="text-xs text-slate-400 mt-1">
                  Passa a “Tutti” per entrare in un reparto aperto oppure crea un nuovo mondo.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredWorlds.map((w) => (
                  <div
                    key={w.id}
                    className="rounded-2xl bg-[#111A23]/92 hover:bg-[#15202B] border border-slate-800 hover:border-slate-700 p-5 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <h3 className="text-base font-bold text-white truncate">{w.name}</h3>
                      </div>
                      <p className="text-xs text-slate-400 leading-snug">{w.description}</p>
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-300 tabular-nums pt-1">
                        <span className="font-semibold text-teal-300">
                          {w.playerCount}/{w.maxPlayers} medici
                        </span>
                        <span className="text-slate-600" aria-hidden="true">·</span>
                        <span>{w.waitingPatients} in attesa check-in</span>
                        <span className="text-slate-600" aria-hidden="true">·</span>
                        <span className={w.criticalPatients > 0 ? 'text-red-400 font-semibold' : ''}>
                          {w.criticalPatients} critici
                        </span>
                        <span className="text-slate-600" aria-hidden="true">·</span>
                        <span>{w.savedPatients} salvati</span>
                      </div>
                      {w.playerNames.length > 0 && (
                        <div className="text-xs text-slate-400 truncate">
                          In turno ora: {w.playerNames.join(', ')}
                        </div>
                      )}
                    </div>

                    <button
                      disabled={!connected || w.playerCount >= w.maxPlayers}
                      onClick={() =>
                        onJoinWorld(w.id, playerName.trim() || 'Dott. Marco', role, scrubColor)
                      }
                      className="px-5 py-2.5 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-40 text-white text-sm font-bold transition-colors flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <span>{w.playerCount >= w.maxPlayers ? 'Pieno' : 'Entra'}</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Quick gameplay overview footer inside right panel */}
            <div className="pt-4 border-t border-slate-800/70 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs text-slate-400">
              <div>
                <div className="font-semibold text-slate-200">Check-In Manuale</div>
                <p className="mt-0.5 leading-snug">
                  I pazienti attendono in Accettazione finché non li accetti e assegni un letto.
                </p>
              </div>
              <div>
                <div className="font-semibold text-slate-200">Monitor ECG & Defibrillatore</div>
                <p className="mt-0.5 leading-snug">
                  Preleva l’attrezzatura in Sala Attrezzature e collegala ai pazienti critici.
                </p>
              </div>
              <div>
                <div className="font-semibold text-slate-200">Farmacia di Reparto</div>
                <p className="mt-0.5 leading-snug">
                  Adrenalina, Amiodarone, Atropina, Adenosina, Morfina e Kit Trauma pronti all’uso.
                </p>
              </div>
            </div>
          </section>
        </main>
      </div>

      {/* Create New World Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleCreateSubmit}
            className="w-full max-w-md rounded-2xl bg-[#0E1720] border border-slate-700 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800">
              <h2 className="text-base font-bold text-white">Crea Nuovo Mondo Ospedaliero</h2>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-1.5 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Nome ospedale / turno
                </label>
                <input
                  type="text"
                  maxLength={48}
                  value={newWorldName}
                  onChange={(e) => setNewWorldName(e.target.value)}
                  placeholder="Es. Ospedale Maggiore — Turno Notte"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#091017] border border-slate-700 focus:border-teal-500 outline-none text-sm text-white"
                  autoFocus
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Descrizione breve
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={newWorldDesc}
                  onChange={(e) => setNewWorldDesc(e.target.value)}
                  placeholder="Es. Collaborazione emergenze cardiache e traumi"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#091017] border border-slate-700 focus:border-teal-500 outline-none text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Numero massimo di medici ({newWorldMax})
                </label>
                <input
                  type="range"
                  min={2}
                  max={16}
                  value={newWorldMax}
                  onChange={(e) => setNewWorldMax(Number(e.target.value))}
                  className="w-full accent-teal-500"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 rounded-lg text-sm text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  Annulla
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-sm font-bold cursor-pointer"
                >
                  Crea e Entra
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
