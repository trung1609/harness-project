import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout, clearTimeout } from 'node:timers';
const { AbortController, AbortSignal } = globalThis;
import { GeminiAdapter } from '../../dist/chat/gemini.adapter.js';

function clientReturning(value) {
  return { models: { generateContent: async () => value } };
}
const response = (text, finishReason='STOP') => ({ candidates:[{finishReason,content:{role:'model',parts:[{text}]}}] });
test('invalid scope decisions fail closed instead of enabling tools', async () => {
  const adapter = new GeminiAdapter({model:'test',client:clientReturning(response('{"decision":"ALLOW_ALL"}'))});
  await assert.rejects(adapter.route('hello',[],AbortSignal.timeout(1000)), /Gemini/u);
});
test('blocked or truncated model output cannot become an action', async () => {
  const adapter = new GeminiAdapter({model:'test',client:clientReturning(response('partial','MAX_TOKENS'))});
  await assert.rejects(adapter.next([],[],AbortSignal.timeout(1000)), /Gemini/u);
});
test('a hanging provider obeys the shared request deadline', async () => {
  const adapter = new GeminiAdapter({model:'test',client:{models:{generateContent:()=>new Promise(()=>{})}}});
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(),30);
  try { await assert.rejects(adapter.route('x',[],controller.signal), /Gemini/u); }
  finally { clearTimeout(timer); }
});
test('review only accepts an explicit boolean true', async () => {
  const adapter = new GeminiAdapter({model:'test',client:clientReturning(response('{"allowed":"true"}'))});
  assert.equal(await adapter.review('tasks','answer','facts',AbortSignal.timeout(1000)),false);
});
