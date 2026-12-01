import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { URL } from 'node:url';
import ts from 'typescript';

async function loadAmbientAudioModule() {
  const source = await readFile(
    new URL('../../src/features/workspace/ambient-audio.ts', import.meta.url),
    'utf8',
  );
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const mod = { exports: {} };
  new Function('module', 'exports', outputText)(mod, mod.exports);
  return mod.exports;
}

function createFakeAudioContext() {
  const stats = {
    resumed: 0,
    closed: 0,
    sourcesStarted: 0,
    sourcesStopped: 0,
    oscillatorsStarted: 0,
    oscillatorsStopped: 0,
    filtersCreated: 0,
    pannersCreated: 0,
    gainRamps: [],
  };

  function makeParam(initial = 0) {
    return {
      value: initial,
      cancelScheduledValues() {},
      setValueAtTime(v) {
        this.value = v;
      },
      linearRampToValueAtTime(v) {
        this.value = v;
        stats.gainRamps.push(v);
      },
      exponentialRampToValueAtTime(v) {
        this.value = v;
      },
    };
  }

  const ctx = {
    state: 'suspended',
    currentTime: 1.0,
    sampleRate: 44100,
    destination: { kind: 'dest' },
    async resume() {
      ctx.state = 'running';
      stats.resumed += 1;
    },
    async close() {
      ctx.state = 'closed';
      stats.closed += 1;
    },
    createGain() {
      return {
        gain: makeParam(1),
        connect() {},
        disconnect() {},
      };
    },
    createBiquadFilter() {
      stats.filtersCreated += 1;
      return {
        type: 'lowpass',
        frequency: makeParam(1000),
        Q: makeParam(1),
        connect() {},
        disconnect() {},
      };
    },
    createOscillator() {
      return {
        type: 'sine',
        frequency: makeParam(440),
        connect() {},
        disconnect() {},
        start() {
          stats.oscillatorsStarted += 1;
        },
        stop() {
          stats.oscillatorsStopped += 1;
        },
      };
    },
    createStereoPanner() {
      stats.pannersCreated += 1;
      return {
        pan: makeParam(0),
        connect() {},
        disconnect() {},
      };
    },
    createBuffer(channels, length) {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return {
        getChannelData(ch) {
          return data[ch];
        },
      };
    },
    createBufferSource() {
      return {
        buffer: null,
        loop: false,
        connect() {},
        disconnect() {},
        start() {
          stats.sourcesStarted += 1;
        },
        stop() {
          stats.sourcesStopped += 1;
        },
      };
    },
  };

  return { ctx, stats };
}

test('P10-4: AmbientAudioEngine switches white_noise and light_rain, ducks on alarm, and cleans up timers', async () => {
  const { AmbientAudioEngine, clampAmbientVolume } = await loadAmbientAudioModule();
  const { ctx, stats } = createFakeAudioContext();
  const intervals = new Map();
  const timeouts = new Map();
  let nextId = 1;

  const timerHost = {
    setInterval(cb) {
      const id = nextId++;
      intervals.set(id, cb);
      return id;
    },
    clearInterval(id) {
      intervals.delete(id);
    },
    setTimeout(cb) {
      const id = nextId++;
      timeouts.set(id, cb);
      return id;
    },
    clearTimeout(id) {
      timeouts.delete(id);
    },
  };

  const engine = new AmbientAudioEngine(() => ctx, timerHost);
  assert.equal(clampAmbientVolume(150), 100);
  assert.equal(clampAmbientVolume(-10), 0);

  await engine.sync({ mode: 'white_noise', volume: 50, enabled: true });
  assert.equal(engine.mode, 'white_noise');
  assert.equal(engine.isPlaying, true);
  assert.equal(stats.resumed, 1);
  assert.equal(stats.sourcesStarted, 1);
  assert.equal(intervals.size, 0);

  // Switch to light rain: previous source stopped, rain LFO + droplet timer started
  await engine.sync({ mode: 'light_rain', volume: 60, enabled: true });
  assert.equal(engine.mode, 'light_rain');
  assert.equal(stats.sourcesStopped, 1);
  assert.equal(stats.oscillatorsStarted, 1);
  assert.equal(intervals.size, 1);

  // Ducking lowers gain then restores when timeout fires
  const beforeDuck = stats.gainRamps[stats.gainRamps.length - 1];
  engine.duck(3000);
  const duringDuck = stats.gainRamps[stats.gainRamps.length - 1];
  assert.ok(duringDuck < beforeDuck);

  for (const cb of Array.from(timeouts.values())) cb();
  timeouts.clear();
  const afterDuck = stats.gainRamps[stats.gainRamps.length - 1];
  assert.ok(afterDuck > duringDuck);

  // Dispose clears droplet interval, stops oscillator/source, and closes AudioContext
  engine.dispose();
  assert.equal(engine.isPlaying, false);
  assert.equal(intervals.size, 0);
  assert.equal(stats.oscillatorsStopped, 1);
  assert.equal(stats.closed, 1);
});

test('AmbientAudioEngine blends multi-channel mixer (rain + fireplace + ocean + cafe) and cleans up cleanly', async () => {
  const { AmbientAudioEngine, toServerAmbientSound } = await loadAmbientAudioModule();
  const { ctx, stats } = createFakeAudioContext();
  const intervals = new Map();
  const timeouts = new Map();
  let nextId = 1;

  const timerHost = {
    setInterval(cb) {
      const id = nextId++;
      intervals.set(id, cb);
      return id;
    },
    clearInterval(id) {
      intervals.delete(id);
    },
    setTimeout(cb) {
      const id = nextId++;
      timeouts.set(id, cb);
      return id;
    },
    clearTimeout(id) {
      timeouts.delete(id);
    },
  };

  assert.equal(toServerAmbientSound('fireplace'), 'light_rain');
  assert.equal(toServerAmbientSound('mixer'), 'light_rain');
  assert.equal(toServerAmbientSound('white_noise'), 'white_noise');

  const engine = new AmbientAudioEngine(() => ctx, timerHost);
  await engine.sync({
    mode: 'mixer',
    volume: 55,
    enabled: true,
    mixer: {
      white_noise: 0,
      light_rain: 60,
      fireplace: 45,
      ocean: 35,
      cafe: 25,
    },
  });

  assert.equal(engine.mode, 'mixer');
  assert.equal(engine.isPlaying, true);
  assert.equal(stats.sourcesStarted, 4);
  assert.equal(stats.oscillatorsStarted, 2); // rain breeze LFO + ocean wave LFO
  assert.equal(intervals.size, 3); // rain droplets + fireplace crackles + cafe clinks

  engine.dispose();
  assert.equal(engine.isPlaying, false);
  assert.equal(intervals.size, 0);
  assert.equal(stats.sourcesStopped, 4);
  assert.equal(stats.oscillatorsStopped, 2);
});
