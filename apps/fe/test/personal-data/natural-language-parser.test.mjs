import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { URL } from 'node:url';
import ts from 'typescript';

async function loadParserModule() {
  const source = await readFile(
    new URL('../../src/features/tasks/natural-language-parser.ts', import.meta.url),
    'utf8',
  );
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const mod = { exports: {} };
  new Function('module', 'exports', outputText)(mod, mod.exports);
  return mod.exports;
}

test('P10-3: parseQuickTask parses Vietnamese dates, time ranges, and #tags without rollover', async () => {
  const { parseQuickTask } = await loadParserModule();
  // Tuesday 2026-12-01 in Vietnam time
  const now = new Date('2026-12-01T10:00:00+07:00');

  const p1 = parseQuickTask('Học SQL ngày mai 20h-21h30 #hoc-tap #sql', now);
  assert.deepEqual(p1, {
    title: 'Học SQL',
    scheduledDate: '2026-12-02',
    startTime: '20:00',
    endTime: '21:30',
    tagNames: ['hoc-tap', 'sql'],
  });

  const p2 = parseQuickTask('Thứ 6 08:30 - 10:00 Họp sprint', now);
  assert.deepEqual(p2, {
    title: 'Họp sprint',
    scheduledDate: '2026-12-04',
    startTime: '08:30',
    endTime: '10:00',
    tagNames: [],
  });

  const p3 = parseQuickTask('15/12 19h-20h Đọc sách', now);
  assert.equal(p3?.scheduledDate, '2026-12-15');
  assert.equal(p3?.title, 'Đọc sách');

  // Invalid calendar date (31/02) must return null instead of rolling over
  assert.equal(parseQuickTask('31/02 09h-10h Việc sai ngày', now), null);
  // Plain search query without time range must return null
  assert.equal(parseQuickTask('Học SQL', now), null);
  // End before start must return null
  assert.equal(parseQuickTask('Chạy bộ 18h-17h', now), null);
});
