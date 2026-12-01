import assert from 'node:assert/strict';
import test from 'node:test';
import { computeFreeSlots } from '../../dist/scheduling/free-slots.js';

test('P10-1: computeFreeSlots computes complement intervals in Vietnam time and clamps past hours today', () => {
  const now = new Date('2026-12-01T13:17:00+07:00');
  const slots = computeFreeSlots(
    [
      { scheduledDate: '2026-12-01', startTime: '09:00', endTime: '11:00' },
      { scheduledDate: '2026-12-01', startTime: '14:00', endTime: '15:30' },
      { scheduledDate: '2026-12-01', startTime: '15:00', endTime: '16:00' },
      { scheduledDate: '2026-12-02', startTime: '10:00', endTime: '12:00' },
    ],
    {
      dateFrom: '2026-12-01',
      dateTo: '2026-12-02',
      workStart: '07:00',
      workEnd: '22:00',
      minMinutes: 30,
      now,
    },
  );

  // Dec 1: 13:17 + 5m rounded up to 5m -> 13:25..14:00 (35m), 16:00..22:00 (360m)
  // Dec 2: 07:00..10:00 (180m), 12:00..22:00 (600m)
  assert.deepEqual(slots, [
    { date: '2026-12-01', startTime: '13:25', endTime: '14:00', durationMinutes: 35 },
    { date: '2026-12-01', startTime: '16:00', endTime: '22:00', durationMinutes: 360 },
    { date: '2026-12-02', startTime: '07:00', endTime: '10:00', durationMinutes: 180 },
    { date: '2026-12-02', startTime: '12:00', endTime: '22:00', durationMinutes: 600 },
  ]);
});
