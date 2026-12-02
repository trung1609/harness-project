import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import type { PaginationParams } from '../lists/pagination.js';
import type { TaskProgress } from '../tasks/task-status.js';

export interface NoteRevisionRecord {
  id: string;
  ownerId: string;
  noteId: string;
  title: string;
  body: string;
  createdAt: Date;
}

export interface LinkedTaskRowRecord {
  id: string;
  ownerId: string;
  seriesId: string | null;
  title: string;
  scheduledDate: string;
  startTime: string;
  endTime: string;
  progress: TaskProgress;
  completedAt: Date | null;
}

export interface NoteRecord {
  id: string;
  ownerId: string;
  title: string;
  body: string;
  startsAt: Date;
  updatedAt: Date;
  deletedAt?: Date | null;
  isPinned?: boolean;
  pinnedAt?: Date | null;
}

interface NoteRow {
  id: string;
  owner_id: string;
  title: string;
  body: string;
  starts_at: Date;
  updated_at: Date;
  deleted_at?: Date | null;
  is_pinned?: boolean;
  pinned_at?: Date | null;
}

function mapNoteRow(row: NoteRow): NoteRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    title: row.title,
    body: row.body,
    startsAt: row.starts_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at ?? null,
    isPinned: row.is_pinned ?? false,
    pinnedAt: row.pinned_at ?? null,
  };
}

/**
 * PostgreSQL repository for owned notes.
 */
export class NotesRepository {
  constructor(private readonly pool: Pick<Pool, 'query'>) {}

  async create(
    ownerId: string,
    input: { title: string; body: string; startsAt: Date },
  ): Promise<NoteRecord> {
    const id = randomUUID();
    const result = await this.pool.query<NoteRow>(
      `INSERT INTO notes (id, owner_id, title, body, starts_at)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, owner_id, title, body, starts_at, updated_at, is_pinned, pinned_at`,
      [id, ownerId, input.title, input.body, input.startsAt],
    );
    return mapNoteRow(result.rows[0]);
  }

  async findOwnedById(ownerId: string, noteId: string): Promise<NoteRecord | null> {
    const result = await this.pool.query<NoteRow>(
      `SELECT id, owner_id, title, body, starts_at, updated_at, deleted_at, is_pinned, pinned_at
       FROM notes
       WHERE owner_id = $1 AND id = $2 AND deleted_at IS NULL`,
      [ownerId, noteId],
    );
    return result.rows[0] ? mapNoteRow(result.rows[0]) : null;
  }

  async listOwned(
    ownerId: string,
    pagination: PaginationParams,
    filters?: { q?: string; tagId?: string },
  ): Promise<{ items: NoteRecord[]; totalItems: number }> {
    const conditions = ['n.owner_id = $1', 'n.deleted_at IS NULL'];
    const params: unknown[] = [ownerId];

    if (filters?.q) {
      params.push(`%${filters.q}%`);
      const idx = params.length;
      conditions.push(`(n.title ILIKE $${idx} OR n.body ILIKE $${idx})`);
    }

    if (filters?.tagId) {
      params.push(filters.tagId);
      const idx = params.length;
      conditions.push(
        `EXISTS (SELECT 1 FROM note_tags nt WHERE nt.owner_id = n.owner_id AND nt.note_id = n.id AND nt.tag_id = $${idx})`,
      );
    }

    const whereSql = conditions.join(' AND ');
    const countResult = await this.pool.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM notes n WHERE ${whereSql}`,
      params,
    );
    const totalItems = Number(countResult.rows[0].total);

    const rowsParams = [...params, pagination.limit, pagination.offset];
    const rowsResult = await this.pool.query<NoteRow>(
      `SELECT n.id, n.owner_id, n.title, n.body, n.starts_at, n.updated_at, n.deleted_at, n.is_pinned, n.pinned_at
       FROM notes n
       WHERE ${whereSql}
       ORDER BY n.is_pinned DESC, n.pinned_at DESC NULLS LAST, n.updated_at DESC, n.id ASC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      rowsParams,
    );

    return {
      items: rowsResult.rows.map(mapNoteRow),
      totalItems,
    };
  }

  async updateOwned(
    ownerId: string,
    noteId: string,
    patch: { title?: string; body?: string; startsAt?: Date; isPinned?: boolean },
    options?: { saveRevision?: boolean },
  ): Promise<NoteRecord | null> {
    if (
      options?.saveRevision !== false &&
      (patch.title !== undefined || patch.body !== undefined)
    ) {
      const prev = await this.findOwnedById(ownerId, noteId);
      if (
        prev &&
        ((patch.title !== undefined && patch.title !== prev.title) ||
          (patch.body !== undefined && patch.body !== prev.body))
      ) {
        await this.saveRevisionSnapshot(ownerId, noteId, prev.title, prev.body);
      }
    }

    const result = await this.pool.query<NoteRow>(
      `UPDATE notes
       SET title = COALESCE($3, title),
           body = COALESCE($4, body),
           starts_at = COALESCE($5, starts_at),
           is_pinned = COALESCE($6, is_pinned),
           pinned_at = CASE
             WHEN $6 IS TRUE THEN COALESCE(pinned_at, NOW())
             WHEN $6 IS FALSE THEN NULL
             ELSE pinned_at
           END,
           updated_at = NOW()
       WHERE owner_id = $1 AND id = $2 AND deleted_at IS NULL
       RETURNING id, owner_id, title, body, starts_at, updated_at, deleted_at, is_pinned, pinned_at`,
      [
        ownerId,
        noteId,
        patch.title ?? null,
        patch.body ?? null,
        patch.startsAt ?? null,
        patch.isPinned ?? null,
      ],
    );
    return result.rows[0] ? mapNoteRow(result.rows[0]) : null;
  }

  /**
   * Soft-deletes a note into the archive (retained for 30 days).
   */
  async deleteOwned(ownerId: string, noteId: string, now: Date = new Date()): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE notes
       SET deleted_at = $3
       WHERE owner_id = $1 AND id = $2 AND deleted_at IS NULL`,
      [ownerId, noteId, now],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async listArchivedOwned(
    ownerId: string,
    pagination: PaginationParams,
  ): Promise<{ items: NoteRecord[]; totalItems: number }> {
    const countResult = await this.pool.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total
       FROM notes
       WHERE owner_id = $1 AND deleted_at IS NOT NULL`,
      [ownerId],
    );
    const totalItems = Number(countResult.rows[0].total);

    const rowsResult = await this.pool.query<NoteRow>(
      `SELECT id, owner_id, title, body, starts_at, updated_at, deleted_at
       FROM notes
       WHERE owner_id = $1 AND deleted_at IS NOT NULL
       ORDER BY deleted_at DESC, id ASC
       LIMIT $2 OFFSET $3`,
      [ownerId, pagination.limit, pagination.offset],
    );

    return {
      items: rowsResult.rows.map(mapNoteRow),
      totalItems,
    };
  }

  async restoreOwned(ownerId: string, noteId: string): Promise<NoteRecord | null> {
    const result = await this.pool.query<NoteRow>(
      `UPDATE notes
       SET deleted_at = NULL, updated_at = NOW()
       WHERE owner_id = $1 AND id = $2 AND deleted_at IS NOT NULL
       RETURNING id, owner_id, title, body, starts_at, updated_at, deleted_at, is_pinned, pinned_at`,
      [ownerId, noteId],
    );
    return result.rows[0] ? mapNoteRow(result.rows[0]) : null;
  }

  async permanentlyDeleteOwned(ownerId: string, noteId: string): Promise<boolean> {
    const result = await this.pool.query(
      `DELETE FROM notes
       WHERE owner_id = $1 AND id = $2 AND deleted_at IS NOT NULL`,
      [ownerId, noteId],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async permanentlyDeleteAllArchivedOwned(ownerId: string): Promise<number> {
    const result = await this.pool.query(
      `DELETE FROM notes
       WHERE owner_id = $1 AND deleted_at IS NOT NULL`,
      [ownerId],
    );
    return result.rowCount ?? 0;
  }

  async purgeExpiredArchived(cutoff: Date): Promise<number> {
    const result = await this.pool.query(
      `DELETE FROM notes
       WHERE deleted_at IS NOT NULL AND deleted_at <= $1`,
      [cutoff],
    );
    return result.rowCount ?? 0;
  }

  async saveRevisionSnapshot(
    ownerId: string,
    noteId: string,
    title: string,
    body: string,
  ): Promise<void> {
    await this.pool.query(
      `INSERT INTO note_revisions (id, owner_id, note_id, title, body)
       VALUES ($1, $2, $3, $4, $5)`,
      [randomUUID(), ownerId, noteId, title, body],
    );
    await this.pool.query(
      `DELETE FROM note_revisions
       WHERE owner_id = $1 AND note_id = $2
         AND id NOT IN (
           SELECT id FROM note_revisions
           WHERE owner_id = $1 AND note_id = $2
           ORDER BY created_at DESC
           LIMIT 10
         )`,
      [ownerId, noteId],
    );
  }

  async listRevisions(
    ownerId: string,
    noteId: string,
  ): Promise<NoteRevisionRecord[]> {
    const result = await this.pool.query<{
      id: string;
      owner_id: string;
      note_id: string;
      title: string;
      body: string;
      created_at: Date;
    }>(
      `SELECT id, owner_id, note_id, title, body, created_at
       FROM note_revisions
       WHERE owner_id = $1 AND note_id = $2
       ORDER BY created_at DESC
       LIMIT 10`,
      [ownerId, noteId],
    );
    return result.rows.map((r) => ({
      id: r.id,
      ownerId: r.owner_id,
      noteId: r.note_id,
      title: r.title,
      body: r.body,
      createdAt: r.created_at,
    }));
  }

  async findRevisionById(
    ownerId: string,
    noteId: string,
    revisionId: string,
  ): Promise<NoteRevisionRecord | null> {
    const result = await this.pool.query<{
      id: string;
      owner_id: string;
      note_id: string;
      title: string;
      body: string;
      created_at: Date;
    }>(
      `SELECT id, owner_id, note_id, title, body, created_at
       FROM note_revisions
       WHERE owner_id = $1 AND note_id = $2 AND id = $3`,
      [ownerId, noteId, revisionId],
    );
    const r = result.rows[0];
    if (!r) return null;
    return {
      id: r.id,
      ownerId: r.owner_id,
      noteId: r.note_id,
      title: r.title,
      body: r.body,
      createdAt: r.created_at,
    };
  }

  async listLinkedTasks(
    ownerId: string,
    noteId: string,
    pagination: PaginationParams,
  ): Promise<{ items: LinkedTaskRowRecord[]; totalItems: number }> {
    const countResult = await this.pool.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total
       FROM task_notes tn
       JOIN tasks t ON t.owner_id = tn.owner_id AND t.id = tn.task_id
       WHERE tn.owner_id = $1 AND tn.note_id = $2 AND t.deleted_at IS NULL`,
      [ownerId, noteId],
    );
    const totalItems = Number(countResult.rows[0].total);

    const rowsResult = await this.pool.query<{
      id: string;
      owner_id: string;
      series_id: string | null;
      title: string;
      scheduled_date: string;
      start_time: string;
      end_time: string;
      progress: TaskProgress;
      completed_at: Date | null;
    }>(
      `SELECT t.id, t.owner_id, t.series_id, t.title,
              TO_CHAR(t.scheduled_date, 'YYYY-MM-DD') AS scheduled_date,
              t.start_time::text AS start_time,
              t.end_time::text AS end_time,
              t.progress, t.completed_at
       FROM task_notes tn
       JOIN tasks t ON t.owner_id = tn.owner_id AND t.id = tn.task_id
       WHERE tn.owner_id = $1 AND tn.note_id = $2 AND t.deleted_at IS NULL
       ORDER BY t.scheduled_date ASC, t.start_time ASC, t.id ASC
       LIMIT $3 OFFSET $4`,
      [ownerId, noteId, pagination.limit, pagination.offset],
    );

    return {
      items: rowsResult.rows.map((row) => ({
        id: row.id,
        ownerId: row.owner_id,
        seriesId: row.series_id,
        title: row.title,
        scheduledDate: row.scheduled_date,
        startTime: row.start_time,
        endTime: row.end_time,
        progress: row.progress,
        completedAt: row.completed_at,
      })),
      totalItems,
    };
  }
}
