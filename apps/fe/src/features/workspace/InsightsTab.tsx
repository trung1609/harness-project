'use client';

import {
  AlertTriangle,
  BarChart3,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  FileText,
  Flame,
  ListChecks,
  Sparkles,
  Timer,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { apiDownload } from '../../lib/api/client';
import type {
  DailyInsightPoint,
  HabitStatsResponse,
  InsightsSummary,
} from '../insights/insights-api';
import { formatDisplayDate, formatVietnameseDayLabel } from '../tasks/workspace-helpers';
import { useToast } from '../ui/ToastProvider';
import { HabitHeatmapCard } from './HabitHeatmapCard';

interface InsightsTabProps {
  insights: InsightsSummary | null;
  habits?: HabitStatsResponse | null;
  range: 'week' | 'month';
  onChangeRange: (next: 'week' | 'month') => void;
  onRequestAiWeeklyReview?: () => void;
}

interface ChartBucket {
  key: string;
  shortLabel: string;
  fullLabel: string;
  total: number;
  done: number;
  inProgress: number;
  todo: number;
  overdue: number;
  focusMinutes: number;
  focusSeconds: number;
}

type MonthChartMode = 'weekly' | 'active_days';

function formatFocusDurationVi(
  totalSeconds: number,
  fallbackMinutes: number,
  compact = false,
): string {
  const secsTotal = totalSeconds > 0 ? totalSeconds : fallbackMinutes * 60;
  if (secsTotal <= 0) return compact ? '0p' : '0 phút';
  const mins = Math.floor(secsTotal / 60);
  const secs = secsTotal % 60;
  if (mins === 0) return compact ? `${secs}s` : `${secs} giây`;
  if (secs === 0) return compact ? `${mins}p` : `${mins} phút`;
  return compact ? `${mins}p ${secs}s` : `${mins} phút ${secs} giây`;
}

function pointPending(pt: { total: number; done: number; overdue?: number }): number {
  return Math.max(0, pt.total - pt.done - (pt.overdue ?? 0));
}

function buildWeeklyBuckets(dailyStats: DailyInsightPoint[]): ChartBucket[] {
  const buckets: ChartBucket[] = [];
  for (let i = 0; i < dailyStats.length; i += 7) {
    const slice = dailyStats.slice(i, i + 7);
    if (slice.length === 0) continue;
    const first = slice[0].date;
    const last = slice[slice.length - 1].date;
    const total = slice.reduce((s, d) => s + d.total, 0);
    const done = slice.reduce((s, d) => s + d.done, 0);
    const inProgress = slice.reduce((s, d) => s + (d.inProgress ?? 0), 0);
    const todo = slice.reduce((s, d) => s + (d.todo ?? 0), 0);
    const overdue = slice.reduce((s, d) => s + (d.overdue ?? 0), 0);
    const focusSeconds = slice.reduce(
      (s, d) => s + (d.focusSeconds ?? d.focusMinutes * 60),
      0,
    );
    const focusMinutes = Math.floor(focusSeconds / 60);

    buckets.push({
      key: `${first}_${last}`,
      shortLabel: `${first.slice(8, 10)}/${first.slice(5, 7)}–${last.slice(8, 10)}/${last.slice(5, 7)}`,
      fullLabel: `Tuần ${formatDisplayDate(first)} – ${formatDisplayDate(last)}`,
      total,
      done,
      inProgress,
      todo,
      overdue,
      focusMinutes,
      focusSeconds,
    });
  }
  return buckets;
}

function buildDayBucket(pt: DailyInsightPoint): ChartBucket {
  const vnLabel = formatVietnameseDayLabel(pt.date);
  const focusSeconds = pt.focusSeconds ?? pt.focusMinutes * 60;
  return {
    key: pt.date,
    shortLabel: `${pt.date.slice(8, 10)}/${pt.date.slice(5, 7)}`,
    fullLabel: `${vnLabel.weekday}, ${formatDisplayDate(pt.date)}`,
    total: pt.total,
    done: pt.done,
    inProgress: pt.inProgress ?? 0,
    todo: pt.todo ?? Math.max(0, pt.total - pt.done),
    overdue: pt.overdue ?? 0,
    focusMinutes: pt.focusMinutes,
    focusSeconds,
  };
}

export function InsightsTab({
  insights,
  habits = null,
  range,
  onChangeRange,
  onRequestAiWeeklyReview,
}: InsightsTabProps) {
  const toast = useToast();
  const [monthMode, setMonthMode] = useState<MonthChartMode>('weekly');
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);

  async function handleExport(
    key: string,
    path: string,
    filename: string,
  ) {
    setDownloadingKey(key);
    try {
      await apiDownload(path, filename);
      toast.success(`Đã tải xuống ${filename}.`);
    } catch (err: unknown) {
      toast.error(
        err instanceof Error ? err.message : `Không thể tải ${filename}.`,
      );
    } finally {
      setDownloadingKey(null);
    }
  }

  const buckets = useMemo<ChartBucket[]>(() => {
    const stats = insights?.dailyStats ?? [];
    if (range === 'week') {
      return stats.map(buildDayBucket);
    }
    if (monthMode === 'weekly') {
      return buildWeeklyBuckets(stats);
    }
    return stats
      .filter((pt) => pt.total > 0 || pt.focusMinutes > 0)
      .map(buildDayBucket);
  }, [insights, range, monthMode]);

  const maxBucketTotal = Math.max(1, ...buckets.map((b) => b.total));

  const totalTasks = insights?.totalTasks ?? 0;
  const totalDone = (insights?.doneOnTime ?? 0) + (insights?.doneLate ?? 0);
  const completionRate =
    insights?.completionRate ??
    (totalTasks > 0 ? Math.round((totalDone / totalTasks) * 100) : 0);
  const activeCount =
    (insights?.inProgressCount ?? 0) + (insights?.todoCount ?? 0);

  const activeBucket = buckets.find((b) => b.key === hoveredKey) ?? null;

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Header & range toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-[var(--surface-card)] px-4 py-3.5 sm:px-5 sm:py-4 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h1 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
            <BarChart3 className="h-4.5 w-4.5 text-blue-600 dark:text-blue-400" strokeWidth={1.75} />
            Thống kê năng suất thực tế
          </h1>
          {insights && (
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Dữ liệu từ {formatDisplayDate(insights.startDate)} đến{' '}
              {formatDisplayDate(insights.endDate)} (giờ Việt Nam)
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onRequestAiWeeklyReview && (
            <button
              type="button"
              onClick={onRequestAiWeeklyReview}
              className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 transition-colors hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300"
            >
              <Sparkles className="h-3.5 w-3.5" strokeWidth={2} />
              Tổng kết tuần AI
            </button>
          )}
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-slate-700 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => {
              setHoveredKey(null);
              onChangeRange('week');
            }}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
              range === 'week'
                ? 'bg-blue-600 text-white shadow-2xs'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100'
            }`}
          >
            7 ngày qua
          </button>
          <button
            type="button"
            onClick={() => {
              setHoveredKey(null);
              onChangeRange('month');
            }}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
              range === 'month'
                ? 'bg-blue-600 text-white shadow-2xs'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100'
            }`}
          >
            30 ngày qua
          </button>
          </div>
        </div>
      </div>

      {/* Real-Data KPI Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 sm:gap-4">
        <div className="rounded-2xl border border-slate-200 bg-[var(--surface-card)] p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-medium text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="h-4 w-4" strokeWidth={1.75} />
              Tỷ lệ hoàn thành
            </span>
            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
              {totalDone}/{totalTasks} việc
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-slate-100">
            {completionRate}%
          </p>
          <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all duration-300"
              style={{ width: `${completionRate}%` }}
            />
          </div>
          <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
            {insights?.doneOnTime ?? 0} đúng hạn · {insights?.doneLate ?? 0} hoàn thành trễ
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-[var(--surface-card)] p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-medium text-amber-600 dark:text-amber-400">
              <AlertTriangle className="h-4 w-4" strokeWidth={1.75} />
              Chưa xong &amp; Quá hạn
            </span>
            {(insights?.overdueCount ?? 0) > 0 && (
              <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                {insights?.overdueCount} quá hạn
              </span>
            )}
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-slate-100">
            {activeCount + (insights?.overdueCount ?? 0)}
          </p>
          <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
            {insights?.inProgressCount ?? 0} đang làm · {insights?.todoCount ?? 0} chưa làm
          </p>
          {(insights?.subtasksTotal ?? 0) > 0 && (
            <p className="mt-1 inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
              <ListChecks className="h-3.5 w-3.5 text-blue-500" strokeWidth={1.75} />
              Việc con: {insights?.subtasksDone ?? 0}/{insights?.subtasksTotal ?? 0} bước xong
            </p>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 bg-[var(--surface-card)] p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400">
              <Timer className="h-4 w-4" strokeWidth={1.75} />
              Thời gian tập trung
            </span>
            <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
              {insights?.focusSessionsCount ?? 0} phiên
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-slate-100">
            {formatFocusDurationVi(
              insights?.totalFocusSeconds ?? 0,
              insights?.totalFocusMinutes ?? 0,
            )}
          </p>
          <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
            Tính từ lúc bấm Bắt đầu ở đồng hồ Pomodoro
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-[var(--surface-card)] p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-medium text-rose-600 dark:text-rose-400">
              <Flame className="h-4 w-4" strokeWidth={1.75} />
              Chuỗi ngày &amp; Ghi chú
            </span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              {insights?.totalActiveNotes ?? 0} ghi chú
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-slate-100">
            {insights?.streakDays ?? 0} ngày
          </p>
          <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
            Cập nhật {insights?.notesUpdatedInRange ?? 0} ghi chú trong kỳ này
          </p>
        </div>
      </div>

      {/* Interactive Chart */}
      <section className="rounded-2xl border border-slate-200 bg-[var(--surface-card)] p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {range === 'week'
                ? 'Tiến độ công việc 7 ngày qua'
                : monthMode === 'weekly'
                  ? 'Tiến độ công việc theo từng tuần (30 ngày qua)'
                  : 'Những ngày có công việc / tập trung (30 ngày qua)'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Di chuột vào từng cột để xem số liệu chi tiết của ngày hoặc tuần đó.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {range === 'month' && (
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setHoveredKey(null);
                    setMonthMode('weekly');
                  }}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    monthMode === 'weekly'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                  }`}
                >
                  Theo tuần
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setHoveredKey(null);
                    setMonthMode('active_days');
                  }}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    monthMode === 'active_days'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                  }`}
                >
                  Ngày có hoạt động
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-blue-600 dark:bg-blue-500" />
                Đã xong
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-sky-300 dark:bg-sky-500/45" />
                Đang/Chưa làm
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-rose-500" />
                Quá hạn
              </span>
            </div>

            {activeBucket && (
              <div className="mt-3 rounded-xl border border-blue-200 bg-blue-50/60 p-3 text-xs sm:hidden dark:border-blue-900/60 dark:bg-blue-950/30">
                <p className="border-b border-blue-200/70 pb-1.5 font-semibold text-slate-900 dark:border-blue-900/60 dark:text-slate-100">
                  {activeBucket.fullLabel}
                </p>
                <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-[11px]">
                  <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                    <dt>Tổng việc</dt>
                    <dd className="font-semibold">{activeBucket.total}</dd>
                  </div>
                  <div className="flex items-center justify-between text-blue-600 dark:text-blue-400">
                    <dt>Đã xong</dt>
                    <dd className="font-semibold">{activeBucket.done}</dd>
                  </div>
                  <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                    <dt>Chưa xong</dt>
                    <dd className="font-medium">{pointPending(activeBucket)}</dd>
                  </div>
                  <div className="flex items-center justify-between text-emerald-600 dark:text-emerald-400">
                    <dt>Tập trung</dt>
                    <dd className="font-semibold">
                      {formatFocusDurationVi(
                        activeBucket.focusSeconds,
                        activeBucket.focusMinutes,
                      )}
                    </dd>
                  </div>
                </dl>
              </div>
            )}
          </div>
        </div>

        {buckets.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 py-10 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400">
            Chưa có công việc hoặc phiên tập trung nào trong khoảng thời gian này.
          </div>
        ) : (
          <div className="relative pt-2 sm:pt-14">
            <div
              className={`grid grid-cols-2 gap-2.5 sm:flex sm:items-end sm:gap-3 ${
                buckets.length > 7 ? 'sm:overflow-x-auto sm:pb-2' : ''
              }`}
            >
              {buckets.map((bucket, idx) => {
                const pending = pointPending(bucket);
                const donePct = Math.round((bucket.done / maxBucketTotal) * 100);
                const pendingPct = Math.round((pending / maxBucketTotal) * 100);
                const overduePct = Math.round((bucket.overdue / maxBucketTotal) * 100);
                const hasActivity = bucket.total > 0 || bucket.focusSeconds > 0;
                const isHovered = hoveredKey === bucket.key;
                const bucketRate =
                  bucket.total > 0
                    ? Math.round((bucket.done / bucket.total) * 100)
                    : 0;

                const tooltipAlign =
                  idx === 0
                    ? 'left-0'
                    : idx === buckets.length - 1
                      ? 'right-0'
                      : 'left-1/2 -translate-x-1/2';

                return (
                  <div
                    key={bucket.key}
                    tabIndex={0}
                    onClick={() =>
                      setHoveredKey((prev) => (prev === bucket.key ? null : bucket.key))
                    }
                    onMouseEnter={() => setHoveredKey(bucket.key)}
                    onMouseLeave={() =>
                      setHoveredKey((prev) => (prev === bucket.key ? null : prev))
                    }
                    onFocus={() => setHoveredKey(bucket.key)}
                    onBlur={() =>
                      setHoveredKey((prev) => (prev === bucket.key ? null : prev))
                    }
                    className={`relative flex flex-1 cursor-pointer flex-col items-center rounded-xl px-2 py-2 transition-colors focus:outline-none ${
                      buckets.length > 7 ? 'sm:min-w-[64px]' : ''
                    } ${
                      isHovered
                        ? 'bg-blue-50/70 ring-1 ring-blue-200 dark:bg-blue-950/35 dark:ring-blue-800'
                        : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    {/* Instant interactive tooltip (desktop hover) */}
                    {isHovered && (
                      <div
                        role="tooltip"
                        className={`pointer-events-none absolute -top-3 z-30 hidden w-52 -translate-y-full rounded-xl border border-slate-200 bg-[var(--surface-card)] p-3 text-left shadow-xl sm:block dark:border-slate-700 dark:bg-slate-900 ${tooltipAlign}`}
                      >
                        <p className="border-b border-slate-100 pb-1.5 text-xs font-semibold text-slate-900 dark:border-slate-800 dark:text-slate-100">
                          {bucket.fullLabel}
                        </p>
                        <dl className="mt-2 space-y-1 text-[11px]">
                          <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                            <dt>Tổng công việc</dt>
                            <dd className="font-semibold text-slate-900 dark:text-slate-100">
                              {bucket.total} việc
                            </dd>
                          </div>
                          <div className="flex items-center justify-between text-blue-600 dark:text-blue-400">
                            <dt>Đã hoàn thành</dt>
                            <dd className="font-semibold">
                              {bucket.done} việc ({bucketRate}%)
                            </dd>
                          </div>
                          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                            <dt>Đang / Chưa làm</dt>
                            <dd className="font-medium">{pending} việc</dd>
                          </div>
                          {bucket.overdue > 0 && (
                            <div className="flex items-center justify-between text-rose-600 dark:text-rose-400">
                              <dt>Quá hạn</dt>
                              <dd className="font-semibold">{bucket.overdue} việc</dd>
                            </div>
                          )}
                          <div className="flex items-center justify-between border-t border-slate-100 pt-1 text-emerald-600 dark:border-slate-800 dark:text-emerald-400">
                            <dt>Tập trung Pomodoro</dt>
                            <dd className="font-semibold">
                              {formatFocusDurationVi(
                                bucket.focusSeconds,
                                bucket.focusMinutes,
                              )}
                            </dd>
                          </div>
                        </dl>
                      </div>
                    )}

                    {/* Value label above bar */}
                    <span className="mb-1 h-4 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                      {bucket.total > 0 ? `${bucket.done}/${bucket.total}` : ''}
                    </span>

                    {/* Stacked vertical bar (minimal baseline for 0-task days) */}
                    <div className="flex h-36 w-full max-w-[44px] flex-col justify-end overflow-hidden rounded-t-lg">
                      {bucket.total === 0 ? (
                        <div className="mx-auto h-1.5 w-8 rounded-full bg-slate-200 dark:bg-slate-800" />
                      ) : (
                        <div className="flex w-full flex-col-reverse overflow-hidden rounded-t-lg shadow-2xs">
                          {bucket.done > 0 && (
                            <div
                              style={{ height: `${Math.max(10, Math.round((donePct / 100) * 140))}px` }}
                              className="w-full bg-blue-600 transition-all dark:bg-blue-500"
                            />
                          )}
                          {pending > 0 && (
                            <div
                              style={{ height: `${Math.max(8, Math.round((pendingPct / 100) * 140))}px` }}
                              className="w-full bg-sky-300 transition-all dark:bg-sky-500/45"
                            />
                          )}
                          {bucket.overdue > 0 && (
                            <div
                              style={{ height: `${Math.max(8, Math.round((overduePct / 100) * 140))}px` }}
                              className="w-full bg-rose-500 transition-all"
                            />
                          )}
                        </div>
                      )}
                    </div>

                    <span
                      className={`mt-2 text-[11px] font-medium ${
                        hasActivity
                          ? 'text-slate-700 dark:text-slate-200'
                          : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {bucket.shortLabel}
                    </span>
                    {bucket.focusSeconds > 0 && (
                      <span className="mt-0.5 text-[10px] font-medium text-blue-600 dark:text-blue-400">
                        {formatFocusDurationVi(
                          bucket.focusSeconds,
                          bucket.focusMinutes,
                          true,
                        )}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            {activeBucket && (
              <div className="mt-3 rounded-xl border border-blue-200 bg-blue-50/60 p-3 text-xs sm:hidden dark:border-blue-900/60 dark:bg-blue-950/30">
                <p className="border-b border-blue-200/70 pb-1.5 font-semibold text-slate-900 dark:border-blue-900/60 dark:text-slate-100">
                  {activeBucket.fullLabel}
                </p>
                <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-[11px]">
                  <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                    <dt>Tổng việc</dt>
                    <dd className="font-semibold">{activeBucket.total}</dd>
                  </div>
                  <div className="flex items-center justify-between text-blue-600 dark:text-blue-400">
                    <dt>Đã xong</dt>
                    <dd className="font-semibold">{activeBucket.done}</dd>
                  </div>
                  <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                    <dt>Chưa xong</dt>
                    <dd className="font-medium">{pointPending(activeBucket)}</dd>
                  </div>
                  <div className="flex items-center justify-between text-emerald-600 dark:text-emerald-400">
                    <dt>Tập trung</dt>
                    <dd className="font-semibold">
                      {formatFocusDurationVi(
                        activeBucket.focusSeconds,
                        activeBucket.focusMinutes,
                      )}
                    </dd>
                  </div>
                </dl>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Non-tech Friendly Export & Backup panel */}
      <section className="rounded-2xl border border-slate-200 bg-[var(--surface-card)] p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
            <Download className="h-4 w-4 text-blue-600 dark:text-blue-400" strokeWidth={1.75} />
            Xuất dữ liệu &amp; Báo cáo cá nhân
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Chọn định dạng quen thuộc như Excel hoặc Word để mở xem, chỉnh sửa và in trực tiếp trên máy tính.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <button
            type="button"
            disabled={downloadingKey !== null}
            onClick={() =>
              void handleExport('tasks-csv', '/exports/tasks', 'notebook-cong-viec.csv')
            }
            className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-left transition-colors hover:border-emerald-300 hover:bg-emerald-50/50 disabled:opacity-60 dark:border-slate-800 dark:bg-slate-800/60 dark:hover:border-emerald-800 dark:hover:bg-emerald-950/30"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-400">
              <FileSpreadsheet className="h-4.5 w-4.5" strokeWidth={1.75} />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Bảng công việc Excel (.csv)
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                {downloadingKey === 'tasks-csv'
                  ? 'Đang tạo file...'
                  : 'Mở trực tiếp bằng Microsoft Excel / Google Sheets'}
              </p>
            </div>
          </button>

          <button
            type="button"
            disabled={downloadingKey !== null}
            onClick={() =>
              void handleExport(
                'report-doc',
                `/exports/report?range=${range}`,
                `notebook-bao-cao-${range}.doc`,
              )
            }
            className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-left transition-colors hover:border-blue-300 hover:bg-blue-50/50 disabled:opacity-60 dark:border-slate-800 dark:bg-slate-800/60 dark:hover:border-blue-800 dark:hover:bg-blue-950/30"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-100 text-blue-700 dark:bg-blue-950/70 dark:text-blue-400">
              <BarChart3 className="h-4.5 w-4.5" strokeWidth={1.75} />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Báo cáo tổng hợp Word (.doc)
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                {downloadingKey === 'report-doc'
                  ? 'Đang tạo file...'
                  : 'Thống kê & bảng công việc trình bày sẵn trong Word'}
              </p>
            </div>
          </button>

          <button
            type="button"
            disabled={downloadingKey !== null}
            onClick={() =>
              void handleExport(
                'notes-doc',
                '/exports/notes?format=doc',
                'notebook-ghi-chu.doc',
              )
            }
            className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-left transition-colors hover:border-blue-300 hover:bg-blue-50/50 disabled:opacity-60 dark:border-slate-800 dark:bg-slate-800/60 dark:hover:border-blue-800 dark:hover:bg-blue-950/30"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-100 text-blue-700 dark:bg-blue-950/70 dark:text-blue-400">
              <FileText className="h-4.5 w-4.5" strokeWidth={1.75} />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Sổ tay ghi chú Word (.doc)
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                {downloadingKey === 'notes-doc'
                  ? 'Đang tạo file...'
                  : 'Xuất toàn bộ ghi chú gọn đẹp để đọc hoặc in ấn'}
              </p>
            </div>
          </button>

          <button
            type="button"
            disabled={downloadingKey !== null}
            onClick={() =>
              void handleExport(
                'calendar-ics',
                '/exports/calendar.ics',
                'notebook-schedule.ics',
              )
            }
            className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-left transition-colors hover:border-blue-300 hover:bg-blue-50/50 disabled:opacity-60 dark:border-slate-800 dark:bg-slate-800/60 dark:hover:border-blue-800 dark:hover:bg-blue-950/30"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-200/80 text-slate-700 dark:bg-slate-700 dark:text-slate-200">
              <Calendar className="h-4.5 w-4.5" strokeWidth={1.75} />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Đồng bộ Lịch biểu (.ics)
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                {downloadingKey === 'calendar-ics'
                  ? 'Đang tạo file...'
                  : 'Nhập nhanh vào Google Calendar / Apple Calendar'}
              </p>
            </div>
          </button>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3 text-[11px] text-slate-400 dark:border-slate-800">
          <span>Định dạng kỹ thuật khác:</span>
          <button
            type="button"
            disabled={downloadingKey !== null}
            onClick={() =>
              void handleExport('notes-md', '/exports/notes?format=md', 'notebook-notes.md')
            }
            className="inline-flex items-center gap-1 font-medium text-slate-500 hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-400"
          >
            <Clock className="h-3 w-3" strokeWidth={1.75} />
            Markdown (.md)
          </button>
          <span>·</span>
          <button
            type="button"
            disabled={downloadingKey !== null}
            onClick={() =>
              void handleExport(
                'notes-json',
                '/exports/notes?format=json',
                'notebook-notes.json',
              )
            }
            className="font-medium text-slate-500 hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-400"
          >
            JSON (.json)
          </button>
        </div>
      </section>

      <HabitHeatmapCard habits={habits} />
    </div>
  );
}
