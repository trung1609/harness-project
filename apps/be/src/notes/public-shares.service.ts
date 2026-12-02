import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import type { Pool } from 'pg';
import {
  NotFoundAppException,
  ValidationAppException,
} from '../common/exceptions/domain-exceptions.js';

export interface ShareStatusView {
  active: boolean;
  shareId?: string;
  expiresAt?: string | null;
  viewCount?: number;
  createdAt?: string;
}

export interface CreatedShareView {
  shareId: string;
  token: string;
  sharePath: string;
  expiresAt: string | null;
  createdAt: string;
}

export interface PublicNoteView {
  title: string;
  bodyHtml: string;
  startsAt: string;
  updatedAt: string;
  tags: Array<{ name: string; color: string }>;
}

export type PublicShareLiveEvent =
  | { type: 'note_update'; note: PublicNoteView }
  | { type: 'share_revoked' };

interface ResolvedShareRow {
  shareId: string;
  ownerId: string;
  noteId: string;
  note: PublicNoteView;
}

function hashToken(rawToken: string): string {
  return createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

/**
 * Strips executable markup and unsafe attribute protocols before public HTML rendering.
 */
export function sanitizePublicHtml(rawHtml: string): string {
  return rawHtml
    .replace(/<(script|style|iframe|object|embed|form|meta|link|base)\b[^>]*>[\s\S]*?<\/\1>/giu, '')
    .replace(/<(script|style|iframe|object|embed|form|meta|link|base)\b[^>]*\/?>/giu, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/giu, '')
    .replace(
      /\s(href|src|xlink:href)\s*=\s*(?:"\s*(?:javascript|vbscript|data):[^"]*"|'\s*(?:javascript|vbscript|data):[^']*')/giu,
      ' $1="#"',
    );
}

/**
 * Service for creating, revoking, and resolving read-only public note share links.
 */
export class PublicSharesService {
  private readonly liveEvents = new EventEmitter();

  constructor(private readonly pool: Pool) {
    this.liveEvents.setMaxListeners(0);
  }

  private async assertOwnedActiveNote(ownerId: string, noteId: string): Promise<void> {
    const res = await this.pool.query<{ id: string }>(
      `SELECT id FROM notes WHERE owner_id = $1 AND id = $2 AND deleted_at IS NULL`,
      [ownerId, noteId],
    );
    if (res.rows.length === 0) {
      throw new NotFoundAppException('Note not found');
    }
  }

  async getShareStatus(ownerId: string, noteId: string): Promise<ShareStatusView> {
    await this.assertOwnedActiveNote(ownerId, noteId);
    const res = await this.pool.query<{
      id: string;
      expires_at: Date | null;
      view_count: number;
      created_at: Date;
    }>(
      `SELECT id, expires_at, view_count, created_at
       FROM note_public_shares
       WHERE owner_id = $1
         AND note_id = $2
         AND revoked_at IS NULL
         AND (expires_at IS NULL OR expires_at > NOW())`,
      [ownerId, noteId],
    );
    const row = res.rows[0];
    if (!row) {
      return { active: false };
    }
    return {
      active: true,
      shareId: row.id,
      expiresAt: row.expires_at ? row.expires_at.toISOString() : null,
      viewCount: row.view_count,
      createdAt: row.created_at.toISOString(),
    };
  }

  async createShare(
    ownerId: string,
    noteId: string,
    expiresInDays?: number | null,
    now: Date = new Date(),
  ): Promise<CreatedShareView> {
    await this.assertOwnedActiveNote(ownerId, noteId);
    let expiresAt: Date | null = null;
    if (expiresInDays !== undefined && expiresInDays !== null) {
      if (
        typeof expiresInDays !== 'number' ||
        !Number.isInteger(expiresInDays) ||
        expiresInDays < 1 ||
        expiresInDays > 365
      ) {
        throw new ValidationAppException('expiresInDays must be an integer between 1 and 365');
      }
      expiresAt = new Date(now.getTime() + expiresInDays * 24 * 60 * 60 * 1000);
    }

    const token = randomBytes(32).toString('base64url');
    const tokenHash = hashToken(token);
    const shareId = randomUUID();

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const revokedRows = await client.query<{ id: string }>(
        `UPDATE note_public_shares
         SET revoked_at = $3
         WHERE owner_id = $1 AND note_id = $2 AND revoked_at IS NULL
         RETURNING id`,
        [ownerId, noteId, now],
      );
      const inserted = await client.query<{ created_at: Date }>(
        `INSERT INTO note_public_shares
           (id, owner_id, note_id, token_hash, expires_at, created_at)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING created_at`,
        [shareId, ownerId, noteId, tokenHash, expiresAt, now],
      );
      await client.query('COMMIT');
      for (const row of revokedRows.rows) {
        this.liveEvents.emit(`share_revoke:${row.id}`);
      }
      return {
        shareId,
        token,
        sharePath: `/p/${token}`,
        expiresAt: expiresAt ? expiresAt.toISOString() : null,
        createdAt: inserted.rows[0].created_at.toISOString(),
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async revokeShare(
    ownerId: string,
    noteId: string,
    now: Date = new Date(),
  ): Promise<{ revoked: boolean }> {
    await this.assertOwnedActiveNote(ownerId, noteId);
    const res = await this.pool.query<{ id: string }>(
      `UPDATE note_public_shares
       SET revoked_at = $3
       WHERE owner_id = $1 AND note_id = $2 AND revoked_at IS NULL
       RETURNING id`,
      [ownerId, noteId, now],
    );
    for (const row of res.rows) {
      this.liveEvents.emit(`share_revoke:${row.id}`);
    }
    return { revoked: (res.rowCount ?? 0) > 0 };
  }

  private async loadTagsForNote(
    ownerId: string,
    noteId: string,
  ): Promise<Array<{ name: string; color: string }>> {
    const tagsRes = await this.pool.query<{ name: string; color: string }>(
      `SELECT t.name, t.color
       FROM note_tags nt
       JOIN tags t ON t.owner_id = nt.owner_id AND t.id = nt.tag_id
       WHERE nt.owner_id = $1 AND nt.note_id = $2
       ORDER BY t.name ASC`,
      [ownerId, noteId],
    );
    return tagsRes.rows;
  }

  private async resolvePublicNoteSnapshot(
    rawToken: string,
    now: Date = new Date(),
  ): Promise<ResolvedShareRow> {
    const token = rawToken.trim();
    if (!/^[A-Za-z0-9_-]{24,128}$/u.test(token)) {
      throw new NotFoundAppException('Shared note not found');
    }

    const tokenHash = hashToken(token);
    const res = await this.pool.query<{
      share_id: string;
      owner_id: string;
      note_id: string;
      title: string;
      body: string;
      starts_at: Date;
      updated_at: Date;
    }>(
      `SELECT s.id AS share_id, s.owner_id, s.note_id, n.title, n.body, n.starts_at, n.updated_at
       FROM note_public_shares s
       JOIN notes n ON n.owner_id = s.owner_id AND n.id = s.note_id
       WHERE s.token_hash = $1
         AND s.revoked_at IS NULL
         AND (s.expires_at IS NULL OR s.expires_at > $2::timestamptz)
         AND n.deleted_at IS NULL`,
      [tokenHash, now],
    );

    const row = res.rows[0];
    if (!row) {
      throw new NotFoundAppException('Shared note not found');
    }

    const tags = await this.loadTagsForNote(row.owner_id, row.note_id);
    return {
      shareId: row.share_id,
      ownerId: row.owner_id,
      noteId: row.note_id,
      note: {
        title: row.title,
        bodyHtml: sanitizePublicHtml(row.body),
        startsAt: row.starts_at.toISOString(),
        updatedAt: row.updated_at.toISOString(),
        tags,
      },
    };
  }

  async resolvePublicNote(
    rawToken: string,
    now: Date = new Date(),
  ): Promise<PublicNoteView> {
    const token = rawToken.trim();
    if (!/^[A-Za-z0-9_-]{24,128}$/u.test(token)) {
      throw new NotFoundAppException('Shared note not found');
    }

    const tokenHash = hashToken(token);
    const res = await this.pool.query<{
      share_id: string;
      owner_id: string;
      note_id: string;
      title: string;
      body: string;
      starts_at: Date;
      updated_at: Date;
    }>(
      `UPDATE note_public_shares s
       SET view_count = s.view_count + 1
       FROM notes n
       WHERE s.token_hash = $1
         AND s.revoked_at IS NULL
         AND (s.expires_at IS NULL OR s.expires_at > $2::timestamptz)
         AND n.owner_id = s.owner_id
         AND n.id = s.note_id
         AND n.deleted_at IS NULL
       RETURNING s.id AS share_id, s.owner_id, s.note_id, n.title, n.body, n.starts_at, n.updated_at`,
      [tokenHash, now],
    );

    const row = res.rows[0];
    if (!row) {
      throw new NotFoundAppException('Shared note not found');
    }

    const tags = await this.loadTagsForNote(row.owner_id, row.note_id);

    return {
      title: row.title,
      bodyHtml: sanitizePublicHtml(row.body),
      startsAt: row.starts_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
      tags,
    };
  }

  async checkPublicNoteSync(
    rawToken: string,
    sinceIso?: string,
    now: Date = new Date(),
  ): Promise<{ changed: false } | { changed: true; note: PublicNoteView }> {
    const resolved = await this.resolvePublicNoteSnapshot(rawToken, now);
    if (sinceIso && sinceIso === resolved.note.updatedAt) {
      return { changed: false };
    }
    return { changed: true, note: resolved.note };
  }

  async notifyNoteChanged(noteId: string, now: Date = new Date()): Promise<void> {
    const hasNoteListeners = this.liveEvents.listenerCount(`note:${noteId}`) > 0;
    if (!hasNoteListeners) return;

    const res = await this.pool.query<{
      owner_id: string;
      title: string;
      body: string;
      starts_at: Date;
      updated_at: Date;
    }>(
      `SELECT n.owner_id, n.title, n.body, n.starts_at, n.updated_at
       FROM note_public_shares s
       JOIN notes n ON n.owner_id = s.owner_id AND n.id = s.note_id
       WHERE s.note_id = $1
         AND s.revoked_at IS NULL
         AND (s.expires_at IS NULL OR s.expires_at > $2::timestamptz)
         AND n.deleted_at IS NULL
       LIMIT 1`,
      [noteId, now],
    );

    const row = res.rows[0];
    if (!row) {
      this.liveEvents.emit(`note:${noteId}`, {
        type: 'share_revoked',
      } satisfies PublicShareLiveEvent);
      return;
    }

    const tags = await this.loadTagsForNote(row.owner_id, noteId);
    this.liveEvents.emit(`note:${noteId}`, {
      type: 'note_update',
      note: {
        title: row.title,
        bodyHtml: sanitizePublicHtml(row.body),
        startsAt: row.starts_at.toISOString(),
        updatedAt: row.updated_at.toISOString(),
        tags,
      },
    } satisfies PublicShareLiveEvent);
  }

  async subscribeToToken(
    rawToken: string,
    onEvent: (event: PublicShareLiveEvent) => void,
    now: Date = new Date(),
  ): Promise<{
    initial: PublicNoteView;
    shareId: string;
    noteId: string;
    unsubscribe: () => void;
  }> {
    const resolved = await this.resolvePublicNoteSnapshot(rawToken, now);
    const noteChannel = `note:${resolved.noteId}`;
    const revokeChannel = `share_revoke:${resolved.shareId}`;

    const onNoteEvent = (event: PublicShareLiveEvent) => {
      onEvent(event);
    };
    const onShareRevoked = () => {
      onEvent({ type: 'share_revoked' });
    };

    this.liveEvents.on(noteChannel, onNoteEvent);
    this.liveEvents.on(revokeChannel, onShareRevoked);

    return {
      initial: resolved.note,
      shareId: resolved.shareId,
      noteId: resolved.noteId,
      unsubscribe: () => {
        this.liveEvents.off(noteChannel, onNoteEvent);
        this.liveEvents.off(revokeChannel, onShareRevoked);
      },
    };
  }
}
