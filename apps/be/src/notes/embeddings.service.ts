import { createHash } from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import type { Pool } from 'pg';
import { NotFoundAppException } from '../common/exceptions/domain-exceptions.js';
import type { NoteRecord } from './notes.repository.js';

export interface EmbeddingsPort {
  embed(text: string): Promise<{ model: string; vector: number[] } | null>;
}

export class GeminiEmbeddingsAdapter implements EmbeddingsPort {
  private readonly client?: GoogleGenAI;
  private readonly candidates: string[];
  private resolvedModel: string | null = null;

  constructor(options: { apiKey?: string; model?: string } = {}) {
    const key = options.apiKey?.trim();
    const configured = options.model?.trim();
    this.candidates = Array.from(
      new Set(
        [
          configured,
          'gemini-embedding-001',
          'gemini-embedding-2',
          'text-embedding-004',
        ].filter((m): m is string => Boolean(m)),
      ),
    );
    this.client = key ? new GoogleGenAI({ apiKey: key }) : undefined;
  }

  async embed(text: string): Promise<{ model: string; vector: number[] } | null> {
    if (!this.client) return null;
    const clean = text.trim();
    if (!clean) return null;

    const modelsToTry = this.resolvedModel
      ? [this.resolvedModel]
      : this.candidates;

    for (const model of modelsToTry) {
      try {
        const response = await this.client.models.embedContent({
          model,
          contents: clean.slice(0, 8000),
        });
        const values = response.embeddings?.[0]?.values;
        if (Array.isArray(values) && values.length > 0) {
          this.resolvedModel = model;
          return { model, vector: values };
        }
      } catch (err) {
        if (this.resolvedModel === model) {
          this.resolvedModel = null;
        }
        const reason = err instanceof Error ? err.message.slice(0, 140) : 'unknown';
        console.warn(
          JSON.stringify({ event: 'notes.embedding_model_failed', model, reason }),
        );
      }
    }
    return null;
  }
}

export function stripHtmlForEmbedding(html: string): string {
  return html
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/giu, '')
    .replace(/<[^>]*>/gu, ' ')
    .replace(/&nbsp;/giu, ' ')
    .replace(/&amp;/giu, '&')
    .replace(/\s+/gu, ' ')
    .trim();
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i];
    const y = b[i];
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}

export interface SemanticSearchResultItem extends NoteRecord {
  score: number;
  matchType: 'hybrid' | 'keyword' | 'semantic';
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

/**
 * Best-effort vector indexing, Reciprocal Rank Fusion hybrid search, and knowledge graph builder.
 */
export class EmbeddingsService {
  constructor(
    private readonly pool: Pool,
    private readonly port: EmbeddingsPort = new GeminiEmbeddingsAdapter({
      apiKey: process.env.GEMINI_API_KEY,
      model: process.env.GEMINI_EMBEDDING_MODEL,
    }),
  ) {}

  async indexNote(
    ownerId: string,
    noteId: string,
    title: string,
    body: string,
  ): Promise<boolean> {
    const plain = `${title.trim()}\n${stripHtmlForEmbedding(body)}`.trim();
    if (!plain) return false;
    const contentHash = createHash('sha256').update(plain, 'utf8').digest('hex');

    const existing = await this.pool.query<{ content_hash: string }>(
      `SELECT content_hash FROM note_embeddings WHERE owner_id = $1 AND note_id = $2`,
      [ownerId, noteId],
    );
    if (existing.rows[0]?.content_hash === contentHash) {
      return false;
    }

    const embedded = await this.port.embed(plain).catch(() => null);
    if (!embedded || embedded.vector.length === 0) {
      return false;
    }

    await this.pool.query(
      `INSERT INTO note_embeddings
         (note_id, owner_id, content_hash, model, dimensions, embedding, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW())
       ON CONFLICT (note_id) DO UPDATE SET
         content_hash = EXCLUDED.content_hash,
         model = EXCLUDED.model,
         dimensions = EXCLUDED.dimensions,
         embedding = EXCLUDED.embedding,
         updated_at = NOW()`,
      [
        noteId,
        ownerId,
        contentHash,
        embedded.model,
        embedded.vector.length,
        embedded.vector,
      ],
    );
    return true;
  }

  async reindexOwnerNotes(ownerId: string, limit = 100): Promise<{ indexed: number; totalChecked: number }> {
    const res = await this.pool.query<{ id: string; title: string; body: string }>(
      `SELECT id, title, body
       FROM notes
       WHERE owner_id = $1 AND deleted_at IS NULL
       ORDER BY updated_at DESC
       LIMIT $2`,
      [ownerId, Math.max(1, Math.min(200, limit))],
    );
    let indexed = 0;
    for (const row of res.rows) {
      const changed = await this.indexNote(ownerId, row.id, row.title, row.body).catch(() => false);
      if (changed) indexed += 1;
    }
    return { indexed, totalChecked: res.rows.length };
  }

  async hybridSearch(
    ownerId: string,
    query: string,
    limit = 10,
  ): Promise<{ items: SemanticSearchResultItem[]; semanticEnabled: boolean }> {
    const cleanQ = query.trim();
    const safeLimit = Math.max(1, Math.min(30, limit));
    if (!cleanQ) {
      return { items: [], semanticEnabled: false };
    }

    // Embed query first so we know whether semantic search is active and can backfill missing notes.
    const queryEmbedding = await this.port.embed(cleanQ).catch(() => null);

    if (queryEmbedding) {
      const missingRes = await this.pool.query<{ id: string; title: string; body: string }>(
        `SELECT n.id, n.title, n.body
         FROM notes n
         LEFT JOIN note_embeddings ne
           ON ne.owner_id = n.owner_id AND ne.note_id = n.id
         WHERE n.owner_id = $1
           AND n.deleted_at IS NULL
           AND (ne.note_id IS NULL OR ne.model <> $2)
         ORDER BY n.updated_at DESC
         LIMIT 25`,
        [ownerId, queryEmbedding.model],
      );
      for (const missing of missingRes.rows) {
        await this.indexNote(ownerId, missing.id, missing.title, missing.body).catch(() => false);
      }
    }

    const [keywordRes, embeddedNotesRes] = await Promise.all([
      this.pool.query<{
        id: string;
        owner_id: string;
        title: string;
        body: string;
        starts_at: Date;
        updated_at: Date;
        is_pinned: boolean;
        pinned_at: Date | null;
      }>(
        `SELECT id, owner_id, title, body, starts_at, updated_at, is_pinned, pinned_at
         FROM notes
         WHERE owner_id = $1
           AND deleted_at IS NULL
           AND (title ILIKE $2 OR body ILIKE $2)
         ORDER BY (CASE WHEN title ILIKE $2 THEN 0 ELSE 1 END), updated_at DESC
         LIMIT 30`,
        [ownerId, `%${cleanQ}%`],
      ),
      this.pool.query<{
        id: string;
        owner_id: string;
        title: string;
        body: string;
        starts_at: Date;
        updated_at: Date;
        is_pinned: boolean;
        pinned_at: Date | null;
        embedding: number[];
      }>(
        `SELECT n.id, n.owner_id, n.title, n.body, n.starts_at, n.updated_at, n.is_pinned, n.pinned_at, ne.embedding
         FROM note_embeddings ne
         JOIN notes n ON n.owner_id = ne.owner_id AND n.id = ne.note_id
         WHERE ne.owner_id = $1 AND n.deleted_at IS NULL`,
        [ownerId],
      ),
    ]);

    const keywordRanks = new Map<string, number>();
    const notesMap = new Map<string, NoteRecord>();
    keywordRes.rows.forEach((row, idx) => {
      keywordRanks.set(row.id, idx + 1);
      notesMap.set(row.id, {
        id: row.id,
        ownerId: row.owner_id,
        title: row.title,
        body: row.body,
        startsAt: row.starts_at,
        updatedAt: row.updated_at,
        isPinned: row.is_pinned,
        pinnedAt: row.pinned_at,
      });
    });

    const semanticEnabled = Boolean(queryEmbedding && embeddedNotesRes.rows.length > 0);
    const semanticRanks = new Map<string, number>();

    if (queryEmbedding && embeddedNotesRes.rows.length > 0) {
      const scored = embeddedNotesRes.rows
        .map((row) => {
          if (!notesMap.has(row.id)) {
            notesMap.set(row.id, {
              id: row.id,
              ownerId: row.owner_id,
              title: row.title,
              body: row.body,
              startsAt: row.starts_at,
              updatedAt: row.updated_at,
              isPinned: row.is_pinned,
              pinnedAt: row.pinned_at,
            });
          }
          return {
            id: row.id,
            sim: cosineSimilarity(queryEmbedding.vector, row.embedding),
          };
        })
        .filter((entry) => entry.sim >= 0.36)
        .sort((a, b) => b.sim - a.sim)
        .slice(0, 30);

      scored.forEach((entry, idx) => {
        semanticRanks.set(entry.id, idx + 1);
      });
    }

    const candidateIds = new Set<string>([
      ...keywordRanks.keys(),
      ...semanticRanks.keys(),
    ]);

    const fused: SemanticSearchResultItem[] = [];
    for (const id of candidateIds) {
      const note = notesMap.get(id)!;
      const kRank = keywordRanks.get(id);
      const sRank = semanticRanks.get(id);
      const rrfScore =
        (kRank ? 1 / (60 + kRank) : 0) + (sRank ? 1 / (60 + sRank) : 0);
      const matchType =
        kRank && sRank ? 'hybrid' : sRank ? 'semantic' : 'keyword';
      fused.push({
        ...note,
        score: Number(rrfScore.toFixed(6)),
        matchType,
      });
    }

    fused.sort((a, b) => b.score - a.score);
    return {
      items: fused.slice(0, safeLimit),
      semanticEnabled,
    };
  }

  async findRelatedNotes(
    ownerId: string,
    noteId: string,
    limit = 5,
  ): Promise<RelatedNoteItem[]> {
    const owned = await this.pool.query<{ id: string }>(
      `SELECT id FROM notes WHERE owner_id = $1 AND id = $2 AND deleted_at IS NULL`,
      [ownerId, noteId],
    );
    if (owned.rows.length === 0) {
      throw new NotFoundAppException('Note not found');
    }

    const [targetEmbRes, otherEmbRes, sharedTagRes] = await Promise.all([
      this.pool.query<{ embedding: number[] }>(
        `SELECT embedding FROM note_embeddings WHERE owner_id = $1 AND note_id = $2`,
        [ownerId, noteId],
      ),
      this.pool.query<{
        id: string;
        title: string;
        updated_at: Date;
        embedding: number[];
      }>(
        `SELECT n.id, n.title, n.updated_at, ne.embedding
         FROM note_embeddings ne
         JOIN notes n ON n.owner_id = ne.owner_id AND n.id = ne.note_id
         WHERE ne.owner_id = $1 AND ne.note_id <> $2 AND n.deleted_at IS NULL`,
        [ownerId, noteId],
      ),
      this.pool.query<{ id: string; title: string; updated_at: Date }>(
        `SELECT DISTINCT n.id, n.title, n.updated_at
         FROM note_tags nt1
         JOIN note_tags nt2
           ON nt2.owner_id = nt1.owner_id
          AND nt2.tag_id = nt1.tag_id
          AND nt2.note_id <> nt1.note_id
         JOIN notes n
           ON n.owner_id = nt2.owner_id
          AND n.id = nt2.note_id
          AND n.deleted_at IS NULL
         WHERE nt1.owner_id = $1 AND nt1.note_id = $2
         ORDER BY n.updated_at DESC
         LIMIT 10`,
        [ownerId, noteId],
      ),
    ]);

    const items = new Map<string, RelatedNoteItem>();
    const targetVec = targetEmbRes.rows[0]?.embedding;
    if (targetVec && otherEmbRes.rows.length > 0) {
      for (const row of otherEmbRes.rows) {
        const sim = cosineSimilarity(targetVec, row.embedding);
        if (sim >= 0.6) {
          items.set(row.id, {
            id: row.id,
            title: row.title,
            updatedAt: row.updated_at.toISOString(),
            similarity: Number(sim.toFixed(3)),
            reason: 'semantic',
          });
        }
      }
    }

    for (const row of sharedTagRes.rows) {
      if (!items.has(row.id)) {
        items.set(row.id, {
          id: row.id,
          title: row.title,
          updatedAt: row.updated_at.toISOString(),
          similarity: 0.5,
          reason: 'shared_tag',
        });
      }
    }

    return Array.from(items.values())
      .sort((a, b) => b.similarity - a.similarity)
      .slice(0, Math.max(1, Math.min(10, limit)));
  }

  async getKnowledgeGraph(
    ownerId: string,
  ): Promise<{ nodes: KnowledgeGraphNode[]; edges: KnowledgeGraphEdge[] }> {
    const [notesRes, tasksRes, tagsRes, linksRes, noteTagsRes, taskTagsRes, embRes] =
      await Promise.all([
        this.pool.query<{ id: string; title: string }>(
          `SELECT id, title FROM notes
           WHERE owner_id = $1 AND deleted_at IS NULL
           ORDER BY updated_at DESC LIMIT 80`,
          [ownerId],
        ),
        this.pool.query<{ id: string; title: string; scheduled_date: string }>(
          `SELECT id, title, TO_CHAR(scheduled_date, 'YYYY-MM-DD') AS scheduled_date
           FROM tasks
           WHERE owner_id = $1 AND deleted_at IS NULL
           ORDER BY scheduled_date DESC LIMIT 80`,
          [ownerId],
        ),
        this.pool.query<{ id: string; name: string; color: string }>(
          `SELECT id, name, color FROM tags WHERE owner_id = $1 ORDER BY name ASC`,
          [ownerId],
        ),
        this.pool.query<{ task_id: string; note_id: string }>(
          `SELECT task_id, note_id FROM task_notes WHERE owner_id = $1`,
          [ownerId],
        ),
        this.pool.query<{ note_id: string; tag_id: string }>(
          `SELECT note_id, tag_id FROM note_tags WHERE owner_id = $1`,
          [ownerId],
        ),
        this.pool.query<{ task_id: string; tag_id: string }>(
          `SELECT task_id, tag_id FROM task_tags WHERE owner_id = $1`,
          [ownerId],
        ),
        this.pool.query<{ note_id: string; embedding: number[] }>(
          `SELECT note_id, embedding FROM note_embeddings WHERE owner_id = $1`,
          [ownerId],
        ),
      ]);

    const nodes: KnowledgeGraphNode[] = [];
    const nodeIds = new Set<string>();

    for (const n of notesRes.rows) {
      const id = `note:${n.id}`;
      nodeIds.add(id);
      nodes.push({ id, kind: 'note', label: n.title });
    }
    for (const t of tasksRes.rows) {
      const id = `task:${t.id}`;
      nodeIds.add(id);
      nodes.push({ id, kind: 'task', label: t.title, meta: t.scheduled_date });
    }
    for (const tag of tagsRes.rows) {
      const id = `tag:${tag.id}`;
      nodeIds.add(id);
      nodes.push({ id, kind: 'tag', label: `#${tag.name}`, meta: tag.color });
    }

    const edges: KnowledgeGraphEdge[] = [];
    for (const ln of linksRes.rows) {
      const source = `task:${ln.task_id}`;
      const target = `note:${ln.note_id}`;
      if (nodeIds.has(source) && nodeIds.has(target)) {
        edges.push({ source, target, kind: 'task_note', weight: 1 });
      }
    }
    for (const nt of noteTagsRes.rows) {
      const source = `note:${nt.note_id}`;
      const target = `tag:${nt.tag_id}`;
      if (nodeIds.has(source) && nodeIds.has(target)) {
        edges.push({ source, target, kind: 'tag', weight: 0.7 });
      }
    }
    for (const tt of taskTagsRes.rows) {
      const source = `task:${tt.task_id}`;
      const target = `tag:${tt.tag_id}`;
      if (nodeIds.has(source) && nodeIds.has(target)) {
        edges.push({ source, target, kind: 'tag', weight: 0.7 });
      }
    }

    // Add top semantic links (>= 0.78 similarity) between active notes in the graph
    const activeEmbeddings = embRes.rows.filter((e) => nodeIds.has(`note:${e.note_id}`));
    const seenPairs = new Set<string>();
    for (let i = 0; i < activeEmbeddings.length; i += 1) {
      const candidates: Array<{ targetId: string; sim: number }> = [];
      for (let j = i + 1; j < activeEmbeddings.length; j += 1) {
        const sim = cosineSimilarity(
          activeEmbeddings[i].embedding,
          activeEmbeddings[j].embedding,
        );
        if (sim >= 0.78) {
          candidates.push({ targetId: activeEmbeddings[j].note_id, sim });
        }
      }
      candidates.sort((a, b) => b.sim - a.sim);
      for (const c of candidates.slice(0, 2)) {
        const a = `note:${activeEmbeddings[i].note_id}`;
        const b = `note:${c.targetId}`;
        const key = a < b ? `${a}|${b}` : `${b}|${a}`;
        if (!seenPairs.has(key)) {
          seenPairs.add(key);
          edges.push({
            source: a,
            target: b,
            kind: 'semantic',
            weight: Number(c.sim.toFixed(2)),
          });
        }
      }
    }

    return { nodes, edges };
  }
}
