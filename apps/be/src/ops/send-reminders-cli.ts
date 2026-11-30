import { loadDatabaseConfig } from '../config/env.js';
import { createPgPool } from '../db/postgres.js';
import { RemindersService } from '../mail/reminders.service.js';
import { SmtpMailSender } from '../mail/smtp-mail.sender.js';
import type { SupportMailSender } from '../mail/support-mail.service.js';

async function main() {
  const { databaseUrl } = loadDatabaseConfig();
  const pool = createPgPool(databaseUrl);

  const smtpUser = process.env.SMTP_USER?.trim();
  const smtpPass = process.env.SMTP_PASS?.trim();
  const smtpPort = Number(process.env.SMTP_PORT?.trim() || '465');
  const mailSender: SupportMailSender =
    smtpUser && smtpPass
      ? new SmtpMailSender({
          host: process.env.SMTP_HOST?.trim() || 'smtp.gmail.com',
          port: Number.isInteger(smtpPort) ? smtpPort : 465,
          user: smtpUser,
          pass: smtpPass,
          from: process.env.MAIL_FROM?.trim() || smtpUser,
        })
      : {
          async sendSupportNotification(to, subject, body) {
            console.log(`[mail:dev] Reminder for ${to}: ${subject}\n${body}`);
          },
        };

  try {
    const reminders = new RemindersService(pool, mailSender);
    const summary = await reminders.dispatchDueReminders();
    console.log('Reminder dispatch complete:', JSON.stringify(summary));
  } finally {
    await pool.end();
  }
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Reminder dispatch failed');
  process.exitCode = 1;
});
