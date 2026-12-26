import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ClientMessage,
  DoctorRole,
  ItemType,
  ScrubColor,
  ServerMessage,
  TriageCode,
  VoiceSignalPayload,
  WorldState,
  WorldSummary,
} from './shared/types';
import { WorldLobby } from './components/WorldLobby';
import { HospitalGame } from './components/HospitalGame';
import { DownloadPage } from './components/DownloadPage';
import { OfflineIndicator } from './components/OfflineIndicator';
import { AccountModal, type AccountModalTab } from './components/AccountModal';
import { BadgeUnlockedToast } from './components/BadgeUnlockedToast';
import { useAccount } from './contexts/AccountContext';
import { getHighestTier, type PublicProfileData } from './shared/badges';
import type { IncomingVoiceSignal } from './hooks/useVoiceChat';

export default function App() {
  const {
    profile,
    recentlyUnlocked,
    recordStatsDelta,
    flushStatsNow,
    dismissUnlockedToast,
  } = useAccount();
  const profileRef = useRef<PublicProfileData | null>(null);
  profileRef.current = profile;

  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [accountModalTab, setAccountModalTab] = useState<AccountModalTab>('profile');
  const [viewProfileUid, setViewProfileUid] = useState<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const errorTimerRef = useRef<number | null>(null);

  const [connected, setConnected] = useState(false);
  const [worlds, setWorlds] = useState<WorldSummary[]>([]);
  const [activeWorld, setActiveWorld] = useState<WorldState | null>(null);
  const [localPlayerId, setLocalPlayerId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [incomingVoiceSignal, setIncomingVoiceSignal] = useState<IncomingVoiceSignal | null>(null);
  const voiceNonceRef = useRef(0);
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
            case 'player:account':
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
                      accountUid: msg.accountUid ?? target.accountUid,
                      name: msg.name,
                      role: msg.role,
                      scrubColor: msg.scrubColor,
                      badgeCount: msg.badgeCount,
                      topTier: msg.topTier,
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
            case 'chat:message':
              setActiveWorld((prev) => {
                if (!prev) return prev;
                const existing = prev.chatMessages || [];
                if (existing.some((m) => m.id === msg.message.id)) return prev;
                return {
                  ...prev,
                  chatMessages: [...existing, msg.message].slice(-60),
                };
              });
              break;
            case 'voice:state':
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
                      voiceEnabled: msg.enabled,
                      voiceMuted: msg.muted,
                    },
                  },
                };
              });
              break;
            case 'voice:signal':
              voiceNonceRef.current += 1;
              setIncomingVoiceSignal({
                fromPlayerId: msg.fromPlayerId,
                signal: msg.signal,
                nonce: voiceNonceRef.current,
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

  const openAccountModal = useCallback((tab: AccountModalTab = 'profile', targetUid: string | null = null) => {
    setAccountModalTab(tab);
    setViewProfileUid(targetUid);
    setAccountModalOpen(true);
  }, []);

  const syncAccountToRoom = useCallback(
    (prof: PublicProfileData | null) => {
      if (!prof || !activeWorld) return;
      send({
        type: 'account:update',
        accountUid: prof.uid,
        displayName: prof.displayName,
        role: prof.role,
        scrubColor: prof.scrubColor,
        badgeCount: prof.unlockedBadges.length,
        topTier: getHighestTier(prof.unlockedBadges),
      });
    },
    [activeWorld, send]
  );

  // Sync badge count/tier updates live to other doctors in the same world
  useEffect(() => {
    if (activeWorld && profile) {
      syncAccountToRoom(profile);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    Boolean(activeWorld),
    profile?.uid,
    profile?.unlockedBadges.length,
    profile?.displayName,
    profile?.role,
    profile?.scrubColor,
  ]);

  const handleJoinWorld = useCallback(
    (worldId: string, playerName: string, role: DoctorRole, scrubColor: ScrubColor) => {
      const p = profileRef.current;
      send({
        type: 'world:join',
        worldId,
        playerName,
        role,
        scrubColor,
        ...(p
          ? {
              accountUid: p.uid,
              badgeCount: p.unlockedBadges.length,
              topTier: getHighestTier(p.unlockedBadges),
            }
          : {}),
      });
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
      const p = profileRef.current;
      send({
        type: 'world:create',
        worldName,
        description,
        maxPlayers,
        playerName,
        role,
        scrubColor,
        ...(p
          ? {
              accountUid: p.uid,
              badgeCount: p.unlockedBadges.length,
              topTier: getHighestTier(p.unlockedBadges),
            }
          : {}),
      });
    },
    [send]
  );

  const handleLeave = useCallback(() => {
    void flushStatsNow();
    send({ type: 'world:leave' });
    setActiveWorld(null);
    setLocalPlayerId(null);
  }, [send, flushStatsNow]);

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
      recordStatsDelta({ patientsCheckedIn: 1, totalScore: 60 });
    },
    [send, recordStatsDelta]
  );

  const handleAttachEcg = useCallback(
    (patientId: string) => {
      send({ type: 'patient:attach_ecg', patientId });
      recordStatsDelta({ ecgAttached: 1, totalScore: 50 });
    },
    [send, recordStatsDelta]
  );

  const handlePlaceDefib = useCallback(
    (patientId: string) => {
      send({ type: 'patient:place_defib', patientId });
      recordStatsDelta({ totalScore: 40 });
    },
    [send, recordStatsDelta]
  );

  const handleShock = useCallback(
    (patientId: string, energy: number) => {
      send({ type: 'patient:defib_shock', patientId, energy });
      recordStatsDelta({ defibShocks: 1, totalScore: 80 });
    },
    [send, recordStatsDelta]
  );

  const handleCpr = useCallback(
    (patientId: string) => {
      send({ type: 'patient:cpr', patientId });
      recordStatsDelta({ cprPerformed: 1, totalScore: 5 });
    },
    [send, recordStatsDelta]
  );

  const handleUseItem = useCallback(
    (patientId: string, item: ItemType) => {
      send({ type: 'patient:use_item', patientId, item });
      recordStatsDelta({ medsGiven: 1, totalScore: 55 });
    },
    [send, recordStatsDelta]
  );

  const handleDischarge = useCallback(
    (patientId: string) => {
      send({ type: 'patient:discharge', patientId });
      recordStatsDelta({ patientsSaved: 1, totalScore: 300 });
    },
    [send, recordStatsDelta]
  );

  const handleSendChat = useCallback(
    (text: string) => {
      send({ type: 'chat:send', text });
    },
    [send]
  );

  const handleSendVoiceState = useCallback(
    (enabled: boolean, muted: boolean) => {
      send({ type: 'voice:state', enabled, muted });
    },
    [send]
  );

  const handleSendVoiceSignal = useCallback(
    (targetPlayerId: string, signal: VoiceSignalPayload) => {
      send({ type: 'voice:signal', targetPlayerId, signal });
    },
    [send]
  );

  const globalOverlays = (
    <>
      <BadgeUnlockedToast
        badgeIds={recentlyUnlocked}
        onOpenInventory={() => {
          dismissUnlockedToast();
          openAccountModal('inventory', null);
        }}
        onDismiss={dismissUnlockedToast}
      />
      <AccountModal
        isOpen={accountModalOpen}
        initialTab={accountModalTab}
        viewUid={viewProfileUid}
        onSelectViewUid={(uid) => setViewProfileUid(uid)}
        onClose={() => {
          setAccountModalOpen(false);
          setViewProfileUid(null);
        }}
        onProfileSynced={(prof) => syncAccountToRoom(prof)}
      />
      <OfflineIndicator />
    </>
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
          onSendChat={handleSendChat}
          onSendVoiceState={handleSendVoiceState}
          onSendVoiceSignal={handleSendVoiceSignal}
          incomingVoiceSignal={incomingVoiceSignal}
          onOpenAccount={openAccountModal}
          onLeave={handleLeave}
        />
        {globalOverlays}
      </>
    );
  }

  if (showDownloadPage && !activeWorld) {
    return (
      <>
        <DownloadPage onOpenGame={closeDownloadPage} />
        {globalOverlays}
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
        onOpenAccount={openAccountModal}
      />
      {globalOverlays}
    </>
  );
}
