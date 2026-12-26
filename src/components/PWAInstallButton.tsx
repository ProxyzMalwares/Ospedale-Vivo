import { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export function PWAInstallButton({ compact = false }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  // Hide automatically when running as an installed app
  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        onClick={install}
        className={`liquid-glass rounded-xl border border-teal-300/45 text-white font-semibold hover:bg-teal-500/25 transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
          compact ? 'px-2.5 py-2 text-xs' : 'px-3.5 py-2 text-xs sm:text-sm'
        }`}
        title="Installa Pronto Soccorso Vivo su PC o Smartphone"
      >
        <Download className="w-4 h-4 text-teal-300 shrink-0" />
        <span>{compact ? 'Installa' : 'Installa App'}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          onClick={() => setShowIOSGuide(true)}
          className={`liquid-glass rounded-xl border border-teal-300/40 text-white font-semibold hover:bg-teal-500/25 transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
            compact ? 'px-2.5 py-2 text-xs' : 'px-3.5 py-2 text-xs sm:text-sm'
          }`}
          title="Installa su iPhone o iPad"
        >
          <Download className="w-4 h-4 text-teal-300 shrink-0" />
          <span>{compact ? 'Installa' : 'Installa su iOS'}</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
            <div className="liquid-glass-dark w-full max-w-sm rounded-2xl p-5 border border-white/20 text-slate-100 shadow-2xl">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-base font-bold text-white">Installa su iPhone / iPad</h3>
                <button
                  onClick={() => setShowIOSGuide(false)}
                  className="p-1 text-white/60 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="space-y-2.5 text-sm text-slate-200 leading-relaxed">
                <li className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-md bg-teal-500/25 text-teal-300 text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                    1
                  </span>
                  <span>
                    Tocca il pulsante <Share className="inline w-4 h-4 text-sky-300 mx-0.5 -mt-0.5" />{' '}
                    <strong>Condividi</strong> in Safari.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-md bg-teal-500/25 text-teal-300 text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                    2
                  </span>
                  <span>
                    Scorri verso il basso e tocca <strong>Aggiungi alla schermata Home</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-md bg-teal-500/25 text-teal-300 text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                    3
                  </span>
                  <span>
                    Conferma con <strong>Aggiungi</strong>: l’app si aprirà a schermo intero.
                  </span>
                </li>
              </ol>
              <button
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 w-full py-2.5 rounded-xl bg-teal-500/85 hover:bg-teal-400 text-slate-950 font-bold text-sm cursor-pointer transition"
              >
                Ho capito
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
