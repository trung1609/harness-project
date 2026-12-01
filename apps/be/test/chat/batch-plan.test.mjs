import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { ChatActionsService } from '../../dist/chat/chat-actions.service.js';
import { loadDatabaseConfig } from '../../dist/config/env.js';
import { runMigrations } from '../../dist/db/migrate.js';
import { createPgPool } from '../../dist/db/postgres.js';
import { NotesRepository } from '../../dist/notes/notes.repository.js';
import { TasksRepository } from '../../dist/tasks/tasks.repository.js';
import { TasksService } from '../../dist/tasks/tasks.service.js';

const config = loadDatabaseConfig();

async function createAccount(pool) {
  const id = randomUUID();
  await pool.query(
    `INSERT INTO accounts (id, email, password_hash, role, activated_at)
     VALUES ($1, $2, 'hash', 'USER', NOW())`,
    [id, `batch-plan-${id}@example.com`],
  );
  return id;
}

test('P10-1: APPLY_SCHEDULE_PLAN previews, rejects batch overlaps, confirms atomically, and turns STALE on concurrent edit', async () => {
  const pool = createPgPool(config.databaseUrl);
  try {
    await runMigrations(pool);
    const owner = await createAccount(pool);
    const tasksService = new TasksService(
      new TasksRepository(pool),
      new NotesRepository(pool),
    );
    const actions = new ChatActionsService(pool);

    const existing = await tasksService.createTask(owner, {
      title: 'Ôn tập SQL',
      scheduledDate: '2026-11-30',
      startTime: '09:00',
      endTime: '10:00',
    });

    const convId = randomUUID();
    // Self-overlapping plan must be rejected
    await assert.rejects(() =>
      actions.propose(owner, convId, 'APPLY_SCHEDULE_PLAN', {
        items: [
          {
            op: 'CREATE',
            title: 'A',
            scheduledDate: '2026-12-02',
            startTime: '09:00',
            endTime: '10:00',
          },
          {
            op: 'CREATE',
            title: 'B',
            scheduledDate: '2026-12-02',
            startTime: '09:30',
            endTime: '10:30',
          },
        ],
      }),
    );

    const proposal = await actions.propose(owner, convId, 'APPLY_SCHEDULE_PLAN', {
      summary: 'Dời việc trễ sang ngày mai và thêm buổi tập trung',
      items: [
        {
          op: 'UPDATE',
          taskId: existing.id,
          scheduledDate: '2026-12-02',
          startTime: '14:00',
          endTime: '15:00',
        },
        {
          op: 'CREATE',
          title: 'Viết tổng kết tuần',
          scheduledDate: '2026-12-02',
          startTime: '16:00',
          endTime: '17:00',
        },
      ],
    });
    assert.equal(proposal.kind, 'APPLY_SCHEDULE_PLAN');
    assert.equal(proposal.status, 'PENDING');

    const confirmed = await actions.confirm(owner, proposal.id);
    assert.equal(confirmed.status, 'EXECUTED');
    assert.equal(confirmed.result.createdCount, 1);
    assert.equal(confirmed.result.updatedCount, 1);

    const updated = await tasksService.getTask(owner, existing.id);
    assert.equal(updated.scheduledDate, '2026-12-02');
    assert.equal(updated.startTime, '14:00:00');

    // Stale detection when target task is edited before confirmation
    const proposal2 = await actions.propose(owner, convId, 'APPLY_SCHEDULE_PLAN', {
      items: [
        {
          op: 'UPDATE',
          taskId: existing.id,
          scheduledDate: '2026-12-03',
          startTime: '09:00',
          endTime: '10:00',
        },
        {
          op: 'CREATE',
          title: 'Không được tạo nếu stale',
          scheduledDate: '2026-12-03',
          startTime: '10:30',
          endTime: '11:30',
        },
      ],
    });
    await tasksService.updateTask(owner, existing.id, { title: 'Ôn tập SQL nâng cao' });
    await assert.rejects(() => actions.confirm(owner, proposal2.id), /thay đổi/);

    const list = await tasksService.listTasks(owner, 1, 20);
    assert.equal(list.items.some((t) => t.title === 'Không được tạo nếu stale'), false);
  } finally {
    await pool.end();
  }
});
