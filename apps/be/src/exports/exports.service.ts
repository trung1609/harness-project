import type { Pool } from 'pg';
import { InsightsService } from '../insights/insights.service.js';
import { computeTaskStatus, type TaskProgress } from '../tasks/task-status.js';

function htmlToMarkdown(html: string): string {
  return html
    .replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, '\n# $1\n')
    .replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, '\n## $1\n')
    .replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, '\n### $1\n')
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, '- $1\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function sanitizeNoteBodyForDoc(html: string): string {
  const cleaned = html
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?>[\s\S]*?<\/style>/gi, '')
    .replace(/\son\w+=(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .trim();
  if (!cleaned) return '<p><em>(Trống)</em></p>';
  if (/<[a-z][\s\S]*>/i.test(cleaned)) {
    return cleaned;
  }
  return cleaned
    .split('\n')
    .map((line) => (line ? `<p>${escapeHtml(line)}</p>` : '<p><br/></p>'))
    .join('');
}

function escapeCsvCell(value: string | number): string {
  const text = String(value);
  if (/[",\r\n]/.test(text)) {
    return `"${text.replaceAll('"', '""')}"`;
  }
  return text;
}

function formatViDate(dateStr: string): string {
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000;

function formatViDateTime(input: Date | string): string {
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) return String(input);
  const vn = new Date(date.getTime() + VIETNAM_OFFSET_MS);
  const dd = String(vn.getUTCDate()).padStart(2, '0');
  const mm = String(vn.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = vn.getUTCFullYear();
  const hh = String(vn.getUTCHours()).padStart(2, '0');
  const min = String(vn.getUTCMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
}

function formatStatusVi(
  displayStatus: string,
  lateDays: number,
): string {
  switch (displayStatus) {
    case 'DONE':
      return lateDays > 0 ? `Hoàn thành (trễ ${lateDays} ngày)` : 'Hoàn thành';
    case 'OVERDUE':
      return lateDays > 0 ? `Quá hạn (${lateDays} ngày)` : 'Quá hạn';
    case 'IN_PROGRESS':
      return 'Đang làm';
    case 'NOT_STARTED':
      return 'Chưa tới giờ';
    default:
      return 'Cần làm';
  }
}

function formatProgressVi(progress: TaskProgress): string {
  switch (progress) {
    case 'DONE':
      return 'Đã xong';
    case 'IN_PROGRESS':
      return 'Đang làm';
    default:
      return 'Cần làm';
  }
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function toIcsLocalStamp(dateStr: string, timeStr: string): string {
  const d = dateStr.replaceAll('-', '');
  const t = timeStr.slice(0, 8).replaceAll(':', '').padEnd(6, '0');
  return `${d}T${t}`;
}

function wrapWordDocument(title: string, contentHtml: string): string {
  return `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" lang="vi">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    body { font-family: "Segoe UI", Arial, sans-serif; color: #0f172a; line-height: 1.55; font-size: 11pt; }
    h1 { color: #1d4ed8; font-size: 18pt; margin-bottom: 6pt; }
    h2 { color: #0f172a; font-size: 14pt; margin-top: 16pt; margin-bottom: 6pt; border-bottom: 1px solid #cbd5e1; padding-bottom: 3pt; }
    h3 { color: #1e293b; font-size: 12pt; margin-top: 10pt; margin-bottom: 4pt; }
    p { margin: 4pt 0; }
    table { width: 100%; border-collapse: collapse; margin-top: 8pt; margin-bottom: 12pt; }
    th, td { border: 1px solid #cbd5e1; padding: 6pt 8pt; text-align: left; font-size: 10pt; }
    th { background-color: #eff6ff; color: #1e3a8a; font-weight: 600; }
    .meta { color: #64748b; font-size: 9.5pt; margin-bottom: 10pt; }
    .card { border: 1px solid #e2e8f0; padding: 10pt 12pt; margin-bottom: 12pt; background-color: #f8fafc; }
  </style>
</head>
<body>
${contentHtml}
</body>
</html>`;
}

/**
 * Generates self-service Word (.doc), Excel (.csv), Markdown, JSON, and iCalendar (.ics) exports.
 */
export class ExportsService {
  constructor(private readonly pool: Pool) {}

  async exportNotesJson(ownerId: string) {
    const res = await this.pool.query<{
      id: string;
      title: string;
      body: string;
      starts_at: Date;
      updated_at: Date;
      is_pinned: boolean;
    }>(
      `SELECT id, title, body, starts_at, updated_at, is_pinned
       FROM notes
       WHERE owner_id = $1 AND deleted_at IS NULL
       ORDER BY is_pinned DESC, updated_at DESC`,
      [ownerId],
    );
    return {
      exportedAt: new Date().toISOString(),
      totalNotes: res.rows.length,
      items: res.rows.map((r) => ({
        id: r.id,
        title: r.title,
        body: r.body,
        markdown: htmlToMarkdown(r.body),
        startsAt: r.starts_at,
        updatedAt: r.updated_at,
        isPinned: r.is_pinned,
      })),
    };
  }

  async exportNotesMarkdown(ownerId: string): Promise<string> {
    const data = await this.exportNotesJson(ownerId);
    if (data.items.length === 0) {
      return '# Sổ tay cá nhân\n\nChưa có ghi chú nào.\n';
    }
    return data.items
      .map(
        (n) =>
          `# ${n.title}\n\n_Cập nhật: ${formatViDateTime(n.updatedAt)}_\n\n${n.markdown || '(Trống)'}`,
      )
      .join('\n\n---\n\n');
  }

  async exportNotesWordDoc(ownerId: string): Promise<string> {
    const data = await this.exportNotesJson(ownerId);
    const exportedLabel = formatViDateTime(new Date());
    const sections =
      data.items.length === 0
        ? '<p>Chưa có ghi chú nào.</p>'
        : data.items
            .map((note, idx) => {
              const updatedLabel = formatViDateTime(note.updatedAt);
              return `<div class="card">
                <h2>${idx + 1}. ${escapeHtml(note.title)}${note.isPinned ? ' (Đã ghim)' : ''}</h2>
                <p class="meta">Cập nhật: ${escapeHtml(updatedLabel)}</p>
                ${sanitizeNoteBodyForDoc(note.body)}
              </div>`;
            })
            .join('\n');

    return wrapWordDocument(
      'Sổ tay ghi chú cá nhân',
      `<h1>Sổ tay ghi chú cá nhân</h1>
       <p class="meta">Xuất lúc: ${escapeHtml(exportedLabel)} · Tổng số ghi chú: ${data.totalNotes}</p>
       ${sections}`,
    );
  }

  async exportTasksCsv(ownerId: string): Promise<string> {
    const now = new Date();
    const res = await this.pool.query<{
      id: string;
      title: string;
      scheduled_date: string;
      start_time: string;
      end_time: string;
      progress: TaskProgress;
      completed_at: Date | null;
      focus_minutes: string;
    }>(
      `SELECT t.id,
              t.title,
              TO_CHAR(t.scheduled_date, 'YYYY-MM-DD') AS scheduled_date,
              t.start_time::text AS start_time,
              t.end_time::text AS end_time,
              t.progress,
              t.completed_at,
              ROUND(COALESCE(SUM(fs.duration_seconds), 0) / 60.0)::text AS focus_minutes
       FROM tasks t
       LEFT JOIN task_focus_sessions fs ON fs.task_id = t.id
       WHERE t.owner_id = $1 AND t.deleted_at IS NULL
       GROUP BY t.id
       ORDER BY t.scheduled_date DESC, t.start_time ASC`,
      [ownerId],
    );

    const header = [
      'Ngày thực hiện',
      'Bắt đầu',
      'Kết thúc',
      'Tên công việc',
      'Trạng thái hiện tại',
      'Tiến độ',
      'Phút tập trung',
    ].map(escapeCsvCell);

    const rows = res.rows.map((row) => {
      const status = computeTaskStatus(
        {
          scheduledDate: row.scheduled_date,
          startTime: row.start_time,
          progress: row.progress,
          completedAt: row.completed_at,
        },
        now,
      );
      return [
        formatViDate(row.scheduled_date),
        row.start_time.slice(0, 5),
        row.end_time.slice(0, 5),
        row.title,
        formatStatusVi(status.displayStatus, status.lateDays),
        formatProgressVi(row.progress),
        Number(row.focus_minutes),
      ]
        .map(escapeCsvCell)
        .join(',');
    });

    return `\uFEFF${[header.join(','), ...rows].join('\r\n')}\r\n`;
  }

  async exportProductivityReportDoc(
    ownerId: string,
    range: 'week' | 'month' = 'week',
    now: Date = new Date(),
  ): Promise<string> {
    const insightsService = new InsightsService(this.pool);
    const summary = await insightsService.getInsights(ownerId, range, now);

    const tasksRes = await this.pool.query<{
      title: string;
      scheduled_date: string;
      start_time: string;
      end_time: string;
      progress: TaskProgress;
      completed_at: Date | null;
      focus_minutes: string;
    }>(
      `SELECT t.title,
              TO_CHAR(t.scheduled_date, 'YYYY-MM-DD') AS scheduled_date,
              t.start_time::text AS start_time,
              t.end_time::text AS end_time,
              t.progress,
              t.completed_at,
              ROUND(COALESCE(SUM(fs.duration_seconds), 0) / 60.0)::text AS focus_minutes
       FROM tasks t
       LEFT JOIN task_focus_sessions fs ON fs.task_id = t.id
       WHERE t.owner_id = $1
         AND t.deleted_at IS NULL
         AND t.scheduled_date BETWEEN $2::date AND $3::date
       GROUP BY t.id
       ORDER BY t.scheduled_date ASC, t.start_time ASC`,
      [ownerId, summary.startDate, summary.endDate],
    );

    const taskRowsHtml =
      tasksRes.rows.length === 0
        ? '<tr><td colspan="5">Chưa có công việc nào trong khoảng thời gian này.</td></tr>'
        : tasksRes.rows
            .map((row) => {
              const status = computeTaskStatus(
                {
                  scheduledDate: row.scheduled_date,
                  startTime: row.start_time,
                  progress: row.progress,
                  completedAt: row.completed_at,
                },
                now,
              );
              return `<tr>
                <td>${escapeHtml(formatViDate(row.scheduled_date))}</td>
                <td>${escapeHtml(row.start_time.slice(0, 5))}–${escapeHtml(row.end_time.slice(0, 5))}</td>
                <td>${escapeHtml(row.title)}</td>
                <td>${escapeHtml(formatStatusVi(status.displayStatus, status.lateDays))}</td>
                <td>${Number(row.focus_minutes)} phút</td>
              </tr>`;
            })
            .join('\n');

    const periodLabel = range === 'week' ? '7 ngày qua' : '30 ngày qua';
    return wrapWordDocument(
      `Báo cáo năng suất (${periodLabel})`,
      `<h1>Báo cáo năng suất cá nhân (${escapeHtml(periodLabel)})</h1>
       <p class="meta">Từ ${escapeHtml(formatViDate(summary.startDate))} đến ${escapeHtml(formatViDate(summary.endDate))} (Giờ Việt Nam)</p>
       <h2>1. Tổng quan kết quả</h2>
       <table>
         <tr><th>Chỉ số</th><th>Giá trị</th></tr>
         <tr><td>Tổng số công việc</td><td>${summary.totalTasks} việc</td></tr>
         <tr><td>Đã hoàn thành đúng hạn</td><td>${summary.doneOnTime} việc</td></tr>
         <tr><td>Hoàn thành trễ</td><td>${summary.doneLate} việc</td></tr>
         <tr><td>Đang làm / Chưa làm</td><td>${summary.inProgressCount} đang làm · ${summary.todoCount} chưa làm</td></tr>
         <tr><td>Quá hạn</td><td>${summary.overdueCount} việc</td></tr>
         <tr><td>Tỷ lệ hoàn thành</td><td>${summary.completionRate}%</td></tr>
         <tr><td>Thời gian tập trung Pomodoro</td><td>${summary.totalFocusMinutes} phút (${summary.focusSessionsCount} phiên)</td></tr>
         <tr><td>Ghi chú cập nhật trong kỳ</td><td>${summary.notesUpdatedInRange} ghi chú</td></tr>
         <tr><td>Chuỗi ngày hoàn thành liên tiếp</td><td>${summary.streakDays} ngày</td></tr>
       </table>
       <h2>2. Chi tiết công việc trong kỳ</h2>
       <table>
         <thead>
           <tr>
             <th>Ngày</th>
             <th>Khung giờ</th>
             <th>Tên công việc</th>
             <th>Trạng thái</th>
             <th>Tập trung</th>
           </tr>
         </thead>
         <tbody>
           ${taskRowsHtml}
         </tbody>
       </table>`,
    );
  }

  async exportCalendarIcs(ownerId: string): Promise<string> {
    const res = await this.pool.query<{
      id: string;
      title: string;
      scheduled_date: string;
      start_time: string;
      end_time: string;
      progress: string;
      updated_at: Date;
    }>(
      `SELECT id, title,
              TO_CHAR(scheduled_date, 'YYYY-MM-DD') AS scheduled_date,
              start_time::text AS start_time,
              end_time::text AS end_time,
              progress,
              updated_at
       FROM tasks
       WHERE owner_id = $1 AND deleted_at IS NULL
       ORDER BY scheduled_date ASC, start_time ASC`,
      [ownerId],
    );

    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Personal Notebook//Schedule Export//VI',
      'CALSCALE:GREGORIAN',
      'X-WR-CALNAME:Sổ tay cá nhân',
      'X-WR-TIMEZONE:Asia/Ho_Chi_Minh',
    ];

    for (const row of res.rows) {
      const stamp = new Date(row.updated_at)
        .toISOString()
        .replace(/[-:]/g, '')
        .replace(/\.\d{3}Z$/, 'Z');
      lines.push(
        'BEGIN:VEVENT',
        `UID:${row.id}@personal-notebook`,
        `DTSTAMP:${stamp}`,
        `DTSTART;TZID=Asia/Ho_Chi_Minh:${toIcsLocalStamp(row.scheduled_date, row.start_time)}`,
        `DTEND;TZID=Asia/Ho_Chi_Minh:${toIcsLocalStamp(row.scheduled_date, row.end_time)}`,
        `SUMMARY:${escapeIcsText(row.title)}`,
        `STATUS:${row.progress === 'DONE' ? 'COMPLETED' : 'CONFIRMED'}`,
        'END:VEVENT',
      );
    }

    lines.push('END:VCALENDAR', '');
    return lines.join('\r\n');
  }
}
