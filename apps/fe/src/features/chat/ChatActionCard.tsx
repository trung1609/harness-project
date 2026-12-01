import { ArrowUpRight, CalendarClock, ClipboardCheck, FileText } from 'lucide-react';
import Link from 'next/link';
import { formatDateTimeVi, formatDisplayDate, stripHtmlPreview } from '../tasks/workspace-helpers';
import { PROGRESS_OPTIONS } from '../workspace/ui-tokens';
import type { ChatAction, ChatActionStatus, ChatTaskValues } from './chat-api';

const actionStatusLabels = {
  PENDING: '',
  EXECUTED: 'Đã cập nhật dữ liệu.',
  CANCELLED: 'Đã hủy đề xuất.',
  EXPIRED: 'Đề xuất đã hết hạn. Hãy yêu cầu một đề xuất mới.',
  STALE: 'Công việc đã thay đổi. Hãy yêu cầu một đề xuất mới để xem thông tin hiện tại.',
};

const statusPillConfig: Record<ChatActionStatus, { label: string; className: string }> = {
  PENDING: {
    label: 'Chờ xác nhận',
    className: 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/70 dark:text-blue-300',
  },
  EXECUTED: {
    label: 'Đã lưu',
    className: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300',
  },
  CANCELLED: {
    label: 'Đã hủy',
    className: 'border-slate-200 bg-[var(--surface-subtle)] text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
  },
  EXPIRED: {
    label: 'Hết hạn',
    className: 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/70 dark:text-amber-300',
  },
  STALE: {
    label: 'Cần cập nhật',
    className: 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/70 dark:text-amber-300',
  },
};

function displayTime(time: string | undefined) {
  return time?.replace(/^(\d{2}:\d{2}):00$/u, '$1');
}

const fields = [
  { label: 'Tên công việc', value: (task: ChatTaskValues) => task.title },
  { label: 'Ngày', value: (task: ChatTaskValues) => task.scheduledDate && formatDisplayDate(task.scheduledDate) },
  { label: 'Bắt đầu', value: (task: ChatTaskValues) => displayTime(task.startTime) },
  { label: 'Kết thúc', value: (task: ChatTaskValues) => displayTime(task.endTime) },
  { label: 'Tiến độ', value: (task: ChatTaskValues) => PROGRESS_OPTIONS.find((option) => option.value === task.progress)?.fullLabel },
];

export function ChatActionCard({
  action,
  executedNoteId,
  busy,
  confirmationUncertain,
  onDecision,
  onFollowNote,
  onOpenTimetable,
}: {
  action: ChatAction;
  executedNoteId?: string | null;
  busy: boolean;
  confirmationUncertain: boolean;
  onDecision: (decision: 'confirm' | 'cancel', actionId: string) => void;
  onFollowNote?: () => void;
  onOpenTimetable?: () => void;
}) {
  const creatingTask = action.kind === 'CREATE_TASK';
  const creatingNote = action.kind === 'CREATE_NOTE';
  const schedulePlan = action.kind === 'APPLY_SCHEDULE_PLAN';
  const planItems = action.after.items ?? [];
  const before = action.before;
  const pill = statusPillConfig[action.status];
  const statusLabel = action.status === 'EXECUTED'
    ? creatingNote
      ? 'Đã tạo ghi chú mới.'
      : schedulePlan
        ? 'Đã áp dụng toàn bộ lịch mới.'
        : 'Đã cập nhật danh sách công việc.'
    : actionStatusLabels[action.status];

  const changedRows = before
    ? fields
        .map(({ label, value }) => ({ label, beforeVal: value(before), afterVal: value(action.after) }))
        .filter((row) => row.beforeVal !== row.afterVal)
    : [];
  const rowsToDisplay = before
    ? (changedRows.length > 0
        ? changedRows
        : fields.map(({ label, value }) => ({ label, beforeVal: value(before), afterVal: value(action.after) })).filter((r) => r.beforeVal || r.afterVal))
    : fields.map(({ label, value }) => ({ label, beforeVal: undefined, afterVal: value(action.after) })).filter((r) => r.afterVal);

  return (
    <section aria-label={creatingNote ? 'Đề xuất ghi chú' : schedulePlan ? 'Đề xuất kế hoạch lịch' : 'Đề xuất công việc'} className="rounded-2xl border border-blue-200/80 bg-[var(--surface-card)] p-3.5 shadow-xs dark:border-blue-900/70 dark:bg-slate-900">
      <div className="flex items-start justify-between gap-2">
        <h3 className="flex min-w-0 items-center gap-2 text-xs font-semibold text-slate-900 sm:text-sm dark:text-slate-100">
          <span className="flex size-6 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600 dark:bg-blue-950/70 dark:text-blue-400">
            {creatingNote ? (
              <FileText aria-hidden="true" className="size-3.5" strokeWidth={1.75} />
            ) : schedulePlan ? (
              <CalendarClock aria-hidden="true" className="size-3.5" strokeWidth={1.75} />
            ) : (
              <ClipboardCheck aria-hidden="true" className="size-3.5" strokeWidth={1.75} />
            )}
          </span>
          <span className="truncate">
            {creatingNote
              ? 'Đề xuất tạo ghi chú'
              : schedulePlan
                ? `Kế hoạch sắp xếp (${planItems.length} việc)`
                : creatingTask
                  ? 'Đề xuất tạo công việc'
                  : 'Đề xuất sửa công việc'}
          </span>
        </h3>
        <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium ${pill.className}`}>
          {pill.label}
        </span>
      </div>

      {schedulePlan ? (
        <div className="mt-2.5 space-y-2 border-t border-slate-100 pt-2.5 text-xs text-slate-800 dark:border-slate-800 dark:text-slate-200">
          {action.after.summary && (
            <p className="text-xs text-slate-600 dark:text-slate-300">{action.after.summary}</p>
          )}
          <ul className="max-h-44 space-y-1.5 overflow-y-auto pr-1">
            {planItems.map((item, idx) => (
              <li
                key={`${item.taskId ?? 'new'}-${idx}`}
                className="flex items-start justify-between gap-2 rounded-xl border border-slate-200/80 bg-[var(--surface-subtle)] px-2.5 py-2 dark:border-slate-800 dark:bg-slate-950"
              >
                <div className="min-w-0">
                  <p className="truncate font-semibold text-slate-900 dark:text-slate-100">
                    {item.title}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {formatDisplayDate(item.scheduledDate)} · {displayTime(item.startTime)}–{displayTime(item.endTime)}
                    {item.before?.scheduledDate && (
                      <span className="ml-1 opacity-75">
                        (từ {formatDisplayDate(item.before.scheduledDate)} {displayTime(item.before.startTime)})
                      </span>
                    )}
                  </p>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    item.op === 'CREATE'
                      ? 'bg-blue-100 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300'
                      : 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                  }`}
                >
                  {item.op === 'CREATE' ? 'Mới' : 'Đổi lịch'}
                </span>
              </li>
            ))}
          </ul>
          {onOpenTimetable && action.status === 'PENDING' && (
            <button
              type="button"
              onClick={onOpenTimetable}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:underline dark:text-blue-400"
            >
              <CalendarClock className="h-3.5 w-3.5" strokeWidth={2} />
              Xem trước trực tiếp trên Lưới giờ
            </button>
          )}
        </div>
      ) : creatingNote ? (
        <div className="mt-2.5 space-y-2 border-t border-slate-100 pt-2.5 text-xs text-slate-800 dark:border-slate-800 dark:text-slate-200">
          <div>
            <span className="font-medium text-slate-500 dark:text-slate-400">Tiêu đề: </span>
            <span className="font-semibold wrap-anywhere">{action.after.title ?? '—'}</span>
          </div>
          {action.after.startsAt && (
            <div>
              <span className="font-medium text-slate-500 dark:text-slate-400">Thời gian: </span>
              <span>{formatDateTimeVi(action.after.startsAt)}</span>
            </div>
          )}
          <div>
            <p className="mb-1 font-medium text-slate-500 dark:text-slate-400">Nội dung xem trước:</p>
            <p className="max-h-32 overflow-y-auto rounded-xl bg-[var(--surface-subtle)] p-2.5 leading-relaxed wrap-anywhere whitespace-pre-wrap text-slate-700 dark:bg-slate-950 dark:text-slate-200">
              {stripHtmlPreview(action.after.body ?? '', 1500) || '—'}
            </p>
          </div>
        </div>
      ) : (
        <div className="mt-2.5 border-t border-slate-100 pt-2 dark:border-slate-800">
          {(before?.seriesId || action.after.seriesId) && (
            <p className="mb-2 text-[11px] font-medium text-blue-700 dark:text-blue-300">Chỉ sửa lần xuất hiện này trong chuỗi lặp.</p>
          )}
          {before ? (
            <table className="w-full table-fixed text-left text-xs text-slate-800 dark:text-slate-200">
              <thead className="text-[11px] text-slate-500 dark:text-slate-400">
                <tr>
                  <td className="w-24"><span className="sr-only">Thông tin</span></td>
                  <th scope="col" className="px-2 pb-1 font-medium">Trước</th>
                  <th scope="col" className="px-2 pb-1 font-medium">Sau</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100/80 dark:divide-slate-800/80">
                {rowsToDisplay.map(({ label, beforeVal, afterVal }) => (
                  <tr key={label} className="align-top">
                    <th scope="row" className="w-24 py-1.5 font-medium text-slate-500 dark:text-slate-400">{label}</th>
                    <td className="px-2 py-1.5 text-slate-500 line-through wrap-anywhere dark:text-slate-400">{beforeVal ?? '—'}</td>
                    <td className="px-2 py-1.5 font-medium text-blue-700 wrap-anywhere dark:text-blue-300">{afterVal ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-xs">
              {rowsToDisplay.map(({ label, afterVal }) => (
                <div key={label} className="contents">
                  <dt className="font-medium text-slate-500 dark:text-slate-400">{label}</dt>
                  <dd className="font-medium text-slate-900 wrap-anywhere dark:text-slate-100">{afterVal ?? '—'}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      )}

      {statusLabel && (
        <div role="status" className="mt-2.5 text-xs font-medium text-slate-600 dark:text-slate-300">
          {statusLabel}
        </div>
      )}
      {action.status === 'EXECUTED' && creatingNote && executedNoteId && (
        <Link
          href={`/notes/${encodeURIComponent(executedNoteId)}`}
          onNavigate={onFollowNote}
          className="mt-2 inline-flex items-center gap-1 rounded-lg border border-blue-100 bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700 transition-colors hover:border-blue-200 hover:bg-blue-100/80 dark:border-blue-900/60 dark:bg-blue-950/60 dark:text-blue-300"
        >
          Mở ghi chú vừa tạo
          <ArrowUpRight aria-hidden="true" className="size-3.5" strokeWidth={1.75} />
        </Link>
      )}
      {action.status === 'PENDING' && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => onDecision('confirm', action.id)}
            className="inline-flex h-9 items-center justify-center rounded-xl bg-blue-600 px-3.5 text-xs font-medium text-white transition-colors hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:opacity-50"
          >
            {confirmationUncertain
              ? 'Thử xác nhận lại'
              : creatingNote
                ? 'Xác nhận tạo ghi chú'
                : schedulePlan
                  ? `Áp dụng lịch (${planItems.length} mục)`
                  : creatingTask
                    ? 'Xác nhận tạo'
                    : 'Xác nhận sửa'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onDecision('cancel', action.id)}
            className="inline-flex h-9 items-center justify-center rounded-xl border border-slate-200 bg-[var(--surface-elevated)] px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            Hủy đề xuất
          </button>
        </div>
      )}
    </section>
  );
}
