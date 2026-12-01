'use client';

import { Calendar, CheckCircle2, Flame, Repeat, Timer, Trophy } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { HabitHeatmapPoint, HabitStatsResponse } from '../insights/insights-api';
import {
  formatDisplayDate,
  formatVietnameseDayLabel,
} from '../tasks/workspace-helpers';

const RECURRENCE_LABELS: Record<string, string> = {
  DAILY: 'Hằng ngày',
  WEEKDAYS: 'Thứ 2 – Thứ 6',
  WEEKLY: 'Hằng tuần',
  MONTHLY: 'Hằng tháng',
};

const WEEKDAY_AXIS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

function isoWeekdayIndex(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return dow === 0 ? 6 : dow - 1;
}

function monthShortLabel(dateStr: string): string {
  const month = Number(dateStr.split('-')[1]);
  return `Thg ${month}`;
}

function cellColorClass(doneCount: number, focusMinutes: number): string {
  const score = doneCount * 2 + (focusMinutes >= 25 ? 2 : focusMinutes > 0 ? 1 : 0);
  if (score === 0) return 'bg-slate-200/75 dark:bg-slate-800/90';
  if (score <= 2) return 'bg-blue-200 dark:bg-blue-900/75';
  if (score <= 4) return 'bg-blue-400 dark:bg-blue-700';
  if (score <= 6) return 'bg-blue-600 dark:bg-blue-500';
  return 'bg-blue-700 dark:bg-blue-400';
}

interface CalendarWeekColumn {
  monthLabel: string | null;
  days: Array<HabitHeatmapPoint | null>;
}

export function HabitHeatmapCard({ habits }: { habits: HabitStatsResponse | null }) {
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  const { columns, activeDaysCount, totalDone, totalFocusMinutes } = useMemo(() => {
    if (!habits || habits.heatmap.length === 0) {
      return {
        columns: [] as CalendarWeekColumn[],
        activeDaysCount: 0,
        totalDone: 0,
        totalFocusMinutes: 0,
      };
    }

    const padded: Array<HabitHeatmapPoint | null> = [];
    const leadingBlanks = isoWeekdayIndex(habits.heatmap[0].date);
    for (let i = 0; i < leadingBlanks; i += 1) {
      padded.push(null);
    }
    let active = 0;
    let done = 0;
    let focus = 0;
    for (const pt of habits.heatmap) {
      padded.push(pt);
      if (pt.doneCount > 0 || pt.focusMinutes > 0) active += 1;
      done += pt.doneCount;
      focus += pt.focusMinutes;
    }
    while (padded.length % 7 !== 0) {
      padded.push(null);
    }

    const cols: CalendarWeekColumn[] = [];
    let lastShownMonth = '';
    for (let i = 0; i < padded.length; i += 7) {
      const slice = padded.slice(i, i + 7);
      const firstReal = slice.find((d): d is HabitHeatmapPoint => d !== null);
      const firstOfMonth = slice.find((d) => d !== null && d.date.endsWith('-01'));
      const labelSource = firstOfMonth ?? (i === 0 ? firstReal : undefined);
      let monthLabel: string | null = null;
      if (labelSource) {
        const ym = labelSource.date.slice(0, 7);
        if (ym !== lastShownMonth) {
          monthLabel = monthShortLabel(labelSource.date);
          lastShownMonth = ym;
        }
      }
      cols.push({ monthLabel, days: slice });
    }

    return {
      columns: cols,
      activeDaysCount: active,
      totalDone: done,
      totalFocusMinutes: focus,
    };
  }, [habits]);

  if (!habits) return null;

  const inspectedPoint =
    habits.heatmap.find((p) => p.date === selectedDate) ??
    habits.heatmap[habits.heatmap.length - 1] ??
    null;
  const inspectedDayLabel = inspectedPoint
    ? formatVietnameseDayLabel(inspectedPoint.date)
    : null;

  return (
    <section className="rounded-2xl border border-slate-200 bg-[var(--surface-card)] p-4 shadow-xs sm:p-5 dark:border-slate-800 dark:bg-slate-900">
      {/* Header */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
            <Flame className="h-4.5 w-4.5 text-blue-600 dark:text-blue-400" strokeWidth={2} />
            Nhịp độ &amp; Chuỗi thói quen ({habits.days} ngày)
          </h3>
          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            <Calendar className="h-3.5 w-3.5 text-slate-400" strokeWidth={1.75} />
            <span>
              {formatDisplayDate(habits.startDate)} – {formatDisplayDate(habits.endDate)}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300">
            <Flame className="h-3.5 w-3.5" strokeWidth={2} />
            Chuỗi hiện tại: {habits.overallStreakDays} ngày
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
            <Trophy className="h-3.5 w-3.5 text-amber-500" strokeWidth={2} />
            Kỷ lục: {habits.bestOverallStreakDays} ngày
          </span>
        </div>
      </div>

      {/* Balanced 2-Column Content */}
      <div className="grid gap-4 lg:grid-cols-[380px_minmax(0,1fr)] lg:items-start">
        {/* Left: Calendar-aligned Heatmap */}
        <div className="min-w-0 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
          <div className="overflow-x-auto pb-1">
            <div className="inline-block">
              {/* Month Labels Row */}
              <div className="mb-1.5 flex items-center gap-1.5 pl-7">
                {columns.map((col, idx) => (
                  <div
                    key={`m-${idx}`}
                    className="w-4 shrink-0 overflow-visible whitespace-nowrap text-[10px] font-semibold text-slate-500 dark:text-slate-400"
                  >
                    {col.monthLabel ?? ''}
                  </div>
                ))}
              </div>

              {/* Weekday Axis + Grid */}
              <div className="flex gap-1.5">
                <div className="flex w-5.5 shrink-0 flex-col gap-1.5 pr-1 text-right text-[10px] font-medium text-slate-400">
                  {WEEKDAY_AXIS.map((label) => (
                    <span key={label} className="flex h-4 items-center justify-end">
                      {label}
                    </span>
                  ))}
                </div>

                <div className="flex gap-1.5">
                  {columns.map((col, wIdx) => (
                    <div key={`w-${wIdx}`} className="flex flex-col gap-1.5">
                      {col.days.map((pt, dIdx) => {
                        if (!pt) {
                          return <div key={`empty-${wIdx}-${dIdx}`} className="h-4 w-4" />;
                        }
                        const isToday = pt.date === habits.endDate;
                        const isSelected = pt.date === inspectedPoint?.date;
                        return (
                          <button
                            key={pt.date}
                            type="button"
                            onMouseEnter={() => setSelectedDate(pt.date)}
                            onFocus={() => setSelectedDate(pt.date)}
                            onClick={() => setSelectedDate(pt.date)}
                            aria-label={`${formatDisplayDate(pt.date)}: ${pt.doneCount}/${pt.scheduledCount} việc xong, ${pt.focusMinutes} phút tập trung`}
                            className={`h-4 w-4 rounded-[4px] transition-colors hover:ring-2 hover:ring-blue-400/80 focus:outline-none ${cellColorClass(pt.doneCount, pt.focusMinutes)} ${
                              isToday
                                ? 'ring-2 ring-blue-600 ring-offset-1 ring-offset-slate-50 dark:ring-blue-400 dark:ring-offset-slate-950'
                                : isSelected
                                  ? 'ring-2 ring-slate-500 dark:ring-slate-300'
                                  : ''
                            }`}
                          />
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Interactive Day Readout + Legend (fixed height & tabular-nums to prevent layout shift) */}
          <div className="mt-3 flex flex-col gap-1.5 border-t border-slate-200/80 pt-2.5 text-[11px] dark:border-slate-800">
            <div className="min-h-[18px] truncate tabular-nums text-slate-600 dark:text-slate-300">
              {inspectedPoint && inspectedDayLabel ? (
                <>
                  <strong className="font-semibold text-slate-900 dark:text-slate-100">
                    {inspectedDayLabel.weekday}, {inspectedDayLabel.shortDate}
                  </strong>
                  {' · '}
                  <span>
                    {inspectedPoint.doneCount}/{inspectedPoint.scheduledCount} việc xong
                  </span>
                  {' · '}
                  <span className="font-medium text-blue-600 dark:text-blue-400">
                    {inspectedPoint.focusMinutes} phút tập trung
                  </span>
                </>
              ) : null}
            </div>

            <div className="flex items-center justify-end gap-1 text-[10px] text-slate-400">
              <span>Ít</span>
              <span className="h-2.5 w-2.5 rounded-[3px] bg-slate-200/75 dark:bg-slate-800/90" />
              <span className="h-2.5 w-2.5 rounded-[3px] bg-blue-200 dark:bg-blue-900/75" />
              <span className="h-2.5 w-2.5 rounded-[3px] bg-blue-400 dark:bg-blue-700" />
              <span className="h-2.5 w-2.5 rounded-[3px] bg-blue-600 dark:bg-blue-500" />
              <span className="h-2.5 w-2.5 rounded-[3px] bg-blue-700 dark:bg-blue-400" />
              <span>Nhiều</span>
            </div>
          </div>
        </div>

        {/* Right: 90-day Summary + Recurring Habit Streaks */}
        <div className="flex min-w-0 flex-col gap-3">
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-950/50">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Ngày tích cực</p>
              <p className="mt-0.5 text-base font-bold text-slate-900 dark:text-slate-100">
                {activeDaysCount}
                <span className="ml-0.5 text-xs font-normal text-slate-400">/{habits.days}</span>
              </p>
            </div>
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-950/50">
              <p className="flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                <CheckCircle2 className="h-3 w-3 text-emerald-500" strokeWidth={2} />
                Việc xong
              </p>
              <p className="mt-0.5 text-base font-bold text-slate-900 dark:text-slate-100">
                {totalDone}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-950/50">
              <p className="flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                <Timer className="h-3 w-3 text-blue-500" strokeWidth={2} />
                Tập trung
              </p>
              <p className="mt-0.5 text-base font-bold text-slate-900 dark:text-slate-100">
                {totalFocusMinutes}p
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-3 dark:border-slate-800 dark:bg-slate-950/40">
            <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              <Repeat className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" strokeWidth={2} />
              Thói quen theo chuỗi lặp
            </p>
            {habits.seriesHabits.length > 0 ? (
              <div className="space-y-2">
                {habits.seriesHabits.slice(0, 5).map((item) => (
                  <div
                    key={item.seriesId}
                    className="flex items-center justify-between gap-3 rounded-lg border border-slate-200/80 bg-[var(--surface-card)] px-3 py-2 dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {item.title}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {RECURRENCE_LABELS[item.recurrenceType] ?? item.recurrenceType} ·{' '}
                        {item.doneCount}/{item.scheduledCount} lần ({item.completionRate}%)
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-2 py-0.5 text-xs font-semibold text-blue-700 dark:bg-blue-950/80 dark:text-blue-300">
                        <Flame className="h-3 w-3" strokeWidth={2} />
                        {item.currentStreak}
                      </span>
                      <p className="mt-0.5 text-[10px] text-slate-400">
                        Tốt nhất: {item.bestStreak}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="py-3 text-xs text-slate-400">
                Chưa có công việc lặp lại trong 90 ngày qua. Tạo chuỗi Hằng ngày / Hằng tuần để theo dõi streak tại đây.
              </p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
