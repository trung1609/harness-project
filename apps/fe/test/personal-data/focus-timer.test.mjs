import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { URL } from 'node:url';
import ts from 'typescript';

async function loadStateModule() {
  const source = await readFile(new URL('../../src/features/workspace/focus-timer-state.ts', import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const mod = { exports: {} };
  new Function('module', 'exports', outputText)(mod, mod.exports);
  return mod.exports;
}

test('switching to break tab never stops or resets a running focus timer', async () => {
  const { createInitialRuntimeState, startTimerMode, switchTimerTab, tickTimerState } = await loadStateModule();
  const t0 = 1_700_000_000_000;
  let state = createInitialRuntimeState({ focusMinutes: 40, breakMinutes: 5 });
  state = startTimerMode(state, 'focus', t0, 'task-1');

  state = switchTimerTab(state, 'break');
  assert.equal(state.viewMode, 'break');
  assert.equal(state.focus.running, true);
  assert.equal(state.focus.hasStarted, true);
  assert.equal(state.focus.endTimeMs, t0 + 40 * 60 * 1000);

  const ticked = tickTimerState(state, t0 + 90_000);
  state = ticked.next;
  assert.equal(ticked.completedModes.length, 0);
  assert.equal(state.focus.remainingSeconds, 40 * 60 - 90);
  assert.equal(state.focus.accumulatedSeconds + 90, 90);

  state = switchTimerTab(state, 'focus');
  assert.equal(state.viewMode, 'focus');
  assert.equal(state.focus.running, true);
  assert.equal(state.focus.remainingSeconds, 40 * 60 - 90);
});

test('rehydrating after a page reload preserves running countdown and elapsed focus progress', async () => {
  const { createInitialRuntimeState, startTimerMode, serializeTimerState, rehydrateTimerState } = await loadStateModule();
  const t0 = 1_700_000_000_000;
  let state = createInitialRuntimeState({ focusMinutes: 40, breakMinutes: 5 });
  state = startTimerMode(state, 'focus', t0, 'task-42');
  state.focus.sessionId = 'session-99';

  const savedJson = serializeTimerState(state);
  const reloadedAt = t0 + 125_000;
  const restored = rehydrateTimerState(savedJson, { focusMinutes: 40, breakMinutes: 5 }, reloadedAt);

  assert.equal(restored.state.focus.running, true);
  assert.equal(restored.state.focus.hasStarted, true);
  assert.equal(restored.state.focus.remainingSeconds, 40 * 60 - 125);
  assert.equal(restored.state.focus.sessionId, 'session-99');
  assert.equal(restored.state.activeTaskId, 'task-42');
  assert.deepEqual(restored.completedOnReload, []);
});

test('only explicit save/reset/pause or reaching zero stops a running timer', async () => {
  const { createInitialRuntimeState, startTimerMode, pauseTimerMode, resetTimerMode, tickTimerState } = await loadStateModule();
  const t0 = 1_700_000_000_000;
  let state = createInitialRuntimeState({ focusMinutes: 1, breakMinutes: 5 });
  state = startTimerMode(state, 'focus', t0, '');

  state = pauseTimerMode(state, 'focus', t0 + 20_000);
  assert.equal(state.focus.running, false);
  assert.equal(state.focus.hasStarted, true);
  assert.equal(state.focus.remainingSeconds, 40);
  assert.equal(state.focus.accumulatedSeconds, 20);

  state = startTimerMode(state, 'focus', t0 + 30_000, '');
  assert.equal(state.focus.running, true);
  const done = tickTimerState(state, t0 + 75_000);
  assert.deepEqual(done.completedModes, ['focus']);
  assert.equal(done.next.focus.running, false);
  assert.equal(done.next.focus.remainingSeconds, 0);

  const reset = resetTimerMode(done.next, 'focus', 40);
  assert.equal(reset.focus.running, false);
  assert.equal(reset.focus.hasStarted, false);
  assert.equal(reset.focus.remainingSeconds, 40 * 60);
  assert.equal(reset.focus.accumulatedSeconds, 0);
});

test('rehydrate detects expiration during reload and FocusTimerWidget keeps state + bubble spacing', async () => {
  const { createInitialRuntimeState, startTimerMode, serializeTimerState, rehydrateTimerState } = await loadStateModule();
  const t0 = 1_700_000_000_000;
  let state = createInitialRuntimeState({ focusMinutes: 2, breakMinutes: 5 });
  state = startTimerMode(state, 'focus', t0, 'task-expire');
  state.focus.sessionId = 'sess-exp';

  const restored = rehydrateTimerState(serializeTimerState(state), { focusMinutes: 2, breakMinutes: 5 }, t0 + 130_000);
  assert.deepEqual(restored.completedOnReload, ['focus']);
  assert.deepEqual(restored.expiredFocusSnapshot, {
    sessionId: 'sess-exp',
    elapsedSeconds: 120,
    taskId: 'task-expire',
  });
  assert.equal(restored.state.focus.running, false);
  assert.equal(restored.state.focus.remainingSeconds, 0);

  const widgetSource = await readFile(
    new URL('../../src/features/workspace/FocusTimerWidget.tsx', import.meta.url),
    'utf8',
  );
  assert.ok(widgetSource.includes("STATE_STORAGE_KEY = 'notebook_pomodoro_state'"));
  assert.ok(widgetSource.includes('switchTimerTab(prev, next)'));
  assert.ok(widgetSource.includes('bottom-36'));
  assert.ok(widgetSource.includes('md:right-24'));
});

test('Deep Focus DND suppresses floating toasts and wires browser fullscreen lifecycle', async () => {
  const source = await readFile(
    new URL('../../src/features/ui/toast-dnd.ts', import.meta.url),
    'utf8',
  );
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const mod = { exports: {} };
  new Function('module', 'exports', outputText)(mod, mod.exports);

  const dndMod = mod.exports;
  assert.deepEqual(dndMod.enterDndToastState(), {
    dndActive: true,
    suppressedCount: 0,
    clearVisible: true,
  });
  assert.equal(dndMod.shouldSuppressToast(true), true);
  assert.equal(dndMod.shouldSuppressToast(false), false);
  assert.deepEqual(dndMod.exitDndToastState(), {
    dndActive: false,
    suppressedCount: 0,
  });

  const deepSource = await readFile(
    new URL('../../src/features/workspace/DeepFocusStation.tsx', import.meta.url),
    'utf8',
  );
  assert.ok(deepSource.includes('requestFullscreen'));
  assert.ok(deepSource.includes('exitFullscreen'));
  assert.ok(deepSource.includes('Không làm phiền: Bật'));
  assert.ok(deepSource.includes('Mục tiêu hôm nay:'));
  assert.ok(deepSource.includes('visibilitychange'));
  assert.ok(deepSource.includes('FocusBreakGuide'));
  assert.ok(deepSource.includes('Tự chuyển:'));
});

test('auto-cycle break calculation uses long break on every 4th cycle and 4-7-8 breathing steps progress smoothly', async () => {
  const { computeBreakDurationMinutes, getBreathing478Step } = await loadStateModule();

  assert.deepEqual(computeBreakDurationMinutes(0, 5, 15), { minutes: 5, isLongBreak: false });
  assert.deepEqual(computeBreakDurationMinutes(1, 5, 15), { minutes: 5, isLongBreak: false });
  assert.deepEqual(computeBreakDurationMinutes(3, 5, 15), { minutes: 5, isLongBreak: false });
  assert.deepEqual(computeBreakDurationMinutes(4, 5, 15), { minutes: 15, isLongBreak: true });
  assert.deepEqual(computeBreakDurationMinutes(8, 5, 20), { minutes: 20, isLongBreak: true });

  const inhale = getBreathing478Step(0);
  assert.equal(inhale.phase, 'inhale');
  assert.equal(inhale.secondsLeftInPhase, 4);

  const hold = getBreathing478Step(4);
  assert.equal(hold.phase, 'hold');
  assert.equal(hold.secondsLeftInPhase, 7);

  const exhale = getBreathing478Step(11);
  assert.equal(exhale.phase, 'exhale');
  assert.equal(exhale.secondsLeftInPhase, 8);
});

test('setSlotTargetMinutes updates idle slot duration and DeepFocusStation supports time adjustment', async () => {
  const {
    createInitialRuntimeState,
    startTimerMode,
    pauseTimerMode,
    setSlotTargetMinutes,
  } = await loadStateModule();

  const t0 = 1_700_000_000_000;
  let state = createInitialRuntimeState({ focusMinutes: 25, breakMinutes: 5 });

  // Idle focus and break durations can be updated directly
  state = setSlotTargetMinutes(state, 'focus', 45);
  assert.equal(state.focus.remainingSeconds, 45 * 60);

  state = setSlotTargetMinutes(state, 'break', 10);
  assert.equal(state.break.remainingSeconds, 10 * 60);

  // Running or paused slot ignores target minute changes until reset
  state = startTimerMode(state, 'focus', t0, 'task-1');
  const whileRunning = setSlotTargetMinutes(state, 'focus', 15);
  assert.equal(whileRunning.focus.remainingSeconds, 45 * 60);

  const paused = pauseTimerMode(state, 'focus', t0 + 10_000);
  const whilePaused = setSlotTargetMinutes(paused, 'focus', 15);
  assert.equal(whilePaused.focus.remainingSeconds, 45 * 60 - 10);

  const deepSource = await readFile(
    new URL('../../src/features/workspace/DeepFocusStation.tsx', import.meta.url),
    'utf8',
  );
  assert.ok(deepSource.includes('onChangeTargetMinutes'));
  assert.ok(deepSource.includes('WheelMinutePicker'));
  assert.ok(deepSource.includes('aria-label="Giảm 1 phút"'));
  assert.ok(deepSource.includes('aria-label="Tăng 1 phút"'));
  assert.ok(deepSource.includes('aria-label="Giảm 5 phút"'));
  assert.ok(deepSource.includes('aria-label="Tăng 5 phút"'));

  const widgetSource = await readFile(
    new URL('../../src/features/workspace/FocusTimerWidget.tsx', import.meta.url),
    'utf8',
  );
  assert.ok(widgetSource.includes('onChangeTargetMinutes={setTargetMinutes}'));
  assert.ok(widgetSource.includes('onChangeAdjustStyle={setAdjustStyle}'));
});

test('parseFocusMediaUrl validates YouTube/Spotify allowlist and upsertFocusMediaItem deduplicates favorites', async () => {
  const mediaSource = await readFile(
    new URL('../../src/features/workspace/focus-media-links.ts', import.meta.url),
    'utf8',
  );
  const { outputText } = ts.transpileModule(mediaSource, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const mod = { exports: {} };
  new Function('module', 'exports', outputText)(mod, mod.exports);
  const {
    parseFocusMediaUrl,
    upsertFocusMediaItem,
    isSpotifyCompactEmbed,
    clampFocusMediaVolume,
    buildYouTubeCommandPayload,
  } = mod.exports;

  const ytWatch = parseFocusMediaUrl('https://www.youtube.com/watch?v=jfKfPfyJRdk');
  assert.equal(ytWatch.ok, true);
  assert.equal(ytWatch.data.provider, 'youtube');
  assert.equal(
    ytWatch.data.embedUrl,
    'https://www.youtube-nocookie.com/embed/jfKfPfyJRdk?rel=0&enablejsapi=1',
  );

  const ytShort = parseFocusMediaUrl('youtu.be/5qap5aO4i9A');
  assert.equal(ytShort.ok, true);
  assert.equal(
    ytShort.data.embedUrl,
    'https://www.youtube-nocookie.com/embed/5qap5aO4i9A?rel=0&enablejsapi=1',
  );

  const ytPlaylist = parseFocusMediaUrl('https://music.youtube.com/playlist?list=PL1234567890');
  assert.equal(ytPlaylist.ok, true);
  assert.equal(
    ytPlaylist.data.embedUrl,
    'https://www.youtube-nocookie.com/embed/videoseries?list=PL1234567890&rel=0&enablejsapi=1',
  );

  assert.equal(clampFocusMediaVolume(-10), 0);
  assert.equal(clampFocusMediaVolume(150), 100);
  assert.equal(clampFocusMediaVolume(35.4), 35);
  assert.equal(
    buildYouTubeCommandPayload('setVolume', [25]),
    '{"event":"command","func":"setVolume","args":[25]}',
  );

  const spPlaylist = parseFocusMediaUrl('https://open.spotify.com/playlist/37i9dQZF1DWWQRwui0ExPn?si=abc');
  assert.equal(spPlaylist.ok, true);
  assert.equal(spPlaylist.data.provider, 'spotify');
  assert.equal(
    spPlaylist.data.embedUrl,
    'https://open.spotify.com/embed/playlist/37i9dQZF1DWWQRwui0ExPn?utm_source=generator',
  );
  assert.equal(isSpotifyCompactEmbed(spPlaylist.data.embedUrl), false);

  const spTrack = parseFocusMediaUrl('https://open.spotify.com/intl-vi/track/4cOdK2wGLETKBW3PvgPWqT');
  assert.equal(spTrack.ok, true);
  assert.equal(isSpotifyCompactEmbed(spTrack.data.embedUrl), true);

  // Reject unsafe or unsupported hosts
  assert.equal(parseFocusMediaUrl('javascript:alert(1)').ok, false);
  assert.equal(parseFocusMediaUrl('https://evil.example.com/watch?v=jfKfPfyJRdk').ok, false);
  assert.equal(parseFocusMediaUrl('https://www.youtube.com/').ok, false);

  // Deduplicate by embedUrl and update title
  const first = upsertFocusMediaItem([], ytWatch.data, 'Lofi Girl', 1000);
  assert.equal(first.next.length, 1);
  assert.equal(first.saved.title, 'Lofi Girl');

  const second = upsertFocusMediaItem(first.next, ytWatch.data, 'Lofi Study', 2000);
  assert.equal(second.next.length, 1);
  assert.equal(second.saved.title, 'Lofi Study');

  const third = upsertFocusMediaItem(second.next, spPlaylist.data, '', 3000);
  assert.equal(third.next.length, 2);
  assert.equal(third.saved.title, 'Playlist Spotify');

  const deepSource = await readFile(
    new URL('../../src/features/workspace/DeepFocusStation.tsx', import.meta.url),
    'utf8',
  );
  assert.ok(deepSource.includes('FocusMediaPanel'));
  assert.ok(deepSource.includes('Nhạc ngoài'));
  assert.ok(deepSource.includes('FOCUS_MEDIA_VISIBLE_KEY'));
  assert.ok(deepSource.includes('hidden={!open || !showMediaPanel}'));
  assert.ok(deepSource.includes('keepMediaAlive'));

  const panelSource = await readFile(
    new URL('../../src/features/workspace/FocusMediaPanel.tsx', import.meta.url),
    'utf8',
  );
  assert.ok(panelSource.includes('<iframe'));
  assert.ok(panelSource.includes('Link nhạc yêu thích'));
  assert.ok(panelSource.includes('aria-label="Âm lượng nhạc YouTube"'));
  assert.ok(panelSource.includes('Phóng rộng trình phát'));
  assert.ok(panelSource.includes('confirmDeleteId'));
  assert.ok(panelSource.includes('Xác nhận xóa'));
  assert.ok(panelSource.includes('Dán link từ clipboard'));
  assert.ok(panelSource.includes('ClipboardPaste'));
  assert.equal(panelSource.match(/\{playerContent\}/g)?.length, 1);

  const widgetCheckSource = await readFile(
    new URL('../../src/features/workspace/FocusTimerWidget.tsx', import.meta.url),
    'utf8',
  );
  assert.ok(widgetCheckSource.includes('onExternalMediaChange={setActiveExternalMedia}'));
  assert.ok(widgetCheckSource.includes('Đang phát ngầm:'));
});
