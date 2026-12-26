import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  LogOut,
  Users,
  Volume2,
  VolumeX,
  Trash2,
  X,
  ClipboardList,
  AlertTriangle,
  Eye,
  User,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Gamepad2,
  MessageSquare,
  Mic,
  MicOff,
  Award,
} from 'lucide-react';
import {
  BEDS,
  ITEMS,
  RECEPTION_DESK,
  RHYTHM_INFO,
  ROOMS,
  SCRUB_COLORS,
  STATIONS,
  WALLS,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../shared/hospitalData';
import type { ItemType, TriageCode, VoiceSignalPayload, WorldState } from '../shared/types';
import { computeNearestTarget, type InteractionTarget } from '../game/hospitalRenderer';
import {
  Hospital3DEngine,
  type AimedInteractable,
  type CameraMode,
} from '../game/hospital3D';
import { ensureSpritesLoaded } from '../game/spriteProcessor';
import { soundEngine } from '../game/soundEngine';
import { CheckInModal } from './CheckInModal';
import { EcgMonitorModal } from './EcgMonitorModal';
import { StationModal } from './StationModal';
import { VirtualJoystick } from './VirtualJoystick';
import { PWAInstallButton } from './PWAInstallButton';
import { ChatVoicePanel } from './ChatVoicePanel';
import { useVoiceChat, type IncomingVoiceSignal } from '../hooks/useVoiceChat';
import { useAccount } from '../contexts/AccountContext';
import { BADGE_DEFS } from '../shared/badges';
import { TierChip } from './BadgeCard';
import type { AccountModalTab } from './AccountModal';

interface HospitalGameProps {
  world: WorldState;
  localPlayerId: string;
  errorMessage: string | null;
  onDismissError: () => void;
  onMove: (x: number, y: number, facing: number, walking: boolean) => void;
  onPickupItem: (item: ItemType, stationId: string) => void;
  onDropItem: (slotIndex: number) => void;
  onCheckIn: (patientId: string, triage: TriageCode, bedId: string) => void;
  onAttachEcg: (patientId: string) => void;
  onPlaceDefib: (patientId: string) => void;
  onShock: (patientId: string, energy: number) => void;
  onCpr: (patientId: string) => void;
  onUseItem: (patientId: string, item: ItemType) => void;
  onDischarge: (patientId: string) => void;
  onSendChat: (text: string) => void;
  onSendVoiceState: (enabled: boolean, muted: boolean) => void;
  onSendVoiceSignal: (targetPlayerId: string, signal: VoiceSignalPayload) => void;
  incomingVoiceSignal: IncomingVoiceSignal | null;
  onOpenAccount?: (tab?: AccountModalTab, viewUid?: string | null) => void;
  onLeave: () => void;
}

const PLAYER_RADIUS = 20;
const MOVE_SPEED = 275;

function collidesWithObstacles(x: number, y: number): boolean {
  for (const w of WALLS) {
    if (
      x + PLAYER_RADIUS > w.x &&
      x - PLAYER_RADIUS < w.x + w.w &&
      y + PLAYER_RADIUS * 0.55 > w.y &&
      y - PLAYER_RADIUS * 0.55 < w.y + w.h
    ) {
      return true;
    }
  }
  if (
    x + PLAYER_RADIUS > RECEPTION_DESK.x &&
    x - PLAYER_RADIUS < RECEPTION_DESK.x + RECEPTION_DESK.w &&
    y + 10 > RECEPTION_DESK.y &&
    y - 10 < RECEPTION_DESK.y + RECEPTION_DESK.h
  ) {
    return true;
  }
  for (const s of STATIONS) {
    if (
      x + PLAYER_RADIUS > s.x &&
      x - PLAYER_RADIUS < s.x + s.w &&
      y + 10 > s.y &&
      y - 10 < s.y + s.h
    ) {
      return true;
    }
  }
  for (const b of BEDS) {
    if (x + 14 > b.x && x - 14 < b.x + b.w && y + 8 > b.y && y - 8 < b.y + b.h) {
      return true;
    }
  }
  return false;
}

export function HospitalGame({
  world,
  localPlayerId,
  errorMessage,
  onDismissError,
  onMove,
  onPickupItem,
  onDropItem,
  onCheckIn,
  onAttachEcg,
  onPlaceDefib,
  onShock,
  onCpr,
  onUseItem,
  onDischarge,
  onSendChat,
  onSendVoiceState,
  onSendVoiceSignal,
  incomingVoiceSignal,
  onOpenAccount,
  onLeave,
}: HospitalGameProps) {
  const { profile } = useAccount();
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<Hospital3DEngine | null>(null);
  const worldRef = useRef(world);
  worldRef.current = world;

  const localPlayer = world.players[localPlayerId];
  const localPosRef = useRef({
    x: localPlayer?.x ?? 960,
    y: localPlayer?.y ?? 620,
    facing: localPlayer?.facing ?? 1,
    walking: false,
    cprActiveUntil: 0,
  });

  const keysRef = useRef<Set<string>>(new Set());
  const lastMoveSendRef = useRef(0);
  const activeTargetRef = useRef<InteractionTarget | AimedInteractable | null>(null);
  const lastTargetKeyRef = useRef('');

  const lastCodeBlueForPatientRef = useRef<Map<string, number>>(new Map());
  const [codeBlueBanner, setCodeBlueBanner] = useState<{
    roomNumber: string;
    patientName: string;
    rhythm: string;
  } | null>(null);

  const [activeTarget, setActiveTarget] = useState<InteractionTarget | AimedInteractable | null>(null);
  const [isAimingDirectly, setIsAimingDirectly] = useState(false);
  const [pointerLocked, setPointerLocked] = useState(false);

  const [activeCheckInId, setActiveCheckInId] = useState<string | null>(null);
  const [activeBedId, setActiveBedId] = useState<string | null>(null);
  const [activeStationId, setActiveStationId] = useState<string | null>(null);
  const [showPlayersDrawer, setShowPlayersDrawer] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatFocusNonce, setChatFocusNonce] = useState(0);
  const [unreadChat, setUnreadChat] = useState(0);
  const chatFocusedRef = useRef(false);
  const lastSeenChatCountRef = useRef((world.chatMessages || []).length);
  const [muted, setMuted] = useState(soundEngine.isMuted());
  const [cameraMode, setCameraMode] = useState<CameraMode>('fps');
  const [hudCollapsed, setHudCollapsed] = useState(false);
  const [shockFlash, setShockFlash] = useState(false);
  const [touchControlsOn, setTouchControlsOn] = useState(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia?.('(pointer: coarse)').matches ||
      navigator.maxTouchPoints > 0 ||
      window.innerWidth < 768
    );
  });
  const joystickRef = useRef({ x: 0, y: 0 });
  const lastFootstepRef = useRef(0);
  const shockFlashTimerRef = useRef<number | null>(null);

  const voice = useVoiceChat({
    localPlayerId,
    players: world.players,
    localPosRef,
    onSendVoiceState,
    onSendSignal: onSendVoiceSignal,
    incomingSignal: incomingVoiceSignal,
  });
  const voiceRef = useRef(voice);
  voiceRef.current = voice;

  // Track unread chat messages when drawer is closed
  useEffect(() => {
    const msgs = world.chatMessages || [];
    if (chatOpen) {
      lastSeenChatCountRef.current = msgs.length;
      setUnreadChat(0);
    } else if (msgs.length > lastSeenChatCountRef.current) {
      const added = msgs.length - lastSeenChatCountRef.current;
      lastSeenChatCountRef.current = msgs.length;
      setUnreadChat((u) => u + added);
    }
  }, [world.chatMessages, chatOpen]);

  // Surface microphone permission errors immediately inside the drawer
  useEffect(() => {
    if (voice.micError) setChatOpen(true);
  }, [voice.micError]);

  const activeCheckInPatient = activeCheckInId ? world.patients[activeCheckInId] : undefined;
  const visibleCheckInPatient =
    activeCheckInPatient && activeCheckInPatient.status === 'WAITING_CHECKIN'
      ? activeCheckInPatient
      : undefined;
  const activeBedPatient = activeBedId
    ? Object.values(world.patients).find(
        (p) =>
          p.bedId === activeBedId &&
          (p.status === 'IN_BED' || p.status === 'STABILIZED' || p.status === 'WALKING_TO_BED')
      )
    : undefined;
  const activeStation = activeStationId ? STATIONS.find((s) => s.id === activeStationId) : undefined;

  // Tie movement lock STRICTLY to whether a modal is actually rendered on screen!
  const anyModalOpen = Boolean(
    visibleCheckInPatient || (activeBedPatient && localPlayer) || (activeStation && localPlayer)
  );
  const anyModalOpenRef = useRef(anyModalOpen);
  anyModalOpenRef.current = anyModalOpen;

  // Automatically clear stale modal IDs (e.g. patient discharged, died, or checked in by another doctor)
  useEffect(() => {
    if (activeCheckInId && !visibleCheckInPatient) setActiveCheckInId(null);
  }, [activeCheckInId, visibleCheckInPatient]);

  useEffect(() => {
    if (activeBedId && !activeBedPatient) setActiveBedId(null);
  }, [activeBedId, activeBedPatient]);

  useEffect(() => {
    if (anyModalOpen) {
      keysRef.current.clear();
    }
  }, [anyModalOpen]);

  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;

  useEffect(() => {
    ensureSpritesLoaded();
  }, []);

  useEffect(() => {
    if (localPlayer) {
      localPosRef.current.x = localPlayer.x;
      localPosRef.current.y = localPlayer.y;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localPlayerId]);

  const openTarget = useCallback((target: InteractionTarget | AimedInteractable) => {
    if (document.pointerLockElement) {
      try {
        document.exitPointerLock();
      } catch {
        // ignore
      }
    }
    if (target.kind === 'patient_checkin' || target.kind === 'reception') {
      const patients = Object.values(worldRef.current.patients);
      const exact =
        target.kind === 'patient_checkin'
          ? patients.find((p) => p.id === target.id && p.status === 'WAITING_CHECKIN')
          : undefined;
      const nextWaiting =
        exact ||
        patients
          .filter((p) => p.status === 'WAITING_CHECKIN')
          .sort((a, b) => a.arrivedAt - b.arrivedAt)[0];
      if (nextWaiting) setActiveCheckInId(nextWaiting.id);
    } else if (target.kind === 'bed') {
      const occ = Object.values(worldRef.current.patients).find(
        (p) =>
          p.bedId === target.id &&
          (p.status === 'IN_BED' || p.status === 'STABILIZED' || p.status === 'WALKING_TO_BED')
      );
      if (occ) setActiveBedId(target.id);
    } else if (target.kind === 'station') {
      setActiveStationId(target.id);
    }
  }, []);

  // Watch for cardiac arrest patients -> echoing female PA voice "CODE BLUE ROOM [num]"
  useEffect(() => {
    const now = Date.now();
    const arresting = Object.values(world.patients).filter(
      (p) => p.status === 'IN_BED' && p.bedId && RHYTHM_INFO[p.rhythm].arrest
    );

    if (arresting.length === 0) {
      setCodeBlueBanner(null);
      return;
    }

    for (const p of arresting) {
      const bed = BEDS.find((b) => b.id === p.bedId);
      if (!bed) continue;
      const last = lastCodeBlueForPatientRef.current.get(p.id) || 0;
      if (now - last > 24_000) {
        lastCodeBlueForPatientRef.current.set(p.id, now);
        soundEngine.playCodeBlueAnnouncement(bed.roomNumber);
        setCodeBlueBanner({
          roomNumber: bed.roomNumber,
          patientName: p.name,
          rhythm: RHYTHM_INFO[p.rhythm].short,
        });
        break;
      }
    }

    if (!codeBlueBanner) {
      const first = arresting[0];
      const bed = BEDS.find((b) => b.id === first.bedId);
      if (bed) {
        setCodeBlueBanner({
          roomNumber: bed.roomNumber,
          patientName: first.name,
          rhythm: RHYTHM_INFO[first.rhythm].short,
        });
      }
    }
  }, [world.patients, codeBlueBanner]);

  // Ambient proximity-attenuated ECG monitor alarm loop driven by live cardiac rhythm
  useEffect(() => {
    let timerId = 0;
    let cancelled = false;

    const tick = () => {
      if (cancelled) return;
      const curWorld = worldRef.current;
      const px = localPosRef.current.x;
      const py = localPosRef.current.y;

      let bestPatient: (typeof curWorld.patients)[string] | null = null;
      let bestDist = Infinity;
      let bestPriority = -1;

      for (const p of Object.values(curWorld.patients)) {
        if (p.status !== 'IN_BED' || !p.bedId || !p.ecgAttached) continue;
        const bed = BEDS.find((b) => b.id === p.bedId);
        if (!bed) continue;
        const bx = bed.x + bed.w / 2;
        const by = bed.y + bed.h / 2;
        const dist = Math.hypot(bx - px, by - py);
        if (dist > 780) continue;
        const info = RHYTHM_INFO[p.rhythm];
        const priority = info.arrest ? 2 : p.rhythm !== 'SINUS' ? 1 : 0;
        if (
          priority > bestPriority ||
          (priority === bestPriority && dist < bestDist)
        ) {
          bestPriority = priority;
          bestDist = dist;
          bestPatient = p;
        }
      }

      if (bestPatient) {
        const attenuation = Math.max(0.14, 1 - bestDist / 820);
        // Only play ambient sound when modal ECG isn't already dominating locally
        if (!activeBedId) {
          soundEngine.playRhythmMonitorPulse(
            bestPatient.rhythm,
            bestPatient.spo2,
            attenuation
          );
        }
        const nextDelay =
          bestPatient.rhythm === 'VF' || bestPatient.rhythm === 'PVT'
            ? 950
            : bestPatient.rhythm === 'ASYSTOLE'
            ? 1150
            : bestPatient.rhythm !== 'SINUS'
            ? 1650
            : Math.max(480, Math.min(1250, Math.round(60000 / Math.max(48, bestPatient.hr))));
        timerId = window.setTimeout(tick, nextDelay);
      } else {
        timerId = window.setTimeout(tick, 900);
      }
    };

    timerId = window.setTimeout(tick, 700);
    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
    };
  }, [activeBedId]);

  // Mount First-Person 3D Engine once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const engine = new Hospital3DEngine(
      container,
      {
        onInteractAimed: (target) => {
          if (anyModalOpenRef.current) return;
          openTarget(target);
        },
        onPointerLockChange: (locked) => setPointerLocked(locked),
      },
      () => ({
        world: worldRef.current,
        localPlayerId,
        localX: localPosRef.current.x,
        localY: localPosRef.current.y,
        localWalking: localPosRef.current.walking,
        localCpr: Date.now() < localPosRef.current.cprActiveUntil,
      }),
      (dt) => {
        const curWorld = worldRef.current;
        const me = curWorld.players[localPlayerId];
        if (!me) return;

        let forwardInput = 0;
        let strafeInput = 0;

        if (!anyModalOpenRef.current && !chatFocusedRef.current) {
          const keys = keysRef.current;
          if (keys.has('w') || keys.has('arrowup')) forwardInput += 1;
          if (keys.has('s') || keys.has('arrowdown')) forwardInput -= 1;
          if (keys.has('d') || keys.has('arrowright')) strafeInput += 1;
          if (keys.has('a') || keys.has('arrowleft')) strafeInput -= 1;

          // Blend virtual touch joystick input smoothly
          forwardInput += joystickRef.current.y;
          strafeInput += joystickRef.current.x;

          // Keyboard yaw turn fallback
          if (keys.has('q')) engine.adjustCameraYaw(dt * 1.9);
          if (keys.has('r')) engine.adjustCameraYaw(-dt * 1.9);
        }

        const moving = Math.hypot(forwardInput, strafeInput) > 0.05;
        if (moving) {
          // Move relative to First-Person camera look yaw!
          const fwd = engine.getForwardLookVector(); // unit (x, z)
          const rightX = -fwd.z;
          const rightZ = fwd.x;

          let moveX = fwd.x * forwardInput + rightX * strafeInput;
          let moveZ = fwd.z * forwardInput + rightZ * strafeInput;
          const len = Math.hypot(moveX, moveZ) || 1;
          moveX /= len;
          moveZ /= len;

          const curX = localPosRef.current.x;
          const curY = localPosRef.current.y;
          const currentlyStuck = collidesWithObstacles(curX, curY);

          const nextX = Math.max(76, Math.min(WORLD_WIDTH - 76, curX + moveX * MOVE_SPEED * dt));
          if (currentlyStuck || !collidesWithObstacles(nextX, curY)) {
            localPosRef.current.x = nextX;
          }
          const nextY = Math.max(76, Math.min(WORLD_HEIGHT - 76, curY + moveZ * MOVE_SPEED * dt));
          if (currentlyStuck || !collidesWithObstacles(localPosRef.current.x, nextY)) {
            localPosRef.current.y = nextY;
          }
          if (Math.abs(moveX) > 0.08) localPosRef.current.facing = moveX < 0 ? -1 : 1;
        }

        const prevWalking = localPosRef.current.walking;
        localPosRef.current.walking = moving;

        const nowMs = performance.now();
        if (moving && nowMs - lastFootstepRef.current > 340) {
          lastFootstepRef.current = nowMs;
          soundEngine.playFootstep();
        }
        if ((moving || prevWalking !== moving) && nowMs - lastMoveSendRef.current > 55) {
          lastMoveSendRef.current = nowMs;
          onMoveRef.current(
            localPosRef.current.x,
            localPosRef.current.y,
            localPosRef.current.facing,
            moving
          );
        }

        // Prefer direct FPS crosshair raycast target; fallback to nearest proximity target
        const aimed = engine.getAimedTarget();
        const waitingPatients = Object.values(curWorld.patients).filter(
          (p) => p.status === 'WAITING_CHECKIN'
        );
        const directValid =
          aimed &&
          (aimed.kind === 'station' ||
            (aimed.kind === 'patient_checkin' &&
              waitingPatients.some((p) => p.id === aimed.id)) ||
            (aimed.kind === 'reception' && waitingPatients.length > 0) ||
            (aimed.kind === 'bed' &&
              Boolean(
                Object.values(curWorld.patients).find(
                  (p) =>
                    p.bedId === aimed.id &&
                    (p.status === 'IN_BED' ||
                      p.status === 'STABILIZED' ||
                      p.status === 'WALKING_TO_BED')
                )
              )));

        const chosen: InteractionTarget | AimedInteractable | null = directValid
          ? aimed
          : computeNearestTarget(
              { ...me, x: localPosRef.current.x, y: localPosRef.current.y },
              curWorld
            );

        activeTargetRef.current = chosen;
        const tKey = `${directValid ? 'A' : 'P'}:${chosen ? `${chosen.kind}:${chosen.id}` : ''}`;
        if (tKey !== lastTargetKeyRef.current) {
          lastTargetKeyRef.current = tKey;
          setActiveTarget(chosen);
          setIsAimingDirectly(Boolean(directValid));
        }
      }
    );

    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [localPlayerId, openTarget]);

  // Keyboard listener (tracks both e.key and e.code + clears stuck keys on blur/tab switch)
  useEffect(() => {
    const codeToKey = (e: KeyboardEvent): string => {
      if (e.code === 'KeyW') return 'w';
      if (e.code === 'KeyA') return 'a';
      if (e.code === 'KeyS') return 's';
      if (e.code === 'KeyD') return 'd';
      if (e.code === 'KeyQ') return 'q';
      if (e.code === 'KeyR') return 'r';
      if (e.code === 'ArrowUp') return 'arrowup';
      if (e.code === 'ArrowDown') return 'arrowdown';
      if (e.code === 'ArrowLeft') return 'arrowleft';
      if (e.code === 'ArrowRight') return 'arrowright';
      return e.key.toLowerCase();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const k = codeToKey(e);
      if (k === 'escape' && anyModalOpenRef.current) {
        setActiveCheckInId(null);
        setActiveBedId(null);
        setActiveStationId(null);
        keysRef.current.clear();
        return;
      }
      const activeTag = (document.activeElement as HTMLElement | null)?.tagName;
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') return;
      if (anyModalOpenRef.current || chatFocusedRef.current) return;
      if (k === 't') {
        e.preventDefault();
        keysRef.current.clear();
        if (document.pointerLockElement) {
          try {
            document.exitPointerLock();
          } catch {
            // ignore
          }
        }
        setChatOpen(true);
        setChatFocusNonce((n) => n + 1);
        return;
      }
      if (k === 'n' && !e.repeat) {
        e.preventDefault();
        if (voiceRef.current.voiceActive) {
          voiceRef.current.toggleMute();
        } else {
          voiceRef.current.joinVoice();
        }
        return;
      }
      if (['w', 'a', 's', 'd', 'q', 'r', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
        if (k.startsWith('arrow')) e.preventDefault();
        keysRef.current.add(k);
      }
      if (k === 'e' || k === 'enter') {
        const activeTag = (document.activeElement as HTMLElement | null)?.tagName;
        if (activeTag === 'BUTTON' && k === 'enter') return;
        const tgt = activeTargetRef.current;
        if (tgt) {
          e.preventDefault();
          openTarget(tgt);
        }
      }
      if (k === 'v') {
        setCameraMode((prev) => {
          const next: CameraMode = prev === 'fps' ? 'thirdperson' : 'fps';
          engineRef.current?.setCameraMode(next);
          return next;
        });
      }
      if (k === 'h') {
        setHudCollapsed((v) => !v);
      }

      // Direct Roblox-style quick action keys (work directly in 3D without opening any menu!)
      if (e.repeat) return;
      const tgt = activeTargetRef.current;
      const curWorld = worldRef.current;
      const me = curWorld.players[localPlayerId];
      if (!tgt || !me) return;

      if (tgt.kind === 'bed') {
        const occ = Object.values(curWorld.patients).find(
          (p) =>
            p.bedId === tgt.id &&
            (p.status === 'IN_BED' || p.status === 'STABILIZED' || p.status === 'WALKING_TO_BED')
        );
        if (!occ) return;
        const holdingDefib = me.heldItems.includes('defibrillatore');
        const holdingEcg = me.heldItems.includes('monitor_ecg');
        const usableHeld = me.heldItems.find(
          (it) => it !== 'monitor_ecg' && it !== 'defibrillatore'
        );

        if (k === 'c' && occ.status === 'IN_BED') {
          e.preventDefault();
          localPosRef.current.cprActiveUntil = Date.now() + 950;
          soundEngine.playCprClick();
          onCpr(occ.id);
        } else if (k === 'f' && occ.status === 'IN_BED') {
          if (occ.defibPlaced) {
            e.preventDefault();
            soundEngine.playDefibShock();
            setShockFlash(true);
            if (shockFlashTimerRef.current) window.clearTimeout(shockFlashTimerRef.current);
            shockFlashTimerRef.current = window.setTimeout(() => setShockFlash(false), 180);
            onShock(occ.id, 200);
          } else if (holdingDefib) {
            e.preventDefault();
            soundEngine.playPickup();
            onPlaceDefib(occ.id);
          }
        } else if (k === 'm' && holdingEcg && !occ.ecgAttached && occ.status === 'IN_BED') {
          e.preventDefault();
          soundEngine.playPickup();
          onAttachEcg(occ.id);
        } else if (k === 'g' && usableHeld && occ.status === 'IN_BED') {
          e.preventDefault();
          soundEngine.playInjectSound();
          onUseItem(occ.id, usableHeld);
        }
      } else if (tgt.kind === 'station' && /^[1-7]$/.test(k)) {
        const station = STATIONS.find((s) => s.id === tgt.id);
        const idx = Number(k) - 1;
        const item = station?.items[idx];
        if (station && item && me.heldItems.length < 2) {
          e.preventDefault();
          soundEngine.playPickup();
          onPickupItem(item, station.id);
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(codeToKey(e));
      keysRef.current.delete(e.key.toLowerCase());
    };
    const clearAllKeys = () => {
      keysRef.current.clear();
    };
    const onVisibility = () => {
      if (document.hidden) keysRef.current.clear();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearAllKeys);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearAllKeys);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [openTarget, localPlayerId, onCpr, onShock, onPlaceDefib, onAttachEcg, onUseItem, onPickupItem]);

  useEffect(() => {
    return () => {
      if (shockFlashTimerRef.current) window.clearTimeout(shockFlashTimerRef.current);
    };
  }, []);

  const waitingCount = useMemo(
    () => Object.values(world.patients).filter((p) => p.status === 'WAITING_CHECKIN').length,
    [world.patients]
  );
  const criticalPatients = useMemo(
    () =>
      Object.values(world.patients).filter(
        (p) => p.status === 'IN_BED' && p.bedId && RHYTHM_INFO[p.rhythm].arrest
      ),
    [world.patients]
  );

  const playerList = Object.values(world.players);
  const latestLog = world.logs[0];

  const handleToggleCameraMode = () => {
    const next: CameraMode = cameraMode === 'fps' ? 'thirdperson' : 'fps';
    setCameraMode(next);
    engineRef.current?.setCameraMode(next);
  };

  const handleCprWrapped = useCallback(
    (patientId: string) => {
      localPosRef.current.cprActiveUntil = Date.now() + 950;
      soundEngine.playCprClick();
      onCpr(patientId);
    },
    [onCpr]
  );

  // Build Roblox-style direct ProximityPrompt badges based on current aimed/near target
  const robloxPrompts = useMemo(() => {
    if (!activeTarget || anyModalOpen || !localPlayer) return [];
    const list: Array<{
      keyLabel: string;
      hint: string;
      tone: 'default' | 'alert' | 'amber' | 'teal';
      disabled?: boolean;
      onTrigger: () => void;
    }> = [];

    if (activeTarget.kind === 'bed') {
      const occ = Object.values(world.patients).find(
        (p) =>
          p.bedId === activeTarget.id &&
          (p.status === 'IN_BED' || p.status === 'STABILIZED' || p.status === 'WALKING_TO_BED')
      );
      if (occ) {
        const holdingDefib = localPlayer.heldItems.includes('defibrillatore');
        const holdingEcg = localPlayer.heldItems.includes('monitor_ecg');
        const usableHeld = localPlayer.heldItems.find(
          (it) => it !== 'monitor_ecg' && it !== 'defibrillatore'
        );

        if (occ.status === 'IN_BED') {
          list.push({
            keyLabel: 'C',
            hint: 'per iniziare rcp',
            tone: RHYTHM_INFO[occ.rhythm].arrest ? 'alert' : 'default',
            onTrigger: () => handleCprWrapped(occ.id),
          });
          if (occ.defibPlaced) {
            list.push({
              keyLabel: 'F',
              hint: 'per defibrillare',
              tone: 'alert',
              onTrigger: () => {
                soundEngine.playDefibShock();
                setShockFlash(true);
                if (shockFlashTimerRef.current) window.clearTimeout(shockFlashTimerRef.current);
                shockFlashTimerRef.current = window.setTimeout(() => setShockFlash(false), 180);
                onShock(occ.id, 200);
              },
            });
          } else if (holdingDefib) {
            list.push({
              keyLabel: 'F',
              hint: 'per collegare defib',
              tone: 'amber',
              onTrigger: () => {
                soundEngine.playPickup();
                onPlaceDefib(occ.id);
              },
            });
          }
          if (holdingEcg && !occ.ecgAttached) {
            list.push({
              keyLabel: 'M',
              hint: 'per attaccare ecg',
              tone: 'teal',
              onTrigger: () => {
                soundEngine.playPickup();
                onAttachEcg(occ.id);
              },
            });
          }
          if (usableHeld) {
            list.push({
              keyLabel: 'G',
              hint: `per usare ${ITEMS[usableHeld].shortLabel.toLowerCase()}`,
              tone: 'teal',
              onTrigger: () => {
                soundEngine.playInjectSound();
                onUseItem(occ.id, usableHeld);
              },
            });
          }
        }
        list.push({
          keyLabel: 'E',
          hint: 'per monitor ecg',
          tone: 'default',
          onTrigger: () => openTarget(activeTarget),
        });
      }
    } else if (activeTarget.kind === 'station') {
      const station = STATIONS.find((s) => s.id === activeTarget.id);
      if (station) {
        const handsFull = localPlayer.heldItems.length >= 2;
        station.items.forEach((itemId, idx) => {
          const def = ITEMS[itemId];
          list.push({
            keyLabel: String(idx + 1),
            hint: `per prendere ${def.shortLabel.toLowerCase()}`,
            tone: 'default',
            disabled: handsFull,
            onTrigger: () => {
              if (handsFull) return;
              soundEngine.playPickup();
              onPickupItem(itemId, station.id);
            },
          });
        });
        list.push({
          keyLabel: 'E',
          hint: 'per aprire scaffale',
          tone: 'teal',
          onTrigger: () => openTarget(activeTarget),
        });
      }
    } else if (activeTarget.kind === 'patient_checkin' || activeTarget.kind === 'reception') {
      list.push({
        keyLabel: 'E',
        hint: 'per fare check-in',
        tone: 'amber',
        onTrigger: () => openTarget(activeTarget),
      });
    }
    return list;
  }, [
    activeTarget,
    anyModalOpen,
    localPlayer,
    world.patients,
    handleCprWrapped,
    onShock,
    onPlaceDefib,
    onAttachEcg,
    onUseItem,
    onPickupItem,
    openTarget,
  ]);

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    soundEngine.setMuted(next);
  };

  const triggerManualCodeBlueTest = () => {
    const first = criticalPatients[0];
    const bed = first ? BEDS.find((b) => b.id === first.bedId) : BEDS[0];
    soundEngine.playCodeBlueAnnouncement(bed?.roomNumber || '101', true);
    setCodeBlueBanner({
      roomNumber: bed?.roomNumber || '101',
      patientName: first?.name || 'Test Allarme',
      rhythm: first ? RHYTHM_INFO[first.rhythm].short : 'CODE BLUE',
    });
  };

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#070d13] select-none">
      {/* Full-viewport First-Person WebGL Hospital */}
      <div
        ref={mountRef}
        className="fixed inset-0 w-full h-full cursor-crosshair touch-none"
        onDoubleClick={() => {
          if (!anyModalOpen) engineRef.current?.requestPointerLock();
        }}
      />

      {/* Multi-touch Virtual Joystick (auto-shown on smartphones/tablets, toggleable) */}
      {touchControlsOn && !anyModalOpen && (
        <VirtualJoystick
          onChange={(v) => {
            joystickRef.current = v;
          }}
        />
      )}

      {/* Defibrillation direct shock flash feedback */}
      {shockFlash && (
        <div className="pointer-events-none fixed inset-0 z-40 bg-white/55 transition-opacity duration-150" />
      )}

      {/* Precision FPS Center Crosshair */}
      {!anyModalOpen && (
        <div className="pointer-events-none fixed inset-0 z-10 flex items-center justify-center">
          <div
            className={`transition-all duration-150 flex items-center justify-center rounded-full ${
              isAimingDirectly
                ? 'w-8 h-8 border-2 border-teal-300 bg-teal-400/15 shadow-[0_0_16px_rgba(45,212,191,0.55)]'
                : 'w-2 h-2 bg-white/80 shadow-[0_0_6px_rgba(0,0,0,0.8)]'
            }`}
          >
            {isAimingDirectly && <span className="w-1.5 h-1.5 rounded-full bg-teal-200" />}
          </div>
        </div>
      )}

      {/* Clean Liquid Glass Top Bar */}
      <header className="pointer-events-none fixed top-0 left-0 right-0 z-20 flex items-center justify-between gap-3 px-4 py-3">
        <div className="pointer-events-auto liquid-glass rounded-2xl flex items-center gap-3 px-4 py-2">
          <span className="text-sm font-bold text-white whitespace-nowrap">{world.name}</span>
          <span className="text-white/25" aria-hidden="true">·</span>
          <span className="text-xs text-emerald-300 font-semibold tabular-nums whitespace-nowrap">
            {world.savedCount} salvati
          </span>
          <span className="text-white/25" aria-hidden="true">·</span>
          <span className="text-xs text-slate-200/90 font-mono-tabular whitespace-nowrap">
            {world.score} pt
          </span>
        </div>

        {/* Floating Alerts (Code Blue / Manual Check-In) */}
        <div className="pointer-events-none hidden md:flex items-center gap-2">
          {codeBlueBanner && criticalPatients.length > 0 && (
            <div className="liquid-glass-alert animate-alert-border rounded-2xl px-4 py-2 text-xs font-extrabold text-white flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-red-200 shrink-0" />
              <span className="font-mono-tabular tracking-wide whitespace-nowrap">
                CODE BLUE · ROOM {codeBlueBanner.roomNumber} · {codeBlueBanner.patientName}
              </span>
            </div>
          )}
          {waitingCount > 0 && (
            <div className="liquid-glass-amber rounded-2xl px-3.5 py-2 text-xs font-bold text-amber-100 flex items-center gap-2">
              <ClipboardList className="w-4 h-4 text-amber-200" />
              <span className="whitespace-nowrap">
                {waitingCount} {waitingCount === 1 ? 'Check-In manuale' : 'Check-In manuali'}
              </span>
            </div>
          )}
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5 sm:gap-2">
          <PWAInstallButton compact />
          <button
            onClick={() => {
              if (voice.voiceActive) {
                voice.toggleMute();
              } else {
                voice.joinVoice();
              }
            }}
            className={`liquid-glass rounded-2xl p-2 transition cursor-pointer flex items-center gap-1 ${
              voice.voiceActive
                ? voice.muted
                  ? 'border border-red-400/55 text-red-200'
                  : voice.speakingIds[localPlayerId]
                  ? 'border border-emerald-400 text-emerald-200 shadow-[0_0_12px_rgba(16,185,129,0.45)]'
                  : 'border border-emerald-400/50 text-emerald-300'
                : 'text-white/80 hover:text-white'
            }`}
            title={
              !voice.voiceActive
                ? 'Attiva Voice Chat (N)'
                : voice.muted
                ? 'Riattiva microfono (N)'
                : 'Silenzia microfono (N)'
            }
          >
            {voice.voiceActive && !voice.muted ? (
              <Mic className="w-4 h-4" />
            ) : (
              <MicOff className="w-4 h-4" />
            )}
          </button>
          <button
            onClick={() => {
              setChatOpen((v) => {
                const next = !v;
                if (next) setChatFocusNonce((n) => n + 1);
                return next;
              });
            }}
            className={`relative liquid-glass rounded-2xl px-2.5 py-2 text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer ${
              chatOpen ? 'border border-teal-300/55 text-teal-200' : 'text-white hover:brightness-115'
            }`}
            title="Apri Chat & Voice (T)"
          >
            <MessageSquare className="w-4 h-4 text-teal-300" />
            <span className="hidden lg:inline">Chat</span>
            {unreadChat > 0 && !chatOpen && (
              <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-teal-400 text-slate-950 text-[10px] font-black flex items-center justify-center shadow">
                {unreadChat > 9 ? '9+' : unreadChat}
              </span>
            )}
          </button>
          <button
            onClick={() => setTouchControlsOn((v) => !v)}
            className={`liquid-glass rounded-2xl p-2 transition cursor-pointer ${
              touchControlsOn ? 'text-teal-300 border border-teal-300/40' : 'text-white/75 hover:text-white'
            }`}
            title={touchControlsOn ? 'Nascondi joystick touch' : 'Mostra joystick touch'}
          >
            <Gamepad2 className="w-4 h-4" />
          </button>
          <button
            onClick={triggerManualCodeBlueTest}
            className="liquid-glass-alert rounded-2xl px-2.5 sm:px-3.5 py-2 text-xs font-bold text-white hover:brightness-110 transition cursor-pointer whitespace-nowrap"
            title="Prova voce femminile Code Blue con eco"
          >
            <span className="hidden sm:inline">Test Code Blue</span>
            <span className="sm:hidden">Code Blue</span>
          </button>
          <button
            onClick={() => setShowPlayersDrawer((v) => !v)}
            className="liquid-glass rounded-2xl px-2.5 sm:px-3.5 py-2 text-xs font-semibold text-white flex items-center gap-1.5 hover:brightness-115 transition cursor-pointer whitespace-nowrap"
          >
            <Users className="w-4 h-4 text-teal-300" />
            <span className="tabular-nums">{playerList.length}</span>
          </button>
          {onOpenAccount && (
            <button
              onClick={() => {
                if (document.pointerLockElement) {
                  try {
                    document.exitPointerLock();
                  } catch {
                    // ignore
                  }
                }
                onOpenAccount(profile ? 'inventory' : 'profile', null);
              }}
              className="liquid-glass rounded-2xl px-2.5 py-2 text-xs font-semibold text-white flex items-center gap-1.5 hover:brightness-115 transition cursor-pointer whitespace-nowrap"
              title={profile ? 'Il mio Account & Inventario Badge' : 'Accedi o crea account'}
            >
              <Award className="w-4 h-4 text-yellow-300" />
              {profile && (
                <span className="hidden lg:inline font-mono-tabular text-teal-200">
                  {profile.unlockedBadges.length}/{BADGE_DEFS.length}
                </span>
              )}
            </button>
          )}
          <button
            onClick={toggleMute}
            className="liquid-glass rounded-2xl p-2 text-white hover:brightness-115 transition cursor-pointer"
            title={muted ? 'Attiva audio e voce' : 'Silenzia audio e voce'}
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
          <button
            onClick={onLeave}
            className="liquid-glass rounded-2xl px-2.5 sm:px-3.5 py-2 text-xs font-semibold text-white hover:text-red-200 flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Mondi</span>
          </button>
        </div>
      </header>

      {/* Collapsible Liquid Glass Text Chat & Voice Chat Drawer */}
      <ChatVoicePanel
        messages={world.chatMessages || []}
        players={world.players}
        localPlayerId={localPlayerId}
        isOpen={chatOpen}
        focusNonce={chatFocusNonce}
        voiceActive={voice.voiceActive}
        muted={voice.muted}
        deafened={voice.deafened}
        proximityMode={voice.proximityMode}
        micError={voice.micError}
        speakingIds={voice.speakingIds}
        onDismissMicError={voice.dismissMicError}
        onClose={() => {
          chatFocusedRef.current = false;
          setChatOpen(false);
        }}
        onSendMessage={onSendChat}
        onInputFocusChange={(focused) => {
          chatFocusedRef.current = focused;
          if (focused) keysRef.current.clear();
        }}
        onJoinVoice={voice.joinVoice}
        onLeaveVoice={voice.leaveVoice}
        onToggleMute={voice.toggleMute}
        onToggleDeafen={voice.toggleDeafen}
        onToggleProximity={voice.toggleProximityMode}
        onViewPlayerProfile={
          onOpenAccount
            ? (uid) => {
                if (document.pointerLockElement) {
                  try {
                    document.exitPointerLock();
                  } catch {
                    // ignore
                  }
                }
                onOpenAccount('profile', uid);
              }
            : undefined
        }
      />

      {/* Subtle latest event / error toast */}
      {errorMessage ? (
        <div className="liquid-glass-alert fixed top-16 left-1/2 -translate-x-1/2 z-30 rounded-2xl px-4 py-2 text-xs font-semibold text-white flex items-center gap-3">
          <span>{errorMessage}</span>
          <button onClick={onDismissError} className="text-red-100 hover:text-white cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ) : (
        latestLog && (
          <div className="pointer-events-none liquid-glass fixed top-16 left-1/2 -translate-x-1/2 z-10 rounded-xl px-3.5 py-1.5 text-xs text-white/90 max-w-xl truncate">
            {latestLog.text}
          </div>
        )
      )}

      {/* Players Drawer */}
      {showPlayersDrawer && (
        <div className="liquid-glass-dark fixed top-16 right-4 z-30 w-72 rounded-2xl overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
            <span className="text-xs font-bold text-white">Medici online ({playerList.length})</span>
            <button onClick={() => setShowPlayersDrawer(false)} className="text-white/60 hover:text-white cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="p-3 space-y-2 max-h-64 overflow-y-auto clinical-scroll">
            {playerList.map((pl) => {
              const isMe = pl.id === localPlayerId;
              const targetUid = isMe ? profile?.uid ?? pl.accountUid : pl.accountUid;
              return (
                <div
                  key={pl.id}
                  className="rounded-xl bg-white/[0.04] border border-white/10 p-2 flex flex-col gap-1.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-sm shrink-0"
                        style={{ backgroundColor: SCRUB_COLORS[pl.scrubColor].hex }}
                      />
                      <span className="font-semibold text-white truncate">
                        {pl.name} {isMe ? '(Tu)' : ''}
                      </span>
                    </div>
                    {pl.topTier && pl.topTier !== 'none' && <TierChip tier={pl.topTier} />}
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-white/55 truncate">{pl.role}</span>
                    {onOpenAccount && targetUid ? (
                      <button
                        type="button"
                        onClick={() => {
                          if (document.pointerLockElement) {
                            try {
                              document.exitPointerLock();
                            } catch {
                              // ignore
                            }
                          }
                          setShowPlayersDrawer(false);
                          onOpenAccount('profile', isMe ? null : targetUid);
                        }}
                        className="px-2 py-0.5 rounded-lg bg-teal-500/20 hover:bg-teal-500/35 border border-teal-300/40 text-[10px] font-bold text-teal-200 cursor-pointer whitespace-nowrap"
                      >
                        {isMe ? 'Mio Profilo' : 'Vedi Profilo'}
                        {pl.badgeCount !== undefined ? ` (${pl.badgeCount})` : ''}
                      </button>
                    ) : (
                      <span className="text-[10px] text-white/35">Ospite</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Roblox-style Direct ProximityPrompt Key Badges */}
      {robloxPrompts.length > 0 && !anyModalOpen && (
        <div className="fixed bottom-28 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-2 max-w-[94vw]">
          {activeTarget && (
            <div className="liquid-glass rounded-xl px-3 py-1 text-[11px] font-semibold text-white/90 tracking-wide whitespace-nowrap">
              {activeTarget.label}
            </div>
          )}
          <div className="flex flex-wrap items-stretch justify-center gap-2">
            {robloxPrompts.map((p) => {
              const borderClass =
                p.tone === 'alert'
                  ? 'border-red-400/80 shadow-[0_6px_22px_rgba(239,68,68,0.32)]'
                  : p.tone === 'amber'
                  ? 'border-amber-300/75 shadow-[0_6px_20px_rgba(245,158,11,0.25)]'
                  : p.tone === 'teal'
                  ? 'border-teal-300/75 shadow-[0_6px_20px_rgba(45,212,191,0.25)]'
                  : 'border-white/35';
              const keyBgClass =
                p.tone === 'alert'
                  ? 'bg-red-500 text-white'
                  : p.tone === 'amber'
                  ? 'bg-amber-400 text-slate-950'
                  : p.tone === 'teal'
                  ? 'bg-teal-400 text-slate-950'
                  : 'bg-white text-slate-950';
              return (
                <button
                  key={`${p.keyLabel}-${p.hint}`}
                  onClick={p.onTrigger}
                  disabled={p.disabled}
                  className={`liquid-glass-dark rounded-2xl border ${borderClass} px-3.5 py-2.5 flex flex-col items-center justify-center gap-1 min-w-[92px] transition cursor-pointer hover:scale-[1.04] active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:scale-100`}
                >
                  <span
                    className={`w-9 h-9 rounded-xl ${keyBgClass} font-black text-lg leading-none flex items-center justify-center shadow-md font-mono-tabular`}
                  >
                    {p.keyLabel}
                  </span>
                  <span className="text-[10.5px] font-medium text-white/90 lowercase leading-tight text-center max-w-[106px]">
                    {p.hint}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Minimal Liquid Glass Bottom Dock */}
      <div className="fixed bottom-3 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center max-w-[94vw]">
        <button
          onClick={() => setHudCollapsed((v) => !v)}
          className="liquid-glass rounded-t-xl border-b-0 px-3 py-1 text-[11px] font-medium text-white/80 hover:text-white flex items-center gap-1 cursor-pointer"
        >
          {hudCollapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          <span>{hudCollapsed ? 'Mostra barra' : 'Barra (H)'}</span>
        </button>

        {!hudCollapsed && (
          <div className="liquid-glass rounded-2xl flex flex-wrap items-center gap-3 px-3.5 py-2.5">
            {/* Held items */}
            <div className="flex items-center gap-2">
              {[0, 1].map((slot) => {
                const held = localPlayer?.heldItems[slot];
                if (!held) {
                  return (
                    <div
                      key={slot}
                      className="w-28 h-9 rounded-xl border border-dashed border-white/20 flex items-center justify-center text-[11px] text-white/45 whitespace-nowrap"
                    >
                      Mano libera
                    </div>
                  );
                }
                const def = ITEMS[held];
                return (
                  <div
                    key={slot}
                    className="w-36 h-9 px-2.5 rounded-xl bg-white/10 border border-white/20 flex items-center justify-between gap-1.5"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: def.color }} />
                      <span className="text-xs font-semibold text-white truncate">{def.shortLabel}</span>
                    </div>
                    <button
                      onClick={() => onDropItem(slot)}
                      className="p-1 text-white/55 hover:text-red-300 cursor-pointer"
                      title="Rilascia"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="h-5 w-px bg-white/15 hidden sm:block" />

            {/* View mode toggle + pointer lock */}
            <button
              onClick={handleToggleCameraMode}
              className="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              title="Cambia visuale (V)"
            >
              {cameraMode === 'fps' ? <Eye className="w-3.5 h-3.5 text-teal-300" /> : <User className="w-3.5 h-3.5 text-teal-300" />}
              <span>{cameraMode === 'fps' ? '1ª Persona' : '3ª Persona'}</span>
            </button>

            <button
              onClick={() => engineRef.current?.requestPointerLock()}
              className="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer whitespace-nowrap hidden md:flex"
              title="Blocca mouse per guardare come un FPS"
            >
              <Crosshair className="w-3.5 h-3.5 text-teal-300" />
              <span>{pointerLocked ? 'Mouse bloccato' : 'Blocca mouse'}</span>
            </button>

            <div className="text-[11px] text-white/60 hidden lg:block whitespace-nowrap">
              WASD muovi · Trascina/Mouse guarda · Click/E usa
            </div>
          </div>
        )}
      </div>

      {/* Liquid Glass Minimap */}
      <div className="hidden sm:block liquid-glass fixed bottom-4 right-4 z-10 rounded-2xl p-2">
        <svg
          width={156}
          height={96}
          viewBox={`0 0 ${WORLD_WIDTH} ${WORLD_HEIGHT}`}
          className="block rounded-lg bg-slate-950/65"
        >
          {ROOMS.map((r) => (
            <rect
              key={r.id}
              x={r.x}
              y={r.y}
              width={r.w}
              height={r.h}
              fill={r.type === 'corridor' ? 'rgba(30,41,59,0.55)' : 'rgba(51,65,85,0.65)'}
              stroke={r.accentColor + '90'}
              strokeWidth={12}
            />
          ))}
          {BEDS.map((b) => {
            const occ = Object.values(world.patients).find(
              (p) => p.bedId === b.id && (p.status === 'IN_BED' || p.status === 'STABILIZED' || p.status === 'WALKING_TO_BED')
            );
            const fill = !occ
              ? '#64748b'
              : occ.status === 'STABILIZED'
              ? '#10B981'
              : RHYTHM_INFO[occ.rhythm].arrest
              ? '#EF4444'
              : '#F59E0B';
            return <rect key={b.id} x={b.x} y={b.y} width={b.w} height={b.h} rx={16} fill={fill} />;
          })}
          {Object.values(world.patients)
            .filter((p) => p.status === 'WAITING_CHECKIN')
            .map((p) => (
              <circle key={p.id} cx={p.x} cy={p.y} r={38} fill="#F59E0B" />
            ))}
          {Object.values(world.players).map((pl) => (
            <circle
              key={pl.id}
              cx={pl.id === localPlayerId ? localPosRef.current.x : pl.x}
              cy={pl.id === localPlayerId ? localPosRef.current.y : pl.y}
              r={pl.id === localPlayerId ? 52 : 36}
              fill={pl.id === localPlayerId ? '#2DD4BF' : '#FFFFFF'}
              stroke="#070d13"
              strokeWidth={14}
            />
          ))}
        </svg>
      </div>

      {/* Modals */}
      {visibleCheckInPatient && (
        <CheckInModal
          patient={visibleCheckInPatient}
          world={world}
          onClose={() => setActiveCheckInId(null)}
          onConfirmCheckIn={onCheckIn}
        />
      )}

      {activeBedPatient && localPlayer && (
        <EcgMonitorModal
          patient={activeBedPatient}
          localPlayer={localPlayer}
          onClose={() => setActiveBedId(null)}
          onAttachEcg={onAttachEcg}
          onPlaceDefib={onPlaceDefib}
          onShock={onShock}
          onCpr={handleCprWrapped}
          onUseItem={onUseItem}
          onDischarge={onDischarge}
        />
      )}

      {activeStation && localPlayer && (
        <StationModal
          station={activeStation}
          localPlayer={localPlayer}
          onClose={() => setActiveStationId(null)}
          onPickup={onPickupItem}
          onDrop={onDropItem}
        />
      )}
    </div>
  );
}
