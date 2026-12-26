import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ClientMessage,
  DoctorRole,
  ItemType,
  ScrubColor,
  ServerMessage,
  TriageCode,
  WorldState,
  WorldSummary,
} from './shared/types';
import { WorldLobby } from './components/WorldLobby';
import { HospitalGame } from './components/HospitalGame';
import { DownloadPage } from './components/DownloadPage';
import { OfflineIndicator } from './components/OfflineIndicator';

export default function App() {
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const errorTimerRef = useRef<number | null>(null);

  const [connected, setConnected] = useState(false);
  const [worlds, setWorlds] = useState<WorldSummary[]>([]);
  const [activeWorld, setActiveWorld] = useState<WorldState | null>(null);
  const [localPlayerId, setLocalPlayerId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [showDownloadPage, setShowDownloadPage] = useState(() =>
    typeof window !== 'undefined' && window.location.pathname.startsWith('/download')
  );

  useEffect(() => {
    const onPopState = () => {
      setShowDownloadPage(window.location.pathname.startsWith('/download'));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const openDownloadPage = useCallback(() => {
    setShowDownloadPage(true);
    try {
      if (!window.location.pathname.startsWith('/download')) {
        window.history.pushState({}, '', '/download');
      }
    } catch {
      // ignore history errors inside sandboxed iframes
    }
  }, []);

  const closeDownloadPage = useCallback(() => {
    setShowDownloadPage(false);
    try {
      if (window.location.pathname.startsWith('/download')) {
        window.history.pushState({}, '', '/');
      }
    } catch {
      // ignore history errors inside sandboxed iframes
    }
  }, []);

  const showError = useCallback((msg: string) => {
    setErrorMessage(msg);
    if (errorTimerRef.current) window.clearTimeout(errorTimerRef.current);
    errorTimerRef.current = window.setTimeout(() => setErrorMessage(null), 5000);
  }, []);

  const send = useCallback((msg: ClientMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }, []);

  // Also fetch HTTP /api/worlds immediately on boot so lobby renders instantly
  useEffect(() => {
    fetch('/api/worlds')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.worlds && Array.isArray(data.worlds)) {
          setWorlds(data.worlds);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    let closedByUnmount = false;

    const connect = () => {
      if (closedByUnmount) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        setConnected(true);
        ws.send(JSON.stringify({ type: 'lobby:subscribe' } satisfies ClientMessage));
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data) as ServerMessage;
          switch (msg.type) {
            case 'worlds:list':
              setWorlds(msg.worlds);
              break;
            case 'world:joined':
              setLocalPlayerId(msg.playerId);
              setActiveWorld(msg.state);
              setErrorMessage(null);
              break;
            case 'world:left':
              setActiveWorld(null);
              setLocalPlayerId(null);
              break;
            case 'world:state':
              setActiveWorld(msg.state);
              break;
            case 'player:joined':
              setActiveWorld((prev) => {
                if (!prev) return prev;
                if (prev.players[msg.player.id]) return prev;
                return {
                  ...prev,
                  players: { ...prev.players, [msg.player.id]: msg.player },
                };
              });
              break;
            case 'player:left':
              setActiveWorld((prev) => {
                if (!prev || !prev.players[msg.playerId]) return prev;
                const nextPlayers = { ...prev.players };
                delete nextPlayers[msg.playerId];
                return { ...prev, players: nextPlayers };
              });
              break;
            case 'player:moved':
              setActiveWorld((prev) => {
                if (!prev) return prev;
                const target = prev.players[msg.playerId];
                if (!target) return prev;
                return {
                  ...prev,
                  players: {
                    ...prev.players,
                    [msg.playerId]: {
                      ...target,
                      x: msg.x,
                      y: msg.y,
                      facing: msg.facing,
                      walking: msg.walking,
                    },
                  },
                };
              });
              break;
            case 'world:event':
              setActiveWorld((prev) => {
                if (!prev) return prev;
                if (prev.logs.some((l) => l.id === msg.entry.id)) return prev;
                return {
                  ...prev,
                  logs: [msg.entry, ...prev.logs].slice(0, 24),
                };
              });
              break;
            case 'error':
              showError(msg.message);
              break;
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        setConnected(false);
        if (!closedByUnmount) {
          reconnectTimerRef.current = window.setTimeout(connect, 1800);
        }
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connect();

    return () => {
      closedByUnmount = true;
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      if (errorTimerRef.current) window.clearTimeout(errorTimerRef.current);
      wsRef.current?.close();
    };
  }, [showError]);

  const handleJoinWorld = useCallback(
    (worldId: string, playerName: string, role: DoctorRole, scrubColor: ScrubColor) => {
      send({ type: 'world:join', worldId, playerName, role, scrubColor });
    },
    [send]
  );

  const handleCreateWorld = useCallback(
    (
      worldName: string,
      description: string,
      maxPlayers: number,
      playerName: string,
      role: DoctorRole,
      scrubColor: ScrubColor
    ) => {
      send({ type: 'world:create', worldName, description, maxPlayers, playerName, role, scrubColor });
    },
    [send]
  );

  const handleLeave = useCallback(() => {
    send({ type: 'world:leave' });
    setActiveWorld(null);
    setLocalPlayerId(null);
  }, [send]);

  const handleMove = useCallback(
    (x: number, y: number, facing: number, walking: boolean) => {
      send({ type: 'player:move', x, y, facing, walking });
    },
    [send]
  );

  const handlePickupItem = useCallback(
    (item: ItemType, stationId: string) => {
      send({ type: 'item:pickup', item, stationId });
    },
    [send]
  );

  const handleDropItem = useCallback(
    (slotIndex: number) => {
      send({ type: 'item:drop', slotIndex });
    },
    [send]
  );

  const handleCheckIn = useCallback(
    (patientId: string, triage: TriageCode, bedId: string) => {
      send({ type: 'patient:checkin', patientId, triage, bedId });
    },
    [send]
  );

  const handleAttachEcg = useCallback(
    (patientId: string) => {
      send({ type: 'patient:attach_ecg', patientId });
    },
    [send]
  );

  const handlePlaceDefib = useCallback(
    (patientId: string) => {
      send({ type: 'patient:place_defib', patientId });
    },
    [send]
  );

  const handleShock = useCallback(
    (patientId: string, energy: number) => {
      send({ type: 'patient:defib_shock', patientId, energy });
    },
    [send]
  );

  const handleCpr = useCallback(
    (patientId: string) => {
      send({ type: 'patient:cpr', patientId });
    },
    [send]
  );

  const handleUseItem = useCallback(
    (patientId: string, item: ItemType) => {
      send({ type: 'patient:use_item', patientId, item });
    },
    [send]
  );

  const handleDischarge = useCallback(
    (patientId: string) => {
      send({ type: 'patient:discharge', patientId });
    },
    [send]
  );

  if (activeWorld && localPlayerId && activeWorld.players[localPlayerId]) {
    return (
      <>
        <HospitalGame
          world={activeWorld}
          localPlayerId={localPlayerId}
          errorMessage={errorMessage}
          onDismissError={() => setErrorMessage(null)}
          onMove={handleMove}
          onPickupItem={handlePickupItem}
          onDropItem={handleDropItem}
          onCheckIn={handleCheckIn}
          onAttachEcg={handleAttachEcg}
          onPlaceDefib={handlePlaceDefib}
          onShock={handleShock}
          onCpr={handleCpr}
          onUseItem={handleUseItem}
          onDischarge={handleDischarge}
          onLeave={handleLeave}
        />
        <OfflineIndicator />
      </>
    );
  }

  if (showDownloadPage && !activeWorld) {
    return (
      <>
        <DownloadPage onOpenGame={closeDownloadPage} />
        <OfflineIndicator />
      </>
    );
  }

  return (
    <>
      <WorldLobby
        worlds={worlds}
        connected={connected}
        errorMessage={errorMessage}
        onDismissError={() => setErrorMessage(null)}
        onRefresh={() => send({ type: 'lobby:subscribe' })}
        onJoinWorld={handleJoinWorld}
        onCreateWorld={handleCreateWorld}
        onOpenDownload={openDownloadPage}
      />
      <OfflineIndicator />
    </>
  );
}
