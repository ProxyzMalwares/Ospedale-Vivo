import { useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  CheckCircle2,
  Download,
  Monitor,
  Share,
  Smartphone,
  X,
} from 'lucide-react';
import { ASSET_URLS } from '../game/spriteProcessor';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface DownloadPageProps {
  onOpenGame: () => void;
}

type GuidePlatform = 'desktop' | 'mobile' | null;

function WindowsLogo({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M2 3.6 10.6 2.4v8.8H2V3.6zm9.8-1.4L22 .8v10.4H11.8V2.2zM2 12.6h8.6v8.8L2 20.2v-7.6zm9.8 0H22v10.6l-10.2-1.4v-9.2z" />
    </svg>
  );
}

function AppleLogo({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M16.36 12.82c.02 2.27 2 3.03 2.02 3.04-.02.05-.32 1.09-1.05 2.15-.63.92-1.29 1.84-2.32 1.86-1.01.02-1.34-.6-2.5-.6-1.15 0-1.52.58-2.48.62-1 .04-1.76-1-2.39-1.91-1.3-1.88-2.29-5.31-.96-7.62.66-1.15 1.84-1.87 3.12-1.89.97-.02 1.89.65 2.48.65.59 0 1.71-.81 2.88-.69.49.02 1.87.2 2.75 1.49-.07.04-1.64.96-1.62 2.86l.07-.05zM14.47 6.84c.53-.64.89-1.53.79-2.42-.76.03-1.69.51-2.23 1.15-.49.57-.92 1.48-.8 2.35.85.07 1.72-.43 2.24-1.08z" />
    </svg>
  );
}

function AndroidLogo({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M17.6 9.48 19.44 6.3a.5.5 0 0 0-.87-.5l-1.88 3.25A11.3 11.3 0 0 0 12 8.1c-1.7 0-3.3.35-4.69.95L5.43 5.8a.5.5 0 0 0-.87.5l1.84 3.18C3.83 11.12 2.13 13.73 2 16.8h20c-.13-3.07-1.83-5.68-4.4-7.32zM8.5 14a1 1 0 1 1 0-2 1 1 0 0 1 0 2zm7 0a1 1 0 1 1 0-2 1 1 0 0 1 0 2z" />
    </svg>
  );
}

export function DownloadPage({ onOpenGame }: DownloadPageProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [guide, setGuide] = useState<GuidePlatform>(null);
  const [desktopTab, setDesktopTab] = useState<'windows' | 'macos'>('windows');
  const [mobileTab, setMobileTab] = useState<'android' | 'ios'>(isIOS ? 'ios' : 'android');
  const [justInstalled, setJustInstalled] = useState(false);

  const handleDesktopClick = async () => {
    if (isInstalled) {
      onOpenGame();
      return;
    }
    if (isInstallable && !isIOS) {
      const ok = await install();
      if (ok) {
        setJustInstalled(true);
        return;
      }
    }
    const isMac = /mac/i.test(navigator.userAgent);
    setDesktopTab(isMac ? 'macos' : 'windows');
    setGuide('desktop');
  };

  const handleMobileClick = async () => {
    if (isInstalled) {
      onOpenGame();
      return;
    }
    if (isInstallable && !isIOS) {
      const ok = await install();
      if (ok) {
        setJustInstalled(true);
        return;
      }
    }
    setMobileTab(isIOS ? 'ios' : 'android');
    setGuide('mobile');
  };

  return (
    <div className="relative min-h-screen w-full overflow-y-auto bg-[#060c13] text-slate-100">
      {/* Realistic hospital backdrop */}
      <img
        src={ASSET_URLS.lobbyBg}
        alt="Pronto Soccorso Vivo"
        referrerPolicy="no-referrer"
        className="fixed inset-0 h-full w-full object-cover opacity-30 scale-105"
      />
      <div className="fixed inset-0 bg-gradient-to-br from-[#06101b]/92 via-[#091827]/84 to-[#050b12]/94" />

      {/* Optical ambient refractions for authentic Liquid Glass specular depth */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed -top-32 -left-24 w-[460px] h-[460px] rounded-full bg-sky-500/20 blur-[120px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed bottom-[-140px] right-[-100px] w-[500px] h-[500px] rounded-full bg-teal-400/18 blur-[130px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed top-1/3 left-1/2 -translate-x-1/2 w-[560px] h-[280px] rounded-full bg-cyan-300/10 blur-[100px]"
      />

      <div className="relative z-10 max-w-5xl mx-auto px-5 sm:px-8 py-6 sm:py-8 min-h-screen flex flex-col">
        {/* Liquid Glass Header */}
        <header className="liquid-glass rounded-2xl px-4 sm:px-5 py-3 flex items-center justify-between gap-4">
          <button
            onClick={onOpenGame}
            className="flex items-center gap-3 text-left cursor-pointer group"
          >
            <img
              src="/pwa-192x192.png"
              alt="Logo Pronto Soccorso Vivo"
              className="w-9 h-9 rounded-xl shadow-md ring-1 ring-white/20"
            />
            <span className="text-base sm:text-lg font-extrabold tracking-tight text-white group-hover:text-sky-200 transition">
              Pronto Soccorso Vivo
            </span>
          </button>

          <button
            onClick={onOpenGame}
            className="px-4 py-2 rounded-xl bg-white/12 hover:bg-white/22 border border-white/20 text-xs sm:text-sm font-semibold text-white transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Gioca Ora</span>
          </button>
        </header>

        {/* Centered Hero + Two Big Liquid Glass Download Buttons */}
        <main className="flex-1 flex flex-col items-center justify-center py-12 sm:py-16">
          <div className="liquid-glass rounded-[32px] p-6 sm:p-10 md:p-12 w-full max-w-3xl text-center border border-white/22 shadow-[0_32px_90px_rgba(0,0,0,0.52)]">
            <div className="flex justify-center mb-6">
              <div className="relative">
                <div className="absolute -inset-3 rounded-[28px] bg-sky-400/20 blur-xl" />
                <img
                  src="/pwa-192x192.png"
                  alt="Icona Pronto Soccorso Vivo"
                  className="relative w-20 h-20 sm:w-24 sm:h-24 rounded-[24px] shadow-2xl ring-1 ring-white/35"
                />
              </div>
            </div>

            <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-white leading-[1.08]">
              Pronto Soccorso Vivo
            </h1>
            <p className="mt-3 text-sm sm:text-base text-slate-200/85 max-w-xl mx-auto leading-relaxed">
              Simulatore ospedaliero 3D multiplayer in tempo reale. Installa l’app a schermo intero
              sul tuo computer o smartphone con un clic.
            </p>

            {(isInstalled || justInstalled) && (
              <div className="mt-5 inline-flex items-center gap-2 rounded-2xl bg-emerald-500/20 border border-emerald-400/45 px-4 py-2 text-xs sm:text-sm font-semibold text-emerald-100">
                <CheckCircle2 className="w-4 h-4 text-emerald-300" />
                <span>App già installata su questo dispositivo</span>
              </div>
            )}

            {/* Two Big Liquid Glass Platform Download Buttons */}
            <div className="mt-9 grid grid-cols-1 md:grid-cols-2 gap-5">
              {/* Button 1: Windows / MacOS */}
              <button
                onClick={handleDesktopClick}
                className="group relative overflow-hidden rounded-[26px] p-6 sm:p-7 text-left cursor-pointer transition-all duration-300 hover:-translate-y-1 active:scale-[0.98] border border-sky-200/35 bg-gradient-to-br from-white/22 via-sky-500/18 to-slate-900/65 backdrop-blur-2xl shadow-[inset_0_1px_1px_rgba(255,255,255,0.55),0_18px_48px_rgba(2,132,199,0.28)] hover:shadow-[inset_0_1px_1px_rgba(255,255,255,0.7),0_24px_60px_rgba(56,189,248,0.4)]"
              >
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -top-12 -right-10 w-36 h-36 rounded-full bg-white/20 blur-2xl group-hover:scale-125 transition-transform duration-500"
                />
                <div className="relative flex flex-col items-center text-center gap-4">
                  <div className="flex items-center justify-center gap-4 text-white">
                    <span className="w-12 h-12 rounded-2xl bg-white/14 border border-white/25 flex items-center justify-center shadow-inner">
                      <WindowsLogo className="w-6 h-6 text-sky-200" />
                    </span>
                    <span className="text-white/35 text-lg font-light">/</span>
                    <span className="w-12 h-12 rounded-2xl bg-white/14 border border-white/25 flex items-center justify-center shadow-inner">
                      <AppleLogo className="w-6 h-6 text-white" />
                    </span>
                  </div>

                  <div>
                    <div className="text-lg sm:text-xl font-extrabold text-white tracking-tight flex items-center justify-center gap-2">
                      <Download className="w-5 h-5 text-sky-200 shrink-0" />
                      <span>Download for Windows / MacOS</span>
                    </div>
                    <p className="mt-1.5 text-xs text-sky-100/80 font-medium">
                      Finestra desktop dedicata · Keyboard &amp; Mouse FPS
                    </p>
                  </div>
                </div>
              </button>

              {/* Button 2: Android / iOS */}
              <button
                onClick={handleMobileClick}
                className="group relative overflow-hidden rounded-[26px] p-6 sm:p-7 text-left cursor-pointer transition-all duration-300 hover:-translate-y-1 active:scale-[0.98] border border-emerald-200/35 bg-gradient-to-br from-white/22 via-teal-500/18 to-slate-900/65 backdrop-blur-2xl shadow-[inset_0_1px_1px_rgba(255,255,255,0.55),0_18px_48px_rgba(20,184,166,0.28)] hover:shadow-[inset_0_1px_1px_rgba(255,255,255,0.7),0_24px_60px_rgba(45,212,191,0.4)]"
              >
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -top-12 -right-10 w-36 h-36 rounded-full bg-emerald-200/20 blur-2xl group-hover:scale-125 transition-transform duration-500"
                />
                <div className="relative flex flex-col items-center text-center gap-4">
                  <div className="flex items-center justify-center gap-4 text-white">
                    <span className="w-12 h-12 rounded-2xl bg-white/14 border border-white/25 flex items-center justify-center shadow-inner">
                      <AndroidLogo className="w-7 h-7 text-emerald-300" />
                    </span>
                    <span className="text-white/35 text-lg font-light">/</span>
                    <span className="w-12 h-12 rounded-2xl bg-white/14 border border-white/25 flex items-center justify-center shadow-inner">
                      <AppleLogo className="w-6 h-6 text-white" />
                    </span>
                  </div>

                  <div>
                    <div className="text-lg sm:text-xl font-extrabold text-white tracking-tight flex items-center justify-center gap-2">
                      <Download className="w-5 h-5 text-emerald-200 shrink-0" />
                      <span>Download for Android / iOS</span>
                    </div>
                    <p className="mt-1.5 text-xs text-emerald-100/80 font-medium">
                      Schermo intero · Joystick touch &amp; controlli rapidi
                    </p>
                  </div>
                </div>
              </button>
            </div>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs text-slate-300/75">
              <span>Multiplayer WebSocket live</span>
              <span className="text-white/25" aria-hidden="true">·</span>
              <span>Aggiornamenti automatici</span>
              <span className="text-white/25" aria-hidden="true">·</span>
              <span>Pronto per Render.com</span>
            </div>
          </div>
        </main>

        {/* Minimal Footer */}
        <footer className="text-center text-xs text-slate-400/80 pb-2">
          Pronto Soccorso Vivo · Installazione diretta sicura dal browser (PWA)
        </footer>
      </div>

      {/* Liquid Glass Guided Install Modal */}
      {guide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-md p-4"
          onClick={() => setGuide(null)}
        >
          <div
            className="liquid-glass-dark w-full max-w-md rounded-3xl p-6 border border-white/22 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 mb-4">
              <div className="flex items-center gap-2.5">
                {guide === 'desktop' ? (
                  <Monitor className="w-5 h-5 text-sky-300" />
                ) : (
                  <Smartphone className="w-5 h-5 text-emerald-300" />
                )}
                <h2 className="text-lg font-extrabold text-white">
                  {guide === 'desktop'
                    ? 'Installa su Windows / macOS'
                    : 'Installa su Android / iOS'}
                </h2>
              </div>
              <button
                onClick={() => setGuide(null)}
                className="p-1.5 rounded-xl text-white/60 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {guide === 'desktop' ? (
              <>
                <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-white/8 border border-white/10 mb-4">
                  <button
                    onClick={() => setDesktopTab('windows')}
                    className={`py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition ${
                      desktopTab === 'windows'
                        ? 'bg-sky-500/30 text-white border border-sky-300/40'
                        : 'text-white/60 hover:text-white'
                    }`}
                  >
                    <WindowsLogo className="w-4 h-4" />
                    <span>Windows</span>
                  </button>
                  <button
                    onClick={() => setDesktopTab('macos')}
                    className={`py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition ${
                      desktopTab === 'macos'
                        ? 'bg-white/20 text-white border border-white/35'
                        : 'text-white/60 hover:text-white'
                    }`}
                  >
                    <AppleLogo className="w-4 h-4" />
                    <span>macOS</span>
                  </button>
                </div>

                {desktopTab === 'windows' ? (
                  <ol className="space-y-3 text-sm text-slate-200 leading-relaxed">
                    <li className="flex gap-2.5">
                      <span className="w-5 h-5 rounded-md bg-sky-500/25 text-sky-200 text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                        1
                      </span>
                      <span>
                        Apri questo indirizzo in <strong>Google Chrome</strong> o{' '}
                        <strong>Microsoft Edge</strong>.
                      </span>
                    </li>
                    <li className="flex gap-2.5">
                      <span className="w-5 h-5 rounded-md bg-sky-500/25 text-sky-200 text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                        2
                      </span>
                      <span>
                        Clicca l’icona <strong>Installa app</strong> nella barra degli indirizzi in
                        alto a destra (oppure Menu → <em>Salva e condividi → Installa</em>).
                      </span>
                    </li>
                    <li className="flex gap-2.5">
                      <span className="w-5 h-5 rounded-md bg-sky-500/25 text-sky-200 text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                        3
                      </span>
                      <span>
                        Troverai l’icona <strong>Pronto Soccorso Vivo</strong> sul Desktop e nel
                        menu Start come un’app nativa.
                      </span>
                    </li>
                  </ol>
                ) : (
                  <ol className="space-y-3 text-sm text-slate-200 leading-relaxed">
                    <li className="flex gap-2.5">
                      <span className="w-5 h-5 rounded-md bg-white/15 text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                        1
                      </span>
                      <span>
                        Apri il link in <strong>Safari</strong> (macOS Sonoma+) oppure in{' '}
                        <strong>Chrome</strong>.
                      </span>
                    </li>
                    <li className="flex gap-2.5">
                      <span className="w-5 h-5 rounded-md bg-white/15 text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                        2
                      </span>
                      <span>
                        In Safari clicca <strong>File → Aggiungi al Dock…</strong>; in Chrome clicca
                        l’icona <strong>Installa</strong> nella barra indirizzi.
                      </span>
                    </li>
                    <li className="flex gap-2.5">
                      <span className="w-5 h-5 rounded-md bg-white/15 text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                        3
                      </span>
                      <span>
                        Avvia il gioco direttamente dal <strong>Dock</strong> o dal Launchpad in una
                        finestra dedicata.
                      </span>
                    </li>
                  </ol>
                )}
              </>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-white/8 border border-white/10 mb-4">
                  <button
                    onClick={() => setMobileTab('android')}
                    className={`py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition ${
                      mobileTab === 'android'
                        ? 'bg-emerald-500/30 text-white border border-emerald-300/40'
                        : 'text-white/60 hover:text-white'
                    }`}
                  >
                    <AndroidLogo className="w-4 h-4" />
                    <span>Android</span>
                  </button>
                  <button
                    onClick={() => setMobileTab('ios')}
                    className={`py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition ${
                      mobileTab === 'ios'
                        ? 'bg-white/20 text-white border border-white/35'
                        : 'text-white/60 hover:text-white'
                    }`}
                  >
                    <AppleLogo className="w-4 h-4" />
                    <span>iOS</span>
                  </button>
                </div>

                {mobileTab === 'android' ? (
                  <ol className="space-y-3 text-sm text-slate-200 leading-relaxed">
                    <li className="flex gap-2.5">
                      <span className="w-5 h-5 rounded-md bg-emerald-500/25 text-emerald-200 text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                        1
                      </span>
                      <span>
                        Apri il link su <strong>Google Chrome</strong> sul tuo smartphone Android.
                      </span>
                    </li>
                    <li className="flex gap-2.5">
                      <span className="w-5 h-5 rounded-md bg-emerald-500/25 text-emerald-200 text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                        2
                      </span>
                      <span>
                        Tocca i <strong>tre puntini (⋮)</strong> in alto a destra e seleziona{' '}
                        <strong>Installa app</strong> o <em>Aggiungi a schermata Home</em>.
                      </span>
                    </li>
                    <li className="flex gap-2.5">
                      <span className="w-5 h-5 rounded-md bg-emerald-500/25 text-emerald-200 text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                        3
                      </span>
                      <span>
                        Conferma: si aprirà a tutto schermo con joystick virtuale e controlli touch.
                      </span>
                    </li>
                  </ol>
                ) : (
                  <ol className="space-y-3 text-sm text-slate-200 leading-relaxed">
                    <li className="flex gap-2.5">
                      <span className="w-5 h-5 rounded-md bg-white/15 text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                        1
                      </span>
                      <span>
                        Apri il link con <strong>Safari</strong> su iPhone o iPad.
                      </span>
                    </li>
                    <li className="flex gap-2.5">
                      <span className="w-5 h-5 rounded-md bg-white/15 text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                        2
                      </span>
                      <span>
                        Tocca <Share className="inline w-4 h-4 text-sky-300 mx-0.5 -mt-0.5" />{' '}
                        <strong>Condividi</strong> nella barra in basso e poi{' '}
                        <strong>Aggiungi alla schermata Home</strong>.
                      </span>
                    </li>
                    <li className="flex gap-2.5">
                      <span className="w-5 h-5 rounded-md bg-white/15 text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                        3
                      </span>
                      <span>
                        Conferma con <strong>Aggiungi</strong> per avere l’icona in Home a schermo
                        intero.
                      </span>
                    </li>
                  </ol>
                )}
              </>
            )}

            <div className="mt-6 flex items-center gap-2.5">
              <button
                onClick={() => {
                  setGuide(null);
                  onOpenGame();
                }}
                className="flex-1 py-2.5 rounded-xl bg-teal-500/85 hover:bg-teal-400 text-slate-950 font-bold text-sm transition flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <span>Apri il gioco</span>
                <ArrowUpRight className="w-4 h-4" />
              </button>
              <button
                onClick={() => setGuide(null)}
                className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-semibold text-sm transition cursor-pointer"
              >
                Chiudi
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
