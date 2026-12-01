'use client';

import {
  Archive,
  CalendarDays,
  CheckSquare,
  FileText,
  Moon,
  Plus,
  Search,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { NoteItem } from '../notes/notes-api';
import {
  parseQuickTask,
  type ParsedQuickTask,
} from '../tasks/natural-language-parser';
import type { TaskItem } from '../tasks/tasks-api';
import { formatDisplayDate } from '../tasks/workspace-helpers';

export interface CommandItem {
  id: string;
  group: 'Tạo nhanh' | 'Hành động' | 'Điều hướng' | 'Công việc' | 'Ghi chú';
  title: string;
  subtitle?: string;
  onSelect: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  tasks: TaskItem[];
  notes: NoteItem[];
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onSwitchTab: (tab: 'today' | 'timetable' | 'tasks' | 'notes' | 'archive') => void;
  onCreateTask: () => void;
  onQuickAddTask?: (parsed: ParsedQuickTask) => Promise<void> | void;
  onCreateNote: () => void;
  onSelectTask: (task: TaskItem) => void;
  onOpenNote: (noteId: string) => void;
}

export function CommandPalette(props: CommandPaletteProps) {
  if (!props.open) return null;
  return <CommandPaletteBody {...props} />;
}

function CommandPaletteBody({
  onClose,
  tasks,
  notes,
  theme,
  onToggleTheme,
  onSwitchTab,
  onCreateTask,
  onQuickAddTask,
  onCreateNote,
  onSelectTask,
  onOpenNote,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const id = window.setTimeout(() => inputRef.current?.focus(), 10);
    return () => window.clearTimeout(id);
  }, []);

  const items = useMemo<CommandItem[]>(() => {
    const base: CommandItem[] = [
      {
        id: 'act-create-task',
        group: 'Hành động',
        title: 'Tạo công việc mới',
        subtitle: 'Phím tắt: T',
        onSelect: () => {
          onClose();
          onCreateTask();
        },
      },
      {
        id: 'act-create-note',
        group: 'Hành động',
        title: 'Viết ghi chú mới',
        subtitle: 'Phím tắt: N',
        onSelect: () => {
          onClose();
          onCreateNote();
        },
      },
      {
        id: 'act-theme',
        group: 'Hành động',
        title: theme === 'dark' ? 'Chuyển sang giao diện Sáng' : 'Chuyển sang giao diện Tối',
        onSelect: () => {
          onToggleTheme();
          onClose();
        },
      },
      {
        id: 'nav-today',
        group: 'Điều hướng',
        title: 'Mở tab Hôm nay',
        onSelect: () => {
          onSwitchTab('today');
          onClose();
        },
      },
      {
        id: 'nav-timetable',
        group: 'Điều hướng',
        title: 'Mở tab Lịch tuần',
        onSelect: () => {
          onSwitchTab('timetable');
          onClose();
        },
      },
      {
        id: 'nav-tasks',
        group: 'Điều hướng',
        title: 'Mở tab Công việc',
        onSelect: () => {
          onSwitchTab('tasks');
          onClose();
        },
      },
      {
        id: 'nav-notes',
        group: 'Điều hướng',
        title: 'Mở tab Ghi chú',
        onSelect: () => {
          onSwitchTab('notes');
          onClose();
        },
      },
      {
        id: 'nav-archive',
        group: 'Điều hướng',
        title: 'Mở Kho lưu trữ',
        onSelect: () => {
          onSwitchTab('archive');
          onClose();
        },
      },
      ...tasks.slice(0, 12).map((task) => ({
        id: `task-${task.id}`,
        group: 'Công việc' as const,
        title: task.title,
        subtitle: `${formatDisplayDate(task.scheduledDate)} · ${task.startTime.slice(0, 5)}–${task.endTime.slice(0, 5)}`,
        onSelect: () => {
          onClose();
          onSelectTask(task);
        },
      })),
      ...notes.slice(0, 12).map((note) => ({
        id: `note-${note.id}`,
        group: 'Ghi chú' as const,
        title: note.title,
        subtitle: 'Mở trình soạn thảo ghi chú',
        onSelect: () => {
          onClose();
          onOpenNote(note.id);
        },
      })),
    ];

    const q = query.trim().toLowerCase();
    const parsedQuick = onQuickAddTask ? parseQuickTask(query) : null;
    const quickItem: CommandItem[] = parsedQuick
      ? [
          {
            id: 'act-quick-nlp-task',
            group: 'Tạo nhanh',
            title: `Tạo nhanh: "${parsedQuick.title}"`,
            subtitle: `${formatDisplayDate(parsedQuick.scheduledDate)} · ${parsedQuick.startTime}–${parsedQuick.endTime}${
              parsedQuick.tagNames.length > 0
                ? ` · ${parsedQuick.tagNames.map((t) => `#${t}`).join(' ')}`
                : ''
            }`,
            onSelect: () => {
              onClose();
              void onQuickAddTask?.(parsedQuick);
            },
          },
        ]
      : [];

    if (!q) return base.slice(0, 14);
    const filtered = base.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        (item.subtitle?.toLowerCase().includes(q) ?? false),
    );
    return [...quickItem, ...filtered];
  }, [
    query,
    tasks,
    notes,
    theme,
    onClose,
    onCreateTask,
    onQuickAddTask,
    onCreateNote,
    onToggleTheme,
    onSwitchTab,
    onSelectTask,
    onOpenNote,
  ]);

  function renderIcon(item: CommandItem) {
    if (item.id === 'act-quick-nlp-task' || item.id === 'act-create-task' || item.id === 'act-create-note') {
      return <Plus className="h-4 w-4 text-blue-600 dark:text-blue-400" strokeWidth={2} />;
    }
    if (item.id === 'act-theme') {
      return theme === 'dark' ? (
        <Sun className="h-4 w-4 text-amber-500" strokeWidth={1.75} />
      ) : (
        <Moon className="h-4 w-4 text-blue-600" strokeWidth={1.75} />
      );
    }
    if (item.id === 'nav-today') {
      return <Sparkles className="h-4 w-4 text-blue-600 dark:text-blue-400" strokeWidth={1.75} />;
    }
    if (item.id === 'nav-timetable') {
      return <CalendarDays className="h-4 w-4 text-slate-500" strokeWidth={1.75} />;
    }
    if (item.id === 'nav-archive') {
      return <Archive className="h-4 w-4 text-slate-500" strokeWidth={1.75} />;
    }
    if (item.group === 'Công việc' || item.id === 'nav-tasks') {
      return <CheckSquare className="h-4 w-4 text-blue-600 dark:text-blue-400" strokeWidth={1.75} />;
    }
    return <FileText className="h-4 w-4 text-emerald-600 dark:text-emerald-400" strokeWidth={1.75} />;
  }

  return (
    <div
      className="animate-fade-in fixed inset-0 z-50 flex items-start justify-center bg-slate-900/45 p-3 pt-10 backdrop-blur-xs sm:p-4 sm:pt-20"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label="Tìm kiếm và lệnh nhanh"
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-in w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-[var(--surface-card)] shadow-2xl dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex items-center gap-2.5 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <Search className="h-4.5 w-4.5 text-slate-400" strokeWidth={1.75} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                onClose();
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIndex((i) => Math.min(items.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIndex((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter' && items[activeIndex]) {
                e.preventDefault();
                items[activeIndex].onSelect();
              }
            }}
            placeholder='Tìm kiếm hoặc gõ nhanh: "Học SQL ngày mai 20h-21h30 #hoc-tap"...'
            className="flex-1 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-slate-100"
          />
          <button
            type="button"
            aria-label="Đóng hộp tìm kiếm"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        <ul className="max-h-[65dvh] overflow-y-auto p-2 sm:max-h-80">
          {items.length === 0 ? (
            <li className="px-4 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
              Không tìm thấy kết quả phù hợp.
            </li>
          ) : (
            items.map((item, idx) => (
              <li key={item.id}>
                <button
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={item.onSelect}
                  className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
                    idx === activeIndex
                      ? 'bg-blue-50 text-blue-900 dark:bg-blue-950/60 dark:text-blue-100'
                      : 'text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    {renderIcon(item)}
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{item.title}</p>
                      {item.subtitle && (
                        <p className="truncate text-xs text-slate-400">
                          {item.subtitle}
                        </p>
                      )}
                    </div>
                  </div>
                  <span className="shrink-0 rounded-md border border-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-400 dark:border-slate-700">
                    {item.group}
                  </span>
                </button>
              </li>
            ))
          )}
        </ul>
      </div>
    </div>
  );
}
