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

export interface NoteShareStatus {
  active: boolean;
  shareId?: string;
  expiresAt?: string | null;
  viewCount?: number;
  createdAt?: string;
}

export interface CreatedNoteShare {
  shareId: string;
  token: string;
  sharePath: string;
  expiresAt: string | null;
  createdAt: string;
}

export interface PublicSharedNote {
  title: string;
  bodyHtml: string;
  startsAt: string;
  updatedAt: string;
  tags: Array<{ name: string; color: string }>;
}

export interface RelatedNoteItem {
  id: string;
  title: string;
  updatedAt: string;
  similarity: number;
  reason: 'semantic' | 'shared_tag';
}

export interface KnowledgeGraphNode {
  id: string;
  kind: 'note' | 'task' | 'tag';
  label: string;
  meta?: string;
}

export interface KnowledgeGraphEdge {
  source: string;
  target: string;
  kind: 'task_note' | 'tag' | 'semantic';
  weight: number;
}

export interface SemanticNoteItem extends NoteItem {
  score: number;
  matchType: 'hybrid' | 'keyword' | 'semantic';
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
        saveRevision?: boolean;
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
    getShareStatus(noteId: string) {
      return apiFetch<NoteShareStatus>(
        `/notes/${encodeURIComponent(noteId)}/share`,
        { ...baseOptions, method: 'GET' },
      );
    },
    createShare(noteId: string, expiresInDays?: number | null) {
      return apiFetch<CreatedNoteShare>(
        `/notes/${encodeURIComponent(noteId)}/share`,
        {
          ...baseOptions,
          method: 'POST',
          body: expiresInDays !== undefined ? { expiresInDays } : {},
        },
      );
    },
    revokeShare(noteId: string) {
      return apiFetch<{ revoked: boolean }>(
        `/notes/${encodeURIComponent(noteId)}/share`,
        { ...baseOptions, method: 'DELETE' },
      );
    },
    getPublicNote(token: string) {
      return apiFetch<PublicSharedNote>(
        `/public/notes/${encodeURIComponent(token)}`,
        { ...baseOptions, method: 'GET', skipRefreshOn401: true },
      );
    },
    syncPublicNote(token: string, since?: string) {
      const query = since ? `?since=${encodeURIComponent(since)}` : '';
      return apiFetch<
        { changed: false } | { changed: true; note: PublicSharedNote }
      >(
        `/public/notes/${encodeURIComponent(token)}/snapshot${query}`,
        { ...baseOptions, method: 'GET', skipRefreshOn401: true },
      );
    },
    semanticSearchNotes(q: string, limit = 10) {
      return apiFetch<{ items: SemanticNoteItem[]; semanticEnabled: boolean }>(
        `/notes/semantic-search?q=${encodeURIComponent(q)}&limit=${limit}`,
        { ...baseOptions, method: 'GET' },
      );
    },
    reindexEmbeddings() {
      return apiFetch<{ indexed: number; totalChecked: number }>(
        '/notes/reindex-embeddings',
        { ...baseOptions, method: 'POST', body: {} },
      );
    },
    getRelatedNotes(noteId: string) {
      return apiFetch<{ items: RelatedNoteItem[] }>(
        `/notes/${encodeURIComponent(noteId)}/related`,
        { ...baseOptions, method: 'GET' },
      );
    },
    getKnowledgeGraph() {
      return apiFetch<{ nodes: KnowledgeGraphNode[]; edges: KnowledgeGraphEdge[] }>(
        '/knowledge-graph',
        { ...baseOptions, method: 'GET' },
      );
    },
  };
}
