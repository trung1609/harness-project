export type AmbientSoundMode = 'off' | 'white_noise' | 'light_rain';

export interface AmbientAudioPrefs {
  mode: AmbientSoundMode;
  volume: number;
  playDuringBreak: boolean;
}

export const AMBIENT_PREFS_STORAGE_KEY = 'notebook_focus_audio_prefs';

export const DEFAULT_AMBIENT_PREFS: AmbientAudioPrefs = {
  mode: 'off',
  volume: 35,
  playDuringBreak: true,
};

export function clampAmbientVolume(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_AMBIENT_PREFS.volume;
  return Math.min(100, Math.max(0, Math.round(value)));
}

export function loadAmbientAudioPrefs(): AmbientAudioPrefs {
  if (typeof window === 'undefined') return { ...DEFAULT_AMBIENT_PREFS };
  try {
    const raw = window.localStorage.getItem(AMBIENT_PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_AMBIENT_PREFS };
    const parsed = JSON.parse(raw) as Partial<AmbientAudioPrefs>;
    const mode: AmbientSoundMode =
      parsed.mode === 'white_noise' || parsed.mode === 'light_rain'
        ? parsed.mode
        : 'off';
    return {
      mode,
      volume:
        typeof parsed.volume === 'number'
          ? clampAmbientVolume(parsed.volume)
          : DEFAULT_AMBIENT_PREFS.volume,
      playDuringBreak:
        typeof parsed.playDuringBreak === 'boolean'
          ? parsed.playDuringBreak
          : DEFAULT_AMBIENT_PREFS.playDuringBreak,
    };
  } catch {
    return { ...DEFAULT_AMBIENT_PREFS };
  }
}

export function saveAmbientAudioPrefs(prefs: AmbientAudioPrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      AMBIENT_PREFS_STORAGE_KEY,
      JSON.stringify({
        mode: prefs.mode,
        volume: clampAmbientVolume(prefs.volume),
        playDuringBreak: Boolean(prefs.playDuringBreak),
      }),
    );
  } catch {
    // Ignore quota/storage errors in private browsing.
  }
}

export interface AudioTimerHost {
  setInterval: (cb: () => void, ms: number) => number;
  clearInterval: (id: number) => void;
  setTimeout: (cb: () => void, ms: number) => number;
  clearTimeout: (id: number) => void;
}

const DEFAULT_TIMER_HOST: AudioTimerHost = {
  setInterval: (cb, ms) => globalThis.setInterval(cb, ms) as unknown as number,
  clearInterval: (id) => globalThis.clearInterval(id),
  setTimeout: (cb, ms) => globalThis.setTimeout(cb, ms) as unknown as number,
  clearTimeout: (id) => globalThis.clearTimeout(id),
};

function defaultCreateAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const win = window as Window & { webkitAudioContext?: typeof AudioContext };
  const Ctor = window.AudioContext ?? win.webkitAudioContext ?? null;
  return Ctor ? new Ctor() : null;
}

/**
 * Pure Web Audio API synthesizer for continuous white noise and dual-layer light rain.
 */
export class AmbientAudioEngine {
  private ctx: AudioContext | null = null;
  private ownsContext = false;
  private masterGain: GainNode | null = null;
  private activeMode: AmbientSoundMode = 'off';
  private activeVolume = 35;
  private ducked = false;
  private dropletTimer: number | null = null;
  private duckTimer: number | null = null;
  private stopFadeTimer: number | null = null;
  private cleanupGraph: (() => void) | null = null;

  constructor(
    private readonly contextFactory: () => AudioContext | null = defaultCreateAudioContext,
    private readonly timers: AudioTimerHost = DEFAULT_TIMER_HOST,
  ) {}

  get mode(): AmbientSoundMode {
    return this.activeMode;
  }

  get isPlaying(): boolean {
    return this.activeMode !== 'off' && this.masterGain !== null;
  }

  /**
   * Applies target mode and volume cleanly with fade-in/fade-out transitions.
   */
  async sync(options: {
    mode: AmbientSoundMode;
    volume: number;
    enabled: boolean;
  }): Promise<void> {
    const targetVolume = clampAmbientVolume(options.volume);
    this.activeVolume = targetVolume;

    if (!options.enabled || options.mode === 'off' || targetVolume <= 0) {
      await this.stop();
      return;
    }

    if (this.stopFadeTimer !== null) {
      this.timers.clearTimeout(this.stopFadeTimer);
      this.stopFadeTimer = null;
    }

    const ctx = this.ensureContext();
    if (!ctx) return;

    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      try {
        await ctx.resume();
      } catch {
        // Ignore browser autoplay rejection until user gesture.
      }
    }

    if (this.activeMode !== options.mode || !this.masterGain) {
      this.teardownGraph();
      this.buildGraph(ctx, options.mode);
      this.activeMode = options.mode;
    }

    this.applyGain(ctx, this.targetGainValue());
  }

  /**
   * Temporarily lowers ambient gain while Pomodoro alarm bell rings.
   */
  duck(durationMs = 3200): void {
    if (!this.ctx || !this.masterGain || this.activeMode === 'off') return;
    this.ducked = true;
    this.applyGain(this.ctx, this.targetGainValue());
    if (this.duckTimer !== null) {
      this.timers.clearTimeout(this.duckTimer);
    }
    this.duckTimer = this.timers.setTimeout(() => {
      this.duckTimer = null;
      this.ducked = false;
      if (this.ctx && this.masterGain && this.activeMode !== 'off') {
        this.applyGain(this.ctx, this.targetGainValue());
      }
    }, durationMs);
  }

  async stop(): Promise<void> {
    if (this.activeMode === 'off' && !this.cleanupGraph) return;
    this.activeMode = 'off';
    if (this.ctx && this.masterGain) {
      this.applyGain(this.ctx, 0.0001, 0.25);
    }
    if (this.stopFadeTimer !== null) {
      this.timers.clearTimeout(this.stopFadeTimer);
    }
    this.stopFadeTimer = this.timers.setTimeout(() => {
      this.stopFadeTimer = null;
      if (this.activeMode === 'off') {
        this.teardownGraph();
      }
    }, 270);
  }

  dispose(): void {
    if (this.stopFadeTimer !== null) {
      this.timers.clearTimeout(this.stopFadeTimer);
      this.stopFadeTimer = null;
    }
    if (this.duckTimer !== null) {
      this.timers.clearTimeout(this.duckTimer);
      this.duckTimer = null;
    }
    this.activeMode = 'off';
    this.teardownGraph();
    if (this.ownsContext && this.ctx && this.ctx.state !== 'closed') {
      void this.ctx.close().catch(() => {});
    }
    this.ctx = null;
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx && this.ctx.state !== 'closed') {
      return this.ctx;
    }
    const created = this.contextFactory();
    if (!created) return null;
    this.ctx = created;
    this.ownsContext = true;
    return created;
  }

  private targetGainValue(): number {
    // Keep perceptual loudness comfortable (max master gain ~0.28 for noise beds).
    const normalized = Math.pow(this.activeVolume / 100, 1.35) * 0.28;
    return this.ducked ? normalized * 0.2 : normalized;
  }

  private applyGain(ctx: AudioContext, value: number, rampSeconds = 0.22): void {
    if (!this.masterGain) return;
    const now = ctx.currentTime;
    const g = this.masterGain.gain;
    if (typeof g.cancelScheduledValues === 'function') {
      g.cancelScheduledValues(now);
    }
    if (typeof g.setValueAtTime === 'function') {
      g.setValueAtTime(Math.max(0.0001, g.value || 0.0001), now);
    }
    if (typeof g.linearRampToValueAtTime === 'function') {
      g.linearRampToValueAtTime(Math.max(0.0001, value), now + rampSeconds);
    } else {
      g.value = value;
    }
  }

  private buildGraph(ctx: AudioContext, mode: Exclude<AmbientSoundMode, 'off'>): void {
    const masterGain = ctx.createGain();
    masterGain.gain.value = 0.0001;
    masterGain.connect(ctx.destination);
    this.masterGain = masterGain;

    const sampleRate = ctx.sampleRate || 44100;
    const length = sampleRate * 4;
    const buffer = ctx.createBuffer(2, length, sampleRate);
    for (let ch = 0; ch < 2; ch += 1) {
      const data = buffer.getChannelData(ch);
      if (mode === 'white_noise') {
        // Slightly softened white noise to avoid harsh high-frequency fatigue.
        let prev = 0;
        for (let i = 0; i < length; i += 1) {
          const white = Math.random() * 2 - 1;
          prev = prev * 0.18 + white * 0.82;
          data[i] = prev * 0.55;
        }
      } else {
        // Pink-tinted bed for light rain wash.
        let b0 = 0;
        let b1 = 0;
        let b2 = 0;
        for (let i = 0; i < length; i += 1) {
          const white = Math.random() * 2 - 1;
          b0 = 0.99765 * b0 + white * 0.099046;
          b1 = 0.963 * b1 + white * 0.2965164;
          b2 = 0.57 * b2 + white * 1.0526913;
          data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.14;
        }
      }
    }

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;

    if (mode === 'white_noise') {
      const lowpass = ctx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.value = 4200;
      lowpass.Q.value = 0.5;
      source.connect(lowpass);
      lowpass.connect(masterGain);
      source.start();

      this.cleanupGraph = () => {
        try {
          source.stop();
        } catch {
          // Ignore already-stopped source.
        }
        source.disconnect();
        lowpass.disconnect();
        masterGain.disconnect();
      };
      return;
    }

    // Light rain: filtered steady rain wash + slow breeze LFO + sparse stereo micro-droplets.
    const highpass = ctx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.value = 240;

    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 1550;
    lowpass.Q.value = 0.7;

    const bedGain = ctx.createGain();
    bedGain.gain.value = 0.88;

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.12;
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = 0.12;
    lfo.connect(lfoDepth);
    lfoDepth.connect(bedGain.gain);

    source.connect(highpass);
    highpass.connect(lowpass);
    lowpass.connect(bedGain);
    bedGain.connect(masterGain);
    source.start();
    lfo.start();

    // Short reusable droplet impulse buffer (45ms).
    const dropLen = Math.max(256, Math.floor(sampleRate * 0.045));
    const dropBuf = ctx.createBuffer(1, dropLen, sampleRate);
    const dropData = dropBuf.getChannelData(0);
    for (let i = 0; i < dropLen; i += 1) {
      const env = Math.pow(1 - i / dropLen, 2.4);
      dropData[i] = (Math.random() * 2 - 1) * env;
    }

    this.dropletTimer = this.timers.setInterval(() => {
      if (!this.ctx || !this.masterGain || this.activeMode !== 'light_rain') return;
      if (Math.random() > 0.62) return;
      const now = this.ctx.currentTime;
      const dropSource = this.ctx.createBufferSource();
      dropSource.buffer = dropBuf;

      const bandpass = this.ctx.createBiquadFilter();
      bandpass.type = 'bandpass';
      bandpass.frequency.value = 1800 + Math.random() * 2400;
      bandpass.Q.value = 2.8;

      const dropGain = this.ctx.createGain();
      dropGain.gain.setValueAtTime(0.05 + Math.random() * 0.08, now);
      dropGain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);

      dropSource.connect(bandpass);
      bandpass.connect(dropGain);

      if (typeof this.ctx.createStereoPanner === 'function') {
        const panner = this.ctx.createStereoPanner();
        panner.pan.value = Math.random() * 1.6 - 0.8;
        dropGain.connect(panner);
        panner.connect(this.masterGain);
      } else {
        dropGain.connect(this.masterGain);
      }
      dropSource.start(now);
      dropSource.stop(now + 0.05);
    }, 170);

    this.cleanupGraph = () => {
      if (this.dropletTimer !== null) {
        this.timers.clearInterval(this.dropletTimer);
        this.dropletTimer = null;
      }
      try {
        source.stop();
      } catch {
        // Ignore already-stopped source.
      }
      try {
        lfo.stop();
      } catch {
        // Ignore already-stopped oscillator.
      }
      source.disconnect();
      lfo.disconnect();
      lfoDepth.disconnect();
      highpass.disconnect();
      lowpass.disconnect();
      bedGain.disconnect();
      masterGain.disconnect();
    };
  }

  private teardownGraph(): void {
    if (this.cleanupGraph) {
      this.cleanupGraph();
      this.cleanupGraph = null;
    }
    this.masterGain = null;
  }
}
