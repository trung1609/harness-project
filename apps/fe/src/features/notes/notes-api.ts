import { apiFetch, type ApiFetchOptions } from '../../lib/api/client';
import type { TagItem } from '../tags/tags-api';
import type { TaskItem } from '../tasks/tasks-api';

export interface NoteItem {
  id: string;
  ownerId: string;
  title: string;
  body: string;
  startsAt: string;
  updatedAt: string;
  deletedAt?: string | null;
  isPinned?: boolean;
  pinnedAt?: string | null;
  tags?: TagItem[];
}

export interface NoteRevisionItem {
  id: string;
  ownerId: string;
  noteId: string;
  title: string;
  body: string;
  createdAt: string;
}

export interface PaginatedResponse<T> {
  items: T[];
  page: number;
  pageSize: 10 | 20 | 30 | 40 | 50;
  totalItems: number;
}

export interface ListNotesFilters {
  q?: string;
  tagId?: string;
}

export function createNotesApiClient(
  baseOptions: Pick<ApiFetchOptions, 'fetchImpl' | 'baseUrl' | 'cookieSource'> = {},
) {
  return {
    listNotes(page = 1, pageSize = 10, filters: ListNotesFilters = {}) {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
      });
      if (filters.q) params.set('q', filters.q);
      if (filters.tagId) params.set('tagId', filters.tagId);
      return apiFetch<PaginatedResponse<NoteItem>>(`/notes?${params.toString()}`, {
        ...baseOptions,
        method: 'GET',
      });
    },
    getNote(noteId: string) {
      return apiFetch<NoteItem>(`/notes/${encodeURIComponent(noteId)}`, {
        ...baseOptions,
        method: 'GET',
      });
    },
    createNote(input: { title: string; body: string; startsAt?: string }) {
      return apiFetch<NoteItem>('/notes', {
        ...baseOptions,
        method: 'POST',
        body: input,
      });
    },
    updateNote(
      noteId: string,
      patch: {
        title?: string;
        body?: string;
        startsAt?: string;
        isPinned?: boolean;
      },
    ) {
      return apiFetch<NoteItem>(`/notes/${encodeURIComponent(noteId)}`, {
        ...baseOptions,
        method: 'PATCH',
        body: patch,
      });
    },
    deleteNote(noteId: string) {
      return apiFetch<void>(`/notes/${encodeURIComponent(noteId)}`, {
        ...baseOptions,
        method: 'DELETE',
      });
    },
    listArchivedNotes(page = 1, pageSize = 10) {
      return apiFetch<PaginatedResponse<NoteItem>>(
        `/notes/archived?page=${page}&pageSize=${pageSize}`,
        { ...baseOptions, method: 'GET' },
      );
    },
    restoreNote(noteId: string) {
      return apiFetch<NoteItem>(`/notes/${encodeURIComponent(noteId)}/restore`, {
        ...baseOptions,
        method: 'POST',
      });
    },
    permanentlyDeleteNote(noteId: string) {
      return apiFetch<void>(`/notes/${encodeURIComponent(noteId)}/permanent`, {
        ...baseOptions,
        method: 'DELETE',
      });
    },
    permanentlyDeleteAllArchivedNotes() {
      return apiFetch<{ deletedCount: number }>('/notes/archived/permanent', {
        ...baseOptions,
        method: 'DELETE',
      });
    },
    listLinkedTasks(noteId: string, page = 1, pageSize = 20) {
      return apiFetch<PaginatedResponse<TaskItem>>(
        `/notes/${encodeURIComponent(noteId)}/tasks?page=${page}&pageSize=${pageSize}`,
        { ...baseOptions, method: 'GET' },
      );
    },
    listRevisions(noteId: string) {
      return apiFetch<{ items: NoteRevisionItem[] }>(
        `/notes/${encodeURIComponent(noteId)}/revisions`,
        { ...baseOptions, method: 'GET' },
      );
    },
    restoreRevision(noteId: string, revisionId: string) {
      return apiFetch<NoteItem>(
        `/notes/${encodeURIComponent(noteId)}/revisions/${encodeURIComponent(revisionId)}/restore`,
        { ...baseOptions, method: 'POST' },
      );
    },
  };
}
