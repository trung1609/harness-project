import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { addDays } from '../scheduling/vietnam-dates.js';
import { computeTaskStatus, type TaskProgress } from '../tasks/task-status.js';

export interface FocusSessionRecord {
  id: string;
  ownerId: string;
  taskId: string | null;
  durationMinutes: number;
  durationSeconds: number;
  startedAt: Date;
  completedAt: Date;
}

export interface DailyInsightPoint {
  date: string;
  total: number;
  done: number;
  inProgress: number;
  todo: number;
  overdue: number;
  focusMinutes: number;
  focusSeconds: number;
}

export type AmbientSoundMode = 'off' | 'white_noise' | 'light_rain';

export interface FocusPreferences {
  dailyFocusGoalMinutes: number;
  ambientSound: AmbientSoundMode;
  ambientVolume: number;
  playDuringBreak: boolean;
}

export interface HabitSeriesSummary {
  seriesId: string;
  title: string;
  recurrenceType: string;
  scheduledCount: number;
  doneCount: number;
  completionRate: number;
  currentStreak: number;
  bestStreak: number;
}

export interface HabitHeatmapPoint {
  date: string;
  scheduledCount: number;
  doneCount: number;
  focusMinutes: number;
}

export interface HabitStatsResponse {
  days: number;
  startDate: string;
  endDate: string;
  overallStreakDays: number;
  bestOverallStreakDays: number;
  seriesHabits: HabitSeriesSummary[];
  heatmap: HabitHeatmapPoint[];
}

export interface InsightsSummary {
  range: 'week' | 'month';
  startDate: string;
  endDate: string;
  totalTasks: number;
  doneOnTime: number;
  doneLate: number;
  overdueCount: number;
  inProgressCount: number;
  todoCount: number;
  completionRate: number;
  totalFocusMinutes: number;
  totalFocusSeconds: number;
  focusSessionsCount: number;
  notesUpdatedInRange: number;
  totalActiveNotes: number;
  subtasksDone: number;
  subtasksTotal: number;
  streakDays: number;
  dailyStats: DailyInsightPoint[];
}

const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000;

function toVietnamDateString(date: Date): string {
  return new Date(date.getTime() + VIETNAM_OFFSET_MS).toISOString().slice(0, 10);
}

/**
 * Computes personal productivity insights and records focus timer sessions from start timestamp.
 */
export class InsightsService {
  constructor(private readonly pool: Pool) {}

  async startFocusSession(
    ownerId: string,
    taskId?: string | null,
    now: Date = new Date(),
  ): Promise<FocusSessionRecord | null> {
    let resolvedTaskId: string | null = null;
    if (taskId) {
      const ownCheck = await this.pool.query<{ id: string }>(
        `SELECT id FROM tasks WHERE owner_id = $1 AND id = $2 AND deleted_at IS NULL`,
        [ownerId, taskId],
      );
      if (ownCheck.rows.length === 0) return null;
      resolvedTaskId = taskId;
    }

    const id = randomUUID();
    const res = await this.pool.query<{
      id: string;
      owner_id: string;
      task_id: string | null;
      duration_minutes: number;
      duration_seconds: number;
      started_at: Date;
      completed_at: Date;
    }>(
      `INSERT INTO task_focus_sessions
         (id, owner_id, task_id, duration_minutes, duration_seconds, started_at, completed_at)
       VALUES ($1, $2, $3, 0, 0, $4::timestamptz, $4::timestamptz)
       RETURNING id, owner_id, task_id, duration_minutes, duration_seconds, started_at, completed_at`,
      [id, ownerId, resolvedTaskId, now],
    );
    const row = res.rows[0];
    return {
      id: row.id,
      ownerId: row.owner_id,
      taskId: row.task_id,
      durationMinutes: row.duration_minutes,
      durationSeconds: row.duration_seconds,
      startedAt: row.started_at,
      completedAt: row.completed_at,
    };
  }

  async updateFocusSession(
    ownerId: string,
    sessionId: string,
    durationSeconds: number,
    taskId?: string | null,
    now: Date = new Date(),
  ): Promise<FocusSessionRecord | null> {
    const safeSeconds = Math.max(0, Math.min(14400, Math.round(durationSeconds)));
    const safeMinutes = Math.min(240, Math.round(safeSeconds / 60));

    let resolvedTaskId: string | null | undefined = undefined;
    if (taskId !== undefined) {
      if (taskId === null || taskId === '') {
        resolvedTaskId = null;
      } else {
        const ownCheck = await this.pool.query<{ id: string }>(
          `SELECT id FROM tasks WHERE owner_id = $1 AND id = $2 AND deleted_at IS NULL`,
          [ownerId, taskId],
        );
        if (ownCheck.rows.length === 0) return null;
        resolvedTaskId = taskId;
      }
    }

    const res =
      resolvedTaskId === undefined
        ? await this.pool.query<{
            id: string;
            owner_id: string;
            task_id: string | null;
            duration_minutes: number;
            duration_seconds: number;
            started_at: Date;
            completed_at: Date;
          }>(
            `UPDATE task_focus_sessions
             SET duration_seconds = $3,
                 duration_minutes = $4,
                 completed_at = $5::timestamptz
             WHERE id = $1 AND owner_id = $2
             RETURNING id, owner_id, task_id, duration_minutes, duration_seconds, started_at, completed_at`,
            [sessionId, ownerId, safeSeconds, safeMinutes, now],
          )
        : await this.pool.query<{
            id: string;
            owner_id: string;
            task_id: string | null;
            duration_minutes: number;
            duration_seconds: number;
            started_at: Date;
            completed_at: Date;
          }>(
            `UPDATE task_focus_sessions
             SET duration_seconds = $3,
                 duration_minutes = $4,
                 task_id = $5,
                 completed_at = $6::timestamptz
             WHERE id = $1 AND owner_id = $2
             RETURNING id, owner_id, task_id, duration_minutes, duration_seconds, started_at, completed_at`,
            [sessionId, ownerId, safeSeconds, safeMinutes, resolvedTaskId, now],
          );

    const row = res.rows[0];
    if (!row) return null;
    return {
      id: row.id,
      ownerId: row.owner_id,
      taskId: row.task_id,
      durationMinutes: row.duration_minutes,
      durationSeconds: row.duration_seconds,
      startedAt: row.started_at,
      completedAt: row.completed_at,
    };
  }

  async recordFocusSession(
    ownerId: string,
    taskId: string,
    durationMinutes: number,
    now: Date = new Date(),
  ): Promise<FocusSessionRecord | null> {
    const ownCheck = await this.pool.query<{ id: string }>(
      `SELECT id FROM tasks WHERE owner_id = $1 AND id = $2 AND deleted_at IS NULL`,
      [ownerId, taskId],
    );
    if (ownCheck.rows.length === 0) return null;

    const id = randomUUID();
    const durationSeconds = Math.max(0, Math.min(14400, durationMinutes * 60));
    const startedAt = new Date(now.getTime() - durationSeconds * 1000);
    const res = await this.pool.query<{
      id: string;
      owner_id: string;
      task_id: string | null;
      duration_minutes: number;
      duration_seconds: number;
      started_at: Date;
      completed_at: Date;
    }>(
      `INSERT INTO task_focus_sessions
         (id, owner_id, task_id, duration_minutes, duration_seconds, started_at, completed_at)
       VALUES ($1, $2, $3, $4, $5, $6::timestamptz, $7::timestamptz)
       RETURNING id, owner_id, task_id, duration_minutes, duration_seconds, started_at, completed_at`,
      [id, ownerId, taskId, durationMinutes, durationSeconds, startedAt, now],
    );
    const row = res.rows[0];
    return {
      id: row.id,
      ownerId: row.owner_id,
      taskId: row.task_id,
      durationMinutes: row.duration_minutes,
      durationSeconds: row.duration_seconds,
      startedAt: row.started_at,
      completedAt: row.completed_at,
    };
  }

  async getInsights(
    ownerId: string,
    range: 'week' | 'month',
    now: Date = new Date(),
  ): Promise<InsightsSummary> {
    const days = range === 'week' ? 7 : 30;
    const endDate = toVietnamDateString(now);
    const startDate = addDays(endDate, -(days - 1));

    const [tasksRes, focusRes, streakRes, notesRes, subtasksRes] =
      await Promise.all([
        this.pool.query<{
          scheduled_date: string;
          start_time: string;
          progress: TaskProgress;
          completed_at: Date | null;
        }>(
          `SELECT TO_CHAR(scheduled_date, 'YYYY-MM-DD') AS scheduled_date,
                  start_time::text AS start_time,
                  progress,
                  completed_at
           FROM tasks
           WHERE owner_id = $1
             AND deleted_at IS NULL
             AND scheduled_date BETWEEN $2::date AND $3::date`,
          [ownerId, startDate, endDate],
        ),
        this.pool.query<{
          focus_date: string;
          seconds: string;
          sessions: string;
        }>(
          `SELECT TO_CHAR((started_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, 'YYYY-MM-DD') AS focus_date,
                  COALESCE(SUM(duration_seconds), 0)::text AS seconds,
                  COUNT(*) FILTER (WHERE duration_seconds > 0)::text AS sessions
           FROM task_focus_sessions
           WHERE owner_id = $1
             AND (started_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date BETWEEN $2::date AND $3::date
           GROUP BY 1`,
          [ownerId, startDate, endDate],
        ),
        this.pool.query<{ done_date: string }>(
          `SELECT DISTINCT TO_CHAR((completed_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, 'YYYY-MM-DD') AS done_date
           FROM tasks
           WHERE owner_id = $1
             AND deleted_at IS NULL
             AND progress = 'DONE'
             AND completed_at IS NOT NULL`,
          [ownerId],
        ),
        this.pool.query<{
          total_active: string;
          updated_in_range: string;
        }>(
          `SELECT COUNT(*)::text AS total_active,
                  COUNT(*) FILTER (
                    WHERE (updated_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date BETWEEN $2::date AND $3::date
                  )::text AS updated_in_range
           FROM notes
           WHERE owner_id = $1
             AND deleted_at IS NULL`,
          [ownerId, startDate, endDate],
        ),
        this.pool.query<{
          total_subtasks: string;
          done_subtasks: string;
        }>(
          `SELECT COUNT(ts.id)::text AS total_subtasks,
                  COUNT(ts.id) FILTER (WHERE ts.is_done = TRUE)::text AS done_subtasks
           FROM task_subtasks ts
           JOIN tasks t ON t.id = ts.task_id
           WHERE t.owner_id = $1
             AND t.deleted_at IS NULL
             AND t.scheduled_date BETWEEN $2::date AND $3::date`,
          [ownerId, startDate, endDate],
        ),
      ]);

    const dailyMap = new Map<string, DailyInsightPoint>();
    for (let i = 0; i < days; i += 1) {
      const d = addDays(startDate, i);
      dailyMap.set(d, {
        date: d,
        total: 0,
        done: 0,
        inProgress: 0,
        todo: 0,
        overdue: 0,
        focusMinutes: 0,
        focusSeconds: 0,
      });
    }

    let doneOnTime = 0;
    let doneLate = 0;
    let overdueCount = 0;
    let inProgressCount = 0;
    let todoCount = 0;

    for (const row of tasksRes.rows) {
      const point = dailyMap.get(row.scheduled_date);
      if (point) point.total += 1;

      const status = computeTaskStatus(
        {
          scheduledDate: row.scheduled_date,
          startTime: row.start_time,
          progress: row.progress,
          completedAt: row.completed_at,
        },
        now,
      );

      if (status.displayStatus === 'DONE') {
        if (point) point.done += 1;
        if (status.lateDays > 0) doneLate += 1;
        else doneOnTime += 1;
      } else if (status.displayStatus === 'OVERDUE') {
        if (point) point.overdue += 1;
        overdueCount += 1;
      } else if (status.displayStatus === 'IN_PROGRESS') {
        if (point) point.inProgress += 1;
        inProgressCount += 1;
      } else {
        if (point) point.todo += 1;
        todoCount += 1;
      }
    }

    let totalFocusSeconds = 0;
    let focusSessionsCount = 0;
    for (const row of focusRes.rows) {
      const secs = Number(row.seconds);
      const sessions = Number(row.sessions);
      totalFocusSeconds += secs;
      focusSessionsCount += sessions;
      const point = dailyMap.get(row.focus_date);
      if (point) {
        point.focusSeconds += secs;
        point.focusMinutes = Math.round(point.focusSeconds / 60);
      }
    }

    const doneDates = new Set(streakRes.rows.map((r) => r.done_date));
    let streakDays = 0;
    let cursor = doneDates.has(endDate) ? endDate : addDays(endDate, -1);
    while (doneDates.has(cursor)) {
      streakDays += 1;
      cursor = addDays(cursor, -1);
    }

    const totalTasks = tasksRes.rows.length;
    const totalDone = doneOnTime + doneLate;
    const completionRate =
      totalTasks > 0 ? Math.round((totalDone / totalTasks) * 100) : 0;

    return {
      range,
      startDate,
      endDate,
      totalTasks,
      doneOnTime,
      doneLate,
      overdueCount,
      inProgressCount,
      todoCount,
      completionRate,
      totalFocusMinutes: Math.round(totalFocusSeconds / 60),
      totalFocusSeconds,
      focusSessionsCount,
      notesUpdatedInRange: Number(notesRes.rows[0]?.updated_in_range ?? 0),
      totalActiveNotes: Number(notesRes.rows[0]?.total_active ?? 0),
      subtasksDone: Number(subtasksRes.rows[0]?.done_subtasks ?? 0),
      subtasksTotal: Number(subtasksRes.rows[0]?.total_subtasks ?? 0),
      streakDays,
      dailyStats: Array.from(dailyMap.values()),
    };
  }

  /**
   * Returns 90-day (or N-day) habit heatmap and recurring task-series streaks in Asia/Ho_Chi_Minh.
   */
  async getHabitStats(
    ownerId: string,
    days = 90,
    now: Date = new Date(),
  ): Promise<HabitStatsResponse> {
    const safeDays = Math.max(7, Math.min(180, Math.round(days)));
    const endDate = toVietnamDateString(now);
    const startDate = addDays(endDate, -(safeDays - 1));

    const [tasksRes, focusRes] = await Promise.all([
      this.pool.query<{
        series_id: string | null;
        recurrence_type: string | null;
        title: string;
        scheduled_date: string;
        progress: TaskProgress;
      }>(
        `SELECT t.series_id,
                ts.recurrence_type,
                t.title,
                TO_CHAR(t.scheduled_date, 'YYYY-MM-DD') AS scheduled_date,
                t.progress
         FROM tasks t
         LEFT JOIN task_series ts ON ts.owner_id = t.owner_id AND ts.id = t.series_id
         WHERE t.owner_id = $1
           AND t.deleted_at IS NULL
           AND t.scheduled_date BETWEEN $2::date AND $3::date
         ORDER BY t.scheduled_date ASC`,
        [ownerId, startDate, endDate],
      ),
      this.pool.query<{
        focus_date: string;
        minutes: string;
      }>(
        `SELECT TO_CHAR((started_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, 'YYYY-MM-DD') AS focus_date,
                ROUND(COALESCE(SUM(duration_seconds), 0) / 60.0)::text AS minutes
         FROM task_focus_sessions
         WHERE owner_id = $1
           AND (started_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date BETWEEN $2::date AND $3::date
         GROUP BY 1`,
        [ownerId, startDate, endDate],
      ),
    ]);

    const heatmapMap = new Map<string, HabitHeatmapPoint>();
    for (let i = 0; i < safeDays; i += 1) {
      const d = addDays(startDate, i);
      heatmapMap.set(d, { date: d, scheduledCount: 0, doneCount: 0, focusMinutes: 0 });
    }

    const seriesGroups = new Map<
      string,
      {
        title: string;
        recurrenceType: string;
        occurrences: Array<{ date: string; done: boolean }>;
      }
    >();

    for (const row of tasksRes.rows) {
      const pt = heatmapMap.get(row.scheduled_date);
      if (pt) {
        pt.scheduledCount += 1;
        if (row.progress === 'DONE') pt.doneCount += 1;
      }
      if (row.series_id) {
        let group = seriesGroups.get(row.series_id);
        if (!group) {
          group = {
            title: row.title,
            recurrenceType: row.recurrence_type ?? 'WEEKLY',
            occurrences: [],
          };
          seriesGroups.set(row.series_id, group);
        }
        group.occurrences.push({
          date: row.scheduled_date,
          done: row.progress === 'DONE',
        });
      }
    }

    for (const row of focusRes.rows) {
      const pt = heatmapMap.get(row.focus_date);
      if (pt) {
        pt.focusMinutes = Number(row.minutes);
      }
    }

    const heatmap = Array.from(heatmapMap.values());
    let overallStreakDays = 0;
    let bestOverallStreakDays = 0;
    let running = 0;
    for (const pt of heatmap) {
      const active = pt.doneCount > 0 || pt.focusMinutes > 0;
      if (active) {
        running += 1;
        if (running > bestOverallStreakDays) bestOverallStreakDays = running;
      } else {
        running = 0;
      }
    }
    for (let i = heatmap.length - 1; i >= 0; i -= 1) {
      const pt = heatmap[i];
      const active = pt.doneCount > 0 || pt.focusMinutes > 0;
      if (active) {
        overallStreakDays += 1;
      } else if (i === heatmap.length - 1) {
        // Allow today not finished yet when checking trailing streak from yesterday.
        continue;
      } else {
        break;
      }
    }

    const seriesHabits: HabitSeriesSummary[] = [];
    for (const [seriesId, group] of seriesGroups.entries()) {
      const scheduledCount = group.occurrences.length;
      const doneCount = group.occurrences.filter((o) => o.done).length;
      let bestStreak = 0;
      let cur = 0;
      for (const occ of group.occurrences) {
        if (occ.done) {
          cur += 1;
          if (cur > bestStreak) bestStreak = cur;
        } else {
          cur = 0;
        }
      }
      let currentStreak = 0;
      const pastOrToday = group.occurrences.filter((o) => o.date <= endDate);
      for (let i = pastOrToday.length - 1; i >= 0; i -= 1) {
        if (pastOrToday[i].done) {
          currentStreak += 1;
        } else if (i === pastOrToday.length - 1 && pastOrToday[i].date === endDate) {
          continue;
        } else {
          break;
        }
      }
      seriesHabits.push({
        seriesId,
        title: group.title,
        recurrenceType: group.recurrenceType,
        scheduledCount,
        doneCount,
        completionRate:
          scheduledCount > 0 ? Math.round((doneCount / scheduledCount) * 100) : 0,
        currentStreak,
        bestStreak,
      });
    }
    seriesHabits.sort((a, b) => b.currentStreak - a.currentStreak || b.doneCount - a.doneCount);

    return {
      days: safeDays,
      startDate,
      endDate,
      overallStreakDays,
      bestOverallStreakDays,
      seriesHabits,
      heatmap,
    };
  }

  async getFocusPreferences(ownerId: string): Promise<FocusPreferences> {
    const res = await this.pool.query<{
      daily_focus_goal_minutes: number;
      ambient_sound: AmbientSoundMode;
      ambient_volume: number;
      play_during_break: boolean;
    }>(
      `SELECT daily_focus_goal_minutes, ambient_sound, ambient_volume, play_during_break
       FROM user_focus_preferences
       WHERE owner_id = $1`,
      [ownerId],
    );
    const row = res.rows[0];
    if (!row) {
      return {
        dailyFocusGoalMinutes: 120,
        ambientSound: 'off',
        ambientVolume: 35,
        playDuringBreak: false,
      };
    }
    return {
      dailyFocusGoalMinutes: row.daily_focus_goal_minutes,
      ambientSound: row.ambient_sound,
      ambientVolume: row.ambient_volume,
      playDuringBreak: row.play_during_break,
    };
  }

  async updateFocusPreferences(
    ownerId: string,
    input: FocusPreferences,
  ): Promise<FocusPreferences> {
    const res = await this.pool.query<{
      daily_focus_goal_minutes: number;
      ambient_sound: AmbientSoundMode;
      ambient_volume: number;
      play_during_break: boolean;
    }>(
      `INSERT INTO user_focus_preferences
         (owner_id, daily_focus_goal_minutes, ambient_sound, ambient_volume, play_during_break, updated_at)
       VALUES ($1, $2, $3, $4, $5, NOW())
       ON CONFLICT (owner_id) DO UPDATE SET
         daily_focus_goal_minutes = EXCLUDED.daily_focus_goal_minutes,
         ambient_sound = EXCLUDED.ambient_sound,
         ambient_volume = EXCLUDED.ambient_volume,
         play_during_break = EXCLUDED.play_during_break,
         updated_at = NOW()
       RETURNING daily_focus_goal_minutes, ambient_sound, ambient_volume, play_during_break`,
      [
        ownerId,
        input.dailyFocusGoalMinutes,
        input.ambientSound,
        input.ambientVolume,
        input.playDuringBreak,
      ],
    );
    const row = res.rows[0];
    return {
      dailyFocusGoalMinutes: row.daily_focus_goal_minutes,
      ambientSound: row.ambient_sound,
      ambientVolume: row.ambient_volume,
      playDuringBreak: row.play_during_break,
    };
  }
}
