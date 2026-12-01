import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { URL } from 'node:url';
import * as icons from 'lucide-react';
import * as reactModule from 'react';
import { createElement } from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

async function loadModule(path, imports = {}) {
  const source = await readFile(new URL(`../../src/${path}`, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const mod = { exports: {} };
  const require = (name) => {
    assert.ok(name in imports, `Unexpected import ${name}`);
    return imports[name];
  };
  new Function('require', 'module', 'exports', outputText)(require, mod, mod.exports);
  return mod.exports;
}

const proposal = {
  id: 'action-1',
  kind: 'CREATE_TASK',
  status: 'PENDING',
  before: null,
  after: {
    title: 'Học NestJS',
    scheduledDate: '2026-12-02',
    startTime: '20:00',
    endTime: '21:00',
    progress: 'TODO',
  },
  expiresAt: '2099-01-01T00:00:00Z',
};
const proposedReply = {
  kind: 'ANSWER',
  reply: 'Kiểm tra công việc trước khi tạo.',
  sources: [],
  action: proposal,
};
const refusal = {
  kind: 'REFUSAL',
  reply: 'Mình hỗ trợ công việc và ghi chú trong ứng dụng.',
  sources: [],
};

function json(status, data) {
  return { status, ok: status >= 200 && status < 300, json: async () => data };
}

async function setup(handleRequest) {
  const common = await loadModule('lib/api/client.ts');
  const apiModule = await loadModule('features/chat/chat-api.ts', {
    '../../lib/api/client': common,
  });
  const api = apiModule.createChatApiClient({
    cookieSource: 'csrf_token=first%20value',
    fetchImpl(url, init) {
      return handleRequest(url, init);
    },
  });
  const { createChatSession } = await loadModule('features/chat/chat-session.ts', {
    '../../lib/api/client': common,
    './chat-api': apiModule,
  });
  let messageSequence = 0;
  const session = createChatSession(api, {
    newMessageId: () => `message-${++messageSequence}`,
  });
  return { api, session };
}

test('chat requests use authenticated routes, encoded IDs and distinct action payloads', async () => {
  const requests = [];
  const conversation = { id: 'chat/1', messages: [], action: proposal };
  const responses = [
    json(201, { id: 'chat/1' }),
    json(200, conversation),
    json(200, proposedReply),
    json(200, { status: 'EXECUTED', result: { id: 'new-task' } }),
    json(200, { status: 'CANCELLED' }),
  ];
  const { api } = await setup(async (url, init) => {
    requests.push([url, init.method, init.credentials, init.headers, init.body]);
    return responses.shift();
  });

  assert.deepEqual(await api.createConversation(), { id: 'chat/1' });
  assert.deepEqual(await api.getConversation('chat/1'), conversation);
  assert.deepEqual(
    await api.sendMessage('chat/1', { message: 'đồng ý', clientMessageId: 'msg-1' }),
    proposedReply,
  );
  assert.deepEqual(await api.confirmAction('action/1'), {
    status: 'EXECUTED', result: { id: 'new-task' },
  });
  assert.deepEqual(await api.cancelAction('action/2'), { status: 'CANCELLED' });

  const csrf = { 'X-CSRF-Token': 'first value' };
  const writeHeaders = { ...csrf, 'Content-Type': 'application/json' };
  assert.deepEqual(requests, [
    ['/api/v1/chat/conversations', 'POST', 'include', csrf, undefined],
    ['/api/v1/chat/conversations/chat%2F1', 'GET', 'include', {}, undefined],
    ['/api/v1/chat/conversations/chat%2F1/messages', 'POST', 'include', writeHeaders,
      JSON.stringify({ message: 'đồng ý', clientMessageId: 'msg-1' })],
    ['/api/v1/chat/actions/action%2F1/confirm', 'POST', 'include', writeHeaders, '{}'],
    ['/api/v1/chat/actions/action%2F2/cancel', 'POST', 'include', writeHeaders, '{}'],
  ]);
});

test('sending pushes the user message up immediately and retry reuses clientMessageId without duplicating it', async () => {
  const messages = [];
  let creations = 0;
  const { session } = await setup(async (url, init) => {
    if (url.endsWith('/conversations')) {
      creations += 1;
      return json(201, { id: 'chat-1' });
    }
    messages.push(JSON.parse(init.body));
    if (messages.length === 1) throw new Error('Lost connection');
    return json(200, proposedReply);
  });

  session.setDraft('  Tạo công việc học NestJS  ');
  await session.sendMessage();
  assert.equal(session.getSnapshot().draft, '');
  assert.deepEqual(session.getSnapshot().messages.map((m) => [m.role, m.content]), [
    ['user', 'Tạo công việc học NestJS'],
  ]);
  assert.equal(session.getSnapshot().error.kind, 'request');
  assert.equal(session.getSnapshot().canRetry, true);

  await session.retryMessage();
  assert.equal(creations, 1);
  assert.deepEqual(messages, [
    { message: 'Tạo công việc học NestJS', clientMessageId: 'message-1' },
    { message: 'Tạo công việc học NestJS', clientMessageId: 'message-1' },
  ]);
  assert.deepEqual(session.getSnapshot().messages.map((message) => message.role), ['user', 'assistant']);
  assert.equal(session.getSnapshot().draft, '');
  assert.equal(session.getSnapshot().canRetry, false);
});

test('typing agreement preserves a proposal and only a successful explicit confirmation refreshes tasks', async () => {
  const requests = [];
  let changes = 0;
  const onTaskChanged = () => { changes += 1; };
  let turns = 0;
  const { session } = await setup(async (url) => {
    requests.push(url);
    if (url.endsWith('/conversations')) return json(201, { id: 'chat-1' });
    if (url.endsWith('/messages')) return json(200, turns++ === 0 ? proposedReply : refusal);
    if (url.endsWith('/confirm')) return json(200, { status: 'EXECUTED', result: { id: 'new-task' } });
    assert.fail(`Unexpected request ${url}`);
  });

  session.setDraft('Tạo công việc học NestJS');
  await session.sendMessage();
  session.setDraft('đồng ý');
  await session.sendMessage();
  assert.deepEqual(requests, [
    '/api/v1/chat/conversations', '/api/v1/chat/conversations/chat-1/messages',
    '/api/v1/chat/conversations/chat-1/messages',
  ]);
  assert.equal(changes, 0);
  assert.deepEqual(session.getSnapshot().action, proposal);

  await Promise.all([
    session.resolveAction('confirm', proposal.id, onTaskChanged),
    session.resolveAction('confirm', proposal.id, onTaskChanged),
  ]);
  assert.deepEqual(requests.slice(3), ['/api/v1/chat/actions/action-1/confirm']);
  assert.equal(changes, 1);
  assert.equal(session.getSnapshot().action.status, 'EXECUTED');
});

test('new conversation ignores an old reply and prevents duplicate sends', async () => {
  let finishFirstReply;
  let onFirstRequest;
  const firstRequest = new Promise((resolve) => { onFirstRequest = resolve; });
  const firstReply = new Promise((resolve) => { finishFirstReply = resolve; });
  const messages = [];
  let creations = 0;
  const { session } = await setup(async (url, init) => {
    if (url.endsWith('/conversations')) return json(201, { id: `chat-${++creations}` });
    messages.push([url, JSON.parse(init.body)]);
    if (url.endsWith('/chat-1/messages')) {
      onFirstRequest();
      return firstReply;
    }
    return json(200, refusal);
  });

  session.setDraft('Công việc hôm nay');
  const olderSend = session.sendMessage();
  await firstRequest;
  await session.sendMessage();
  session.reset();
  session.setDraft('Bạn có biết tôi không?');
  await session.sendMessage();
  finishFirstReply(json(200, proposedReply));
  await olderSend;

  assert.deepEqual(messages, [
    ['/api/v1/chat/conversations/chat-1/messages',
      { message: 'Công việc hôm nay', clientMessageId: 'message-1' }],
    ['/api/v1/chat/conversations/chat-2/messages',
      { message: 'Bạn có biết tôi không?', clientMessageId: 'message-2' }],
  ]);
  assert.equal(session.getSnapshot().messages[1].content, refusal.reply);
  assert.equal(session.getSnapshot().action, null);
});

test('a stale proposal preserves the transcript, reports the conflict and never refreshes tasks', async () => {
  let changes = 0;
  const { session } = await setup(async (url) => {
    if (url.endsWith('/conversations')) return json(201, { id: 'chat-1' });
    if (url.endsWith('/messages')) return json(200, proposedReply);
    if (url.endsWith('/confirm')) return json(409, { code: 'ACTION_STALE' });
    assert.fail(`Unexpected request ${url}`);
  });

  session.setDraft('Tạo công việc học NestJS');
  await session.sendMessage();
  await session.resolveAction('confirm', proposal.id, () => { changes += 1; });
  assert.equal(session.getSnapshot().action.status, 'STALE');
  assert.equal(session.getSnapshot().messages.length, 2);
  assert.equal(changes, 0);
});

test('a revoked session clears conversation state and its pending action', async () => {
  const requests = [];
  const { session } = await setup(async (url) => {
    requests.push(url);
    if (url.endsWith('/conversations')) return json(201, { id: 'chat-1' });
    if (url.endsWith('/messages')) return json(200, proposedReply);
    return json(401, { code: 'UNAUTHORIZED' });
  });

  session.setDraft('Tạo công việc học NestJS');
  await session.sendMessage();
  await session.resolveAction('cancel', proposal.id);
  assert.deepEqual(requests.slice(-2), [
    '/api/v1/chat/actions/action-1/cancel', '/api/v1/auth/session-refreshes',
  ]);
  assert.equal(session.getSnapshot().messages.length, 0);
  assert.equal(session.getSnapshot().action, null);
  assert.equal(session.getSnapshot().error.kind, 'session');
});

test('an update preview shows changes measured in seconds and specifies recurring occurrence scope', async () => {
  const workspaceHelpers = await loadModule('features/tasks/workspace-helpers.ts');
  const uiTokens = await loadModule('features/workspace/ui-tokens.ts');
  const { ChatActionCard } = await loadModule('features/chat/ChatActionCard.tsx', {
    'lucide-react': icons,
    'next/link': { __esModule: true, default: ({ href, children }) => createElement('a', { href }, children) },
    'react/jsx-runtime': jsxRuntime,
    '../tasks/workspace-helpers': workspaceHelpers,
    '../workspace/ui-tokens': uiTokens,
  });
  const before = { ...proposal.after, startTime: '20:00:10', seriesId: 'series-1' };
  const markup = renderToStaticMarkup(createElement(ChatActionCard, {
    action: { ...proposal, kind: 'UPDATE_TASK', before, after: { ...before, startTime: '20:00:50' } },
    busy: false,
    confirmationUncertain: false,
  }));
  assert.match(markup, /20:00:10<\/td><td[^>]*>20:00:50<\/td>/u);
  assert.match(markup, /Chỉ sửa lần xuất hiện này trong chuỗi lặp/u);
  assert.match(markup, /Chờ xác nhận/u);
  assert.doesNotMatch(markup, /Học NestJS/u);
});

test('disabled chat moves submitted message up, reports its state and allows retry', async () => {
  const { session } = await setup(async () => json(503, { code: 'CHAT_DISABLED' }));
  session.setDraft('Công việc hôm nay');
  await session.sendMessage();
  assert.equal(session.getSnapshot().error.message, 'Trợ lý chưa được bật trong ứng dụng.');
  assert.equal(session.getSnapshot().draft, '');
  assert.deepEqual(session.getSnapshot().messages.map((m) => [m.role, m.content]), [
    ['user', 'Công việc hôm nay'],
  ]);
  assert.equal(session.getSnapshot().canRetry, true);
});

test('ChatPanel renders a fixed bottom-right floating chat bubble instead of an inline slide-over', async () => {
  const common = await loadModule('lib/api/client.ts');
  const apiModule = await loadModule('features/chat/chat-api.ts', { '../../lib/api/client': common });
  const sessionModule = await loadModule('features/chat/chat-session.ts', {
    '../../lib/api/client': common,
    './chat-api': apiModule,
  });
  const workspaceHelpers = await loadModule('features/tasks/workspace-helpers.ts');
  const uiTokens = await loadModule('features/workspace/ui-tokens.ts');
  const actionCardModule = await loadModule('features/chat/ChatActionCard.tsx', {
    'lucide-react': icons,
    'next/link': { default: () => null },
    'react/jsx-runtime': jsxRuntime,
    '../tasks/workspace-helpers': workspaceHelpers,
    '../workspace/ui-tokens': uiTokens,
  });
  const voiceModule = await loadModule('features/chat/VoiceCaptureButton.tsx', {
    'lucide-react': icons,
    react: reactModule,
    'react/jsx-runtime': jsxRuntime,
  });
  const { ChatPanel } = await loadModule('features/chat/ChatPanel.tsx', {
    'lucide-react': icons,
    'next/link': { default: () => null },
    react: reactModule,
    'react/jsx-runtime': jsxRuntime,
    './ChatActionCard': actionCardModule,
    './VoiceCaptureButton': voiceModule,
    './chat-api': apiModule,
    './chat-session': sessionModule,
  });
  const markup = renderToStaticMarkup(createElement(ChatPanel, { onTaskChanged: () => {} }));
  assert.match(markup, /class="[^"]*fixed[^"]*rounded-full[^"]*"/u);
  assert.match(markup, /aria-label="Trợ lý"/u);
  assert.doesNotMatch(markup, /<dialog/u);
});

test('clampDragOffset keeps dragged chat bubble and widget inside the viewport', async () => {
  const common = await loadModule('lib/api/client.ts');
  const apiModule = await loadModule('features/chat/chat-api.ts', { '../../lib/api/client': common });
  const sessionModule = await loadModule('features/chat/chat-session.ts', {
    '../../lib/api/client': common,
    './chat-api': apiModule,
  });
  const workspaceHelpers = await loadModule('features/tasks/workspace-helpers.ts');
  const uiTokens = await loadModule('features/workspace/ui-tokens.ts');
  const actionCardModule = await loadModule('features/chat/ChatActionCard.tsx', {
    'lucide-react': icons,
    'next/link': { default: () => null },
    'react/jsx-runtime': jsxRuntime,
    '../tasks/workspace-helpers': workspaceHelpers,
    '../workspace/ui-tokens': uiTokens,
  });
  const voiceModule = await loadModule('features/chat/VoiceCaptureButton.tsx', {
    'lucide-react': icons,
    react: reactModule,
    'react/jsx-runtime': jsxRuntime,
  });
  const { clampDragOffset, ChatPanel } = await loadModule('features/chat/ChatPanel.tsx', {
    'lucide-react': icons,
    'next/link': { default: () => null },
    react: reactModule,
    'react/jsx-runtime': jsxRuntime,
    './ChatActionCard': actionCardModule,
    './VoiceCaptureButton': voiceModule,
    './chat-api': apiModule,
    './chat-session': sessionModule,
  });

  const baseRect = { left: 1200, right: 1252, top: 720, bottom: 772 };
  const viewport = { width: 1280, height: 800 };
  assert.deepEqual(clampDragOffset({ x: -300, y: -200 }, baseRect, viewport), { x: -300, y: -200 });
  assert.deepEqual(clampDragOffset({ x: -2000, y: -2000 }, baseRect, viewport), { x: -1192, y: -712 });
  assert.deepEqual(clampDragOffset({ x: 500, y: 500 }, baseRect, viewport), { x: 20, y: 20 });

  const markup = renderToStaticMarkup(createElement(ChatPanel, { onTaskChanged: () => {} }));
  assert.match(markup, /cursor-grab/u);
  assert.match(markup, /touch-none/u);
});

test('sendMessage with files uses FormData and CREATE_NOTE triggers onNoteChanged & preview card', async () => {
  const requests = [];
  let noteChanges = 0;
  let taskChanges = 0;
  const noteProposal = {
    id: 'action-note-1',
    kind: 'CREATE_NOTE',
    status: 'PENDING',
    before: null,
    after: {
      title: 'Tóm tắt ảnh hóa đơn',
      body: '<p>Tổng tiền: 250.000đ</p><p>Ngày: 01/12/2026</p>',
      startsAt: '2026-12-01T00:00:00.000Z',
    },
    expiresAt: '2099-01-01T00:00:00Z',
  };
  const { api, session } = await setup(async (url, init) => {
    requests.push([url, init.headers, init.body]);
    if (url.endsWith('/conversations')) return json(201, { id: 'chat-1' });
    if (url.endsWith('/messages')) {
      return json(200, { kind: 'ANSWER', reply: 'Đã phân tích ảnh.', sources: [], action: noteProposal });
    }
    if (url.endsWith('/confirm')) {
      return json(200, { status: 'EXECUTED', result: { id: 'note-123', title: 'Tóm tắt ảnh hóa đơn' } });
    }
    assert.fail(`Unexpected ${url}`);
  });

  const file = new globalThis.File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'invoice.png', { type: 'image/png' });
  await api.sendMessage('chat-1', { message: 'Lưu ghi chú', clientMessageId: 'msg-f1', files: [file] });
  assert.equal(requests[0][1]['Content-Type'], undefined);
  assert.ok(requests[0][2] instanceof globalThis.FormData);
  assert.equal(requests[0][2].getAll('files').length, 1);

  session.addFiles([file]);
  session.setDraft('Phân tích hóa đơn');
  await session.sendMessage();
  assert.equal(session.getSnapshot().draftFiles.length, 0);
  assert.equal(session.getSnapshot().messages[0].attachments?.[0]?.name, 'invoice.png');

  await session.resolveAction('confirm', noteProposal.id, () => { taskChanges += 1; }, () => { noteChanges += 1; });
  assert.equal(taskChanges, 0);
  assert.equal(noteChanges, 1);
  assert.equal(session.getSnapshot().executedNoteId, 'note-123');

  const workspaceHelpers = await loadModule('features/tasks/workspace-helpers.ts');
  const uiTokens = await loadModule('features/workspace/ui-tokens.ts');
  const { ChatActionCard } = await loadModule('features/chat/ChatActionCard.tsx', {
    'lucide-react': icons,
    'next/link': { __esModule: true, default: ({ href, children }) => createElement('a', { href }, children) },
    'react/jsx-runtime': jsxRuntime,
    '../tasks/workspace-helpers': workspaceHelpers,
    '../workspace/ui-tokens': uiTokens,
  });
  const markup = renderToStaticMarkup(createElement(ChatActionCard, {
    action: { ...noteProposal, status: 'EXECUTED' },
    executedNoteId: 'note-123',
    busy: false,
    confirmationUncertain: false,
    onDecision: () => {},
  }));
  assert.match(markup, /Đề xuất tạo ghi chú/u);
  assert.match(markup, /Tóm tắt ảnh hóa đơn/u);
  assert.match(markup, /Tổng tiền: 250\.000đ/u);
  assert.match(markup, /href="\/notes\/note-123"/u);
});

test('chat session persists across widget close/reload until reset and clears on 404', async () => {
  const store = new Map();
  const storage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, v); },
    removeItem: (k) => { store.delete(k); },
  };
  const common = await loadModule('lib/api/client.ts');
  const apiModule = await loadModule('features/chat/chat-api.ts', { '../../lib/api/client': common });
  const { createChatSession } = await loadModule('features/chat/chat-session.ts', {
    '../../lib/api/client': common,
    './chat-api': apiModule,
  });

  let seq = 0;
  let serverStatus = 200;
  const api = apiModule.createChatApiClient({
    cookieSource: 'csrf_token=tok',
    fetchImpl: async (url, init) => {
      if (url.endsWith('/conversations') && init?.method === 'POST') {
        return json(201, { id: 'chat-persisted-1' });
      }
      if (url.endsWith('/messages')) {
        return json(200, proposedReply);
      }
      if (url.endsWith('/chat-persisted-1')) {
        if (serverStatus === 404) return json(404, { code: 'CHAT_NOT_FOUND' });
        return json(200, {
          id: 'chat-persisted-1',
          messages: [
            { role: 'user', content: 'Hôm nay tôi cần làm gì?' },
            { role: 'assistant', content: 'Kiểm tra công việc trước khi tạo.', kind: 'ANSWER', sources: [] },
          ],
          action: proposal,
        });
      }
      return json(500, {});
    },
  });

  const firstSession = createChatSession(api, { newMessageId: () => `m-${++seq}`, storage });
  firstSession.setDraft('Hôm nay tôi cần làm gì?');
  await firstSession.sendMessage();
  firstSession.setDraft('Nháp đang gõ dở');
  assert.equal(firstSession.getSnapshot().conversationId, 'chat-persisted-1');

  // Simulate closing/reopening page: brand new session instance restores from storage + backend
  const secondSession = createChatSession(api, { newMessageId: () => `m-${++seq}`, storage });
  await secondSession.restore();
  assert.equal(secondSession.getSnapshot().conversationId, 'chat-persisted-1');
  assert.equal(secondSession.getSnapshot().messages.length, 2);
  assert.equal(secondSession.getSnapshot().draft, 'Nháp đang gõ dở');
  assert.deepEqual(secondSession.getSnapshot().action, proposal);

  // Explicit "Cuộc trò chuyện mới" clears persisted state
  secondSession.reset();
  const thirdSession = createChatSession(api, { newMessageId: () => `m-${++seq}`, storage });
  await thirdSession.restore();
  assert.equal(thirdSession.getSnapshot().conversationId, null);
  assert.equal(thirdSession.getSnapshot().messages.length, 0);
  assert.equal(thirdSession.getSnapshot().draft, '');

  // Simulate expired conversation on backend (404): clears stale session cleanly
  thirdSession.setDraft('Câu hỏi cũ');
  await thirdSession.sendMessage();
  serverStatus = 404;
  const fourthSession = createChatSession(api, { newMessageId: () => `m-${++seq}`, storage });
  await fourthSession.restore();
  assert.equal(fourthSession.getSnapshot().conversationId, null);
  assert.equal(fourthSession.getSnapshot().messages.length, 0);

  const panelSource = await readFile(new URL('../../src/features/chat/ChatPanel.tsx', import.meta.url), 'utf8');
  assert.ok(panelSource.includes('session.restore()'));
  assert.ok(panelSource.includes('QUICK_PROMPTS'));
  assert.ok(panelSource.includes('calc(100vw-2rem)'));
  assert.doesNotMatch(panelSource, /\bbg-white\b/u);

  const notePageSource = await readFile(new URL('../../src/app/notes/[noteId]/page.tsx', import.meta.url), 'utf8');
  assert.ok(notePageSource.includes('ChatPanel'));
});

test('settled action stays attached to its originating turn and newer messages appear below it', async () => {
  let turns = 0;
  const { session } = await setup(async (url) => {
    if (url.endsWith('/conversations')) return json(201, { id: 'chat-order-1' });
    if (url.endsWith('/messages')) {
      turns += 1;
      return json(
        200,
        turns === 1
          ? proposedReply
          : { kind: 'ANSWER', reply: 'Đây là tổng kết tuần mới.', sources: [] },
      );
    }
    if (url.endsWith('/confirm')) return json(200, { status: 'EXECUTED', result: { id: 'task-1' } });
    assert.fail(`Unexpected request ${url}`);
  });

  session.setDraft('Lập lịch hôm nay');
  await session.sendMessage();
  assert.equal(session.getSnapshot().messages[1].action?.id, proposal.id);

  await session.resolveAction('confirm', proposal.id, () => {});
  assert.equal(session.getSnapshot().messages[1].action?.status, 'EXECUTED');

  session.setDraft('Tổng kết tuần');
  await session.sendMessage();
  const snap = session.getSnapshot();
  assert.equal(snap.messages.length, 4);
  assert.equal(snap.messages[1].action?.status, 'EXECUTED');
  assert.equal(snap.messages[3].content, 'Đây là tổng kết tuần mới.');
  assert.equal(snap.action, null);
});
