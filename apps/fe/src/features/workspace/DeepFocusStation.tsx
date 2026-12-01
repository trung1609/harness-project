'use client';

import {
  Check,
  CheckSquare,
  CloudRain,
  Coffee,
  FileText,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Plus,
  Radio,
  RotateCcw,
  Square,
  Timer,
  Volume2,
  VolumeX,
  Wind,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { NoteItem } from '../notes/notes-api';
import type { TaskItem } from '../tasks/tasks-api';
import { stripHtmlPreview } from '../tasks/workspace-helpers';
import type { AmbientAudioPrefs, AmbientSoundMode } from './ambient-audio';
import type { TimerMode } from './focus-timer-state';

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
}

const SOUND_OPTIONS: Array<{
  id: AmbientSoundMode;
  label: string;
  desc: string;
}> = [
  { id: 'off', label: 'Tắt âm', desc: 'Yên tĩnh tuyệt đối' },
  { id: 'white_noise', label: 'White noise', desc: 'Tiếng ồn trắng êm dịu' },
  { id: 'light_rain', label: 'Mưa nhẹ', desc: 'Tiếng mưa rơi thư giãn' },
];

function formatMmSs(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const m = String(Math.floor(safe / 60)).padStart(2, '0');
  const s = String(safe % 60).padStart(2, '0');
  return `${m}:${s}`;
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
}: DeepFocusStationProps) {
  const [notesState, setNotesState] = useState<{
    taskId: string;
    items: NoteItem[];
  }>({ taskId: '', items: [] });
  const [quickNoteTitle, setQuickNoteTitle] = useState('');
  const [quickNoteBody, setQuickNoteBody] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [showQuickNoteForm, setShowQuickNoteForm] = useState(false);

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
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        onClose();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const totalSlotsSeconds = (viewMode === 'focus' ? focusMinutes : breakMinutes) * 60;
  const progressPct =
    totalSlotsSeconds > 0
      ? Math.min(100, Math.max(0, ((totalSlotsSeconds - secondsLeft) / totalSlotsSeconds) * 100))
      : 0;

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
      }
    } finally {
      setSavingNote(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Không gian Tập trung sâu"
      className="fixed inset-0 z-50 flex flex-col bg-slate-50/95 backdrop-blur-md dark:bg-slate-950/95"
    >
      {/* Top Bar */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-[var(--surface-card)] px-4 py-3 sm:px-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-600 text-white">
            <Maximize2 className="h-4 w-4" strokeWidth={2} />
          </span>
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Không gian Tập trung sâu
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Thu nhỏ về widget vẫn giữ nguyên đồng hồ và âm thanh nền
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {ambientPlaying && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-medium text-blue-700 dark:border-blue-800 dark:bg-blue-950/70 dark:text-blue-300">
              <Radio className="h-3.5 w-3.5 animate-pulse" strokeWidth={2} />
              {ambientPrefs.mode === 'light_rain' ? 'Đang phát Mưa nhẹ' : 'Đang phát White noise'}
            </span>
          )}
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <Minimize2 className="h-3.5 w-3.5" strokeWidth={2} />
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
      </header>

      {/* Main Content */}
      <main className="mx-auto grid w-full max-w-6xl flex-1 gap-5 overflow-y-auto p-4 sm:p-6 lg:grid-cols-[1.1fr_0.9fr]">
        {/* Left: Timer + Ambient Sound Controller */}
        <section className="flex flex-col justify-between gap-5 rounded-3xl border border-slate-200 bg-[var(--surface-card)] p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div>
            <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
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
                  Nghỉ ngơi ({breakMinutes}p)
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

            <div className="my-6 text-center">
              <p className="font-mono text-6xl font-bold tracking-tight text-slate-900 sm:text-7xl dark:text-slate-50">
                {formatMmSs(secondsLeft)}
              </p>
              <div className="mx-auto mt-4 h-2 w-full max-w-md overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    viewMode === 'focus' ? 'bg-blue-600' : 'bg-emerald-500'
                  }`}
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>

            <div className="mb-6 flex items-center justify-center gap-3">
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
                  onClick={onSaveFocus}
                  className="inline-flex items-center gap-1.5 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300"
                >
                  <Check className="h-4 w-4" strokeWidth={2} />
                  Lưu phiên
                </button>
              )}
            </div>
          </div>

          {/* Ambient Audio Panel */}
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

            <div className="grid grid-cols-3 gap-2">
              {SOUND_OPTIONS.map((opt) => {
                const active = ambientPrefs.mode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangeAmbientPrefs({ mode: opt.id })}
                    className={`flex flex-col items-start rounded-xl border p-2.5 text-left transition-all ${
                      active
                        ? 'border-blue-600 bg-blue-50 text-blue-800 ring-1 ring-blue-600/20 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-200'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-blue-300 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                    }`}
                  >
                    <span className="mb-1 flex items-center gap-1.5 text-xs font-semibold">
                      {opt.id === 'white_noise' && <Wind className="h-3.5 w-3.5" strokeWidth={2} />}
                      {opt.id === 'light_rain' && <CloudRain className="h-3.5 w-3.5" strokeWidth={2} />}
                      {opt.id === 'off' && <VolumeX className="h-3.5 w-3.5" strokeWidth={2} />}
                      {opt.label}
                    </span>
                    <span className="text-[10px] opacity-75">{opt.desc}</span>
                  </button>
                );
              })}
            </div>

            <div className="mt-3 flex items-center gap-3">
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Âm lượng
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

        {/* Right: Active Task + Subtasks + Linked Notes */}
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
      </main>
    </div>
  );
}
