import type { TaskDisplayStatus, TaskItem } from './tasks-api';

const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Returns YYYY-MM-DD for the Monday of the current Vietnam calendar week.
 */
export function currentVietnamMonday(now: Date = new Date()): string {
  const vnDate = new Date(now.getTime() + VIETNAM_OFFSET_MS);
  const day = vnDate.getUTCDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(
    Date.UTC(
      vnDate.getUTCFullYear(),
      vnDate.getUTCMonth(),
      vnDate.getUTCDate() + diffToMonday,
    ),
  );
  return monday.toISOString().slice(0, 10);
}

/**
 * Returns YYYY-MM-DD for today in Vietnam time (+07:00).
 */
export function todayVietnamDate(now: Date = new Date()): string {
  return new Date(now.getTime() + VIETNAM_OFFSET_MS).toISOString().slice(0, 10);
}

const WEEKDAY_NAMES = [
  'Chủ Nhật',
  'Thứ 2',
  'Thứ 3',
  'Thứ 4',
  'Thứ 5',
  'Thứ 6',
  'Thứ 7',
];

/**
 * Formats YYYY-MM-DD (or ISO date prefix) into dd/MM/yyyy for display.
 */
export function formatDisplayDate(dateStr: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim());
  if (!match) return dateStr;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

/**
 * Parses a user-entered dd/MM/yyyy (or d/M/yyyy, dd-MM-yyyy, YYYY-MM-DD) date into strict YYYY-MM-DD.
 * Returns null if the calendar date is invalid.
 */
export function parseDisplayDateToIso(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  let day: number;
  let month: number;
  let year: number;

  const viMatch = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(trimmed);
  if (viMatch) {
    day = Number(viMatch[1]);
    month = Number(viMatch[2]);
    year = Number(viMatch[3]);
  } else {
    const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
    if (!isoMatch) return null;
    year = Number(isoMatch[1]);
    month = Number(isoMatch[2]);
    day = Number(isoMatch[3]);
  }

  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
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

/**
 * Formats an ISO timestamp into dd/MM/yyyy HH:mm in Asia/Ho_Chi_Minh (+07:00).
 */
export function formatDateTimeVi(isoStr: string): string {
  const date = new Date(isoStr);
  if (Number.isNaN(date.getTime())) return isoStr;
  const vn = new Date(date.getTime() + VIETNAM_OFFSET_MS);
  const dd = String(vn.getUTCDate()).padStart(2, '0');
  const mm = String(vn.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = vn.getUTCFullYear();
  const hh = String(vn.getUTCHours()).padStart(2, '0');
  const min = String(vn.getUTCMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
}

/**
 * Formats YYYY-MM-DD into Vietnamese weekday and dd/MM/yyyy.
 */
export function formatVietnameseDayLabel(dateStr: string): {
  weekday: string;
  shortDate: string;
} {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return {
    weekday: WEEKDAY_NAMES[dow] ?? '',
    shortDate: formatDisplayDate(dateStr),
  };
}

/**
 * Shifts a YYYY-MM-DD date string by deltaDays.
 */
export function shiftDate(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const next = new Date(Date.UTC(y, m - 1, d) + deltaDays * MS_PER_DAY);
  return next.toISOString().slice(0, 10);
}

export function formatTaskStatusLabel(
  status: TaskDisplayStatus,
  lateDays: number,
): string {
  switch (status) {
    case 'NOT_STARTED':
      return 'Chưa tới giờ';
    case 'TODO':
      return 'Cần làm';
    case 'IN_PROGRESS':
      return 'Đang làm';
    case 'DONE':
      return lateDays > 0 ? `Hoàn thành (trễ ${lateDays} ngày)` : 'Hoàn thành';
    case 'OVERDUE':
      return `Quá hạn ${lateDays} ngày`;
  }
}

export function filterTasksByStatus(
  tasks: TaskItem[],
  statusFilter: TaskDisplayStatus | 'ALL',
): TaskItem[] {
  if (statusFilter === 'ALL') {
    return tasks;
  }
  return tasks.filter((task) => task.displayStatus === statusFilter);
}

/**
 * Returns minutes since midnight in Asia/Ho_Chi_Minh (+07:00).
 */
export function currentVietnamMinutes(now: Date = new Date()): number {
  const vn = new Date(now.getTime() + VIETNAM_OFFSET_MS);
  return vn.getUTCHours() * 60 + vn.getUTCMinutes();
}

/**
 * Converts HH:mm or HH:mm:ss to minutes since midnight.
 */
export function timeToMinutes(hhmm: string): number {
  const parts = hhmm.split(':').map(Number);
  const h = Number.isFinite(parts[0]) ? parts[0] : 0;
  const m = Number.isFinite(parts[1]) ? parts[1] : 0;
  return h * 60 + m;
}

export interface PositionedTimeBlock {
  task: TaskItem;
  col: number;
  totalCols: number;
  topPct: number;
  heightPct: number;
}

/**
 * Lays out overlapping same-day tasks into parallel columns for a 06:00–23:00 grid.
 */
export function layoutOverlappingTasks(
  dayTasks: TaskItem[],
  gridStartHour = 6,
  gridEndHour = 23,
): PositionedTimeBlock[] {
  const startBound = gridStartHour * 60;
  const endBound = gridEndHour * 60;
  const span = Math.max(60, endBound - startBound);

  const sorted = [...dayTasks]
    .map((task) => {
      const s = Math.max(startBound, timeToMinutes(task.startTime));
      const e = Math.min(endBound, Math.max(s + 25, timeToMinutes(task.endTime)));
      return { task, start: s, end: e };
    })
    .filter((item) => item.end > startBound && item.start < endBound)
    .sort((a, b) => a.start - b.start || a.end - b.end);

  const clusters: Array<Array<{ task: TaskItem; start: number; end: number }>> = [];
  let currentCluster: Array<{ task: TaskItem; start: number; end: number }> = [];
  let clusterEnd = -1;

  for (const item of sorted) {
    if (currentCluster.length === 0 || item.start < clusterEnd) {
      currentCluster.push(item);
      clusterEnd = Math.max(clusterEnd, item.end);
    } else {
      clusters.push(currentCluster);
      currentCluster = [item];
      clusterEnd = item.end;
    }
  }
  if (currentCluster.length > 0) {
    clusters.push(currentCluster);
  }

  const placed: PositionedTimeBlock[] = [];
  for (const cluster of clusters) {
    const colEnds: number[] = [];
    const assigned: Array<{
      item: { task: TaskItem; start: number; end: number };
      col: number;
    }> = [];

    for (const item of cluster) {
      let col = colEnds.findIndex((end) => end <= item.start);
      if (col === -1) {
        col = colEnds.length;
        colEnds.push(item.end);
      } else {
        colEnds[col] = item.end;
      }
      assigned.push({ item, col });
    }

    const totalCols = Math.max(1, colEnds.length);
    for (const entry of assigned) {
      placed.push({
        task: entry.item.task,
        col: entry.col,
        totalCols,
        topPct: ((entry.item.start - startBound) / span) * 100,
        heightPct: Math.max(4, ((entry.item.end - entry.item.start) / span) * 100),
      });
    }
  }

  return placed;
}

/**
 * Strips HTML tags and entities to create a clean plain-text note preview.
 */
export function stripHtmlPreview(html: string, maxLen = 140): string {
  const plain = html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
  if (plain.length <= maxLen) return plain;
  return `${plain.slice(0, maxLen - 1).trimEnd()}…`;
}

export interface NoteHeadingItem {
  index: number;
  level: 1 | 2 | 3;
  text: string;
}

/**
 * Extracts H1–H3 headings from rich-text note HTML for the outline panel.
 */
export function extractNoteHeadings(html: string): NoteHeadingItem[] {
  const headings: NoteHeadingItem[] = [];
  const regex = /<h([1-3])\b[^>]*>([\s\S]*?)<\/h\1>/gi;
  let match: RegExpExecArray | null;
  let idx = 0;
  while ((match = regex.exec(html)) !== null) {
    const text = stripHtmlPreview(match[2], 120);
    if (text) {
      headings.push({
        index: idx,
        level: Number(match[1]) as 1 | 2 | 3,
        text,
      });
      idx += 1;
    }
  }
  return headings;
}

/**
 * Computes word count and estimated reading minutes from rich-text note HTML.
 */
export function computeNoteStats(html: string): {
  words: number;
  readingMinutes: number;
} {
  const plain = stripHtmlPreview(html, 100_000);
  if (!plain) return { words: 0, readingMinutes: 0 };
  const words = plain.split(/\s+/).filter(Boolean).length;
  return {
    words,
    readingMinutes: Math.max(1, Math.ceil(words / 200)),
  };
}
