import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { loadDatabaseConfig } from '../../dist/config/env.js';
import { runMigrations } from '../../dist/db/migrate.js';
import { createPgPool } from '../../dist/db/postgres.js';
import { InvalidPaginationError } from '../../dist/lists/pagination.js';
import { NotesRepository } from '../../dist/notes/notes.repository.js';
import { ResourceNotFoundError } from '../../dist/notes/notes.service.js';
import {
  computeTaskStatus,
  InvalidTaskSlotError,
} from '../../dist/tasks/task-status.js';
import { TasksRepository } from '../../dist/tasks/tasks.repository.js';
import { TasksService } from '../../dist/tasks/tasks.service.js';
import { ExportsService } from '../../dist/exports/exports.service.js';
import { InsightsService } from '../../dist/insights/insights.service.js';
import { RemindersService } from '../../dist/mail/reminders.service.js';

const config = loadDatabaseConfig();

async function createAccount(pool) {
  const id = randomUUID();
  await pool.query(
    `INSERT INTO accounts (id, email, password_hash, role, activated_at)
     VALUES ($1, $2, 'hash', 'USER', NOW())`,
    [id, `task-user-${id}@example.com`],
  );
  return id;
}

test('AC-01, AC-02, AC-04, AC-10, AC-11, AC-16, AC-18: tasks status, Vietnam midnight, overlap, links, and pagination', async () => {
  const pool = createPgPool(config.databaseUrl);

  try {
    await runMigrations(pool);
    const ownerA = await createAccount(pool);
    const ownerB = await createAccount(pool);

    const notesRepo = new NotesRepository(pool);
    const tasksRepo = new TasksRepository(pool);
    const service = new TasksService(tasksRepo, notesRepo);

    // 1. Cross-day / overnight slot rejected (AC-10)
    await assert.rejects(
      service.createTask(ownerA, {
        title: 'Overnight',
        scheduledDate: '2026-11-26',
        startTime: '23:00',
        endTime: '01:00',
      }),
      InvalidTaskSlotError,
    );

    // 2. Overlapping standalone tasks on the same date are allowed (AC-10)
    const beforeStart = new Date('2026-11-26T08:00:00+07:00');
    const task1 = await service.createTask(
      ownerA,
      {
        title: 'Morning Focus',
        scheduledDate: '2026-11-26',
        startTime: '09:00',
        endTime: '10:30',
      },
      beforeStart,
    );
    assert.equal(task1.displayStatus, 'NOT_STARTED');
    assert.equal(task1.lateDays, 0);

    const task2 = await service.createTask(
      ownerA,
      {
        title: 'Overlapping Sync',
        scheduledDate: '2026-11-26',
        startTime: '09:30',
        endTime: '11:00',
      },
      new Date('2026-11-26T09:45:00+07:00'),
    );
    assert.equal(task2.displayStatus, 'TODO');

    // 3. Early completion shows DONE with 0 lateDays; saving DONE again retains completedAt; reopening clears it (AC-01)
    const earlyDone = await service.setProgress(
      ownerA,
      task1.id,
      'DONE',
      beforeStart,
    );
    assert.equal(earlyDone.displayStatus, 'DONE');
    assert.equal(earlyDone.lateDays, 0);
    assert.ok(earlyDone.completedAt !== null);

    const repeatDone = await service.setProgress(
      ownerA,
      task1.id,
      'DONE',
      new Date('2026-11-27T10:00:00+07:00'),
    );
    assert.equal(
      repeatDone.completedAt.getTime(),
      earlyDone.completedAt.getTime(),
    );

    const reopened = await service.setProgress(
      ownerA,
      task1.id,
      'TODO',
      new Date('2026-11-26T10:00:00+07:00'),
    );
    assert.equal(reopened.completedAt, null);
    assert.equal(reopened.displayStatus, 'TODO');

    // 4. Vietnam midnight boundary & late completion (AC-02)
    const justBeforeMidnight = await service.getTask(
      ownerA,
      task2.id,
      new Date('2026-11-26T23:59:59+07:00'),
    );
    assert.equal(justBeforeMidnight.displayStatus, 'TODO');
    assert.equal(justBeforeMidnight.lateDays, 0);

    const atMidnight = await service.getTask(
      ownerA,
      task2.id,
      new Date('2026-11-27T00:00:00+07:00'),
    );
    assert.equal(atMidnight.displayStatus, 'OVERDUE');
    assert.equal(atMidnight.lateDays, 1);

    const lateDone = await service.setProgress(
      ownerA,
      task2.id,
      'DONE',
      new Date('2026-11-27T15:00:00+07:00'),
    );
    assert.equal(lateDone.displayStatus, 'DONE');
    assert.equal(lateDone.lateDays, 1);

    // Late days stay frozen to completedAt across subsequent days (never drifting with now)
    for (const laterIso of [
      '2026-11-28T10:00:00+07:00',
      '2026-11-30T10:00:00+07:00',
      '2026-12-06T10:00:00+07:00',
    ]) {
      const fetchedLater = await service.getTask(
        ownerA,
        task2.id,
        new Date(laterIso),
      );
      assert.equal(fetchedLater.displayStatus, 'DONE');
      assert.equal(fetchedLater.lateDays, 1);

      const listedLater = await service.listTasks(
        ownerA,
        1,
        10,
        new Date(laterIso),
        { progress: 'DONE' },
      );
      const foundLater = listedLater.items.find((t) => t.id === task2.id);
      assert.ok(foundLater);
      assert.equal(foundLater.displayStatus, 'DONE');
      assert.equal(foundLater.lateDays, 1);
    }

    const doneMissingCompletedAt = computeTaskStatus(
      {
        scheduledDate: '2026-11-26',
        startTime: '09:30',
        progress: 'DONE',
        completedAt: null,
      },
      new Date('2026-11-30T10:00:00+07:00'),
    );
    assert.equal(doneMissingCompletedAt.displayStatus, 'DONE');
    assert.equal(doneMissingCompletedAt.lateDays, 0);

    // 5. Ownership & note link cleanup (AC-04, AC-11)
    const noteA = await notesRepo.create(ownerA, {
      title: 'Note A',
      body: 'Owned note',
      startsAt: new Date('2026-11-26T08:00:00+07:00'),
    });
    const noteB = await notesRepo.create(ownerB, {
      title: 'Note B',
      body: 'Other owner note',
      startsAt: new Date('2026-11-26T08:00:00+07:00'),
    });

    await assert.rejects(
      service.linkNote(ownerA, task1.id, noteB.id),
      ResourceNotFoundError,
    );
    await assert.rejects(
      service.getTask(ownerB, task1.id),
      ResourceNotFoundError,
    );

    await service.linkNote(ownerA, task1.id, noteA.id);
    const linkedList = await service.listTaskNotes(ownerA, task1.id);
    assert.equal(linkedList.totalItems, 1);
    assert.equal(linkedList.items[0].id, noteA.id);

    // Deleting task preserves noteA
    await service.deleteTask(ownerA, task1.id);
    const preservedNote = await notesRepo.findOwnedById(ownerA, noteA.id);
    assert.ok(preservedNote !== null);

    // 6. Pagination defaults (10) and allowed sizes (AC-16, AC-18)
    for (let i = 0; i < 11; i += 1) {
      await service.createTask(ownerA, {
        title: `Batch ${i}`,
        scheduledDate: '2026-11-28',
        startTime: '08:00',
        endTime: '09:00',
      });
    }

    const defaultPage = await service.listTasks(ownerA);
    assert.equal(defaultPage.page, 1);
    assert.equal(defaultPage.pageSize, 10);
    assert.equal(defaultPage.items.length, 10);
    assert.equal(defaultPage.totalItems, 12);

    const page20 = await service.listTasks(ownerA, 1, 20);
    assert.equal(page20.pageSize, 20);
    assert.equal(page20.items.length, 12);

    await assert.rejects(
      service.listTasks(ownerA, 1, 15),
      InvalidPaginationError,
    );

    // EN-03: Task subtasks and 30-day archive/restore
    const archivedTasksBefore = await service.listArchivedTasks(ownerA);
    assert.equal(archivedTasksBefore.totalItems, 1);
    assert.equal(archivedTasksBefore.items[0].id, task1.id);

    const restoredTask = await service.restoreTask(ownerA, task1.id);
    assert.equal(restoredTask.id, task1.id);

    const sub = await service.createSubtask(ownerA, task1.id, 'Draft outline');
    assert.equal(sub.isDone, false);
    const updatedSub = await service.updateSubtask(ownerA, task1.id, sub.id, {
      isDone: true,
    });
    assert.equal(updatedSub.isDone, true);
    const taskWithSub = await service.getTask(ownerA, task1.id);
    assert.equal(taskWithSub.subtasks.length, 1);
    assert.equal(taskWithSub.subtasks[0].isDone, true);

    // EN-05: Focus sessions, Insights summary, and Markdown / ICS exports
    const insightsService = new InsightsService(pool);
    const exportsService = new ExportsService(pool);

    const session = await insightsService.recordFocusSession(
      ownerA,
      task1.id,
      25,
      new Date('2026-11-26T10:00:00+07:00'),
    );
    assert.equal(session.durationMinutes, 25);

    const summary = await insightsService.getInsights(
      ownerA,
      'week',
      new Date('2026-11-28T12:00:00+07:00'),
    );
    assert.equal(summary.totalFocusMinutes, 25);
    assert.ok(summary.totalTasks >= 12);

    const md = await exportsService.exportNotesMarkdown(ownerA);
    assert.ok(md.includes('# Note A'));

    const docNotes = await exportsService.exportNotesWordDoc(ownerA);
    assert.ok(docNotes.includes('Sổ tay ghi chú cá nhân'));
    assert.ok(docNotes.includes('Note A'));

    const csvTasks = await exportsService.exportTasksCsv(ownerA);
    assert.ok(csvTasks.startsWith('\uFEFF'));
    assert.ok(csvTasks.includes('Morning Focus'));

    const reportDoc = await exportsService.exportProductivityReportDoc(
      ownerA,
      'week',
      new Date('2026-11-28T12:00:00+07:00'),
    );
    assert.ok(reportDoc.includes('Báo cáo năng suất cá nhân'));
    assert.ok(reportDoc.includes('Morning Focus'));

    const ics = await exportsService.exportCalendarIcs(ownerA);
    assert.ok(ics.includes('BEGIN:VCALENDAR'));
    assert.ok(ics.includes('SUMMARY:Morning Focus'));

    // EN-06: Notification preferences & idempotent reminder dispatch
    const sentNotifications = [];
    const remindersService = new RemindersService(pool, {
      async sendSupportNotification(to, subject, body) {
        sentNotifications.push({ to, subject, body });
      },
    });
    const prefs = await remindersService.updatePreferences(ownerA, {
      dailyDigestEnabled: true,
      dailyDigestHourVn: 7,
      taskReminderMinutes: 30,
      taskDueReminderMinutes: 15,
    });
    assert.equal(prefs.dailyDigestEnabled, true);
    assert.equal(prefs.taskReminderMinutes, 30);
    assert.equal(prefs.taskDueReminderMinutes, 15);

    const dispatch1 = await remindersService.dispatchDueReminders(
      new Date('2026-11-26T08:45:00+07:00'),
    );
    assert.equal(dispatch1.remindersSent >= 1, true);
    const countAfter1 = sentNotifications.length;
    const dispatch2 = await remindersService.dispatchDueReminders(
      new Date('2026-11-26T08:46:00+07:00'),
    );
    assert.equal(dispatch2.remindersSent, 0);
    assert.equal(sentNotifications.length, countAfter1);

    // Pre-deadline reminder fires for incomplete task within 15m of end_time, but skips DONE tasks
    await service.createTask(ownerA, {
      title: 'Deadline Watch Task',
      scheduledDate: '2026-11-27',
      startTime: '14:00',
      endTime: '16:00',
      progress: 'IN_PROGRESS',
    });
    await service.createTask(ownerA, {
      title: 'Already Done Task',
      scheduledDate: '2026-11-27',
      startTime: '14:00',
      endTime: '16:00',
      progress: 'DONE',
    });
    const dueDispatch = await remindersService.dispatchDueReminders(
      new Date('2026-11-27T15:50:00+07:00'),
    );
    assert.equal(dueDispatch.dueRemindersSent >= 1, true);
    assert.ok(
      sentNotifications.some((n) => n.subject.includes('Sắp hết hạn: Deadline Watch Task')),
    );
    assert.equal(
      sentNotifications.some((n) => n.subject.includes('Sắp hết hạn: Already Done Task')),
      false,
    );

    // Transient SMTP failure schedules retry instead of getting permanently stuck in PENDING
    let shouldFailReminder = true;
    const flakyMailSender = {
      async sendSupportNotification(to, subject, body) {
        if (shouldFailReminder) {
          throw new Error('Transient SMTP outage');
        }
        sentNotifications.push({ to, subject, body });
      },
    };
    const flakyReminders = new RemindersService(pool, flakyMailSender);
    await service.createTask(ownerA, {
      title: 'Flaky Mail Task',
      scheduledDate: '2026-11-29',
      startTime: '10:00',
      endTime: '11:00',
    });
    const firstAttempt = await flakyReminders.dispatchDueReminders(
      new Date('2026-11-29T09:45:00+07:00'),
    );
    assert.ok(firstAttempt.failed >= 1);

    await pool.query(
      `UPDATE notification_jobs
       SET next_attempt_at = NOW() - INTERVAL '5 seconds'
       WHERE account_id = $1 AND notification_type = 'TASK_REMINDER' AND status = 'PENDING'`,
      [ownerA],
    );
    shouldFailReminder = false;
    const retryAttempt = await flakyReminders.dispatchDueReminders(
      new Date('2026-11-29T09:46:30+07:00'),
    );
    assert.ok(retryAttempt.remindersSent >= 1);
    assert.ok(
      sentNotifications.some((n) => n.subject.includes('Sắp bắt đầu: Flaky Mail Task')),
    );

    // Focus session start + elapsed update without requiring a taskId
    const started = await insightsService.startFocusSession(
      ownerA,
      null,
      new Date('2026-11-28T10:00:00+07:00'),
    );
    assert.ok(started);
    assert.equal(started.durationSeconds, 0);
    const updatedFocus = await insightsService.updateFocusSession(
      ownerA,
      started.id,
      180,
      task1.id,
      new Date('2026-11-28T10:03:00+07:00'),
    );
    assert.equal(updatedFocus?.durationSeconds, 180);
    assert.equal(updatedFocus?.durationMinutes, 3);
    const summaryAfterStart = await insightsService.getInsights(
      ownerA,
      'week',
      new Date('2026-11-28T12:00:00+07:00'),
    );
    assert.equal(summaryAfterStart.totalFocusMinutes, 28);

    // Bulk permanently delete archived tasks only affects owned archived tasks
    const taskArchA = await service.createTask(ownerA, {
      title: 'Archived Task A',
      scheduledDate: '2026-11-28',
      startTime: '11:00',
      endTime: '12:00',
    });
    const taskArchB = await service.createTask(ownerB, {
      title: 'Archived Task B',
      scheduledDate: '2026-11-28',
      startTime: '11:00',
      endTime: '12:00',
    });
    await service.deleteTask(ownerA, taskArchA.id);
    await service.deleteTask(ownerB, taskArchB.id);

    const purgeTasksRes = await service.permanentlyDeleteAllArchivedTasks(ownerA);
    assert.equal(purgeTasksRes.deletedCount, 1);
    assert.equal((await service.listArchivedTasks(ownerA)).totalItems, 0);
    assert.equal((await service.listArchivedTasks(ownerB)).totalItems, 1);
    assert.ok((await service.listTasks(ownerA)).totalItems >= 1);
  } finally {
    await pool.end();
  }
});
