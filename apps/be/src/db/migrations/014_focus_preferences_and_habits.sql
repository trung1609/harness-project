CREATE TABLE IF NOT EXISTS user_focus_preferences (
  owner_id UUID PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  daily_focus_goal_minutes INTEGER NOT NULL DEFAULT 120
    CHECK (daily_focus_goal_minutes BETWEEN 15 AND 720),
  ambient_sound TEXT NOT NULL DEFAULT 'off'
    CHECK (ambient_sound IN ('off', 'white_noise', 'light_rain')),
  ambient_volume INTEGER NOT NULL DEFAULT 35
    CHECK (ambient_volume BETWEEN 0 AND 100),
  play_during_break BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
