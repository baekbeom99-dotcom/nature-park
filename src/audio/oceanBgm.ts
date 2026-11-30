/**
 * Procedural Mysterious Underwater BGM Engine (Web Audio API)
 *
 * Generates a lush, calming D-Lydian underwater soundscape:
 * 1. Deep evolving warm underwater pad (detuned sine + triangle through breathing low-pass filter)
 * 2. Sparse bioluminescent harp / crystal bell notes through watery stereo feedback delay
 * 3. Subtle deep-sea current noise & distant gentle bubble bloops
 */

const D_LYDIAN_CHORDS: number[][] = [
  // Dmaj9: D3, A3, C#4, E4, F#4
  [146.83, 220.0, 277.18, 329.63, 369.99],
  // Bm9: B2, F#3, A3, C#4, D4
  [123.47, 185.0, 220.0, 277.18, 293.66],
  // Gmaj7#11: G2, D3, F#3, B3, C#4
  [98.0, 146.83, 185.0, 246.94, 277.18],
  // A6/9: A2, E3, F#3, B3, C#4
  [110.0, 164.81, 185.0, 246.94, 277.18],
];

// Upper D-Lydian shimmering harp notes
const HARP_SCALE_HZ = [
  587.33, // D5
  659.25, // E5
  739.99, // F#5
  830.61, // G#5 (Lydian #4 shimmer)
  880.0, // A5
  987.77, // B5
  1108.73, // C#6
  1174.66, // D6
];

const MASTER_VOLUME = 0.24;

type AudioCtxCtor = typeof AudioContext;

function getAudioContextCtor(): AudioCtxCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    AudioContext?: AudioCtxCtor;
    webkitAudioContext?: AudioCtxCtor;
  };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

class OceanBgmEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private padBus: GainNode | null = null;
  private delayInput: GainNode | null = null;
  private chordTimer: ReturnType<typeof setInterval> | null = null;
  private harpTimer: ReturnType<typeof setTimeout> | null = null;
  private bubbleTimer: ReturnType<typeof setTimeout> | null = null;
  private chordIndex = 0;
  private lastNoteIdx = 2;
  private enabled = true;
  private started = false;
  private visibilityBound = false;

  private initGraph(): boolean {
    if (this.ctx) return true;
    const Ctor = getAudioContextCtor();
    if (!Ctor) return false;

    try {
      const ctx = new Ctor();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = 0.0001;
      master.connect(ctx.destination);
      this.masterGain = master;

      // Warm underwater low-pass filter with slow breathing LFO
      const padFilter = ctx.createBiquadFilter();
      padFilter.type = 'lowpass';
      padFilter.frequency.value = 460;
      padFilter.Q.value = 1.1;

      const filterLfo = ctx.createOscillator();
      filterLfo.type = 'sine';
      filterLfo.frequency.value = 0.075;
      const filterLfoGain = ctx.createGain();
      filterLfoGain.gain.value = 180;
      filterLfo.connect(filterLfoGain);
      filterLfoGain.connect(padFilter.frequency);
      filterLfo.start();

      const padBus = ctx.createGain();
      padBus.gain.value = 0.52;
      padBus.connect(padFilter);
      padFilter.connect(master);
      this.padBus = padBus;

      // Watery feedback delay for bioluminescent harp & bubble chimes
      const delayInput = ctx.createGain();
      delayInput.gain.value = 1.0;

      const delayL = ctx.createDelay(1.2);
      delayL.delayTime.value = 0.39;
      const delayR = ctx.createDelay(1.2);
      delayR.delayTime.value = 0.58;

      const echoFilter = ctx.createBiquadFilter();
      echoFilter.type = 'lowpass';
      echoFilter.frequency.value = 1450;

      const feedback = ctx.createGain();
      feedback.gain.value = 0.44;

      const wetGain = ctx.createGain();
      wetGain.gain.value = 0.48;

      delayInput.connect(master);
      delayInput.connect(delayL);
      delayL.connect(echoFilter);
      echoFilter.connect(delayR);
      delayR.connect(feedback);
      feedback.connect(delayL);
      echoFilter.connect(wetGain);
      delayR.connect(wetGain);
      wetGain.connect(master);
      this.delayInput = delayInput;

      // Deep ocean current (ultra-soft filtered brown noise)
      this.startOceanCurrent(ctx, master);

      if (!this.visibilityBound && typeof document !== 'undefined') {
        this.visibilityBound = true;
        document.addEventListener('visibilitychange', () => {
          if (!this.ctx) return;
          if (document.hidden) {
            void this.ctx.suspend().catch(() => {});
          } else if (this.enabled && this.started) {
            void this.ctx.resume().catch(() => {});
          }
        });
      }

      return true;
    } catch {
      return false;
    }
  }

  private startOceanCurrent(ctx: AudioContext, dest: GainNode): void {
    const sampleRate = ctx.sampleRate || 44100;
    const len = sampleRate * 4;
    const buffer = ctx.createBuffer(1, len, sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 2.4;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 175;
    bp.Q.value = 1.4;

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.05;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 55;
    lfo.connect(lfoGain);
    lfoGain.connect(bp.frequency);
    lfo.start();

    const noiseGain = ctx.createGain();
    noiseGain.gain.value = 0.045;

    noise.connect(bp);
    bp.connect(noiseGain);
    noiseGain.connect(dest);
    noise.start();
  }

  private playPadChord(): void {
    const ctx = this.ctx;
    const padBus = this.padBus;
    if (!ctx || !padBus || !this.enabled || ctx.state !== 'running') return;

    const chord = D_LYDIAN_CHORDS[this.chordIndex % D_LYDIAN_CHORDS.length];
    this.chordIndex = (this.chordIndex + 1) % D_LYDIAN_CHORDS.length;

    const now = ctx.currentTime;
    const duration = 9.6;

    chord.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx === 0 ? 'sine' : idx % 2 === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now);
      osc.detune.setValueAtTime((idx - 2) * 3.5, now);

      const env = ctx.createGain();
      const peak = idx === 0 ? 0.24 : 0.12;
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(peak, now + 2.8);
      env.gain.setValueAtTime(peak * 0.92, now + duration - 3.0);
      env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      osc.connect(env);
      env.connect(padBus);
      osc.start(now);
      osc.stop(now + duration + 0.1);
    });
  }

  private scheduleNextHarp(): void {
    if (this.harpTimer) clearTimeout(this.harpTimer);
    if (!this.started) return;

    const waitMs = 1900 + Math.random() * 2200;
    this.harpTimer = setTimeout(() => {
      this.playHarpNote();
      this.scheduleNextHarp();
    }, waitMs);
  }

  private playHarpNote(): void {
    const ctx = this.ctx;
    const delayInput = this.delayInput;
    if (!ctx || !delayInput || !this.enabled || ctx.state !== 'running') return;

    // Stepwise or gentle leap in D Lydian so the melody feels organic & mysterious
    const step = [-2, -1, 1, 2, 3][Math.floor(Math.random() * 5)];
    this.lastNoteIdx = Math.max(0, Math.min(HARP_SCALE_HZ.length - 1, this.lastNoteIdx + step));
    const freq = HARP_SCALE_HZ[this.lastNoteIdx];

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);

    // Subtle crystalline overtone (octave shimmer)
    const overtone = ctx.createOscillator();
    overtone.type = 'sine';
    overtone.frequency.setValueAtTime(freq * 2, now);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.085, now + 0.045);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 3.1);

    const overEnv = ctx.createGain();
    overEnv.gain.setValueAtTime(0.0001, now);
    overEnv.gain.linearRampToValueAtTime(0.018, now + 0.03);
    overEnv.gain.exponentialRampToValueAtTime(0.0001, now + 1.4);

    osc.connect(env);
    overtone.connect(overEnv);
    env.connect(delayInput);
    overEnv.connect(delayInput);

    osc.start(now);
    overtone.start(now);
    osc.stop(now + 3.2);
    overtone.stop(now + 1.5);
  }

  private scheduleNextBubble(): void {
    if (this.bubbleTimer) clearTimeout(this.bubbleTimer);
    if (!this.started) return;

    const waitMs = 4200 + Math.random() * 5500;
    this.bubbleTimer = setTimeout(() => {
      this.playBubbleBloop();
      this.scheduleNextBubble();
    }, waitMs);
  }

  private playBubbleBloop(): void {
    const ctx = this.ctx;
    const delayInput = this.delayInput;
    if (!ctx || !delayInput || !this.enabled || ctx.state !== 'running') return;

    const now = ctx.currentTime;
    const base = 360 + Math.random() * 240;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.9, now + 0.13);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.03, now + 0.025);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);

    osc.connect(env);
    env.connect(delayInput);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  private startLoops(): void {
    if (this.started) return;
    this.started = true;
    this.playPadChord();
    if (this.chordTimer) clearInterval(this.chordTimer);
    this.chordTimer = setInterval(() => this.playPadChord(), 8000);
    this.scheduleNextHarp();
    this.scheduleNextBubble();
  }

  unlockAndStart(): void {
    if (!this.enabled) return;
    if (!this.initGraph() || !this.ctx || !this.masterGain) return;

    const ctx = this.ctx;
    const master = this.masterGain;
    void ctx
      .resume()
      .then(() => {
        if (!this.enabled) return;
        const now = ctx.currentTime;
        master.gain.cancelScheduledValues(now);
        master.gain.setValueAtTime(Math.max(0.0001, master.gain.value), now);
        master.gain.linearRampToValueAtTime(MASTER_VOLUME, now + 1.6);
        this.startLoops();
      })
      .catch(() => {});
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!this.ctx || !this.masterGain) {
      if (enabled) this.unlockAndStart();
      return;
    }

    const ctx = this.ctx;
    const master = this.masterGain;
    const now = ctx.currentTime;

    if (enabled) {
      void ctx
        .resume()
        .then(() => {
          if (!this.enabled) return;
          const t = ctx.currentTime;
          master.gain.cancelScheduledValues(t);
          master.gain.setValueAtTime(Math.max(0.0001, master.gain.value), t);
          master.gain.linearRampToValueAtTime(MASTER_VOLUME, t + 0.55);
          if (!this.started) {
            this.startLoops();
          } else {
            this.playPadChord();
          }
        })
        .catch(() => {});
    } else {
      master.gain.cancelScheduledValues(now);
      master.gain.setValueAtTime(Math.max(0.0001, master.gain.value), now);
      master.gain.linearRampToValueAtTime(0.0001, now + 0.35);
      setTimeout(() => {
        if (!this.enabled && this.ctx && this.ctx.state === 'running') {
          void this.ctx.suspend().catch(() => {});
        }
      }, 380);
    }
  }
}

export const oceanBgm = new OceanBgmEngine();
