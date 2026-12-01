import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { loadDatabaseConfig } from '../../dist/config/env.js';
import { runMigrations } from '../../dist/db/migrate.js';
import { createPgPool } from '../../dist/db/postgres.js';
import { NotesRepository } from '../../dist/notes/notes.repository.js';
import {
  NotesService,
  ResourceNotFoundError,
} from '../../dist/notes/notes.service.js';
import {
  TagAlreadyExistsError,
  TagsRepository,
} from '../../dist/tags/tags.repository.js';
import { TagsService } from '../../dist/tags/tags.service.js';
import { TasksRepository } from '../../dist/tasks/tasks.repository.js';

const config = loadDatabaseConfig();

async function createAccount(pool) {
  const id = randomUUID();
  await pool.query(
    `INSERT INTO accounts (id, email, password_hash, role, activated_at)
     VALUES ($1, $2, 'hash', 'USER', NOW())`,
    [id, `note-user-${id}@example.com`],
  );
  return id;
}

test('AC-04, AC-06, AC-07, AC-16, AC-18: owned notes CRUD, isolation, and pagination', async () => {
  const pool = createPgPool(config.databaseUrl);

  try {
    await runMigrations(pool);
    const ownerA = await createAccount(pool);
    const ownerB = await createAccount(pool);

    const service = new NotesService(new NotesRepository(pool));

    const created = await service.createNote(ownerA, {
      title: 'Meeting summary',
      body: 'Initial body',
      startsAt: new Date('2026-11-26T10:00:00+07:00'),
    });
    assert.equal(created.title, 'Meeting summary');

    const updated = await service.updateNote(ownerA, created.id, {
      title: 'Meeting summary v2',
    });
    assert.equal(updated.title, 'Meeting summary v2');
    assert.equal(updated.body, 'Initial body');

    // Cross-owner read/update/delete rejected with ResourceNotFoundError
    await assert.rejects(
      service.getNote(ownerB, created.id),
      ResourceNotFoundError,
    );
    await assert.rejects(
      service.updateNote(ownerB, created.id, { title: 'Hijack' }),
      ResourceNotFoundError,
    );
    await assert.rejects(
      service.deleteNote(ownerB, created.id),
      ResourceNotFoundError,
    );

    const listDefault = await service.listNotes(ownerA);
    assert.equal(listDefault.pageSize, 10);
    assert.equal(listDefault.totalItems, 1);

    await service.deleteNote(ownerA, created.id);
    await assert.rejects(
      service.getNote(ownerA, created.id),
      ResourceNotFoundError,
    );

    // Archived note appears in archive, can be restored, and expires after 30 days
    const archived = await service.listArchivedNotes(ownerA);
    assert.equal(archived.totalItems, 1);
    assert.equal(archived.items[0].id, created.id);

    const restored = await service.restoreNote(ownerA, created.id);
    assert.equal(restored.id, created.id);
    assert.equal(restored.deletedAt, null);
    assert.equal((await service.listNotes(ownerA)).totalItems, 1);

    // Soft-delete 31 days ago is auto-purged when listing archive
    const thirtyOneDaysAgo = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000);
    await service.deleteNote(ownerA, created.id, thirtyOneDaysAgo);
    const afterPurge = await service.listArchivedNotes(ownerA);
    assert.equal(afterPurge.totalItems, 0);

    // Backlinks: listing tasks linked to a note respects ownership
    const backlinkNote = await service.createNote(ownerA, {
      title: 'Backlink Note',
      body: 'Body',
      startsAt: new Date('2026-11-26T09:00:00+07:00'),
    });
    const tasksRepo = new TasksRepository(pool);
    const linkedTask = await tasksRepo.createStandalone(ownerA, {
      title: 'Linked Task',
      scheduledDate: '2026-11-26',
      startTime: '09:00',
      endTime: '10:00',
    });
    await tasksRepo.linkOwnedNote(ownerA, linkedTask.id, backlinkNote.id);

    const backlinks = await service.listLinkedTasks(ownerA, backlinkNote.id);
    assert.equal(backlinks.totalItems, 1);
    assert.equal(backlinks.items[0].id, linkedTask.id);
    assert.equal(backlinks.items[0].title, 'Linked Task');

    await assert.rejects(
      service.listLinkedTasks(ownerB, backlinkNote.id),
      ResourceNotFoundError,
    );

    // EN-02: Tags, pinned notes sorting, and server-side q/tagId filtering
    const tagsRepo = new TagsRepository(pool);
    const tagsService = new TagsService(tagsRepo);
    const taggedNotesService = new NotesService(new NotesRepository(pool), tagsRepo);

    const tagWork = await tagsService.createTag(ownerA, { name: 'Công việc', color: 'blue' });
    await assert.rejects(
      tagsService.createTag(ownerA, { name: 'công việc', color: 'emerald' }),
      TagAlreadyExistsError,
    );

    const n1 = await taggedNotesService.createNote(ownerA, {
      title: 'Alpha Plan',
      body: 'Roadmapping details',
      startsAt: new Date('2026-11-26T09:00:00+07:00'),
    });
    const n2 = await taggedNotesService.createNote(ownerA, {
      title: 'Beta Summary',
      body: 'Sprint retrospective',
      startsAt: new Date('2026-11-26T10:00:00+07:00'),
    });
    await taggedNotesService.updateNote(ownerA, n1.id, { isPinned: true });
    await taggedNotesService.attachTag(ownerA, n1.id, tagWork.id);

    const pinnedFirst = await taggedNotesService.listNotes(ownerA, 1, 10);
    assert.equal(pinnedFirst.items[0].id, n1.id);
    assert.equal(pinnedFirst.items[0].isPinned, true);
    assert.equal(pinnedFirst.items[0].tags.length, 1);

    const searched = await taggedNotesService.listNotes(ownerA, 1, 10, {
      q: 'retrospective',
    });
    assert.equal(searched.totalItems, 1);
    assert.equal(searched.items[0].id, n2.id);

    const byTag = await taggedNotesService.listNotes(ownerA, 1, 10, {
      tagId: tagWork.id,
    });
    assert.equal(byTag.totalItems, 1);
    assert.equal(byTag.items[0].id, n1.id);

    // EN-03: Note revisions snapshot and restore
    await taggedNotesService.updateNote(ownerA, n2.id, {
      title: 'Beta Summary v2',
      body: 'Updated body v2',
    });
    const revisions = await taggedNotesService.listRevisions(ownerA, n2.id);
    assert.equal(revisions.length, 1);
    assert.equal(revisions[0].title, 'Beta Summary');
    assert.equal(revisions[0].body, 'Sprint retrospective');

    const restoredRev = await taggedNotesService.restoreRevision(
      ownerA,
      n2.id,
      revisions[0].id,
    );
    assert.equal(restoredRev.title, 'Beta Summary');
    assert.equal(restoredRev.body, 'Sprint retrospective');

    // Bulk permanently delete archived notes only affects owned archived notes
    const archivedNoteA = await taggedNotesService.createNote(ownerA, {
      title: 'Archived A',
      body: 'Old',
      startsAt: new Date('2026-11-26T11:00:00+07:00'),
    });
    const archivedNoteB = await taggedNotesService.createNote(ownerB, {
      title: 'Archived B',
      body: 'Other owner',
      startsAt: new Date('2026-11-26T11:00:00+07:00'),
    });
    await taggedNotesService.deleteNote(ownerA, archivedNoteA.id);
    await taggedNotesService.deleteNote(ownerB, archivedNoteB.id);

    const purgeNotesRes = await taggedNotesService.permanentlyDeleteAllArchivedNotes(ownerA);
    assert.equal(purgeNotesRes.deletedCount, 1);
    assert.equal((await taggedNotesService.listArchivedNotes(ownerA)).totalItems, 0);
    assert.equal((await taggedNotesService.listArchivedNotes(ownerB)).totalItems, 1);
    assert.ok((await taggedNotesService.listNotes(ownerA, 1, 10)).totalItems >= 1);
  } finally {
    await pool.end();
  }
});
