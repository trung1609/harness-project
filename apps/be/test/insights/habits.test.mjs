import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { loadDatabaseConfig } from '../../dist/config/env.js';
import { runMigrations } from '../../dist/db/migrate.js';
import { createPgPool } from '../../dist/db/postgres.js';
import { InsightsService } from '../../dist/insights/insights.service.js';
import { NotesRepository } from '../../dist/notes/notes.repository.js';
import { SchedulingRepository } from '../../dist/scheduling/scheduling.repository.js';
import { SchedulingService } from '../../dist/scheduling/scheduling.service.js';
import { TasksRepository } from '../../dist/tasks/tasks.repository.js';
import { TasksService } from '../../dist/tasks/tasks.service.js';

const config = loadDatabaseConfig();

async function createAccount(pool) {
  const id = randomUUID();
  await pool.query(
    `INSERT INTO accounts (id, email, password_hash, role, activated_at)
     VALUES ($1, $2, 'hash', 'USER', NOW())`,
    [id, `habit-user-${id}@example.com`],
  );
  return id;
}

test('P10-4: InsightsService computes 90-day habit heatmap, series streaks, and isolates focus preferences per owner', async () => {
  const pool = createPgPool(config.databaseUrl);
  try {
    await runMigrations(pool);
    const ownerA = await createAccount(pool);
    const ownerB = await createAccount(pool);

    const insights = new InsightsService(pool);
    const scheduling = new SchedulingService(new SchedulingRepository(pool));
    const tasksService = new TasksService(
      new TasksRepository(pool),
      new NotesRepository(pool),
    );

    const now = new Date('2026-12-01T12:00:00+07:00');
    const created = await scheduling.createWeeklySeries(
      ownerA,
      {
        title: 'Đọc sách 20 phút',
        scheduledDate: '2026-11-28',
        startTime: '21:00',
        endTime: '21:30',
        recurrenceType: 'DAILY',
        occurrenceCount: 4,
      },
      now,
    );
    assert.equal(created.occurrences.length, 4);

    // Complete Nov 28, 29, 30 -> 3-day streak (Dec 1 not done yet, still keeps trailing streak)
    for (let i = 0; i < 3; i += 1) {
      await tasksService.setProgress(
        ownerA,
        created.occurrences[i].id,
        'DONE',
        new Date(`2026-11-${28 + i}T21:30:00+07:00`),
      );
    }

    // Owner B creates their own habit; must not leak into Owner A
    await scheduling.createWeeklySeries(
      ownerB,
      {
        title: 'Habit của user B',
        scheduledDate: '2026-12-01',
        startTime: '08:00',
        endTime: '08:30',
        progress: 'DONE',
        recurrenceType: 'DAILY',
        occurrenceCount: 1,
      },
      now,
    );

    const habitStats = await insights.getHabitStats(ownerA, 30, now);
    assert.equal(habitStats.days, 30);
    assert.equal(habitStats.endDate, '2026-12-01');
    assert.equal(habitStats.heatmap.length, 30);
    assert.equal(habitStats.overallStreakDays, 3);
    assert.equal(habitStats.seriesHabits.length, 1);
    assert.equal(habitStats.seriesHabits[0].title, 'Đọc sách 20 phút');
    assert.equal(habitStats.seriesHabits[0].doneCount, 3);
    assert.equal(habitStats.seriesHabits[0].currentStreak, 3);
    assert.equal(habitStats.seriesHabits[0].bestStreak, 3);

    // Focus preferences defaults and update per owner
    const defPrefs = await insights.getFocusPreferences(ownerA);
    assert.deepEqual(defPrefs, {
      dailyFocusGoalMinutes: 120,
      ambientSound: 'off',
      ambientVolume: 35,
      playDuringBreak: false,
    });

    const updated = await insights.updateFocusPreferences(ownerA, {
      dailyFocusGoalMinutes: 90,
      ambientSound: 'light_rain',
      ambientVolume: 55,
      playDuringBreak: true,
    });
    assert.equal(updated.ambientSound, 'light_rain');
    assert.equal(updated.ambientVolume, 55);
    assert.equal(updated.playDuringBreak, true);

    const prefsB = await insights.getFocusPreferences(ownerB);
    assert.equal(prefsB.ambientSound, 'off');
  } finally {
    await pool.end();
  }
});
