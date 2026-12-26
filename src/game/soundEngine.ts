class SoundEngine {
  private ctx: AudioContext | null = null;
  private reverbNode: ConvolverNode | null = null;
  private muted = false;
  private lastCodeBlueAt = 0;

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private ensureReverb(ctx: AudioContext): ConvolverNode {
    if (this.reverbNode) return this.reverbNode;
    // Synthesize a spacious hospital corridor impulse response for authentic echo/reverb!
    const length = Math.floor(ctx.sampleRate * 2.2);
    const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        const decay = Math.pow(1 - i / length, 2.7);
        data[i] = (Math.random() * 2 - 1) * decay * 0.6;
      }
    }
    const convolver = ctx.createConvolver();
    convolver.buffer = impulse;
    this.reverbNode = convolver;
    return convolver;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(m: boolean) {
    this.muted = m;
    if (m && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }

  /**
   * Hospital PA Overhead Announcement:
   * Plays an echoing 3-tone Code Blue intercom chime through corridor reverb + delay echo,
   * followed by a calm female voice announcing "CODE BLUE, ROOM [roomNumber]" with echo cadence.
   */
  public playCodeBlueAnnouncement(roomNumber: string, force = false) {
    if (this.muted || typeof window === 'undefined') return;
    const nowMs = Date.now();
    if (!force && nowMs - this.lastCodeBlueAt < 9500) return;
    this.lastCodeBlueAt = nowMs;

    const ctx = this.ensureContext();
    if (ctx) {
      const now = ctx.currentTime;
      const reverb = this.ensureReverb(ctx);
      const reverbGain = ctx.createGain();
      reverbGain.gain.value = 0.52;

      const delay = ctx.createDelay(1.0);
      delay.delayTime.value = 0.34;
      const delayFeedback = ctx.createGain();
      delayFeedback.gain.value = 0.38;
      const delayOut = ctx.createGain();
      delayOut.gain.value = 0.42;

      // Connect echo feedback loop
      delay.connect(delayFeedback);
      delayFeedback.connect(delay);
      delay.connect(delayOut);
      delayOut.connect(ctx.destination);
      reverb.connect(reverbGain);
      reverbGain.connect(ctx.destination);

      // Authentic 3-tone urgent Code Blue overhead chime (C6 - G5 - E5)
      const notes = [1046.5, 783.99, 659.25];
      notes.forEach((freq, i) => {
        const t = now + i * 0.22;
        const osc = ctx.createOscillator();
        const overtone = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t);
        overtone.type = 'triangle';
        overtone.frequency.setValueAtTime(freq * 2, t);
        const og = ctx.createGain();
        og.gain.value = 0.018;

        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.095, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0008, t + 0.9);

        osc.connect(g);
        overtone.connect(og);
        og.connect(g);
        g.connect(ctx.destination);
        g.connect(reverb);
        g.connect(delay);

        osc.start(t);
        overtone.start(t);
        osc.stop(t + 0.95);
        overtone.stop(t + 0.95);
      });

      // Subtle muffled overhead echo bed clicks under speech
      const tailTone = ctx.createOscillator();
      const tailGain = ctx.createGain();
      tailTone.type = 'sine';
      tailTone.frequency.setValueAtTime(880, now + 0.72);
      tailGain.gain.setValueAtTime(0.001, now + 0.72);
      tailGain.gain.linearRampToValueAtTime(0.032, now + 0.76);
      tailGain.gain.exponentialRampToValueAtTime(0.0005, now + 2.4);
      tailTone.connect(tailGain);
      tailGain.connect(reverb);
      tailTone.start(now + 0.72);
      tailTone.stop(now + 2.45);
    }

    // Spoken Female Voice with PA Echo Repeat
    if ('speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        const voices = window.speechSynthesis.getVoices();
        const femaleKeywords = [
          'google uk english female',
          'samantha',
          'victoria',
          'karen',
          'moira',
          'tessa',
          'fiona',
          'zira',
          'aria',
          'jenny',
          'ava',
          'serena',
          'allison',
          'susan',
          'female',
          'alice',
          'federica',
          'elsa',
        ];

        const preferredVoice =
          voices.find((v) =>
            v.lang.toLowerCase().startsWith('en') &&
            femaleKeywords.some((k) => v.name.toLowerCase().includes(k))
          ) ||
          voices.find((v) => femaleKeywords.some((k) => v.name.toLowerCase().includes(k))) ||
          voices.find((v) => v.lang.toLowerCase().startsWith('en')) ||
          voices[0];

        const speakPhrase = (text: string, vol: number, rate: number, pitch: number) => {
          const u = new SpeechSynthesisUtterance(text);
          if (preferredVoice) u.voice = preferredVoice;
          u.lang = preferredVoice?.lang || 'en-US';
          u.volume = vol;
          u.rate = rate;
          u.pitch = pitch;
          window.speechSynthesis.speak(u);
        };

        // Delay slightly so the overhead chime plays first
        window.setTimeout(() => {
          if (this.muted) return;
          const phrase = `Code Blue, Room ${roomNumber}.`;
          // Primary crisp PA voice
          speakPhrase(phrase, 1.0, 0.88, 1.1);
          // Echoed softer repeat down the hospital corridor!
          speakPhrase(`Code Blue... Room ${roomNumber}...`, 0.42, 0.84, 1.06);
          speakPhrase(`Room ${roomNumber}...`, 0.18, 0.82, 1.03);
        }, 620);
      } catch {
        // graceful fallback if speechSynthesis is blocked
      }
    }
  }

  public playHeartBeep(spo2 = 98) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const freq = Math.max(420, Math.min(920, 420 + (spo2 - 70) * 16));
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.11);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  public playCriticalAlarm() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [880, 660].forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      const t = now + idx * 0.14;
      osc.frequency.setValueAtTime(f, t);
      gain.gain.setValueAtTime(0.032, t);
      gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.11);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.12);
    });
  }

  public playFlatlineTone() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(465, now);
    gain.gain.setValueAtTime(0.035, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.48);
  }

  public playDefibCharge() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(280, now);
    osc.frequency.exponentialRampToValueAtTime(2150, now + 1.15);
    gain.gain.setValueAtTime(0.04, now);
    gain.gain.setValueAtTime(0.055, now + 1.0);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.25);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 1.28);
  }

  public playDefibShock() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.24);
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.3);
  }

  public playCprClick() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(135, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.08);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  public playChimeSuccess() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [523.25, 659.25, 783.99].forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      const t = now + idx * 0.08;
      osc.frequency.setValueAtTime(f, t);
      gain.gain.setValueAtTime(0.06, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.38);
    });
  }

  public playPickup() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(480, now);
    osc.frequency.exponentialRampToValueAtTime(720, now + 0.07);
    gain.gain.setValueAtTime(0.05, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  public playInjectSound() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Crisp medical snap + soft fluid whoosh
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(920, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.08);
    g.gain.setValueAtTime(0.06, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  public playFootstep() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    const base = 78 + Math.random() * 18;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.055);
    gain.gain.setValueAtTime(0.022, now);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.065);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  /**
   * Proximity-attenuated ambient ECG monitor tone based on live cardiac rhythm:
   * - ASYSTOLE: continuous flatline beep
   * - VF / PVT: urgent IEC 60601-1-8 high-priority triple pulse alarm
   * - PEA / BRADY / SVT / STEMI: medium-priority double-beep warning
   * - SINUS: crisp SpO2-pitched pulse oximeter blip
   */
  public playRhythmMonitorPulse(
    rhythm: 'SINUS' | 'VF' | 'PVT' | 'ASYSTOLE' | 'PEA' | 'BRADY' | 'SVT' | 'STEMI',
    spo2: number,
    volumeScale = 1
  ) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const vol = Math.max(0.05, Math.min(1, volumeScale));
    const now = ctx.currentTime;

    if (rhythm === 'ASYSTOLE') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(465, now);
      gain.gain.setValueAtTime(0.032 * vol, now);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.65);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.68);
    } else if (rhythm === 'VF' || rhythm === 'PVT') {
      // High-priority IEC hospital monitor triple beep!
      [960, 880, 960].forEach((f, idx) => {
        const t = now + idx * 0.13;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(f, t);
        gain.gain.setValueAtTime(0.042 * vol, t);
        gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.095);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.105);
      });
    } else if (rhythm === 'PEA' || rhythm === 'BRADY' || rhythm === 'SVT' || rhythm === 'STEMI') {
      // Medium-priority double-beep monitor warning
      [660, 520].forEach((f, idx) => {
        const t = now + idx * 0.18;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, t);
        gain.gain.setValueAtTime(0.034 * vol, t);
        gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.12);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.13);
      });
    } else {
      // SINUS: calm SpO2-modulated hospital pulse oximeter blip
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const freq = Math.max(460, Math.min(920, 460 + (spo2 - 70) * 14));
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.028 * vol, now);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.095);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.105);
    }
  }
}

export const soundEngine = new SoundEngine();
