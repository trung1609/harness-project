CREATE TABLE IF NOT EXISTS notification_preferences (
  account_id UUID PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  daily_digest_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  daily_digest_hour_vn INTEGER NOT NULL DEFAULT 7 CHECK (daily_digest_hour_vn >= 0 AND daily_digest_hour_vn <= 23),
  task_reminder_minutes INTEGER NOT NULL DEFAULT 15 CHECK (task_reminder_minutes IN (0, 15, 30, 60)),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
