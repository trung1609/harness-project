export interface ParsedQuickTask {
  title: string;
  scheduledDate: string;
  startTime: string;
  endTime: string;
  tagNames: string[];
}

function addDaysIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function isValidIsoDate(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() + 1 !== month ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function formatTime(hour: number, minute: number): string | null {
  if (!Number.isInteger(hour) || !Number.isInteger(minute)) return null;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

function todayVnIso(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

function nextWeekdayIso(baseIso: string, targetIsoDay: number): string {
  // targetIsoDay: 1 (Mon) .. 7 (Sun)
  const [y, m, d] = baseIso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const currentDay = dt.getUTCDay() === 0 ? 7 : dt.getUTCDay();
  const delta = (targetIsoDay - currentDay + 7) % 7;
  return addDaysIso(baseIso, delta === 0 ? 7 : delta);
}

/**
 * Deterministic client-side parser for Vietnamese natural-language quick-add commands.
 * Requires an explicit time range (e.g., "20h-21h30" or "14:00-15:00") so normal search queries never falsely trigger.
 */
export function parseQuickTask(
  rawInput: string,
  now: Date = new Date(),
): ParsedQuickTask | null {
  let text = rawInput.trim();
  if (!text || text.length < 4) return null;

  // 1. Extract #tags
  const tagNames: string[] = [];
  text = text.replace(/(?:^|\s)#([\p{L}\p{N}_-]{1,40})/gu, (_m, tag: string) => {
    tagNames.push(tag.toLowerCase());
    return ' ';
  });

  // 2. Extract explicit time range: "20h-21h30", "8h30 - 10h", "14:00-15:30"
  const timeRangeRegex =
    /(?:^|\s)(\d{1,2})(?:[h:](\d{2})|h)\s*(?:-|–|đến)\s*(\d{1,2})(?:[h:](\d{2})|h)(?=\s|$)/iu;
  const timeMatch = text.match(timeRangeRegex);
  if (!timeMatch) return null;

  const startTime = formatTime(Number(timeMatch[1]), Number(timeMatch[2] ?? '0'));
  const endTime = formatTime(Number(timeMatch[3]), Number(timeMatch[4] ?? '0'));
  if (!startTime || !endTime || startTime >= endTime) return null;
  text = text.replace(timeMatch[0], ' ');

  // 3. Extract optional date token
  const baseToday = todayVnIso(now);
  const baseYear = Number(baseToday.slice(0, 4));
  let scheduledDate = baseToday;

  const explicitDateMatch = text.match(/(?:^|\s)(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?(?=\s|$)/u);
  if (explicitDateMatch) {
    const day = Number(explicitDateMatch[1]);
    const month = Number(explicitDateMatch[2]);
    const year = explicitDateMatch[3] ? Number(explicitDateMatch[3]) : baseYear;
    const valid = isValidIsoDate(year, month, day);
    if (!valid) return null;
    scheduledDate = valid;
    text = text.replace(explicitDateMatch[0], ' ');
  } else if (/(?:^|\s)ngày\s+mai(?=\s|$)/iu.test(text)) {
    scheduledDate = addDaysIso(baseToday, 1);
    text = text.replace(/(?:^|\s)ngày\s+mai(?=\s|$)/iu, ' ');
  } else if (/(?:^|\s)hôm\s+nay(?=\s|$)/iu.test(text)) {
    scheduledDate = baseToday;
    text = text.replace(/(?:^|\s)hôm\s+nay(?=\s|$)/iu, ' ');
  } else if (/(?:^|\s)chủ\s+nhật(?=\s|$)/iu.test(text)) {
    scheduledDate = nextWeekdayIso(baseToday, 7);
    text = text.replace(/(?:^|\s)chủ\s+nhật(?=\s|$)/iu, ' ');
  } else {
    const weekdayMatch = text.match(/(?:^|\s)(?:thứ|t)\s*([2-7])(?=\s|$)/iu);
    if (weekdayMatch) {
      const thu = Number(weekdayMatch[1]);
      scheduledDate = nextWeekdayIso(baseToday, thu - 1);
      text = text.replace(weekdayMatch[0], ' ');
    }
  }

  const title = text.replace(/\s+/gu, ' ').trim();
  if (!title) return null;

  return {
    title,
    scheduledDate,
    startTime,
    endTime,
    tagNames: Array.from(new Set(tagNames)),
  };
}
