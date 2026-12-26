import { useEffect, useRef, useState } from 'react';
import {
  Headphones,
  HeadphoneOff,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Radio,
  Send,
  X,
} from 'lucide-react';
import { SCRUB_COLORS } from '../shared/hospitalData';
import type { ChatMessage, Player } from '../shared/types';

interface ChatVoicePanelProps {
  messages: ChatMessage[];
  players: Record<string, Player>;
  localPlayerId: string;
  isOpen: boolean;
  focusNonce: number;
  voiceActive: boolean;
  muted: boolean;
  deafened: boolean;
  proximityMode: boolean;
  micError: string | null;
  speakingIds: Record<string, boolean>;
  onDismissMicError: () => void;
  onClose: () => void;
  onSendMessage: (text: string) => void;
  onInputFocusChange: (focused: boolean) => void;
  onJoinVoice: () => void;
  onLeaveVoice: () => void;
  onToggleMute: () => void;
  onToggleDeafen: () => void;
  onToggleProximity: () => void;
  onViewPlayerProfile?: (accountUid: string) => void;
}

function formatClock(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
}

export function ChatVoicePanel({
  messages,
  players,
  localPlayerId,
  isOpen,
  focusNonce,
  voiceActive,
  muted,
  deafened,
  proximityMode,
  micError,
  speakingIds,
  onDismissMicError,
  onClose,
  onSendMessage,
  onInputFocusChange,
  onJoinVoice,
  onLeaveVoice,
  onToggleMute,
  onToggleDeafen,
  onToggleProximity,
  onViewPlayerProfile,
}: ChatVoicePanelProps) {
  const [draft, setDraft] = useState('');
  const listEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, isOpen]);

  useEffect(() => {
    if (isOpen && focusNonce > 0) {
      window.setTimeout(() => {
        inputRef.current?.focus();
      }, 20);
    }
  }, [isOpen, focusNonce]);

  if (!isOpen) return null;

  const voiceParticipants = Object.values(players).filter((p) => p.voiceEnabled || (p.id === localPlayerId && voiceActive));

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = draft.trim();
    if (!cleaned) return;
    onSendMessage(cleaned);
    setDraft('');
  };

  return (
    <aside className="liquid-glass-dark fixed top-16 left-3 sm:left-4 z-30 w-[min(340px,calc(100vw-1.5rem))] max-h-[calc(100vh-11rem)] rounded-2xl border border-white/20 flex flex-col overflow-hidden shadow-2xl">
      {/* Header + Close */}
      <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-white/10">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs font-extrabold text-white tracking-wide">
            Chat &amp; Voice Reparto
          </span>
          {voiceActive && (
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
          )}
        </div>
        <button
          onClick={onClose}
          className="p-1 rounded-lg text-white/60 hover:text-white hover:bg-white/10 cursor-pointer"
          title="Chiudi chat (Esc)"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Integrated Voice Chat Control Bar */}
      <div className="px-3.5 py-2.5 border-b border-white/10 bg-white/[0.03] space-y-2">
        <div className="flex items-center gap-1.5">
          {!voiceActive ? (
            <button
              onClick={onJoinVoice}
              className="flex-1 py-1.5 px-2.5 rounded-xl bg-emerald-500/80 hover:bg-emerald-400 text-slate-950 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition"
            >
              <Phone className="w-3.5 h-3.5" />
              <span>Entra in Voice Chat</span>
            </button>
          ) : (
            <>
              <button
                onClick={onToggleMute}
                className={`flex-1 py-1.5 px-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition border ${
                  muted
                    ? 'bg-red-500/25 border-red-400/50 text-red-100 hover:bg-red-500/35'
                    : 'bg-emerald-500/25 border-emerald-400/50 text-emerald-100 hover:bg-emerald-500/35'
                }`}
                title="Attiva/silenzia microfono (N)"
              >
                {muted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                <span>{muted ? 'Muto' : 'Mic ON'}</span>
              </button>
              <button
                onClick={onToggleDeafen}
                className={`p-1.5 rounded-xl border cursor-pointer transition ${
                  deafened
                    ? 'bg-amber-500/25 border-amber-400/50 text-amber-100'
                    : 'bg-white/10 border-white/15 text-white/80 hover:text-white'
                }`}
                title={deafened ? 'Riattiva audio colleghi' : 'Disattiva audio colleghi'}
              >
                {deafened ? <HeadphoneOff className="w-3.5 h-3.5" /> : <Headphones className="w-3.5 h-3.5" />}
              </button>
              <button
                onClick={onToggleProximity}
                className={`px-2 py-1.5 rounded-xl border text-[10px] font-bold flex items-center gap-1 cursor-pointer transition ${
                  proximityMode
                    ? 'bg-sky-500/25 border-sky-300/45 text-sky-100'
                    : 'bg-white/10 border-white/15 text-white/80 hover:text-white'
                }`}
                title={
                  proximityMode
                    ? 'Prossimità: volume cala con la distanza'
                    : 'Radio: senti tutto il reparto'
                }
              >
                <Radio className="w-3 h-3" />
                <span>{proximityMode ? 'Vicini' : 'Radio'}</span>
              </button>
              <button
                onClick={onLeaveVoice}
                className="p-1.5 rounded-xl bg-red-500/25 hover:bg-red-500/40 border border-red-400/40 text-red-100 cursor-pointer transition"
                title="Esci dalla voice chat"
              >
                <PhoneOff className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>

        {micError && (
          <div className="rounded-lg bg-red-950/75 border border-red-500/45 px-2.5 py-1.5 text-[11px] text-red-100 flex items-center justify-between gap-2">
            <span>{micError}</span>
            <button onClick={onDismissMicError} className="text-red-200 hover:text-white cursor-pointer">
              <X className="w-3 h-3" />
            </button>
          </div>
        )}

        {voiceParticipants.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {voiceParticipants.map((p) => {
              const isSpeaking = Boolean(speakingIds[p.id]);
              const isMuted = p.id === localPlayerId ? muted : Boolean(p.voiceMuted);
              return (
                <div
                  key={p.id}
                  className={`px-2 py-0.5 rounded-lg text-[10.5px] font-semibold flex items-center gap-1.5 border transition ${
                    isSpeaking && !isMuted
                      ? 'bg-emerald-500/25 border-emerald-400/70 text-emerald-100 shadow-[0_0_10px_rgba(16,185,129,0.35)]'
                      : 'bg-white/8 border-white/12 text-white/80'
                  }`}
                >
                  {isMuted ? (
                    <MicOff className="w-2.5 h-2.5 text-red-300" />
                  ) : (
                    <span
                      className={`w-2 h-2 rounded-full ${
                        isSpeaking ? 'bg-emerald-300 animate-pulse' : 'bg-slate-400'
                      }`}
                    />
                  )}
                  <span className="truncate max-w-[95px]">
                    {p.name}
                    {p.id === localPlayerId ? ' (Tu)' : ''}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Scrollable Text Chat History */}
      <div className="flex-1 overflow-y-auto clinical-scroll px-3 py-2.5 space-y-2 min-h-[140px] max-h-[260px]">
        {messages.length === 0 ? (
          <p className="text-xs text-white/45 text-center py-6">
            Nessun messaggio ancora. Premi T per scrivere ai colleghi.
          </p>
        ) : (
          messages.map((m) => {
            const mine = m.playerId === localPlayerId;
            return (
              <div
                key={m.id}
                className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}
              >
                <div className="flex items-center gap-1.5 mb-0.5 px-1">
                  <span
                    className="w-2 h-2 rounded-sm shrink-0"
                    style={{ backgroundColor: SCRUB_COLORS[m.scrubColor].hex }}
                  />
                  {m.accountUid && onViewPlayerProfile ? (
                    <button
                      type="button"
                      onClick={() => onViewPlayerProfile(m.accountUid!)}
                      className="text-[10px] font-bold text-teal-200 hover:text-white underline-offset-2 hover:underline truncate max-w-[140px] cursor-pointer"
                      title="Vedi profilo e badge"
                    >
                      {m.playerName}
                      {mine ? ' (Tu)' : ''}
                    </button>
                  ) : (
                    <span className="text-[10px] font-bold text-white/75 truncate max-w-[140px]">
                      {m.playerName}
                      {mine ? ' (Tu)' : ''}
                    </span>
                  )}
                  <span className="text-[9.5px] text-white/35 font-mono-tabular">
                    {formatClock(m.timestamp)}
                  </span>
                </div>
                <div
                  className={`max-w-[90%] rounded-xl px-2.5 py-1.5 text-xs leading-snug break-words border ${
                    mine
                      ? 'bg-teal-500/25 border-teal-300/35 text-teal-50'
                      : 'bg-white/10 border-white/12 text-slate-100'
                  }`}
                >
                  {m.text}
                </div>
              </div>
            );
          })
        )}
        <div ref={listEndRef} />
      </div>

      {/* Message Input */}
      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-1.5 p-2.5 border-t border-white/10 bg-black/20"
      >
        <input
          ref={inputRef}
          type="text"
          value={draft}
          maxLength={280}
          onChange={(e) => setDraft(e.target.value)}
          onFocus={() => onInputFocusChange(true)}
          onBlur={() => onInputFocusChange(false)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Escape') {
              inputRef.current?.blur();
              onClose();
            }
          }}
          placeholder="Scrivi in reparto..."
          className="flex-1 min-w-0 rounded-xl bg-white/10 border border-white/15 px-3 py-1.5 text-xs text-white placeholder-white/40 focus:outline-none focus:border-teal-300/60"
        />
        <button
          type="submit"
          disabled={!draft.trim()}
          className="p-2 rounded-xl bg-teal-500/85 hover:bg-teal-400 text-slate-950 transition cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed shrink-0"
          title="Invia messaggio"
        >
          <Send className="w-3.5 h-3.5" />
        </button>
      </form>
    </aside>
  );
}
