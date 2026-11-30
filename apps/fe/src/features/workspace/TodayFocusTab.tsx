'use client';

import {
  AlertCircle,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Clock,
  FileText,
  Plus,
  Sparkles,
} from 'lucide-react';
import Link from 'next/link';
import type { NoteItem } from '../notes/notes-api';
import type { TaskItem, TaskProgress } from '../tasks/tasks-api';
import {
  currentVietnamMinutes,
  formatDateTimeVi,
  formatDisplayDate,
  formatTaskStatusLabel,
  formatVietnameseDayLabel,
  stripHtmlPreview,
  timeToMinutes,
  todayVietnamDate,
} from '../tasks/workspace-helpers';
import { statusAccentBorder, statusBadgeClass } from './ui-tokens';

interface TodayFocusTabProps {
  todayTasks: TaskItem[];
  overdueTasks: TaskItem[];
  recentNotes: NoteItem[];
  onQuickCreateTask: (dateStr?: string) => void;
  onProgressChange: (taskId: string, progress: TaskProgress) => void;
  onSelectTask: (task: TaskItem) => void;
  onGoToTimetable: () => void;
  onGoToNotes: () => void;
}

export function TodayFocusTab({
  todayTasks,
  overdueTasks,
  recentNotes,
  onQuickCreateTask,
  onProgressChange,
  onSelectTask,
  onGoToTimetable,
  onGoToNotes,
}: TodayFocusTabProps) {
  const today = todayVietnamDate();
  const todayLabel = formatVietnameseDayLabel(today);
  const nowMinutes = currentVietnamMinutes();

  const sortedToday = [...todayTasks].sort((a, b) =>
    a.startTime.localeCompare(b.startTime),
  );
  const doneCount = sortedToday.filter((t) => t.displayStatus === 'DONE').length;
  const totalCount = sortedToday.length;
  const completionPct =
    totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

  return (
    <div className="min-w-0 space-y-5 sm:space-y-6">
      {/* Daily banner & progress bar */}
      <section className="min-w-0 rounded-2xl border border-slate-200 bg-[var(--surface-card)] p-4 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-xs font-medium text-blue-700 dark:border-blue-900/60 dark:bg-blue-950/60 dark:text-blue-300">
              <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} />
              Tiêu điểm hôm nay (Giờ Việt Nam)
            </div>
            <h2 className="mt-2 text-lg font-semibold text-slate-900 sm:text-xl dark:text-slate-100">
              {todayLabel.weekday}, {todayLabel.shortDate}
            </h2>
            <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
              {totalCount === 0
                ? 'Hôm nay chưa có công việc nào được lên lịch.'
                : `Đã hoàn thành ${doneCount}/${totalCount} công việc (${completionPct}%)`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onQuickCreateTask(today)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700"
            >
              <Plus className="h-4 w-4" strokeWidth={2} />
              Thêm việc hôm nay
            </button>
            <Link
              href="/notes/new"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-[var(--surface-elevated)] px-3.5 py-2 text-sm font-medium text-slate-700 transition-colors hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-blue-800 dark:hover:bg-blue-950/50 dark:hover:text-blue-300"
            >
              <FileText className="h-4 w-4 text-blue-600 dark:text-blue-400" strokeWidth={1.75} />
              Ghi chú mới
            </Link>
          </div>
        </div>

        <div className="mt-4">
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div
              className="h-full rounded-full bg-blue-600 transition-all duration-300 dark:bg-blue-500"
              style={{ width: `${completionPct}%` }}
            />
          </div>
        </div>
      </section>

      <div className="grid min-w-0 gap-5 sm:gap-6 lg:grid-cols-3">
        {/* Left 2 columns: Today schedule + Overdue */}
        <div className="min-w-0 space-y-5 sm:space-y-6 lg:col-span-2">
          <section className="min-w-0 rounded-2xl border border-slate-200 bg-[var(--surface-card)] p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
                <CalendarDays className="h-4.5 w-4.5 text-blue-600 dark:text-blue-400" strokeWidth={1.75} />
                Lịch trình hôm nay
              </h3>
              <button
                type="button"
                onClick={onGoToTimetable}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300"
              >
                Mở lịch tuần
                <ArrowRight className="h-3.5 w-3.5" strokeWidth={2} />
              </button>
            </div>

            {sortedToday.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-10 text-center dark:border-slate-800 dark:bg-slate-950/40">
                <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
                  Ngày hôm nay đang trống
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  Lên lịch khung giờ tập trung đầu tiên để bắt đầu ngày mới.
                </p>
                <button
                  type="button"
                  onClick={() => onQuickCreateTask(today)}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
                >
                  <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                  Tạo công việc hôm nay
                </button>
              </div>
            ) : (
              <ul className="space-y-2.5">
                {sortedToday.map((task) => {
                  const startMin = timeToMinutes(task.startTime);
                  const endMin = timeToMinutes(task.endTime);
                  const isActiveSlot =
                    nowMinutes >= startMin &&
                    nowMinutes < endMin &&
                    task.displayStatus !== 'DONE';

                  return (
                    <li
                      key={task.id}
                      className={`flex min-w-0 flex-col gap-2.5 rounded-xl border border-l-4 border-slate-200 bg-[var(--surface-elevated)] p-3.5 transition-colors hover:border-blue-300 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-slate-900/90 dark:hover:border-blue-700 ${statusAccentBorder(task.displayStatus)} ${
                        isActiveSlot
                          ? 'ring-2 ring-blue-500/20 bg-blue-50/40 dark:bg-blue-950/20'
                          : ''
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectTask(task)}
                        className="w-full min-w-0 flex-1 text-left"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                            <Clock className="h-3.5 w-3.5" strokeWidth={1.75} />
                            {task.startTime.slice(0, 5)} – {task.endTime.slice(0, 5)}
                          </span>
                          {isActiveSlot && (
                            <span className="rounded-full bg-blue-600 px-2 py-0.5 text-[10px] font-semibold text-white">
                              Đang trong khung giờ
                            </span>
                          )}
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${statusBadgeClass(task.displayStatus)}`}
                          >
                            {formatTaskStatusLabel(task.displayStatus, task.lateDays)}
                          </span>
                        </div>
                        <p className="mt-1 break-words text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {task.title}
                        </p>
                      </button>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {task.progress !== 'DONE' ? (
                          <button
                            type="button"
                            onClick={() => onProgressChange(task.id, 'DONE')}
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-medium text-emerald-700 transition-colors hover:bg-emerald-100 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-900/50"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={2} />
                            Xong
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onProgressChange(task.id, 'TODO')}
                            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                          >
                            Mở lại
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {overdueTasks.length > 0 && (
            <section className="min-w-0 rounded-2xl border border-rose-200 bg-rose-50/40 p-4 sm:p-5 dark:border-rose-900/50 dark:bg-rose-950/20">
              <h3 className="mb-3 flex items-center gap-2 text-base font-semibold text-rose-800 dark:text-rose-300">
                <AlertCircle className="h-4.5 w-4.5 shrink-0" strokeWidth={1.75} />
                Việc quá hạn cần xử lý ({overdueTasks.length})
              </h3>
              <ul className="space-y-2">
                {overdueTasks.slice(0, 6).map((task) => (
                  <li
                    key={task.id}
                    className="flex min-w-0 flex-col gap-2 rounded-xl border border-rose-200 bg-[var(--surface-card)] p-3 sm:flex-row sm:items-center sm:justify-between dark:border-rose-900/50 dark:bg-slate-900"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectTask(task)}
                      className="w-full min-w-0 flex-1 text-left"
                    >
                      <p className="break-words text-sm font-medium text-slate-900 dark:text-slate-100">
                        {task.title}
                      </p>
                      <p className="mt-0.5 text-xs text-rose-600 dark:text-rose-400">
                        Hạn {formatDisplayDate(task.scheduledDate)} ·{' '}
                        {formatTaskStatusLabel(task.displayStatus, task.lateDays)}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => onProgressChange(task.id, 'DONE')}
                      className="shrink-0 self-start rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 sm:self-auto"
                    >
                      Hoàn thành
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        {/* Right column: Recent notes */}
        <section className="min-w-0 rounded-2xl border border-slate-200 bg-[var(--surface-card)] p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
              <FileText className="h-4.5 w-4.5 text-blue-600 dark:text-blue-400" strokeWidth={1.75} />
              Ghi chú gần đây
            </h3>
            <button
              type="button"
              onClick={onGoToNotes}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300"
            >
              Xem tất cả
              <ArrowRight className="h-3.5 w-3.5" strokeWidth={2} />
            </button>
          </div>

          {recentNotes.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-10 text-center dark:border-slate-800 dark:bg-slate-950/40">
              <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
                Chưa có ghi chú nào
              </p>
              <Link
                href="/notes/new"
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                Viết ghi chú đầu tiên
              </Link>
            </div>
          ) : (
            <ul className="space-y-2.5">
              {recentNotes.slice(0, 5).map((note) => {
                const excerpt = stripHtmlPreview(note.body, 96);
                return (
                  <li key={note.id}>
                    <Link
                      href={`/notes/${note.id}`}
                      className="block rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 transition-colors hover:border-blue-300 hover:bg-blue-50/40 dark:border-slate-800 dark:bg-slate-950/40 dark:hover:border-blue-700 dark:hover:bg-blue-950/20"
                    >
                      <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {note.title}
                      </p>
                      {excerpt && (
                        <p className="mt-1 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">
                          {excerpt}
                        </p>
                      )}
                      <p className="mt-2 text-[11px] text-slate-400">
                        Cập nhật {formatDateTimeVi(note.updatedAt)}
                      </p>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
