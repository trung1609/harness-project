import { apiFetch, type ApiFetchOptions } from '../../lib/api/client';

export interface DailyInsightPoint {
  date: string;
  total: number;
  done: number;
  inProgress?: number;
  todo?: number;
  overdue?: number;
  focusMinutes: number;
  focusSeconds?: number;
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
  completionRate?: number;
  totalFocusMinutes: number;
  totalFocusSeconds?: number;
  focusSessionsCount?: number;
  notesUpdatedInRange?: number;
  totalActiveNotes?: number;
  subtasksDone?: number;
  subtasksTotal?: number;
  streakDays: number;
  dailyStats: DailyInsightPoint[];
}

export interface FocusSessionDto {
  id: string;
  ownerId: string;
  taskId: string | null;
  durationMinutes: number;
  durationSeconds: number;
  startedAt: string;
  completedAt: string;
}

export function createInsightsApiClient(
  baseOptions: Pick<ApiFetchOptions, 'fetchImpl' | 'baseUrl' | 'cookieSource'> = {},
) {
  return {
    getInsights(range: 'week' | 'month' = 'week') {
      return apiFetch<InsightsSummary>(`/insights?range=${range}`, {
        ...baseOptions,
        method: 'GET',
      });
    },
    startFocusSession(taskId?: string | null) {
      return apiFetch<FocusSessionDto>('/focus-sessions/start', {
        ...baseOptions,
        method: 'POST',
        body: { taskId: taskId || null },
      });
    },
    updateFocusSession(
      sessionId: string,
      durationSeconds: number,
      taskId?: string | null,
    ) {
      return apiFetch<FocusSessionDto>(
        `/focus-sessions/${encodeURIComponent(sessionId)}`,
        {
          ...baseOptions,
          method: 'PATCH',
          body: {
            durationSeconds,
            ...(taskId !== undefined ? { taskId: taskId || null } : {}),
          },
        },
      );
    },
    recordFocusSession(taskId: string, durationMinutes: number) {
      return apiFetch<FocusSessionDto>(
        `/tasks/${encodeURIComponent(taskId)}/focus-sessions`,
        {
          ...baseOptions,
          method: 'POST',
          body: { durationMinutes },
        },
      );
    },
  };
}
