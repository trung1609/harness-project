import { apiFetch, type ApiFetchOptions } from '../../lib/api/client';

export type TagColor = 'blue' | 'emerald' | 'amber' | 'rose' | 'slate';

export interface TagItem {
  id: string;
  ownerId: string;
  name: string;
  color: TagColor;
  createdAt: string;
}

export function createTagsApiClient(
  baseOptions: Pick<ApiFetchOptions, 'fetchImpl' | 'baseUrl' | 'cookieSource'> = {},
) {
  return {
    listTags() {
      return apiFetch<{ items: TagItem[] }>('/tags', {
        ...baseOptions,
        method: 'GET',
      });
    },
    createTag(input: { name: string; color?: TagColor }) {
      return apiFetch<TagItem>('/tags', {
        ...baseOptions,
        method: 'POST',
        body: input,
      });
    },
    updateTag(tagId: string, patch: { name?: string; color?: TagColor }) {
      return apiFetch<TagItem>(`/tags/${encodeURIComponent(tagId)}`, {
        ...baseOptions,
        method: 'PATCH',
        body: patch,
      });
    },
    deleteTag(tagId: string) {
      return apiFetch<void>(`/tags/${encodeURIComponent(tagId)}`, {
        ...baseOptions,
        method: 'DELETE',
      });
    },
    attachToTask(taskId: string, tagId: string) {
      return apiFetch<void>(
        `/tasks/${encodeURIComponent(taskId)}/tags/${encodeURIComponent(tagId)}`,
        { ...baseOptions, method: 'PUT' },
      );
    },
    detachFromTask(taskId: string, tagId: string) {
      return apiFetch<void>(
        `/tasks/${encodeURIComponent(taskId)}/tags/${encodeURIComponent(tagId)}`,
        { ...baseOptions, method: 'DELETE' },
      );
    },
    attachToNote(noteId: string, tagId: string) {
      return apiFetch<void>(
        `/notes/${encodeURIComponent(noteId)}/tags/${encodeURIComponent(tagId)}`,
        { ...baseOptions, method: 'PUT' },
      );
    },
    detachFromNote(noteId: string, tagId: string) {
      return apiFetch<void>(
        `/notes/${encodeURIComponent(noteId)}/tags/${encodeURIComponent(tagId)}`,
        { ...baseOptions, method: 'DELETE' },
      );
    },
  };
}
