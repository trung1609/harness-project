import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { loadDatabaseConfig } from '../../dist/config/env.js';
import { runMigrations } from '../../dist/db/migrate.js';
import { createPgPool } from '../../dist/db/postgres.js';
import {
  EmbeddingsService,
  cosineSimilarity,
} from '../../dist/notes/embeddings.service.js';
import { NotesRepository } from '../../dist/notes/notes.repository.js';
import { NotesService } from '../../dist/notes/notes.service.js';

const config = loadDatabaseConfig();

async function createAccount(pool) {
  const id = randomUUID();
  await pool.query(
    `INSERT INTO accounts (id, email, password_hash, role, activated_at)
     VALUES ($1, $2, 'hash', 'USER', NOW())`,
    [id, `semantic-${id}@example.com`],
  );
  return id;
}

test('P10-2: EmbeddingsService supports semantic hybrid search, owner isolation, knowledge graph, and keyword fallback', async () => {
  const pool = createPgPool(config.databaseUrl);
  try {
    await runMigrations(pool);
    const ownerA = await createAccount(pool);
    const ownerB = await createAccount(pool);

    // Deterministic fake embedding port mapping topics to orthogonal 3D vectors
    const fakePort = {
      async embed(text) {
        const lower = text.toLowerCase();
        if (lower.includes('redis') || lower.includes('cache') || lower.includes('hiệu năng')) {
          return { model: 'fake-emb', vector: [1, 0, 0] };
        }
        if (lower.includes('du lịch') || lower.includes('đà lạt')) {
          return { model: 'fake-emb', vector: [0, 1, 0] };
        }
        return { model: 'fake-emb', vector: [0, 0, 1] };
      },
    };

    const embeddings = new EmbeddingsService(pool, fakePort);
    const notesRepo = new NotesRepository(pool);
    const notesService = new NotesService(notesRepo, undefined, embeddings);

    const n1 = await notesService.createNote(ownerA, {
      title: 'Caching Redis và Index DB',
      body: '<p>Giảm độ trễ truy vấn PostgreSQL bằng chỉ mục.</p>',
      startsAt: new Date('2026-12-01T08:00:00Z'),
    });
    const n2 = await notesService.createNote(ownerA, {
      title: 'Lịch trình Đà Lạt',
      body: '<p>Đặt phòng khách sạn và vé xe.</p>',
      startsAt: new Date('2026-12-01T09:00:00Z'),
    });
    // Foreign user note with matching topic must NEVER appear in ownerA searches/graph
    await notesService.createNote(ownerB, {
      title: 'Tối ưu hiệu năng bí mật của B',
      body: '<p>Redis cluster.</p>',
      startsAt: new Date('2026-12-01T10:00:00Z'),
    });

    // Ensure async embeddings persisted cleanly via explicit indexNote
    await embeddings.indexNote(ownerA, n1.id, n1.title, n1.body);
    await embeddings.indexNote(ownerA, n2.id, n2.title, n2.body);
    await embeddings.reindexOwnerNotes(ownerB);

    // Query "tối ưu hiệu năng" has NO exact keyword match in n1, yet semantic search finds n1 first!
    const res = await embeddings.hybridSearch(ownerA, 'tối ưu hiệu năng', 5);
    assert.equal(res.semanticEnabled, true);
    assert.equal(res.items.length, 1);
    assert.equal(res.items[0].id, n1.id);
    assert.equal(res.items[0].matchType, 'semantic');

    // Knowledge graph scoped to ownerA only
    const graph = await embeddings.getKnowledgeGraph(ownerA);
    assert.equal(graph.nodes.some((n) => n.label.includes('bí mật của B')), false);
    assert.equal(graph.nodes.some((n) => n.id === `note:${n1.id}`), true);

    // Failing embedding port still allows note creation and keyword search fallback
    const brokenEmbeddings = new EmbeddingsService(pool, {
      async embed() {
        throw new Error('quota');
      },
    });
    const notesWithBroken = new NotesService(notesRepo, undefined, brokenEmbeddings);
    const n3 = await notesWithBroken.createNote(ownerA, {
      title: 'Ghi chú dự phòng',
      body: '<p>Nội dung tìm theo từ khóa dự phòng.</p>',
      startsAt: new Date('2026-12-01T11:00:00Z'),
    });
    assert.ok(n3.id);

    const fallback = await brokenEmbeddings.hybridSearch(ownerA, 'dự phòng', 5);
    assert.equal(fallback.semanticEnabled, false);
    assert.equal(fallback.items[0].id, n3.id);
    assert.equal(fallback.items[0].matchType, 'keyword');

    assert.ok(cosineSimilarity([1, 0], [1, 0]) > 0.99);
    assert.equal(cosineSimilarity([], []), 0);
  } finally {
    await pool.end();
  }
});
