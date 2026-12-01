export type AmbientChannelKey =
  | 'white_noise'
  | 'light_rain'
  | 'fireplace'
  | 'ocean'
  | 'cafe';

export type AmbientSoundMode = 'off' | AmbientChannelKey | 'mixer';

export type AmbientMixerLevels = Record<AmbientChannelKey, number>;

export interface AmbientAudioPrefs {
  mode: AmbientSoundMode;
  volume: number;
  playDuringBreak: boolean;
  mixer?: AmbientMixerLevels;
}

export const AMBIENT_PREFS_STORAGE_KEY = 'notebook_focus_audio_prefs';

export const DEFAULT_MIXER_LEVELS: AmbientMixerLevels = {
  white_noise: 0,
  light_rain: 65,
  fireplace: 45,
  ocean: 0,
  cafe: 0,
};

export const DEFAULT_AMBIENT_PREFS: AmbientAudioPrefs = {
  mode: 'off',
  volume: 35,
  playDuringBreak: true,
  mixer: { ...DEFAULT_MIXER_LEVELS },
};

const ALL_CHANNELS: AmbientChannelKey[] = [
  'white_noise',
  'light_rain',
  'fireplace',
  'ocean',
  'cafe',
];

const MODES_SET = new Set<AmbientSoundMode>([
  'off',
  ...ALL_CHANNELS,
  'mixer',
]);

export function clampAmbientVolume(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_AMBIENT_PREFS.volume;
  return Math.min(100, Math.max(0, Math.round(value)));
}

export function sanitizeMixerLevels(
  raw?: Partial<Record<AmbientChannelKey, unknown>> | null,
): AmbientMixerLevels {
  return {
    white_noise:
      typeof raw?.white_noise === 'number'
        ? clampAmbientVolume(raw.white_noise)
        : DEFAULT_MIXER_LEVELS.white_noise,
    light_rain:
      typeof raw?.light_rain === 'number'
        ? clampAmbientVolume(raw.light_rain)
        : DEFAULT_MIXER_LEVELS.light_rain,
    fireplace:
      typeof raw?.fireplace === 'number'
        ? clampAmbientVolume(raw.fireplace)
        : DEFAULT_MIXER_LEVELS.fireplace,
    ocean:
      typeof raw?.ocean === 'number'
        ? clampAmbientVolume(raw.ocean)
        : DEFAULT_MIXER_LEVELS.ocean,
    cafe:
      typeof raw?.cafe === 'number'
        ? clampAmbientVolume(raw.cafe)
        : DEFAULT_MIXER_LEVELS.cafe,
  };
}

export function loadAmbientAudioPrefs(): AmbientAudioPrefs {
  if (typeof window === 'undefined') return { ...DEFAULT_AMBIENT_PREFS };
  try {
    const raw = window.localStorage.getItem(AMBIENT_PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_AMBIENT_PREFS };
    const parsed = JSON.parse(raw) as Partial<AmbientAudioPrefs>;
    const mode: AmbientSoundMode =
      parsed.mode && MODES_SET.has(parsed.mode) ? parsed.mode : 'off';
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
      mixer: sanitizeMixerLevels(parsed.mixer),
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
        mixer: sanitizeMixerLevels(prefs.mixer),
      }),
    );
  } catch {
    // Ignore quota/storage errors in private browsing.
  }
}

export function toServerAmbientSound(
  mode: AmbientSoundMode,
): 'off' | 'white_noise' | 'light_rain' {
  if (mode === 'off' || mode === 'white_noise' || mode === 'light_rain') {
    return mode;
  }
  return 'light_rain';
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
 * Pure Web Audio API synthesizer supporting solo presets and multi-channel mixer beds.
 */
export class AmbientAudioEngine {
  private ctx: AudioContext | null = null;
  private ownsContext = false;
  private masterGain: GainNode | null = null;
  private channelGains = new Map<AmbientChannelKey, GainNode>();
  private activeMode: AmbientSoundMode = 'off';
  private activeGraphSignature = '';
  private activeVolume = 35;
  private ducked = false;
  private intervalTimers = new Set<number>();
  private duckTimer: number | null = null;
  private stopFadeTimer: number | null = null;
  private cleanupCallbacks: Array<() => void> = [];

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
   * Applies target mode/mixer channels and master volume cleanly with smooth transitions.
   */
  async sync(options: {
    mode: AmbientSoundMode;
    volume: number;
    enabled: boolean;
    mixer?: Partial<Record<AmbientChannelKey, number>>;
  }): Promise<void> {
    const targetVolume = clampAmbientVolume(options.volume);
    this.activeVolume = targetVolume;

    const resolvedChannels = this.resolveActiveChannels(
      options.mode,
      options.mixer,
    );

    if (
      !options.enabled ||
      options.mode === 'off' ||
      targetVolume <= 0 ||
      resolvedChannels.length === 0
    ) {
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

    const signature = resolvedChannels.map(([key]) => key).sort().join('+');
    if (this.activeGraphSignature !== signature || !this.masterGain) {
      this.teardownGraph();
      this.buildGraph(ctx, resolvedChannels.map(([key]) => key));
      this.activeGraphSignature = signature;
    }

    this.activeMode = options.mode;

    for (const [channel, level] of resolvedChannels) {
      const chGain = this.channelGains.get(channel);
      if (chGain) {
        chGain.gain.value = Math.min(1, Math.max(0.05, level / 100));
      }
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
    if (this.activeMode === 'off' && this.cleanupCallbacks.length === 0) return;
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

  private resolveActiveChannels(
    mode: AmbientSoundMode,
    mixer?: Partial<Record<AmbientChannelKey, number>>,
  ): Array<[AmbientChannelKey, number]> {
    if (mode === 'off') return [];
    if (mode !== 'mixer') {
      return [[mode, 100]];
    }
    const levels = sanitizeMixerLevels(mixer);
    return ALL_CHANNELS.filter((ch) => levels[ch] > 0).map((ch) => [
      ch,
      levels[ch],
    ]);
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

  private createNoiseBuffer(
    ctx: AudioContext,
    kind: 'white_soft' | 'pink' | 'brown',
  ): AudioBuffer {
    const sampleRate = ctx.sampleRate || 44100;
    const length = sampleRate * 4;
    const buffer = ctx.createBuffer(2, length, sampleRate);
    for (let ch = 0; ch < 2; ch += 1) {
      const data = buffer.getChannelData(ch);
      if (kind === 'white_soft') {
        let prev = 0;
        for (let i = 0; i < length; i += 1) {
          const white = Math.random() * 2 - 1;
          prev = prev * 0.18 + white * 0.82;
          data[i] = prev * 0.55;
        }
      } else if (kind === 'brown') {
        let lastOut = 0;
        for (let i = 0; i < length; i += 1) {
          const white = Math.random() * 2 - 1;
          lastOut = (lastOut + 0.02 * white) / 1.02;
          data[i] = lastOut * 2.1;
        }
      } else {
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
    return buffer;
  }

  private buildGraph(ctx: AudioContext, channels: AmbientChannelKey[]): void {
    const masterGain = ctx.createGain();
    masterGain.gain.value = 0.0001;
    masterGain.connect(ctx.destination);
    this.masterGain = masterGain;
    this.cleanupCallbacks.push(() => masterGain.disconnect());

    for (const ch of channels) {
      const chGain = ctx.createGain();
      chGain.gain.value = 1;
      chGain.connect(masterGain);
      this.channelGains.set(ch, chGain);
      this.cleanupCallbacks.push(() => chGain.disconnect());

      if (ch === 'white_noise') {
        this.buildWhiteNoiseChannel(ctx, chGain);
      } else if (ch === 'light_rain') {
        this.buildLightRainChannel(ctx, chGain);
      } else if (ch === 'fireplace') {
        this.buildFireplaceChannel(ctx, chGain);
      } else if (ch === 'ocean') {
        this.buildOceanChannel(ctx, chGain);
      } else if (ch === 'cafe') {
        this.buildCafeChannel(ctx, chGain);
      }
    }
  }

  private buildWhiteNoiseChannel(ctx: AudioContext, dest: GainNode): void {
    const source = ctx.createBufferSource();
    source.buffer = this.createNoiseBuffer(ctx, 'white_soft');
    source.loop = true;

    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 4200;
    lowpass.Q.value = 0.5;
    source.connect(lowpass);
    lowpass.connect(dest);
    source.start();

    this.cleanupCallbacks.push(() => {
      try {
        source.stop();
      } catch {
        // Ignore already-stopped source.
      }
      source.disconnect();
      lowpass.disconnect();
    });
  }

  private buildLightRainChannel(ctx: AudioContext, dest: GainNode): void {
    const sampleRate = ctx.sampleRate || 44100;
    const source = ctx.createBufferSource();
    source.buffer = this.createNoiseBuffer(ctx, 'pink');
    source.loop = true;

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
    bedGain.connect(dest);
    source.start();
    lfo.start();

    const dropLen = Math.max(256, Math.floor(sampleRate * 0.045));
    const dropBuf = ctx.createBuffer(1, dropLen, sampleRate);
    const dropData = dropBuf.getChannelData(0);
    for (let i = 0; i < dropLen; i += 1) {
      const env = Math.pow(1 - i / dropLen, 2.4);
      dropData[i] = (Math.random() * 2 - 1) * env;
    }

    const timerId = this.timers.setInterval(() => {
      if (!this.ctx || !this.masterGain || this.activeMode === 'off') return;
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
        panner.connect(dest);
      } else {
        dropGain.connect(dest);
      }
      dropSource.start(now);
      dropSource.stop(now + 0.05);
    }, 170);
    this.intervalTimers.add(timerId);

    this.cleanupCallbacks.push(() => {
      this.timers.clearInterval(timerId);
      this.intervalTimers.delete(timerId);
      try {
        source.stop();
      } catch {
        // Ignore stopped source.
      }
      try {
        lfo.stop();
      } catch {
        // Ignore stopped oscillator.
      }
      source.disconnect();
      lfo.disconnect();
      lfoDepth.disconnect();
      highpass.disconnect();
      lowpass.disconnect();
      bedGain.disconnect();
    });
  }

  private buildFireplaceChannel(ctx: AudioContext, dest: GainNode): void {
    const sampleRate = ctx.sampleRate || 44100;
    const source = ctx.createBufferSource();
    source.buffer = this.createNoiseBuffer(ctx, 'brown');
    source.loop = true;

    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 420;
    lowpass.Q.value = 0.6;

    const warmGain = ctx.createGain();
    warmGain.gain.value = 0.95;

    source.connect(lowpass);
    lowpass.connect(warmGain);
    warmGain.connect(dest);
    source.start();

    const crackleLen = Math.max(256, Math.floor(sampleRate * 0.03));
    const crackleBuf = ctx.createBuffer(1, crackleLen, sampleRate);
    const crackleData = crackleBuf.getChannelData(0);
    for (let i = 0; i < crackleLen; i += 1) {
      const env = Math.pow(1 - i / crackleLen, 3.2);
      crackleData[i] = (Math.random() * 2 - 1) * env;
    }

    const timerId = this.timers.setInterval(() => {
      if (!this.ctx || !this.masterGain || this.activeMode === 'off') return;
      if (Math.random() > 0.55) return;
      const now = this.ctx.currentTime;
      const crackleSource = this.ctx.createBufferSource();
      crackleSource.buffer = crackleBuf;

      const bandpass = this.ctx.createBiquadFilter();
      bandpass.type = 'bandpass';
      bandpass.frequency.value = 1400 + Math.random() * 2200;
      bandpass.Q.value = 2.1;

      const popGain = this.ctx.createGain();
      popGain.gain.setValueAtTime(0.06 + Math.random() * 0.11, now);
      popGain.gain.exponentialRampToValueAtTime(0.001, now + 0.032);

      crackleSource.connect(bandpass);
      bandpass.connect(popGain);
      popGain.connect(dest);
      crackleSource.start(now);
      crackleSource.stop(now + 0.035);
    }, 240);
    this.intervalTimers.add(timerId);

    this.cleanupCallbacks.push(() => {
      this.timers.clearInterval(timerId);
      this.intervalTimers.delete(timerId);
      try {
        source.stop();
      } catch {
        // Ignore stopped source.
      }
      source.disconnect();
      lowpass.disconnect();
      warmGain.disconnect();
    });
  }

  private buildOceanChannel(ctx: AudioContext, dest: GainNode): void {
    const source = ctx.createBufferSource();
    source.buffer = this.createNoiseBuffer(ctx, 'pink');
    source.loop = true;

    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 620;
    lowpass.Q.value = 0.5;

    const surfGain = ctx.createGain();
    surfGain.gain.value = 0.65;

    const waveLfo = ctx.createOscillator();
    waveLfo.type = 'sine';
    waveLfo.frequency.value = 0.09;

    const gainDepth = ctx.createGain();
    gainDepth.gain.value = 0.35;
    waveLfo.connect(gainDepth);
    gainDepth.connect(surfGain.gain);

    const filterDepth = ctx.createGain();
    filterDepth.gain.value = 340;
    waveLfo.connect(filterDepth);
    filterDepth.connect(lowpass.frequency);

    source.connect(lowpass);
    lowpass.connect(surfGain);
    surfGain.connect(dest);
    source.start();
    waveLfo.start();

    this.cleanupCallbacks.push(() => {
      try {
        source.stop();
      } catch {
        // Ignore stopped source.
      }
      try {
        waveLfo.stop();
      } catch {
        // Ignore stopped oscillator.
      }
      source.disconnect();
      waveLfo.disconnect();
      gainDepth.disconnect();
      filterDepth.disconnect();
      lowpass.disconnect();
      surfGain.disconnect();
    });
  }

  private buildCafeChannel(ctx: AudioContext, dest: GainNode): void {
    const sampleRate = ctx.sampleRate || 44100;
    const source = ctx.createBufferSource();
    source.buffer = this.createNoiseBuffer(ctx, 'pink');
    source.loop = true;

    const highpass = ctx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.value = 280;

    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 1200;
    lowpass.Q.value = 0.8;

    const roomGain = ctx.createGain();
    roomGain.gain.value = 0.72;

    source.connect(highpass);
    highpass.connect(lowpass);
    lowpass.connect(roomGain);
    roomGain.connect(dest);
    source.start();

    // Subtle occasional distant ceramic chime.
    const clinkLen = Math.max(256, Math.floor(sampleRate * 0.08));
    const clinkBuf = ctx.createBuffer(1, clinkLen, sampleRate);
    const clinkData = clinkBuf.getChannelData(0);
    for (let i = 0; i < clinkLen; i += 1) {
      const t = i / sampleRate;
      const env = Math.exp(-t * 36);
      clinkData[i] =
        (Math.sin(2 * Math.PI * 2450 * t) + 0.5 * Math.sin(2 * Math.PI * 3850 * t)) *
        env *
        0.15;
    }

    const timerId = this.timers.setInterval(() => {
      if (!this.ctx || !this.masterGain || this.activeMode === 'off') return;
      if (Math.random() > 0.25) return;
      const now = this.ctx.currentTime;
      const clinkSource = this.ctx.createBufferSource();
      clinkSource.buffer = clinkBuf;
      const clinkGain = this.ctx.createGain();
      clinkGain.gain.value = 0.08;
      clinkSource.connect(clinkGain);
      clinkGain.connect(dest);
      clinkSource.start(now);
      clinkSource.stop(now + 0.085);
    }, 950);
    this.intervalTimers.add(timerId);

    this.cleanupCallbacks.push(() => {
      this.timers.clearInterval(timerId);
      this.intervalTimers.delete(timerId);
      try {
        source.stop();
      } catch {
        // Ignore stopped source.
      }
      source.disconnect();
      highpass.disconnect();
      lowpass.disconnect();
      roomGain.disconnect();
    });
  }

  private teardownGraph(): void {
    for (const cleanup of this.cleanupCallbacks) {
      cleanup();
    }
    this.cleanupCallbacks = [];
    this.channelGains.clear();
    this.masterGain = null;
    this.activeGraphSignature = '';
  }
}
