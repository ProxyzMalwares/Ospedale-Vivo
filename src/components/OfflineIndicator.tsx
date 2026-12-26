import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="liquid-glass-amber fixed bottom-4 left-4 z-50 rounded-xl px-3 py-2 text-xs font-semibold text-amber-100 flex items-center gap-2 shadow-lg pointer-events-none">
      <WifiOff className="w-3.5 h-3.5 text-amber-200 shrink-0" />
      <span>Offline — in attesa di riconnessione multiplayer</span>
    </div>
  );
}
