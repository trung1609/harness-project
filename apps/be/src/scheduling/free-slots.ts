import { validateSameDaySlot, validateScheduledDate } from '../tasks/task-status.js';
import { addDays } from './vietnam-dates.js';

function vietnamTodayDate(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export interface OccupiedSlot {
  scheduledDate: string;
  startTime: string;
  endTime: string;
}

export interface FreeSlot {
  date: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
}

export interface ComputeFreeSlotsOptions {
  dateFrom: string;
  dateTo: string;
  workStart?: string;
  workEnd?: string;
  minMinutes?: number;
  now?: Date;
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function toHhMm(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function currentVietnamMinutes(now: Date): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  return hour * 60 + minute;
}

/**
 * Computes non-overlapping available time blocks per Vietnam calendar day.
 */
export function computeFreeSlots(
  occupied: OccupiedSlot[],
  options: ComputeFreeSlotsOptions,
): FreeSlot[] {
  const dateFrom = validateScheduledDate(options.dateFrom);
  const dateTo = validateScheduledDate(options.dateTo);
  if (dateFrom > dateTo) {
    throw new Error('dateFrom must be on or before dateTo');
  }

  const workWindow = validateSameDaySlot(
    options.workStart ?? '07:00',
    options.workEnd ?? '22:00',
  );
  const winStart = toMinutes(workWindow.startTime);
  const winEnd = toMinutes(workWindow.endTime);
  const minMinutes = Math.max(15, Math.min(480, Math.round(options.minMinutes ?? 30)));
  const now = options.now ?? new Date();
  const todayVn = vietnamTodayDate(now);
  const nowMinRounded = Math.ceil((currentVietnamMinutes(now) + 5) / 5) * 5;

  const byDate = new Map<string, Array<{ start: number; end: number }>>();
  for (const item of occupied) {
    const start = toMinutes(item.startTime);
    const end = toMinutes(item.endTime);
    if (end <= start) continue;
    const list = byDate.get(item.scheduledDate) ?? [];
    list.push({ start, end });
    byDate.set(item.scheduledDate, list);
  }

  const result: FreeSlot[] = [];
  let cursor = dateFrom;
  for (let guard = 0; guard < 14 && cursor <= dateTo; guard += 1) {
    const dayStart =
      cursor < todayVn
        ? winEnd
        : cursor === todayVn
          ? Math.max(winStart, nowMinRounded)
          : winStart;

    if (dayStart + minMinutes <= winEnd) {
      const intervals = (byDate.get(cursor) ?? [])
        .map((iv) => ({
          start: Math.max(dayStart, iv.start),
          end: Math.min(winEnd, iv.end),
        }))
        .filter((iv) => iv.end > iv.start)
        .sort((a, b) => a.start - b.start || a.end - b.end);

      const merged: Array<{ start: number; end: number }> = [];
      for (const iv of intervals) {
        const last = merged[merged.length - 1];
        if (!last || iv.start > last.end) {
          merged.push({ ...iv });
        } else if (iv.end > last.end) {
          last.end = iv.end;
        }
      }

      let ptr = dayStart;
      for (const busy of merged) {
        if (busy.start - ptr >= minMinutes) {
          result.push({
            date: cursor,
            startTime: toHhMm(ptr),
            endTime: toHhMm(busy.start),
            durationMinutes: busy.start - ptr,
          });
        }
        if (busy.end > ptr) ptr = busy.end;
      }
      if (winEnd - ptr >= minMinutes) {
        result.push({
          date: cursor,
          startTime: toHhMm(ptr),
          endTime: toHhMm(winEnd),
          durationMinutes: winEnd - ptr,
        });
      }
    }

    cursor = addDays(cursor, 1);
  }

  return result;
}
