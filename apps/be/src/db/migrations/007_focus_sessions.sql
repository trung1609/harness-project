CREATE TABLE IF NOT EXISTS task_focus_sessions (
  id UUID PRIMARY KEY,
  owner_id UUID NOT NULL,
  task_id UUID NOT NULL,
  duration_minutes INTEGER NOT NULL CHECK (duration_minutes >= 1 AND duration_minutes <= 240),
  completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_task_focus_sessions_task
    FOREIGN KEY (owner_id, task_id)
    REFERENCES tasks (owner_id, id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_task_focus_sessions_owner_completed
  ON task_focus_sessions (owner_id, completed_at DESC);
