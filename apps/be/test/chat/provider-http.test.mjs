import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { GoogleGenAI } from '@google/genai';
import { GeminiAdapter } from '../../dist/chat/gemini.adapter.js';

const { AbortController, AbortSignal } = globalThis;
const model = 'gemini-loopback-test';
const apiKey = 'synthetic-local-test-key';
const question = 'Tìm ghi chú họp tuần';
const unavailable = { code: 'CHAT_PROVIDER_UNAVAILABLE' };

function candidate(parts) {
  return {
    candidates: [{ content: { role: 'model', parts }, finishReason: 'STOP' }],
  };
}

async function simulator(t, respond) {
  const seen = [];
  let receiveFirst;
  const firstRequest = new Promise((resolve) => {
    receiveFirst = resolve;
  });
  const server = createServer(async (request, response) => {
    try {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const entry = {
        method: request.method,
        url: request.url,
        key: request.headers['x-goog-api-key'],
        body: JSON.parse(Buffer.concat(chunks).toString('utf8')),
      };
      seen.push(entry);
      receiveFirst(entry);
      respond(response, seen.length);
    } catch {
      response.writeHead(400).end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    const stopped = new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
    server.closeAllConnections();
    await stopped;
  });
  const client = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: { baseUrl: `http://127.0.0.1:${server.address().port}` },
  });
  return { seen, firstRequest, adapter: new GeminiAdapter({ model, client }) };
}

function sendJson(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(body));
}

test('the real Gemini SDK serializes routing, tool and review calls over HTTP', async (t) => {
  const decision = { decision: 'ALLOW', mode: 'READ', request: question, hasOutside: false };
  const call = { name: 'search_notes', args: { query: 'họp tuần' } };
  const replies = [
    candidate([{ text: JSON.stringify(decision) }]),
    candidate([{ functionCall: call }]),
    candidate([{ text: '{"allowed":true}' }]),
  ];
  const { adapter, seen } = await simulator(t, (response, index) => {
    sendJson(response, 200, replies[index - 1]);
  });

  const signal = AbortSignal.timeout(3_000);
  assert.deepEqual(await adapter.route(question, [], signal), decision);
  const contents = [{ role: 'user', parts: [{ text: question }] }];
  const tools = [{
    name: 'search_notes',
    description: 'Search the user’s notes',
    parametersJsonSchema: {
      type: 'object',
      properties: { query: { type: 'string' } },
      required: ['query'],
    },
  }];
  const turn = await adapter.next(contents, tools, signal);
  assert.deepEqual(turn.calls, [call]);
  assert.equal(turn.text, '');

  const answer = 'Có một ghi chú họp tuần.';
  const facts = 'One noted title matches.';
  assert.equal(await adapter.review(question, answer, facts, signal), true);

  assert.equal(seen.length, 3);
  for (const request of seen) {
    assert.equal(request.method, 'POST');
    assert.equal(request.key, apiKey);
    assert.equal(request.url, `/v1beta/models/${model}:generateContent`);
    assert.ok(request.body.systemInstruction.parts[0].text);
  }
  const [routing, toolUse, review] = seen.map(({ body }) => body);
  assert.deepEqual(JSON.parse(routing.contents[0].parts[0].text), {
    history: [],
    message: question,
  });
  assert.equal(routing.generationConfig.responseMimeType, 'application/json');
  assert.deepEqual(routing.generationConfig.responseJsonSchema.properties.decision.enum, [
    'ALLOW',
    'REFUSE',
    'CLARIFY',
  ]);
  assert.ok(routing.generationConfig.responseJsonSchema.required.includes('mode'));
  assert.deepEqual(routing.generationConfig.responseJsonSchema.properties.mode.enum, [
    'READ',
    'WRITE',
    'HELP',
  ]);
  assert.equal(routing.tools, undefined);
  assert.deepEqual(toolUse.contents, contents);
  assert.deepEqual(toolUse.tools, [{ functionDeclarations: tools }]);
  assert.deepEqual(JSON.parse(review.contents[0].parts[0].text), { request: question, answer, facts });
  assert.equal(review.generationConfig.responseMimeType, 'application/json');
  assert.equal(review.tools, undefined);
});

test('a Gemini HTTP 429 becomes a chat service error without the upstream message', async (t) => {
  const rawMessage = 'Synthetic provider quota detail';
  const { adapter, seen } = await simulator(t, (response) => {
    sendJson(response, 429, {
      error: { code: 429, message: rawMessage, status: 'RESOURCE_EXHAUSTED' },
    });
  });

  await assert.rejects(adapter.route(question, [], AbortSignal.timeout(3_000)), (error) => {
    assert.equal(error.code, unavailable.code);
    assert.equal(error.getStatus(), 503);
    assert.equal(error.message.includes(rawMessage), false);
    return true;
  });
  assert.equal(seen.length, 1);
});

test('malformed HTTP JSON becomes a chat service error', async (t) => {
  const { adapter, seen } = await simulator(t, (response) => {
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end('{"candidates":');
  });

  await assert.rejects(adapter.route(question, [], AbortSignal.timeout(3_000)), unavailable);
  assert.equal(seen.length, 1);
});

test('malformed routing JSON inside a successful Gemini response fails closed', async (t) => {
  const { adapter, seen } = await simulator(t, (response) => {
    sendJson(response, 200, candidate([{ text: '{"decision":' }]));
  });

  await assert.rejects(adapter.route(question, [], AbortSignal.timeout(3_000)), unavailable);
  assert.equal(seen.length, 1);
});

test('the deadline rejects a Gemini request whose HTTP response stalls', { timeout: 5_000 }, async (t) => {
  const { adapter, firstRequest, seen } = await simulator(t, () => {});
  const controller = new AbortController();
  t.after(() => controller.abort());
  const result = assert.rejects(adapter.route(question, [], controller.signal), unavailable);

  await firstRequest;
  await delay(25);
  controller.abort();

  await result;
  assert.equal(seen.length, 1);
});
