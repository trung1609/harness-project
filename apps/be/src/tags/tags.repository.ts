import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';

export type TagColor = 'blue' | 'emerald' | 'amber' | 'rose' | 'slate';

export interface TagRecord {
  id: string;
  ownerId: string;
  name: string;
  color: TagColor;
  createdAt: Date;
}

export class TagAlreadyExistsError extends Error {
  constructor() {
    super('Tag with this name already exists');
    this.name = 'TagAlreadyExistsError';
  }
}

interface TagRow {
  id: string;
  owner_id: string;
  name: string;
  color: TagColor;
  created_at: Date;
}

function mapTagRow(row: TagRow): TagRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    name: row.name,
    color: row.color,
    createdAt: row.created_at,
  };
}

/**
 * PostgreSQL repository for owner-scoped tags and task/note tag assignments.
 */
export class TagsRepository {
  constructor(private readonly pool: Pool) {}

  async listOwned(ownerId: string): Promise<TagRecord[]> {
    const result = await this.pool.query<TagRow>(
      `SELECT id, owner_id, name, color, created_at
       FROM tags
       WHERE owner_id = $1
       ORDER BY LOWER(name) ASC, created_at ASC`,
      [ownerId],
    );
    return result.rows.map(mapTagRow);
  }

  async findOwnedById(ownerId: string, tagId: string): Promise<TagRecord | null> {
    const result = await this.pool.query<TagRow>(
      `SELECT id, owner_id, name, color, created_at
       FROM tags
       WHERE owner_id = $1 AND id = $2`,
      [ownerId, tagId],
    );
    return result.rows[0] ? mapTagRow(result.rows[0]) : null;
  }

  async create(
    ownerId: string,
    input: { name: string; color: TagColor },
  ): Promise<TagRecord> {
    const id = randomUUID();
    try {
      const result = await this.pool.query<TagRow>(
        `INSERT INTO tags (id, owner_id, name, color)
         VALUES ($1, $2, $3, $4)
         RETURNING id, owner_id, name, color, created_at`,
        [id, ownerId, input.name, input.color],
      );
      return mapTagRow(result.rows[0]);
    } catch (error: unknown) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === '23505'
      ) {
        throw new TagAlreadyExistsError();
      }
      throw error;
    }
  }

  async updateOwned(
    ownerId: string,
    tagId: string,
    patch: { name?: string; color?: TagColor },
  ): Promise<TagRecord | null> {
    try {
      const result = await this.pool.query<TagRow>(
        `UPDATE tags
         SET name = COALESCE($3, name),
             color = COALESCE($4, color)
         WHERE owner_id = $1 AND id = $2
         RETURNING id, owner_id, name, color, created_at`,
        [ownerId, tagId, patch.name ?? null, patch.color ?? null],
      );
      return result.rows[0] ? mapTagRow(result.rows[0]) : null;
    } catch (error: unknown) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === '23505'
      ) {
        throw new TagAlreadyExistsError();
      }
      throw error;
    }
  }

  async deleteOwned(ownerId: string, tagId: string): Promise<boolean> {
    const result = await this.pool.query(
      `DELETE FROM tags WHERE owner_id = $1 AND id = $2`,
      [ownerId, tagId],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async attachToTask(ownerId: string, taskId: string, tagId: string): Promise<void> {
    await this.pool.query(
      `INSERT INTO task_tags (owner_id, task_id, tag_id)
       VALUES ($1, $2, $3)
       ON CONFLICT (task_id, tag_id) DO NOTHING`,
      [ownerId, taskId, tagId],
    );
  }

  async detachFromTask(ownerId: string, taskId: string, tagId: string): Promise<boolean> {
    const result = await this.pool.query(
      `DELETE FROM task_tags
       WHERE owner_id = $1 AND task_id = $2 AND tag_id = $3`,
      [ownerId, taskId, tagId],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async attachToNote(ownerId: string, noteId: string, tagId: string): Promise<void> {
    await this.pool.query(
      `INSERT INTO note_tags (owner_id, note_id, tag_id)
       VALUES ($1, $2, $3)
       ON CONFLICT (note_id, tag_id) DO NOTHING`,
      [ownerId, noteId, tagId],
    );
  }

  async detachFromNote(ownerId: string, noteId: string, tagId: string): Promise<boolean> {
    const result = await this.pool.query(
      `DELETE FROM note_tags
       WHERE owner_id = $1 AND note_id = $2 AND tag_id = $3`,
      [ownerId, noteId, tagId],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async listTagsForTaskIds(
    ownerId: string,
    taskIds: string[],
  ): Promise<Map<string, TagRecord[]>> {
    const map = new Map<string, TagRecord[]>();
    if (taskIds.length === 0) return map;
    const result = await this.pool.query<TagRow & { task_id: string }>(
      `SELECT tt.task_id, t.id, t.owner_id, t.name, t.color, t.created_at
       FROM task_tags tt
       JOIN tags t ON t.owner_id = tt.owner_id AND t.id = tt.tag_id
       WHERE tt.owner_id = $1 AND tt.task_id = ANY($2::uuid[])
       ORDER BY LOWER(t.name) ASC`,
      [ownerId, taskIds],
    );
    for (const row of result.rows) {
      const list = map.get(row.task_id) ?? [];
      list.push(mapTagRow(row));
      map.set(row.task_id, list);
    }
    return map;
  }

  async listTagsForNoteIds(
    ownerId: string,
    noteIds: string[],
  ): Promise<Map<string, TagRecord[]>> {
    const map = new Map<string, TagRecord[]>();
    if (noteIds.length === 0) return map;
    const result = await this.pool.query<TagRow & { note_id: string }>(
      `SELECT nt.note_id, t.id, t.owner_id, t.name, t.color, t.created_at
       FROM note_tags nt
       JOIN tags t ON t.owner_id = nt.owner_id AND t.id = nt.tag_id
       WHERE nt.owner_id = $1 AND nt.note_id = ANY($2::uuid[])
       ORDER BY LOWER(t.name) ASC`,
      [ownerId, noteIds],
    );
    for (const row of result.rows) {
      const list = map.get(row.note_id) ?? [];
      list.push(mapTagRow(row));
      map.set(row.note_id, list);
    }
    return map;
  }
}
