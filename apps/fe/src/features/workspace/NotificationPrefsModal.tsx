'use client';

import { Bell, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { apiFetch } from '../../lib/api/client';
import { useToast } from '../ui/ToastProvider';

export interface NotificationPrefs {
  dailyDigestEnabled: boolean;
  dailyDigestHourVn: number;
  taskReminderMinutes: 0 | 15 | 30 | 60;
  taskDueReminderMinutes: 0 | 15 | 30 | 60;
}

interface NotificationPrefsModalProps {
  open: boolean;
  onClose: () => void;
}

export function NotificationPrefsModal({
  open,
  onClose,
}: NotificationPrefsModalProps) {
  if (!open) return null;
  return <NotificationPrefsModalContent onClose={onClose} />;
}

function NotificationPrefsModalContent({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const [dailyDigestEnabled, setDailyDigestEnabled] = useState(false);
  const [dailyDigestHourVn, setDailyDigestHourVn] = useState(7);
  const [taskReminderMinutes, setTaskReminderMinutes] = useState<0 | 15 | 30 | 60>(15);
  const [taskDueReminderMinutes, setTaskDueReminderMinutes] = useState<0 | 15 | 30 | 60>(15);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    void apiFetch<NotificationPrefs>('/accounts/me/notification-preferences', {
      method: 'GET',
    })
      .then((prefs) => {
        if (!active) return;
        setDailyDigestEnabled(prefs.dailyDigestEnabled);
        setDailyDigestHourVn(prefs.dailyDigestHourVn);
        setTaskReminderMinutes(prefs.taskReminderMinutes);
        setTaskDueReminderMinutes(prefs.taskDueReminderMinutes ?? 15);
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch<NotificationPrefs>('/accounts/me/notification-preferences', {
        method: 'PUT',
        body: {
          dailyDigestEnabled,
          dailyDigestHourVn,
          taskReminderMinutes,
          taskDueReminderMinutes,
        },
      });
      toast.success('Đã lưu cài đặt nhắc việc qua email.');
      onClose();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Không thể lưu cài đặt.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label="Cài đặt nhắc việc qua Email"
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-in max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-slate-200 bg-[var(--surface-card)] p-4 shadow-xl sm:p-6 dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
            <Bell className="h-4.5 w-4.5 text-blue-600 dark:text-blue-400" strokeWidth={2} />
            Nhắc việc qua Email
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" strokeWidth={1.75} />
          </button>
        </div>

        {loading ? (
          <div className="space-y-3 py-4">
            <div className="h-12 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
            <div className="h-12 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
          </div>
        ) : (
          <form onSubmit={handleSave} className="space-y-4">
            <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/50">
              <input
                type="checkbox"
                checked={dailyDigestEnabled}
                onChange={(e) => setDailyDigestEnabled(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-blue-600"
              />
              <div>
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  Email tóm tắt công việc đầu ngày
                </p>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Tự động liệt kê các việc dự kiến trong ngày gửi tới email của bạn.
                </p>
              </div>
            </label>

            {dailyDigestEnabled && (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Giờ gửi tóm tắt (giờ Việt Nam)
                </label>
                <select
                  value={dailyDigestHourVn}
                  onChange={(e) => setDailyDigestHourVn(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-300 bg-[var(--surface-input)] px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  {[5, 6, 7, 8, 9, 10, 18, 20].map((h) => (
                    <option key={h} value={h}>
                      {String(h).padStart(2, '0')}:00
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Nhắc trước giờ bắt đầu công việc
              </label>
              <select
                value={taskReminderMinutes}
                onChange={(e) =>
                  setTaskReminderMinutes(Number(e.target.value) as 0 | 15 | 30 | 60)
                }
                className="w-full rounded-xl border border-slate-300 bg-[var(--surface-input)] px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value={0}>Tắt nhắc trước giờ</option>
                <option value={15}>Trước 15 phút</option>
                <option value={30}>Trước 30 phút</option>
                <option value={60}>Trước 60 phút</option>
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Nhắc trước giờ hết hạn (nếu chưa hoàn thành)
              </label>
              <select
                value={taskDueReminderMinutes}
                onChange={(e) =>
                  setTaskDueReminderMinutes(
                    Number(e.target.value) as 0 | 15 | 30 | 60,
                  )
                }
                className="w-full rounded-xl border border-slate-300 bg-[var(--surface-input)] px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value={0}>Tắt nhắc trước khi hết hạn</option>
                <option value={15}>Trước 15 phút</option>
                <option value={30}>Trước 30 phút</option>
                <option value={60}>Trước 60 phút</option>
              </select>
            </div>

            <p className="rounded-xl border border-blue-200/70 bg-blue-50/50 px-3 py-2 text-[11px] leading-relaxed text-slate-600 dark:border-blue-900/50 dark:bg-blue-950/30 dark:text-slate-300">
              Hệ thống kiểm tra tự động mỗi 30 giây và gửi email tới địa chỉ tài khoản của bạn nếu công việc chưa ở trạng thái Hoàn thành.
            </p>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {saving ? 'Đang lưu...' : 'Lưu cài đặt'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
