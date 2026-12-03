import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import type { SupportMailSender } from './support-mail.service.js';

export interface NotificationPreferences {
  dailyDigestEnabled: boolean;
  dailyDigestHourVn: number;
  taskReminderMinutes: 0 | 15 | 30 | 60;
  taskDueReminderMinutes: 0 | 15 | 30 | 60;
}

const DEFAULT_PREFERENCES: NotificationPreferences = {
  dailyDigestEnabled: false,
  dailyDigestHourVn: 7,
  taskReminderMinutes: 15,
  taskDueReminderMinutes: 15,
};

const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000;

function toVietnamClock(now: Date): { dateStr: string; hour: number } {
  const vn = new Date(now.getTime() + VIETNAM_OFFSET_MS);
  return {
    dateStr: vn.toISOString().slice(0, 10),
    hour: vn.getUTCHours(),
  };
}

function formatViDate(dateStr: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim());
  if (!match) return dateStr;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

/**
 * Manages user email notification preferences and dispatches idempotent daily digests and task reminders.
 */
export class RemindersService {
  private lastDispatchAtMs = 0;
  private inFlightDispatch: Promise<{
    digestsSent: number;
    remindersSent: number;
    dueRemindersSent: number;
    failed: number;
  }> | null = null;

  constructor(
    private readonly pool: Pool,
    private readonly mailSender: SupportMailSender,
  ) {}

  async dispatchDueRemindersThrottled(
    now: Date = new Date(),
    minIntervalMs: number = 25_000,
  ): Promise<{
    digestsSent: number;
    remindersSent: number;
    dueRemindersSent: number;
    failed: number;
    skipped?: boolean;
  }> {
    if (this.inFlightDispatch) {
      return this.inFlightDispatch;
    }
    if (now.getTime() - this.lastDispatchAtMs < minIntervalMs) {
      return {
        digestsSent: 0,
        remindersSent: 0,
        dueRemindersSent: 0,
        failed: 0,
        skipped: true,
      };
    }

    this.lastDispatchAtMs = now.getTime();
    this.inFlightDispatch = this.dispatchDueReminders(now).finally(() => {
      this.inFlightDispatch = null;
    });
    return this.inFlightDispatch;
  }

  async sendTestNotification(accountId: string, now: Date = new Date()): Promise<string> {
    const res = await this.pool.query<{ email: string }>(
      `SELECT email
       FROM accounts
       WHERE id = $1 AND activated_at IS NOT NULL AND locked_at IS NULL`,
      [accountId],
    );
    const email = res.rows[0]?.email;
    if (!email) {
      throw new Error('Active account email not found');
    }
    const vnClock = new Date(now.getTime() + VIETNAM_OFFSET_MS)
      .toISOString()
      .slice(0, 16)
      .replace('T', ' ');
    await this.mailSender.sendSupportNotification(
      email,
      'Kiểm tra hệ thống nhắc việc Sổ tay cá nhân',
      `Xin chào,\n\nĐây là email kiểm tra gửi từ hệ thống nhắc việc Sổ tay cá nhân lúc ${vnClock} (giờ Việt Nam).\nNếu bạn nhận được thư này, cấu hình gửi mail nhắc việc đang hoạt động bình thường.`,
    );
    return email;
  }

  async getPreferences(accountId: string): Promise<NotificationPreferences> {
    const res = await this.pool.query<{
      daily_digest_enabled: boolean;
      daily_digest_hour_vn: number;
      task_reminder_minutes: 0 | 15 | 30 | 60;
      task_due_reminder_minutes: 0 | 15 | 30 | 60;
    }>(
      `SELECT daily_digest_enabled, daily_digest_hour_vn, task_reminder_minutes, task_due_reminder_minutes
       FROM notification_preferences
       WHERE account_id = $1`,
      [accountId],
    );
    const row = res.rows[0];
    if (!row) return { ...DEFAULT_PREFERENCES };
    return {
      dailyDigestEnabled: row.daily_digest_enabled,
      dailyDigestHourVn: row.daily_digest_hour_vn,
      taskReminderMinutes: row.task_reminder_minutes,
      taskDueReminderMinutes: row.task_due_reminder_minutes,
    };
  }

  async updatePreferences(
    accountId: string,
    input: Omit<NotificationPreferences, 'taskDueReminderMinutes'> & {
      taskDueReminderMinutes?: 0 | 15 | 30 | 60;
    },
  ): Promise<NotificationPreferences> {
    const dueMinutes =
      input.taskDueReminderMinutes ?? DEFAULT_PREFERENCES.taskDueReminderMinutes;
    const res = await this.pool.query<{
      daily_digest_enabled: boolean;
      daily_digest_hour_vn: number;
      task_reminder_minutes: 0 | 15 | 30 | 60;
      task_due_reminder_minutes: 0 | 15 | 30 | 60;
    }>(
      `INSERT INTO notification_preferences
         (account_id, daily_digest_enabled, daily_digest_hour_vn, task_reminder_minutes, task_due_reminder_minutes, updated_at)
       VALUES ($1, $2, $3, $4, $5, NOW())
       ON CONFLICT (account_id) DO UPDATE
       SET daily_digest_enabled = EXCLUDED.daily_digest_enabled,
           daily_digest_hour_vn = EXCLUDED.daily_digest_hour_vn,
           task_reminder_minutes = EXCLUDED.task_reminder_minutes,
           task_due_reminder_minutes = EXCLUDED.task_due_reminder_minutes,
           updated_at = NOW()
       RETURNING daily_digest_enabled, daily_digest_hour_vn, task_reminder_minutes, task_due_reminder_minutes`,
      [
        accountId,
        input.dailyDigestEnabled,
        input.dailyDigestHourVn,
        input.taskReminderMinutes,
        dueMinutes,
      ],
    );
    const row = res.rows[0];
    return {
      dailyDigestEnabled: row.daily_digest_enabled,
      dailyDigestHourVn: row.daily_digest_hour_vn,
      taskReminderMinutes: row.task_reminder_minutes,
      taskDueReminderMinutes: row.task_due_reminder_minutes,
    };
  }

  async dispatchDueReminders(
    now: Date = new Date(),
  ): Promise<{
    digestsSent: number;
    remindersSent: number;
    dueRemindersSent: number;
    failed: number;
  }> {
    const { dateStr, hour } = toVietnamClock(now);
    let digestsSent = 0;
    let remindersSent = 0;
    let dueRemindersSent = 0;
    let failed = 0;

    // 1. Daily digests matching current Vietnam hour
    const digestSubs = await this.pool.query<{
      account_id: string;
      email: string;
    }>(
      `SELECT np.account_id, a.email
       FROM notification_preferences np
       JOIN accounts a ON a.id = np.account_id
       WHERE np.daily_digest_enabled = TRUE
         AND np.daily_digest_hour_vn = $1
         AND a.activated_at IS NOT NULL
         AND a.locked_at IS NULL`,
      [hour],
    );

    for (const sub of digestSubs.rows) {
      const eventId = `digest:${sub.account_id}:${dateStr}`;
      const claimed = await this.claimNotificationEvent(
        eventId,
        'DAILY_DIGEST',
        sub.account_id,
      );
      if (!claimed) continue;

      const tasksRes = await this.pool.query<{
        title: string;
        start_time: string;
        end_time: string;
      }>(
        `SELECT title, start_time::text AS start_time, end_time::text AS end_time
         FROM tasks
         WHERE owner_id = $1
           AND deleted_at IS NULL
           AND scheduled_date = $2::date
           AND progress <> 'DONE'
         ORDER BY start_time ASC`,
        [sub.account_id, dateStr],
      );

      if (tasksRes.rows.length === 0) {
        await this.markJobStatus(claimed, 'CANCELLED');
        continue;
      }

      const lines = tasksRes.rows.map(
        (t) => `- ${t.start_time.slice(0, 5)}–${t.end_time.slice(0, 5)}: ${t.title}`,
      );
      const displayDate = formatViDate(dateStr);
      const body = `Chào buổi sáng,\n\nBạn có ${tasksRes.rows.length} công việc dự kiến hôm nay (${displayDate}):\n${lines.join('\n')}`;

      try {
        await this.mailSender.sendSupportNotification(
          sub.email,
          `Tóm tắt công việc ngày ${displayDate}`,
          body,
        );
        await this.markJobStatus(claimed, 'SENT');
        digestsSent += 1;
      } catch (err: unknown) {
        console.error(
          '[reminders] Failed to send daily digest:',
          err instanceof Error ? err.message : 'Unknown error',
        );
        await this.markJobRetry(claimed, now);
        failed += 1;
      }
    }

    // 2. Pre-task reminders within task_reminder_minutes (default 15m if preference row not yet saved)
    const reminderCandidates = await this.pool.query<{
      task_id: string;
      account_id: string;
      email: string;
      title: string;
      scheduled_date: string;
      start_time: string;
      end_time: string;
      reminder_minutes: number;
    }>(
      `SELECT t.id AS task_id,
              a.id AS account_id,
              a.email,
              t.title,
              TO_CHAR(t.scheduled_date, 'YYYY-MM-DD') AS scheduled_date,
              t.start_time::text AS start_time,
              t.end_time::text AS end_time,
              COALESCE(np.task_reminder_minutes, 15) AS reminder_minutes
       FROM accounts a
       LEFT JOIN notification_preferences np ON np.account_id = a.id
       JOIN tasks t ON t.owner_id = a.id
       WHERE COALESCE(np.task_reminder_minutes, 15) > 0
         AND a.activated_at IS NOT NULL
         AND a.locked_at IS NULL
         AND t.deleted_at IS NULL
         AND t.progress <> 'DONE'
         AND (t.scheduled_date::text || 'T' || t.start_time::text || '+07:00')::timestamptz
             > $1::timestamptz
         AND (t.scheduled_date::text || 'T' || t.start_time::text || '+07:00')::timestamptz
             <= ($1::timestamptz + make_interval(mins => COALESCE(np.task_reminder_minutes, 15)))`,
      [now.toISOString()],
    );

    for (const item of reminderCandidates.rows) {
      const eventId = `reminder:${item.task_id}:${item.scheduled_date}:${item.start_time}`;
      const claimed = await this.claimNotificationEvent(
        eventId,
        'TASK_REMINDER',
        item.account_id,
      );
      if (!claimed) continue;

      const body = `Nhắc nhở: "${item.title}" sẽ bắt đầu lúc ${item.start_time.slice(0, 5)} – ${item.end_time.slice(0, 5)} ngày ${formatViDate(item.scheduled_date)} (giờ Việt Nam).`;
      try {
        await this.mailSender.sendSupportNotification(
          item.email,
          `Sắp bắt đầu: ${item.title}`,
          body,
        );
        await this.markJobStatus(claimed, 'SENT');
        remindersSent += 1;
      } catch (err: unknown) {
        console.error(
          '[reminders] Failed to send start reminder:',
          err instanceof Error ? err.message : 'Unknown error',
        );
        await this.markJobRetry(claimed, now);
        failed += 1;
      }
    }

    // 3. Pre-deadline reminders within task_due_reminder_minutes when task is not DONE
    const dueReminderCandidates = await this.pool.query<{
      task_id: string;
      account_id: string;
      email: string;
      title: string;
      scheduled_date: string;
      start_time: string;
      end_time: string;
      due_reminder_minutes: number;
    }>(
      `SELECT t.id AS task_id,
              a.id AS account_id,
              a.email,
              t.title,
              TO_CHAR(t.scheduled_date, 'YYYY-MM-DD') AS scheduled_date,
              t.start_time::text AS start_time,
              t.end_time::text AS end_time,
              COALESCE(np.task_due_reminder_minutes, 15) AS due_reminder_minutes
       FROM accounts a
       LEFT JOIN notification_preferences np ON np.account_id = a.id
       JOIN tasks t ON t.owner_id = a.id
       WHERE COALESCE(np.task_due_reminder_minutes, 15) > 0
         AND a.activated_at IS NOT NULL
         AND a.locked_at IS NULL
         AND t.deleted_at IS NULL
         AND t.progress <> 'DONE'
         AND (t.scheduled_date::text || 'T' || t.end_time::text || '+07:00')::timestamptz
             > $1::timestamptz
         AND (t.scheduled_date::text || 'T' || t.end_time::text || '+07:00')::timestamptz
             <= ($1::timestamptz + make_interval(mins => COALESCE(np.task_due_reminder_minutes, 15)))`,
      [now.toISOString()],
    );

    for (const item of dueReminderCandidates.rows) {
      const eventId = `due_reminder:${item.task_id}:${item.scheduled_date}:${item.end_time}`;
      const claimed = await this.claimNotificationEvent(
        eventId,
        'TASK_DUE_REMINDER',
        item.account_id,
      );
      if (!claimed) continue;

      const body = `Nhắc nhở sắp hết hạn: Công việc "${item.title}" chưa hoàn thành và sẽ kết thúc lúc ${item.end_time.slice(0, 5)} ngày ${formatViDate(item.scheduled_date)} (còn dưới ${item.due_reminder_minutes} phút, giờ Việt Nam).`;
      try {
        await this.mailSender.sendSupportNotification(
          item.email,
          `Sắp hết hạn: ${item.title}`,
          body,
        );
        await this.markJobStatus(claimed, 'SENT');
        dueRemindersSent += 1;
      } catch (err: unknown) {
        console.error(
          '[reminders] Failed to send due reminder:',
          err instanceof Error ? err.message : 'Unknown error',
        );
        await this.markJobRetry(claimed, now);
        failed += 1;
      }
    }

    return { digestsSent, remindersSent, dueRemindersSent, failed };
  }

  private async claimNotificationEvent(
    eventId: string,
    notificationType: string,
    accountId: string,
  ): Promise<string | null> {
    const jobId = randomUUID();
    const res = await this.pool.query<{ id: string }>(
      `INSERT INTO notification_jobs
         (id, event_id, notification_type, account_id, status, attempt_count, next_attempt_at)
       VALUES ($1, $2, $3, $4, 'PENDING', 1, NOW())
       ON CONFLICT (event_id) DO UPDATE
       SET attempt_count = notification_jobs.attempt_count + 1,
           next_attempt_at = NOW(),
           updated_at = NOW()
       WHERE notification_jobs.status = 'PENDING'
         AND notification_jobs.next_attempt_at <= NOW()
         AND notification_jobs.attempt_count < 5
       RETURNING id`,
      [jobId, eventId, notificationType, accountId],
    );
    return res.rows[0]?.id ?? null;
  }

  private async markJobStatus(jobId: string, status: string): Promise<void> {
    await this.pool.query(
      `UPDATE notification_jobs SET status = $2, updated_at = NOW() WHERE id = $1`,
      [jobId, status],
    );
  }

  private async markJobRetry(jobId: string, now: Date): Promise<void> {
    const nextAttempt = new Date(now.getTime() + 60_000);
    await this.pool.query(
      `UPDATE notification_jobs
       SET status = 'PENDING', next_attempt_at = $2::timestamptz, updated_at = NOW()
       WHERE id = $1`,
      [jobId, nextAttempt],
    );
  }
}
