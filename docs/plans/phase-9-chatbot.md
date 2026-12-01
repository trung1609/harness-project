# Chatbot Gemini Implementation Plan

> **For agentic workers:** Use the executing-plans workflow task by task; independent frontend work may be delegated against the fixed API contract. Preserve the approved design and existing application behavior.

**Goal:** Add a Vietnamese app-scoped chatbot that answers owned tasks/notes and proposes single-task create/update actions requiring explicit confirmation.
**Architecture:** NestJS chat domain, Gemini provider adapter, server-controlled tools, Redis conversations, PostgreSQL transactional action records, Next.js chat panel.
**Tech Stack:** Existing TypeScript, Next.js, NestJS, pg, Redis, node:test; Google GenAI SDK.
**Spec:** `docs/specs/chatbot-design.md`, including the user's scope/refusal correction.
**Approval:** User explicitly approved implementation on 2026-12-01 after selecting Gemini, read/write with confirmation, and strict app scope.
**Baseline:** `29540aafce5805c2d7e2b048ba5e7fda539f2589`, initially clean main; isolated worktree `harness-chatbot`, branch `feat/gemini-chatbot`.

## Global Constraints

- Only owned active tasks/notes; backend owner comes from authenticated session.
- Out-of-scope questions politely refuse; no domain queries or proposals for refusal. Known weather/identity examples need no model call.
- Dates use Asia/Ho_Chi_Minh. Strict real-date and same-day time validation at chat boundary.
- Create/update only one task; writes require explicit actionId confirmation; text such as “yes” cannot execute.
- One pending action per conversation; immutable server payload; ten-minute expiry; seven-day action retention.
- Confirm task mutation and EXECUTED result in the same PostgreSQL transaction. Serialize action and target locks; reject stale snapshots; replay result on repeated confirmation.
- Redis: 24-hour conversation TTL, 20 history messages / 20,000 history chars, 10 messages per owner per minute, per-conversation in-flight lock. User input max 2,000 chars.
- Maximum four model rounds, eight tool calls, 25-second total deadline; bounded tool context and sources from real retrieved records only.
- Keep controller -> service -> repository/provider. No key in frontend, logs or committed config.
- Synthetic disposable DB/Redis only for integration tests. Provider-stub/network-simulation evidence is separate from live Gemini evidence.
- Preserve existing white/cobalt UI, dark mode, mobile and keyboard behavior.

## Review Focus

- Refusal keyword collision: notes/tasks mentioning weather or NestJS must remain usable when the intent is app data.
- Race between creating a replacement proposal and confirming the old proposal: conversation locking must make the order deterministic.
- Duplicate message retry after a lost response must replay the original turn without a second provider call or action.
- A target task edited or archived after preview must not be overwritten on confirm.
- Failed or compromised model routing must not expose tools, owner identifiers or executable write privileges.

## Task 1: Scope policy, types and provider boundary

Files: create `apps/be/src/chat/chat.types.ts`, `chat-scope.ts`, `gemini.adapter.ts`, `chat-validation.ts`; tests `apps/be/test/chat/scope.test.mjs`, `provider.test.mjs`.
Interfaces: ChatReply `{kind:'ANSWER'|'REFUSAL'|'CLARIFICATION',reply:string,sources:ChatSource[],action?:ChatActionView}`. Sources `{type:'task'|'note',id,title}`. Action view `{id,kind:'CREATE_TASK'|'UPDATE_TASK',status,before:object|null,after:object,expiresAt}`. Provider exposes structured scope decision and bounded function-calling response; no autonomous execution.
- [x] Write tests first for known refusal, valid retrieval with weather keyword, ambiguous followup, strict calendar validation, timeout/invalid provider output.
- [x] Run RED, then implement policy and provider adapter with injected provider/fetch seam.
- [x] Verify `npm run build --workspace apps/be`, `node --test apps/be/test/chat/scope.test.mjs apps/be/test/chat/provider.test.mjs`.

## Task 2: Conversation store, owned tools and atomic task actions

Files: create chat conversation/action/tool services and repositories; new migration following existing numeric order; minimally widen task/note repository query executor compatibility; tests `apps/be/test/chat/chat.integration.test.mjs`.
Interfaces: `ChatService.createConversation(ownerId)`, `getConversation(ownerId,id)`, `sendMessage(ownerId,id,{message,clientMessageId})`, `confirm(ownerId,actionId)`, `cancel(ownerId,actionId)`.
- [x] Write integration tests for owned retrieval, cross-owner refusal, no writes at proposal, cancel/expiry, duplicate/concurrent confirm, stale update and rollback.
- [x] Observe failing behavior before implementation; implement single-connection transactional reuse of domain services.
- [x] Implement bounded tools and history/idempotency/rate limits. Validate args and active owner on every tool call.
- [x] Verify against isolated PostgreSQL/Redis; no production environment files are loaded.

## Task 3: HTTP application integration and contract

Files: chat controller, `apps/be/src/app.ts`, config example, OpenAPI and backend package test script.
Contract: POST `/chat/conversations` -> 201 `{id}`; GET `/chat/conversations/:id` -> `{id,messages,action?}`. Message `{role:'user'|'assistant',content:string,kind?,sources?,action?,clientMessageId?}`. POST `/chat/conversations/:id/messages` body `{message,clientMessageId}` -> ChatReply. POST `/chat/actions/:id/confirm` and `/cancel` body `{}` -> `{status,result?}`. All prefixed `/api/v1`.
- [x] Write authenticated HTTP tests including missing auth/CSRF, cross-owner, invalid body, known refusal and create-confirm flow.
- [x] Implement guards and error mapping consistent with current errors.
- [x] Update OpenAPI with route schemas and response cases; verify contract and applicable regressions.

## Task 4: Independent frontend chat panel

Files: create only `apps/fe/src/features/chat/*`, `apps/fe/test/chat/*`; modify workspace page only to mount ChatPanel and refresh current data on writes. No shared backend or root-package edits.
Interfaces: exact Task 3 API contract. Export `<ChatPanel onTaskChanged={() => void} />` with internal launcher/panel state. Use current apiFetch and owned note source links; task sources link to workspace tasks.
- [x] Write tests first for API payload, request id reuse on retry, confirmation separate from messages, and callback refresh after success.
- [x] Implement accessible responsive panel, chat bubbles, scope introduction, source links, immutable before/after confirmation cards, cancel/expiry/error state and new conversation.
- [x] Verify frontend typecheck/lint/build and tests. Browser journey verifies refusal, preview no write, explicit confirmation and duplicate prevention using a controlled provider.

## Task 5: Verification, evidence, learning notes and delivery

- [x] Run root build/lint/typecheck/npm test; new chat suites, relevant task/note and FE regressions, harness context checks and diff check.
- [x] Run provider HTTP scenarios success/429/timeout/malformed output, record their scope separately from live Gemini.
- [x] Run a minimum 20-case scope eval with expected decisions and record actual results.
- [x] Request independent whole-change review with spec/plan/diff/evidence; resolve important findings with regression tests.
- [x] Update PROGRESS/state, runbook/env example and a short hands-on guide. Do not claim live Gemini/deploy verified without actual evidence.
- [x] Keep feature branch/worktree available; deliver verified changes to the user's app checkout without overwriting unrelated work. Do not push or publish.
