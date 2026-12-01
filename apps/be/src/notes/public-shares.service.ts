import { createHash, randomBytes, randomUUID } from 'node:crypto';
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
  constructor(private readonly pool: Pool) {}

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
      await client.query(
        `UPDATE note_public_shares
         SET revoked_at = $3
         WHERE owner_id = $1 AND note_id = $2 AND revoked_at IS NULL`,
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
    const res = await this.pool.query(
      `UPDATE note_public_shares
       SET revoked_at = $3
       WHERE owner_id = $1 AND note_id = $2 AND revoked_at IS NULL`,
      [ownerId, noteId, now],
    );
    return { revoked: (res.rowCount ?? 0) > 0 };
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

    const tagsRes = await this.pool.query<{ name: string; color: string }>(
      `SELECT t.name, t.color
       FROM note_tags nt
       JOIN tags t ON t.owner_id = nt.owner_id AND t.id = nt.tag_id
       WHERE nt.owner_id = $1 AND nt.note_id = $2
       ORDER BY t.name ASC`,
      [row.owner_id, row.note_id],
    );

    return {
      title: row.title,
      bodyHtml: sanitizePublicHtml(row.body),
      startsAt: row.starts_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
      tags: tagsRes.rows,
    };
  }
}
