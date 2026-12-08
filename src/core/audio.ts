import { bus } from '@/core/EventBus';
import type { SfxName } from '@/types';

/**
 * Procedural chiptune audio: every sound is synthesised with WebAudio
 * oscillators and filtered noise. There are no audio files to load, license
 * or lose.
 *
 * Gameplay never calls this module directly. It emits `bus.emit('sfx', ...)`
 * and the synth listens, so the game is identical (just silent) when audio is
 * unavailable, blocked, or muted.
 *
 * Browsers only allow audio after a user gesture, so the AudioContext is
 * created on the first key press or tap. Nothing touches `window` at import
 * time, which keeps unit tests in Node happy.
 */

const MUTE_KEY = 'decodify.muted.v1';
const MASTER_VOLUME = 0.55;
const MUSIC_VOLUME = 0.16;

type Wave = OscillatorType;

interface ToneOptions {
  wave: Wave;
  from: number;
  to?: number;
  dur: number;
  vol: number;
  /** Seconds from now. */
  delay?: number;
  dest?: AudioNode;
  /** Absolute AudioContext time; overrides delay. */
  when?: number;
}

/* ---------------------------------------------------------------- music */

// A minor loop, 8th notes, 4 bars: Am - F - C - G. 0 = rest.
const BPM = 112;
const STEP = 60 / BPM / 2;
const BASS = [
  110, 0, 110, 165, 110, 0, 220, 165, // Am
  87.3, 0, 87.3, 131, 87.3, 0, 175, 131, // F
  131, 0, 131, 196, 131, 0, 262, 196, // C
  98, 0, 98, 147, 98, 0, 196, 147, // G
];
const LEAD = [
  440, 523, 659, 523, 440, 523, 659, 784, //
  349, 440, 523, 440, 349, 440, 523, 698, //
  392, 523, 659, 523, 392, 523, 659, 784, //
  392, 494, 587, 494, 392, 494, 587, 740,
];

class Synth {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private muted = false;
  /** 0..1 multiplier on the master volume (Pause menu). */
  private volume = loadVolume();
  private initialised = false;
  private musicTimer: ReturnType<typeof setInterval> | null = null;
  private nextNoteTime = 0;
  private step = 0;
  private lastPlayed = new Map<SfxName, number>();

  /** Hook up gesture unlock and the bus. Safe to call more than once. */
  init(): void {
    if (this.initialised || typeof window === 'undefined') return;
    this.initialised = true;
    this.muted = loadMuted();

    window.addEventListener('keydown', this.unlock, true);
    window.addEventListener('pointerdown', this.unlock, true);

    bus.on('sfx', ({ name }) => this.play(name));
  }

  get isMuted(): boolean {
    return this.muted;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    saveMuted(this.muted);
    this.applyVolume();
    return this.muted;
  }

  play(name: SfxName): void {
    const ctx = this.ctx;
    if (!ctx || this.muted || ctx.state !== 'running') return;

    // Ignore exact repeats within a few ms (overlap callbacks can fire twice).
    const now = ctx.currentTime;
    if (now - (this.lastPlayed.get(name) ?? -1) < 0.03) return;
    this.lastPlayed.set(name, now);

    try {
      SFX[name]?.(this);
    } catch {
      // A broken sound must never break the game.
    }
  }

  /* -------------------------------------------------------- primitives */

  tone(o: ToneOptions): void {
    const ctx = this.ctx;
    const dest = o.dest ?? this.sfxBus;
    if (!ctx || !dest) return;
    const t = o.when ?? ctx.currentTime + (o.delay ?? 0);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = o.wave;
    osc.frequency.setValueAtTime(o.from, t);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.to), t + o.dur);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(o.vol, t + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    osc.connect(gain).connect(dest);
    osc.start(t);
    osc.stop(t + o.dur + 0.03);
  }

  noiseBurst(dur: number, vol: number, filterFrom: number, filterTo = filterFrom, delay = 0): void {
    const ctx = this.ctx;
    if (!ctx || !this.sfxBus || !this.noise) return;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 0.8;
    filter.frequency.setValueAtTime(filterFrom, t);
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, filterTo), t + dur);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter).connect(gain).connect(this.sfxBus);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  arpeggio(wave: Wave, notes: number[], gap: number, dur: number, vol: number): void {
    notes.forEach((freq, i) => this.tone({ wave, from: freq, dur, vol, delay: i * gap }));
  }

  /* ------------------------------------------------------------ setup */

  private unlock = (): void => {
    try {
      if (!this.ctx) this.createContext();
      if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume();
      if (this.ctx && !this.musicTimer) this.startMusic();
    } catch {
      // No WebAudio: stay silent.
    }
  };

  private createContext(): void {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor();
    this.ctx = ctx;

    this.master = ctx.createGain();
    this.master.connect(ctx.destination);
    this.sfxBus = ctx.createGain();
    this.sfxBus.connect(this.master);
    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = MUSIC_VOLUME;
    this.musicBus.connect(this.master);
    this.applyVolume();

    const length = Math.floor(ctx.sampleRate * 0.5);
    this.noise = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
  }

  private applyVolume(): void {
    if (this.master) this.master.gain.value = this.muted ? 0 : MASTER_VOLUME * this.volume;
  }

  /** Set the master volume, 0..1 (persisted by Settings). */
  setVolume(value: number): void {
    this.volume = Math.min(1, Math.max(0, value));
    this.applyVolume();
  }

  /**
   * Look-ahead scheduler: every 50 ms, queue any notes due in the next
   * 150 ms. Timing comes from the AudioContext clock, so the loop stays tight
   * even when the frame rate wobbles.
   */
  private startMusic(): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicBus) return;
    this.nextNoteTime = ctx.currentTime + 0.1;
    this.musicTimer = setInterval(() => {
      const c = this.ctx;
      if (!c || !this.musicBus) return;
      // After a background-tab pause, skip ahead instead of bursting notes.
      if (this.nextNoteTime < c.currentTime) this.nextNoteTime = c.currentTime + 0.05;
      while (this.nextNoteTime < c.currentTime + 0.15) {
        this.scheduleStep(this.step, this.nextNoteTime);
        this.nextNoteTime += STEP;
        this.step = (this.step + 1) % BASS.length;
      }
    }, 50);
  }

  private scheduleStep(step: number, when: number): void {
    const dest = this.musicBus ?? undefined;
    const bass = BASS[step];
    if (bass) this.tone({ wave: 'triangle', from: bass, dur: STEP * 0.9, vol: 0.5, when, dest });
    const lead = LEAD[step];
    if (lead && step % 2 === 0) {
      this.tone({ wave: 'square', from: lead, dur: STEP * 0.6, vol: 0.12, when, dest });
    }
    // Hi-hat tick on the off-beats.
    if (step % 2 === 1 && this.ctx && this.noise && dest) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noise;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 7000;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.18, when);
      g.gain.exponentialRampToValueAtTime(0.0001, when + 0.04);
      src.connect(hp).connect(g).connect(dest);
      src.start(when);
      src.stop(when + 0.05);
    }
  }
}

/** Every sound effect, as a tiny recipe. */
const SFX: Record<SfxName, (s: Synth) => void> = {
  jump: (s) => s.tone({ wave: 'square', from: 280, to: 620, dur: 0.12, vol: 0.14 }),
  land: (s) => {
    s.tone({ wave: 'triangle', from: 150, to: 60, dur: 0.08, vol: 0.22 });
    s.noiseBurst(0.05, 0.12, 900, 300);
  },
  dash: (s) => {
    s.noiseBurst(0.2, 0.35, 4000, 500);
    s.tone({ wave: 'sawtooth', from: 900, to: 180, dur: 0.16, vol: 0.08 });
  },
  rewind: (s) => {
    s.tone({ wave: 'sine', from: 1200, to: 180, dur: 0.32, vol: 0.22 });
    s.tone({ wave: 'square', from: 300, to: 1500, dur: 0.22, vol: 0.05, delay: 0.08 });
    s.noiseBurst(0.3, 0.1, 6000, 800);
  },
  coin: (s) => {
    s.tone({ wave: 'square', from: 988, dur: 0.06, vol: 0.1 });
    s.tone({ wave: 'square', from: 1319, dur: 0.14, vol: 0.1, delay: 0.06 });
  },
  stomp: (s) => {
    s.tone({ wave: 'square', from: 240, to: 70, dur: 0.13, vol: 0.18 });
    s.noiseBurst(0.08, 0.2, 1500, 400);
  },
  hurt: (s) => {
    s.tone({ wave: 'sawtooth', from: 420, to: 110, dur: 0.26, vol: 0.16 });
    s.noiseBurst(0.12, 0.12, 2500, 600);
  },
  death: (s) => {
    s.tone({ wave: 'sawtooth', from: 520, to: 50, dur: 0.6, vol: 0.18 });
    s.tone({ wave: 'square', from: 260, to: 40, dur: 0.6, vol: 0.06, delay: 0.05 });
    s.noiseBurst(0.4, 0.12, 3000, 200);
  },
  checkpoint: (s) => s.arpeggio('triangle', [523, 659, 784, 1047], 0.07, 0.14, 0.2),
  terminal: (s) => {
    s.tone({ wave: 'square', from: 1200, dur: 0.035, vol: 0.06 });
    s.tone({ wave: 'square', from: 1600, dur: 0.035, vol: 0.06, delay: 0.055 });
  },
  spring: (s) => s.tone({ wave: 'sine', from: 180, to: 950, dur: 0.22, vol: 0.2 }),
  complete: (s) => s.arpeggio('square', [523, 659, 784, 1047, 1319, 1568], 0.08, 0.2, 0.1),
  denied: (s) => {
    s.tone({ wave: 'square', from: 170, dur: 0.06, vol: 0.08 });
    s.tone({ wave: 'square', from: 120, dur: 0.09, vol: 0.08, delay: 0.07 });
  },
};

function loadMuted(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

function saveMuted(muted: boolean): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
  } catch {
    // ignore
  }
}

export const synth = new Synth();

/** Read the saved volume without importing Settings (keeps this module standalone). */
function loadVolume(): number {
  try {
    if (typeof localStorage === 'undefined') return 0.8;
    const raw = JSON.parse(localStorage.getItem('decodify.settings.v1') ?? '{}') as { volume?: unknown };
    return typeof raw.volume === 'number' && Number.isFinite(raw.volume) ? Math.min(1, Math.max(0, raw.volume)) : 0.8;
  } catch {
    return 0.8;
  }
}
