import { ClipboardCheck } from 'lucide-react';
import { formatDisplayDate } from '../tasks/workspace-helpers';
import { PROGRESS_OPTIONS } from '../workspace/ui-tokens';
import type { ChatAction, ChatTaskValues } from './chat-api';

const actionStatusLabels = {
  PENDING: '',
  EXECUTED: 'Đã cập nhật danh sách công việc.',
  CANCELLED: 'Đã hủy đề xuất.',
  EXPIRED: 'Đề xuất đã hết hạn. Hãy yêu cầu một đề xuất mới.',
  STALE: 'Công việc đã thay đổi. Hãy yêu cầu một đề xuất mới để xem thông tin hiện tại.',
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
  busy,
  confirmationUncertain,
  onDecision,
}: {
  action: ChatAction;
  busy: boolean;
  confirmationUncertain: boolean;
  onDecision: (decision: 'confirm' | 'cancel', actionId: string) => void;
}) {
  const creating = action.kind === 'CREATE_TASK';
  const before = action.before;
  const statusLabel = actionStatusLabels[action.status];

  return (
    <section aria-label="Đề xuất công việc" className="rounded-xl border border-blue-200 bg-white p-3.5 dark:border-blue-900 dark:bg-slate-900">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
        <ClipboardCheck aria-hidden="true" className="size-4 text-blue-600 dark:text-blue-400" strokeWidth={1.75} />
        {creating ? 'Đề xuất tạo công việc' : 'Đề xuất sửa công việc'}
      </h3>
      {(before?.seriesId || action.after.seriesId) && (
        <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300">Chỉ sửa lần xuất hiện này trong chuỗi lặp.</p>
      )}
      <table className="mt-2.5 w-full table-fixed text-left text-xs text-slate-800 dark:text-slate-200">
        {before && (
          <thead className="text-slate-600 dark:text-slate-300">
            <tr>
              <td className="w-24"><span className="sr-only">Thông tin</span></td>
              <th scope="col" className="px-2 pb-1.5 font-medium">Trước</th>
              <th scope="col" className="px-2 pb-1.5 font-medium">Sau</th>
            </tr>
          </thead>
        )}
        <tbody className="divide-y divide-slate-100 border-y border-slate-100 dark:divide-slate-800 dark:border-slate-800">
          {fields.map(({ label, value }) => (
            <tr key={label} className="align-top">
              <th scope="row" className="w-24 py-1.5 font-medium text-slate-600 dark:text-slate-300">{label}</th>
              {before && <td className="px-2 py-1.5 wrap-anywhere">{value(before) ?? '—'}</td>}
              <td className="px-2 py-1.5 wrap-anywhere">{value(action.after) ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div role="status" className={statusLabel ? 'mt-3 text-sm font-medium text-slate-700 dark:text-slate-200' : undefined}>
        {statusLabel}
      </div>
      {action.status === 'PENDING' && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => onDecision('confirm', action.id)}
            className="min-h-10 rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:opacity-50"
          >
            {confirmationUncertain ? 'Thử xác nhận lại' : creating ? 'Xác nhận tạo' : 'Xác nhận sửa'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onDecision('cancel', action.id)}
            className="min-h-10 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Hủy đề xuất
          </button>
        </div>
      )}
    </section>
  );
}
