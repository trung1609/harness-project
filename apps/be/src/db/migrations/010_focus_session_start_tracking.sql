ALTER TABLE task_focus_sessions
  ALTER COLUMN task_id DROP NOT NULL;

ALTER TABLE task_focus_sessions
  ADD COLUMN IF NOT EXISTS started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS duration_seconds INTEGER NOT NULL DEFAULT 0;

ALTER TABLE task_focus_sessions
  DROP CONSTRAINT IF EXISTS task_focus_sessions_duration_minutes_check;

ALTER TABLE task_focus_sessions
  ADD CONSTRAINT task_focus_sessions_duration_minutes_check
  CHECK (duration_minutes >= 0 AND duration_minutes <= 240);

ALTER TABLE task_focus_sessions
  DROP CONSTRAINT IF EXISTS task_focus_sessions_duration_seconds_check;

ALTER TABLE task_focus_sessions
  ADD CONSTRAINT task_focus_sessions_duration_seconds_check
  CHECK (duration_seconds >= 0 AND duration_seconds <= 14400);
