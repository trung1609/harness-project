import type { TaskDisplayStatus, TaskProgress } from '../tasks/tasks-api';

export function statusBadgeClass(status: TaskDisplayStatus): string {
  switch (status) {
    case 'DONE':
      return 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/60 dark:text-emerald-300';
    case 'OVERDUE':
      return 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/60 dark:text-rose-300';
    case 'IN_PROGRESS':
      return 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900/60 dark:bg-blue-950/60 dark:text-blue-300';
    case 'NOT_STARTED':
      return 'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300';
    case 'TODO':
      return 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/60 dark:bg-amber-950/60 dark:text-amber-300';
  }
}

export function statusAccentBorder(status: TaskDisplayStatus): string {
  switch (status) {
    case 'DONE':
      return 'border-l-emerald-500';
    case 'OVERDUE':
      return 'border-l-rose-500';
    case 'IN_PROGRESS':
      return 'border-l-blue-600';
    case 'NOT_STARTED':
      return 'border-l-slate-300 dark:border-l-slate-600';
    case 'TODO':
      return 'border-l-amber-400';
  }
}

export const PROGRESS_OPTIONS: Array<{
  value: TaskProgress;
  shortLabel: string;
  fullLabel: string;
  activeClass: string;
}> = [
  {
    value: 'TODO',
    shortLabel: 'Chưa',
    fullLabel: 'Cần làm',
    activeClass:
      'bg-amber-100 text-amber-800 ring-1 ring-amber-300 dark:bg-amber-950 dark:text-amber-200 dark:ring-amber-700',
  },
  {
    value: 'IN_PROGRESS',
    shortLabel: 'Đang',
    fullLabel: 'Đang làm',
    activeClass:
      'bg-blue-600 text-white shadow-xs dark:bg-blue-500 dark:text-white',
  },
  {
    value: 'DONE',
    shortLabel: 'Xong',
    fullLabel: 'Hoàn thành',
    activeClass:
      'bg-emerald-600 text-white shadow-xs dark:bg-emerald-500 dark:text-white',
  },
];
