import { apiFetch, type ApiFetchOptions } from '../../lib/api/client';
import type { NoteItem, PaginatedResponse } from '../notes/notes-api';
import type { TagItem } from '../tags/tags-api';

export type TaskProgress = 'TODO' | 'IN_PROGRESS' | 'DONE';
export type RecurrenceType = 'DAILY' | 'WEEKDAYS' | 'WEEKLY' | 'MONTHLY';
export type TaskDisplayStatus =
  | 'NOT_STARTED'
  | 'TODO'
  | 'IN_PROGRESS'
  | 'DONE'
  | 'OVERDUE';

export interface TaskSubtaskItem {
  id: string;
  ownerId: string;
  taskId: string;
  title: string;
  isDone: boolean;
  position: number;
  createdAt: string;
}

export interface TaskItem {
  id: string;
  ownerId: string;
  seriesId: string | null;
  title: string;
  scheduledDate: string;
  startTime: string;
  endTime: string;
  progress: TaskProgress;
  displayStatus: TaskDisplayStatus;
  lateDays: number;
  completedAt: string | null;
  deletedAt?: string | null;
  tags?: TagItem[];
  subtasks?: TaskSubtaskItem[];
}

export interface ListTasksFilters {
  q?: string;
  tagId?: string;
  progress?: TaskProgress;
  dateFrom?: string;
  dateTo?: string;
}

export interface TimetableWeekResponse {
  weekStart: string;
  weekEnd: string;
  dates: string[];
  tasks: TaskItem[];
}

export interface FreeSlotItem {
  date: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
}

export function createTasksApiClient(
  baseOptions: Pick<ApiFetchOptions, 'fetchImpl' | 'baseUrl' | 'cookieSource'> = {},
) {
  return {
    getTimetableWeek(weekStart: string) {
      return apiFetch<TimetableWeekResponse>(
        `/timetable/weeks?weekStart=${encodeURIComponent(weekStart)}`,
        { ...baseOptions, method: 'GET' },
      );
    },
    getFreeSlots(dateFrom: string, dateTo: string, minMinutes = 30) {
      return apiFetch<{ dateFrom: string; dateTo: string; slots: FreeSlotItem[] }>(
        `/timetable/free-slots?dateFrom=${encodeURIComponent(dateFrom)}&dateTo=${encodeURIComponent(dateTo)}&minMinutes=${minMinutes}`,
        { ...baseOptions, method: 'GET' },
      );
    },
    getTask(taskId: string) {
      return apiFetch<TaskItem>(`/tasks/${encodeURIComponent(taskId)}`, {
        ...baseOptions,
        method: 'GET',
      });
    },
    listTasks(page = 1, pageSize = 10, filters: ListTasksFilters = {}) {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
      });
      if (filters.q) params.set('q', filters.q);
      if (filters.tagId) params.set('tagId', filters.tagId);
      if (filters.progress) params.set('progress', filters.progress);
      if (filters.dateFrom) params.set('dateFrom', filters.dateFrom);
      if (filters.dateTo) params.set('dateTo', filters.dateTo);
      return apiFetch<PaginatedResponse<TaskItem>>(`/tasks?${params.toString()}`, {
        ...baseOptions,
        method: 'GET',
      });
    },
    createTask(input: {
      title: string;
      scheduledDate: string;
      startTime: string;
      endTime: string;
      progress?: TaskProgress;
    }) {
      return apiFetch<TaskItem>('/tasks', {
        ...baseOptions,
        method: 'POST',
        body: input,
      });
    },
    createWeeklySeries(input: {
      title: string;
      scheduledDate: string;
      startTime: string;
      endTime: string;
      progress?: TaskProgress;
      recurrenceType?: RecurrenceType;
      untilDate?: string;
      occurrenceCount?: number;
    }) {
      return apiFetch<{ seriesId: string; occurrences: TaskItem[] }>(
        '/task-series',
        {
          ...baseOptions,
          method: 'POST',
          body: input,
        },
      );
    },
    setProgress(taskId: string, progress: TaskProgress) {
      return apiFetch<TaskItem>(`/tasks/${encodeURIComponent(taskId)}/progress`, {
        ...baseOptions,
        method: 'PUT',
        body: { progress },
      });
    },
    updateTask(
      taskId: string,
      patch: {
        title?: string;
        scheduledDate?: string;
        startTime?: string;
        endTime?: string;
      },
    ) {
      return apiFetch<TaskItem>(`/tasks/${encodeURIComponent(taskId)}`, {
        ...baseOptions,
        method: 'PATCH',
        body: patch,
      });
    },
    editSeries(
      seriesId: string,
      anchorTaskId: string,
      selection: {
        scope: 'CURRENT' | 'SELECTED' | 'ALL';
        additionalTaskIds?: string[];
      },
      changes: {
        title?: string;
        scheduledDate?: string;
        startTime?: string;
        endTime?: string;
      },
    ) {
      return apiFetch<TaskItem[]>(
        `/task-series/${encodeURIComponent(seriesId)}/weeks/${encodeURIComponent(anchorTaskId)}`,
        {
          ...baseOptions,
          method: 'PATCH',
          body: { selection, changes },
        },
      );
    },
    deleteTask(taskId: string) {
      return apiFetch<void>(`/tasks/${encodeURIComponent(taskId)}`, {
        ...baseOptions,
        method: 'DELETE',
      });
    },
    deleteSeriesOccurrences(
      seriesId: string,
      spec: {
        scope: 'SELECTED_FUTURE' | 'EXCEPT_DISPLAYED_WEEK' | 'ALL';
        weekStart?: string;
        taskIds?: string[];
      },
    ) {
      return apiFetch<{ deletedCount: number }>(
        `/task-series/${encodeURIComponent(seriesId)}/deletions`,
        {
          ...baseOptions,
          method: 'POST',
          body: spec,
        },
      );
    },
    listTaskNotes(taskId: string, page = 1, pageSize = 10) {
      return apiFetch<PaginatedResponse<NoteItem>>(
        `/tasks/${encodeURIComponent(taskId)}/notes?page=${page}&pageSize=${pageSize}`,
        { ...baseOptions, method: 'GET' },
      );
    },
    linkNote(taskId: string, noteId: string) {
      return apiFetch<void>(
        `/tasks/${encodeURIComponent(taskId)}/notes/${encodeURIComponent(noteId)}`,
        { ...baseOptions, method: 'PUT' },
      );
    },
    unlinkNote(taskId: string, noteId: string) {
      return apiFetch<void>(
        `/tasks/${encodeURIComponent(taskId)}/notes/${encodeURIComponent(noteId)}`,
        { ...baseOptions, method: 'DELETE' },
      );
    },
    listArchivedTasks(page = 1, pageSize = 10) {
      return apiFetch<PaginatedResponse<TaskItem>>(
        `/tasks/archived?page=${page}&pageSize=${pageSize}`,
        { ...baseOptions, method: 'GET' },
      );
    },
    restoreTask(taskId: string) {
      return apiFetch<TaskItem>(`/tasks/${encodeURIComponent(taskId)}/restore`, {
        ...baseOptions,
        method: 'POST',
      });
    },
    permanentlyDeleteTask(taskId: string) {
      return apiFetch<void>(`/tasks/${encodeURIComponent(taskId)}/permanent`, {
        ...baseOptions,
        method: 'DELETE',
      });
    },
    permanentlyDeleteAllArchivedTasks() {
      return apiFetch<{ deletedCount: number }>('/tasks/archived/permanent', {
        ...baseOptions,
        method: 'DELETE',
      });
    },
    createSubtask(taskId: string, title: string) {
      return apiFetch<TaskSubtaskItem>(
        `/tasks/${encodeURIComponent(taskId)}/subtasks`,
        { ...baseOptions, method: 'POST', body: { title } },
      );
    },
    updateSubtask(
      taskId: string,
      subtaskId: string,
      patch: { title?: string; isDone?: boolean },
    ) {
      return apiFetch<TaskSubtaskItem>(
        `/tasks/${encodeURIComponent(taskId)}/subtasks/${encodeURIComponent(subtaskId)}`,
        { ...baseOptions, method: 'PATCH', body: patch },
      );
    },
    deleteSubtask(taskId: string, subtaskId: string) {
      return apiFetch<void>(
        `/tasks/${encodeURIComponent(taskId)}/subtasks/${encodeURIComponent(subtaskId)}`,
        { ...baseOptions, method: 'DELETE' },
      );
    },
  };
}
