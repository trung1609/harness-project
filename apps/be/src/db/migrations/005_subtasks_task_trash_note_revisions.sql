CREATE TABLE IF NOT EXISTS task_subtasks (
  id UUID PRIMARY KEY,
  owner_id UUID NOT NULL,
  task_id UUID NOT NULL,
  title TEXT NOT NULL,
  is_done BOOLEAN NOT NULL DEFAULT FALSE,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_task_subtasks_task
    FOREIGN KEY (owner_id, task_id)
    REFERENCES tasks (owner_id, id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_task_subtasks_owner_task
  ON task_subtasks (owner_id, task_id, position ASC, created_at ASC);

ALTER TABLE tasks
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_tasks_owner_deleted_at
  ON tasks (owner_id, deleted_at DESC)
  WHERE deleted_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS note_revisions (
  id UUID PRIMARY KEY,
  owner_id UUID NOT NULL,
  note_id UUID NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_note_revisions_note
    FOREIGN KEY (owner_id, note_id)
    REFERENCES notes (owner_id, id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_note_revisions_owner_note
  ON note_revisions (owner_id, note_id, created_at DESC);
