ALTER TABLE chat_actions
  DROP CONSTRAINT IF EXISTS chat_actions_kind_check,
  DROP CONSTRAINT IF EXISTS chat_actions_check;

ALTER TABLE chat_actions
  ADD CONSTRAINT chat_actions_kind_check
    CHECK (kind IN ('CREATE_TASK', 'UPDATE_TASK', 'CREATE_NOTE', 'APPLY_SCHEDULE_PLAN')),
  ADD CONSTRAINT chat_actions_check CHECK (
    (kind IN ('CREATE_TASK', 'CREATE_NOTE', 'APPLY_SCHEDULE_PLAN')
      AND target_task_id IS NULL AND target_updated_at IS NULL AND before_values IS NULL)
    OR
    (kind = 'UPDATE_TASK' AND target_task_id IS NOT NULL AND target_updated_at IS NOT NULL AND before_values IS NOT NULL)
  );
