import {
  parsePagination,
  type PaginatedResult,
} from '../lists/pagination.js';
import type { NoteRecord, NotesRepository } from '../notes/notes.repository.js';
import { ResourceNotFoundError } from '../notes/notes.service.js';
import type { TagRecord, TagsRepository } from '../tags/tags.repository.js';
import {
  computeTaskStatus,
  validateSameDaySlot,
  validateScheduledDate,
  type TaskDisplayStatus,
  type TaskProgress,
} from './task-status.js';
import type {
  TaskRecord,
  TaskSubtaskRecord,
  TasksRepository,
} from './tasks.repository.js';

export interface TaskView extends TaskRecord {
  displayStatus: TaskDisplayStatus;
  lateDays: number;
  tags?: TagRecord[];
  subtasks?: TaskSubtaskRecord[];
}

function toTaskView(
  record: TaskRecord,
  now: Date,
  tags: TagRecord[] = [],
  subtasks: TaskSubtaskRecord[] = [],
): TaskView {
  const status = computeTaskStatus(
    {
      scheduledDate: record.scheduledDate,
      startTime: record.startTime,
      progress: record.progress,
      completedAt: record.completedAt,
    },
    now,
  );
  return { ...record, ...status, tags, subtasks };
}

const ARCHIVE_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Application service for owned daily tasks, progress transitions, subtasks, archive, and note links.
 */
export class TasksService {
  constructor(
    private readonly tasks: TasksRepository,
    private readonly notes: NotesRepository,
    private readonly tagsRepo?: TagsRepository,
  ) {}

  private async attachTags(
    ownerId: string,
    items: TaskRecord[],
    now: Date,
  ): Promise<TaskView[]> {
    if (items.length === 0) return [];
    const taskIds = items.map((t) => t.id);
    const [tagsByTask, subtasksByTask] = await Promise.all([
      this.tagsRepo ? this.tagsRepo.listTagsForTaskIds(ownerId, taskIds) : Promise.resolve(new Map()),
      this.tasks.listSubtasksForTaskIds(ownerId, taskIds),
    ]);
    return items.map((item) =>
      toTaskView(
        item,
        now,
        tagsByTask.get(item.id) ?? [],
        subtasksByTask.get(item.id) ?? [],
      ),
    );
  }

  async createTask(
    ownerId: string,
    input: {
      title: string;
      scheduledDate: string;
      startTime: string;
      endTime: string;
      progress?: TaskProgress;
    },
    now: Date = new Date(),
  ): Promise<TaskView> {
    const scheduledDate = validateScheduledDate(input.scheduledDate);
    const slot = validateSameDaySlot(input.startTime, input.endTime);

    const created = await this.tasks.createStandalone(ownerId, {
      title: input.title,
      scheduledDate,
      startTime: slot.startTime,
      endTime: slot.endTime,
      progress: input.progress,
      completedAt: input.progress === 'DONE' ? now : null,
    });
    return toTaskView(created, now);
  }

  async getTask(
    ownerId: string,
    taskId: string,
    now: Date = new Date(),
  ): Promise<TaskView> {
    const task = await this.tasks.findOwnedById(ownerId, taskId);
    if (!task) {
      throw new ResourceNotFoundError('Task');
    }
    const [view] = await this.attachTags(ownerId, [task], now);
    return view;
  }

  async listTasks(
    ownerId: string,
    rawPage?: unknown,
    rawPageSize?: unknown,
    now: Date = new Date(),
    filters?: {
      q?: string;
      tagId?: string;
      progress?: TaskProgress;
      dateFrom?: string;
      dateTo?: string;
    },
  ): Promise<PaginatedResult<TaskView>> {
    const pagination = parsePagination(rawPage, rawPageSize);
    const { items, totalItems } = await this.tasks.listOwned(
      ownerId,
      pagination,
      filters,
    );
    return {
      items: await this.attachTags(ownerId, items, now),
      page: pagination.page,
      pageSize: pagination.pageSize,
      totalItems,
    };
  }

  async updateTask(
    ownerId: string,
    taskId: string,
    patch: {
      title?: string;
      scheduledDate?: string;
      startTime?: string;
      endTime?: string;
    },
    now: Date = new Date(),
  ): Promise<TaskView> {
    const existing = await this.tasks.findOwnedById(ownerId, taskId);
    if (!existing) {
      throw new ResourceNotFoundError('Task');
    }

    const scheduledDate = patch.scheduledDate
      ? validateScheduledDate(patch.scheduledDate)
      : undefined;
    const slot = validateSameDaySlot(
      patch.startTime ?? existing.startTime,
      patch.endTime ?? existing.endTime,
    );

    const updated = await this.tasks.updateOwned(ownerId, taskId, {
      title: patch.title,
      scheduledDate,
      startTime: slot.startTime,
      endTime: slot.endTime,
    });
    if (!updated) {
      throw new ResourceNotFoundError('Task');
    }
    return toTaskView(updated, now);
  }

  async setProgress(
    ownerId: string,
    taskId: string,
    progress: TaskProgress,
    now: Date = new Date(),
  ): Promise<TaskView> {
    const updated = await this.tasks.setProgress(ownerId, taskId, progress, now);
    if (!updated) {
      throw new ResourceNotFoundError('Task');
    }
    const [view] = await this.attachTags(ownerId, [updated], now);
    return view;
  }

  async deleteTask(
    ownerId: string,
    taskId: string,
    now: Date = new Date(),
  ): Promise<void> {
    const deleted = await this.tasks.deleteOwned(ownerId, taskId, now);
    if (!deleted) {
      throw new ResourceNotFoundError('Task');
    }
  }

  async listArchivedTasks(
    ownerId: string,
    rawPage?: unknown,
    rawPageSize?: unknown,
    now: Date = new Date(),
  ): Promise<PaginatedResult<TaskView>> {
    await this.purgeExpiredTasks(now);
    const pagination = parsePagination(rawPage, rawPageSize);
    const { items, totalItems } = await this.tasks.listArchivedOwned(
      ownerId,
      pagination,
    );
    return {
      items: items.map((item) => toTaskView(item, now)),
      page: pagination.page,
      pageSize: pagination.pageSize,
      totalItems,
    };
  }

  async restoreTask(
    ownerId: string,
    taskId: string,
    now: Date = new Date(),
  ): Promise<TaskView> {
    const restored = await this.tasks.restoreOwned(ownerId, taskId);
    if (!restored) {
      throw new ResourceNotFoundError('Task');
    }
    const [view] = await this.attachTags(ownerId, [restored], now);
    return view;
  }

  async permanentlyDeleteTask(ownerId: string, taskId: string): Promise<void> {
    const deleted = await this.tasks.permanentlyDeleteOwned(ownerId, taskId);
    if (!deleted) {
      throw new ResourceNotFoundError('Task');
    }
  }

  async permanentlyDeleteAllArchivedTasks(
    ownerId: string,
  ): Promise<{ deletedCount: number }> {
    const deletedCount = await this.tasks.permanentlyDeleteAllArchivedOwned(ownerId);
    return { deletedCount };
  }

  async purgeExpiredTasks(now: Date = new Date()): Promise<number> {
    const cutoff = new Date(now.getTime() - ARCHIVE_RETENTION_MS);
    return this.tasks.purgeExpiredArchived(cutoff);
  }

  async createSubtask(
    ownerId: string,
    taskId: string,
    title: string,
  ): Promise<TaskSubtaskRecord> {
    const task = await this.tasks.findOwnedById(ownerId, taskId);
    if (!task) throw new ResourceNotFoundError('Task');
    return this.tasks.createSubtask(ownerId, taskId, title);
  }

  async updateSubtask(
    ownerId: string,
    taskId: string,
    subtaskId: string,
    patch: { title?: string; isDone?: boolean },
  ): Promise<TaskSubtaskRecord> {
    const task = await this.tasks.findOwnedById(ownerId, taskId);
    if (!task) throw new ResourceNotFoundError('Task');
    const updated = await this.tasks.updateSubtask(
      ownerId,
      taskId,
      subtaskId,
      patch,
    );
    if (!updated) throw new ResourceNotFoundError('Subtask');
    return updated;
  }

  async deleteSubtask(
    ownerId: string,
    taskId: string,
    subtaskId: string,
  ): Promise<void> {
    const task = await this.tasks.findOwnedById(ownerId, taskId);
    if (!task) throw new ResourceNotFoundError('Task');
    const deleted = await this.tasks.deleteSubtask(ownerId, taskId, subtaskId);
    if (!deleted) throw new ResourceNotFoundError('Subtask');
  }

  async linkNote(
    ownerId: string,
    taskId: string,
    noteId: string,
  ): Promise<void> {
    const task = await this.tasks.findOwnedById(ownerId, taskId);
    if (!task) {
      throw new ResourceNotFoundError('Task');
    }
    const note = await this.notes.findOwnedById(ownerId, noteId);
    if (!note) {
      throw new ResourceNotFoundError('Note');
    }
    await this.tasks.linkOwnedNote(ownerId, taskId, noteId);
  }

  async unlinkNote(
    ownerId: string,
    taskId: string,
    noteId: string,
  ): Promise<void> {
    const task = await this.tasks.findOwnedById(ownerId, taskId);
    if (!task) {
      throw new ResourceNotFoundError('Task');
    }
    const removed = await this.tasks.unlinkOwnedNote(ownerId, taskId, noteId);
    if (!removed) {
      throw new ResourceNotFoundError('TaskNoteLink');
    }
  }

  async listTaskNotes(
    ownerId: string,
    taskId: string,
    rawPage?: unknown,
    rawPageSize?: unknown,
  ): Promise<PaginatedResult<NoteRecord>> {
    const task = await this.tasks.findOwnedById(ownerId, taskId);
    if (!task) {
      throw new ResourceNotFoundError('Task');
    }
    const pagination = parsePagination(rawPage, rawPageSize);
    const { items, totalItems } = await this.tasks.listLinkedNotes(
      ownerId,
      taskId,
      pagination,
    );
    return {
      items,
      page: pagination.page,
      pageSize: pagination.pageSize,
      totalItems,
    };
  }

  async attachTag(ownerId: string, taskId: string, tagId: string): Promise<void> {
    if (!this.tagsRepo) {
      throw new ResourceNotFoundError('Tag');
    }
    const task = await this.tasks.findOwnedById(ownerId, taskId);
    if (!task) throw new ResourceNotFoundError('Task');
    const tag = await this.tagsRepo.findOwnedById(ownerId, tagId);
    if (!tag) throw new ResourceNotFoundError('Tag');
    await this.tagsRepo.attachToTask(ownerId, taskId, tagId);
  }

  async detachTag(ownerId: string, taskId: string, tagId: string): Promise<void> {
    if (!this.tagsRepo) {
      throw new ResourceNotFoundError('Tag');
    }
    const task = await this.tasks.findOwnedById(ownerId, taskId);
    if (!task) throw new ResourceNotFoundError('Task');
    const removed = await this.tagsRepo.detachFromTask(ownerId, taskId, tagId);
    if (!removed) throw new ResourceNotFoundError('TaskTag');
  }
}
