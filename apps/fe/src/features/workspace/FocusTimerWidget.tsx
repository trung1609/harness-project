'use client';

import {
  BellRing,
  Check,
  CloudRain,
  Coffee,
  Maximize2,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Timer,
  Volume2,
  VolumeX,
  Wind,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { NoteItem } from '../notes/notes-api';
import type { TaskItem, TaskProgress } from '../tasks/tasks-api';
import {
  AmbientAudioEngine,
  loadAmbientAudioPrefs,
  saveAmbientAudioPrefs,
  type AmbientAudioPrefs,
  type AmbientSoundMode,
} from './ambient-audio';
import { DeepFocusStation } from './DeepFocusStation';
import {
  computeBreakDurationMinutes,
  computeSlotElapsedSeconds,
  createInitialRuntimeState,
  pauseTimerMode,
  rehydrateTimerState,
  resetTimerMode,
  serializeTimerState,
  startTimerMode,
  switchTimerTab,
  tickTimerState,
  type TimerMode,
  type TimerRuntimeState,
} from './focus-timer-state';

export interface FocusTimerStatus {
  running: boolean;
  hasStarted: boolean;
  alarming: boolean;
  timeText: string;
  mode: 'focus' | 'break';
}

interface FocusTimerWidgetProps {
  open: boolean;
  tasks: TaskItem[];
  activeTaskId: string;
  onSelectTaskId: (id: string) => void;
  onOpen?: () => void;
  onClose: () => void;
  onStatusChange?: (status: FocusTimerStatus) => void;
  onStartTaskProgress: (taskId: string, progress: TaskProgress) => Promise<void>;
  onStartFocusSession?: (taskId?: string | null) => Promise<string | null>;
  onSyncFocusSession?: (
    sessionId: string,
    durationSeconds: number,
    taskId?: string | null,
  ) => Promise<void>;
  onCompleteSession: (taskId: string, durationMinutes: number) => Promise<void>;
  deepFocusOpen?: boolean;
  onOpenDeepFocus?: () => void;
  onCloseDeepFocus?: () => void;
  dndEnabled?: boolean;
  suppressedNotificationsCount?: number;
  onToggleDnd?: () => void;
  todayFocusMinutes?: number;
  dailyFocusGoalMinutes?: number;
  onUpdateDailyFocusGoal?: (minutes: number) => void;
  serverAmbientPrefs?: AmbientAudioPrefs | null;
  onSaveAmbientPrefs?: (prefs: AmbientAudioPrefs) => void;
  onLoadTaskNotes?: (taskId: string) => Promise<NoteItem[]>;
  onToggleSubtask?: (taskId: string, subtaskId: string, isDone: boolean) => Promise<void>;
  onQuickCreateLinkedNote?: (
    taskId: string,
    title: string,
    body: string,
  ) => Promise<NoteItem | null>;
}

const PREFS_STORAGE_KEY = 'notebook_pomodoro_prefs';
const STATE_STORAGE_KEY = 'notebook_pomodoro_state';
const DEFAULT_FOCUS_MINUTES = 25;
const DEFAULT_BREAK_MINUTES = 5;
const DEFAULT_LONG_BREAK_MINUTES = 15;
const WHEEL_ITEM_HEIGHT = 44;

function formatMmSs(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = String(Math.floor(safe / 60)).padStart(2, '0');
  const secs = String(safe % 60).padStart(2, '0');
  return `${mins}:${secs}`;
}

type AdjustStyle = 'stepper' | 'wheel';

function clampMinutes(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.round(value)));
}

function loadStoredPrefs(): {
  focusMinutes: number;
  breakMinutes: number;
  longBreakMinutes: number;
  autoCycle: boolean;
  completedFocusCycles: number;
  soundEnabled: boolean;
  adjustStyle: AdjustStyle;
} {
  if (typeof window === 'undefined') {
    return {
      focusMinutes: DEFAULT_FOCUS_MINUTES,
      breakMinutes: DEFAULT_BREAK_MINUTES,
      longBreakMinutes: DEFAULT_LONG_BREAK_MINUTES,
      autoCycle: false,
      completedFocusCycles: 0,
      soundEnabled: true,
      adjustStyle: 'stepper',
    };
  }
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) {
      return {
        focusMinutes: DEFAULT_FOCUS_MINUTES,
        breakMinutes: DEFAULT_BREAK_MINUTES,
        longBreakMinutes: DEFAULT_LONG_BREAK_MINUTES,
        autoCycle: false,
        completedFocusCycles: 0,
        soundEnabled: true,
        adjustStyle: 'stepper',
      };
    }
    const parsed = JSON.parse(raw) as {
      focusMinutes?: unknown;
      breakMinutes?: unknown;
      longBreakMinutes?: unknown;
      autoCycle?: unknown;
      completedFocusCycles?: unknown;
      soundEnabled?: unknown;
      adjustStyle?: unknown;
    };
    return {
      focusMinutes:
        typeof parsed.focusMinutes === 'number'
          ? clampMinutes(parsed.focusMinutes, 1, 240)
          : DEFAULT_FOCUS_MINUTES,
      breakMinutes:
        typeof parsed.breakMinutes === 'number'
          ? clampMinutes(parsed.breakMinutes, 1, 60)
          : DEFAULT_BREAK_MINUTES,
      longBreakMinutes:
        typeof parsed.longBreakMinutes === 'number'
          ? clampMinutes(parsed.longBreakMinutes, 5, 60)
          : DEFAULT_LONG_BREAK_MINUTES,
      autoCycle: parsed.autoCycle === true,
      completedFocusCycles:
        typeof parsed.completedFocusCycles === 'number' &&
        Number.isFinite(parsed.completedFocusCycles)
          ? Math.max(0, Math.floor(parsed.completedFocusCycles))
          : 0,
      soundEnabled: parsed.soundEnabled !== false,
      adjustStyle: parsed.adjustStyle === 'wheel' ? 'wheel' : 'stepper',
    };
  } catch {
    return {
      focusMinutes: DEFAULT_FOCUS_MINUTES,
      breakMinutes: DEFAULT_BREAK_MINUTES,
      longBreakMinutes: DEFAULT_LONG_BREAK_MINUTES,
      autoCycle: false,
      completedFocusCycles: 0,
      soundEnabled: true,
      adjustStyle: 'stepper',
    };
  }
}

function getAudioContextClass(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const win = window as Window & { webkitAudioContext?: typeof AudioContext };
  return window.AudioContext ?? win.webkitAudioContext ?? null;
}

/**
 * Plays a clear multi-chime bell tone via Web Audio API without external audio files.
 */
function playBellChime(ctx: AudioContext) {
  const now = ctx.currentTime;
  const notes = [880, 1174.66, 1318.51];
  notes.forEach((freq, idx) => {
    const start = now + idx * 0.16;
    const osc = ctx.createOscillator();
    const harmonic = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, start);
    harmonic.type = 'triangle';
    harmonic.frequency.setValueAtTime(freq * 2, start);

    gain.gain.setValueAtTime(0.001, start);
    gain.gain.exponentialRampToValueAtTime(0.24, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0008, start + 0.75);

    osc.connect(gain);
    harmonic.connect(gain);
    gain.connect(ctx.destination);

    osc.start(start);
    harmonic.start(start);
    osc.stop(start + 0.8);
    harmonic.stop(start + 0.8);
  });
}

interface WheelMinutePickerProps {
  min: number;
  max: number;
  value: number;
  unitLabel: string;
  onChange: (next: number) => void;
}

/**
 * iPhone-style vertical scroll-snap drum picker with mouse drag, wheel, and tap support.
 */
function WheelMinutePicker({
  min,
  max,
  value,
  unitLabel,
  onChange,
}: WheelMinutePickerProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    startY: number;
    startScrollTop: number;
    moved: boolean;
  }>({ active: false, startY: 0, startScrollTop: 0, moved: false });
  const isInitialSyncedRef = useRef(false);

  const count = max - min + 1;
  const items = Array.from({ length: count }, (_, idx) => min + idx);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || isInitialSyncedRef.current) return;
    el.scrollTop = (value - min) * WHEEL_ITEM_HEIGHT;
    isInitialSyncedRef.current = true;
  }, [min, value]);

  function handleScroll() {
    const el = scrollRef.current;
    if (!el) return;
    const idx = Math.min(
      count - 1,
      Math.max(0, Math.round(el.scrollTop / WHEEL_ITEM_HEIGHT)),
    );
    const nextVal = min + idx;
    if (nextVal !== value) {
      onChange(nextVal);
    }
  }

  function scrollToIndex(idx: number) {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({
      top: idx * WHEEL_ITEM_HEIGHT,
      behavior: 'smooth',
    });
  }

  return (
    <div
      className="relative mx-auto h-[132px] w-full select-none overflow-hidden rounded-2xl border border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-950/60"
      aria-label="Cuộn chọn số phút"
    >
      {/* Center selection band */}
      <div className="pointer-events-none absolute inset-x-3 top-[44px] z-0 h-[44px] rounded-xl border border-blue-200 bg-[var(--surface-card)] shadow-2xs dark:border-blue-800/80 dark:bg-slate-900" />

      {/* Top & bottom fade */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 h-10 bg-gradient-to-b from-slate-50/95 to-transparent dark:from-slate-950/95" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-10 bg-gradient-to-t from-slate-50/95 to-transparent dark:from-slate-950/95" />

      <div
        ref={scrollRef}
        onScroll={handleScroll}
        onPointerDown={(e) => {
          const el = scrollRef.current;
          if (!el) return;
          dragStateRef.current = {
            active: true,
            startY: e.clientY,
            startScrollTop: el.scrollTop,
            moved: false,
          };
          el.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const el = scrollRef.current;
          if (!el || !dragStateRef.current.active) return;
          const delta = e.clientY - dragStateRef.current.startY;
          if (Math.abs(delta) > 3) {
            dragStateRef.current.moved = true;
          }
          el.scrollTop = dragStateRef.current.startScrollTop - delta;
        }}
        onPointerUp={(e) => {
          const el = scrollRef.current;
          if (!el || !dragStateRef.current.active) return;
          dragStateRef.current.active = false;
          if (el.hasPointerCapture(e.pointerId)) {
            el.releasePointerCapture(e.pointerId);
          }
          const idx = Math.min(
            count - 1,
            Math.max(0, Math.round(el.scrollTop / WHEEL_ITEM_HEIGHT)),
          );
          scrollToIndex(idx);
        }}
        className="relative z-10 h-full cursor-grab snap-y snap-mandatory overflow-y-auto py-[44px] active:cursor-grabbing [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {items.map((num, idx) => {
          const isSelected = num === value;
          return (
            <button
              key={num}
              type="button"
              onClick={() => {
                if (!dragStateRef.current.moved) {
                  scrollToIndex(idx);
                  onChange(num);
                }
              }}
              style={{ height: `${WHEEL_ITEM_HEIGHT}px` }}
              className={`flex w-full snap-center items-center justify-center gap-1.5 font-mono transition-all ${
                isSelected
                  ? 'text-2xl font-bold text-blue-600 dark:text-blue-400'
                  : 'text-base font-medium text-slate-400 hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-300'
              }`}
            >
              <span>{String(num).padStart(2, '0')}</span>
              <span className="font-sans text-xs font-medium opacity-75">
                {unitLabel}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

interface InitialTimerBundle {
  prefs: ReturnType<typeof loadStoredPrefs>;
  state: TimerRuntimeState;
  elapsedSeconds: number;
  completedOnReload: TimerMode[];
  expiredFocusSnapshot: {
    sessionId: string | null;
    elapsedSeconds: number;
    taskId: string;
  } | null;
}

function loadInitialTimerBundle(): InitialTimerBundle {
  const prefs = loadStoredPrefs();
  if (typeof window === 'undefined') {
    return {
      prefs,
      state: createInitialRuntimeState(prefs),
      elapsedSeconds: 0,
      completedOnReload: [],
      expiredFocusSnapshot: null,
    };
  }
  const nowMs = Date.now();
  const rawState = window.localStorage.getItem(STATE_STORAGE_KEY);
  const rehydrated = rehydrateTimerState(rawState, prefs, nowMs);
  return {
    prefs,
    state: rehydrated.state,
    elapsedSeconds: computeSlotElapsedSeconds(rehydrated.state.focus, nowMs),
    completedOnReload: rehydrated.completedOnReload,
    expiredFocusSnapshot: rehydrated.expiredFocusSnapshot,
  };
}

export function FocusTimerWidget({
  open,
  tasks,
  activeTaskId,
  onSelectTaskId,
  onOpen,
  onClose,
  onStatusChange,
  onStartTaskProgress,
  onStartFocusSession,
  onSyncFocusSession,
  onCompleteSession,
  deepFocusOpen = false,
  onOpenDeepFocus,
  onCloseDeepFocus,
  dndEnabled = true,
  suppressedNotificationsCount = 0,
  onToggleDnd,
  todayFocusMinutes = 0,
  dailyFocusGoalMinutes = 120,
  onUpdateDailyFocusGoal,
  serverAmbientPrefs,
  onSaveAmbientPrefs,
  onLoadTaskNotes,
  onToggleSubtask,
  onQuickCreateLinkedNote,
}: FocusTimerWidgetProps) {
  const [initialBundle] = useState<InitialTimerBundle>(loadInitialTimerBundle);
  const [focusMinutes, setFocusMinutes] = useState(
    () => initialBundle.prefs.focusMinutes,
  );
  const [breakMinutes, setBreakMinutes] = useState(
    () => initialBundle.prefs.breakMinutes,
  );
  const [longBreakMinutes] = useState(
    () => initialBundle.prefs.longBreakMinutes,
  );
  const [autoCycle, setAutoCycle] = useState(
    () => initialBundle.prefs.autoCycle,
  );
  const [completedFocusCycles, setCompletedFocusCycles] = useState(
    () => initialBundle.prefs.completedFocusCycles,
  );
  const [soundEnabled, setSoundEnabled] = useState(
    () => initialBundle.prefs.soundEnabled,
  );
  const [adjustStyle, setAdjustStyle] = useState<AdjustStyle>(
    () => initialBundle.prefs.adjustStyle,
  );
  const [wrapUpSummary, setWrapUpSummary] = useState<{
    id: number;
    elapsedSeconds: number;
    taskId: string;
  } | null>(null);
  const [ambientOverride, setAmbientOverride] = useState<AmbientAudioPrefs | null>(() => {
    if (typeof window !== 'undefined' && window.localStorage.getItem('notebook_focus_audio_prefs')) {
      return loadAmbientAudioPrefs();
    }
    return null;
  });
  const ambientPrefs: AmbientAudioPrefs =
    ambientOverride ?? serverAmbientPrefs ?? loadAmbientAudioPrefs();

  const [timerState, setTimerState] = useState<TimerRuntimeState>(
    () => initialBundle.state,
  );
  const [alarmMessage, setAlarmMessage] = useState<string | null>(null);
  const [liveElapsedSeconds, setLiveElapsedSeconds] = useState(
    () => initialBundle.elapsedSeconds,
  );

  const audioCtxRef = useRef<AudioContext | null>(null);
  const ambientEngineRef = useRef<AmbientAudioEngine | null>(null);
  const alarmIntervalRef = useRef<number | null>(null);
  const timerStateRef = useRef<TimerRuntimeState>(initialBundle.state);
  const lastSyncedSecRef = useRef(initialBundle.elapsedSeconds);
  const handledReloadRef = useRef(false);
  const autoCycleRef = useRef(autoCycle);
  const completedCyclesRef = useRef(completedFocusCycles);
  const focusMinutesRef = useRef(focusMinutes);
  const breakMinutesRef = useRef(breakMinutes);
  const longBreakMinutesRef = useRef(longBreakMinutes);
  const activeTaskIdRef = useRef(activeTaskId);
  const ambientPrefsRef = useRef(ambientPrefs);

  useEffect(() => {
    autoCycleRef.current = autoCycle;
    completedCyclesRef.current = completedFocusCycles;
    focusMinutesRef.current = focusMinutes;
    breakMinutesRef.current = breakMinutes;
    longBreakMinutesRef.current = longBreakMinutes;
    activeTaskIdRef.current = activeTaskId;
    ambientPrefsRef.current = ambientPrefs;
  }, [
    activeTaskId,
    ambientPrefs,
    autoCycle,
    breakMinutes,
    completedFocusCycles,
    focusMinutes,
    longBreakMinutes,
  ]);

  const effectiveTaskId = activeTaskId || timerState.activeTaskId;

  const flushFocusSnapshot = useCallback(
    async (
      snapshot: {
        sessionId: string | null;
        elapsedSeconds: number;
        taskId: string;
      },
      finalize: boolean,
      taskIdOverride?: string | null,
    ) => {
      const resolvedTaskId =
        taskIdOverride ?? (snapshot.taskId || effectiveTaskId || null);

      if (snapshot.sessionId && onSyncFocusSession) {
        lastSyncedSecRef.current = finalize ? 0 : snapshot.elapsedSeconds;
        await onSyncFocusSession(
          snapshot.sessionId,
          snapshot.elapsedSeconds,
          resolvedTaskId,
        );
      } else if (finalize && snapshot.elapsedSeconds >= 60 && resolvedTaskId) {
        await onCompleteSession(
          resolvedTaskId,
          Math.max(1, Math.round(snapshot.elapsedSeconds / 60)),
        );
      }
    },
    [effectiveTaskId, onCompleteSession, onSyncFocusSession],
  );

  const ensureAudioContext = useCallback((): AudioContext | null => {
    const Ctor = getAudioContextClass();
    if (!Ctor) return null;
    if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
      audioCtxRef.current = new Ctor();
    }
    if (audioCtxRef.current.state === 'suspended') {
      void audioCtxRef.current.resume().catch(() => {});
    }
    return audioCtxRef.current;
  }, []);

  const stopAlarm = useCallback(() => {
    if (alarmIntervalRef.current !== null) {
      window.clearInterval(alarmIntervalRef.current);
      alarmIntervalRef.current = null;
    }
    setAlarmMessage(null);
  }, []);

  const triggerAlarm = useCallback(
    (finishedMode: 'focus' | 'break') => {
      setAlarmMessage(
        finishedMode === 'focus'
          ? 'Hết giờ tập trung! Hãy nghỉ ngơi một chút.'
          : 'Hết giờ nghỉ! Sẵn sàng quay lại tập trung.',
      );
      onOpen?.();
      ambientEngineRef.current?.duck(3200);
      if (!soundEnabled) return;
      const ctx = ensureAudioContext();
      if (!ctx) return;
      playBellChime(ctx);
      if (alarmIntervalRef.current !== null) {
        window.clearInterval(alarmIntervalRef.current);
      }
      alarmIntervalRef.current = window.setInterval(() => {
        if (ctx.state === 'suspended') {
          void ctx.resume().catch(() => {});
        }
        playBellChime(ctx);
      }, 1400);
    },
    [ensureAudioContext, onOpen, soundEnabled],
  );

  const shouldPlayAmbient =
    ambientPrefs.mode !== 'off' &&
    ambientPrefs.volume > 0 &&
    (timerState.focus.running ||
      (ambientPrefs.playDuringBreak && timerState.break.running) ||
      Boolean(deepFocusOpen) ||
      open);

  const handleChangeAmbientPrefs = useCallback(
    (patch: Partial<AmbientAudioPrefs>) => {
      const base = ambientPrefsRef.current ?? serverAmbientPrefs ?? loadAmbientAudioPrefs();
      const next: AmbientAudioPrefs = {
        mode: patch.mode ?? base.mode,
        volume: patch.volume ?? base.volume,
        playDuringBreak: patch.playDuringBreak ?? base.playDuringBreak,
        mixer: patch.mixer ?? base.mixer,
      };
      ambientPrefsRef.current = next;
      setAmbientOverride(next);
      saveAmbientAudioPrefs(next);
      onSaveAmbientPrefs?.(next);
      if (!ambientEngineRef.current) {
        ambientEngineRef.current = new AmbientAudioEngine();
      }
      const activeNow =
        next.mode !== 'off' &&
        next.volume > 0 &&
        (timerStateRef.current.focus.running ||
          (next.playDuringBreak && timerStateRef.current.break.running) ||
          Boolean(deepFocusOpen) ||
          open);
      void ambientEngineRef.current.sync({
        mode: next.mode,
        volume: next.volume,
        enabled: activeNow,
        mixer: next.mixer,
      });
    },
    [deepFocusOpen, onSaveAmbientPrefs, open, serverAmbientPrefs],
  );

  useEffect(() => {
    if (!ambientEngineRef.current) {
      if (!shouldPlayAmbient) return;
      ambientEngineRef.current = new AmbientAudioEngine();
    }
    void ambientEngineRef.current.sync({
      mode: ambientPrefs.mode,
      volume: ambientPrefs.volume,
      enabled: shouldPlayAmbient,
      mixer: ambientPrefs.mixer,
    });
  }, [ambientPrefs.mixer, ambientPrefs.mode, ambientPrefs.volume, shouldPlayAmbient]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(
      PREFS_STORAGE_KEY,
      JSON.stringify({
        focusMinutes,
        breakMinutes,
        longBreakMinutes,
        autoCycle,
        completedFocusCycles,
        soundEnabled,
        adjustStyle,
      }),
    );
  }, [
    focusMinutes,
    breakMinutes,
    longBreakMinutes,
    autoCycle,
    completedFocusCycles,
    soundEnabled,
    adjustStyle,
  ]);

  useEffect(() => {
    timerStateRef.current = timerState;
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(
      STATE_STORAGE_KEY,
      serializeTimerState(timerState),
    );
  }, [timerState]);

  useEffect(() => {
    if (handledReloadRef.current) return;
    handledReloadRef.current = true;

    if (initialBundle.state.activeTaskId && !activeTaskId) {
      onSelectTaskId(initialBundle.state.activeTaskId);
    }
    if (initialBundle.expiredFocusSnapshot) {
      void flushFocusSnapshot(initialBundle.expiredFocusSnapshot, true);
    }
    if (initialBundle.completedOnReload.length > 0) {
      const finishedMode: TimerMode = initialBundle.completedOnReload.includes(
        'focus',
      )
        ? 'focus'
        : initialBundle.completedOnReload[0];
      const timeoutId = window.setTimeout(() => {
        triggerAlarm(finishedMode);
      }, 0);
      return () => window.clearTimeout(timeoutId);
    }
  }, [
    activeTaskId,
    flushFocusSnapshot,
    initialBundle,
    onSelectTaskId,
    triggerAlarm,
  ]);

  useEffect(() => {
    return () => {
      if (alarmIntervalRef.current !== null) {
        window.clearInterval(alarmIntervalRef.current);
      }
      ambientEngineRef.current?.dispose();
      ambientEngineRef.current = null;
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        void audioCtxRef.current.close().catch(() => {});
      }
    };
  }, []);

  const anyRunning = timerState.focus.running || timerState.break.running;

  useEffect(() => {
    if (!anyRunning) return;
    const id = window.setInterval(() => {
      const current = timerStateRef.current;
      const nowMs = Date.now();
      const { next, completedModes, expiredFocusSnapshot } = tickTimerState(
        current,
        nowMs,
      );

      if (current.focus.running) {
        if (completedModes.includes('focus')) {
          setLiveElapsedSeconds(0);
        } else {
          const elapsed = computeSlotElapsedSeconds(next.focus, nowMs);
          setLiveElapsedSeconds((prev) => (prev !== elapsed ? elapsed : prev));
          if (
            current.focus.sessionId &&
            onSyncFocusSession &&
            elapsed - lastSyncedSecRef.current >= 15
          ) {
            lastSyncedSecRef.current = elapsed;
            void onSyncFocusSession(
              current.focus.sessionId,
              elapsed,
              current.activeTaskId || activeTaskId || null,
            );
          }
        }
      }

      let transitionedState = next;
      if (completedModes.includes('focus')) {
        const nextCycles = completedCyclesRef.current + 1;
        completedCyclesRef.current = nextCycles;
        setCompletedFocusCycles(nextCycles);
        setWrapUpSummary({
          id: nowMs,
          elapsedSeconds:
            expiredFocusSnapshot?.elapsedSeconds ?? focusMinutesRef.current * 60,
          taskId: expiredFocusSnapshot?.taskId || current.activeTaskId || activeTaskId,
        });
        const breakCalc = computeBreakDurationMinutes(
          nextCycles,
          breakMinutesRef.current,
          longBreakMinutesRef.current,
        );
        if (autoCycleRef.current) {
          const withBreak = resetTimerMode(transitionedState, 'break', breakCalc.minutes);
          transitionedState = startTimerMode(
            switchTimerTab(withBreak, 'break'),
            'break',
            nowMs,
            undefined,
            breakCalc.minutes,
          );
        } else if (breakCalc.isLongBreak && !transitionedState.break.hasStarted) {
          transitionedState = resetTimerMode(transitionedState, 'break', breakCalc.minutes);
        }
      } else if (completedModes.includes('break') && autoCycleRef.current) {
        const withFocus = resetTimerMode(
          transitionedState,
          'focus',
          focusMinutesRef.current,
        );
        transitionedState = startTimerMode(
          switchTimerTab(withFocus, 'focus'),
          'focus',
          nowMs,
          activeTaskIdRef.current || transitionedState.activeTaskId,
          focusMinutesRef.current,
        );
      }

      if (transitionedState !== current) {
        timerStateRef.current = transitionedState;
        setTimerState(transitionedState);
      }

      if (expiredFocusSnapshot) {
        void flushFocusSnapshot(expiredFocusSnapshot, true);
      }
      if (completedModes.length > 0) {
        const finishedMode = completedModes.includes('focus')
          ? 'focus'
          : completedModes[0];
        triggerAlarm(finishedMode);
      }
    }, 250);
    return () => window.clearInterval(id);
  }, [
    anyRunning,
    activeTaskId,
    flushFocusSnapshot,
    onSyncFocusSession,
    triggerAlarm,
  ]);

  const viewMode = timerState.viewMode;
  const focusSlot = timerState.focus;
  const breakSlot = timerState.break;
  const currentSlot = timerState[viewMode];
  const secondsLeft = currentSlot.remainingSeconds;
  const running = currentSlot.running;
  const hasStarted = currentSlot.hasStarted;

  const mins = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const secs = String(secondsLeft % 60).padStart(2, '0');

  const statusMode: TimerMode = focusSlot.running
    ? 'focus'
    : breakSlot.running
      ? 'break'
      : viewMode;
  const statusSlot = timerState[statusMode];
  const statusTimeText = formatMmSs(statusSlot.remainingSeconds);

  useEffect(() => {
    onStatusChange?.({
      running: statusSlot.running,
      hasStarted: statusSlot.hasStarted,
      alarming: alarmMessage !== null,
      timeText: statusTimeText,
      mode: statusMode,
    });
  }, [
    statusSlot.running,
    statusSlot.hasStarted,
    alarmMessage,
    statusTimeText,
    statusMode,
    onStatusChange,
  ]);

  if (!open && !deepFocusOpen) return null;

  const selectedTask = tasks.find((t) => t.id === effectiveTaskId);
  const currentTargetMinutes =
    viewMode === 'focus' ? focusMinutes : breakMinutes;
  const maxMinutes = viewMode === 'focus' ? 240 : 60;
  const canAdjustTime = !running && !hasStarted;

  function setTargetMinutes(nextRaw: number) {
    const next = clampMinutes(nextRaw, 1, maxMinutes);
    if (viewMode === 'focus') {
      setFocusMinutes(next);
    } else {
      setBreakMinutes(next);
    }
    setTimerState((prev) => {
      if (prev[viewMode].running || prev[viewMode].hasStarted) return prev;
      const updated = {
        ...prev,
        [viewMode]: {
          ...prev[viewMode],
          remainingSeconds: next * 60,
        },
      };
      timerStateRef.current = updated;
      return updated;
    });
  }

  function switchMode(next: TimerMode) {
    stopAlarm();
    setTimerState((prev) => {
      const updated = switchTimerTab(prev, next);
      timerStateRef.current = updated;
      return updated;
    });
  }

  async function handleTogglePlay() {
    stopAlarm();
    ensureAudioContext();
    const current = timerStateRef.current;
    const slot = current[viewMode];

    if (!slot.running) {
      if (viewMode === 'focus' && selectedTask && selectedTask.progress === 'TODO') {
        await onStartTaskProgress(selectedTask.id, 'IN_PROGRESS');
      }
      const nowMs = Date.now();
      const started = startTimerMode(
        timerStateRef.current,
        viewMode,
        nowMs,
        effectiveTaskId,
        currentTargetMinutes,
      );
      timerStateRef.current = started;
      setTimerState(started);

      if (viewMode === 'focus' && !started.focus.sessionId && onStartFocusSession) {
        const sessionId = await onStartFocusSession(effectiveTaskId || null);
        if (sessionId) {
          setTimerState((prev) => {
            if (!prev.focus.hasStarted && !prev.focus.running) return prev;
            const updated = {
              ...prev,
              focus: { ...prev.focus, sessionId },
            };
            timerStateRef.current = updated;
            return updated;
          });
        }
      }
    } else {
      const nowMs = Date.now();
      const paused = pauseTimerMode(current, viewMode, nowMs);
      timerStateRef.current = paused;
      setTimerState(paused);

      if (viewMode === 'focus') {
        const elapsed = computeSlotElapsedSeconds(paused.focus, nowMs);
        setLiveElapsedSeconds(elapsed);
        await flushFocusSnapshot(
          {
            sessionId: paused.focus.sessionId,
            elapsedSeconds: elapsed,
            taskId: paused.activeTaskId || effectiveTaskId,
          },
          false,
        );
      }
    }
  }

  function handleReset() {
    stopAlarm();
    const current = timerStateRef.current;
    const slot = current[viewMode];
    const nowMs = Date.now();
    const snapshot =
      viewMode === 'focus' && (slot.running || slot.hasStarted)
        ? {
            sessionId: slot.sessionId,
            elapsedSeconds: computeSlotElapsedSeconds(slot, nowMs),
            taskId: current.activeTaskId || effectiveTaskId,
          }
        : null;

    const reset = resetTimerMode(current, viewMode, currentTargetMinutes);
    timerStateRef.current = reset;
    setTimerState(reset);
    if (viewMode === 'focus') {
      lastSyncedSecRef.current = 0;
      setLiveElapsedSeconds(0);
    }
    if (snapshot) {
      void flushFocusSnapshot(snapshot, true);
    }
  }

  async function handleSaveFocus() {
    stopAlarm();
    const current = timerStateRef.current;
    const nowMs = Date.now();
    const snapshot = {
      sessionId: current.focus.sessionId,
      elapsedSeconds: computeSlotElapsedSeconds(current.focus, nowMs),
      taskId: current.activeTaskId || effectiveTaskId,
    };
    const reset = resetTimerMode(current, 'focus', focusMinutes);
    timerStateRef.current = reset;
    setTimerState(reset);
    lastSyncedSecRef.current = 0;
    setLiveElapsedSeconds(0);
    if (snapshot.elapsedSeconds > 0) {
      setWrapUpSummary({
        id: nowMs,
        elapsedSeconds: snapshot.elapsedSeconds,
        taskId: snapshot.taskId,
      });
    }
    await flushFocusSnapshot(snapshot, true);
  }

  function handleTestBell() {
    const ctx = ensureAudioContext();
    if (ctx) {
      playBellChime(ctx);
    }
  }

  return (
    <>
      {open && !deepFocusOpen && (
        <div className="animate-modal-in fixed inset-x-3 bottom-36 z-40 mx-auto max-h-[calc(100dvh-10rem)] w-auto max-w-[372px] overflow-y-auto rounded-2xl border border-slate-200 bg-[var(--surface-card)] p-4 shadow-xl sm:inset-x-auto sm:right-4 sm:bottom-36 sm:w-[372px] md:right-24 md:bottom-6 md:max-h-[calc(100dvh-6.5rem)] dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-3 flex items-center justify-between gap-2">
            <span className="inline-flex min-w-0 items-center gap-1.5 whitespace-nowrap text-xs font-semibold text-slate-900 dark:text-slate-100">
              <Timer className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" strokeWidth={2} />
              <span>Pomodoro Tập trung</span>
            </span>
            <div className="flex shrink-0 items-center gap-1">
              {onOpenDeepFocus && (
                <button
                  type="button"
                  onClick={() => onOpenDeepFocus()}
                  aria-label="Phóng to toàn màn hình & bật Không làm phiền"
                  title="Phóng to toàn màn hình & bật Không làm phiền"
                  className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-blue-50 px-2.5 py-1 text-[11px] font-medium text-blue-700 transition-colors hover:bg-blue-100 dark:bg-blue-950/60 dark:text-blue-300 dark:hover:bg-blue-900/60"
                >
                  <Maximize2 className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                  <span>Phóng to</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleTestBell}
            aria-label="Thử tiếng chuông"
            title="Thử chuông báo thức"
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-blue-950/60"
          >
            <BellRing className="h-4 w-4" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            aria-label={soundEnabled ? 'Tắt chuông báo thức' : 'Bật chuông báo thức'}
            title={soundEnabled ? 'Chuông đang bật' : 'Chuông đang tắt'}
            onClick={() => {
              const next = !soundEnabled;
              setSoundEnabled(next);
              if (!next) stopAlarm();
            }}
            className={`rounded-lg p-1.5 transition-colors ${
              soundEnabled
                ? 'text-blue-600 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/60'
                : 'text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {soundEnabled ? (
              <Volume2 className="h-4 w-4" strokeWidth={1.75} />
            ) : (
              <VolumeX className="h-4 w-4" strokeWidth={1.75} />
            )}
          </button>
          <button
            type="button"
            aria-label="Ẩn bộ đếm giờ (vẫn chạy ngầm)"
            title="Ẩn hộp thoại (đồng hồ vẫn tiếp tục chạy)"
            onClick={() => onClose()}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>
      </div>

      {alarmMessage && (
        <div className="mb-3 flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/60 dark:text-amber-200">
          <span className="flex items-center gap-1.5">
            <BellRing className="h-4 w-4 shrink-0 animate-bounce text-amber-600 dark:text-amber-400" strokeWidth={2} />
            {alarmMessage}
          </span>
          <button
            type="button"
            onClick={stopAlarm}
            className="shrink-0 rounded-lg bg-amber-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-amber-700"
          >
            Tắt chuông
          </button>
        </div>
      )}

      <div className="mb-3 grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-slate-800 dark:bg-slate-950/60">
        <button
          type="button"
          onClick={() => switchMode('focus')}
          className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-medium transition-colors ${
            viewMode === 'focus'
              ? 'bg-blue-600 text-white'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
          }`}
        >
          <Timer className="h-3.5 w-3.5" strokeWidth={1.75} />
          <span>{focusMinutes} phút</span>
          {viewMode !== 'focus' && (focusSlot.running || focusSlot.hasStarted) && (
            <span className="ml-0.5 inline-flex items-center gap-1 rounded-full bg-blue-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-blue-700 dark:bg-blue-950/70 dark:text-blue-300">
              {focusSlot.running && (
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-blue-600 dark:bg-blue-400" />
              )}
              {formatMmSs(focusSlot.remainingSeconds)}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => switchMode('break')}
          className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-medium transition-colors ${
            viewMode === 'break'
              ? 'bg-emerald-600 text-white'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
          }`}
        >
          <Coffee className="h-3.5 w-3.5" strokeWidth={1.75} />
          <span>Nghỉ {breakMinutes} phút</span>
          {viewMode !== 'break' && (breakSlot.running || breakSlot.hasStarted) && (
            <span className="ml-0.5 inline-flex items-center gap-1 rounded-full bg-emerald-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300">
              {breakSlot.running && (
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-600 dark:bg-emerald-400" />
              )}
              {formatMmSs(breakSlot.remainingSeconds)}
            </span>
          )}
        </button>
      </div>

      {/* Adjust mode switch (only visible before starting) */}
      {canAdjustTime && (
        <div className="mb-2.5 flex items-center justify-center gap-1">
          <button
            type="button"
            onClick={() => setAdjustStyle('stepper')}
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
              adjustStyle === 'stepper'
                ? 'bg-blue-50 text-blue-700 ring-1 ring-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:ring-blue-800'
                : 'text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
            }`}
          >
            Nút + / -
          </button>
          <button
            type="button"
            onClick={() => setAdjustStyle('wheel')}
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
              adjustStyle === 'wheel'
                ? 'bg-blue-50 text-blue-700 ring-1 ring-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:ring-blue-800'
                : 'text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
            }`}
          >
            Cuộn kiểu iPhone
          </button>
        </div>
      )}

      {/* Timer display / +/- stepper / iPhone scroll wheel */}
      <div className="mb-3.5">
        {canAdjustTime && adjustStyle === 'wheel' ? (
          <WheelMinutePicker
            key={viewMode}
            min={1}
            max={maxMinutes}
            value={currentTargetMinutes}
            unitLabel="phút"
            onChange={(next) => setTargetMinutes(next)}
          />
        ) : (
          <div className="flex items-center justify-center gap-3 py-2">
            {canAdjustTime && (
              <button
                type="button"
                aria-label="Giảm 1 phút"
                disabled={currentTargetMinutes <= 1}
                onClick={() => setTargetMinutes(currentTargetMinutes - 1)}
                className="flex h-10 w-10 items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-slate-700 transition-all hover:border-blue-300 hover:bg-blue-50 hover:text-blue-600 active:scale-95 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-blue-700"
              >
                <Minus className="h-4.5 w-4.5" strokeWidth={2.25} />
              </button>
            )}

            <p className="min-w-[132px] text-center font-mono text-4xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
              {mins}:{secs}
            </p>

            {canAdjustTime && (
              <button
                type="button"
                aria-label="Tăng 1 phút"
                disabled={currentTargetMinutes >= maxMinutes}
                onClick={() => setTargetMinutes(currentTargetMinutes + 1)}
                className="flex h-10 w-10 items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-slate-700 transition-all hover:border-blue-300 hover:bg-blue-50 hover:text-blue-600 active:scale-95 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-blue-700"
              >
                <Plus className="h-4.5 w-4.5" strokeWidth={2.25} />
              </button>
            )}
          </div>
        )}
      </div>

      <select
        aria-label="Chọn công việc đang tập trung"
        value={effectiveTaskId}
        onChange={(e) => {
          const nextId = e.target.value;
          onSelectTaskId(nextId);
          setTimerState((prev) => {
            const updated = { ...prev, activeTaskId: nextId };
            timerStateRef.current = updated;
            return updated;
          });
        }}
        className="mb-2.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
      >
        <option value="">Tập trung chung (hoặc chọn công việc)...</option>
        {tasks
          .filter((t) => t.progress !== 'DONE')
          .map((t) => (
            <option key={t.id} value={t.id}>
              {t.title}
            </option>
          ))}
      </select>

      {viewMode === 'focus' && focusSlot.sessionStartLabel && (
        <p className="mb-2.5 text-center text-[11px] text-slate-500 dark:text-slate-400">
          Bắt đầu lúc <strong className="text-slate-700 dark:text-slate-200">{focusSlot.sessionStartLabel}</strong> · Đã ghi nhận{' '}
          <strong className="font-mono text-blue-600 dark:text-blue-400">
            {formatMmSs(liveElapsedSeconds)}
          </strong>
        </p>
      )}

      {viewMode === 'break' && (focusSlot.running || focusSlot.hasStarted) && (
        <p className="mb-2.5 rounded-lg border border-blue-200/70 bg-blue-50/70 px-2.5 py-1.5 text-center text-[11px] text-blue-700 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-300">
          Phiên tập trung vẫn đang {focusSlot.running ? 'chạy' : 'tạm dừng'} (
          <strong className="font-mono">{formatMmSs(focusSlot.remainingSeconds)}</strong>)
        </p>
      )}

      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={handleReset}
          aria-label="Đặt lại đồng hồ"
          className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <RotateCcw className="h-4 w-4" strokeWidth={1.75} />
        </button>

        <button
          type="button"
          onClick={() => void handleTogglePlay()}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-blue-600 py-2 text-xs font-medium text-white hover:bg-blue-700"
        >
          {running ? (
            <>
              <Pause className="h-4 w-4" strokeWidth={2} />
              Tạm dừng
            </>
          ) : hasStarted ? (
            <>
              <Play className="h-4 w-4" strokeWidth={2} />
              Tiếp tục
            </>
          ) : (
            <>
              <Play className="h-4 w-4" strokeWidth={2} />
              Bắt đầu
            </>
          )}
        </button>

        {viewMode === 'focus' && (running || hasStarted) && (
          <button
            type="button"
            title="Lưu thời gian đã tập trung từ lúc ấn Bắt đầu"
            onClick={() => void handleSaveFocus()}
            className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 py-2 text-xs font-medium text-emerald-700 hover:bg-emerald-100 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300"
          >
            <Check className="h-4 w-4" strokeWidth={2} />
            Lưu
          </button>
        )}
      </div>

      {/* Ambient Sound mini-bar */}
      <div className="mt-3 rounded-xl border border-slate-200/80 bg-slate-50/80 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
        <div className="flex items-center justify-between gap-1">
          {(
            [
              { id: 'off', label: 'Tắt' },
              { id: 'white_noise', label: 'White noise' },
              { id: 'light_rain', label: 'Mưa nhẹ' },
            ] as Array<{ id: AmbientSoundMode; label: string }>
          ).map((opt) => {
            const active = ambientPrefs.mode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleChangeAmbientPrefs({ mode: opt.id })}
                className={`inline-flex flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-lg px-2 py-1 text-[11px] font-medium transition-colors ${
                  active
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 hover:bg-white dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                {opt.id === 'white_noise' && <Wind className="h-3 w-3 shrink-0" strokeWidth={2} />}
                {opt.id === 'light_rain' && <CloudRain className="h-3 w-3 shrink-0" strokeWidth={2} />}
                {opt.label}
              </button>
            );
          })}
        </div>
        {(ambientPrefs.mode === 'fireplace' ||
          ambientPrefs.mode === 'ocean' ||
          ambientPrefs.mode === 'cafe' ||
          ambientPrefs.mode === 'mixer') && (
          <p className="mt-1.5 text-[10px] font-medium text-blue-600 dark:text-blue-400">
            Đang chọn:{' '}
            {ambientPrefs.mode === 'fireplace'
              ? 'Lò sưởi'
              : ambientPrefs.mode === 'ocean'
                ? 'Sóng biển'
                : ambientPrefs.mode === 'cafe'
                  ? 'Quán cà phê'
                  : 'Trộn âm thanh (Mixer)'}{' '}
            · Nhấn &quot;Phóng to&quot; để chỉnh chi tiết
          </p>
        )}
        {ambientPrefs.mode !== 'off' && (
          <div className="mt-2 flex items-center gap-2">
            <Volume2 className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" strokeWidth={2} />
            <input
              type="range"
              aria-label="Âm lượng âm thanh tập trung"
              min={0}
              max={100}
              value={ambientPrefs.volume}
              onChange={(e) =>
                handleChangeAmbientPrefs({ volume: Number(e.target.value) })
              }
              className="h-1 flex-1 cursor-pointer accent-blue-600"
            />
            <span className="w-7 text-right font-mono text-[10px] text-slate-500">
              {ambientPrefs.volume}%
            </span>
          </div>
        )}
      </div>
        </div>
      )}

      <DeepFocusStation
        open={Boolean(deepFocusOpen)}
        onClose={() => onCloseDeepFocus?.()}
        tasks={tasks}
        activeTaskId={effectiveTaskId}
        onSelectTaskId={(nextId) => {
          onSelectTaskId(nextId);
          setTimerState((prev) => {
            const updated = { ...prev, activeTaskId: nextId };
            timerStateRef.current = updated;
            return updated;
          });
        }}
        viewMode={viewMode}
        onSwitchMode={switchMode}
        secondsLeft={secondsLeft}
        running={running}
        hasStarted={hasStarted}
        liveElapsedSeconds={liveElapsedSeconds}
        focusMinutes={focusMinutes}
        breakMinutes={breakMinutes}
        onTogglePlay={() => void handleTogglePlay()}
        onReset={handleReset}
        onSaveFocus={() => void handleSaveFocus()}
        ambientPrefs={ambientPrefs}
        ambientPlaying={shouldPlayAmbient}
        onChangeAmbientPrefs={handleChangeAmbientPrefs}
        onLoadTaskNotes={onLoadTaskNotes}
        onToggleSubtask={onToggleSubtask}
        onQuickCreateLinkedNote={onQuickCreateLinkedNote}
        onCompleteTask={(taskId) => onStartTaskProgress(taskId, 'DONE')}
        alarmMessage={alarmMessage}
        onStopAlarm={stopAlarm}
        dndEnabled={dndEnabled}
        suppressedNotificationsCount={suppressedNotificationsCount}
        onToggleDnd={onToggleDnd}
        autoCycle={autoCycle}
        onToggleAutoCycle={() => setAutoCycle((prev) => !prev)}
        completedFocusCycles={completedFocusCycles}
        longBreakMinutes={longBreakMinutes}
        todayFocusMinutes={todayFocusMinutes}
        dailyFocusGoalMinutes={dailyFocusGoalMinutes}
        onUpdateDailyFocusGoal={onUpdateDailyFocusGoal}
        wrapUpSummary={wrapUpSummary}
        onDismissWrapUp={() => setWrapUpSummary(null)}
      />
    </>
  );
}
