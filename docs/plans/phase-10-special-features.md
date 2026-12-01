# Phase 10 — Special Features Enhancement Plan

- **Approved baseline:** User approved the 5-track Phase 10 plan (`P10-1` through `P10-5`) on 2026-12-01.
- **Execution order:** `P10-4` → `P10-5` → `P10-1` → `P10-3` → `P10-2`, implementing and verifying one track at a time.
- **Architectural invariants:**
  - Strict `ownerId` ownership checks on every query/mutation; public share routes expose only sanitized note HTML + title/tags/updatedAt when token is active and unrevoked.
  - Business dates computed in `Asia/Ho_Chi_Minh`.
  - AI writes remain human-in-the-loop via `chat_actions` confirmation transactions (`FOR UPDATE`).
  - `P10-4` continuous ambient audio (White Noise & Light Rain) uses pure browser Web Audio API synthesis (zero external audio files).
  - `P10-2` uses zero-extension PostgreSQL `DOUBLE PRECISION[]` embeddings with RRF hybrid search (exact keyword + cosine similarity) so all PostgreSQL environments work without requiring `pgvector`.

## Track Summary

1. **P10-4 — Habit Streak Heatmap & Deep Focus Station (Web Audio White-Noise / Light Rain)**
   - Migration `014_focus_preferences_and_habits.sql` (`user_focus_preferences`).
   - Backend: `GET /api/v1/insights/habits`, `GET/PUT /api/v1/accounts/me/focus-preferences`.
   - Frontend: `ambient-audio.ts` (`AmbientAudioEngine`), `DeepFocusStation.tsx`, `HabitHeatmapCard.tsx`, shared engine between `FocusTimerWidget.tsx` and `DeepFocusStation.tsx`.
2. **P10-5 — Public Read-Only Note Sharing (`/p/[token]`)**
   - Migration `015_public_note_shares.sql` (`note_public_shares` storing `token_hash`).
   - Backend: `PublicSharesService`, `PublicSharesController` (`/api/v1/notes/:noteId/share` CRUD + `/api/v1/public/notes/:token` with HTML sanitization and Redis IP rate limiting).
   - Frontend: Share popover in `/notes/[noteId]` and clean read-only `/p/[token]` viewer.
3. **P10-1 — AI Auto-Timeblocking & Batch Schedule Plan**
   - Migration `016_chat_batch_plan_actions.sql` (`APPLY_SCHEDULE_PLAN` kind on `chat_actions`).
   - Backend: `free-slots.ts` (`GET /api/v1/timetable/free-slots`), `get_free_slots` & `propose_schedule_plan` chat tools, atomic multi-task `FOR UPDATE` confirmation in `ChatActionsService`, `POST /api/v1/chat/plan-preview`.
   - Frontend: Ghost proposals overlay in `TimeBlockingGrid.tsx` + batch diff card in `ChatActionCard.tsx`.
4. **P10-3 — Voice-to-Task/Note & `Ctrl+K` Natural-Language Quick-Add**
   - Backend: Extend `chat-attachments.ts` to validate audio magic bytes (`audio/webm`, `audio/mp4`, `audio/ogg`, `audio/wav`, <= 3 MB total) and `GeminiAdapter` audio routing.
   - Frontend: `VoiceCaptureButton.tsx` (`MediaRecorder` -> `ChatPanel`), `natural-language-parser.ts` + instant preview/create in `CommandPalette.tsx`.
5. **P10-2 — Hybrid Semantic Search, Knowledge Graph & AI Weekly Review**
   - Migration `017_note_embeddings_and_search.sql` (`note_embeddings`).
   - Backend: `EmbeddingsService`, `KnowledgeGraphService`, `GET /api/v1/notes/semantic-search`, `POST /api/v1/notes/reindex-embeddings`, `GET /api/v1/notes/:noteId/related`, `GET /api/v1/knowledge-graph`, `get_weekly_review_context` tool.
   - Frontend: `KnowledgeGraphView.tsx`, related note/task suggestions in `/notes/[noteId]`, AI Weekly Review trigger in `InsightsTab.tsx`.
