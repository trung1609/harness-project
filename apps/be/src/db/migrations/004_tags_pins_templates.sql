CREATE TABLE IF NOT EXISTS tags (
  id UUID PRIMARY KEY,
  owner_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT 'blue' CHECK (color IN ('blue', 'emerald', 'amber', 'rose', 'slate')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (owner_id, id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_tags_owner_lower_name
  ON tags (owner_id, LOWER(name));

CREATE TABLE IF NOT EXISTS task_tags (
  owner_id UUID NOT NULL,
  task_id UUID NOT NULL,
  tag_id UUID NOT NULL,
  PRIMARY KEY (task_id, tag_id),
  CONSTRAINT fk_task_tags_task
    FOREIGN KEY (owner_id, task_id)
    REFERENCES tasks (owner_id, id)
    ON DELETE CASCADE,
  CONSTRAINT fk_task_tags_tag
    FOREIGN KEY (owner_id, tag_id)
    REFERENCES tags (owner_id, id)
    ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS note_tags (
  owner_id UUID NOT NULL,
  note_id UUID NOT NULL,
  tag_id UUID NOT NULL,
  PRIMARY KEY (note_id, tag_id),
  CONSTRAINT fk_note_tags_note
    FOREIGN KEY (owner_id, note_id)
    REFERENCES notes (owner_id, id)
    ON DELETE CASCADE,
  CONSTRAINT fk_note_tags_tag
    FOREIGN KEY (owner_id, tag_id)
    REFERENCES tags (owner_id, id)
    ON DELETE CASCADE
);

ALTER TABLE notes
  ADD COLUMN IF NOT EXISTS is_pinned BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS pinned_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_notes_owner_pinned_updated
  ON notes (owner_id, is_pinned DESC, pinned_at DESC NULLS LAST, updated_at DESC)
  WHERE deleted_at IS NULL;
