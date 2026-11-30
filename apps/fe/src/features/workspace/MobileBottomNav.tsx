'use client';

import {
  CalendarDays,
  CheckSquare,
  FileText,
  Plus,
  Sparkles,
} from 'lucide-react';

interface MobileBottomNavProps {
  activeTab: string;
  onSelectTab: (tab: 'today' | 'timetable' | 'tasks' | 'notes') => void;
  onQuickCreate: () => void;
}

export function MobileBottomNav({
  activeTab,
  onSelectTab,
  onQuickCreate,
}: MobileBottomNavProps) {
  const navBtn = (
    id: 'today' | 'timetable' | 'tasks' | 'notes',
    label: string,
    Icon: typeof Sparkles,
  ) => {
    const active = activeTab === id;
    return (
      <button
        type="button"
        onClick={() => onSelectTab(id)}
        className={`flex min-w-0 flex-1 flex-col items-center gap-0.5 px-0.5 py-2 text-[10px] font-medium transition-colors sm:text-[11px] ${
          active
            ? 'text-blue-600 dark:text-blue-400'
            : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
        }`}
      >
        <Icon className="h-4.5 w-4.5 shrink-0" strokeWidth={active ? 2.1 : 1.75} />
        <span className="max-w-full truncate">{label}</span>
      </button>
    );
  };

  return (
    <nav
      aria-label="Điều hướng nhanh di động"
      className="fixed inset-x-0 bottom-0 z-30 flex items-center border-t border-slate-200 bg-[var(--surface-card-translucent)] px-2 pb-safe backdrop-blur-md md:hidden dark:border-slate-800 dark:bg-slate-900/95"
    >
      {navBtn('today', 'Hôm nay', Sparkles)}
      {navBtn('timetable', 'Lịch tuần', CalendarDays)}
      <div className="px-1">
        <button
          type="button"
          aria-label="Thêm công việc nhanh"
          onClick={onQuickCreate}
          className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-600 text-white shadow-md shadow-blue-600/30 active:scale-95"
        >
          <Plus className="h-5 w-5" strokeWidth={2.25} />
        </button>
      </div>
      {navBtn('tasks', 'Công việc', CheckSquare)}
      {navBtn('notes', 'Ghi chú', FileText)}
    </nav>
  );
}
