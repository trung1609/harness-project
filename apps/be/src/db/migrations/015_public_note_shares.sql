CREATE TABLE IF NOT EXISTS note_public_shares (
  id UUID PRIMARY KEY,
  owner_id UUID NOT NULL,
  note_id UUID NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  view_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_note_public_shares_note
    FOREIGN KEY (owner_id, note_id)
    REFERENCES notes (owner_id, id)
    ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_note_public_shares_active
  ON note_public_shares (owner_id, note_id)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_note_public_shares_token
  ON note_public_shares (token_hash)
  WHERE revoked_at IS NULL;
