CREATE TABLE chat_actions (
  id UUID PRIMARY KEY,
  owner_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  conversation_id UUID NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('CREATE_TASK', 'UPDATE_TASK')),
  -- Keep the snapshot even if the task is permanently deleted.
  target_task_id UUID,
  target_updated_at TIMESTAMPTZ,
  payload JSONB NOT NULL,
  before_values JSONB,
  status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'EXECUTED', 'CANCELLED', 'EXPIRED', 'STALE')),
  expires_at TIMESTAMPTZ NOT NULL,
  result JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
  executed_at TIMESTAMPTZ,
  CHECK (
    (kind = 'CREATE_TASK' AND target_task_id IS NULL AND target_updated_at IS NULL AND before_values IS NULL)
    OR
    (kind = 'UPDATE_TASK' AND target_task_id IS NOT NULL AND target_updated_at IS NOT NULL AND before_values IS NOT NULL)
  ),
  CHECK (
    (status = 'EXECUTED' AND executed_at IS NOT NULL AND result IS NOT NULL)
    OR
    (status <> 'EXECUTED' AND executed_at IS NULL AND result IS NULL)
  )
);

CREATE UNIQUE INDEX uq_chat_actions_pending_conversation
  ON chat_actions (owner_id, conversation_id) WHERE status = 'PENDING';

CREATE INDEX idx_chat_actions_latest_conversation
  ON chat_actions (owner_id, conversation_id, created_at DESC, id DESC);

CREATE INDEX idx_chat_actions_created_at ON chat_actions (created_at);
