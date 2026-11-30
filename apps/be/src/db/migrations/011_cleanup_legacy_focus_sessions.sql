DELETE FROM task_focus_sessions
WHERE duration_seconds = 0
  AND duration_minutes > 0;
