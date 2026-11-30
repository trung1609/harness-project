'use client';

import {
  CalendarDays,
  CheckSquare,
  Clock,
  ExternalLink,
  Link2,
  Pencil,
  Plus,
  Repeat,
  Square,
  Tag,
  Timer,
  Trash2,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { NoteItem } from '../notes/notes-api';
import { TagBadge } from '../tags/TagBadge';
import type { TagItem } from '../tags/tags-api';
import type { TaskItem, TaskProgress } from '../tasks/tasks-api';
import {
  formatDateTimeVi,
  formatDisplayDate,
  formatTaskStatusLabel,
  stripHtmlPreview,
} from '../tasks/workspace-helpers';
import { PROGRESS_OPTIONS, statusBadgeClass } from './ui-tokens';

interface TaskDetailDrawerProps {
  task: TaskItem | null;
  allNotes: NoteItem[];
  allTags?: TagItem[];
  linkedNotes: NoteItem[];
  loadingNotes: boolean;
  onClose: () => void;
  onProgressChange: (taskId: string, progress: TaskProgress) => void;
  onEdit: (task: TaskItem) => void;
  onDelete: (task: TaskItem) => void;
  onLinkNote: (taskId: string, noteId: string) => Promise<void>;
  onUnlinkNote: (taskId: string, noteId: string) => Promise<void>;
  onAttachTag?: (taskId: string, tagId: string) => Promise<void>;
  onDetachTag?: (taskId: string, tagId: string) => Promise<void>;
  onCreateSubtask?: (taskId: string, title: string) => Promise<void>;
  onToggleSubtask?: (
    taskId: string,
    subtaskId: string,
    isDone: boolean,
  ) => Promise<void>;
  onDeleteSubtask?: (taskId: string, subtaskId: string) => Promise<void>;
  onStartFocus?: (taskId: string) => void;
}

export function TaskDetailDrawer(props: TaskDetailDrawerProps) {
  if (!props.task) return null;
  return <TaskDetailDrawerContent key={props.task.id} {...props} task={props.task} />;
}

function TaskDetailDrawerContent({
  task,
  allNotes,
  allTags = [],
  linkedNotes,
  loadingNotes,
  onClose,
  onProgressChange,
  onEdit,
  onDelete,
  onLinkNote,
  onUnlinkNote,
  onAttachTag,
  onDetachTag,
  onCreateSubtask,
  onToggleSubtask,
  onDeleteSubtask,
  onStartFocus,
}: TaskDetailDrawerProps & { task: TaskItem }) {
  const [selectedNoteId, setSelectedNoteId] = useState('');
  const [newSubtaskTitle, setNewSubtaskTitle] = useState('');

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        onClose();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const availableNotes = allNotes.filter(
    (n) => !linkedNotes.some((ln) => ln.id === n.id),
  );

  return (
    <div
      className="animate-fade-in fixed inset-0 z-40 flex justify-end bg-slate-900/40 backdrop-blur-xs"
      onClick={onClose}
    >
      <aside
        role="dialog"
        aria-label={`Chi tiết công việc ${task.title}`}
        onClick={(e) => e.stopPropagation()}
        className="animate-drawer-in flex h-full w-full max-w-lg flex-col border-l border-slate-200 bg-[var(--surface-card)] shadow-2xl dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium ${statusBadgeClass(task.displayStatus)}`}
              >
                {formatTaskStatusLabel(task.displayStatus, task.lateDays)}
              </span>
              {task.seriesId && (
                <span className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-700 dark:border-blue-900/60 dark:bg-blue-950/60 dark:text-blue-300">
                  <Repeat className="h-3 w-3" strokeWidth={2} />
                  Lặp định kỳ
                </span>
              )}
            </div>
            <h2 className="mt-2 text-lg font-semibold text-slate-900 dark:text-slate-100">
              {task.title}
            </h2>
          </div>

          <button
            type="button"
            aria-label="Đóng chi tiết"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-5 w-5" strokeWidth={1.75} />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5">
          {/* Date & time metadata */}
          <div className="grid grid-cols-1 gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-sm sm:grid-cols-2 sm:gap-3 dark:border-slate-800 dark:bg-slate-950/50">
            <div className="flex items-center gap-2 text-slate-700 dark:text-slate-200">
              <CalendarDays className="h-4 w-4 text-blue-600 dark:text-blue-400" strokeWidth={1.75} />
              <span>{formatDisplayDate(task.scheduledDate)}</span>
            </div>
            <div className="flex items-center gap-2 text-slate-700 dark:text-slate-200">
              <Clock className="h-4 w-4 text-blue-600 dark:text-blue-400" strokeWidth={1.75} />
              <span>
                {task.startTime.slice(0, 5)} – {task.endTime.slice(0, 5)}
              </span>
            </div>
            {task.progress === 'DONE' && task.completedAt && (
              <div className="col-span-2 flex items-center gap-2 border-t border-slate-200/80 pt-2 text-xs text-emerald-700 dark:border-slate-800 dark:text-emerald-300">
                <span>
                  Đã hoàn thành lúc: <strong>{formatDateTimeVi(task.completedAt)}</strong>
                </span>
              </div>
            )}
          </div>

          {/* Progress selector */}
          <div>
            <p className="mb-2 text-xs font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
              Tiến độ thực hiện
            </p>
            <div className="grid grid-cols-3 gap-2">
              {PROGRESS_OPTIONS.map((opt) => {
                const active = task.progress === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => onProgressChange(task.id, opt.value)}
                    className={`rounded-xl border px-3 py-2 text-xs font-medium transition-all ${
                      active
                        ? `${opt.activeClass} border-transparent`
                        : 'border-slate-200 bg-[var(--surface-elevated)] text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                    }`}
                  >
                    {opt.fullLabel}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Tags */}
          {(onAttachTag || (task.tags && task.tags.length > 0)) && (
            <div>
              <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                <Tag className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" strokeWidth={2} />
                Thẻ phân loại
              </p>
              <div className="flex flex-wrap items-center gap-1.5">
                {(task.tags ?? []).map((tag) => (
                  <TagBadge
                    key={tag.id}
                    tag={tag}
                    onRemove={
                      onDetachTag
                        ? () => void onDetachTag(task.id, tag.id)
                        : undefined
                    }
                  />
                ))}
                {onAttachTag &&
                  allTags
                    .filter((t) => !(task.tags ?? []).some((x) => x.id === t.id))
                    .map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => void onAttachTag(task.id, t.id)}
                        className="inline-flex items-center gap-1 rounded-full border border-dashed border-slate-300 px-2 py-0.5 text-[11px] font-medium text-slate-500 hover:border-blue-400 hover:text-blue-600 dark:border-slate-700 dark:text-slate-400"
                      >
                        <Plus className="h-2.5 w-2.5" strokeWidth={2} />
                        {t.name}
                      </button>
                    ))}
              </div>
            </div>
          )}

          {/* Subtasks Checklist */}
          {onCreateSubtask && (
            <div>
              <div className="mb-2 flex items-center justify-between">
                <p className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                  <CheckSquare className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" strokeWidth={2} />
                  Danh sách việc con (
                  {(task.subtasks ?? []).filter((s) => s.isDone).length}/
                  {(task.subtasks ?? []).length})
                </p>
              </div>
              {(task.subtasks ?? []).length > 0 && (
                <div className="mb-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div
                    className="h-full rounded-full bg-emerald-500 transition-all"
                    style={{
                      width: `${Math.round(
                        ((task.subtasks ?? []).filter((s) => s.isDone).length /
                          (task.subtasks ?? []).length) *
                          100,
                      )}%`,
                    }}
                  />
                </div>
              )}

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!newSubtaskTitle.trim()) return;
                  await onCreateSubtask(task.id, newSubtaskTitle.trim());
                  setNewSubtaskTitle('');
                }}
                className="mb-2.5 flex items-center gap-2"
              >
                <input
                  type="text"
                  placeholder="Thêm bước thực hiện..."
                  value={newSubtaskTitle}
                  onChange={(e) => setNewSubtaskTitle(e.target.value)}
                  className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-[var(--surface-input)] px-3 py-1.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
                <button
                  type="submit"
                  disabled={!newSubtaskTitle.trim()}
                  className="inline-flex items-center gap-1 rounded-xl bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                  Thêm
                </button>
              </form>

              {(task.subtasks ?? []).length > 0 && (
                <ul className="space-y-1.5">
                  {(task.subtasks ?? []).map((sub) => (
                    <li
                      key={sub.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/40"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          onToggleSubtask &&
                          void onToggleSubtask(task.id, sub.id, !sub.isDone)
                        }
                        className="flex min-w-0 flex-1 items-center gap-2 text-left"
                      >
                        {sub.isDone ? (
                          <CheckSquare className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" strokeWidth={2} />
                        ) : (
                          <Square className="h-4 w-4 shrink-0 text-slate-400" strokeWidth={1.75} />
                        )}
                        <span
                          className={`truncate text-sm ${
                            sub.isDone
                              ? 'text-slate-400 line-through'
                              : 'text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          {sub.title}
                        </span>
                      </button>
                      {onDeleteSubtask && (
                        <button
                          type="button"
                          aria-label={`Xóa bước ${sub.title}`}
                          onClick={() => void onDeleteSubtask(task.id, sub.id)}
                          className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50"
                        >
                          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* Linked Notes */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <p className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                <Link2 className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" strokeWidth={2} />
                Ghi chú liên kết ({linkedNotes.length})
              </p>
              <Link
                href="/notes/new"
                className="text-xs font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400"
              >
                + Tạo ghi chú
              </Link>
            </div>

            <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center">
              <select
                value={selectedNoteId}
                onChange={(e) => setSelectedNoteId(e.target.value)}
                className="w-full min-w-0 flex-1 rounded-xl border border-slate-300 bg-[var(--surface-input)] px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value="">Chọn ghi chú để gắn...</option>
                {availableNotes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.title}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!selectedNoteId}
                onClick={async () => {
                  if (!selectedNoteId) return;
                  await onLinkNote(task.id, selectedNoteId);
                  setSelectedNoteId('');
                }}
                className="inline-flex shrink-0 items-center justify-center gap-1 rounded-xl bg-blue-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                <Plus className="h-4 w-4" strokeWidth={2} />
                Gắn
              </button>
            </div>

            {loadingNotes ? (
              <div className="space-y-2">
                <div className="h-16 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
                <div className="h-16 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
              </div>
            ) : linkedNotes.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                Chưa có ghi chú nào gắn với công việc này.
              </p>
            ) : (
              <ul className="space-y-2">
                {linkedNotes.map((note) => {
                  const preview = stripHtmlPreview(note.body, 110);
                  return (
                    <li
                      key={note.id}
                      className="rounded-xl border border-slate-200 bg-[var(--surface-elevated)] p-3 dark:border-slate-800 dark:bg-slate-950/50"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <Link
                          href={`/notes/${note.id}`}
                          className="group inline-flex items-center gap-1.5 text-sm font-semibold text-slate-900 hover:text-blue-600 dark:text-slate-100 dark:hover:text-blue-400"
                        >
                          {note.title}
                          <ExternalLink className="h-3.5 w-3.5 opacity-60 group-hover:opacity-100" strokeWidth={1.75} />
                        </Link>
                        <button
                          type="button"
                          onClick={() => void onUnlinkNote(task.id, note.id)}
                          className="shrink-0 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-medium text-rose-600 hover:bg-rose-50 dark:border-slate-700 dark:text-rose-400 dark:hover:bg-rose-950/50"
                        >
                          Gỡ
                        </button>
                      </div>
                      {preview && (
                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                          {preview}
                        </p>
                      )}
                      <p className="mt-1.5 text-[11px] text-slate-400">
                        {formatDateTimeVi(note.updatedAt)}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        {/* Footer actions */}
        <div className="flex items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/70 px-5 py-3.5 dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => onDelete(task)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-[var(--surface-elevated)] px-3.5 py-2 text-xs font-medium text-rose-600 hover:bg-rose-50 dark:border-rose-900/50 dark:bg-slate-800 dark:text-rose-400 dark:hover:bg-rose-950/50"
          >
            <Trash2 className="h-4 w-4" strokeWidth={1.75} />
            Xóa công việc
          </button>

          <div className="flex items-center gap-2">
            {onStartFocus && (
              <button
                type="button"
                onClick={() => onStartFocus(task.id)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-medium text-blue-700 hover:bg-blue-100 dark:border-blue-900/60 dark:bg-blue-950/60 dark:text-blue-300"
              >
                <Timer className="h-4 w-4" strokeWidth={1.75} />
                Tập trung
              </button>
            )}
            <button
              type="button"
              onClick={() => onEdit(task)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700"
            >
              <Pencil className="h-4 w-4" strokeWidth={1.75} />
              Chỉnh sửa
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
}
