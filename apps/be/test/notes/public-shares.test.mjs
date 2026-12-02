import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { loadDatabaseConfig } from '../../dist/config/env.js';
import { runMigrations } from '../../dist/db/migrate.js';
import { createPgPool } from '../../dist/db/postgres.js';
import { NotesRepository } from '../../dist/notes/notes.repository.js';
import { NotesService } from '../../dist/notes/notes.service.js';
import { PublicNotesController } from '../../dist/notes/public-shares.controller.js';
import {
  PublicSharesService,
  sanitizePublicHtml,
} from '../../dist/notes/public-shares.service.js';

const config = loadDatabaseConfig();

async function createAccount(pool) {
  const id = randomUUID();
  await pool.query(
    `INSERT INTO accounts (id, email, password_hash, role, activated_at)
     VALUES ($1, $2, 'hash', 'USER', NOW())`,
    [id, `share-user-${id}@example.com`],
  );
  return id;
}

test('P10-5: PublicSharesService enforces ownership, expiration, revocation, archive blocking, and XSS sanitization', async () => {
  const pool = createPgPool(config.databaseUrl);
  try {
    await runMigrations(pool);
    const ownerA = await createAccount(pool);
    const ownerB = await createAccount(pool);

    const notesService = new NotesService(new NotesRepository(pool));
    const shares = new PublicSharesService(pool);

    const note = await notesService.createNote(ownerA, {
      title: 'Tài liệu công khai',
      body: '<p>Xin chào</p><script>alert(1)</script><a href="javascript:alert(2)" onclick="evil()">Click</a>',
      startsAt: new Date('2026-12-01T08:00:00Z'),
    });

    // Owner B cannot inspect, create, or revoke share for Owner A's note
    await assert.rejects(() => shares.getShareStatus(ownerB, note.id));
    await assert.rejects(() => shares.createShare(ownerB, note.id, 7));
    await assert.rejects(() => shares.revokeShare(ownerB, note.id));

    const initial = await shares.getShareStatus(ownerA, note.id);
    assert.equal(initial.active, false);

    const t0 = new Date('2026-12-01T10:00:00Z');
    const created = await shares.createShare(ownerA, note.id, 7, t0);
    assert.ok(created.token.length >= 32);
    assert.equal(created.sharePath, `/p/${created.token}`);

    // Public resolve succeeds, increments view count, strips XSS, and exposes no ownerId/noteId
    const pub = await shares.resolvePublicNote(created.token, new Date('2026-12-02T10:00:00Z'));
    assert.equal(pub.title, 'Tài liệu công khai');
    assert.ok(!pub.bodyHtml.includes('<script'));
    assert.ok(!pub.bodyHtml.includes('javascript:'));
    assert.ok(!pub.bodyHtml.includes('onclick='));
    assert.equal('ownerId' in pub, false);
    assert.equal('id' in pub, false);

    const status = await shares.getShareStatus(ownerA, note.id);
    assert.equal(status.active, true);
    assert.equal(status.viewCount, 1);

    // Expired token fails
    await assert.rejects(() =>
      shares.resolvePublicNote(created.token, new Date('2026-12-10T10:00:00Z')),
    );

    // Creating new token revokes previous token
    const created2 = await shares.createShare(ownerA, note.id, null, t0);
    await assert.rejects(() => shares.resolvePublicNote(created.token, t0));
    const pub2 = await shares.resolvePublicNote(created2.token, t0);
    assert.equal(pub2.title, 'Tài liệu công khai');

    // Archiving note blocks public access immediately
    await notesService.deleteNote(ownerA, note.id);
    await assert.rejects(() => shares.resolvePublicNote(created2.token, t0));

    // Restore note -> revoke explicitly -> blocks public access
    await notesService.restoreNote(ownerA, note.id);
    const rev = await shares.revokeShare(ownerA, note.id);
    assert.equal(rev.revoked, true);
    await assert.rejects(() => shares.resolvePublicNote(created2.token, t0));

    // Direct sanitizer check
    assert.equal(
      sanitizePublicHtml('<img src="https://example.com/a.png" onerror="x()"><iframe src="x"></iframe>'),
      '<img src="https://example.com/a.png">',
    );

    // Live sync: EventEmitter notifications, sync check without inflating viewCount, and saveRevision:false
    const liveNote = await notesService.createNote(ownerA, {
      title: 'Live Doc',
      body: '<p>Ban đầu</p>',
      startsAt: new Date('2026-12-02T08:00:00Z'),
    });
    const liveNotesWithShare = new NotesService(new NotesRepository(pool), undefined, undefined, shares);
    const liveShare = await shares.createShare(ownerA, liveNote.id, null);
    const firstRead = await shares.resolvePublicNote(liveShare.token);
    assert.equal(firstRead.title, 'Live Doc');

    const receivedEvents = [];
    const sub = await shares.subscribeToToken(liveShare.token, (ev) => {
      receivedEvents.push(ev);
    });
    assert.equal(sub.initial.title, 'Live Doc');

    const syncSame = await shares.checkPublicNoteSync(liveShare.token, firstRead.updatedAt);
    assert.equal(syncSame.changed, false);

    // Rapid live typing update skips creating revision snapshots while pushing real-time update
    await liveNotesWithShare.updateNote(
      ownerA,
      liveNote.id,
      { title: 'Live Doc v2', body: '<p>Đang gõ trực tiếp</p>' },
      { saveRevision: false },
    );

    await delay(40);
    assert.equal(receivedEvents.length, 1);
    assert.equal(receivedEvents[0].type, 'note_update');
    assert.equal(receivedEvents[0].note.title, 'Live Doc v2');
    assert.equal(receivedEvents[0].note.bodyHtml, '<p>Đang gõ trực tiếp</p>');

    const syncUpdated = await shares.checkPublicNoteSync(liveShare.token, firstRead.updatedAt);
    assert.equal(syncUpdated.changed, true);
    assert.equal(syncUpdated.note.title, 'Live Doc v2');

    const revisionsCount = await liveNotesWithShare.listRevisions(ownerA, liveNote.id);
    assert.equal(revisionsCount.length, 0);

    // viewCount only counted initial resolvePublicNote, NOT snapshot/sync/stream calls
    const liveStatus = await shares.getShareStatus(ownerA, liveNote.id);
    assert.equal(liveStatus.viewCount, 1);

    await shares.revokeShare(ownerA, liveNote.id);
    await delay(40);
    assert.equal(receivedEvents[1].type, 'share_revoked');
    sub.unsubscribe();

    // SSE controller stream emits note_update on live edits and closes on revocation
    const streamShare = await shares.createShare(ownerA, liveNote.id, null);
    const controller = new PublicNotesController(shares);
    const reqEmitter = new EventEmitter();
    reqEmitter.headers = {};
    const chunks = [];
    let statusCode = 0;
    const resMock = new EventEmitter();
    resMock.writableEnded = false;
    resMock.writeHead = (code) => { statusCode = code; };
    resMock.write = (chunk) => { chunks.push(chunk); };
    resMock.end = () => { resMock.writableEnded = true; };

    await controller.streamPublicNote(reqEmitter, resMock, streamShare.token);
    assert.equal(statusCode, 200);
    assert.ok(chunks[0].includes('event: note_update'));
    assert.ok(chunks[0].includes('Live Doc v2'));

    await liveNotesWithShare.updateNote(
      ownerA,
      liveNote.id,
      { title: 'Live Doc v3', body: '<p>Cập nhật SSE</p>' },
      { saveRevision: false },
    );
    await delay(40);
    assert.ok(chunks.some((c) => c.includes('Live Doc v3') && c.includes('Cập nhật SSE')));

    await shares.revokeShare(ownerA, liveNote.id);
    await delay(40);
    assert.ok(chunks.some((c) => c.includes('event: share_revoked')));
    assert.equal(resMock.writableEnded, true);
    reqEmitter.emit('close');
  } finally {
    await pool.end();
  }
});
