import {
  parsePagination,
  type PaginatedResult,
} from '../lists/pagination.js';
import type { TagRecord, TagsRepository } from '../tags/tags.repository.js';
import {
  computeTaskStatus,
  type TaskDisplayStatus,
  type TaskProgress,
} from '../tasks/task-status.js';
import type { EmbeddingsService } from './embeddings.service.js';
import type {
  NoteRecord,
  NoteRevisionRecord,
  NotesRepository,
} from './notes.repository.js';
import type { PublicSharesService } from './public-shares.service.js';

export interface NoteView extends NoteRecord {
  tags?: TagRecord[];
}

export interface NoteBacklinkTaskView {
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
  completedAt: Date | null;
}

export class ResourceNotFoundError extends Error {
  constructor(resource: string) {
    super(`${resource} not found`);
    this.name = 'ResourceNotFoundError';
  }
}

const ARCHIVE_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Application service for owned notes CRUD, 30-day archive/restore, and paginated listing.
 */
export class NotesService {
  constructor(
    private readonly notes: NotesRepository,
    private readonly tagsRepo?: TagsRepository,
    private readonly embeddings?: EmbeddingsService,
    private readonly publicShares?: PublicSharesService,
  ) {}

  private async attachTags(ownerId: string, items: NoteRecord[]): Promise<NoteView[]> {
    if (!this.tagsRepo || items.length === 0) {
      return items.map((item) => ({ ...item, tags: [] }));
    }
    const tagsByNote = await this.tagsRepo.listTagsForNoteIds(
      ownerId,
      items.map((n) => n.id),
    );
    return items.map((item) => ({
      ...item,
      tags: tagsByNote.get(item.id) ?? [],
    }));
  }

  async createNote(
    ownerId: string,
    input: { title: string; body: string; startsAt: Date },
  ): Promise<NoteView> {
    const created = await this.notes.create(ownerId, input);
    if (this.embeddings) {
      void this.embeddings
        .indexNote(ownerId, created.id, created.title, created.body)
        .catch(() => {});
    }
    return { ...created, tags: [] };
  }

  async getNote(ownerId: string, noteId: string): Promise<NoteView> {
    const note = await this.notes.findOwnedById(ownerId, noteId);
    if (!note) {
      throw new ResourceNotFoundError('Note');
    }
    const [withTags] = await this.attachTags(ownerId, [note]);
    return withTags;
  }

  async listNotes(
    ownerId: string,
    rawPage?: unknown,
    rawPageSize?: unknown,
    filters?: { q?: string; tagId?: string },
  ): Promise<PaginatedResult<NoteView>> {
    const pagination = parsePagination(rawPage, rawPageSize);
    const { items, totalItems } = await this.notes.listOwned(
      ownerId,
      pagination,
      filters,
    );
    return {
      items: await this.attachTags(ownerId, items),
      page: pagination.page,
      pageSize: pagination.pageSize,
      totalItems,
    };
  }

  async updateNote(
    ownerId: string,
    noteId: string,
    patch: { title?: string; body?: string; startsAt?: Date; isPinned?: boolean },
    options?: { saveRevision?: boolean },
  ): Promise<NoteView> {
    const updated = await this.notes.updateOwned(ownerId, noteId, patch, options);
    if (!updated) {
      throw new ResourceNotFoundError('Note');
    }
    if (
      this.embeddings &&
      options?.saveRevision !== false &&
      (patch.title !== undefined || patch.body !== undefined)
    ) {
      void this.embeddings
        .indexNote(ownerId, updated.id, updated.title, updated.body)
        .catch(() => {});
    }
    void this.publicShares?.notifyNoteChanged(noteId).catch(() => {});
    const [withTags] = await this.attachTags(ownerId, [updated]);
    return withTags;
  }

  async attachTag(ownerId: string, noteId: string, tagId: string): Promise<void> {
    if (!this.tagsRepo) {
      throw new ResourceNotFoundError('Tag');
    }
    const note = await this.notes.findOwnedById(ownerId, noteId);
    if (!note) throw new ResourceNotFoundError('Note');
    const tag = await this.tagsRepo.findOwnedById(ownerId, tagId);
    if (!tag) throw new ResourceNotFoundError('Tag');
    await this.tagsRepo.attachToNote(ownerId, noteId, tagId);
    void this.publicShares?.notifyNoteChanged(noteId).catch(() => {});
  }

  async detachTag(ownerId: string, noteId: string, tagId: string): Promise<void> {
    if (!this.tagsRepo) {
      throw new ResourceNotFoundError('Tag');
    }
    const note = await this.notes.findOwnedById(ownerId, noteId);
    if (!note) throw new ResourceNotFoundError('Note');
    const removed = await this.tagsRepo.detachFromNote(ownerId, noteId, tagId);
    if (!removed) throw new ResourceNotFoundError('NoteTag');
    void this.publicShares?.notifyNoteChanged(noteId).catch(() => {});
  }

  async deleteNote(
    ownerId: string,
    noteId: string,
    now: Date = new Date(),
  ): Promise<void> {
    const deleted = await this.notes.deleteOwned(ownerId, noteId, now);
    if (!deleted) {
      throw new ResourceNotFoundError('Note');
    }
    void this.publicShares?.notifyNoteChanged(noteId).catch(() => {});
  }

  async listArchivedNotes(
    ownerId: string,
    rawPage?: unknown,
    rawPageSize?: unknown,
    now: Date = new Date(),
  ): Promise<PaginatedResult<NoteRecord>> {
    await this.purgeExpiredNotes(now);
    const pagination = parsePagination(rawPage, rawPageSize);
    const { items, totalItems } = await this.notes.listArchivedOwned(
      ownerId,
      pagination,
    );
    return {
      items,
      page: pagination.page,
      pageSize: pagination.pageSize,
      totalItems,
    };
  }

  async restoreNote(ownerId: string, noteId: string): Promise<NoteRecord> {
    const restored = await this.notes.restoreOwned(ownerId, noteId);
    if (!restored) {
      throw new ResourceNotFoundError('Note');
    }
    return restored;
  }

  async permanentlyDeleteNote(ownerId: string, noteId: string): Promise<void> {
    const deleted = await this.notes.permanentlyDeleteOwned(ownerId, noteId);
    if (!deleted) {
      throw new ResourceNotFoundError('Note');
    }
  }

  async permanentlyDeleteAllArchivedNotes(
    ownerId: string,
  ): Promise<{ deletedCount: number }> {
    const deletedCount = await this.notes.permanentlyDeleteAllArchivedOwned(ownerId);
    return { deletedCount };
  }

  async purgeExpiredNotes(now: Date = new Date()): Promise<number> {
    const cutoff = new Date(now.getTime() - ARCHIVE_RETENTION_MS);
    return this.notes.purgeExpiredArchived(cutoff);
  }

  async listLinkedTasks(
    ownerId: string,
    noteId: string,
    rawPage?: unknown,
    rawPageSize?: unknown,
    now: Date = new Date(),
  ): Promise<PaginatedResult<NoteBacklinkTaskView>> {
    const note = await this.notes.findOwnedById(ownerId, noteId);
    if (!note) {
      throw new ResourceNotFoundError('Note');
    }
    const pagination = parsePagination(rawPage, rawPageSize);
    const { items, totalItems } = await this.notes.listLinkedTasks(
      ownerId,
      noteId,
      pagination,
    );
    return {
      items: items.map((task) => ({
        ...task,
        ...computeTaskStatus(task, now),
      })),
      page: pagination.page,
      pageSize: pagination.pageSize,
      totalItems,
    };
  }

  async listRevisions(
    ownerId: string,
    noteId: string,
  ): Promise<NoteRevisionRecord[]> {
    const note = await this.notes.findOwnedById(ownerId, noteId);
    if (!note) throw new ResourceNotFoundError('Note');
    return this.notes.listRevisions(ownerId, noteId);
  }

  async restoreRevision(
    ownerId: string,
    noteId: string,
    revisionId: string,
  ): Promise<NoteView> {
    const note = await this.notes.findOwnedById(ownerId, noteId);
    if (!note) throw new ResourceNotFoundError('Note');
    const rev = await this.notes.findRevisionById(ownerId, noteId, revisionId);
    if (!rev) throw new ResourceNotFoundError('NoteRevision');
    return this.updateNote(ownerId, noteId, {
      title: rev.title,
      body: rev.body,
    });
  }
}
