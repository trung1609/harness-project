# Phase 8 — UI/UX & Feature Enhancement Plan

- **Baseline commit:** `789361e` (clean working tree)
- **Initiated by:** User request on 2026-11-30 to plan and sequentially implement the proposed UI/UX improvements and feature enhancements while maintaining a clean white-and-cobalt-blue design, responsive layout, and existing security/API guarantees.
- **Verification baseline:** Each task follows `PLAN → IMPLEMENT → VERIFY → EVALUATE`, adds unit/integration tests where applicable, keeps `docs/specs/openapi.json` aligned, and verifies `npm run build`, `npm run lint`, `npm run typecheck`, `npm test`, and relevant workspace tests.

---

## Task Sequence

### EN-01 — UI/UX Overhaul, Today Focus, Time-blocking Grid, Detail Drawer, Command Palette, Mobile Nav & Note Backlinks
- **Objective:** Upgrade the workspace and note editor UX to a responsive, modern white-and-cobalt interface with Dark Mode support, Today Focus landing view, hourly Time-blocking Grid, slide-over Task detail drawer, `Ctrl+K` Command Palette, keyboard shortcuts, skeleton loading states, and Note Focus Mode / Outline / Backlinks.
- **Allowed scope:** `apps/be/src/notes/`, `apps/be/src/tasks/`, `apps/be/test/notes/`, `apps/fe/src/`, `apps/fe/test/`, `docs/specs/openapi.json`, `docs/plans/phase-8-enhancements.md`.
- **Expected changes:**
  - Backend: `GET /api/v1/notes/:noteId/tasks` endpoint returning owned tasks linked to a note (for Note Backlinks).
  - Frontend:
    - Workspace navigation shell with desktop tabs, mobile bottom navigation bar, and persistent Light/Dark mode toggle (`localStorage`).
    - Default **Hôm nay (Today Focus)** tab with daily progress bar, current/upcoming tasks (Vietnam time), overdue queue, and recent notes.
    - **Lưới giờ (Time-blocking Grid, 06:00–23:00)** toggle in Timetable alongside Day Columns, with real-time Vietnam indicator line, parallel columns for overlapping slots, and click-empty-slot quick creation.
    - **Slide-over Detail Drawer** for viewing/editing tasks and linked notes without page transitions.
    - **Command Palette (`Ctrl+K` / `Cmd+K`)** and single-key shortcuts (`T`, `N`, `←`/`→`).
    - **Skeleton loaders** and actionable **Empty States**.
    - **Note Editor (`/notes/[noteId]`)**: Focus Mode toggle, auto-generated Heading Outline, word count / reading time, and linked Task Backlinks.
- **Verification:** `npm run build`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:personal-data --workspace apps/be`, `npm run test:personal-data --workspace apps/fe`, `npm run test:e2e --workspace apps/fe`.

### EN-02 — Tags, Pinned Notes, Note Templates & Server-side Search/Filtering
- **Objective:** Let users organize tasks and notes with color-coded tags, pin important notes to the top, create notes from built-in templates, and search/filter server-side across tasks and notes.
- **Allowed scope:** `apps/be/src/db/migrations/`, `apps/be/src/tags/`, `apps/be/src/tasks/`, `apps/be/src/notes/`, `apps/be/src/app.ts`, `apps/be/test/`, `apps/fe/src/`, `apps/fe/test/`, `docs/specs/openapi.json`, `docs/plans/phase-8-enhancements.md`.
- **Expected changes:**
  - Migration `004_tags_pins_templates.sql`: `tags`, `task_tags`, `note_tags` (with `owner_id` composite foreign keys), `notes.is_pinned`, `notes.pinned_at`.
  - Backend: `/api/v1/tags` CRUD, tag attachment on tasks/notes, `POST /api/v1/notes/:noteId/pin` (or `PATCH` pin), and server-side query params (`q`, `tagId`, `progress`, `dateFrom`, `dateTo`) on `GET /api/v1/tasks` and `GET /api/v1/notes`.
  - Frontend: Tag manager & color pills, pin toggle on notes, template picker (*Kế hoạch ngày*, *Ghi chú cuộc họp*, *Tổng kết tuần*) in `/notes/new` and workspace, and unified search/filter bar.
- **Verification:** `npm run db:migrate --workspace apps/be`, `api:personal-data`, `web:personal-data`, `build`, `lint`, `typecheck`.

### EN-03 — Task Subtasks (Checklists), Task Trash/Archive (30-day Restore) & Note Revision History
- **Objective:** Add checklists inside tasks, soft-delete tasks to the 30-day Archive/Trash, and store recent note revisions with one-click restore.
- **Allowed scope:** `apps/be/src/db/migrations/`, `apps/be/src/tasks/`, `apps/be/src/notes/`, `apps/be/src/scheduling/`, `apps/be/test/`, `apps/fe/src/`, `apps/fe/test/`, `docs/specs/openapi.json`, `docs/plans/phase-8-enhancements.md`.
- **Expected changes:**
  - Migration `005_subtasks_task_trash_note_revisions.sql`: `task_subtasks`, `tasks.deleted_at`, `note_revisions`.
  - Backend: `/api/v1/tasks/:taskId/subtasks` CRUD; soft-delete `DELETE /api/v1/tasks/:taskId` (excluding deleted tasks from active queries and timetable, preserving AC-11 link removal semantics on permanent/delete), `GET /api/v1/tasks/archived`, `POST /api/v1/tasks/:taskId/restore`, `DELETE /api/v1/tasks/:taskId/permanent`; `GET /api/v1/notes/:noteId/revisions` & `POST /api/v1/notes/:noteId/revisions/:revisionId/restore` (keeping up to 10 revisions per note).
  - Frontend: Checklist UI in Task Detail Drawer & Task cards with progress bar; unified Archive/Trash tab for both Notes and Tasks; Revision History drawer in `/notes/[noteId]`.
- **Verification:** `npm run db:migrate --workspace apps/be`, `api:personal-data`, `api:scheduling`, `web:personal-data`, `build`, `lint`, `typecheck`.

### EN-04 — Flexible Recurrence Rules (Daily, Weekdays, Multi-month Weekly & Monthly)
- **Objective:** Expand task series scheduling beyond single-month weekly recurrence to support Daily, Weekdays (Mon–Fri), Weekly (with custom end date or count), and Monthly rules while preserving existing single-month weekly series behavior.
- **Allowed scope:** `apps/be/src/db/migrations/`, `apps/be/src/scheduling/`, `apps/be/src/tasks/`, `apps/be/test/scheduling/`, `apps/fe/src/`, `apps/fe/test/`, `docs/specs/openapi.json`, `docs/plans/phase-8-enhancements.md`.
- **Expected changes:**
  - Migration `006_flexible_recurrence.sql`: `task_series.recurrence_type`, `task_series.until_date`, `task_series.occurrence_count`.
  - Backend: Extend `POST /api/v1/task-series` and `SchedulingService` to generate `DAILY`, `WEEKDAYS`, `WEEKLY`, and `MONTHLY` series (capped safely at max 90 occurrences), defaulting to existing monthly-bounded weekly behavior when optional fields are omitted.
  - Frontend: Recurrence selector in task creation modal with clear Vietnamese rule descriptions and preview count.
- **Verification:** `npm run db:migrate --workspace apps/be`, `api:scheduling`, `web:personal-data`, `build`, `lint`, `typecheck`.

### EN-05 — Focus Timer (Pomodoro), Personal Insights & Data Export (`.md`, `.json`, `.ics`)
- **Objective:** Provide an integrated Pomodoro focus timer linked to tasks, a personal productivity insights view, and self-service Markdown/JSON/iCalendar exports.
- **Allowed scope:** `apps/be/src/db/migrations/`, `apps/be/src/insights/`, `apps/be/src/exports/`, `apps/be/src/tasks/`, `apps/be/src/app.ts`, `apps/be/test/`, `apps/fe/src/`, `apps/fe/test/`, `docs/specs/openapi.json`, `docs/plans/phase-8-enhancements.md`.
- **Expected changes:**
  - Migration `007_focus_sessions.sql`: `task_focus_sessions`.
  - Backend: `POST /api/v1/tasks/:taskId/focus-sessions`, `GET /api/v1/insights`, `GET /api/v1/exports/notes`, and `GET /api/v1/exports/calendar.ics`.
  - Frontend: Floating/docked Focus Timer widget (25/5 min presets + custom, auto-transition `TODO` → `IN_PROGRESS`), **Thống kê (Insights)** tab with crisp SVG charts, and Export buttons (Markdown/JSON notes + `.ics` calendar).
- **Verification:** `npm run db:migrate --workspace apps/be`, `api:personal-data`, `web:personal-data`, `build`, `lint`, `typecheck`.

### EN-06 — Email Reminders (Daily Digest & Pre-task Alerts), OpenAPI Sync & Full System Verification
- **Objective:** Allow users to configure daily morning digest and pre-task reminder preferences backed by `notification_jobs` and `SmtpMailSender`, sync OpenAPI docs, and run the full verification suite.
- **Allowed scope:** `apps/be/src/db/migrations/`, `apps/be/src/accounts/`, `apps/be/src/mail/`, `apps/be/src/ops/`, `apps/be/src/app.ts`, `apps/be/test/`, `apps/fe/src/`, `docs/specs/openapi.json`, `docs/PROGRESS.md`, `harness/policy/state.json`, `docs/plans/phase-8-enhancements.md`.
- **Expected changes:**
  - Migration `008_notification_preferences.sql`: `notification_preferences`.
  - Backend: `GET/PUT /api/v1/accounts/me/notification-preferences`, reminder/digest builder & `ops:send-reminders` job runner using `notification_jobs` idempotency.
  - Frontend: Notification preferences panel in Workspace settings/account modal.
  - Full verification across all backend and frontend test suites, Harness context check, and Gitleaks check.
- **Verification:** Full `npm run build`, `npm run lint`, `npm run typecheck`, `npm test`, all `api:*` and `web:*` suites, `python harness/checks/check.py context`, `git diff --check`.
