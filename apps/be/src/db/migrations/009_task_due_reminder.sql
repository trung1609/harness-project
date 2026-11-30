ALTER TABLE notification_preferences
  ADD COLUMN IF NOT EXISTS task_due_reminder_minutes INTEGER NOT NULL DEFAULT 15
  CHECK (task_due_reminder_minutes IN (0, 15, 30, 60));
