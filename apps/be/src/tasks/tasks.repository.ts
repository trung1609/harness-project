import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import type { PaginationParams } from '../lists/pagination.js';
import type { NoteRecord } from '../notes/notes.repository.js';
import type { TaskProgress } from './task-status.js';

export interface TaskSubtaskRecord {
  id: string;
  ownerId: string;
  taskId: string;
  title: string;
  isDone: boolean;
  position: number;
  createdAt: Date;
}

export interface TaskRecord {
  id: string;
  ownerId: string;
  seriesId: string | null;
  title: string;
  scheduledDate: string;
  startTime: string;
  endTime: string;
  progress: TaskProgress;
  completedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  deletedAt?: Date | null;
}

interface TaskRow {
  id: string;
  owner_id: string;
  series_id: string | null;
  title: string;
  scheduled_date: string;
  start_time: string;
  end_time: string;
  progress: TaskProgress;
  completed_at: Date | null;
  created_at: Date;
  updated_at: Date;
  deleted_at?: Date | null;
}

interface NoteRow {
  id: string;
  owner_id: string;
  title: string;
  body: string;
  starts_at: Date;
  updated_at: Date;
}

function mapTaskRow(row: TaskRow): TaskRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    seriesId: row.series_id,
    title: row.title,
    scheduledDate: row.scheduled_date,
    startTime: row.start_time,
    endTime: row.end_time,
    progress: row.progress,
    completedAt: row.completed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at ?? null,
  };
}

const TASK_SELECT = `
  id, owner_id, series_id, title,
  TO_CHAR(scheduled_date, 'YYYY-MM-DD') AS scheduled_date,
  start_time::text AS start_time,
  end_time::text AS end_time,
  progress, completed_at, created_at, updated_at, deleted_at
`;

/**
 * PostgreSQL repository for owned tasks and task-note links.
 */
export class TasksRepository {
  constructor(private readonly pool: Pick<Pool, 'query'>) {}

  async createStandalone(
    ownerId: string,
    input: {
      title: string;
      scheduledDate: string;
      startTime: string;
      endTime: string;
      progress?: TaskProgress;
      completedAt?: Date | null;
    },
  ): Promise<TaskRecord> {
    const id = randomUUID();
    const progress = input.progress ?? 'TODO';
    const completedAt = progress === 'DONE' ? (input.completedAt ?? new Date()) : null;
    const result = await this.pool.query<TaskRow>(
      `INSERT INTO tasks (id, owner_id, title, scheduled_date, start_time, end_time, progress, completed_at)
       VALUES ($1, $2, $3, $4::date, $5::time, $6::time, $7, $8::timestamptz)
       RETURNING ${TASK_SELECT}`,
      [
        id,
        ownerId,
        input.title,
        input.scheduledDate,
        input.startTime,
        input.endTime,
        progress,
        completedAt,
      ],
    );
    return mapTaskRow(result.rows[0]);
  }

  async findOwnedById(ownerId: string, taskId: string): Promise<TaskRecord | null> {
    const result = await this.pool.query<TaskRow>(
      `SELECT ${TASK_SELECT}
       FROM tasks
       WHERE owner_id = $1 AND id = $2 AND deleted_at IS NULL`,
      [ownerId, taskId],
    );
    return result.rows[0] ? mapTaskRow(result.rows[0]) : null;
  }

  /** Locks an active task on a transaction connection and preserves PostgreSQL timestamp precision. */
  async lockOwnedById(
    ownerId: string,
    taskId: string,
  ): Promise<{ task: TaskRecord; version: string } | null> {
    const result = await this.pool.query<TaskRow & { task_version: string }>(
      `SELECT ${TASK_SELECT},
              TO_CHAR(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS task_version
       FROM tasks
       WHERE owner_id = $1 AND id = $2 AND deleted_at IS NULL
       FOR UPDATE`,
      [ownerId, taskId],
    );
    const row = result.rows[0];
    return row ? { task: mapTaskRow(row), version: row.task_version } : null;
  }

  async listOwned(
    ownerId: string,
    pagination: PaginationParams,
    filters?: {
      q?: string;
      tagId?: string;
      progress?: TaskProgress;
      dateFrom?: string;
      dateTo?: string;
    },
  ): Promise<{ items: TaskRecord[]; totalItems: number }> {
    const conditions = ['t.owner_id = $1', 't.deleted_at IS NULL'];
    const params: unknown[] = [ownerId];

    if (filters?.q) {
      params.push(`%${filters.q}%`);
      conditions.push(`t.title ILIKE $${params.length}`);
    }
    if (filters?.progress) {
      params.push(filters.progress);
      conditions.push(`t.progress = $${params.length}`);
    }
    if (filters?.dateFrom) {
      params.push(filters.dateFrom);
      conditions.push(`t.scheduled_date >= $${params.length}::date`);
    }
    if (filters?.dateTo) {
      params.push(filters.dateTo);
      conditions.push(`t.scheduled_date <= $${params.length}::date`);
    }
    if (filters?.tagId) {
      params.push(filters.tagId);
      conditions.push(
        `EXISTS (SELECT 1 FROM task_tags tt WHERE tt.owner_id = t.owner_id AND tt.task_id = t.id AND tt.tag_id = $${params.length})`,
      );
    }

    const whereSql = conditions.join(' AND ');
    const countResult = await this.pool.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM tasks t WHERE ${whereSql}`,
      params,
    );
    const totalItems = Number(countResult.rows[0].total);

    const rowsParams = [...params, pagination.limit, pagination.offset];
    const rowsResult = await this.pool.query<TaskRow>(
      `SELECT ${TASK_SELECT}
       FROM tasks t
       WHERE ${whereSql}
       ORDER BY t.scheduled_date ASC, t.start_time ASC, t.id ASC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      rowsParams,
    );

    return {
      items: rowsResult.rows.map(mapTaskRow),
      totalItems,
    };
  }

  async updateOwned(
    ownerId: string,
    taskId: string,
    patch: {
      title?: string;
      scheduledDate?: string;
      startTime?: string;
      endTime?: string;
    },
  ): Promise<TaskRecord | null> {
    const result = await this.pool.query<TaskRow>(
      `UPDATE tasks
       SET title = COALESCE($3, title),
           scheduled_date = COALESCE($4::date, scheduled_date),
           start_time = COALESCE($5::time, start_time),
           end_time = COALESCE($6::time, end_time),
           updated_at = NOW()
       WHERE owner_id = $1 AND id = $2 AND deleted_at IS NULL
       RETURNING ${TASK_SELECT}`,
      [
        ownerId,
        taskId,
        patch.title ?? null,
        patch.scheduledDate ?? null,
        patch.startTime ?? null,
        patch.endTime ?? null,
      ],
    );
    return result.rows[0] ? mapTaskRow(result.rows[0]) : null;
  }

  async setProgress(
    ownerId: string,
    taskId: string,
    progress: TaskProgress,
    now: Date,
  ): Promise<TaskRecord | null> {
    const result = await this.pool.query<TaskRow>(
      `UPDATE tasks
       SET progress = $3,
           completed_at = CASE
             WHEN $3 = 'DONE' THEN COALESCE(completed_at, $4::timestamptz)
             ELSE NULL
           END,
           updated_at = NOW()
       WHERE owner_id = $1 AND id = $2 AND deleted_at IS NULL
       RETURNING ${TASK_SELECT}`,
      [ownerId, taskId, progress, now],
    );
    return result.rows[0] ? mapTaskRow(result.rows[0]) : null;
  }

  /**
   * Soft-deletes a task into the 30-day archive.
   */
  async deleteOwned(
    ownerId: string,
    taskId: string,
    now: Date = new Date(),
  ): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE tasks
       SET deleted_at = $3
       WHERE owner_id = $1 AND id = $2 AND deleted_at IS NULL`,
      [ownerId, taskId, now],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async listArchivedOwned(
    ownerId: string,
    pagination: PaginationParams,
  ): Promise<{ items: TaskRecord[]; totalItems: number }> {
    const countResult = await this.pool.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total
       FROM tasks
       WHERE owner_id = $1 AND deleted_at IS NOT NULL`,
      [ownerId],
    );
    const totalItems = Number(countResult.rows[0].total);

    const rowsResult = await this.pool.query<TaskRow>(
      `SELECT ${TASK_SELECT}
       FROM tasks
       WHERE owner_id = $1 AND deleted_at IS NOT NULL
       ORDER BY deleted_at DESC, id ASC
       LIMIT $2 OFFSET $3`,
      [ownerId, pagination.limit, pagination.offset],
    );

    return {
      items: rowsResult.rows.map(mapTaskRow),
      totalItems,
    };
  }

  async restoreOwned(ownerId: string, taskId: string): Promise<TaskRecord | null> {
    const result = await this.pool.query<TaskRow>(
      `UPDATE tasks
       SET deleted_at = NULL, updated_at = NOW()
       WHERE owner_id = $1 AND id = $2 AND deleted_at IS NOT NULL
       RETURNING ${TASK_SELECT}`,
      [ownerId, taskId],
    );
    return result.rows[0] ? mapTaskRow(result.rows[0]) : null;
  }

  async permanentlyDeleteOwned(ownerId: string, taskId: string): Promise<boolean> {
    const result = await this.pool.query(
      `DELETE FROM tasks
       WHERE owner_id = $1 AND id = $2 AND deleted_at IS NOT NULL`,
      [ownerId, taskId],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async permanentlyDeleteAllArchivedOwned(ownerId: string): Promise<number> {
    const result = await this.pool.query(
      `DELETE FROM tasks
       WHERE owner_id = $1 AND deleted_at IS NOT NULL`,
      [ownerId],
    );
    return result.rowCount ?? 0;
  }

  async purgeExpiredArchived(cutoff: Date): Promise<number> {
    const result = await this.pool.query(
      `DELETE FROM tasks
       WHERE deleted_at IS NOT NULL AND deleted_at <= $1`,
      [cutoff],
    );
    return result.rowCount ?? 0;
  }

  async listSubtasksForTaskIds(
    ownerId: string,
    taskIds: string[],
  ): Promise<Map<string, TaskSubtaskRecord[]>> {
    const map = new Map<string, TaskSubtaskRecord[]>();
    if (taskIds.length === 0) return map;
    const result = await this.pool.query<{
      id: string;
      owner_id: string;
      task_id: string;
      title: string;
      is_done: boolean;
      position: number;
      created_at: Date;
    }>(
      `SELECT id, owner_id, task_id, title, is_done, position, created_at
       FROM task_subtasks
       WHERE owner_id = $1 AND task_id = ANY($2::uuid[])
       ORDER BY position ASC, created_at ASC`,
      [ownerId, taskIds],
    );
    for (const row of result.rows) {
      const list = map.get(row.task_id) ?? [];
      list.push({
        id: row.id,
        ownerId: row.owner_id,
        taskId: row.task_id,
        title: row.title,
        isDone: row.is_done,
        position: row.position,
        createdAt: row.created_at,
      });
      map.set(row.task_id, list);
    }
    return map;
  }

  async createSubtask(
    ownerId: string,
    taskId: string,
    title: string,
  ): Promise<TaskSubtaskRecord> {
    const id = randomUUID();
    const posRes = await this.pool.query<{ next_pos: number }>(
      `SELECT COALESCE(MAX(position), -1) + 1 AS next_pos
       FROM task_subtasks
       WHERE owner_id = $1 AND task_id = $2`,
      [ownerId, taskId],
    );
    const position = posRes.rows[0]?.next_pos ?? 0;
    const result = await this.pool.query<{
      id: string;
      owner_id: string;
      task_id: string;
      title: string;
      is_done: boolean;
      position: number;
      created_at: Date;
    }>(
      `INSERT INTO task_subtasks (id, owner_id, task_id, title, position)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, owner_id, task_id, title, is_done, position, created_at`,
      [id, ownerId, taskId, title, position],
    );
    const row = result.rows[0];
    return {
      id: row.id,
      ownerId: row.owner_id,
      taskId: row.task_id,
      title: row.title,
      isDone: row.is_done,
      position: row.position,
      createdAt: row.created_at,
    };
  }

  async updateSubtask(
    ownerId: string,
    taskId: string,
    subtaskId: string,
    patch: { title?: string; isDone?: boolean },
  ): Promise<TaskSubtaskRecord | null> {
    const result = await this.pool.query<{
      id: string;
      owner_id: string;
      task_id: string;
      title: string;
      is_done: boolean;
      position: number;
      created_at: Date;
    }>(
      `UPDATE task_subtasks
       SET title = COALESCE($4, title),
           is_done = COALESCE($5, is_done)
       WHERE owner_id = $1 AND task_id = $2 AND id = $3
       RETURNING id, owner_id, task_id, title, is_done, position, created_at`,
      [ownerId, taskId, subtaskId, patch.title ?? null, patch.isDone ?? null],
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      id: row.id,
      ownerId: row.owner_id,
      taskId: row.task_id,
      title: row.title,
      isDone: row.is_done,
      position: row.position,
      createdAt: row.created_at,
    };
  }

  async deleteSubtask(
    ownerId: string,
    taskId: string,
    subtaskId: string,
  ): Promise<boolean> {
    const result = await this.pool.query(
      `DELETE FROM task_subtasks
       WHERE owner_id = $1 AND task_id = $2 AND id = $3`,
      [ownerId, taskId, subtaskId],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async linkOwnedNote(
    ownerId: string,
    taskId: string,
    noteId: string,
  ): Promise<void> {
    await this.pool.query(
      `INSERT INTO task_notes (owner_id, task_id, note_id)
       VALUES ($1, $2, $3)
       ON CONFLICT (task_id, note_id) DO NOTHING`,
      [ownerId, taskId, noteId],
    );
  }

  async unlinkOwnedNote(
    ownerId: string,
    taskId: string,
    noteId: string,
  ): Promise<boolean> {
    const result = await this.pool.query(
      `DELETE FROM task_notes
       WHERE owner_id = $1 AND task_id = $2 AND note_id = $3`,
      [ownerId, taskId, noteId],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async listLinkedNotes(
    ownerId: string,
    taskId: string,
    pagination: PaginationParams,
  ): Promise<{ items: NoteRecord[]; totalItems: number }> {
    const countResult = await this.pool.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total
       FROM task_notes tn
       JOIN notes n ON n.owner_id = tn.owner_id AND n.id = tn.note_id
       WHERE tn.owner_id = $1 AND tn.task_id = $2 AND n.deleted_at IS NULL`,
      [ownerId, taskId],
    );
    const totalItems = Number(countResult.rows[0].total);

    const rowsResult = await this.pool.query<NoteRow>(
      `SELECT n.id, n.owner_id, n.title, n.body, n.starts_at, n.updated_at
       FROM task_notes tn
       JOIN notes n ON n.owner_id = tn.owner_id AND n.id = tn.note_id
       WHERE tn.owner_id = $1 AND tn.task_id = $2 AND n.deleted_at IS NULL
       ORDER BY n.updated_at DESC, n.id ASC
       LIMIT $3 OFFSET $4`,
      [ownerId, taskId, pagination.limit, pagination.offset],
    );

    return {
      items: rowsResult.rows.map((row) => ({
        id: row.id,
        ownerId: row.owner_id,
        title: row.title,
        body: row.body,
        startsAt: row.starts_at,
        updatedAt: row.updated_at,
      })),
      totalItems,
    };
  }
}
