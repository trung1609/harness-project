import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import process from 'node:process';
import { after, before, test } from 'node:test';
import { createApp } from '../../dist/app.js';
import { hashPassword } from '../../dist/auth/password.js';
import { loadDatabaseConfig } from '../../dist/config/env.js';
import { runMigrations } from '../../dist/db/migrate.js';
import { createPgPool } from '../../dist/db/postgres.js';

const password = 'SyntheticChatTestPassword!';
const taskInput = {
  title: 'Review the launch notes',
  scheduledDate: '2028-02-29',
  startTime: '09:00',
  endTime: '10:00',
};
const createMessage = 'Tạo công việc Review the launch notes ngày 29/02/2028 từ 09:00 đến 10:00';
const providerCalls = [];
const provider = {
  async route(message) {
    providerCalls.push('route');
    return { decision: 'ALLOW', mode: 'WRITE', request: message, hasOutside: false };
  },
  async next(contents, tools) {
    providerCalls.push('next');
    if (contents.some(({ parts }) => parts.some(({ functionResponse }) => functionResponse))) {
      const text = 'Mình đã chuẩn bị đề xuất. Bạn có thể xác nhận ở thẻ bên dưới.';
      return { parts: [{ text }], calls: [], text };
    }
    const serialized = JSON.stringify(contents);
    if (serialized.includes('inlineData') || serialized.includes('TỆP ĐÍNH KÈM')) {
      assert.ok(tools.some(({ name }) => name === 'propose_note_create'));
      const call = {
        name: 'propose_note_create',
        args: { title: 'Ghi chú từ ảnh', content: 'Nội dung <script>alert(1)</script> đã phân tích.' },
      };
      return { parts: [{ functionCall: call }], calls: [call], text: '' };
    }
    assert.ok(tools.some(({ name }) => name === 'propose_task_create'));
    const call = { name: 'propose_task_create', args: taskInput };
    return { parts: [{ functionCall: call }], calls: [call], text: '' };
  },
  async review() {
    providerCalls.push('review');
    return true;
  },
};

let app;
let pool;
let baseUrl;
let passwordHash;
const originalChatEnabled = process.env.CHAT_ENABLED;

before(async () => {
  process.env.CHAT_ENABLED = 'true';
  const { databaseUrl } = loadDatabaseConfig();
  pool = createPgPool(databaseUrl);
  await runMigrations(pool);
  passwordHash = await hashPassword(password);
  app = await createApp({ logger: false }, provider);
  await app.listen(0, '127.0.0.1');
  baseUrl = `${await app.getUrl()}/api/v1`;
});

after(async () => {
  try {
    await app?.close();
  } finally {
    if (originalChatEnabled === undefined) delete process.env.CHAT_ENABLED;
    else process.env.CHAT_ENABLED = originalChatEnabled;
    await pool?.end();
  }
});

function request(path, { method = 'GET', body, account, csrf = true } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (account) {
    headers.Cookie = account.cookie;
    if (csrf) headers['X-CSRF-Token'] = account.csrfToken;
  }
  return fetch(`${baseUrl}${path}`, { method, headers, body: JSON.stringify(body) });
}

async function createAccount(t) {
  const id = randomUUID();
  const email = `chat-http-${id}@example.com`;
  await pool.query(
    `INSERT INTO accounts (id, email, password_hash, role, activated_at)
     VALUES ($1, $2, $3, 'USER', NOW())`,
    [id, email, passwordHash],
  );
  t.after(() => pool.query('DELETE FROM accounts WHERE id = $1', [id]));
  const response = await request('/auth/sessions', { method: 'POST', body: { email, password } });
  assert.equal(response.status, 200, await response.text());
  const cookies = response.headers.getSetCookie().map((line) => line.split(';', 1)[0]);
  const csrfCookie = cookies.find((cookie) => cookie.startsWith('csrf_token='));
  assert.ok(csrfCookie);
  assert.ok(cookies.some((cookie) => cookie.startsWith('access_token=')));
  return {
    id,
    cookie: cookies.join('; '),
    csrfToken: decodeURIComponent(csrfCookie.slice('csrf_token='.length)),
  };
}

async function expectError(response, status, code) {
  const body = await response.json();
  assert.equal(response.status, status, JSON.stringify(body));
  if (code !== undefined) assert.equal(body.code, code);
  assert.deepEqual(Object.keys(body).sort(), ['code', 'message', 'requestId']);
  assert.ok(body.code && body.message && body.requestId);
}

async function createConversation(account) {
  const response = await request('/chat/conversations', { method: 'POST', account });
  const body = await response.json();
  assert.equal(response.status, 201, JSON.stringify(body));
  assert.deepEqual(Object.keys(body), ['id']);
  assert.match(body.id, /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i);
  return `/chat/conversations/${body.id}`;
}

async function taskCount(account) {
  const { rows } = await pool.query('SELECT COUNT(*)::int AS count FROM tasks WHERE owner_id = $1', [account.id]);
  return rows[0].count;
}

test('chat writes require an authenticated session', async () => {
  await expectError(await request('/chat/conversations', { method: 'POST' }), 401, 'UNAUTHORIZED');
});

test('chat writes require the signed CSRF header', async (t) => {
  const account = await createAccount(t);
  await expectError(await request('/chat/conversations', {
    method: 'POST',
    account,
    csrf: false,
  }), 403, 'CSRF_INVALID');
});

test('the chat feature flag disables authenticated routes', async (t) => {
  const account = await createAccount(t);
  process.env.CHAT_ENABLED = 'false';
  t.after(() => {
    process.env.CHAT_ENABLED = 'true';
  });
  await expectError(await request('/chat/conversations', {
    method: 'POST',
    account,
  }), 503, 'CHAT_DISABLED');
});

test('an owner can load an empty conversation while a different account receives 404', async (t) => {
  const owner = await createAccount(t);
  const other = await createAccount(t);
  const path = await createConversation(owner);
  const response = await request(path, { account: owner });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { id: path.split('/').at(-1), messages: [] });
  await expectError(await request(path, { account: other }), 404, 'CHAT_NOT_FOUND');
  const before = providerCalls.length;
  await expectError(await request(`${path}/messages`, {
    method: 'POST',
    account: other,
    body: { message: createMessage, clientMessageId: randomUUID() },
  }), 404, 'CHAT_NOT_FOUND');
  assert.equal(providerCalls.length, before);
});

test('malformed messages fail input validation before they reach the provider', async (t) => {
  const account = await createAccount(t);
  const path = await createConversation(account);
  const before = providerCalls.length;
  for (const body of [
    { message: '   ', clientMessageId: randomUUID() },
    { message: 'x'.repeat(2001), clientMessageId: randomUUID() },
    { message: createMessage, clientMessageId: 'not-a-uuid' },
    { message: createMessage, clientMessageId: randomUUID(), ownerId: account.id },
  ]) {
    await expectError(await request(`${path}/messages`, { method: 'POST', account, body }), 400, 'VALIDATION_ERROR');
  }
  assert.equal(providerCalls.length, before);
});

test('requests that exceed the HTTP body limit return 413', async (t) => {
  const account = await createAccount(t);
  const path = await createConversation(account);
  await expectError(await request(`${path}/messages`, {
    method: 'POST',
    account,
    body: { message: 'x'.repeat(150_000), clientMessageId: randomUUID() },
  }), 413, 'PAYLOAD_TOO_LARGE');
});

test('known out-of-scope questions return a refusal without provider or domain reads', async (t) => {
  const account = await createAccount(t);
  const path = await createConversation(account);
  const before = providerCalls.length;
  const appPool = app.get('PG_POOL');
  const query = appPool.query;
  const domainQueries = [];
  t.mock.method(appPool, 'query', function (...args) {
    const sql = typeof args[0] === 'string' ? args[0] : args[0].text;
    if (/\b(?:tasks|notes)\b/i.test(sql)) domainQueries.push(sql);
    return query.apply(this, args);
  });

  for (const message of ['hôm nay thời tiết thế nào', 'bạn có biết tôi không']) {
    const response = await request(`${path}/messages`, {
      method: 'POST',
      account,
      body: { message, clientMessageId: randomUUID() },
    });
    assert.equal(response.status, 200);
    const turn = await response.json();
    assert.equal(turn.kind, 'REFUSAL');
    assert.match(turn.reply, /phạm vi|chỉ hỗ trợ/i);
    assert.deepEqual(turn.sources, []);
    assert.equal(turn.action, undefined);
  }
  assert.equal(providerCalls.length, before);
  assert.deepEqual(domainQueries, []);
});

test('a task preview saves no task and explicit confirmation creates exactly one', async (t) => {
  const account = await createAccount(t);
  const other = await createAccount(t);
  const path = await createConversation(account);
  const message = { message: createMessage, clientMessageId: randomUUID() };
  const response = await request(`${path}/messages`, { method: 'POST', account, body: message });
  const turn = await response.json();
  assert.equal(response.status, 200, JSON.stringify(turn));
  assert.equal(turn.kind, 'ANSWER');
  assert.ok(turn.reply);
  assert.equal(turn.action.kind, 'CREATE_TASK');
  assert.equal(turn.action.status, 'PENDING');
  assert.equal(turn.action.before, null);
  assert.equal(turn.action.after.title, taskInput.title);
  assert.equal(turn.action.after.scheduledDate, taskInput.scheduledDate);
  assert.equal(turn.action.after.progress, 'TODO');
  assert.ok(Date.parse(turn.action.expiresAt) > Date.now());
  assert.equal(await taskCount(account), 0);

  const afterProposal = providerCalls.length;
  const replay = await request(`${path}/messages`, { method: 'POST', account, body: message });
  assert.equal(replay.status, 200);
  assert.deepEqual(await replay.json(), turn);
  assert.equal(providerCalls.length, afterProposal);
  await expectError(await request(`${path}/messages`, {
    method: 'POST',
    account,
    body: { ...message, message: 'Tạo công việc khác' },
  }), 409, 'CHAT_MESSAGE_CONFLICT');

  const history = await request(path, { account });
  assert.equal(history.status, 200);
  const conversation = await history.json();
  assert.deepEqual(conversation.action, turn.action);
  assert.deepEqual(conversation.messages.map(({ role, content }) => [role, content]), [
    ['user', message.message],
    ['assistant', turn.reply],
  ]);

  const confirm = `/chat/actions/${turn.action.id}/confirm`;
  await expectError(await request(confirm, { method: 'POST', body: {}, account: other }), 404, 'ACTION_NOT_FOUND');
  await expectError(await request(confirm, {
    method: 'POST',
    body: {},
    account,
    csrf: false,
  }), 403, 'CSRF_INVALID');
  await expectError(await request(confirm, {
    method: 'POST',
    body: { title: 'An edited proposal' },
    account,
  }), 400, 'VALIDATION_ERROR');
  assert.equal(await taskCount(account), 0);

  const confirmed = await request(confirm, { method: 'POST', body: {}, account });
  const executed = await confirmed.json();
  assert.equal(confirmed.status, 200, JSON.stringify(executed));
  assert.equal(executed.status, 'EXECUTED');
  assert.equal(executed.result.title, taskInput.title);
  assert.equal(executed.result.scheduledDate, taskInput.scheduledDate);
  assert.equal(await taskCount(account), 1);

  const repeated = await request(confirm, { method: 'POST', body: {}, account });
  assert.equal(repeated.status, 200);
  assert.deepEqual(await repeated.json(), executed);
  assert.equal(await taskCount(account), 1);
  assert.equal(providerCalls.length, afterProposal);
});

test('cancellation can be retried and prevents a task from being created', async (t) => {
  const account = await createAccount(t);
  const path = await createConversation(account);
  const sent = await request(`${path}/messages`, {
    method: 'POST',
    account,
    body: { message: createMessage, clientMessageId: randomUUID() },
  });
  const turn = await sent.json();
  assert.equal(sent.status, 200, JSON.stringify(turn));
  const action = `/chat/actions/${turn.action.id}`;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const cancelled = await request(`${action}/cancel`, { method: 'POST', account, body: {} });
    assert.equal(cancelled.status, 200);
    assert.deepEqual(await cancelled.json(), { status: 'CANCELLED' });
  }
  await expectError(await request(`${action}/confirm`, {
    method: 'POST',
    account,
    body: {},
  }), 409, 'ACTION_CANCELLED');
  assert.equal(await taskCount(account), 0);
});

test('multipart image attachment proposes a sanitized CREATE_NOTE card and confirms note creation', async (t) => {
  const account = await createAccount(t);
  const path = await createConversation(account);
  const form = new globalThis.FormData();
  form.set('message', 'Phân tích ảnh này và chuyển thành ghi chú');
  form.set('clientMessageId', randomUUID());
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
  form.append('files', new globalThis.Blob([png], { type: 'image/png' }), 'receipt.png');

  const response = await fetch(`${baseUrl}${path}/messages`, {
    method: 'POST',
    headers: { Cookie: account.cookie, 'X-CSRF-Token': account.csrfToken },
    body: form,
  });
  const turn = await response.json();
  assert.equal(response.status, 200, JSON.stringify(turn));
  assert.equal(turn.action?.kind, 'CREATE_NOTE');
  assert.equal(turn.action?.after?.title, 'Ghi chú từ ảnh');
  assert.ok(!String(turn.action?.after?.body ?? '').includes('<script>'));

  const notesBefore = await pool.query('SELECT COUNT(*)::int AS count FROM notes WHERE owner_id = $1', [account.id]);
  assert.equal(notesBefore.rows[0].count, 0);

  const confirm = await request(`/chat/actions/${turn.action.id}/confirm`, {
    method: 'POST',
    account,
    body: {},
  });
  const executed = await confirm.json();
  assert.equal(confirm.status, 200, JSON.stringify(executed));
  assert.equal(executed.status, 'EXECUTED');
  assert.equal(executed.result.title, 'Ghi chú từ ảnh');

  const notesAfter = await pool.query('SELECT COUNT(*)::int AS count FROM notes WHERE owner_id = $1', [account.id]);
  assert.equal(notesAfter.rows[0].count, 1);
});
