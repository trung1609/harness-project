'use client';

import { Plus } from 'lucide-react';
import type { TaskItem } from '../tasks/tasks-api';
import {
  currentVietnamMinutes,
  formatVietnameseDayLabel,
  layoutOverlappingTasks,
  todayVietnamDate,
} from '../tasks/workspace-helpers';
import { statusAccentBorder, statusBadgeClass } from './ui-tokens';

const GRID_START_HOUR = 6;
const GRID_END_HOUR = 23;
const HOURS = Array.from(
  { length: GRID_END_HOUR - GRID_START_HOUR },
  (_, idx) => GRID_START_HOUR + idx,
);
const HOUR_HEIGHT_PX = 52;
const TOTAL_HEIGHT_PX = HOURS.length * HOUR_HEIGHT_PX;

export interface GhostScheduleProposal {
  title: string;
  scheduledDate: string;
  startTime: string;
  endTime: string;
  op: 'CREATE' | 'UPDATE';
}

interface TimeBlockingGridProps {
  dates: string[];
  tasks: TaskItem[];
  ghostProposals?: GhostScheduleProposal[];
  onClickSlot: (dateStr: string, startTime: string, endTime: string) => void;
  onSelectTask: (task: TaskItem) => void;
}

export function TimeBlockingGrid({
  dates,
  tasks,
  ghostProposals = [],
  onClickSlot,
  onSelectTask,
}: TimeBlockingGridProps) {
  const today = todayVietnamDate();
  const nowMinutes = currentVietnamMinutes();
  const showNowLine =
    nowMinutes >= GRID_START_HOUR * 60 && nowMinutes <= GRID_END_HOUR * 60;
  const nowTopPct =
    ((nowMinutes - GRID_START_HOUR * 60) /
      ((GRID_END_HOUR - GRID_START_HOUR) * 60)) *
    100;

  return (
    <div className="rounded-2xl border border-slate-200 bg-[var(--surface-card)] dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center justify-between border-b border-slate-100 px-3 py-1.5 text-[11px] text-slate-400 md:hidden dark:border-slate-800">
        <span>Vuốt ngang để xem cả tuần</span>
        <span>Giờ VN cố định bên trái</span>
      </div>
      <div className="overflow-x-auto rounded-2xl">
        <div className="min-w-[780px] sm:min-w-[820px]">
          {/* Day headers */}
          <div className="grid grid-cols-[54px_repeat(7,minmax(0,1fr))] border-b border-slate-200 bg-slate-50/90 sm:grid-cols-[64px_repeat(7,minmax(0,1fr))] dark:border-slate-800 dark:bg-slate-900/95">
            <div className="sticky left-0 z-20 border-r border-slate-200 bg-slate-50/95 px-1.5 py-3 text-center text-[11px] font-medium text-slate-400 backdrop-blur-xs sm:px-2 dark:border-slate-800 dark:bg-slate-900/95">
              Giờ VN
            </div>
          {dates.map((dateStr) => {
            const label = formatVietnameseDayLabel(dateStr);
            const isToday = dateStr === today;
            return (
              <div
                key={dateStr}
                className={`border-r border-slate-200 px-2 py-2.5 text-center last:border-r-0 dark:border-slate-800 ${
                  isToday ? 'bg-blue-50/80 dark:bg-blue-950/30' : ''
                }`}
              >
                <p
                  className={`text-xs font-semibold ${
                    isToday
                      ? 'text-blue-700 dark:text-blue-300'
                      : 'text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {label.weekday}
                </p>
                <p
                  className={`text-[11px] ${
                    isToday
                      ? 'font-medium text-blue-600 dark:text-blue-400'
                      : 'text-slate-400'
                  }`}
                >
                  {label.shortDate}
                </p>
              </div>
            );
          })}
        </div>

        {/* Hourly grid */}
        <div className="grid grid-cols-[54px_repeat(7,minmax(0,1fr))] sm:grid-cols-[64px_repeat(7,minmax(0,1fr))]">
          {/* Time axis */}
          <div
            className="sticky left-0 z-20 border-r border-slate-200 bg-[var(--surface-card)] backdrop-blur-xs dark:border-slate-800 dark:bg-slate-950/95"
            style={{ height: `${TOTAL_HEIGHT_PX}px` }}
          >
            {HOURS.map((hour, idx) => (
              <div
                key={hour}
                style={{ top: `${idx * HOUR_HEIGHT_PX}px`, height: `${HOUR_HEIGHT_PX}px` }}
                className="absolute inset-x-0 border-b border-slate-100 pr-2 pt-1 text-right text-[11px] font-medium text-slate-400 dark:border-slate-800/70"
              >
                {String(hour).padStart(2, '0')}:00
              </div>
            ))}
          </div>

          {/* 7 day columns */}
          {dates.map((dateStr) => {
            const dayTasks = tasks.filter((t) => t.scheduledDate === dateStr);
            const blocks = layoutOverlappingTasks(
              dayTasks,
              GRID_START_HOUR,
              GRID_END_HOUR,
            );
            const isToday = dateStr === today;

            return (
              <div
                key={dateStr}
                className={`relative border-r border-slate-200 last:border-r-0 dark:border-slate-800 ${
                  isToday ? 'bg-blue-50/20 dark:bg-blue-950/10' : ''
                }`}
                style={{ height: `${TOTAL_HEIGHT_PX}px` }}
              >
                {/* Clickable hour cells */}
                {HOURS.map((hour, idx) => {
                  const startStr = `${String(hour).padStart(2, '0')}:00`;
                  const endStr = `${String(hour + 1).padStart(2, '0')}:00`;
                  return (
                    <button
                      key={hour}
                      type="button"
                      aria-label={`Thêm công việc lúc ${startStr} ngày ${dateStr}`}
                      onClick={() => onClickSlot(dateStr, startStr, endStr)}
                      style={{
                        top: `${idx * HOUR_HEIGHT_PX}px`,
                        height: `${HOUR_HEIGHT_PX}px`,
                      }}
                      className="group absolute inset-x-0 flex items-start justify-end border-b border-slate-100 p-1 transition-colors hover:bg-blue-50/60 dark:border-slate-800/70 dark:hover:bg-blue-950/30"
                    >
                      <span className="hidden items-center gap-0.5 rounded bg-blue-600 px-1.5 py-0.5 text-[10px] font-medium text-white group-hover:inline-flex">
                        <Plus className="h-2.5 w-2.5" strokeWidth={2.5} />
                        {startStr}
                      </span>
                    </button>
                  );
                })}

                {/* Current Vietnam time indicator */}
                {isToday && showNowLine && (
                  <div
                    style={{ top: `${nowTopPct}%` }}
                    className="pointer-events-none absolute inset-x-0 z-10 flex items-center"
                  >
                    <span className="h-2 w-2 -ml-1 rounded-full bg-rose-500" />
                    <span className="h-[2px] flex-1 bg-rose-500/80" />
                  </div>
                )}

                {/* Task blocks */}
                {blocks.map(({ task, col, totalCols, topPct, heightPct }) => {
                  const widthPct = 100 / totalCols;
                  const leftPct = col * widthPct;
                  return (
                    <button
                      key={task.id}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectTask(task);
                      }}
                      style={{
                        top: `${topPct}%`,
                        height: `${heightPct}%`,
                        left: `calc(${leftPct}% + 2px)`,
                        width: `calc(${widthPct}% - 4px)`,
                      }}
                      className={`absolute z-10 overflow-hidden rounded-lg border border-l-4 border-slate-200 bg-[var(--surface-card-translucent)] px-2 py-1 text-left shadow-xs transition-all hover:z-20 hover:border-blue-400 hover:shadow-md dark:border-slate-700 dark:bg-slate-800/95 dark:hover:border-blue-500 ${statusAccentBorder(task.displayStatus)}`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate text-[11px] font-semibold text-slate-900 dark:text-slate-100">
                          {task.title}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-[10px] text-slate-500 dark:text-slate-400">
                        {task.startTime.slice(0, 5)}–{task.endTime.slice(0, 5)}
                      </p>
                      {heightPct > 8 && (
                        <span
                          className={`mt-1 inline-block rounded-full border px-1.5 py-0.2 text-[9px] font-medium ${statusBadgeClass(task.displayStatus)}`}
                        >
                          {task.displayStatus}
                        </span>
                      )}
                    </button>
                  );
                })}

                {/* Ghost AI Schedule Proposals */}
                {ghostProposals
                  .filter((g) => g.scheduledDate === dateStr)
                  .map((g, gIdx) => {
                    const [sh, sm] = g.startTime.slice(0, 5).split(':').map(Number);
                    const [eh, em] = g.endTime.slice(0, 5).split(':').map(Number);
                    const startMin = sh * 60 + sm;
                    const endMin = eh * 60 + em;
                    const gridStartMin = GRID_START_HOUR * 60;
                    const gridSpan = (GRID_END_HOUR - GRID_START_HOUR) * 60;
                    const clampedStart = Math.max(gridStartMin, startMin);
                    const clampedEnd = Math.min(GRID_END_HOUR * 60, endMin);
                    if (clampedEnd <= clampedStart) return null;
                    const topPct = ((clampedStart - gridStartMin) / gridSpan) * 100;
                    const heightPct = Math.max(3, ((clampedEnd - clampedStart) / gridSpan) * 100);
                    return (
                      <div
                        key={`ghost-${g.title}-${gIdx}`}
                        style={{
                          top: `${topPct}%`,
                          height: `${heightPct}%`,
                          left: '4px',
                          width: 'calc(100% - 8px)',
                        }}
                        title={`Đề xuất AI (${g.op === 'CREATE' ? 'Mới' : 'Đổi lịch'}): ${g.title}`}
                        className="pointer-events-none absolute z-20 overflow-hidden rounded-lg border-2 border-dashed border-blue-500 bg-blue-50/90 px-2 py-1 text-left shadow-xs dark:border-blue-400 dark:bg-blue-950/80"
                      >
                        <span className="inline-block rounded bg-blue-600 px-1 py-0.2 text-[9px] font-semibold text-white">
                          AI · {g.op === 'CREATE' ? 'Mới' : 'Đổi giờ'}
                        </span>
                        <p className="mt-0.5 truncate text-[11px] font-semibold text-blue-900 dark:text-blue-100">
                          {g.title}
                        </p>
                      </div>
                    );
                  })}
              </div>
            );
          })}
        </div>
      </div>
      </div>
    </div>
  );
}
