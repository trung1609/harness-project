const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/u;

export class InvalidScheduleDateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidScheduleDateError';
  }
}

function parseDateParts(dateStr: string): {
  year: number;
  month: number;
  day: number;
} {
  const match = DATE_PATTERN.exec(dateStr);
  if (!match) {
    throw new InvalidScheduleDateError(`Invalid YYYY-MM-DD date: ${dateStr}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new InvalidScheduleDateError(`Non-existent calendar date: ${dateStr}`);
  }

  return { year, month, day };
}

function formatDateParts(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function monthStartOf(dateStr: string): string {
  const { year, month } = parseDateParts(dateStr);
  return formatDateParts(year, month, 1);
}

export function monthEndOf(dateStr: string): string {
  const { year, month } = parseDateParts(dateStr);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return formatDateParts(year, month, lastDay);
}

export function addDays(dateStr: string, days: number): string {
  const { year, month, day } = parseDateParts(dateStr);
  const d = new Date(Date.UTC(year, month - 1, day + days));
  return formatDateParts(
    d.getUTCFullYear(),
    d.getUTCMonth() + 1,
    d.getUTCDate(),
  );
}

export function diffDays(targetDateStr: string, baseDateStr: string): number {
  const t = parseDateParts(targetDateStr);
  const b = parseDateParts(baseDateStr);
  const tMs = Date.UTC(t.year, t.month - 1, t.day);
  const bMs = Date.UTC(b.year, b.month - 1, b.day);
  return Math.round((tMs - bMs) / (24 * 60 * 60 * 1000));
}

/**
 * Generates weekly occurrence dates (every 7 days) starting at startDateStr within the same Vietnam calendar month.
 */
export function generateWeeklyMonthDates(startDateStr: string): string[] {
  const monthEnd = monthEndOf(startDateStr);
  const dates: string[] = [];
  let current = startDateStr;
  while (current <= monthEnd) {
    dates.push(current);
    current = addDays(current, 7);
  }
  return dates;
}

export type RecurrenceType = 'DAILY' | 'WEEKDAYS' | 'WEEKLY' | 'MONTHLY';

const MAX_RECURRENCE_OCCURRENCES = 90;

function addMonthsClamped(
  year: number,
  month: number,
  day: number,
  monthsToAdd: number,
): string {
  const zeroBased = month - 1 + monthsToAdd;
  const targetYear = year + Math.floor(zeroBased / 12);
  const targetMonth = (zeroBased % 12) + 1;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
  return formatDateParts(targetYear, targetMonth, Math.min(day, lastDay));
}

/**
 * Generates occurrence dates for DAILY, WEEKDAYS, WEEKLY, or MONTHLY rules.
 * Preserves monthly-bounded WEEKLY generation when neither untilDate nor occurrenceCount is provided.
 */
export function generateRecurrenceDates(
  startDateStr: string,
  options: {
    recurrenceType?: RecurrenceType;
    untilDate?: string;
    occurrenceCount?: number;
  } = {},
): string[] {
  const recurrenceType = options.recurrenceType ?? 'WEEKLY';

  if (
    recurrenceType === 'WEEKLY' &&
    !options.untilDate &&
    options.occurrenceCount === undefined
  ) {
    return generateWeeklyMonthDates(startDateStr);
  }

  if (options.untilDate) {
    parseDateParts(options.untilDate);
    if (options.untilDate < startDateStr) {
      throw new InvalidScheduleDateError(
        'untilDate must be on or after scheduledDate',
      );
    }
  }

  if (options.occurrenceCount !== undefined) {
    if (
      !Number.isInteger(options.occurrenceCount) ||
      options.occurrenceCount < 1 ||
      options.occurrenceCount > MAX_RECURRENCE_OCCURRENCES
    ) {
      throw new InvalidScheduleDateError(
        `occurrenceCount must be an integer between 1 and ${MAX_RECURRENCE_OCCURRENCES}`,
      );
    }
  }

  const maxCount = options.occurrenceCount ?? MAX_RECURRENCE_OCCURRENCES;
  const defaultUntil =
    recurrenceType === 'MONTHLY'
      ? undefined
      : (options.untilDate ?? (options.occurrenceCount ? undefined : monthEndOf(startDateStr)));
  const limitDate = options.untilDate ?? defaultUntil;

  const dates: string[] = [];
  if (recurrenceType === 'MONTHLY') {
    const startParts = parseDateParts(startDateStr);
    const monthlyMax = options.occurrenceCount ?? (limitDate ? MAX_RECURRENCE_OCCURRENCES : 6);
    for (let i = 0; i < monthlyMax && dates.length < MAX_RECURRENCE_OCCURRENCES; i += 1) {
      const next = addMonthsClamped(startParts.year, startParts.month, startParts.day, i);
      if (limitDate && next > limitDate) break;
      dates.push(next);
    }
    return dates;
  }

  let current = startDateStr;
  let guard = 0;
  while (dates.length < maxCount && guard < 400) {
    guard += 1;
    if (limitDate && current > limitDate) break;

    if (recurrenceType === 'WEEKDAYS') {
      const p = parseDateParts(current);
      const dow = new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay();
      if (dow >= 1 && dow <= 5) {
        dates.push(current);
      }
      current = addDays(current, 1);
    } else if (recurrenceType === 'DAILY') {
      dates.push(current);
      current = addDays(current, 1);
    } else {
      dates.push(current);
      current = addDays(current, 7);
    }
  }

  if (dates.length === 0) {
    throw new InvalidScheduleDateError(
      'Recurrence rule generated zero valid dates',
    );
  }
  return dates;
}

/**
 * Validates that weekStartStr is a Monday and returns the 7-day Monday..Sunday range.
 */
export function resolveTimetableWeekRange(weekStartStr: string): {
  weekStart: string;
  weekEnd: string;
  dates: string[];
} {
  const { year, month, day } = parseDateParts(weekStartStr);
  const dayOfWeek = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  if (dayOfWeek !== 1) {
    throw new InvalidScheduleDateError(
      'weekStart must be a Monday in YYYY-MM-DD format',
    );
  }

  const dates: string[] = [];
  for (let i = 0; i < 7; i += 1) {
    dates.push(addDays(weekStartStr, i));
  }
  return {
    weekStart: weekStartStr,
    weekEnd: dates[6],
    dates,
  };
}
