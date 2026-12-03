import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const ROOT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

async function loadTsModule(relPath, mocks = {}) {
  const source = await readFile(join(ROOT_DIR, relPath), 'utf8');
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  });
  const mod = { exports: {} };
  const customRequire = (id) => {
    if (id in mocks) return mocks[id];
    throw new Error(`Unexpected import ${id} in ${relPath}`);
  };
  const fn = new Function('require', 'module', 'exports', transpiled.outputText);
  fn(customRequire, mod, mod.exports);
  return mod.exports;
}

test('AC-01–03, AC-05–11, AC-16, AC-18: timetable week, status labels, series actions, pagination, and note links', async () => {
  const clientMod = await loadTsModule('src/lib/api/client.ts');
  const notesApiMod = await loadTsModule('src/features/notes/notes-api.ts', {
    '../../lib/api/client': clientMod,
  });
  const tasksApiMod = await loadTsModule('src/features/tasks/tasks-api.ts', {
    '../../lib/api/client': clientMod,
  });
  const helpersMod = await loadTsModule(
    'src/features/tasks/workspace-helpers.ts',
  );

  // 1. Vietnam week Monday calculation & shift across month boundary
  assert.equal(
    helpersMod.currentVietnamMonday(new Date('2026-12-31T23:00:00+07:00')),
    '2026-12-28',
  );
  assert.equal(helpersMod.shiftDate('2026-12-28', 7), '2027-01-04');
  assert.equal(helpersMod.formatDisplayDate('2026-11-23'), '23/11/2026');
  assert.equal(helpersMod.formatDisplayDate('2026-12-03T08:30:00Z'), '03/12/2026');
  assert.equal(helpersMod.parseDisplayDateToIso('03/12/2026'), '2026-12-03');
  assert.equal(helpersMod.parseDisplayDateToIso('3/12/2026'), '2026-12-03');
  assert.equal(helpersMod.parseDisplayDateToIso('29/02/2024'), '2024-02-29');
  assert.equal(helpersMod.parseDisplayDateToIso('29/02/2026'), null);
  assert.equal(helpersMod.parseDisplayDateToIso('31/04/2026'), null);

  // 2. Status labels (early/late completion, overdue, before start)
  assert.equal(helpersMod.formatTaskStatusLabel('NOT_STARTED', 0), 'Chưa tới giờ');
  assert.equal(helpersMod.formatTaskStatusLabel('DONE', 0), 'Hoàn thành');
  assert.equal(
    helpersMod.formatTaskStatusLabel('DONE', 1),
    'Hoàn thành (trễ 1 ngày)',
  );
  assert.equal(helpersMod.formatTaskStatusLabel('OVERDUE', 2), 'Quá hạn 2 ngày');

  // 3. Filtering empty & populated lists
  const sampleTasks = [
    { id: '1', displayStatus: 'DONE', lateDays: 0 },
    { id: '2', displayStatus: 'OVERDUE', lateDays: 1 },
  ];
  assert.equal(helpersMod.filterTasksByStatus(sampleTasks, 'ALL').length, 2);
  assert.equal(helpersMod.filterTasksByStatus(sampleTasks, 'OVERDUE').length, 1);
  assert.equal(helpersMod.filterTasksByStatus(sampleTasks, 'IN_PROGRESS').length, 0);

  // 4. API client calls for timetable, series EXCEPT_DISPLAYED_WEEK, pagination, and note links
  const calls = [];
  const jsonRes = (status, data) => ({
    ok: status >= 200 && status < 300,
    status,
    statusText: String(status),
    json: async () => data,
  });

  const mockFetch = async (url, init) => {
    calls.push({ url, method: init?.method, body: init?.body });
    if (url.includes('/timetable/weeks')) {
      return jsonRes(200, {
        weekStart: '2026-12-28',
        weekEnd: '2027-01-03',
        dates: ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03'],
        tasks: [],
      });
    }
    if (url.includes('/deletions') || url.includes('/archived/permanent')) {
      return jsonRes(200, { deletedCount: 3 });
    }
    if (url.includes('/snapshot')) {
      return jsonRes(200, { changed: false });
    }
    if (url.includes('/notes')) {
      return jsonRes(200, { items: [], page: 1, pageSize: 20, totalItems: 0 });
    }
    return jsonRes(204, null);
  };

  const tasksApi = tasksApiMod.createTasksApiClient({
    fetchImpl: mockFetch,
    cookieSource: 'csrf_token=csrf-xyz',
  });
  const notesApi = notesApiMod.createNotesApiClient({
    fetchImpl: mockFetch,
    cookieSource: 'csrf_token=csrf-xyz',
  });

  const week = await tasksApi.getTimetableWeek('2026-12-28');
  assert.equal(week.weekEnd, '2027-01-03');

  const del = await tasksApi.deleteSeriesOccurrences('series-1', {
    scope: 'EXCEPT_DISPLAYED_WEEK',
    weekStart: '2026-12-28',
  });
  assert.equal(del.deletedCount, 3);

  const notesPage = await notesApi.listNotes(1, 20);
  assert.equal(notesPage.pageSize, 20);

  await tasksApi.linkNote('task-1', 'note-1');
  const linkCall = calls.find((c) => c.url.endsWith('/tasks/task-1/notes/note-1'));
  assert.equal(linkCall.method, 'PUT');

  await notesApi.listLinkedTasks('note-1');
  const backlinkCall = calls.find((c) => c.url.includes('/notes/note-1/tasks'));
  assert.equal(backlinkCall.method, 'GET');

  // 5. EN-01 helpers: overlapping time blocks, HTML stripping, note outline & stats
  const placed = helpersMod.layoutOverlappingTasks([
    { id: 'a', startTime: '09:00:00', endTime: '11:00:00' },
    { id: 'b', startTime: '10:00:00', endTime: '12:00:00' },
    { id: 'c', startTime: '14:00:00', endTime: '15:00:00' },
  ]);
  assert.equal(placed.length, 3);
  const blockA = placed.find((p) => p.task.id === 'a');
  const blockB = placed.find((p) => p.task.id === 'b');
  const blockC = placed.find((p) => p.task.id === 'c');
  assert.equal(blockA.totalCols, 2);
  assert.equal(blockB.totalCols, 2);
  assert.notEqual(blockA.col, blockB.col);
  assert.equal(blockC.totalCols, 1);

  assert.equal(
    helpersMod.stripHtmlPreview('<h2>Tiêu đề</h2><p>Nội dung &amp; chi tiết</p>'),
    'Tiêu đề Nội dung & chi tiết',
  );
  const headings = helpersMod.extractNoteHeadings('<h1>Mục 1</h1><p>Text</p><h2>Mục 2</h2>');
  assert.equal(headings.length, 2);
  assert.equal(headings[0].level, 1);
  assert.equal(headings[1].text, 'Mục 2');
  const stats = helpersMod.computeNoteStats('<p>Một hai ba bốn năm</p>');
  assert.equal(stats.words, 5);
  assert.equal(stats.readingMinutes, 1);

  // 6. Bulk permanent deletion clients for archived notes and archived tasks
  const purgeNotes = await notesApi.permanentlyDeleteAllArchivedNotes();
  assert.equal(purgeNotes.deletedCount, 3);
  const purgeNotesCall = calls.find((c) => c.url.endsWith('/notes/archived/permanent'));
  assert.equal(purgeNotesCall.method, 'DELETE');

  const purgeTasks = await tasksApi.permanentlyDeleteAllArchivedTasks();
  assert.equal(purgeTasks.deletedCount, 3);
  const purgeTasksCall = calls.find((c) => c.url.endsWith('/tasks/archived/permanent'));
  assert.equal(purgeTasksCall.method, 'DELETE');

  // 7. Unified PaginationControls contract is used across all paginated workspace sections
  const workspaceSource = await readFile(join(ROOT_DIR, 'src/app/workspace/page.tsx'), 'utf8');
  const paginationMatches = workspaceSource.match(/<PaginationControls\b/g) ?? [];
  assert.equal(paginationMatches.length, 4);
  assert.ok(workspaceSource.includes('Xóa tất cả ghi chú'));
  assert.ok(workspaceSource.includes('Xóa tất cả công việc'));

  // 8. Public note live snapshot sync helper & UI wiring
  const syncCall = await notesApi.syncPublicNote('tok-live-1', '2026-12-02T10:00:00Z');
  assert.deepEqual(syncCall, { changed: false });
  const syncReq = calls.find((c) => c.url.includes('/public/notes/tok-live-1/snapshot'));
  assert.ok(syncReq);
  assert.equal(syncReq.method, 'GET');

  const noteEditorSource = await readFile(join(ROOT_DIR, 'src/app/notes/[noteId]/page.tsx'), 'utf8');
  assert.ok(noteEditorSource.includes('saveRevision: false'));
  assert.ok(noteEditorSource.includes('flushLiveAutosave'));

  const publicViewerSource = await readFile(join(ROOT_DIR, 'src/app/p/[token]/page.tsx'), 'utf8');
  assert.ok(publicViewerSource.includes('EventSource'));
  assert.ok(publicViewerSource.includes('/stream'));
  assert.ok(publicViewerSource.includes('syncPublicNote'));
  assert.ok(publicViewerSource.includes("err.message === 'Shared note not found'"));

  // 9. Locale-independent dd/MM/yyyy date picker replaces native browser type="date" inputs
  assert.ok(!workspaceSource.includes('type="date"'));
  assert.equal((workspaceSource.match(/<DateInputVi\b/g) ?? []).length, 3);
  const dateInputSource = await readFile(join(ROOT_DIR, 'src/features/ui/DateInputVi.tsx'), 'utf8');
  assert.ok(dateInputSource.includes("placeholder = 'dd/MM/yyyy'"));
  assert.ok(!/\bbg-white\b/.test(dateInputSource));
});
