'use client';

import {
  BellRing,
  Check,
  Coffee,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Timer,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { TaskItem, TaskProgress } from '../tasks/tasks-api';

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
}

const PREFS_STORAGE_KEY = 'notebook_pomodoro_prefs';
const DEFAULT_FOCUS_MINUTES = 25;
const DEFAULT_BREAK_MINUTES = 5;
const WHEEL_ITEM_HEIGHT = 44;

type AdjustStyle = 'stepper' | 'wheel';

function clampMinutes(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.round(value)));
}

function loadStoredPrefs(): {
  focusMinutes: number;
  breakMinutes: number;
  soundEnabled: boolean;
  adjustStyle: AdjustStyle;
} {
  if (typeof window === 'undefined') {
    return {
      focusMinutes: DEFAULT_FOCUS_MINUTES,
      breakMinutes: DEFAULT_BREAK_MINUTES,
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
        soundEnabled: true,
        adjustStyle: 'stepper',
      };
    }
    const parsed = JSON.parse(raw) as {
      focusMinutes?: unknown;
      breakMinutes?: unknown;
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
      soundEnabled: parsed.soundEnabled !== false,
      adjustStyle: parsed.adjustStyle === 'wheel' ? 'wheel' : 'stepper',
    };
  } catch {
    return {
      focusMinutes: DEFAULT_FOCUS_MINUTES,
      breakMinutes: DEFAULT_BREAK_MINUTES,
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
}: FocusTimerWidgetProps) {
  const [focusMinutes, setFocusMinutes] = useState(
    () => loadStoredPrefs().focusMinutes,
  );
  const [breakMinutes, setBreakMinutes] = useState(
    () => loadStoredPrefs().breakMinutes,
  );
  const [soundEnabled, setSoundEnabled] = useState(
    () => loadStoredPrefs().soundEnabled,
  );
  const [adjustStyle, setAdjustStyle] = useState<AdjustStyle>(
    () => loadStoredPrefs().adjustStyle,
  );

  const [mode, setMode] = useState<'focus' | 'break'>('focus');
  const [secondsLeft, setSecondsLeft] = useState(
    () => loadStoredPrefs().focusMinutes * 60,
  );
  const [running, setRunning] = useState(false);
  const [hasStarted, setHasStarted] = useState(false);
  const [alarmMessage, setAlarmMessage] = useState<string | null>(null);
  const [sessionStartLabel, setSessionStartLabel] = useState<string | null>(null);
  const [liveElapsedSeconds, setLiveElapsedSeconds] = useState(0);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const alarmIntervalRef = useRef<number | null>(null);
  const endTimeRef = useRef<number | null>(null);
  const activeSessionIdRef = useRef<string | null>(null);
  const accumulatedSecondsRef = useRef(0);
  const activeSegmentStartMsRef = useRef<number | null>(null);
  const lastSyncedSecRef = useRef(0);

  const computeCurrentElapsedSeconds = useCallback((): number => {
    const seg =
      activeSegmentStartMsRef.current !== null
        ? Math.max(0, Math.floor((Date.now() - activeSegmentStartMsRef.current) / 1000))
        : 0;
    return accumulatedSecondsRef.current + seg;
  }, []);

  const flushActiveFocusSession = useCallback(
    async (finalize: boolean, taskIdOverride?: string | null) => {
      const elapsedSec = computeCurrentElapsedSeconds();
      const sessionId = activeSessionIdRef.current;

      if (finalize) {
        accumulatedSecondsRef.current = 0;
        activeSegmentStartMsRef.current = null;
        lastSyncedSecRef.current = 0;
        activeSessionIdRef.current = null;
        setLiveElapsedSeconds(0);
        setSessionStartLabel(null);
      }

      if (sessionId && onSyncFocusSession) {
        lastSyncedSecRef.current = finalize ? 0 : elapsedSec;
        await onSyncFocusSession(
          sessionId,
          elapsedSec,
          taskIdOverride ?? (activeTaskId || null),
        );
      } else if (finalize && elapsedSec >= 60 && activeTaskId) {
        await onCompleteSession(
          activeTaskId,
          Math.max(1, Math.round(elapsedSec / 60)),
        );
      }
    },
    [
      activeTaskId,
      computeCurrentElapsedSeconds,
      onCompleteSession,
      onSyncFocusSession,
    ],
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

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(
      PREFS_STORAGE_KEY,
      JSON.stringify({ focusMinutes, breakMinutes, soundEnabled, adjustStyle }),
    );
  }, [focusMinutes, breakMinutes, soundEnabled, adjustStyle]);

  useEffect(() => {
    return () => {
      if (alarmIntervalRef.current !== null) {
        window.clearInterval(alarmIntervalRef.current);
      }
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        void audioCtxRef.current.close().catch(() => {});
      }
    };
  }, []);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      if (endTimeRef.current === null) return;
      const nowMs = Date.now();
      const remaining = Math.max(
        0,
        Math.ceil((endTimeRef.current - nowMs) / 1000),
      );

      if (mode === 'focus' && activeSegmentStartMsRef.current !== null) {
        const elapsed =
          accumulatedSecondsRef.current +
          Math.max(0, Math.floor((nowMs - activeSegmentStartMsRef.current) / 1000));
        setLiveElapsedSeconds((prev) => (prev !== elapsed ? elapsed : prev));
        if (
          activeSessionIdRef.current &&
          onSyncFocusSession &&
          elapsed - lastSyncedSecRef.current >= 15
        ) {
          lastSyncedSecRef.current = elapsed;
          void onSyncFocusSession(
            activeSessionIdRef.current,
            elapsed,
            activeTaskId || null,
          );
        }
      }

      if (remaining <= 0) {
        window.clearInterval(id);
        endTimeRef.current = null;
        setSecondsLeft(0);
        setRunning(false);
        setHasStarted(false);
        if (mode === 'focus') {
          void flushActiveFocusSession(true);
        }
        triggerAlarm(mode);
        return;
      }
      setSecondsLeft((prev) => (prev !== remaining ? remaining : prev));
    }, 250);
    return () => window.clearInterval(id);
  }, [
    running,
    mode,
    activeTaskId,
    flushActiveFocusSession,
    onSyncFocusSession,
    triggerAlarm,
  ]);

  const mins = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const secs = String(secondsLeft % 60).padStart(2, '0');
  const timeText = `${mins}:${secs}`;

  useEffect(() => {
    onStatusChange?.({
      running,
      hasStarted,
      alarming: alarmMessage !== null,
      timeText,
      mode,
    });
  }, [running, hasStarted, alarmMessage, timeText, mode, onStatusChange]);

  if (!open) return null;

  const selectedTask = tasks.find((t) => t.id === activeTaskId);
  const currentTargetMinutes = mode === 'focus' ? focusMinutes : breakMinutes;
  const maxMinutes = mode === 'focus' ? 240 : 60;
  const canAdjustTime = !running && !hasStarted;

  function setTargetMinutes(nextRaw: number) {
    const next = clampMinutes(nextRaw, 1, maxMinutes);
    if (mode === 'focus') {
      setFocusMinutes(next);
    } else {
      setBreakMinutes(next);
    }
    setSecondsLeft(next * 60);
  }

  function switchMode(next: 'focus' | 'break') {
    stopAlarm();
    if (mode === 'focus' && (running || hasStarted)) {
      void flushActiveFocusSession(true);
    }
    endTimeRef.current = null;
    setRunning(false);
    setHasStarted(false);
    setMode(next);
    setSecondsLeft((next === 'focus' ? focusMinutes : breakMinutes) * 60);
  }

  async function handleTogglePlay() {
    stopAlarm();
    ensureAudioContext();
    if (!running) {
      if (mode === 'focus' && selectedTask && selectedTask.progress === 'TODO') {
        await onStartTaskProgress(selectedTask.id, 'IN_PROGRESS');
      }
      const startSeconds =
        secondsLeft === 0 ? currentTargetMinutes * 60 : secondsLeft;
      if (secondsLeft === 0) {
        setSecondsLeft(startSeconds);
      }
      const nowMs = Date.now();
      endTimeRef.current = nowMs + startSeconds * 1000;
      if (mode === 'focus') {
        activeSegmentStartMsRef.current = nowMs;
        if (!activeSessionIdRef.current) {
          const startDate = new Date(nowMs);
          setSessionStartLabel(
            `${String(startDate.getHours()).padStart(2, '0')}:${String(startDate.getMinutes()).padStart(2, '0')}`,
          );
          if (onStartFocusSession) {
            const sessionId = await onStartFocusSession(activeTaskId || null);
            if (sessionId) {
              activeSessionIdRef.current = sessionId;
            }
          }
        }
      }
      setHasStarted(true);
      setRunning(true);
    } else {
      if (endTimeRef.current !== null) {
        const remaining = Math.max(
          0,
          Math.ceil((endTimeRef.current - Date.now()) / 1000),
        );
        setSecondsLeft(remaining);
        endTimeRef.current = null;
      }
      if (mode === 'focus' && activeSegmentStartMsRef.current !== null) {
        accumulatedSecondsRef.current += Math.max(
          0,
          Math.floor((Date.now() - activeSegmentStartMsRef.current) / 1000),
        );
        activeSegmentStartMsRef.current = null;
        setLiveElapsedSeconds(accumulatedSecondsRef.current);
        void flushActiveFocusSession(false);
      }
      setRunning(false);
    }
  }

  function handleReset() {
    stopAlarm();
    if (mode === 'focus' && (running || hasStarted)) {
      void flushActiveFocusSession(true);
    }
    endTimeRef.current = null;
    setRunning(false);
    setHasStarted(false);
    setSecondsLeft(currentTargetMinutes * 60);
  }

  function handleTestBell() {
    const ctx = ensureAudioContext();
    if (ctx) {
      playBellChime(ctx);
    }
  }

  return (
    <div className="animate-modal-in fixed inset-x-3 bottom-20 z-40 mx-auto max-h-[calc(100dvh-6.5rem)] w-auto max-w-sm overflow-y-auto rounded-2xl border border-slate-200 bg-[var(--surface-card)] p-4 shadow-xl sm:inset-x-auto sm:right-4 sm:bottom-20 sm:w-84 md:bottom-5 dark:border-slate-800 dark:bg-slate-900">
      <div className="mb-3 flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
          <Timer className="h-4 w-4 text-blue-600 dark:text-blue-400" strokeWidth={2} />
          Pomodoro Tập trung
        </span>
        <div className="flex items-center gap-1">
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
            mode === 'focus'
              ? 'bg-blue-600 text-white'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
          }`}
        >
          <Timer className="h-3.5 w-3.5" strokeWidth={1.75} />
          {focusMinutes} phút
        </button>
        <button
          type="button"
          onClick={() => switchMode('break')}
          className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-medium transition-colors ${
            mode === 'break'
              ? 'bg-emerald-600 text-white'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
          }`}
        >
          <Coffee className="h-3.5 w-3.5" strokeWidth={1.75} />
          Nghỉ {breakMinutes} phút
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
            key={mode}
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
        value={activeTaskId}
        onChange={(e) => onSelectTaskId(e.target.value)}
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

      {mode === 'focus' && sessionStartLabel && (
        <p className="mb-2.5 text-center text-[11px] text-slate-500 dark:text-slate-400">
          Bắt đầu lúc <strong className="text-slate-700 dark:text-slate-200">{sessionStartLabel}</strong> · Đã ghi nhận{' '}
          <strong className="font-mono text-blue-600 dark:text-blue-400">
            {String(Math.floor(liveElapsedSeconds / 60)).padStart(2, '0')}:
            {String(liveElapsedSeconds % 60).padStart(2, '0')}
          </strong>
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
          ) : (
            <>
              <Play className="h-4 w-4" strokeWidth={2} />
              Bắt đầu
            </>
          )}
        </button>

        {mode === 'focus' && (running || hasStarted) && (
          <button
            type="button"
            title="Lưu thời gian đã tập trung từ lúc ấn Bắt đầu"
            onClick={async () => {
              stopAlarm();
              endTimeRef.current = null;
              setRunning(false);
              setHasStarted(false);
              await flushActiveFocusSession(true);
              setSecondsLeft(focusMinutes * 60);
            }}
            className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 py-2 text-xs font-medium text-emerald-700 hover:bg-emerald-100 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300"
          >
            <Check className="h-4 w-4" strokeWidth={2} />
            Lưu
          </button>
        )}
      </div>
    </div>
  );
}
