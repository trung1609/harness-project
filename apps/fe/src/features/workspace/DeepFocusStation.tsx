'use client';

import {
  AlertTriangle,
  Bell,
  BellOff,
  BellRing,
  Check,
  CheckCircle2,
  CheckSquare,
  CloudRain,
  Coffee,
  FileText,
  Flame,
  Maximize2,
  Minimize2,
  Minus,
  Music,
  Pause,
  Play,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  Shrink,
  Sliders,
  Square,
  Target,
  Timer,
  Volume2,
  VolumeX,
  Waves,
  Wind,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { NoteItem } from '../notes/notes-api';
import type { TaskItem } from '../tasks/tasks-api';
import { stripHtmlPreview } from '../tasks/workspace-helpers';
import {
  DEFAULT_MIXER_LEVELS,
  sanitizeMixerLevels,
  type AmbientAudioPrefs,
  type AmbientChannelKey,
  type AmbientSoundMode,
} from './ambient-audio';
import { FocusBreakGuide } from './FocusBreakGuide';
import {
  FOCUS_MEDIA_VISIBLE_KEY,
  type SavedFocusMediaItem,
} from './focus-media-links';
import { FocusMediaPanel } from './FocusMediaPanel';
import type { TimerMode } from './focus-timer-state';
import { WheelMinutePicker, type TimerAdjustStyle } from './WheelMinutePicker';

const SESSION_GOAL_STORAGE_KEY = 'notebook_focus_session_goal';

interface WrapUpSummary {
  id: number;
  elapsedSeconds: number;
  taskId: string;
}

interface DeepFocusStationProps {
  open: boolean;
  onClose: () => void;
  tasks: TaskItem[];
  activeTaskId: string;
  onSelectTaskId: (id: string) => void;
  viewMode: TimerMode;
  onSwitchMode: (mode: TimerMode) => void;
  secondsLeft: number;
  running: boolean;
  hasStarted: boolean;
  liveElapsedSeconds: number;
  focusMinutes: number;
  breakMinutes: number;
  onTogglePlay: () => void;
  onReset: () => void;
  onSaveFocus: () => void;
  ambientPrefs: AmbientAudioPrefs;
  ambientPlaying: boolean;
  onChangeAmbientPrefs: (patch: Partial<AmbientAudioPrefs>) => void;
  onLoadTaskNotes?: (taskId: string) => Promise<NoteItem[]>;
  onToggleSubtask?: (taskId: string, subtaskId: string, isDone: boolean) => Promise<void>;
  onQuickCreateLinkedNote?: (taskId: string, title: string, body: string) => Promise<NoteItem | null>;
  onCompleteTask?: (taskId: string) => Promise<void>;
  alarmMessage?: string | null;
  onStopAlarm?: () => void;
  dndEnabled?: boolean;
  suppressedNotificationsCount?: number;
  onToggleDnd?: () => void;
  autoCycle?: boolean;
  onToggleAutoCycle?: () => void;
  completedFocusCycles?: number;
  longBreakMinutes?: number;
  adjustStyle?: TimerAdjustStyle;
  onChangeAdjustStyle?: (style: TimerAdjustStyle) => void;
  onChangeTargetMinutes?: (minutes: number) => void;
  todayFocusMinutes?: number;
  dailyFocusGoalMinutes?: number;
  onUpdateDailyFocusGoal?: (minutes: number) => void;
  wrapUpSummary?: WrapUpSummary | null;
  onDismissWrapUp?: () => void;
  onExternalMediaChange?: (media: SavedFocusMediaItem | null) => void;
}

const SOUND_PRESETS: Array<{
  id: AmbientSoundMode;
  label: string;
  desc: string;
}> = [
  { id: 'off', label: 'Tắt âm', desc: 'Yên tĩnh tuyệt đối' },
  { id: 'white_noise', label: 'White noise', desc: 'Tiếng ồn trắng êm dịu' },
  { id: 'light_rain', label: 'Mưa nhẹ', desc: 'Tiếng mưa rơi thư giãn' },
  { id: 'fireplace', label: 'Lò sưởi', desc: 'Củi cháy ấm áp' },
  { id: 'ocean', label: 'Sóng biển', desc: 'Sóng rì rào êm ả' },
  { id: 'cafe', label: 'Quán cà phê', desc: 'Không gian làm việc nhẹ' },
  { id: 'mixer', label: 'Trộn âm (Mixer)', desc: 'Phối nhiều lớp âm thanh' },
];

const MIXER_CHANNELS: Array<{ key: AmbientChannelKey; label: string }> = [
  { key: 'light_rain', label: 'Mưa nhẹ' },
  { key: 'fireplace', label: 'Lò sưởi' },
  { key: 'ocean', label: 'Sóng biển' },
  { key: 'cafe', label: 'Quán cà phê' },
  { key: 'white_noise', label: 'White noise' },
];

const WRAP_OUTCOMES = [
  { id: 'done', label: 'Hoàn thành mục tiêu' },
  { id: 'continue', label: 'Làm tiếp phiên sau' },
  { id: 'blocked', label: 'Còn vướng mắc' },
] as const;

function formatMmSs(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const m = String(Math.floor(safe / 60)).padStart(2, '0');
  const s = String(safe % 60).padStart(2, '0');
  return `${m}:${s}`;
}

function activeSoundBadgeLabel(mode: AmbientSoundMode): string {
  switch (mode) {
    case 'light_rain':
      return 'Đang phát Mưa nhẹ';
    case 'white_noise':
      return 'Đang phát White noise';
    case 'fireplace':
      return 'Đang phát Lò sưởi';
    case 'ocean':
      return 'Đang phát Sóng biển';
    case 'cafe':
      return 'Đang phát Quán cà phê';
    case 'mixer':
      return 'Đang phát Mixer âm thanh';
    default:
      return '';
  }
}

export function DeepFocusStation({
  open,
  onClose,
  tasks,
  activeTaskId,
  onSelectTaskId,
  viewMode,
  onSwitchMode,
  secondsLeft,
  running,
  hasStarted,
  liveElapsedSeconds,
  focusMinutes,
  breakMinutes,
  onTogglePlay,
  onReset,
  onSaveFocus,
  ambientPrefs,
  ambientPlaying,
  onChangeAmbientPrefs,
  onLoadTaskNotes,
  onToggleSubtask,
  onQuickCreateLinkedNote,
  onCompleteTask,
  alarmMessage = null,
  onStopAlarm,
  dndEnabled = true,
  suppressedNotificationsCount = 0,
  onToggleDnd,
  autoCycle = false,
  onToggleAutoCycle,
  completedFocusCycles = 0,
  longBreakMinutes = 15,
  adjustStyle,
  onChangeAdjustStyle,
  onChangeTargetMinutes,
  todayFocusMinutes = 0,
  dailyFocusGoalMinutes = 120,
  onUpdateDailyFocusGoal,
  wrapUpSummary = null,
  onDismissWrapUp,
  onExternalMediaChange,
}: DeepFocusStationProps) {
  const [notesState, setNotesState] = useState<{
    taskId: string;
    items: NoteItem[];
  }>({ taskId: '', items: [] });
  const [quickNoteTitle, setQuickNoteTitle] = useState('');
  const [quickNoteBody, setQuickNoteBody] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [showQuickNoteForm, setShowQuickNoteForm] = useState(false);
  const [inlineNotice, setInlineNotice] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(() =>
    typeof document !== 'undefined' ? Boolean(document.fullscreenElement) : false,
  );
  const [sessionGoal, setSessionGoal] = useState(() => {
    if (typeof window === 'undefined') return '';
    return window.localStorage.getItem(SESSION_GOAL_STORAGE_KEY) ?? '';
  });
  const [wrapOutcome, setWrapOutcome] = useState<'done' | 'continue' | 'blocked'>('done');
  const [wrapReflection, setWrapReflection] = useState('');
  const [savingWrapUp, setSavingWrapUp] = useState(false);
  const [tabAlertEnabled, setTabAlertEnabled] = useState(true);
  const [localAdjustStyle, setLocalAdjustStyle] = useState<TimerAdjustStyle>('stepper');
  const [showMediaPanel, setShowMediaPanel] = useState(() => {
    if (typeof window === 'undefined') return true;
    return window.localStorage.getItem(FOCUS_MEDIA_VISIBLE_KEY) !== '0';
  });
  const [activeExternalMedia, setActiveExternalMedia] =
    useState<SavedFocusMediaItem | null>(null);
  const [tabWarning, setTabWarning] = useState<{
    awaySeconds: number;
    awayCount: number;
  } | null>(null);

  const awayStartRef = useRef<number | null>(null);
  const awayCountRef = useRef(0);
  const lastSoundModeRef = useRef<Exclude<AmbientSoundMode, 'off'>>('light_rain');

  useEffect(() => {
    if (ambientPrefs.mode !== 'off') {
      lastSoundModeRef.current = ambientPrefs.mode;
    }
  }, [ambientPrefs.mode]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(SESSION_GOAL_STORAGE_KEY, sessionGoal);
    } catch {
      // Ignore storage quota issues.
    }
  }, [sessionGoal]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(
        FOCUS_MEDIA_VISIBLE_KEY,
        showMediaPanel ? '1' : '0',
      );
    } catch {
      // Ignore storage quota issues.
    }
  }, [showMediaPanel]);

  const selectedTask = tasks.find((t) => t.id === activeTaskId) ?? null;
  const linkedNotes =
    open && activeTaskId && notesState.taskId === activeTaskId
      ? notesState.items
      : [];
  const loadingNotes = Boolean(
    open && activeTaskId && onLoadTaskNotes && notesState.taskId !== activeTaskId,
  );

  useEffect(() => {
    if (!open || !activeTaskId || !onLoadTaskNotes) {
      return;
    }
    let cancelled = false;
    void onLoadTaskNotes(activeTaskId)
      .then((items) => {
        if (!cancelled) setNotesState({ taskId: activeTaskId, items });
      })
      .catch(() => {
        if (!cancelled) setNotesState({ taskId: activeTaskId, items: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [open, activeTaskId, onLoadTaskNotes]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    function syncFullscreen() {
      setIsFullscreen(Boolean(document.fullscreenElement));
    }
    syncFullscreen();
    document.addEventListener('fullscreenchange', syncFullscreen);
    return () => document.removeEventListener('fullscreenchange', syncFullscreen);
  }, []);

  useEffect(() => {
    if (!inlineNotice) return;
    const id = window.setTimeout(() => setInlineNotice(null), 2800);
    return () => window.clearTimeout(id);
  }, [inlineNotice]);

  // Tab-switch distraction alert while Focus timer is running inside Deep Focus
  useEffect(() => {
    if (!open || !tabAlertEnabled || viewMode !== 'focus' || !running) {
      awayStartRef.current = null;
      return;
    }
    function handleVisibilityChange() {
      if (document.visibilityState === 'hidden') {
        awayStartRef.current = Date.now();
      } else if (awayStartRef.current !== null) {
        const diffSec = Math.round((Date.now() - awayStartRef.current) / 1000);
        awayStartRef.current = null;
        if (diffSec >= 2) {
          awayCountRef.current += 1;
          setTabWarning({
            awaySeconds: diffSec,
            awayCount: awayCountRef.current,
          });
        }
      }
    }
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [open, running, tabAlertEnabled, viewMode]);

  const handleActiveMediaChange = useCallback(
    (media: SavedFocusMediaItem | null) => {
      setActiveExternalMedia(media);
      onExternalMediaChange?.(media);
    },
    [onExternalMediaChange],
  );

  const handleToggleBrowserFullscreen = useCallback(async () => {
    if (typeof document === 'undefined') return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen?.();
      } else {
        await document.documentElement.requestFullscreen?.();
      }
    } catch {
      // Ignore if browser rejects fullscreen request
    }
  }, []);

  const shortcutsRef = useRef({
    onClose,
    onTogglePlay,
    onReset,
    toggleFullscreen: handleToggleBrowserFullscreen,
    toggleMute: () => {
      if (ambientPrefs.mode === 'off') {
        onChangeAmbientPrefs({ mode: lastSoundModeRef.current });
      } else {
        onChangeAmbientPrefs({ mode: 'off' });
      }
    },
  });

  useEffect(() => {
    shortcutsRef.current = {
      onClose,
      onTogglePlay,
      onReset,
      toggleFullscreen: handleToggleBrowserFullscreen,
      toggleMute: () => {
        if (ambientPrefs.mode === 'off') {
          onChangeAmbientPrefs({ mode: lastSoundModeRef.current });
        } else {
          onChangeAmbientPrefs({ mode: 'off' });
        }
      },
    };
  }, [
    ambientPrefs.mode,
    handleToggleBrowserFullscreen,
    onChangeAmbientPrefs,
    onClose,
    onReset,
    onTogglePlay,
  ]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !document.fullscreenElement) {
        shortcutsRef.current.onClose();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        shortcutsRef.current.onTogglePlay();
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        shortcutsRef.current.toggleMute();
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        shortcutsRef.current.onReset();
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        void shortcutsRef.current.toggleFullscreen();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  const keepMediaAlive = Boolean(activeExternalMedia);
  if (!open && !keepMediaAlive) return null;

  const isLongBreakActive = completedFocusCycles > 0 && completedFocusCycles % 4 === 0;
  const effectiveBreakLabel = isLongBreakActive ? longBreakMinutes : breakMinutes;
  const totalSlotsSeconds = (viewMode === 'focus' ? focusMinutes : effectiveBreakLabel) * 60;
  const progressPct =
    totalSlotsSeconds > 0
      ? Math.min(100, Math.max(0, ((totalSlotsSeconds - secondsLeft) / totalSlotsSeconds) * 100))
      : 0;
  const minMinutes = viewMode === 'break' && isLongBreakActive ? 5 : 1;
  const maxMinutes = viewMode === 'focus' ? 240 : 60;
  const currentTargetMinutes = viewMode === 'focus' ? focusMinutes : effectiveBreakLabel;
  const canAdjustTime = !running && !hasStarted && Boolean(onChangeTargetMinutes);
  const activeAdjustStyle = adjustStyle ?? localAdjustStyle;
  const handleChangeAdjustStyle = onChangeAdjustStyle ?? setLocalAdjustStyle;
  const quickPresets =
    viewMode === 'focus'
      ? [15, 25, 30, 45, 60, 90]
      : isLongBreakActive
        ? [10, 15, 20, 30]
        : [5, 10, 15, 20];

  const liveTotalTodayMinutes =
    todayFocusMinutes + Math.floor(Math.max(0, liveElapsedSeconds) / 60);
  const goalPct =
    dailyFocusGoalMinutes > 0
      ? Math.min(100, Math.round((liveTotalTodayMinutes / dailyFocusGoalMinutes) * 100))
      : 0;

  const mixerLevels = sanitizeMixerLevels(ambientPrefs.mixer ?? DEFAULT_MIXER_LEVELS);
  const mixerHasActiveChannel = Object.values(mixerLevels).some((v) => v > 0);

  async function handleSaveQuickNote() {
    if (!selectedTask || !onQuickCreateLinkedNote || !quickNoteTitle.trim()) return;
    setSavingNote(true);
    try {
      const created = await onQuickCreateLinkedNote(
        selectedTask.id,
        quickNoteTitle.trim(),
        quickNoteBody.trim(),
      );
      if (created) {
        setNotesState((prev) => ({
          taskId: selectedTask.id,
          items: [created, ...(prev.taskId === selectedTask.id ? prev.items : [])],
        }));
        setQuickNoteTitle('');
        setQuickNoteBody('');
        setShowQuickNoteForm(false);
        setInlineNotice('Đã lưu và liên kết ghi chú mới.');
      }
    } finally {
      setSavingNote(false);
    }
  }

  async function handleSaveWrapUpNote() {
    if (!wrapUpSummary) return;
    const targetTask = tasks.find((t) => t.id === (wrapUpSummary.taskId || activeTaskId));
    if (!targetTask || !onQuickCreateLinkedNote) return;
    setSavingWrapUp(true);
    try {
      const mins = Math.max(1, Math.round(wrapUpSummary.elapsedSeconds / 60));
      const outcomeLabel =
        WRAP_OUTCOMES.find((o) => o.id === wrapOutcome)?.label ?? 'Hoàn thành';
      const lines = [
        `Thời lượng: ${mins} phút`,
        sessionGoal.trim() ? `Mục tiêu phiên: ${sessionGoal.trim()}` : '',
        `Kết quả: ${outcomeLabel}`,
        wrapReflection.trim() ? `Ghi chú cuối phiên: ${wrapReflection.trim()}` : '',
      ].filter(Boolean);
      const created = await onQuickCreateLinkedNote(
        targetTask.id,
        `Tổng kết tập trung: ${targetTask.title}`,
        lines.join('\n'),
      );
      if (created) {
        if (targetTask.id === activeTaskId) {
          setNotesState((prev) => ({
            taskId: targetTask.id,
            items: [created, ...(prev.taskId === targetTask.id ? prev.items : [])],
          }));
        }
        setWrapReflection('');
        onDismissWrapUp?.();
        setInlineNotice('Đã lưu tổng kết phiên vào ghi chú công việc.');
      }
    } finally {
      setSavingWrapUp(false);
    }
  }

  async function handleMarkDoneFromWrapUp() {
    if (!wrapUpSummary) return;
    const targetId = wrapUpSummary.taskId || activeTaskId;
    if (!targetId || !onCompleteTask) return;
    setSavingWrapUp(true);
    try {
      await onCompleteTask(targetId);
      setInlineNotice('Đã đánh dấu công việc hoàn thành!');
      onDismissWrapUp?.();
    } finally {
      setSavingWrapUp(false);
    }
  }

  const wrapTargetTask = wrapUpSummary
    ? tasks.find((t) => t.id === (wrapUpSummary.taskId || activeTaskId)) ?? null
    : null;

  return (
    <div
      role={open ? 'dialog' : undefined}
      aria-modal={open ? true : undefined}
      aria-label={open ? 'Không gian Tập trung sâu' : undefined}
      aria-hidden={!open || undefined}
      className={
        open
          ? 'fixed inset-0 z-50 flex flex-col bg-slate-50/95 backdrop-blur-md dark:bg-slate-950/95'
          : 'pointer-events-none fixed -left-[9999px] top-0 h-[240px] w-[360px] overflow-hidden opacity-0'
      }
    >
      {/* Top Bar */}
      {open ? (
        <header className="border-b border-slate-200 bg-[var(--surface-card)] px-4 py-3 sm:px-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-600 text-white">
              <Maximize2 className="h-4 w-4" strokeWidth={2} />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Không gian Tập trung sâu
                </h2>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  Chu kỳ {completedFocusCycles % 4}/4
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Thu nhỏ về widget vẫn giữ nguyên đồng hồ và âm thanh nền
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {ambientPlaying && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-medium text-blue-700 dark:border-blue-800 dark:bg-blue-950/70 dark:text-blue-300">
                <Radio className="h-3.5 w-3.5 animate-pulse" strokeWidth={2} />
                {activeSoundBadgeLabel(ambientPrefs.mode)}
              </span>
            )}

            <button
              type="button"
              onClick={() => setShowMediaPanel((v) => !v)}
              aria-pressed={showMediaPanel}
              title={
                showMediaPanel
                  ? 'Ẩn khung nhạc (nhạc vẫn chạy ngầm)'
                  : 'Hiện khung nhạc YouTube / Spotify'
              }
              className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                showMediaPanel || activeExternalMedia
                  ? 'border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300'
                  : 'border-slate-200 bg-[var(--surface-card)] text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              <Music className="h-3.5 w-3.5" strokeWidth={2} />
              <span>Nhạc ngoài</span>
              {!showMediaPanel && activeExternalMedia && (
                <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700 dark:bg-blue-900/70 dark:text-blue-200">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-blue-600 dark:bg-blue-400" />
                  Đang phát
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => onToggleAutoCycle?.()}
              aria-pressed={autoCycle}
              title="Tự chuyển Tập trung ↔ Nghỉ ngơi (sau 4 chu kỳ sẽ nghỉ dài 15 phút)"
              className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                autoCycle
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                  : 'border-slate-200 bg-[var(--surface-card)] text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              <RefreshCw className="h-3.5 w-3.5" strokeWidth={2} />
              <span>{autoCycle ? 'Tự chuyển: Bật' : 'Tự chuyển: Tắt'}</span>
            </button>

            <button
              type="button"
              onClick={() => setTabAlertEnabled((v) => !v)}
              aria-pressed={tabAlertEnabled}
              title="Nhắc nhẹ nếu rời tab trình duyệt trong lúc tập trung"
              className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                tabAlertEnabled
                  ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-300'
                  : 'border-slate-200 bg-[var(--surface-card)] text-slate-500 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400'
              }`}
            >
              <AlertTriangle className="h-3.5 w-3.5" strokeWidth={2} />
              <span className="hidden md:inline">
                {tabAlertEnabled ? 'Cảnh báo rời tab' : 'Tắt nhắc rời tab'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onToggleDnd?.()}
              aria-pressed={dndEnabled}
              title={
                dndEnabled
                  ? 'Đang bật Không làm phiền (tắt thông báo nổi & nhắc việc nền)'
                  : 'Đang tắt Không làm phiền (nhấn để bật lại)'
              }
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${
                dndEnabled
                  ? 'border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300'
                  : 'border-slate-200 bg-[var(--surface-card)] text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {dndEnabled ? (
                <BellOff className="h-3.5 w-3.5" strokeWidth={2} />
              ) : (
                <Bell className="h-3.5 w-3.5" strokeWidth={2} />
              )}
              <span>{dndEnabled ? 'Không làm phiền: Bật' : 'Không làm phiền: Tắt'}</span>
              {dndEnabled && suppressedNotificationsCount > 0 && (
                <span className="rounded-full bg-blue-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                  {suppressedNotificationsCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => void handleToggleBrowserFullscreen()}
              title={isFullscreen ? 'Thoát chế độ toàn màn hình trình duyệt (F)' : 'Phóng to toàn màn hình trình duyệt (F)'}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-[var(--surface-card)] px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              {isFullscreen ? (
                <>
                  <Minimize2 className="h-3.5 w-3.5" strokeWidth={2} />
                  <span className="hidden sm:inline">Thoát toàn màn hình</span>
                </>
              ) : (
                <>
                  <Maximize2 className="h-3.5 w-3.5" strokeWidth={2} />
                  <span className="hidden sm:inline">Toàn màn hình</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-[var(--surface-card)] px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Shrink className="h-3.5 w-3.5" strokeWidth={2} />
              Thu nhỏ
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng không gian tập trung"
              className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
            >
              <X className="h-4 w-4" strokeWidth={2} />
            </button>
          </div>
        </div>

        {/* Daily Focus Goal Progress Strip */}
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-2.5 dark:border-slate-800/80">
          <div className="flex min-w-0 flex-1 items-center gap-2 sm:min-w-[220px] sm:gap-3">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300">
              <Target className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" strokeWidth={2} />
              Mục tiêu hôm nay:{' '}
              <strong className="font-mono text-slate-900 dark:text-slate-100">
                {liveTotalTodayMinutes}/{dailyFocusGoalMinutes}p
              </strong>
              <span className="text-slate-400">({goalPct}%)</span>
            </span>
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-blue-600 transition-all duration-300"
                style={{ width: `${goalPct}%` }}
              />
            </div>
          </div>
          {onUpdateDailyFocusGoal && (
            <div className="flex items-center gap-1 text-[11px] text-slate-500">
              <span>Đích ngày:</span>
              <button
                type="button"
                aria-label="Giảm mục tiêu 15 phút"
                disabled={dailyFocusGoalMinutes <= 15}
                onClick={() => onUpdateDailyFocusGoal(Math.max(15, dailyFocusGoalMinutes - 15))}
                className="rounded border border-slate-200 px-1.5 py-0.5 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                -15p
              </button>
              <button
                type="button"
                aria-label="Tăng mục tiêu 15 phút"
                disabled={dailyFocusGoalMinutes >= 720}
                onClick={() => onUpdateDailyFocusGoal(Math.min(720, dailyFocusGoalMinutes + 15))}
                className="rounded border border-slate-200 px-1.5 py-0.5 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                +15p
              </button>
            </div>
          )}
        </div>
      </header>
      ) : null}

      {/* Main Content */}
      <main
        className={`mx-auto grid w-full flex-1 gap-5 overflow-y-auto p-4 sm:p-6 ${
          showMediaPanel
            ? 'max-w-[1520px] lg:grid-cols-[1.05fr_0.95fr] xl:grid-cols-[1fr_0.85fr_1.05fr]'
            : 'max-w-6xl lg:grid-cols-[1.15fr_0.85fr]'
        }`}
      >
        {/* Left: Session Goal + Timer + Break Guide + Ambient Sound Mixer */}
        {open ? (
        <section className="flex flex-col justify-between gap-4 rounded-3xl border border-slate-200 bg-[var(--surface-card)] p-4 shadow-sm sm:p-6 dark:border-slate-800 dark:bg-slate-900">
          <div>
            {/* 1-Line Session Goal */}
            <div className="mb-4 flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/60">
              <Target className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" strokeWidth={2} />
              <input
                type="text"
                value={sessionGoal}
                onChange={(e) => setSessionGoal(e.target.value)}
                maxLength={140}
                placeholder="Mục tiêu 1 dòng cho phiên này (ví dụ: Hoàn thành báo cáo mục 2)..."
                aria-label="Mục tiêu 1 dòng cho phiên tập trung"
                className="w-full bg-transparent text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-slate-100"
              />
              {sessionGoal && (
                <button
                  type="button"
                  aria-label="Xóa mục tiêu phiên"
                  onClick={() => setSessionGoal('')}
                  className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-300"
                >
                  <X className="h-3.5 w-3.5" strokeWidth={2} />
                </button>
              )}
            </div>

            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-slate-800 dark:bg-slate-950">
                <button
                  type="button"
                  onClick={() => onSwitchMode('focus')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    viewMode === 'focus'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                  }`}
                >
                  <Timer className="h-3.5 w-3.5" strokeWidth={2} />
                  Tập trung ({focusMinutes}p)
                </button>
                <button
                  type="button"
                  onClick={() => onSwitchMode('break')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    viewMode === 'break'
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                  }`}
                >
                  <Coffee className="h-3.5 w-3.5" strokeWidth={2} />
                  {isLongBreakActive
                    ? `Nghỉ dài (${longBreakMinutes}p)`
                    : `Nghỉ ngơi (${breakMinutes}p)`}
                </button>
              </div>

              {viewMode === 'focus' && hasStarted && (
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Đã tập trung:{' '}
                  <strong className="font-mono text-blue-600 dark:text-blue-400">
                    {formatMmSs(liveElapsedSeconds)}
                  </strong>
                </span>
              )}
            </div>

            {tabWarning && (
              <div className="mb-3 flex items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50/90 px-3.5 py-2 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-200">
                <span className="flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" strokeWidth={2} />
                  Bạn vừa rời màn hình {tabWarning.awaySeconds} giây (lần {tabWarning.awayCount}) — quay lại mục tiêu nhé!
                </span>
                <button
                  type="button"
                  onClick={() => setTabWarning(null)}
                  className="rounded-lg px-2 py-0.5 text-[11px] font-medium hover:bg-amber-100 dark:hover:bg-amber-900/50"
                >
                  Đã hiểu
                </button>
              </div>
            )}

            <div className="my-5 text-center">
              {alarmMessage && (
                <div className="mx-auto mb-4 flex max-w-md items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/60 dark:text-amber-200">
                  <span className="flex items-center gap-2">
                    <BellRing className="h-4 w-4 shrink-0 animate-bounce text-amber-600 dark:text-amber-400" strokeWidth={2} />
                    {alarmMessage}
                  </span>
                  {onStopAlarm && (
                    <button
                      type="button"
                      onClick={onStopAlarm}
                      className="shrink-0 rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-700"
                    >
                      Tắt chuông
                    </button>
                  )}
                </div>
              )}

              {inlineNotice && (
                <div className="mx-auto mb-3 inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/60 dark:text-emerald-300">
                  <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
                  {inlineNotice}
                </div>
              )}

              {canAdjustTime && (
                <div className="mb-3 flex items-center justify-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleChangeAdjustStyle('stepper')}
                    className={`rounded-full px-3 py-1 text-[11px] font-medium transition-colors ${
                      activeAdjustStyle === 'stepper'
                        ? 'bg-blue-50 text-blue-700 ring-1 ring-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:ring-blue-800'
                        : 'text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
                    }`}
                  >
                    Nút + / -
                  </button>
                  <button
                    type="button"
                    onClick={() => handleChangeAdjustStyle('wheel')}
                    className={`rounded-full px-3 py-1 text-[11px] font-medium transition-colors ${
                      activeAdjustStyle === 'wheel'
                        ? 'bg-blue-50 text-blue-700 ring-1 ring-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:ring-blue-800'
                        : 'text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
                    }`}
                  >
                    Cuộn kiểu iPhone
                  </button>
                </div>
              )}

              {canAdjustTime && activeAdjustStyle === 'wheel' ? (
                <div className="mx-auto max-w-[260px] py-1">
                  <WheelMinutePicker
                    key={viewMode}
                    min={minMinutes}
                    max={maxMinutes}
                    value={currentTargetMinutes}
                    unitLabel="phút"
                    onChange={(next) => onChangeTargetMinutes?.(next)}
                  />
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-3">
                  {canAdjustTime && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        aria-label="Giảm 5 phút"
                        disabled={currentTargetMinutes <= minMinutes}
                        onClick={() =>
                          onChangeTargetMinutes?.(Math.max(minMinutes, currentTargetMinutes - 5))
                        }
                        className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 font-mono text-xs font-semibold text-slate-600 transition-all hover:border-blue-300 hover:bg-blue-50 hover:text-blue-600 active:scale-95 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-blue-700"
                      >
                        -5p
                      </button>
                      <button
                        type="button"
                        aria-label="Giảm 1 phút"
                        disabled={currentTargetMinutes <= minMinutes}
                        onClick={() => onChangeTargetMinutes?.(currentTargetMinutes - 1)}
                        className="flex h-11 w-11 items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-slate-700 transition-all hover:border-blue-300 hover:bg-blue-50 hover:text-blue-600 active:scale-95 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-blue-700"
                      >
                        <Minus className="h-5 w-5" strokeWidth={2.25} />
                      </button>
                    </div>
                  )}

                  <p className="min-w-[180px] font-mono text-6xl font-bold tracking-tight text-slate-900 sm:min-w-[220px] sm:text-7xl dark:text-slate-50">
                    {formatMmSs(secondsLeft)}
                  </p>

                  {canAdjustTime && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        aria-label="Tăng 1 phút"
                        disabled={currentTargetMinutes >= maxMinutes}
                        onClick={() => onChangeTargetMinutes?.(currentTargetMinutes + 1)}
                        className="flex h-11 w-11 items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-slate-700 transition-all hover:border-blue-300 hover:bg-blue-50 hover:text-blue-600 active:scale-95 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-blue-700"
                      >
                        <Plus className="h-5 w-5" strokeWidth={2.25} />
                      </button>
                      <button
                        type="button"
                        aria-label="Tăng 5 phút"
                        disabled={currentTargetMinutes >= maxMinutes}
                        onClick={() =>
                          onChangeTargetMinutes?.(Math.min(maxMinutes, currentTargetMinutes + 5))
                        }
                        className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 font-mono text-xs font-semibold text-slate-600 transition-all hover:border-blue-300 hover:bg-blue-50 hover:text-blue-600 active:scale-95 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-blue-700"
                      >
                        +5p
                      </button>
                    </div>
                  )}
                </div>
              )}

              {canAdjustTime && (
                <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5">
                  {quickPresets.map((preset) => {
                    const active = currentTargetMinutes === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => onChangeTargetMinutes?.(preset)}
                        className={`rounded-lg border px-2.5 py-1 font-mono text-xs font-medium transition-colors ${
                          active
                            ? viewMode === 'focus'
                              ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-300'
                              : 'border-emerald-600 bg-emerald-50 text-emerald-700 dark:border-emerald-500 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : 'border-slate-200 bg-white text-slate-600 hover:border-blue-300 hover:text-blue-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                        }`}
                      >
                        {preset}p
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="mx-auto mt-4 h-2 w-full max-w-md overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    viewMode === 'focus' ? 'bg-blue-600' : 'bg-emerald-500'
                  }`}
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>

            <div className="mb-3 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={onReset}
                aria-label="Đặt lại đồng hồ"
                className="rounded-2xl border border-slate-200 px-4 py-3 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <RotateCcw className="h-5 w-5" strokeWidth={1.75} />
              </button>
              <button
                type="button"
                onClick={onTogglePlay}
                className="inline-flex min-w-[180px] items-center justify-center gap-2 rounded-2xl bg-blue-600 px-6 py-3 text-sm font-semibold text-white shadow-sm hover:bg-blue-700"
              >
                {running ? (
                  <>
                    <Pause className="h-5 w-5" strokeWidth={2} />
                    Tạm dừng
                  </>
                ) : hasStarted ? (
                  <>
                    <Play className="h-5 w-5" strokeWidth={2} />
                    Tiếp tục
                  </>
                ) : (
                  <>
                    <Play className="h-5 w-5" strokeWidth={2} />
                    Bắt đầu phiên
                  </>
                )}
              </button>
              {viewMode === 'focus' && (running || hasStarted) && (
                <button
                  type="button"
                  onClick={() => {
                    onSaveFocus();
                    setInlineNotice('Đã lưu phiên tập trung.');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300"
                >
                  <Check className="h-4 w-4" strokeWidth={2} />
                  Lưu phiên
                </button>
              )}
            </div>

            {/* Keyboard shortcuts hint */}
            <p className="mb-4 text-center text-[11px] text-slate-400 dark:text-slate-500">
              Phím tắt:{' '}
              <kbd className="rounded border border-slate-200 bg-slate-100 px-1 py-0.5 font-mono text-[10px] text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                Space
              </kbd>{' '}
              Chạy/Dừng ·{' '}
              <kbd className="rounded border border-slate-200 bg-slate-100 px-1 py-0.5 font-mono text-[10px] text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                M
              </kbd>{' '}
              Âm thanh ·{' '}
              <kbd className="rounded border border-slate-200 bg-slate-100 px-1 py-0.5 font-mono text-[10px] text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                R
              </kbd>{' '}
              Đặt lại ·{' '}
              <kbd className="rounded border border-slate-200 bg-slate-100 px-1 py-0.5 font-mono text-[10px] text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                F
              </kbd>{' '}
              Toàn màn hình
            </p>

            {/* Quick Wrap-up card after finishing/saving a focus session */}
            {wrapUpSummary && (
              <div className="mb-4 rounded-2xl border border-blue-200 bg-blue-50/70 p-4 dark:border-blue-900/60 dark:bg-blue-950/40">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-900 dark:text-blue-200">
                    <CheckCircle2 className="h-4 w-4 text-blue-600 dark:text-blue-400" strokeWidth={2} />
                    Tổng kết nhanh phiên ({Math.max(1, Math.round(wrapUpSummary.elapsedSeconds / 60))} phút)
                  </span>
                  <button
                    type="button"
                    onClick={() => onDismissWrapUp?.()}
                    className="text-[11px] text-slate-500 hover:text-slate-700 dark:text-slate-400"
                  >
                    Bỏ qua
                  </button>
                </div>

                <div className="mb-2.5 flex flex-wrap gap-1.5">
                  {WRAP_OUTCOMES.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setWrapOutcome(opt.id)}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        wrapOutcome === opt.id
                          ? 'bg-blue-600 text-white'
                          : 'border border-blue-200 bg-white text-slate-700 hover:bg-blue-50 dark:border-blue-900 dark:bg-slate-900 dark:text-slate-300'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <input
                  type="text"
                  value={wrapReflection}
                  onChange={(e) => setWrapReflection(e.target.value)}
                  placeholder="Ghi 1 dòng kết quả hoặc điểm vướng mắc để nhớ lần sau..."
                  className="mb-2.5 w-full rounded-xl border border-blue-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-blue-900 dark:bg-slate-900 dark:text-slate-100"
                />

                <div className="flex flex-wrap items-center justify-end gap-2">
                  {wrapTargetTask && wrapTargetTask.progress !== 'DONE' && onCompleteTask && (
                    <button
                      type="button"
                      disabled={savingWrapUp}
                      onClick={() => void handleMarkDoneFromWrapUp()}
                      className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                    >
                      Đánh dấu xong công việc
                    </button>
                  )}
                  {wrapTargetTask && onQuickCreateLinkedNote ? (
                    <button
                      type="button"
                      disabled={savingWrapUp}
                      onClick={() => void handleSaveWrapUpNote()}
                      className="rounded-lg bg-blue-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                    >
                      {savingWrapUp ? 'Đang lưu...' : 'Lưu vào ghi chú công việc'}
                    </button>
                  ) : (
                    <span className="text-[11px] text-slate-500">
                      Chọn công việc bên phải nếu muốn lưu tổng kết thành ghi chú
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* Break Breathing & 20-20-20 Eye Guide */}
            {viewMode === 'break' && <FocusBreakGuide />}
          </div>

          {/* Ambient Audio & Mixer Panel */}
          <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-950/70">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {ambientPrefs.mode === 'off' ? (
                  <VolumeX className="h-4 w-4 text-slate-400" strokeWidth={2} />
                ) : (
                  <Volume2 className="h-4 w-4 text-blue-600 dark:text-blue-400" strokeWidth={2} />
                )}
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Âm thanh tập trung xuyên suốt
                </span>
              </div>

              <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={ambientPrefs.playDuringBreak}
                  onChange={(e) =>
                    onChangeAmbientPrefs({ playDuringBreak: e.target.checked })
                  }
                  className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                Phát cả trong giờ nghỉ
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {SOUND_PRESETS.map((opt) => {
                const active = ambientPrefs.mode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      if (opt.id === 'mixer' && !mixerHasActiveChannel) {
                        onChangeAmbientPrefs({
                          mode: 'mixer',
                          mixer: { ...DEFAULT_MIXER_LEVELS },
                        });
                      } else {
                        onChangeAmbientPrefs({ mode: opt.id });
                      }
                    }}
                    className={`flex flex-col items-start rounded-xl border p-2 text-left transition-all ${
                      opt.id === 'mixer' ? 'col-span-2 sm:col-span-2' : ''
                    } ${
                      active
                        ? 'border-blue-600 bg-blue-50 text-blue-800 ring-1 ring-blue-600/20 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-200'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-blue-300 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                    }`}
                  >
                    <span className="mb-0.5 flex items-center gap-1.5 text-[11px] font-semibold">
                      {opt.id === 'white_noise' && <Wind className="h-3.5 w-3.5" strokeWidth={2} />}
                      {opt.id === 'light_rain' && <CloudRain className="h-3.5 w-3.5" strokeWidth={2} />}
                      {opt.id === 'fireplace' && <Flame className="h-3.5 w-3.5" strokeWidth={2} />}
                      {opt.id === 'ocean' && <Waves className="h-3.5 w-3.5" strokeWidth={2} />}
                      {opt.id === 'cafe' && <Coffee className="h-3.5 w-3.5" strokeWidth={2} />}
                      {opt.id === 'mixer' && <Sliders className="h-3.5 w-3.5" strokeWidth={2} />}
                      {opt.id === 'off' && <VolumeX className="h-3.5 w-3.5" strokeWidth={2} />}
                      {opt.label}
                    </span>
                    <span className="line-clamp-1 text-[10px] opacity-75">{opt.desc}</span>
                  </button>
                );
              })}
            </div>

            {ambientPrefs.mode === 'mixer' && (
              <div className="mt-3 space-y-2 rounded-xl border border-blue-200/80 bg-white p-3 dark:border-blue-900/50 dark:bg-slate-900">
                <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                  Cân chỉnh từng lớp âm thanh (Mixer)
                </p>
                {MIXER_CHANNELS.map((ch) => (
                  <div key={ch.key} className="flex items-center gap-2.5">
                    <span className="w-24 shrink-0 text-[11px] text-slate-600 dark:text-slate-300">
                      {ch.label}
                    </span>
                    <input
                      type="range"
                      aria-label={`Âm lượng lớp ${ch.label}`}
                      min={0}
                      max={100}
                      value={mixerLevels[ch.key]}
                      onChange={(e) => {
                        onChangeAmbientPrefs({
                          mode: 'mixer',
                          mixer: {
                            ...mixerLevels,
                            [ch.key]: Number(e.target.value),
                          },
                        });
                      }}
                      className="h-1 flex-1 cursor-pointer accent-blue-600"
                    />
                    <span className="w-8 text-right font-mono text-[10px] text-slate-500">
                      {mixerLevels[ch.key]}%
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-3 flex items-center gap-3">
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Âm lượng tổng
              </span>
              <input
                type="range"
                aria-label="Âm lượng âm thanh nền"
                min={0}
                max={100}
                value={ambientPrefs.volume}
                onChange={(e) =>
                  onChangeAmbientPrefs({ volume: Number(e.target.value) })
                }
                className="h-1.5 flex-1 cursor-pointer accent-blue-600"
              />
              <span className="w-9 text-right font-mono text-xs font-semibold text-slate-700 dark:text-slate-200">
                {ambientPrefs.volume}%
              </span>
            </div>
          </div>
        </section>
        ) : null}

        {/* Right: Active Task + Subtasks + Linked Notes */}
        {open ? (
        <section className="flex flex-col gap-4 rounded-3xl border border-slate-200 bg-[var(--surface-card)] p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div>
            <label
              htmlFor="deep-focus-task-select"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400"
            >
              Công việc đang tập trung
            </label>
            <select
              id="deep-focus-task-select"
              value={activeTaskId}
              onChange={(e) => onSelectTaskId(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="">Tập trung tự do (không gắn công việc)</option>
              {tasks
                .filter((t) => t.progress !== 'DONE')
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title} ({t.startTime}–{t.endTime})
                  </option>
                ))}
            </select>
          </div>

          {selectedTask ? (
            <>
              {/* Subtasks Checklist */}
              <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50">
                <p className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                  <CheckSquare className="h-4 w-4 text-blue-600 dark:text-blue-400" strokeWidth={2} />
                  Checklist việc con ({selectedTask.subtasks?.filter((s) => s.isDone).length ?? 0}/
                  {selectedTask.subtasks?.length ?? 0})
                </p>
                {selectedTask.subtasks && selectedTask.subtasks.length > 0 ? (
                  <ul className="space-y-1.5">
                    {selectedTask.subtasks.map((sub) => (
                      <li key={sub.id}>
                        <button
                          type="button"
                          onClick={() =>
                            void onToggleSubtask?.(selectedTask.id, sub.id, !sub.isDone)
                          }
                          className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-xs hover:bg-white dark:hover:bg-slate-900"
                        >
                          {sub.isDone ? (
                            <Check className="h-4 w-4 shrink-0 text-emerald-600" strokeWidth={2.5} />
                          ) : (
                            <Square className="h-4 w-4 shrink-0 text-slate-400" strokeWidth={1.75} />
                          )}
                          <span
                            className={
                              sub.isDone
                                ? 'text-slate-400 line-through'
                                : 'text-slate-800 dark:text-slate-200'
                            }
                          >
                            {sub.title}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-slate-400">
                    Công việc này chưa có checklist việc con.
                  </p>
                )}
              </div>

              {/* Linked Notes */}
              <div className="flex flex-1 flex-col rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                    <FileText className="h-4 w-4 text-blue-600 dark:text-blue-400" strokeWidth={2} />
                    Ghi chú liên kết ({linkedNotes.length})
                  </p>
                  {onQuickCreateLinkedNote && (
                    <button
                      type="button"
                      onClick={() => setShowQuickNoteForm((v) => !v)}
                      className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/70 dark:text-blue-300"
                    >
                      <Plus className="h-3 w-3" strokeWidth={2} />
                      Ghi nhanh
                    </button>
                  )}
                </div>

                {showQuickNoteForm && (
                  <div className="mb-3 space-y-2 rounded-xl border border-blue-200 bg-white p-3 dark:border-blue-900 dark:bg-slate-900">
                    <input
                      type="text"
                      value={quickNoteTitle}
                      onChange={(e) => setQuickNoteTitle(e.target.value)}
                      placeholder="Tiêu đề ghi chú nhanh..."
                      className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    />
                    <textarea
                      rows={3}
                      value={quickNoteBody}
                      onChange={(e) => setQuickNoteBody(e.target.value)}
                      placeholder="Ý tưởng hoặc ghi chú trong phiên tập trung..."
                      className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowQuickNoteForm(false)}
                        className="rounded-lg px-2.5 py-1 text-xs text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        Hủy
                      </button>
                      <button
                        type="button"
                        disabled={savingNote || !quickNoteTitle.trim()}
                        onClick={() => void handleSaveQuickNote()}
                        className="rounded-lg bg-blue-600 px-3 py-1 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                      >
                        {savingNote ? 'Đang lưu...' : 'Lưu & liên kết'}
                      </button>
                    </div>
                  </div>
                )}

                {loadingNotes ? (
                  <p className="text-xs text-slate-400">Đang tải ghi chú liên kết...</p>
                ) : linkedNotes.length > 0 ? (
                  <div className="space-y-2 overflow-y-auto">
                    {linkedNotes.map((note) => (
                      <Link
                        key={note.id}
                        href={`/notes/${note.id}`}
                        className="block rounded-xl border border-slate-200 bg-white p-3 transition-colors hover:border-blue-400 dark:border-slate-800 dark:bg-slate-900"
                      >
                        <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {note.title}
                        </p>
                        <p className="mt-1 line-clamp-2 text-[11px] text-slate-500 dark:text-slate-400">
                          {stripHtmlPreview(note.body) || 'Ghi chú trống'}
                        </p>
                      </Link>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-400">
                    Chưa có ghi chú nào liên kết với công việc này.
                  </p>
                )}
              </div>
            </>
          ) : (
            <div className="flex flex-1 items-center justify-center rounded-2xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-400 dark:border-slate-800">
              Chọn một công việc ở trên để xem checklist và ghi chú liên kết ngay trong lúc tập trung.
            </div>
          )}
        </section>
        ) : null}

        {/* Third Column: External Music (kept mounted offscreen when hidden so audio continues) */}
        <FocusMediaPanel
          hidden={!open || !showMediaPanel}
          onHide={() => setShowMediaPanel(false)}
          onActiveMediaChange={handleActiveMediaChange}
        />
      </main>
    </div>
  );
}
