CREATE TABLE IF NOT EXISTS note_embeddings (
  note_id UUID PRIMARY KEY,
  owner_id UUID NOT NULL,
  content_hash TEXT NOT NULL,
  model TEXT NOT NULL,
  dimensions INTEGER NOT NULL,
  embedding DOUBLE PRECISION[] NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_note_embeddings_note
    FOREIGN KEY (owner_id, note_id)
    REFERENCES notes (owner_id, id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_note_embeddings_owner
  ON note_embeddings (owner_id);
