import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { env } from 'node:process';
import { after, before, test } from 'node:test';
import { ChatActionsService } from '../../dist/chat/chat-actions.service.js';
import { runMigrations } from '../../dist/db/migrate.js';
import { createPgPool } from '../../dist/db/postgres.js';
import { TasksRepository } from '../../dist/tasks/tasks.repository.js';

const databaseUrl = env.DATABASE_URL;
const pool = databaseUrl ? createPgPool(databaseUrl) : undefined;
const actions = pool && new ChatActionsService(pool);

before(async () => {
  assert.ok(pool, 'Set DATABASE_URL to a disposable PostgreSQL database.');
  await runMigrations(pool);
});

after(async () => {
  await pool?.end();
});

async function createOwner(t) {
  const id = randomUUID();
  await pool.query(
    `INSERT INTO accounts (id, email, password_hash, role)
     VALUES ($1, $2, 'synthetic-test-hash', 'USER')`,
    [id, `chat-action-${id}@example.com`],
  );
  t.after(() => pool.query('DELETE FROM accounts WHERE id = $1', [id]));
  return id;
}

const taskInput = {
  title: 'Review the quarterly notes',
  scheduledDate: '2028-02-29',
  startTime: '09:00',
  endTime: '10:00',
};

async function countTasks(ownerId) {
  const result = await pool.query(
    'SELECT COUNT(*)::int AS count FROM tasks WHERE owner_id = $1',
    [ownerId],
  );
  return result.rows[0].count;
}

test('a create proposal previews a normalized TODO task without writing one', async (t) => {
  const owner = await createOwner(t);
  const conversation = randomUUID();
  const proposal = await actions.propose(owner, conversation, 'CREATE_TASK', {
    ...taskInput,
    title: '  Review the quarterly notes  ',
  });

  assert.equal(proposal.status, 'PENDING');
  assert.equal(proposal.before, null);
  assert.deepEqual(proposal.after, {
    title: 'Review the quarterly notes',
    scheduledDate: '2028-02-29',
    startTime: '09:00:00',
    endTime: '10:00:00',
    progress: 'TODO',
  });
  assert.deepEqual(await actions.current(owner, conversation), proposal);
  const { rows: [stored] } = await pool.query(
    `SELECT expires_at, expires_at - created_at = INTERVAL '10 minutes' AS lasts_ten_minutes
     FROM chat_actions WHERE id = $1`,
    [proposal.id],
  );
  assert.equal(stored.lasts_ten_minutes, true);
  assert.equal(proposal.expiresAt, stored.expires_at.toISOString());
  assert.equal(await countTasks(owner), 0);
});

test('invalid proposed fields fail with validation errors before creating a proposal', async (t) => {
  const owner = await createOwner(t);
  const conversation = randomUUID();
  for (const input of [
    {},
    { ...taskInput, title: true },
    { ...taskInput, title: 'x'.repeat(501) },
    { ...taskInput, title: '   ' },
    { ...taskInput, title: 'Invalid\u0000title' },
    { ...taskInput, scheduledDate: '2026-02-29' },
    { ...taskInput, scheduledDate: '0000-02-28' },
    { ...taskInput, startTime: '9:00' },
    { ...taskInput, endTime: '24:00' },
    { ...taskInput, endTime: '08:00' },
    { ...taskInput, progress: 'DONE' },
    { ...taskInput, ownerId: randomUUID() },
  ]) {
    await assert.rejects(
      actions.propose(owner, conversation, 'CREATE_TASK', input),
      { name: 'ValidationAppException' },
    );
  }
  assert.equal(await actions.current(owner, conversation), undefined);
  assert.equal(await countTasks(owner), 0);
});

test('action lookup, confirmation, cancellation and target selection enforce ownership', async (t) => {
  const owner = await createOwner(t);
  const other = await createOwner(t);
  const conversation = randomUUID();
  const tasks = new TasksRepository(pool);
  const task = await tasks.createStandalone(owner, taskInput);
  const proposal = await actions.propose(owner, conversation, 'CREATE_TASK', taskInput);

  assert.equal(await actions.current(other, conversation), undefined);
  await assert.rejects(actions.confirm(other, proposal.id), { code: 'ACTION_NOT_FOUND' });
  await assert.rejects(actions.cancel(other, proposal.id), { code: 'ACTION_NOT_FOUND' });
  await assert.rejects(
    actions.propose(other, conversation, 'UPDATE_TASK', { taskId: task.id, title: 'Altered title' }),
    { code: 'TASK_NOT_FOUND' },
  );
  assert.equal((await actions.current(owner, conversation)).status, 'PENDING');
  assert.equal(await countTasks(owner), 1);
  assert.equal(await countTasks(other), 0);
});

test('cancelling an action is idempotent and prevents any task write', async (t) => {
  const owner = await createOwner(t);
  const conversation = randomUUID();
  const proposal = await actions.propose(owner, conversation, 'CREATE_TASK', taskInput);

  assert.deepEqual(await actions.cancel(owner, proposal.id), { status: 'CANCELLED' });
  assert.deepEqual(await actions.cancel(owner, proposal.id), { status: 'CANCELLED' });
  await assert.rejects(actions.confirm(owner, proposal.id), { code: 'ACTION_CANCELLED' });
  assert.equal((await actions.current(owner, conversation)).status, 'CANCELLED');
  assert.equal(await countTasks(owner), 0);
});

test('confirming an expired action persists EXPIRED before returning 410', async (t) => {
  const owner = await createOwner(t);
  const conversation = randomUUID();
  const proposal = await actions.propose(owner, conversation, 'CREATE_TASK', taskInput);
  await pool.query(
    "UPDATE chat_actions SET expires_at = clock_timestamp() - INTERVAL '1 second' WHERE id = $1",
    [proposal.id],
  );

  await assert.rejects(actions.confirm(owner, proposal.id), (error) => {
    assert.equal(error.code, 'ACTION_EXPIRED');
    assert.equal(error.getStatus(), 410);
    return true;
  });
  const stored = await pool.query('SELECT status FROM chat_actions WHERE id = $1', [proposal.id]);
  assert.equal(stored.rows[0].status, 'EXPIRED');
  assert.deepEqual(await actions.cancel(owner, proposal.id), { status: 'EXPIRED' });
  assert.equal((await actions.current(owner, conversation)).status, 'EXPIRED');
  assert.equal(await countTasks(owner), 0);
});

test('concurrent confirmation and retries replay one stored task result', async (t) => {
  const owner = await createOwner(t);
  const conversation = randomUUID();
  const submitted = { ...taskInput };
  const proposal = await actions.propose(owner, conversation, 'CREATE_TASK', submitted);
  submitted.title = 'Modified request';
  proposal.after.title = 'Modified response';
  const [first, second] = await Promise.all([
    actions.confirm(owner, proposal.id),
    actions.confirm(owner, proposal.id),
  ]);

  assert.equal(first.status, 'EXECUTED');
  assert.equal(first.result.title, 'Review the quarterly notes');
  assert.equal(first.result.progress, 'TODO');
  assert.deepEqual(second, first);
  assert.deepEqual(await actions.confirm(owner, proposal.id), first);
  await assert.rejects(actions.cancel(owner, proposal.id), { code: 'ACTION_EXECUTED' });
  assert.equal((await actions.current(owner, conversation)).status, 'EXECUTED');
  assert.equal(await countTasks(owner), 1);
  const task = await new TasksRepository(pool).findOwnedById(owner, first.result.id);
  assert.equal(task.scheduledDate, '2028-02-29');
  assert.equal(task.startTime, '09:00:00');
});

test('concurrent proposals leave only the latest proposal confirmable', async (t) => {
  const owner = await createOwner(t);
  const conversation = randomUUID();
  const proposals = await Promise.all([
    actions.propose(owner, conversation, 'CREATE_TASK', { ...taskInput, title: 'First title' }),
    actions.propose(owner, conversation, 'CREATE_TASK', { ...taskInput, title: 'Second title' }),
  ]);
  const current = await actions.current(owner, conversation);
  const superseded = proposals.find((proposal) => proposal.id !== current.id);
  assert.equal(current.status, 'PENDING');
  await assert.rejects(actions.confirm(owner, superseded.id), { code: 'ACTION_CANCELLED' });
  const confirmed = await actions.confirm(owner, current.id);
  assert.equal(confirmed.result.title, current.after.title);
  assert.equal(await countTasks(owner), 1);
});

test('an invalid replacement preserves the current proposal', async (t) => {
  const owner = await createOwner(t);
  const conversation = randomUUID();
  const proposal = await actions.propose(owner, conversation, 'CREATE_TASK', taskInput);

  await assert.rejects(
    actions.propose(owner, conversation, 'CREATE_TASK', { ...taskInput, startTime: '10:30' }),
    { name: 'ValidationAppException' },
  );
  assert.deepEqual(await actions.current(owner, conversation), proposal);
});

test('racing confirmation against cancellation applies only the winning transition', async (t) => {
  const owner = await createOwner(t);
  const proposal = await actions.propose(owner, randomUUID(), 'CREATE_TASK', taskInput);
  const [confirmation, cancellation] = await Promise.allSettled([
    actions.confirm(owner, proposal.id),
    actions.cancel(owner, proposal.id),
  ]);
  if (confirmation.status === 'fulfilled') {
    assert.equal(confirmation.value.status, 'EXECUTED');
    assert.equal(cancellation.status, 'rejected');
    assert.equal(cancellation.reason.code, 'ACTION_EXECUTED');
    assert.equal(await countTasks(owner), 1);
  } else {
    assert.equal(confirmation.reason.code, 'ACTION_CANCELLED');
    assert.equal(cancellation.status, 'fulfilled');
    assert.deepEqual(cancellation.value, { status: 'CANCELLED' });
    assert.equal(await countTasks(owner), 0);
  }
});

test('an update previews and applies changes to one recurring occurrence', async (t) => {
  const owner = await createOwner(t);
  const conversation = randomUUID();
  const series = randomUUID();
  const task = randomUUID();
  const otherTask = randomUUID();
  await pool.query(
    "INSERT INTO task_series (id, owner_id, series_month) VALUES ($1, $2, '2028-02-01')",
    [series, owner],
  );
  await pool.query(
    `INSERT INTO tasks (id, owner_id, series_id, title, scheduled_date, start_time, end_time)
     VALUES ($1, $2, $3, 'Original title', '2028-02-08', '09:00', '10:00'),
            ($4, $2, $3, 'Sibling task', '2028-02-15', '09:00', '10:00')`,
    [task, owner, series, otherTask],
  );
  const proposal = await actions.propose(owner, conversation, 'UPDATE_TASK', {
    taskId: task,
    title: 'Updated title',
    startTime: '09:30',
    progress: 'DONE',
  });
  assert.equal(proposal.before.title, 'Original title');
  assert.equal(proposal.before.startTime, '09:00:00');
  assert.equal(proposal.before.progress, 'TODO');
  assert.equal(proposal.after.title, 'Updated title');
  assert.equal(proposal.after.startTime, '09:30:00');
  assert.equal(proposal.after.endTime, '10:00:00');
  assert.equal(proposal.after.progress, 'DONE');

  const tasks = new TasksRepository(pool);
  assert.equal((await tasks.findOwnedById(owner, task)).title, 'Original title');
  const confirmed = await actions.confirm(owner, proposal.id);
  assert.equal(confirmed.result.id, task);
  assert.equal(confirmed.result.progress, 'DONE');
  assert.ok(confirmed.result.completedAt);
  assert.deepEqual(await actions.confirm(owner, proposal.id), confirmed);
  const updated = await tasks.findOwnedById(owner, task);
  assert.equal(updated.title, 'Updated title');
  assert.equal(updated.startTime, '09:30:00');
  assert.equal(updated.progress, 'DONE');
  const sibling = await tasks.findOwnedById(owner, otherTask);
  assert.equal(sibling.title, 'Sibling task');
  assert.equal(sibling.progress, 'TODO');
});

test('update patches cannot add fields or leave the resulting time slot invalid', async (t) => {
  const owner = await createOwner(t);
  const tasks = new TasksRepository(pool);
  const task = await tasks.createStandalone(owner, taskInput);
  const conversation = randomUUID();

  for (const patch of [
    {},
    { startTime: '11:00' },
    { progress: 'OVERDUE' },
    { title: null },
    { endTime: 1000 },
    { recurrence: 'WEEKLY' },
  ]) {
    await assert.rejects(
      actions.propose(owner, conversation, 'UPDATE_TASK', { taskId: task.id, ...patch }),
      { name: 'ValidationAppException' },
    );
  }
  assert.equal(await actions.current(owner, conversation), undefined);
});

test('a concurrent task edit persists STALE and is never overwritten', async (t) => {
  const owner = await createOwner(t);
  const tasks = new TasksRepository(pool);
  const task = await tasks.createStandalone(owner, taskInput);
  const proposal = await actions.propose(owner, randomUUID(), 'UPDATE_TASK', {
    taskId: task.id,
    title: 'From chat',
  });
  await tasks.updateOwned(owner, task.id, { title: 'Changed elsewhere' });

  await assert.rejects(actions.confirm(owner, proposal.id), (error) => {
    assert.equal(error.code, 'ACTION_STALE');
    assert.equal(error.getStatus(), 409);
    return true;
  });
  assert.deepEqual(await actions.cancel(owner, proposal.id), { status: 'STALE' });
  assert.equal((await tasks.findOwnedById(owner, task.id)).title, 'Changed elsewhere');
});

test('archiving the target makes the proposal stale', async (t) => {
  const owner = await createOwner(t);
  const tasks = new TasksRepository(pool);
  const task = await tasks.createStandalone(owner, taskInput);
  const proposal = await actions.propose(owner, randomUUID(), 'UPDATE_TASK', {
    taskId: task.id,
    progress: 'DONE',
  });
  await tasks.deleteOwned(owner, task.id);

  await assert.rejects(actions.confirm(owner, proposal.id), { code: 'ACTION_STALE' });
  assert.equal(await tasks.findOwnedById(owner, task.id), null);
});

test('sub-millisecond task version changes make a proposal stale', async (t) => {
  const owner = await createOwner(t);
  const tasks = new TasksRepository(pool);
  const task = await tasks.createStandalone(owner, taskInput);
  await pool.query(
    `UPDATE tasks
     SET updated_at = date_trunc('milliseconds', updated_at) + INTERVAL '100 microseconds'
     WHERE owner_id = $1 AND id = $2`,
    [owner, task.id],
  );
  const proposal = await actions.propose(owner, randomUUID(), 'UPDATE_TASK', {
    taskId: task.id,
    progress: 'DONE',
  });
  await pool.query(
    "UPDATE tasks SET updated_at = updated_at + INTERVAL '1 microsecond' WHERE owner_id = $1 AND id = $2",
    [owner, task.id],
  );

  await assert.rejects(actions.confirm(owner, proposal.id), { code: 'ACTION_STALE' });
  assert.equal((await tasks.findOwnedById(owner, task.id)).progress, 'TODO');
});

test('a failure recording execution rolls back task fields and progress together', async (t) => {
  const owner = await createOwner(t);
  const conversation = randomUUID();
  const tasks = new TasksRepository(pool);
  const task = await tasks.createStandalone(owner, taskInput);
  const proposal = await actions.propose(owner, conversation, 'UPDATE_TASK', {
    taskId: task.id,
    title: 'Must roll back',
    progress: 'DONE',
  });
  const trigger = `reject_execution_${proposal.id.replaceAll('-', '')}`;
  await pool.query(`
    CREATE FUNCTION ${trigger}() RETURNS trigger LANGUAGE plpgsql
    AS $$ BEGIN RAISE EXCEPTION 'Synthetic failure storing the result'; END; $$;
    CREATE TRIGGER ${trigger}
    BEFORE UPDATE ON chat_actions FOR EACH ROW
    WHEN (NEW.id = '${proposal.id}' AND NEW.status = 'EXECUTED')
    EXECUTE FUNCTION ${trigger}();
  `);
  try {
    await assert.rejects(actions.confirm(owner, proposal.id), { code: 'P0001' });
    const unchanged = await tasks.findOwnedById(owner, task.id);
    assert.equal(unchanged.title, 'Review the quarterly notes');
    assert.equal(unchanged.progress, 'TODO');
    assert.equal(unchanged.completedAt, null);
    assert.equal((await actions.current(owner, conversation)).status, 'PENDING');
  } finally {
    await pool.query(`DROP TRIGGER ${trigger} ON chat_actions; DROP FUNCTION ${trigger}();`);
  }
  const retry = await actions.confirm(owner, proposal.id);
  assert.equal(retry.result.title, 'Must roll back');
  assert.equal(retry.result.progress, 'DONE');
});

test('lazy retention removes proposals older than seven days', async (t) => {
  const owner = await createOwner(t);
  const conversation = randomUUID();
  const proposal = await actions.propose(owner, conversation, 'CREATE_TASK', taskInput);
  await pool.query(
    `UPDATE chat_actions
     SET created_at = clock_timestamp() - INTERVAL '8 days',
         expires_at = clock_timestamp() - INTERVAL '8 days' + INTERVAL '10 minutes'
     WHERE id = $1`,
    [proposal.id],
  );

  assert.equal(await actions.current(owner, conversation), undefined);
  await assert.rejects(actions.confirm(owner, proposal.id), { code: 'ACTION_NOT_FOUND' });
  const stored = await pool.query('SELECT id FROM chat_actions WHERE id = $1', [proposal.id]);
  assert.deepEqual(stored.rows, []);
});

test('a note creation proposal previews without writing and confirms idempotently', async (t) => {
  const owner = await createOwner(t);
  const conversation = randomUUID();
  const proposal = await actions.propose(owner, conversation, 'CREATE_NOTE', {
    title: 'Tóm tắt ảnh hóa đơn',
    body: '<p>Tổng tiền: 250.000đ</p>',
    startsAt: '2026-12-01T00:00:00.000Z',
  });
  assert.equal(proposal.kind, 'CREATE_NOTE');
  assert.equal(proposal.status, 'PENDING');
  assert.equal(proposal.before, null);
  assert.equal(proposal.after.title, 'Tóm tắt ảnh hóa đơn');

  const beforeNotes = await pool.query('SELECT COUNT(*)::int AS count FROM notes WHERE owner_id = $1', [owner]);
  assert.equal(beforeNotes.rows[0].count, 0);

  const [first, second] = await Promise.all([
    actions.confirm(owner, proposal.id),
    actions.confirm(owner, proposal.id),
  ]);
  assert.equal(first.status, 'EXECUTED');
  assert.deepEqual(second, first);

  const afterNotes = await pool.query('SELECT id, title, body FROM notes WHERE owner_id = $1', [owner]);
  assert.equal(afterNotes.rows.length, 1);
  assert.equal(afterNotes.rows[0].title, 'Tóm tắt ảnh hóa đơn');
  assert.equal(afterNotes.rows[0].body, '<p>Tổng tiền: 250.000đ</p>');
});
