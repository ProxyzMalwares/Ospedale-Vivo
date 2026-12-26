import { useCallback, useEffect, useRef, useState } from 'react';
import type { Player, VoiceSignalPayload } from '../shared/types';

export type IncomingVoiceSignal = {
  fromPlayerId: string;
  signal: VoiceSignalPayload;
  nonce: number;
};

interface UseVoiceChatOptions {
  localPlayerId: string;
  players: Record<string, Player>;
  localPosRef: React.MutableRefObject<{ x: number; y: number }>;
  onSendVoiceState: (enabled: boolean, muted: boolean) => void;
  onSendSignal: (targetPlayerId: string, signal: VoiceSignalPayload) => void;
  incomingSignal: IncomingVoiceSignal | null;
}

interface PeerEntry {
  pc: RTCPeerConnection;
  audioEl: HTMLAudioElement;
  pendingIce: RTCIceCandidateInit[];
  analyser?: AnalyserNode;
  freqData?: Uint8Array<ArrayBuffer>;
}

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

export function useVoiceChat({
  localPlayerId,
  players,
  localPosRef,
  onSendVoiceState,
  onSendSignal,
  incomingSignal,
}: UseVoiceChatOptions) {
  const [voiceActive, setVoiceActive] = useState(false);
  const [muted, setMuted] = useState(false);
  const [deafened, setDeafened] = useState(false);
  const [proximityMode, setProximityMode] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [speakingIds, setSpeakingIds] = useState<Record<string, boolean>>({});
  const [connectedPeers, setConnectedPeers] = useState<string[]>([]);

  const localStreamRef = useRef<MediaStream | null>(null);
  const peersRef = useRef<Map<string, PeerEntry>>(new Map());
  const audioCtxRef = useRef<AudioContext | null>(null);
  const localAnalyserRef = useRef<{ analyser: AnalyserNode; data: Uint8Array<ArrayBuffer> } | null>(null);

  const playersRef = useRef(players);
  playersRef.current = players;
  const deafenedRef = useRef(deafened);
  deafenedRef.current = deafened;
  const proximityRef = useRef(proximityMode);
  proximityRef.current = proximityMode;
  const onSendSignalRef = useRef(onSendSignal);
  onSendSignalRef.current = onSendSignal;
  const onSendVoiceStateRef = useRef(onSendVoiceState);
  onSendVoiceStateRef.current = onSendVoiceState;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const voiceActiveRef = useRef(voiceActive);
  voiceActiveRef.current = voiceActive;

  const ensureAudioCtx = () => {
    if (!audioCtxRef.current) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AC) audioCtxRef.current = new AC();
    }
    if (audioCtxRef.current?.state === 'suspended') {
      audioCtxRef.current.resume().catch(() => {});
    }
    return audioCtxRef.current;
  };

  const syncConnectedList = useCallback(() => {
    setConnectedPeers(Array.from(peersRef.current.keys()));
  }, []);

  const closePeer = useCallback(
    (peerId: string) => {
      const entry = peersRef.current.get(peerId);
      if (!entry) return;
      try {
        entry.pc.close();
      } catch {
        // ignore
      }
      entry.audioEl.srcObject = null;
      entry.audioEl.remove();
      peersRef.current.delete(peerId);
      syncConnectedList();
    },
    [syncConnectedList]
  );

  const createPeer = useCallback(
    (peerId: string): PeerEntry => {
      const existing = peersRef.current.get(peerId);
      if (existing) return existing;

      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      const audioEl = document.createElement('audio');
      audioEl.autoplay = true;
      audioEl.setAttribute('playsinline', 'true');
      audioEl.style.display = 'none';
      document.body.appendChild(audioEl);

      const entry: PeerEntry = { pc, audioEl, pendingIce: [] };
      peersRef.current.set(peerId, entry);

      const localStream = localStreamRef.current;
      if (localStream) {
        for (const track of localStream.getTracks()) {
          pc.addTrack(track, localStream);
        }
      }

      pc.onicecandidate = (e) => {
        if (e.candidate) {
          onSendSignalRef.current(peerId, {
            kind: 'ice',
            candidate: e.candidate.toJSON(),
          });
        }
      };

      pc.ontrack = (e) => {
        const stream = e.streams[0];
        if (!stream) return;
        audioEl.srcObject = stream;
        audioEl.muted = deafenedRef.current;
        audioEl.play().catch(() => {});

        try {
          const ctx = ensureAudioCtx();
          if (ctx) {
            const src = ctx.createMediaStreamSource(stream);
            const analyser = ctx.createAnalyser();
            analyser.fftSize = 256;
            src.connect(analyser);
            entry.analyser = analyser;
            entry.freqData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
          }
        } catch {
          // safe fallback if analyser creation fails
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          closePeer(peerId);
        }
      };

      syncConnectedList();
      return entry;
    },
    [closePeer, syncConnectedList]
  );

  const leaveVoice = useCallback(() => {
    for (const id of Array.from(peersRef.current.keys())) {
      closePeer(id);
    }
    if (localStreamRef.current) {
      for (const t of localStreamRef.current.getTracks()) t.stop();
      localStreamRef.current = null;
    }
    localAnalyserRef.current = null;
    setVoiceActive(false);
    setMuted(false);
    setSpeakingIds({});
    onSendVoiceStateRef.current(false, false);
  }, [closePeer]);

  const joinVoice = useCallback(async () => {
    setMicError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setMicError('Il tuo browser non supporta il microfono per la voice chat.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      localStreamRef.current = stream;
      ensureAudioCtx();

      try {
        const ctx = audioCtxRef.current;
        if (ctx) {
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          src.connect(analyser);
          localAnalyserRef.current = {
            analyser,
            data: new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount)),
          };
        }
      } catch {
        // speaking meter optional
      }

      setMuted(false);
      setVoiceActive(true);
      onSendVoiceStateRef.current(true, false);
    } catch {
      setMicError('Permesso microfono negato o microfono non disponibile.');
    }
  }, []);

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      const stream = localStreamRef.current;
      if (stream) {
        for (const t of stream.getAudioTracks()) {
          t.enabled = !next;
        }
      }
      if (voiceActiveRef.current) {
        onSendVoiceStateRef.current(true, next);
      }
      return next;
    });
  }, []);

  const toggleDeafen = useCallback(() => {
    setDeafened((prev) => {
      const next = !prev;
      for (const entry of peersRef.current.values()) {
        entry.audioEl.muted = next;
      }
      return next;
    });
  }, []);

  const toggleProximityMode = useCallback(() => {
    setProximityMode((prev) => !prev);
  }, []);

  // Reconcile peer connections whenever players join/leave or toggle voice
  useEffect(() => {
    if (!voiceActive) return;

    const eligiblePeers = new Set<string>();
    for (const p of Object.values(players)) {
      if (p.id !== localPlayerId && p.voiceEnabled) {
        eligiblePeers.add(p.id);
      }
    }

    for (const peerId of Array.from(peersRef.current.keys())) {
      if (!eligiblePeers.has(peerId)) {
        closePeer(peerId);
      }
    }

    for (const peerId of eligiblePeers) {
      if (peersRef.current.has(peerId)) continue;
      // Deterministic offerer tie-break avoids WebRTC glare
      if (localPlayerId > peerId) {
        const entry = createPeer(peerId);
        entry.pc
          .createOffer()
          .then((offer) => entry.pc.setLocalDescription(offer).then(() => offer))
          .then((offer) => {
            onSendSignalRef.current(peerId, { kind: 'offer', sdp: offer });
          })
          .catch(() => closePeer(peerId));
      }
    }
  }, [voiceActive, players, localPlayerId, createPeer, closePeer]);

  // Handle incoming WebRTC signals from server
  useEffect(() => {
    if (!incomingSignal || !voiceActive) return;
    const { fromPlayerId, signal } = incomingSignal;
    if (!fromPlayerId || fromPlayerId === localPlayerId) return;

    const run = async () => {
      const entry = createPeer(fromPlayerId);
      const pc = entry.pc;

      if (signal.kind === 'offer' && signal.sdp) {
        await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
        while (entry.pendingIce.length > 0) {
          const c = entry.pendingIce.shift()!;
          await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
        }
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        onSendSignalRef.current(fromPlayerId, { kind: 'answer', sdp: answer });
      } else if (signal.kind === 'answer' && signal.sdp) {
        if (pc.signalingState !== 'stable') {
          await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
          while (entry.pendingIce.length > 0) {
            const c = entry.pendingIce.shift()!;
            await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
          }
        }
      } else if (signal.kind === 'ice' && signal.candidate) {
        if (pc.remoteDescription) {
          await pc.addIceCandidate(new RTCIceCandidate(signal.candidate)).catch(() => {});
        } else {
          entry.pendingIce.push(signal.candidate);
        }
      }
    };

    run().catch(() => {});
  }, [incomingSignal, voiceActive, localPlayerId, createPeer]);

  // Live speaking indicator + optional proximity volume attenuation
  useEffect(() => {
    if (!voiceActive) return;

    const id = window.setInterval(() => {
      const nextSpeaking: Record<string, boolean> = {};

      if (!mutedRef.current && localAnalyserRef.current) {
        const { analyser, data } = localAnalyserRef.current;
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        nextSpeaking[localPlayerId] = sum / data.length > 18;
      }

      const lx = localPosRef.current.x;
      const ly = localPosRef.current.y;
      for (const [peerId, entry] of peersRef.current.entries()) {
        const remote = playersRef.current[peerId];
        if (remote && proximityRef.current) {
          const dist = Math.hypot(remote.x - lx, remote.y - ly);
          entry.audioEl.volume = Math.max(0, Math.min(1, 1 - dist / 900));
        } else {
          entry.audioEl.volume = 1;
        }
        entry.audioEl.muted = deafenedRef.current;

        if (entry.analyser && entry.freqData) {
          entry.analyser.getByteFrequencyData(entry.freqData);
          let sum = 0;
          for (let i = 0; i < entry.freqData.length; i++) sum += entry.freqData[i];
          nextSpeaking[peerId] = sum / entry.freqData.length > 16;
        }
      }

      setSpeakingIds(nextSpeaking);
    }, 120);

    return () => window.clearInterval(id);
  }, [voiceActive, localPlayerId, localPosRef]);

  // Cleanup when leaving world / unmounting
  useEffect(() => {
    return () => {
      for (const id of Array.from(peersRef.current.keys())) {
        const entry = peersRef.current.get(id);
        if (entry) {
          try {
            entry.pc.close();
          } catch {
            // ignore
          }
          entry.audioEl.srcObject = null;
          entry.audioEl.remove();
        }
      }
      peersRef.current.clear();
      if (localStreamRef.current) {
        for (const t of localStreamRef.current.getTracks()) t.stop();
        localStreamRef.current = null;
      }
    };
  }, []);

  return {
    voiceActive,
    muted,
    deafened,
    proximityMode,
    micError,
    speakingIds,
    connectedPeers,
    dismissMicError: () => setMicError(null),
    joinVoice,
    leaveVoice,
    toggleMute,
    toggleDeafen,
    toggleProximityMode,
  };
}
