'use client';

import {
  AlertCircle,
  AlertTriangle,
  Archive,
  BarChart3,
  Bell,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  Clock,
  Columns3,
  FileText,
  Filter,
  GripVertical,
  KeyRound,
  LayoutGrid,
  LifeBuoy,
  Link2,
  List,
  LogOut,
  Moon,
  Network,
  Pencil,
  Pin,
  PlayCircle,
  Plus,
  Repeat,
  RotateCcw,
  Search,
  Sparkles,
  Sun,
  Tag,
  Timer,
  Trash2,
  User,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ChangePasswordCard } from '../../features/auth/ChangePasswordCard';
import { createAuthApiClient } from '../../features/auth/auth-api';
import { createAuthWorkflow } from '../../features/auth/auth-state';
import { ChatPanel, type ChatPanelHandle } from '../../features/chat/ChatPanel';
import {
  createInsightsApiClient,
  type FocusPreferencesDto,
  type HabitStatsResponse,
  type InsightsSummary,
} from '../../features/insights/insights-api';
import {
  toServerAmbientSound,
  type AmbientAudioPrefs,
} from '../../features/workspace/ambient-audio';
import { NOTE_TEMPLATES } from '../../features/notes/note-templates';
import {
  createNotesApiClient,
  type KnowledgeGraphEdge,
  type KnowledgeGraphNode,
  type NoteItem,
} from '../../features/notes/notes-api';
import { TagBadge, TAG_COLOR_CLASSES } from '../../features/tags/TagBadge';
import { TagManagerModal } from '../../features/tags/TagManagerModal';
import {
  createTagsApiClient,
  type TagColor,
  type TagItem,
} from '../../features/tags/tags-api';
import type { ParsedQuickTask } from '../../features/tasks/natural-language-parser';
import {
  createTasksApiClient,
  type RecurrenceType,
  type TaskDisplayStatus,
  type TaskItem,
  type TaskProgress,
  type TimetableWeekResponse,
} from '../../features/tasks/tasks-api';
import {
  currentVietnamMonday,
  filterTasksByStatus,
  formatDateTimeVi,
  formatDisplayDate,
  formatTaskStatusLabel,
  formatVietnameseDayLabel,
  shiftDate,
  stripHtmlPreview,
  todayVietnamDate,
} from '../../features/tasks/workspace-helpers';
import { DateInputVi } from '../../features/ui/DateInputVi';
import { useTheme } from '../../features/ui/ThemeProvider';
import { useToast, useToastDnd } from '../../features/ui/ToastProvider';
import { CommandPalette } from '../../features/workspace/CommandPalette';
import {
  FocusTimerWidget,
  type FocusTimerStatus,
} from '../../features/workspace/FocusTimerWidget';
import { InsightsTab } from '../../features/workspace/InsightsTab';
import { KnowledgeGraphView } from '../../features/workspace/KnowledgeGraphView';
import { MobileBottomNav } from '../../features/workspace/MobileBottomNav';
import { NotificationPrefsModal } from '../../features/workspace/NotificationPrefsModal';
import { PaginationControls } from '../../features/workspace/PaginationControls';
import { TaskDetailDrawer } from '../../features/workspace/TaskDetailDrawer';
import {
  TimeBlockingGrid,
  type GhostScheduleProposal,
} from '../../features/workspace/TimeBlockingGrid';
import { TodayFocusTab } from '../../features/workspace/TodayFocusTab';
import { WorkspaceSkeleton } from '../../features/workspace/WorkspaceSkeleton';
import {
  PROGRESS_OPTIONS,
  statusAccentBorder,
  statusBadgeClass,
} from '../../features/workspace/ui-tokens';
import { apiFetch } from '../../lib/api/client';

const authApi = createAuthApiClient();
const authWorkflow = createAuthWorkflow(authApi);
const tasksApi = createTasksApiClient();
const notesApi = createNotesApiClient();
const tagsApi = createTagsApiClient();
const insightsApi = createInsightsApiClient();

type ActiveTab = 'today' | 'timetable' | 'tasks' | 'notes' | 'archive' | 'insights';
type PageSize = 10 | 20 | 30 | 40 | 50;

type DeleteConfirmTarget =
  | { kind: 'task'; id: string; label: string }
  | { kind: 'task_permanent'; id: string; label: string }
  | { kind: 'series_except_week'; seriesId: string; label: string }
  | { kind: 'note'; id: string; label: string }
  | { kind: 'note_permanent'; id: string; label: string }
  | { kind: 'notes_archived_all'; count: number }
  | { kind: 'tasks_archived_all'; count: number };

function remainingArchiveDays(deletedAt?: string | null): number {
  if (!deletedAt) return 30;
  const elapsedMs = Date.now() - new Date(deletedAt).getTime();
  const remaining = Math.ceil(
    (30 * 24 * 60 * 60 * 1000 - elapsedMs) / (24 * 60 * 60 * 1000),
  );
  return Math.max(0, remaining);
}

function WorkspaceContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const toast = useToast();
  const {
    suppressedCount: suppressedToastCount,
    setDndActive: setToastDndActive,
    clearSuppressedCount,
  } = useToastDnd();
  const { theme, toggleTheme } = useTheme();
  const [sessionState, setSessionState] = useState<'checking' | 'ready' | 'revoked'>('checking');
  const queryTab = searchParams.get('tab');
  const tab: ActiveTab =
    queryTab === 'timetable' ||
    queryTab === 'tasks' ||
    queryTab === 'notes' ||
    queryTab === 'archive' ||
    queryTab === 'insights' ||
    queryTab === 'today'
      ? queryTab
      : 'today';

  function setTab(nextTab: ActiveTab) {
    router.replace(`/workspace?tab=${nextTab}`, { scroll: false });
  }

  // Timetable state
  const [weekStart, setWeekStart] = useState<string>(() => currentVietnamMonday());
  const [weekData, setWeekData] = useState<TimetableWeekResponse | null>(null);
  const [timetableMode, setTimetableMode] = useState<'columns' | 'grid'>('columns');
  const [statusFilter, setStatusFilter] = useState<TaskDisplayStatus | 'ALL'>('ALL');
  const todayVn = todayVietnamDate();

  // Create Task Modal
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDate, setTaskDate] = useState<string>(() => todayVietnamDate());
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('10:00');
  const [taskProgress, setTaskProgress] = useState<TaskProgress>('TODO');
  const [recurrenceType, setRecurrenceType] = useState<'NONE' | RecurrenceType>('NONE');
  const [recurrenceCount, setRecurrenceCount] = useState('');
  const [recurrenceUntil, setRecurrenceUntil] = useState('');

  // Edit Task Modal
  const [editingTask, setEditingTask] = useState<TaskItem | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editStartTime, setEditStartTime] = useState('');
  const [editEndTime, setEditEndTime] = useState('');
  const [editWeeklySeries, setEditWeeklySeries] = useState(false);
  const [editSeriesScope, setEditSeriesScope] = useState<'CURRENT' | 'ALL'>('ALL');

  // Tasks list state
  const [tasksPage, setTasksPage] = useState(1);
  const [tasksPageSize, setTasksPageSize] = useState<PageSize>(10);
  const [tasksViewMode, setTasksViewMode] = useState<'list' | 'board'>('list');
  const [taskSearchQuery, setTaskSearchQuery] = useState('');
  const [taskTagFilter, setTaskTagFilter] = useState('');
  const [tasksList, setTasksList] = useState<{ items: TaskItem[]; totalItems: number }>({
    items: [],
    totalItems: 0,
  });

  // Drag & drop state
  const [draggingTask, setDraggingTask] = useState<TaskItem | null>(null);
  const [dragOverDate, setDragOverDate] = useState<string | null>(null);
  const [dragOverProgress, setDragOverProgress] = useState<TaskProgress | null>(null);

  // Notes state
  const [notesPage, setNotesPage] = useState(1);
  const [notesPageSize, setNotesPageSize] = useState<PageSize>(10);
  const [noteSearchQuery, setNoteSearchQuery] = useState('');
  const [noteTagFilter, setNoteTagFilter] = useState('');
  const [notesList, setNotesList] = useState<{ items: NoteItem[]; totalItems: number }>({
    items: [],
    totalItems: 0,
  });

  // Tags, Insights & Focus timer state
  const [tags, setTags] = useState<TagItem[]>([]);
  const [tagManagerOpen, setTagManagerOpen] = useState(false);
  const [tagManagerInitialTagId, setTagManagerInitialTagId] = useState('');
  const [insightsRange, setInsightsRange] = useState<'week' | 'month'>('week');
  const [insightsData, setInsightsData] = useState<InsightsSummary | null>(null);
  const [habitsData, setHabitsData] = useState<HabitStatsResponse | null>(null);
  const [focusPrefs, setFocusPrefs] = useState<FocusPreferencesDto | null>(null);
  const [focusTimerOpen, setFocusTimerOpen] = useState(false);
  const [deepFocusOpen, setDeepFocusOpen] = useState(false);
  const [deepFocusDnd, setDeepFocusDnd] = useState(true);
  const [focusTaskId, setFocusTaskId] = useState('');
  const [focusTimerStatus, setFocusTimerStatus] = useState<FocusTimerStatus>({
    running: false,
    hasStarted: false,
    alarming: false,
    timeText: '25:00',
    mode: 'focus',
  });
  const handleOpenFocusTimer = useCallback(() => {
    setFocusTimerOpen(true);
  }, []);
  const handleEnterDeepFocus = useCallback(() => {
    setDeepFocusDnd(true);
    setToastDndActive(true);
    setDeepFocusOpen(true);
    if (
      typeof document !== 'undefined' &&
      !document.fullscreenElement &&
      typeof document.documentElement.requestFullscreen === 'function'
    ) {
      void document.documentElement.requestFullscreen().catch(() => {});
    }
  }, [setToastDndActive]);
  const handleExitDeepFocus = useCallback(() => {
    setDeepFocusOpen(false);
    setToastDndActive(false);
    clearSuppressedCount();
    if (
      typeof document !== 'undefined' &&
      document.fullscreenElement &&
      typeof document.exitFullscreen === 'function'
    ) {
      void document.exitFullscreen().catch(() => {});
    }
  }, [clearSuppressedCount, setToastDndActive]);

  useEffect(() => {
    const activeDnd = deepFocusOpen && deepFocusDnd;
    setToastDndActive(activeDnd);
    return () => {
      if (activeDnd) {
        setToastDndActive(false);
      }
    };
  }, [deepFocusDnd, deepFocusOpen, setToastDndActive]);
  const [notifPrefsOpen, setNotifPrefsOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);
  const chatPanelRef = useRef<ChatPanelHandle | null>(null);
  const [ghostProposals, setGhostProposals] = useState<GhostScheduleProposal[]>([]);
  const [semanticNoteSearch, setSemanticNoteSearch] = useState(false);
  const [semanticAvailable, setSemanticAvailable] = useState<boolean | null>(null);
  const [graphOpen, setGraphOpen] = useState(false);
  const [graphLoading, setGraphLoading] = useState(false);
  const [graphData, setGraphData] = useState<{
    nodes: KnowledgeGraphNode[];
    edges: KnowledgeGraphEdge[];
  }>({ nodes: [], edges: [] });

  useEffect(() => {
    if (!accountMenuOpen) return;
    function handleOutsidePointer(event: PointerEvent) {
      if (
        accountMenuRef.current &&
        event.target instanceof Node &&
        !accountMenuRef.current.contains(event.target)
      ) {
        setAccountMenuOpen(false);
      }
    }
    function handleEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setAccountMenuOpen(false);
      }
    }
    document.addEventListener('pointerdown', handleOutsidePointer, true);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('pointerdown', handleOutsidePointer, true);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [accountMenuOpen]);

  // Archived notes & tasks state
  const [archivedNotesPage, setArchivedNotesPage] = useState(1);
  const [archivedNotesPageSize, setArchivedNotesPageSize] = useState<PageSize>(10);
  const [archivedTasksPage, setArchivedTasksPage] = useState(1);
  const [archivedTasksPageSize, setArchivedTasksPageSize] = useState<PageSize>(10);
  const [archivedList, setArchivedList] = useState<{ items: NoteItem[]; totalItems: number }>({
    items: [],
    totalItems: 0,
  });
  const [archivedTasksList, setArchivedTasksList] = useState<{
    items: TaskItem[];
    totalItems: number;
  }>({
    items: [],
    totalItems: 0,
  });

  // Detail drawer, command palette & modals
  const [drawerTask, setDrawerTask] = useState<TaskItem | null>(null);
  const [drawerNotes, setDrawerNotes] = useState<NoteItem[]>([]);
  const [drawerLoadingNotes, setDrawerLoadingNotes] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);

  const [linkModalTask, setLinkModalTask] = useState<TaskItem | null>(null);
  const [linkedNotes, setLinkedNotes] = useState<NoteItem[]>([]);
  const [selectedNoteId, setSelectedNoteId] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<DeleteConfirmTarget | null>(null);
  const [restoreTarget, setRestoreTarget] = useState<NoteItem | null>(null);
  const [signOutConfirmOpen, setSignOutConfirmOpen] = useState(false);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);

  const loadTimetable = useCallback(async (targetWeek: string) => {
    const data = await tasksApi.getTimetableWeek(targetWeek);
    setWeekData(data);
  }, []);

  const loadTasks = useCallback(
    async (page: number, pageSize: PageSize, q = '', tagId = '') => {
      const data = await tasksApi.listTasks(page, pageSize, {
        q: q.trim() || undefined,
        tagId: tagId || undefined,
      });
      setTasksList({ items: data.items, totalItems: data.totalItems });
    },
    [],
  );

  const loadNotes = useCallback(
    async (page: number, pageSize: PageSize, q = '', tagId = '', semantic = false) => {
      if (semantic && q.trim() && !tagId) {
        const res = await notesApi.semanticSearchNotes(q.trim(), pageSize);
        setSemanticAvailable(res.semanticEnabled);
        setNotesList({ items: res.items, totalItems: res.items.length });
        return;
      }
      setSemanticAvailable(null);
      const data = await notesApi.listNotes(page, pageSize, {
        q: q.trim() || undefined,
        tagId: tagId || undefined,
      });
      setNotesList({ items: data.items, totalItems: data.totalItems });
    },
    [],
  );

  const loadKnowledgeGraph = useCallback(async () => {
    setGraphLoading(true);
    try {
      const res = await notesApi.getKnowledgeGraph();
      setGraphData(res);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Không thể tải bản đồ tri thức.');
    } finally {
      setGraphLoading(false);
    }
  }, [toast]);

  const loadTags = useCallback(async () => {
    const data = await tagsApi.listTags();
    setTags(data.items);
  }, []);

  const loadArchivedNotes = useCallback(async (page: number, pageSize: PageSize) => {
    const data = await notesApi.listArchivedNotes(page, pageSize);
    setArchivedList({ items: data.items, totalItems: data.totalItems });
  }, []);

  const loadArchivedTasks = useCallback(async (page: number, pageSize: PageSize) => {
    const data = await tasksApi.listArchivedTasks(page, pageSize);
    setArchivedTasksList({ items: data.items, totalItems: data.totalItems });
  }, []);

  const loadInsights = useCallback(async (range: 'week' | 'month') => {
    const [data, habits] = await Promise.all([
      insightsApi.getInsights(range),
      insightsApi.getHabits(90).catch(() => null),
    ]);
    setInsightsData(data);
    if (habits) setHabitsData(habits);
  }, []);

  const loadFocusPrefs = useCallback(async () => {
    try {
      const prefs = await insightsApi.getFocusPreferences();
      setFocusPrefs(prefs);
    } catch {
      // Optional preferences fallback to localStorage.
    }
  }, []);

  useEffect(() => {
    let active = true;
    void authWorkflow.restoreProtectedSession().then(async (result) => {
      if (!active) return;
      if (result.kind === 'session_valid') {
        setSessionState('ready');
        try {
          await Promise.all([
            loadTimetable(weekStart),
            loadTasks(tasksPage, tasksPageSize, taskSearchQuery, taskTagFilter),
            loadNotes(notesPage, notesPageSize, noteSearchQuery, noteTagFilter, semanticNoteSearch),
            loadArchivedNotes(archivedNotesPage, archivedNotesPageSize),
            loadArchivedTasks(archivedTasksPage, archivedTasksPageSize),
            loadTags(),
            loadInsights(insightsRange),
            loadFocusPrefs(),
          ]);
        } catch (err: unknown) {
          if (active) {
            toast.error(err instanceof Error ? err.message : 'Không thể tải dữ liệu.');
          }
        }
      } else {
        setSessionState('revoked');
        router.replace('/login');
      }
    });
    return () => {
      active = false;
    };
  }, [
    archivedNotesPage,
    archivedNotesPageSize,
    archivedTasksPage,
    archivedTasksPageSize,
    insightsRange,
    loadArchivedNotes,
    loadArchivedTasks,
    loadFocusPrefs,
    loadInsights,
    loadNotes,
    loadTags,
    loadTasks,
    loadTimetable,
    noteSearchQuery,
    noteTagFilter,
    notesPage,
    notesPageSize,
    semanticNoteSearch,
    router,
    taskSearchQuery,
    taskTagFilter,
    tasksPage,
    tasksPageSize,
    toast,
    weekStart,
  ]);

  // Proactive silent refresh every 12 minutes
  useEffect(() => {
    if (sessionState !== 'ready') return;
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void authApi.checkProtectedSession().catch(() => {});
      }
    }, 12 * 60 * 1000);
    return () => window.clearInterval(intervalId);
  }, [sessionState]);

  // Trigger throttled email reminder check on Vercel serverless while workspace is open
  useEffect(() => {
    if (sessionState !== 'ready' || (deepFocusOpen && deepFocusDnd)) return;
    const triggerDispatch = () => {
      if (document.visibilityState === 'visible') {
        void apiFetch('/accounts/me/notification-preferences/dispatch', {
          method: 'POST',
        }).catch(() => {});
      }
    };
    triggerDispatch();
    const intervalId = window.setInterval(triggerDispatch, 45_000);
    document.addEventListener('visibilitychange', triggerDispatch);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', triggerDispatch);
    };
  }, [deepFocusDnd, deepFocusOpen, sessionState]);

  const openCreateModalForDate = useCallback(
    (dateStr?: string, presetStart = '09:00', presetEnd = '10:00') => {
      setTaskDate(dateStr ?? todayVn);
      setTaskTitle('');
      setStartTime(presetStart);
      setEndTime(presetEnd);
      setTaskProgress('TODO');
      setRecurrenceType('NONE');
      setRecurrenceCount('');
      setRecurrenceUntil('');
      setCreateModalOpen(true);
    },
    [todayVn],
  );

  // Global keyboard shortcuts (Ctrl/Cmd+K, T, N, ArrowLeft/Right on timetable)
  useEffect(() => {
    if (sessionState !== 'ready') return;
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((v) => !v);
        return;
      }

      const target = e.target as HTMLElement | null;
      const isEditable =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable;
      if (
        isEditable ||
        commandOpen ||
        createModalOpen ||
        editingTask !== null ||
        drawerTask !== null ||
        linkModalTask !== null ||
        deleteTarget !== null
      ) {
        return;
      }

      if (e.key.toLowerCase() === 't' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        openCreateModalForDate();
      } else if (e.key.toLowerCase() === 'n' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        router.push('/notes/new');
      } else if (tab === 'timetable' && e.key === 'ArrowLeft') {
        setWeekStart((w) => shiftDate(w, -7));
      } else if (tab === 'timetable' && e.key === 'ArrowRight') {
        setWeekStart((w) => shiftDate(w, 7));
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    sessionState,
    commandOpen,
    createModalOpen,
    editingTask,
    drawerTask,
    linkModalTask,
    deleteTarget,
    tab,
    router,
    openCreateModalForDate,
  ]);

  const refreshTasksViews = useCallback(async () => {
    await Promise.all([
      loadTimetable(weekStart),
      loadTasks(tasksPage, tasksPageSize, taskSearchQuery, taskTagFilter),
    ]);
  }, [loadTasks, loadTimetable, taskSearchQuery, taskTagFilter, tasksPage, tasksPageSize, weekStart]);

  async function handleCreateTag(
    name: string,
    color: TagColor,
  ): Promise<TagItem | null> {
    try {
      const created = await tagsApi.createTag({ name, color });
      await loadTags();
      toast.success(`Đã tạo thẻ "${name}".`);
      return created;
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Không thể tạo thẻ.');
      return null;
    }
  }

  async function handleAttachNoteTag(noteId: string, tagId: string) {
    try {
      await tagsApi.attachToNote(noteId, tagId);
      await loadNotes(notesPage, notesPageSize, noteSearchQuery, noteTagFilter);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Không thể gắn thẻ vào ghi chú.');
    }
  }

  async function handleDetachNoteTag(noteId: string, tagId: string) {
    try {
      await tagsApi.detachFromNote(noteId, tagId);
      await loadNotes(notesPage, notesPageSize, noteSearchQuery, noteTagFilter);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Không thể gỡ thẻ khỏi ghi chú.');
    }
  }

  async function handleDeleteTag(tagId: string) {
    try {
      await tagsApi.deleteTag(tagId);
      if (taskTagFilter === tagId) setTaskTagFilter('');
      if (noteTagFilter === tagId) setNoteTagFilter('');
      await Promise.all([
        loadTags(),
        refreshTasksViews(),
        loadNotes(notesPage, notesPageSize, noteSearchQuery, noteTagFilter),
      ]);
      toast.success('Đã xóa thẻ.');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Không thể xóa thẻ.');
    }
  }

  async function handleAttachTaskTag(taskId: string, tagId: string) {
    try {
      await tagsApi.attachToTask(taskId, tagId);
      const updated = await tasksApi.getTask(taskId);
      if (drawerTask?.id === taskId) {
        setDrawerTask(updated);
      }
      await refreshTasksViews();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Không thể gắn thẻ.');
    }
  }

  async function handleDetachTaskTag(taskId: string, tagId: string) {
    try {
      await tagsApi.detachFromTask(taskId, tagId);
      const updated = await tasksApi.getTask(taskId);
      if (drawerTask?.id === taskId) {
        setDrawerTask(updated);
      }
      await refreshTasksViews();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Không thể gỡ thẻ.');
    }
  }

  async function handleTogglePinNote(note: NoteItem) {
    try {
      await notesApi.updateNote(note.id, { isPinned: !note.isPinned });
      await loadNotes(notesPage, notesPageSize, noteSearchQuery, noteTagFilter);
      toast.success(!note.isPinned ? 'Đã ghim ghi chú lên đầu.' : 'Đã bỏ ghim ghi chú.');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Không thể ghim ghi chú.');
    }
  }

  async function openTaskDrawer(task: TaskItem) {
    setDrawerTask(task);
    setDrawerLoadingNotes(true);
    try {
      const res = await tasksApi.listTaskNotes(task.id, 1, 50);
      setDrawerNotes(res.items);
    } catch {
      setDrawerNotes([]);
    } finally {
      setDrawerLoadingNotes(false);
    }
  }

  async function handleSignOut() {
    await authApi.signOut();
    router.replace('/login');
  }

  async function handleCreateTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!taskTitle.trim()) {
      toast.error('Vui lòng nhập tên công việc.');
      return;
    }
    if (startTime >= endTime) {
      toast.error('Giờ bắt đầu phải sớm hơn giờ kết thúc trong cùng ngày.');
      return;
    }
    try {
      if (recurrenceType !== 'NONE') {
        const parsedCount = recurrenceCount.trim()
          ? Number(recurrenceCount.trim())
          : undefined;
        await tasksApi.createWeeklySeries({
          title: taskTitle.trim(),
          scheduledDate: taskDate,
          startTime,
          endTime,
          progress: taskProgress,
          recurrenceType,
          untilDate: recurrenceUntil || undefined,
          occurrenceCount:
            parsedCount && Number.isInteger(parsedCount) && parsedCount > 0
              ? parsedCount
              : undefined,
        });
      } else {
        await tasksApi.createTask({
          title: taskTitle.trim(),
          scheduledDate: taskDate,
          startTime,
          endTime,
          progress: taskProgress,
        });
      }
      setCreateModalOpen(false);
      setTaskTitle('');
      toast.success('Đã tạo công việc mới.');
      await refreshTasksViews();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Không thể tạo công việc.');
    }
  }

  function openEditTaskModal(task: TaskItem) {
    setEditingTask(task);
    setEditTitle(task.title);
    setEditDate(task.scheduledDate);
    setEditStartTime(task.startTime.slice(0, 5));
    setEditEndTime(task.endTime.slice(0, 5));
    setEditWeeklySeries(task.seriesId !== null);
    setEditSeriesScope('ALL');
  }

  async function handleSaveEditTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingTask) return;
    if (!editTitle.trim()) {
      toast.error('Vui lòng nhập tên công việc.');
      return;
    }
    if (editStartTime >= editEndTime) {
      toast.error('Giờ bắt đầu phải sớm hơn giờ kết thúc trong cùng ngày.');
      return;
    }
    try {
      const trimmedTitle = editTitle.trim();
      if (editingTask.seriesId === null && editWeeklySeries) {
        await tasksApi.createWeeklySeries({
          title: trimmedTitle,
          scheduledDate: editDate,
          startTime: editStartTime,
          endTime: editEndTime,
        });
        await tasksApi.deleteTask(editingTask.id);
      } else if (editingTask.seriesId !== null && !editWeeklySeries) {
        await tasksApi.createTask({
          title: trimmedTitle,
          scheduledDate: editDate,
          startTime: editStartTime,
          endTime: editEndTime,
          progress: editingTask.progress,
        });
        await tasksApi.deleteSeriesOccurrences(editingTask.seriesId, {
          scope: 'ALL',
        });
      } else if (editingTask.seriesId !== null && editWeeklySeries) {
        await tasksApi.editSeries(
          editingTask.seriesId,
          editingTask.id,
          { scope: editSeriesScope },
          {
            title: trimmedTitle,
            scheduledDate: editDate,
            startTime: editStartTime,
            endTime: editEndTime,
          },
        );
      } else {
        await tasksApi.updateTask(editingTask.id, {
          title: trimmedTitle,
          scheduledDate: editDate,
          startTime: editStartTime,
          endTime: editEndTime,
        });
      }
      setEditingTask(null);
      setDrawerTask(null);
      toast.success('Đã cập nhật công việc.');
      await refreshTasksViews();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Không thể cập nhật công việc.');
    }
  }

  async function handleProgressChange(taskId: string, progress: TaskProgress) {
    try {
      const updated = await tasksApi.setProgress(taskId, progress);
      if (drawerTask?.id === taskId) {
        setDrawerTask(updated);
      }
      toast.success('Đã cập nhật trạng thái.');
      await refreshTasksViews();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Không thể cập nhật trạng thái.');
    }
  }

  async function handleDropTaskOnDate(targetDate: string) {
    const task = draggingTask;
    setDragOverDate(null);
    setDraggingTask(null);
    if (!task || task.scheduledDate === targetDate) return;

    setWeekData((prev) =>
      prev
        ? {
            ...prev,
            tasks: prev.tasks.map((t) =>
              t.id === task.id ? { ...t, scheduledDate: targetDate } : t,
            ),
          }
        : prev,
    );

    try {
      await tasksApi.updateTask(task.id, { scheduledDate: targetDate });
      toast.success(`Đã chuyển "${task.title}" sang ngày ${formatDisplayDate(targetDate)}.`);
      await refreshTasksViews();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Không thể di chuyển công việc.');
      await refreshTasksViews();
    }
  }

  async function handleDropTaskOnProgress(targetProgress: TaskProgress) {
    const task = draggingTask;
    setDragOverProgress(null);
    setDraggingTask(null);
    if (!task || task.progress === targetProgress) return;
    await handleProgressChange(task.id, targetProgress);
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    try {
      if (deleteTarget.kind === 'task') {
        await tasksApi.deleteTask(deleteTarget.id);
        if (drawerTask?.id === deleteTarget.id) {
          setDrawerTask(null);
        }
        await Promise.all([
          refreshTasksViews(),
          loadArchivedTasks(archivedTasksPage, archivedTasksPageSize),
        ]);
        setDeleteTarget(null);
        toast.success('Đã chuyển công việc vào Kho lưu trữ (tự xóa sau 30 ngày).');
        return;
      } else if (deleteTarget.kind === 'task_permanent') {
        await tasksApi.permanentlyDeleteTask(deleteTarget.id);
        await loadArchivedTasks(archivedTasksPage, archivedTasksPageSize);
        setDeleteTarget(null);
        toast.success('Đã xóa vĩnh viễn công việc.');
        return;
      } else if (deleteTarget.kind === 'series_except_week') {
        await tasksApi.deleteSeriesOccurrences(deleteTarget.seriesId, {
          scope: 'EXCEPT_DISPLAYED_WEEK',
          weekStart,
        });
        await refreshTasksViews();
      } else if (deleteTarget.kind === 'note') {
        await notesApi.deleteNote(deleteTarget.id);
        await Promise.all([
          loadNotes(notesPage, notesPageSize, noteSearchQuery, noteTagFilter),
          loadArchivedNotes(archivedNotesPage, archivedNotesPageSize),
        ]);
        setDeleteTarget(null);
        toast.success('Đã chuyển ghi chú vào Kho lưu trữ (tự xóa sau 30 ngày).');
        return;
      } else if (deleteTarget.kind === 'note_permanent') {
        await notesApi.permanentlyDeleteNote(deleteTarget.id);
        await loadArchivedNotes(archivedNotesPage, archivedNotesPageSize);
        setDeleteTarget(null);
        toast.success('Đã xóa vĩnh viễn ghi chú.');
        return;
      } else if (deleteTarget.kind === 'notes_archived_all') {
        const res = await notesApi.permanentlyDeleteAllArchivedNotes();
        setArchivedNotesPage(1);
        await loadArchivedNotes(1, archivedNotesPageSize);
        setDeleteTarget(null);
        toast.success(`Đã xóa vĩnh viễn ${res.deletedCount} ghi chú trong kho lưu trữ.`);
        return;
      } else if (deleteTarget.kind === 'tasks_archived_all') {
        const res = await tasksApi.permanentlyDeleteAllArchivedTasks();
        setArchivedTasksPage(1);
        await loadArchivedTasks(1, archivedTasksPageSize);
        setDeleteTarget(null);
        toast.success(`Đã xóa vĩnh viễn ${res.deletedCount} công việc trong kho lưu trữ.`);
        return;
      }
      setDeleteTarget(null);
      toast.success('Đã xóa thành công.');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Không thể xóa mục đã chọn.');
    }
  }

  async function handleRestoreTask(task: TaskItem) {
    try {
      await tasksApi.restoreTask(task.id);
      await Promise.all([
        refreshTasksViews(),
        loadArchivedTasks(archivedTasksPage, archivedTasksPageSize),
      ]);
      toast.success(`Đã khôi phục công việc "${task.title}".`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Không thể khôi phục công việc.');
    }
  }

  async function handleCreateSubtask(taskId: string, title: string) {
    try {
      await tasksApi.createSubtask(taskId, title);
      const updated = await tasksApi.getTask(taskId);
      if (drawerTask?.id === taskId) setDrawerTask(updated);
      await refreshTasksViews();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Không thể thêm việc con.');
    }
  }

  async function handleToggleSubtask(
    taskId: string,
    subtaskId: string,
    isDone: boolean,
  ) {
    try {
      await tasksApi.updateSubtask(taskId, subtaskId, { isDone });
      const updated = await tasksApi.getTask(taskId);
      if (drawerTask?.id === taskId) setDrawerTask(updated);
      await refreshTasksViews();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Không thể cập nhật việc con.');
    }
  }

  async function handleDeleteSubtask(taskId: string, subtaskId: string) {
    try {
      await tasksApi.deleteSubtask(taskId, subtaskId);
      const updated = await tasksApi.getTask(taskId);
      if (drawerTask?.id === taskId) setDrawerTask(updated);
      await refreshTasksViews();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Không thể xóa việc con.');
    }
  }

  const handleStartFocusSession = useCallback(
    async (taskId?: string | null): Promise<string | null> => {
      try {
        const created = await insightsApi.startFocusSession(taskId ?? null);
        await loadInsights(insightsRange);
        return created.id;
      } catch {
        return null;
      }
    },
    [insightsRange, loadInsights],
  );

  const handleSyncFocusSession = useCallback(
    async (
      sessionId: string,
      durationSeconds: number,
      taskId?: string | null,
    ) => {
      try {
        await insightsApi.updateFocusSession(
          sessionId,
          durationSeconds,
          taskId,
        );
        await loadInsights(insightsRange);
      } catch {
        // Keep timer running smoothly even if a background sync drops
      }
    },
    [insightsRange, loadInsights],
  );

  async function handleCompleteFocusSession(taskId: string, durationMinutes: number) {
    try {
      await insightsApi.recordFocusSession(taskId, durationMinutes);
      await loadInsights(insightsRange);
      toast.success(`Đã lưu ${durationMinutes} phút tập trung!`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Không thể lưu phiên tập trung.');
    }
  }

  const handleSaveAmbientPrefs = useCallback(
    (prefs: AmbientAudioPrefs) => {
      const next: FocusPreferencesDto = {
        dailyFocusGoalMinutes: focusPrefs?.dailyFocusGoalMinutes ?? 120,
        ambientSound: toServerAmbientSound(prefs.mode),
        ambientVolume: prefs.volume,
        playDuringBreak: prefs.playDuringBreak,
      };
      setFocusPrefs(next);
      void insightsApi.updateFocusPreferences(next).catch(() => {
        // localStorage already keeps instant client state.
      });
    },
    [focusPrefs?.dailyFocusGoalMinutes],
  );

  const handleUpdateDailyFocusGoal = useCallback(
    (minutes: number) => {
      const clamped = Math.max(15, Math.min(720, Math.round(minutes)));
      const next: FocusPreferencesDto = {
        dailyFocusGoalMinutes: clamped,
        ambientSound: focusPrefs?.ambientSound ?? 'off',
        ambientVolume: focusPrefs?.ambientVolume ?? 35,
        playDuringBreak: focusPrefs?.playDuringBreak ?? true,
      };
      setFocusPrefs(next);
      void insightsApi.updateFocusPreferences(next).catch(() => {});
    },
    [focusPrefs],
  );

  const todayRecordedFocusMinutes =
    insightsData?.dailyStats.find((d) => d.date === todayVn)?.focusMinutes ??
    habitsData?.heatmap.find((h) => h.date === todayVn)?.focusMinutes ??
    0;

  const handleLoadTaskNotesForFocus = useCallback(async (taskId: string) => {
    const res = await tasksApi.listTaskNotes(taskId, 1, 20);
    return res.items;
  }, []);

  const handleToggleSubtaskForFocus = useCallback(
    async (taskId: string, subtaskId: string, isDone: boolean) => {
      await tasksApi.updateSubtask(taskId, subtaskId, { isDone });
      await refreshTasksViews();
    },
    [refreshTasksViews],
  );

  const handleQuickCreateLinkedNoteForFocus = useCallback(
    async (taskId: string, title: string, body: string) => {
      const safeBody = body
        ? body
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean)
            .map((line) => `<p>${line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`)
            .join('') || '<p></p>'
        : '<p></p>';
      const created = await notesApi.createNote({
        title,
        body: safeBody,
        startsAt: new Date().toISOString(),
      });
      await tasksApi.linkNote(taskId, created.id);
      await loadNotes(notesPage, notesPageSize, noteSearchQuery, noteTagFilter);
      toast.success('Đã tạo và liên kết ghi chú mới.');
      return created;
    },
    [loadNotes, noteSearchQuery, noteTagFilter, notesPage, notesPageSize, toast],
  );

  async function handleRestoreNote(note: NoteItem) {
    try {
      await notesApi.restoreNote(note.id);
      await Promise.all([
        loadNotes(notesPage, notesPageSize),
        loadArchivedNotes(archivedNotesPage, archivedNotesPageSize),
      ]);
      setRestoreTarget(null);
      toast.success(`Đã khôi phục ghi chú "${note.title}".`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Không thể khôi phục ghi chú.');
    }
  }

  async function openLinkNoteModal(task: TaskItem) {
    setLinkModalTask(task);
    setSelectedNoteId('');
    try {
      const res = await tasksApi.listTaskNotes(task.id, 1, 50);
      setLinkedNotes(res.items);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Không thể tải ghi chú đã gắn.');
    }
  }

  async function handleLinkNote() {
    if (!linkModalTask || !selectedNoteId) return;
    try {
      await tasksApi.linkNote(linkModalTask.id, selectedNoteId);
      const res = await tasksApi.listTaskNotes(linkModalTask.id, 1, 50);
      setLinkedNotes(res.items);
      setSelectedNoteId('');
      toast.success('Đã gắn ghi chú.');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Không thể liên kết ghi chú.');
    }
  }

  async function handleUnlinkNote(noteId: string) {
    if (!linkModalTask) return;
    try {
      await tasksApi.unlinkNote(linkModalTask.id, noteId);
      setLinkedNotes((prev) => prev.filter((n) => n.id !== noteId));
      toast.success('Đã gỡ liên kết ghi chú.');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Không thể hủy liên kết ghi chú.');
    }
  }

  async function handleDrawerLinkNote(taskId: string, noteId: string) {
    try {
      await tasksApi.linkNote(taskId, noteId);
      const res = await tasksApi.listTaskNotes(taskId, 1, 50);
      setDrawerNotes(res.items);
      toast.success('Đã gắn ghi chú.');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Không thể gắn ghi chú.');
    }
  }

  async function handleDrawerUnlinkNote(taskId: string, noteId: string) {
    try {
      await tasksApi.unlinkNote(taskId, noteId);
      setDrawerNotes((prev) => prev.filter((n) => n.id !== noteId));
      toast.success('Đã gỡ liên kết ghi chú.');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Không thể gỡ liên kết ghi chú.');
    }
  }

  if (sessionState === 'checking') {
    return <WorkspaceSkeleton />;
  }

  if (sessionState === 'revoked') {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-3 bg-slate-50 p-6 text-sm text-slate-700 dark:bg-slate-950 dark:text-slate-300">
        <p>Phiên đăng nhập đã hết hạn hoặc bị thu hồi.</p>
        <Link href="/login" className="font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400">
          Đăng nhập lại
        </Link>
      </main>
    );
  }

  const weekTasks = weekData?.tasks ?? [];
  const visibleWeekTasks = filterTasksByStatus(weekTasks, statusFilter);
  const visibleListTasks = filterTasksByStatus(tasksList.items, statusFilter);

  const todayTasks = weekTasks.filter((t) => t.scheduledDate === todayVn);
  const overdueTasksMap = new Map<string, TaskItem>();
  for (const t of [...weekTasks, ...tasksList.items]) {
    if (t.displayStatus === 'OVERDUE') {
      overdueTasksMap.set(t.id, t);
    }
  }
  const overdueTasks = Array.from(overdueTasksMap.values());

  const weekTotal = weekTasks.length;
  const weekInProgress = weekTasks.filter((t) => t.displayStatus === 'IN_PROGRESS').length;
  const weekDone = weekTasks.filter((t) => t.displayStatus === 'DONE').length;
  const weekOverdue = weekTasks.filter((t) => t.displayStatus === 'OVERDUE').length;

  return (
    <div className="min-h-screen bg-slate-50 pb-24 md:pb-8 dark:bg-slate-950">
      {/* Top sticky header */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-[var(--surface-card-translucent)] backdrop-blur-sm dark:border-slate-800 dark:bg-slate-900/95">
        <div className="mx-auto flex max-w-screen-2xl items-center justify-between gap-2 px-3 py-3 sm:px-6 sm:py-3.5">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm shadow-blue-600/20">
              <BookOpen className="h-4.5 w-4.5" strokeWidth={1.75} />
            </span>
            <div className="min-w-0">
              <span className="block truncate text-sm font-semibold tracking-tight text-slate-900 sm:text-base dark:text-slate-100">
                <span className="sm:hidden">Sổ tay cá nhân</span>
                <span className="hidden sm:inline">Không gian làm việc cá nhân</span>
              </span>
              <span className="hidden text-xs text-slate-500 sm:block dark:text-slate-400">
                Lịch tuần &amp; ghi chú theo giờ Việt Nam
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              aria-label="Tìm kiếm nhanh (Ctrl+K)"
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-medium text-slate-600 transition-colors hover:border-blue-300 hover:bg-[var(--surface-elevated)] dark:hover:bg-slate-700 sm:px-3 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-blue-700"
            >
              <Search className="h-3.5 w-3.5 text-slate-400" strokeWidth={1.75} />
              <span className="hidden lg:inline">Tìm nhanh...</span>
              <kbd className="hidden rounded border border-slate-200 bg-[var(--surface-card)] px-1.5 py-0.5 text-[10px] font-semibold text-slate-400 lg:inline dark:border-slate-700 dark:bg-slate-900">
                Ctrl K
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => openCreateModalForDate()}
              className="hidden items-center gap-1.5 whitespace-nowrap rounded-lg bg-blue-600 px-3 py-2 text-xs font-medium text-white shadow-sm shadow-blue-600/20 transition-all hover:bg-blue-700 active:scale-[0.98] sm:inline-flex sm:px-3.5 sm:text-sm"
            >
              <Plus className="h-4 w-4 shrink-0" strokeWidth={2} />
              <span>Thêm công việc</span>
            </button>

            <button
              type="button"
              onClick={() => setFocusTimerOpen((v) => !v)}
              aria-label="Mở đồng hồ Pomodoro"
              title="Đồng hồ tập trung Pomodoro"
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors ${
                focusTimerStatus.alarming
                  ? 'border-amber-400 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                  : focusTimerOpen || focusTimerStatus.running
                    ? 'border-blue-300 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300'
                    : 'border-slate-200 bg-[var(--surface-card)] text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
              }`}
            >
              {focusTimerStatus.running && (
                <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-emerald-500" />
              )}
              {focusTimerStatus.alarming && (
                <span className="h-2 w-2 shrink-0 animate-ping rounded-full bg-amber-500" />
              )}
              <Timer className="h-4 w-4 text-blue-600 dark:text-blue-400" strokeWidth={1.75} />
              {focusTimerStatus.alarming ? (
                <span className="font-semibold">Hết giờ!</span>
              ) : focusTimerStatus.running || focusTimerStatus.hasStarted ? (
                <span className="font-mono font-semibold">{focusTimerStatus.timeText}</span>
              ) : (
                <span className="hidden lg:inline">Pomodoro</span>
              )}
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Chuyển sang chế độ sáng' : 'Chuyển sang chế độ tối'}
              title={theme === 'dark' ? 'Chế độ sáng' : 'Chế độ tối'}
              className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-[var(--surface-card)] p-2 text-slate-600 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4 text-amber-400" strokeWidth={1.75} />
              ) : (
                <Moon className="h-4 w-4" strokeWidth={1.75} />
              )}
            </button>

            {/* Unified account & settings menu across desktop and mobile */}
            <div ref={accountMenuRef} className="relative">
              <button
                type="button"
                aria-label="Mở menu tài khoản"
                aria-expanded={accountMenuOpen}
                onClick={() => setAccountMenuOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-[var(--surface-card)] p-2 text-xs font-medium text-slate-700 transition-colors hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700 sm:px-3 sm:py-2 sm:text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-blue-800 dark:hover:bg-blue-950/60 dark:hover:text-blue-300"
              >
                <User className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" strokeWidth={1.75} />
                <span className="hidden lg:inline">Tài khoản</span>
                <ChevronDown className="hidden h-3.5 w-3.5 text-slate-400 sm:inline" strokeWidth={2} />
              </button>

              {accountMenuOpen && (
                  <div className="animate-modal-in absolute right-0 z-30 mt-2 w-56 overflow-hidden rounded-xl border border-slate-200 bg-[var(--surface-card)] p-1.5 shadow-xl dark:border-slate-700 dark:bg-slate-900">
                    <div className="md:hidden">
                      <button
                        type="button"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          setTab('insights');
                        }}
                        className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors ${
                          tab === 'insights'
                            ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                            : 'text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800'
                        }`}
                      >
                        <BarChart3 className="h-4 w-4 text-blue-600 dark:text-blue-400" strokeWidth={1.75} />
                        Thống kê
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          setTab('archive');
                        }}
                        className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors ${
                          tab === 'archive'
                            ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                            : 'text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800'
                        }`}
                      >
                        <span className="inline-flex items-center gap-2">
                          <Archive className="h-4 w-4 text-slate-500 dark:text-slate-400" strokeWidth={1.75} />
                          Kho lưu trữ
                        </span>
                        {archivedList.totalItems + archivedTasksList.totalItems > 0 && (
                          <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            {archivedList.totalItems + archivedTasksList.totalItems}
                          </span>
                        )}
                      </button>
                      <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        setNotifPrefsOpen(true);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <Bell className="h-4 w-4 text-blue-600 dark:text-blue-400" strokeWidth={1.75} />
                      Nhắc việc qua Email
                    </button>
                    <Link
                      href="/support"
                      onClick={() => setAccountMenuOpen(false)}
                      className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <LifeBuoy className="h-4 w-4 text-blue-600 dark:text-blue-400" strokeWidth={1.75} />
                      Hỗ trợ &amp; báo lỗi
                    </Link>
                    <button
                      type="button"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        setChangePasswordOpen(true);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <KeyRound className="h-4 w-4 text-slate-500 dark:text-slate-400" strokeWidth={1.75} />
                      Đổi mật khẩu
                    </button>
                    <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                    <button
                      type="button"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        setSignOutConfirmOpen(true);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/50"
                    >
                      <LogOut className="h-4 w-4" strokeWidth={1.75} />
                      Đăng xuất
                    </button>
                  </div>
              )}
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full min-w-0 max-w-screen-2xl overflow-x-clip px-3 pt-4 pb-24 sm:px-6 sm:pt-7 md:pb-7">
        {/* Desktop tabs & task filter */}
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 sm:mb-6">
          <div className="hidden max-w-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:block">
            <div className="inline-flex min-w-max rounded-xl border border-slate-200 bg-[var(--surface-card)] p-1 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <button
                type="button"
                onClick={() => setTab('today')}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-medium transition-all sm:px-4 sm:text-sm ${
                  tab === 'today'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100'
                }`}
              >
                <Sparkles className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                Hôm nay
              </button>
              <button
                type="button"
                onClick={() => setTab('timetable')}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-medium transition-all sm:px-4 sm:text-sm ${
                  tab === 'timetable'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100'
                }`}
              >
                <CalendarDays className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                Lịch tuần
              </button>
              <button
                type="button"
                onClick={() => setTab('tasks')}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-medium transition-all sm:px-4 sm:text-sm ${
                  tab === 'tasks'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100'
                }`}
              >
                <CheckSquare className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                Công việc
              </button>
              <button
                type="button"
                onClick={() => setTab('notes')}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-medium transition-all sm:px-4 sm:text-sm ${
                  tab === 'notes'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100'
                }`}
              >
                <FileText className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                Ghi chú
              </button>
              <button
                type="button"
                onClick={() => setTab('archive')}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-medium transition-all sm:px-4 sm:text-sm ${
                  tab === 'archive'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100'
                }`}
              >
                <Archive className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                Kho lưu trữ
                {archivedList.totalItems + archivedTasksList.totalItems > 0 && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold ${
                      tab === 'archive'
                        ? 'bg-blue-500 text-white'
                        : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {archivedList.totalItems + archivedTasksList.totalItems}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setTab('insights')}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-medium transition-all sm:px-4 sm:text-sm ${
                  tab === 'insights'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100'
                }`}
              >
                <BarChart3 className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                Thống kê
              </button>
            </div>
          </div>

          {(tab === 'archive' || tab === 'insights') && (
            <div className="flex w-full items-center justify-between gap-2 md:hidden">
              <div className="inline-flex rounded-xl border border-slate-200 bg-[var(--surface-card)] p-1 dark:border-slate-800 dark:bg-slate-900">
                <button
                  type="button"
                  onClick={() => setTab('insights')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ${
                    tab === 'insights'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <BarChart3 className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Thống kê
                </button>
                <button
                  type="button"
                  onClick={() => setTab('archive')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ${
                    tab === 'archive'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Archive className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Kho lưu trữ
                </button>
              </div>
              <button
                type="button"
                onClick={() => setTab('today')}
                className="text-xs font-medium text-blue-600 dark:text-blue-400"
              >
                Về Hôm nay
              </button>
            </div>
          )}

          {(tab === 'timetable' || tab === 'tasks') && (
            <div className="flex w-full items-center gap-2 sm:w-auto">
              <Filter className="h-4 w-4 shrink-0 text-slate-400" strokeWidth={1.75} />
              <select
                aria-label="Lọc trạng thái"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as TaskDisplayStatus | 'ALL')}
                className="w-full rounded-lg border border-slate-200 bg-[var(--surface-card)] px-3 py-2 text-sm text-slate-700 focus:border-blue-600 focus:outline-none sm:w-auto dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <option value="ALL">Tất cả trạng thái</option>
                <option value="NOT_STARTED">Chưa tới giờ</option>
                <option value="TODO">Cần làm</option>
                <option value="IN_PROGRESS">Đang làm</option>
                <option value="DONE">Hoàn thành</option>
                <option value="OVERDUE">Quá hạn</option>
              </select>
            </div>
          )}
        </div>

        {/* KPI summary strip scoped to schedule & task tabs */}
        {(tab === 'today' || tab === 'timetable' || tab === 'tasks') && (
          <section className="mb-5 grid grid-cols-2 gap-2.5 sm:mb-6 sm:grid-cols-4 sm:gap-3.5">
            <div className="flex min-w-0 items-center gap-2.5 rounded-xl border border-slate-200 bg-[var(--surface-card)] p-3 transition-shadow hover:shadow-sm sm:gap-3 sm:p-3.5 dark:border-slate-800 dark:bg-slate-900">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600 sm:h-10 sm:w-10 dark:bg-blue-950/60 dark:text-blue-400">
                <CalendarDays className="h-4.5 w-4.5 sm:h-5 sm:w-5" strokeWidth={1.75} />
              </span>
              <div className="min-w-0">
                <p className="truncate text-xs font-medium text-slate-500 dark:text-slate-400">Trong tuần</p>
                <p className="text-base font-semibold text-slate-900 sm:text-lg dark:text-slate-100">{weekTotal}</p>
              </div>
            </div>
            <div className="flex min-w-0 items-center gap-2.5 rounded-xl border border-slate-200 bg-[var(--surface-card)] p-3 transition-shadow hover:shadow-sm sm:gap-3 sm:p-3.5 dark:border-slate-800 dark:bg-slate-900">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600 sm:h-10 sm:w-10 dark:bg-blue-950/60 dark:text-blue-400">
                <PlayCircle className="h-4.5 w-4.5 sm:h-5 sm:w-5" strokeWidth={1.75} />
              </span>
              <div className="min-w-0">
                <p className="truncate text-xs font-medium text-slate-500 dark:text-slate-400">Đang làm</p>
                <p className="text-base font-semibold text-slate-900 sm:text-lg dark:text-slate-100">{weekInProgress}</p>
              </div>
            </div>
            <div className="flex min-w-0 items-center gap-2.5 rounded-xl border border-slate-200 bg-[var(--surface-card)] p-3 transition-shadow hover:shadow-sm sm:gap-3 sm:p-3.5 dark:border-slate-800 dark:bg-slate-900">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 sm:h-10 sm:w-10 dark:bg-emerald-950/60 dark:text-emerald-400">
                <CheckCircle2 className="h-4.5 w-4.5 sm:h-5 sm:w-5" strokeWidth={1.75} />
              </span>
              <div className="min-w-0">
                <p className="truncate text-xs font-medium text-slate-500 dark:text-slate-400">Hoàn thành</p>
                <p className="text-base font-semibold text-slate-900 sm:text-lg dark:text-slate-100">{weekDone}</p>
              </div>
            </div>
            <div className="flex min-w-0 items-center gap-2.5 rounded-xl border border-slate-200 bg-[var(--surface-card)] p-3 transition-shadow hover:shadow-sm sm:gap-3 sm:p-3.5 dark:border-slate-800 dark:bg-slate-900">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-rose-50 text-rose-600 sm:h-10 sm:w-10 dark:bg-rose-950/60 dark:text-rose-400">
                <AlertCircle className="h-4.5 w-4.5 sm:h-5 sm:w-5" strokeWidth={1.75} />
              </span>
              <div className="min-w-0">
                <p className="truncate text-xs font-medium text-slate-500 dark:text-slate-400">Quá hạn</p>
                <p className="text-base font-semibold text-slate-900 sm:text-lg dark:text-slate-100">{weekOverdue}</p>
              </div>
            </div>
          </section>
        )}

        {/* TAB 0: TODAY FOCUS */}
        {tab === 'today' && (
          <TodayFocusTab
            todayTasks={todayTasks}
            overdueTasks={overdueTasks}
            recentNotes={notesList.items}
            onQuickCreateTask={(dateStr) => openCreateModalForDate(dateStr)}
            onProgressChange={handleProgressChange}
            onSelectTask={(task) => void openTaskDrawer(task)}
            onGoToTimetable={() => setTab('timetable')}
            onGoToNotes={() => setTab('notes')}
          />
        )}

        {/* TAB 1: TIMETABLE */}
        {tab === 'timetable' && (
          <div className="space-y-5">
            <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-[var(--surface-card)] px-4 py-3.5 sm:px-5 sm:py-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex min-w-0 items-center gap-2">
                <Sparkles className="h-4.5 w-4.5 shrink-0 text-blue-600 dark:text-blue-400" strokeWidth={1.75} />
                <h1 className="text-sm font-semibold text-slate-900 sm:text-base dark:text-slate-100">
                  Tuần {formatDisplayDate(weekStart)} →{' '}
                  {formatDisplayDate(weekData?.weekEnd ?? shiftDate(weekStart, 6))}
                </h1>
              </div>

              <div className="flex w-full flex-wrap items-center justify-between gap-2 sm:w-auto sm:justify-end">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-800">
                    <button
                      type="button"
                      onClick={() => setTimetableMode('columns')}
                      className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                        timetableMode === 'columns'
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100'
                      }`}
                    >
                      <Columns3 className="h-3.5 w-3.5" strokeWidth={1.75} />
                      Cột ngày
                    </button>
                    <button
                      type="button"
                      onClick={() => setTimetableMode('grid')}
                      className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                        timetableMode === 'grid'
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100'
                      }`}
                    >
                      <LayoutGrid className="h-3.5 w-3.5" strokeWidth={1.75} />
                      Lưới giờ
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      const dates = weekData?.dates ?? [];
                      const rangeText =
                        dates.length >= 2
                          ? `từ ${formatDisplayDate(dates[0])} đến ${formatDisplayDate(dates[dates.length - 1])}`
                          : 'trong tuần này';
                      chatPanelRef.current?.openWithPrompt(
                        `Kiểm tra công việc quá hạn và đề xuất sắp xếp lại vào khoảng trống ${rangeText} (nếu không có việc quá hạn hãy liệt kê các khung giờ trống nổi bật).`,
                      );
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-medium text-blue-700 transition-colors hover:bg-blue-100 sm:px-3 dark:border-blue-900/60 dark:bg-blue-950/60 dark:text-blue-300"
                  >
                    <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} />
                    Lập lịch AI
                  </button>
                </div>

                <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50/70 p-0.5 dark:border-slate-700 dark:bg-slate-800/70">
                  <button
                    type="button"
                    aria-label="Tuần trước"
                    onClick={() => setWeekStart((w) => shiftDate(w, -7))}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-[var(--surface-card)] dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    <ChevronLeft className="h-4 w-4" strokeWidth={1.75} />
                    <span className="hidden lg:inline">Tuần trước</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setWeekStart(currentVietnamMonday())}
                    className="rounded-md bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700 transition-colors hover:bg-blue-100 dark:bg-blue-950/70 dark:text-blue-300"
                  >
                    Tuần này
                  </button>
                  <button
                    type="button"
                    aria-label="Tuần sau"
                    onClick={() => setWeekStart((w) => shiftDate(w, 7))}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-[var(--surface-card)] dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    <span className="hidden lg:inline">Tuần sau</span>
                    <ChevronRight className="h-4 w-4" strokeWidth={1.75} />
                  </button>
                </div>
              </div>
            </section>

            {timetableMode === 'grid' ? (
              <TimeBlockingGrid
                dates={weekData?.dates ?? []}
                tasks={visibleWeekTasks}
                ghostProposals={ghostProposals}
                onClickSlot={(dateStr, sTime, eTime) =>
                  openCreateModalForDate(dateStr, sTime, eTime)
                }
                onSelectTask={(task) => void openTaskDrawer(task)}
              />
            ) : (
              <div className="w-full max-w-full">
                <section className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
                  {(weekData?.dates ?? []).map((dateStr) => {
                    const dayTasks = visibleWeekTasks.filter(
                      (t) => t.scheduledDate === dateStr,
                    );
                    const { weekday, shortDate } = formatVietnameseDayLabel(dateStr);
                    const isToday = dateStr === todayVn;

                    return (
                      <div
                        key={dateStr}
                        onDragOver={(e) => {
                          e.preventDefault();
                          e.dataTransfer.dropEffect = 'move';
                          if (draggingTask && draggingTask.scheduledDate !== dateStr) {
                            setDragOverDate(dateStr);
                          }
                        }}
                        onDragEnter={(e) => {
                          e.preventDefault();
                          if (draggingTask && draggingTask.scheduledDate !== dateStr) {
                            setDragOverDate(dateStr);
                          }
                        }}
                        onDragLeave={(e) => {
                          if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                            setDragOverDate((prev) => (prev === dateStr ? null : prev));
                          }
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          void handleDropTaskOnDate(dateStr);
                        }}
                        className={`flex min-w-0 min-h-[120px] flex-col rounded-xl border bg-[var(--surface-card)] p-3.5 transition-all md:min-h-[240px] dark:bg-slate-900 ${
                          dragOverDate === dateStr
                            ? 'border-blue-500 bg-blue-50/50 ring-2 ring-blue-400/50 dark:bg-blue-950/30'
                            : isToday
                              ? 'border-blue-500 bg-blue-50/20 ring-2 ring-blue-100 dark:bg-blue-950/20 dark:ring-blue-900/50'
                              : 'border-slate-200 hover:border-slate-300 dark:border-slate-800 dark:hover:border-slate-700'
                        }`}
                      >
                        <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2.5 dark:border-slate-800">
                          <div>
                            <p
                              className={`flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap ${
                                isToday
                                  ? 'text-blue-700 dark:text-blue-300'
                                  : 'text-slate-900 dark:text-slate-100'
                              }`}
                            >
                              {weekday}
                              {isToday && (
                                <span className="rounded bg-blue-600 px-1.5 py-0.5 text-[10px] font-medium text-white">
                                  Hôm nay
                                </span>
                              )}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">{shortDate}</p>
                          </div>
                          <button
                            type="button"
                            aria-label={`Thêm việc ngày ${shortDate}`}
                            onClick={() => openCreateModalForDate(dateStr)}
                            className="flex h-6 w-6 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-blue-950/60 dark:hover:text-blue-400"
                          >
                            <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                          </button>
                        </div>

                        {dayTasks.length === 0 ? (
                          <div
                            className={`flex flex-1 flex-col items-center justify-center rounded-lg border border-dashed p-3 text-center transition-colors ${
                              dragOverDate === dateStr
                                ? 'border-blue-400 bg-blue-50/70 dark:bg-blue-950/40'
                                : 'border-slate-200 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-950/40'
                            }`}
                          >
                            <p className="text-xs text-slate-400">
                              {dragOverDate === dateStr ? 'Thả công việc vào đây' : 'Không có lịch'}
                            </p>
                          </div>
                        ) : (
                          <ul className="space-y-2.5">
                            {dayTasks.map((task) => (
                              <li
                                key={task.id}
                                draggable
                                onDragStart={(e) => {
                                  setDraggingTask(task);
                                  e.dataTransfer.effectAllowed = 'move';
                                  e.dataTransfer.setData('text/plain', task.id);
                                }}
                                onDragEnd={() => {
                                  setDraggingTask(null);
                                  setDragOverDate(null);
                                  setDragOverProgress(null);
                                }}
                                className={`group cursor-grab rounded-lg border border-slate-200 border-l-4 active:cursor-grabbing dark:border-slate-800 dark:bg-slate-900/90 ${statusAccentBorder(
                                  task.displayStatus,
                                )} bg-[var(--surface-card)] p-3 text-xs shadow-2xs transition-all hover:-translate-y-0.5 hover:shadow-md ${
                                  draggingTask?.id === task.id ? 'opacity-50 ring-2 ring-blue-400' : ''
                                }`}
                              >
                                <div className="flex items-start justify-between gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => void openTaskDrawer(task)}
                                    className="flex min-w-0 flex-1 items-start gap-1 text-left"
                                  >
                                    <GripVertical
                                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-300 transition-colors group-hover:text-slate-400 dark:text-slate-600"
                                      strokeWidth={1.75}
                                    />
                                    <p className="min-w-0 break-words font-semibold leading-snug text-slate-900 hover:text-blue-600 dark:text-slate-100 dark:hover:text-blue-400">
                                      {task.title}
                                    </p>
                                  </button>
                                  <div className="flex shrink-0 items-center gap-0.5">
                                    <button
                                      type="button"
                                      aria-label="Sửa công việc"
                                      onClick={() => openEditTaskModal(task)}
                                      className="rounded p-1 text-slate-400 transition-colors hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-blue-950/60"
                                    >
                                      <Pencil className="h-3 w-3" strokeWidth={1.75} />
                                    </button>
                                    <button
                                      type="button"
                                      aria-label="Xóa"
                                      onClick={() =>
                                        setDeleteTarget({
                                          kind: 'task',
                                          id: task.id,
                                          label: task.title,
                                        })
                                      }
                                      className="rounded p-1 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/60"
                                    >
                                      <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                                    </button>
                                  </div>
                                </div>

                                <div className="mt-1.5 flex items-center gap-1.5 text-[11px] whitespace-nowrap text-slate-500 dark:text-slate-400">
                                  <Clock className="h-3 w-3 shrink-0 text-slate-400" strokeWidth={1.75} />
                                  <span>
                                    {task.startTime.slice(0, 5)} – {task.endTime.slice(0, 5)}
                                  </span>
                                </div>

                                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                  <span
                                    className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-medium whitespace-nowrap ${statusBadgeClass(
                                      task.displayStatus,
                                    )}`}
                                  >
                                    {formatTaskStatusLabel(task.displayStatus, task.lateDays)}
                                  </span>
                                  {task.seriesId && (
                                    <span
                                      title="Lặp hàng tuần"
                                      className="inline-flex items-center gap-0.5 rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium whitespace-nowrap text-blue-700 dark:bg-blue-950/60 dark:text-blue-300"
                                    >
                                      <Repeat className="h-2.5 w-2.5" strokeWidth={1.75} />
                                      Chuỗi
                                    </span>
                                  )}
                                  {(task.tags ?? []).map((t) => (
                                    <TagBadge key={t.id} tag={t} />
                                  ))}
                                  {(task.subtasks ?? []).length > 0 && (
                                    <span className="inline-flex items-center gap-0.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                      <CheckSquare className="h-2.5 w-2.5" strokeWidth={2} />
                                      {(task.subtasks ?? []).filter((s) => s.isDone).length}/
                                      {(task.subtasks ?? []).length}
                                    </span>
                                  )}
                                </div>

                                <div className="mt-2.5 grid grid-cols-3 gap-1">
                                  {PROGRESS_OPTIONS.map((opt) => {
                                    const isActive = task.progress === opt.value;
                                    return (
                                      <button
                                        key={opt.value}
                                        type="button"
                                        title={opt.fullLabel}
                                        onClick={() => handleProgressChange(task.id, opt.value)}
                                        className={`rounded border px-1 py-1 text-[10px] font-medium whitespace-nowrap transition-all ${
                                          isActive
                                            ? opt.activeClass
                                            : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                                        }`}
                                      >
                                        {opt.shortLabel}
                                      </button>
                                    );
                                  })}
                                </div>

                                {task.seriesId && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDeleteTarget({
                                        kind: 'series_except_week',
                                        seriesId: task.seriesId!,
                                        label: `các tuần khác của chuỗi "${task.title}" (giữ tuần ${formatDisplayDate(weekStart)})`,
                                      })
                                    }
                                    className="mt-2 block text-left text-[10px] font-medium text-blue-600 hover:underline dark:text-blue-400"
                                  >
                                    Giữ tuần này, xóa tuần khác
                                  </button>
                                )}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    );
                  })}
                </section>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: TASKS LIST */}
        {tab === 'tasks' && (
          <section className="min-w-0 rounded-xl border border-slate-200 bg-[var(--surface-card)] p-4 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <h1 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Danh sách công việc ({tasksList.totalItems})
              </h1>
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => setTasksViewMode('list')}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                      tasksViewMode === 'list'
                        ? 'bg-blue-600 text-white shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100'
                    }`}
                  >
                    <List className="h-3.5 w-3.5" strokeWidth={1.75} />
                    Danh sách
                  </button>
                  <button
                    type="button"
                    onClick={() => setTasksViewMode('board')}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                      tasksViewMode === 'board'
                        ? 'bg-blue-600 text-white shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100'
                    }`}
                  >
                    <Columns3 className="h-3.5 w-3.5" strokeWidth={1.75} />
                    Bảng kéo thả
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setTagManagerInitialTagId(taskTagFilter);
                    setTagManagerOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-[var(--surface-card)] px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <Tag className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" strokeWidth={1.75} />
                  Quản lý thẻ
                </button>
              </div>
            </div>

            {/* Search & tag filter bar for tasks */}
            <div className="mb-4 flex flex-wrap items-center gap-2.5">
              <div className="relative w-full min-w-0 sm:min-w-[220px] sm:flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" strokeWidth={1.75} />
                <input
                  type="search"
                  placeholder="Tìm kiếm công việc theo tiêu đề..."
                  value={taskSearchQuery}
                  onChange={(e) => {
                    setTasksPage(1);
                    setTaskSearchQuery(e.target.value);
                  }}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2 pr-3 pl-9 text-sm text-slate-900 focus:border-blue-600 focus:bg-[var(--surface-input)] dark:focus:bg-slate-800 focus:outline-none dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-100"
                />
              </div>
              {tags.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setTasksPage(1);
                      setTaskTagFilter('');
                    }}
                    className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                      taskTagFilter === ''
                        ? 'border-blue-600 bg-blue-600 text-white'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300'
                    }`}
                  >
                    Tất cả thẻ
                  </button>
                  {tags.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setTasksPage(1);
                        setTaskTagFilter((prev) => (prev === t.id ? '' : t.id));
                      }}
                      className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-all ${
                        taskTagFilter === t.id
                          ? `${TAG_COLOR_CLASSES[t.color]} ring-2 ring-blue-500/40`
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {t.name}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {visibleListTasks.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 py-12 text-center dark:border-slate-800 dark:bg-slate-950/40">
                <CheckSquare className="mx-auto mb-2 h-8 w-8 text-slate-300 dark:text-slate-600" strokeWidth={1.5} />
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Chưa có công việc nào phù hợp.
                </p>
                <button
                  type="button"
                  onClick={() => openCreateModalForDate()}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
                >
                  <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                  Tạo công việc mới
                </button>
              </div>
            ) : tasksViewMode === 'board' ? (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                {PROGRESS_OPTIONS.map((col) => {
                  const colTasks = visibleListTasks.filter((t) => t.progress === col.value);
                  const isOver = dragOverProgress === col.value;
                  return (
                    <div
                      key={col.value}
                      onDragOver={(e) => {
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                        if (draggingTask && draggingTask.progress !== col.value) {
                          setDragOverProgress(col.value);
                        }
                      }}
                      onDragEnter={(e) => {
                        e.preventDefault();
                        if (draggingTask && draggingTask.progress !== col.value) {
                          setDragOverProgress(col.value);
                        }
                      }}
                      onDragLeave={(e) => {
                        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                          setDragOverProgress((prev) => (prev === col.value ? null : prev));
                        }
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        void handleDropTaskOnProgress(col.value);
                      }}
                      className={`flex min-w-0 min-h-[240px] flex-col rounded-xl border p-3.5 transition-all ${
                        isOver
                          ? 'border-blue-500 bg-blue-50/50 ring-2 ring-blue-400/50 dark:bg-blue-950/30'
                          : 'border-slate-200 bg-slate-50/60 dark:border-slate-800 dark:bg-slate-950/40'
                      }`}
                    >
                      <div className="mb-3 flex items-center justify-between border-b border-slate-200/80 pb-2.5 dark:border-slate-800">
                        <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {col.fullLabel}
                        </span>
                        <span className="rounded-full bg-[var(--surface-card)] px-2 py-0.5 text-xs font-medium text-slate-600 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700">
                          {colTasks.length}
                        </span>
                      </div>

                      {colTasks.length === 0 ? (
                        <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-slate-200 bg-[var(--surface-card)] p-4 text-center text-xs text-slate-400 dark:border-slate-800 dark:bg-slate-900/40">
                          {isOver ? 'Thả công việc vào đây' : 'Kéo công việc vào cột này'}
                        </div>
                      ) : (
                        <ul className="space-y-2.5">
                          {colTasks.map((task) => (
                            <li
                              key={task.id}
                              draggable
                              onDragStart={(e) => {
                                setDraggingTask(task);
                                e.dataTransfer.effectAllowed = 'move';
                                e.dataTransfer.setData('text/plain', task.id);
                              }}
                              onDragEnd={() => {
                                setDraggingTask(null);
                                setDragOverDate(null);
                                setDragOverProgress(null);
                              }}
                              className={`group cursor-grab rounded-lg border border-slate-200 border-l-4 active:cursor-grabbing dark:border-slate-800 dark:bg-slate-900 ${statusAccentBorder(
                                task.displayStatus,
                              )} bg-[var(--surface-card)] p-3 text-xs shadow-2xs transition-all hover:-translate-y-0.5 hover:shadow-md ${
                                draggingTask?.id === task.id ? 'opacity-50 ring-2 ring-blue-400' : ''
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <button
                                  type="button"
                                  onClick={() => void openTaskDrawer(task)}
                                  className="flex min-w-0 flex-1 items-start gap-1.5 text-left"
                                >
                                  <GripVertical
                                    className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-300 group-hover:text-slate-400 dark:text-slate-600"
                                    strokeWidth={1.75}
                                  />
                                  <p className="min-w-0 break-words font-semibold text-slate-900 hover:text-blue-600 dark:text-slate-100">
                                    {task.title}
                                  </p>
                                </button>
                                <div className="flex shrink-0 items-center gap-0.5">
                                  <button
                                    type="button"
                                    aria-label="Sửa"
                                    onClick={() => openEditTaskModal(task)}
                                    className="rounded p-1 text-slate-400 hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-blue-950/60"
                                  >
                                    <Pencil className="h-3 w-3" strokeWidth={1.75} />
                                  </button>
                                  <button
                                    type="button"
                                    aria-label="Xóa"
                                    onClick={() =>
                                      setDeleteTarget({
                                        kind: 'task',
                                        id: task.id,
                                        label: task.title,
                                      })
                                    }
                                    className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/60"
                                  >
                                    <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                                  </button>
                                </div>
                              </div>
                              <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                                <Clock className="h-3 w-3 text-slate-400" strokeWidth={1.75} />
                                {formatDisplayDate(task.scheduledDate)} · {task.startTime.slice(0, 5)}–{task.endTime.slice(0, 5)}
                              </p>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {visibleListTasks.map((task) => (
                  <li
                    key={task.id}
                    className="flex flex-col gap-3 py-3.5 text-sm transition-colors hover:bg-slate-50/60 sm:flex-row sm:items-center sm:justify-between dark:hover:bg-slate-800/40"
                  >
                    <button
                      type="button"
                      onClick={() => void openTaskDrawer(task)}
                      className="w-full min-w-0 flex-1 space-y-1 text-left"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="break-words font-medium text-slate-900 hover:text-blue-600 dark:text-slate-100 dark:hover:text-blue-400">
                          {task.title}
                        </p>
                        {(task.tags ?? []).map((t) => (
                          <TagBadge key={t.id} tag={t} />
                        ))}
                        {(task.subtasks ?? []).length > 0 && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            <CheckSquare className="h-3 w-3" strokeWidth={2} />
                            {(task.subtasks ?? []).filter((s) => s.isDone).length}/
                            {(task.subtasks ?? []).length}
                          </span>
                        )}
                      </div>
                      <p className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <Clock className="h-3.5 w-3.5 text-slate-400" strokeWidth={1.75} />
                        {formatDisplayDate(task.scheduledDate)} · {task.startTime.slice(0, 5)}–{task.endTime.slice(0, 5)}
                      </p>
                    </button>
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded border px-2 py-0.5 text-xs font-medium ${statusBadgeClass(
                          task.displayStatus,
                        )}`}
                      >
                        {formatTaskStatusLabel(task.displayStatus, task.lateDays)}
                      </span>
                      <div className="inline-flex max-w-full flex-wrap rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-800">
                        {PROGRESS_OPTIONS.map((opt) => (
                          <button
                            key={opt.value}
                            type="button"
                            title={opt.fullLabel}
                            onClick={() => handleProgressChange(task.id, opt.value)}
                            className={`rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap transition-colors sm:px-2.5 ${
                              task.progress === opt.value
                                ? 'bg-blue-600 text-white'
                                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100'
                            }`}
                          >
                            {opt.fullLabel}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => openEditTaskModal(task)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                        Sửa
                      </button>
                      <button
                        type="button"
                        onClick={() => openLinkNoteModal(task)}
                        className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50/60 px-2.5 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-100 dark:border-blue-900/60 dark:bg-blue-950/50 dark:text-blue-300"
                      >
                        <Link2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                        Ghi chú liên kết
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setDeleteTarget({
                            kind: 'task',
                            id: task.id,
                            label: task.title,
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-rose-600 hover:border-rose-200 hover:bg-rose-50 dark:border-slate-700 dark:text-rose-400 dark:hover:bg-rose-950/50"
                      >
                        <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                        Xóa
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            <PaginationControls
              className="mt-4"
              page={tasksPage}
              pageSize={tasksPageSize}
              totalItems={tasksList.totalItems}
              pageSizeAriaLabel="Số dòng mỗi trang"
              onPageChange={(nextPage) => setTasksPage(nextPage)}
              onPageSizeChange={(nextSize) => {
                setTasksPage(1);
                setTasksPageSize(nextSize);
              }}
            />
          </section>
        )}

        {/* TAB 3: NOTES */}
        {tab === 'notes' && (
          <section className="min-w-0 rounded-xl border border-slate-200 bg-[var(--surface-card)] p-4 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400">
                  <FileText className="h-4.5 w-4.5" strokeWidth={1.75} />
                </span>
                <div>
                  <h1 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    Ghi chú của bạn ({notesList.totalItems})
                  </h1>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Quản lý ghi chú cá nhân và liên kết với công việc
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setGraphOpen(true);
                    void loadKnowledgeGraph();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-2 text-xs font-medium text-blue-700 hover:bg-blue-100 dark:border-blue-900/60 dark:bg-blue-950/60 dark:text-blue-300"
                >
                  <Network className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Bản đồ tri thức
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTagManagerInitialTagId(noteTagFilter);
                    setTagManagerOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-[var(--surface-card)] px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <Tag className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" strokeWidth={1.75} />
                  Quản lý thẻ
                </button>
                <Link
                  href="/notes/new"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white shadow-xs transition-colors hover:bg-blue-700"
                >
                  <Plus className="h-4 w-4" strokeWidth={2} />
                  Thêm ghi chú
                </Link>
              </div>
            </div>

            {/* Search, tag filter & templates bar for notes */}
            <div className="mb-5 space-y-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative w-full min-w-0 sm:min-w-[220px] sm:flex-1">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" strokeWidth={1.75} />
                  <input
                    type="search"
                    placeholder={
                      semanticNoteSearch
                        ? 'Tìm theo ý nghĩa câu hỏi (VD: tối ưu hiệu năng)...'
                        : 'Tìm kiếm ghi chú theo tiêu đề hoặc nội dung...'
                    }
                    value={noteSearchQuery}
                    onChange={(e) => {
                      setNotesPage(1);
                      setNoteSearchQuery(e.target.value);
                    }}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2 pr-3 pl-9 text-sm text-slate-900 focus:border-blue-600 focus:bg-[var(--surface-input)] dark:focus:bg-slate-800 focus:outline-none dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-100"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setSemanticNoteSearch((v) => !v)}
                  aria-pressed={semanticNoteSearch}
                  title="Kết hợp tìm kiếm ngữ nghĩa AI và từ khóa"
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
                    semanticNoteSearch
                      ? 'border-blue-600 bg-blue-600 text-white shadow-xs'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-blue-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                  }`}
                >
                  <Sparkles className="h-3.5 w-3.5" strokeWidth={2} />
                  {semanticNoteSearch ? 'Ngữ nghĩa AI: Bật' : 'Ngữ nghĩa AI'}
                </button>
              </div>
              {semanticNoteSearch && (
                <p className="text-[11px] text-blue-700 dark:text-blue-300">
                  {semanticAvailable === false && noteSearchQuery.trim()
                    ? 'Chưa tạo được vector ngữ nghĩa từ Gemini API — đang tạm hiển thị kết quả theo từ khóa.'
                    : 'Đang bật Tìm kiếm Ngữ nghĩa AI: có thể tìm theo ý nghĩa (VD: "tối ưu hiệu năng" -> "Caching Redis & Index DB").'}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-medium text-slate-400">Mẫu nhanh:</span>
                {NOTE_TEMPLATES.map((tpl) => (
                  <Link
                    key={tpl.id}
                    href={`/notes/new?template=${tpl.id}`}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-blue-700"
                  >
                    + {tpl.label}
                  </Link>
                ))}
              </div>

              {tags.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setNotesPage(1);
                      setNoteTagFilter('');
                    }}
                    className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                      noteTagFilter === ''
                        ? 'border-blue-600 bg-blue-600 text-white'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300'
                    }`}
                  >
                    Tất cả thẻ
                  </button>
                  {tags.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setNotesPage(1);
                        setNoteTagFilter((prev) => (prev === t.id ? '' : t.id));
                      }}
                      className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-all ${
                        noteTagFilter === t.id
                          ? `${TAG_COLOR_CLASSES[t.color]} ring-2 ring-blue-500/40`
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {t.name}
                    </button>
                  ))}
                  {noteTagFilter && (
                    <button
                      type="button"
                      onClick={() => {
                        setTagManagerInitialTagId(noteTagFilter);
                        setTagManagerOpen(true);
                      }}
                      className="inline-flex items-center gap-1 rounded-full border border-dashed border-blue-300 bg-blue-50/70 px-2.5 py-1 text-xs font-medium text-blue-700 transition-colors hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300"
                    >
                      <Plus className="h-3 w-3" strokeWidth={2} />
                      Thêm ghi chú có sẵn vào thẻ
                    </button>
                  )}
                </div>
              )}
            </div>

            {notesList.items.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 py-12 text-center dark:border-slate-800 dark:bg-slate-950/40">
                <FileText className="mx-auto mb-2 h-8 w-8 text-slate-300 dark:text-slate-600" strokeWidth={1.5} />
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  {noteTagFilter
                    ? 'Chưa có ghi chú nào trong thẻ này.'
                    : 'Chưa có ghi chú nào.'}
                </p>
                <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                  {noteTagFilter && (
                    <button
                      type="button"
                      onClick={() => {
                        setTagManagerInitialTagId(noteTagFilter);
                        setTagManagerOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-blue-300 bg-[var(--surface-elevated)] px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50 dark:border-blue-800 dark:bg-slate-800 dark:text-blue-300 dark:hover:bg-blue-950/50"
                    >
                      <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                      Thêm ghi chú có sẵn
                    </button>
                  )}
                  <Link
                    href="/notes/new"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
                  >
                    <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                    {noteTagFilter ? 'Tạo ghi chú mới' : 'Viết ghi chú đầu tiên'}
                  </Link>
                </div>
              </div>
            ) : (
              <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                {notesList.items.map((note) => {
                  const preview = stripHtmlPreview(note.body, 140);
                  const unattachedTags = tags.filter(
                    (t) => !(note.tags ?? []).some((nt) => nt.id === t.id),
                  );
                  return (
                    <li
                      key={note.id}
                      className={`flex min-w-0 flex-col justify-between rounded-xl border bg-[var(--surface-card)] p-4 shadow-2xs transition-all hover:-translate-y-0.5 hover:border-blue-200 hover:shadow-md dark:bg-slate-900 dark:hover:border-blue-700 ${
                        note.isPinned
                          ? 'border-blue-300 ring-1 ring-blue-100 dark:border-blue-800 dark:ring-blue-950/60'
                          : 'border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <Link
                            href={`/notes/${note.id}`}
                            className="min-w-0 flex-1 break-words text-sm font-semibold text-slate-900 hover:text-blue-600 dark:text-slate-100 dark:hover:text-blue-400"
                          >
                            {note.title}
                          </Link>
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              aria-label={note.isPinned ? 'Bỏ ghim ghi chú' : 'Ghim ghi chú'}
                              title={note.isPinned ? 'Bỏ ghim' : 'Ghim lên đầu'}
                              onClick={() => void handleTogglePinNote(note)}
                              className={`rounded-lg p-1 transition-colors ${
                                note.isPinned
                                  ? 'bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400'
                                  : 'text-slate-400 hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-blue-950/60'
                              }`}
                            >
                              <Pin className="h-3.5 w-3.5" strokeWidth={1.75} />
                            </button>
                            <Link
                              href={`/notes/${note.id}`}
                              aria-label="Sửa ghi chú"
                              className="rounded-lg p-1 text-slate-400 hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-blue-950/60"
                            >
                              <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                            </Link>
                            <button
                              type="button"
                              aria-label="Xóa ghi chú"
                              onClick={() =>
                                setDeleteTarget({
                                  kind: 'note',
                                  id: note.id,
                                  label: note.title,
                                })
                              }
                              className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/60"
                            >
                              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                            </button>
                          </div>
                        </div>
                        {preview && (
                          <p className="mt-2 line-clamp-3 text-sm text-slate-600 dark:text-slate-400">
                            {preview}
                          </p>
                        )}
                        {((note.tags ?? []).length > 0 || unattachedTags.length > 0) && (
                          <div className="mt-3 flex flex-wrap items-center gap-1.5">
                            {(note.tags ?? []).map((t) => (
                              <TagBadge
                                key={t.id}
                                tag={t}
                                onRemove={() => void handleDetachNoteTag(note.id, t.id)}
                              />
                            ))}
                            {unattachedTags.length > 0 && (
                              <select
                                aria-label={`Gắn thẻ cho ghi chú ${note.title}`}
                                value=""
                                onChange={(e) => {
                                  const nextTagId = e.target.value;
                                  if (nextTagId) {
                                    void handleAttachNoteTag(note.id, nextTagId);
                                  }
                                }}
                                className="rounded-full border border-dashed border-slate-300 bg-transparent px-2 py-0.5 text-[11px] font-medium text-slate-500 transition-colors hover:border-blue-400 hover:text-blue-600 focus:outline-none dark:border-slate-700 dark:text-slate-400 dark:hover:border-blue-600"
                              >
                                <option value="">+ Gắn thẻ</option>
                                {unattachedTags.map((t) => (
                                  <option key={t.id} value={t.id}>
                                    {t.name}
                                  </option>
                                ))}
                              </select>
                            )}
                          </div>
                        )}
                      </div>
                      <p className="mt-4 flex items-center gap-1.5 border-t border-slate-100 pt-2.5 text-[11px] text-slate-400 dark:border-slate-800">
                        <Clock className="h-3 w-3" strokeWidth={1.75} />
                        Cập nhật: {formatDateTimeVi(note.updatedAt || note.startsAt)}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}

            <PaginationControls
              className="mt-5"
              page={notesPage}
              pageSize={notesPageSize}
              totalItems={notesList.totalItems}
              pageSizeAriaLabel="Số ghi chú mỗi trang"
              onPageChange={(nextPage) => setNotesPage(nextPage)}
              onPageSizeChange={(nextSize) => {
                setNotesPage(1);
                setNotesPageSize(nextSize);
              }}
            />
          </section>
        )}

        {/* ARCHIVE TAB */}
        {tab === 'archive' && (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-[var(--surface-card)] px-4 py-3.5 sm:px-5 sm:py-4 dark:border-slate-800 dark:bg-slate-900">
              <div>
                <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
                  <Archive className="h-4 w-4 text-blue-600 dark:text-blue-400" strokeWidth={1.75} />
                  Kho lưu trữ ghi chú ({archivedList.totalItems})
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Ghi chú đã xóa sẽ được giữ tại đây 30 ngày trước khi tự động xóa vĩnh viễn.
                </p>
              </div>
              {archivedList.totalItems > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setDeleteTarget({
                      kind: 'notes_archived_all',
                      count: archivedList.totalItems,
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-[var(--surface-card)] px-3 py-1.5 text-xs font-medium text-rose-700 transition-colors hover:bg-rose-50 dark:border-rose-900/60 dark:bg-slate-800 dark:text-rose-400 dark:hover:bg-rose-950/50"
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Xóa tất cả ghi chú
                </button>
              )}
            </div>

            {archivedList.items.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-[var(--surface-card)] py-14 text-center dark:border-slate-800 dark:bg-slate-900">
                <Archive className="mx-auto mb-2 h-8 w-8 text-slate-300 dark:text-slate-600" strokeWidth={1.5} />
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Kho lưu trữ đang trống.
                </p>
              </div>
            ) : (
              <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {archivedList.items.map((note) => {
                  const daysLeft = remainingArchiveDays(note.deletedAt);
                  const preview = stripHtmlPreview(note.body, 140);
                  return (
                    <li
                      key={note.id}
                      className="flex min-w-0 flex-col justify-between rounded-2xl border border-slate-200 bg-[var(--surface-card)] p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900"
                    >
                      <div className="min-w-0">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="min-w-0 flex-1 break-words text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {note.title}
                          </h3>
                          <span className="shrink-0 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:border-amber-900/60 dark:bg-amber-950/60 dark:text-amber-300">
                            Còn {daysLeft} ngày
                          </span>
                        </div>
                        {preview && (
                          <p className="mt-2 line-clamp-3 text-sm text-slate-600 dark:text-slate-400">
                            {preview}
                          </p>
                        )}
                      </div>
                      <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                        <button
                          type="button"
                          onClick={() => setRestoreTarget(note)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-100 dark:border-blue-900/60 dark:bg-blue-950/50 dark:text-blue-300"
                        >
                          <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
                          Khôi phục
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setDeleteTarget({
                              kind: 'note_permanent',
                              id: note.id,
                              label: note.title,
                            })
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-[var(--surface-card)] px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-900/60 dark:bg-slate-800 dark:text-rose-400 dark:hover:bg-rose-950/50"
                        >
                          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                          Xóa vĩnh viễn
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            <PaginationControls
              variant="card"
              page={archivedNotesPage}
              pageSize={archivedNotesPageSize}
              totalItems={archivedList.totalItems}
              pageSizeAriaLabel="Số ghi chú lưu trữ mỗi trang"
              onPageChange={(nextPage) => setArchivedNotesPage(nextPage)}
              onPageSizeChange={(nextSize) => {
                setArchivedNotesPage(1);
                setArchivedNotesPageSize(nextSize);
              }}
            />

            {/* Archived Tasks Section */}
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-[var(--surface-card)] px-4 py-3.5 sm:px-5 sm:py-4 dark:border-slate-800 dark:bg-slate-900">
              <div>
                <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
                  <CheckSquare className="h-4 w-4 text-blue-600 dark:text-blue-400" strokeWidth={1.75} />
                  Kho lưu trữ công việc ({archivedTasksList.totalItems})
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Công việc đã xóa được lưu giữ 30 ngày để bạn khôi phục khi cần.
                </p>
              </div>
              {archivedTasksList.totalItems > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setDeleteTarget({
                      kind: 'tasks_archived_all',
                      count: archivedTasksList.totalItems,
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-[var(--surface-card)] px-3 py-1.5 text-xs font-medium text-rose-700 transition-colors hover:bg-rose-50 dark:border-rose-900/60 dark:bg-slate-800 dark:text-rose-400 dark:hover:bg-rose-950/50"
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Xóa tất cả công việc
                </button>
              )}
            </div>

            {archivedTasksList.items.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-[var(--surface-card)] py-10 text-center dark:border-slate-800 dark:bg-slate-900">
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Không có công việc nào trong kho lưu trữ.
                </p>
              </div>
            ) : (
              <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {archivedTasksList.items.map((task) => {
                  const daysLeft = remainingArchiveDays(task.deletedAt);
                  return (
                    <li
                      key={task.id}
                      className="flex min-w-0 flex-col justify-between rounded-2xl border border-slate-200 bg-[var(--surface-card)] p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900"
                    >
                      <div className="min-w-0">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="min-w-0 flex-1 break-words text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {task.title}
                          </h3>
                          <span className="shrink-0 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:border-amber-900/60 dark:bg-amber-950/60 dark:text-amber-300">
                            Còn {daysLeft} ngày
                          </span>
                        </div>
                        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                          {formatDisplayDate(task.scheduledDate)} · {task.startTime.slice(0, 5)}–{task.endTime.slice(0, 5)}
                        </p>
                      </div>
                      <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                        <button
                          type="button"
                          onClick={() => void handleRestoreTask(task)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-100 dark:border-blue-900/60 dark:bg-blue-950/50 dark:text-blue-300"
                        >
                          <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
                          Khôi phục
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setDeleteTarget({
                              kind: 'task_permanent',
                              id: task.id,
                              label: task.title,
                            })
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-[var(--surface-card)] px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-900/60 dark:bg-slate-800 dark:text-rose-400 dark:hover:bg-rose-950/50"
                        >
                          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                          Xóa vĩnh viễn
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            <PaginationControls
              variant="card"
              page={archivedTasksPage}
              pageSize={archivedTasksPageSize}
              totalItems={archivedTasksList.totalItems}
              pageSizeAriaLabel="Số công việc lưu trữ mỗi trang"
              onPageChange={(nextPage) => setArchivedTasksPage(nextPage)}
              onPageSizeChange={(nextSize) => {
                setArchivedTasksPage(1);
                setArchivedTasksPageSize(nextSize);
              }}
            />
          </section>
        )}

        {/* INSIGHTS TAB */}
        {tab === 'insights' && (
          <InsightsTab
            insights={insightsData}
            habits={habitsData}
            range={insightsRange}
            onChangeRange={(next) => setInsightsRange(next)}
            onRequestAiWeeklyReview={() => {
              chatPanelRef.current?.openWithPrompt(
                'Tổng kết tuần này và đề xuất tạo ghi chú Tổng kết tuần.',
              );
            }}
          />
        )}
      </main>

      <FocusTimerWidget
        open={focusTimerOpen}
        tasks={[...todayTasks, ...tasksList.items.filter((t) => !todayTasks.some((x) => x.id === t.id))]}
        activeTaskId={focusTaskId}
        onSelectTaskId={(id) => setFocusTaskId(id)}
        onOpen={handleOpenFocusTimer}
        onClose={() => setFocusTimerOpen(false)}
        onStatusChange={setFocusTimerStatus}
        onStartTaskProgress={handleProgressChange}
        onStartFocusSession={handleStartFocusSession}
        onSyncFocusSession={handleSyncFocusSession}
        onCompleteSession={handleCompleteFocusSession}
        deepFocusOpen={deepFocusOpen}
        onOpenDeepFocus={handleEnterDeepFocus}
        onCloseDeepFocus={handleExitDeepFocus}
        dndEnabled={deepFocusDnd}
        suppressedNotificationsCount={suppressedToastCount}
        onToggleDnd={() => setDeepFocusDnd((prev) => !prev)}
        todayFocusMinutes={todayRecordedFocusMinutes}
        dailyFocusGoalMinutes={focusPrefs?.dailyFocusGoalMinutes ?? 120}
        onUpdateDailyFocusGoal={handleUpdateDailyFocusGoal}
        serverAmbientPrefs={
          focusPrefs
            ? {
                mode: focusPrefs.ambientSound,
                volume: focusPrefs.ambientVolume,
                playDuringBreak: focusPrefs.playDuringBreak,
              }
            : null
        }
        onSaveAmbientPrefs={handleSaveAmbientPrefs}
        onLoadTaskNotes={handleLoadTaskNotesForFocus}
        onToggleSubtask={handleToggleSubtaskForFocus}
        onQuickCreateLinkedNote={handleQuickCreateLinkedNoteForFocus}
      />

      <MobileBottomNav
        activeTab={tab}
        onSelectTab={(next) => setTab(next)}
        onQuickCreate={() => openCreateModalForDate()}
      />

      <div aria-hidden={deepFocusOpen} className={deepFocusOpen ? 'hidden' : undefined}>
        <ChatPanel
          controlRef={chatPanelRef}
          onSchedulePreview={setGhostProposals}
          onOpenTimetable={() => {
            setTab('timetable');
            setTimetableMode('grid');
          }}
          onTaskChanged={() => {
            void refreshTasksViews().catch(() => toast.error('Không thể tải lại công việc.'));
          }}
          onNoteChanged={() => {
            void loadNotes(notesPage, notesPageSize, noteSearchQuery, noteTagFilter).catch(() =>
              toast.error('Không thể tải lại danh sách ghi chú.'),
            );
          }}
        />
      </div>

      <TaskDetailDrawer
        task={drawerTask}
        allNotes={notesList.items}
        allTags={tags}
        linkedNotes={drawerNotes}
        loadingNotes={drawerLoadingNotes}
        onClose={() => setDrawerTask(null)}
        onProgressChange={handleProgressChange}
        onDelete={(task) =>
          setDeleteTarget({ kind: 'task', id: task.id, label: task.title })
        }
        onLinkNote={handleDrawerLinkNote}
        onUnlinkNote={handleDrawerUnlinkNote}
        onAttachTag={handleAttachTaskTag}
        onDetachTag={handleDetachTaskTag}
        onCreateSubtask={handleCreateSubtask}
        onToggleSubtask={handleToggleSubtask}
        onDeleteSubtask={handleDeleteSubtask}
      />

      <TagManagerModal
        open={tagManagerOpen}
        tags={tags}
        initialTagId={tagManagerInitialTagId}
        onClose={() => setTagManagerOpen(false)}
        onCreateTag={handleCreateTag}
        onDeleteTag={handleDeleteTag}
        onAttachNoteTag={handleAttachNoteTag}
        onDetachNoteTag={handleDetachNoteTag}
      />

      <KnowledgeGraphView
        open={graphOpen}
        loading={graphLoading}
        nodes={graphData.nodes}
        edges={graphData.edges}
        onClose={() => setGraphOpen(false)}
        onRefresh={() => void loadKnowledgeGraph()}
        onOpenNote={(noteId) => router.push(`/notes/${noteId}`)}
        onOpenTaskId={(taskId) => {
          const found =
            tasksList.items.find((t) => t.id === taskId) ??
            todayTasks.find((t) => t.id === taskId) ??
            weekData?.tasks.find((t) => t.id === taskId);
          if (found) {
            void openTaskDrawer(found);
          } else {
            setTab('tasks');
          }
        }}
      />

      <NotificationPrefsModal
        open={notifPrefsOpen}
        onClose={() => setNotifPrefsOpen(false)}
      />

      <CommandPalette
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        tasks={tasksList.items}
        notes={notesList.items}
        theme={theme}
        onToggleTheme={toggleTheme}
        onSwitchTab={(next) => setTab(next)}
        onCreateTask={() => openCreateModalForDate()}
        onQuickAddTask={async (parsed: ParsedQuickTask) => {
          try {
            const created = await tasksApi.createTask({
              title: parsed.title,
              scheduledDate: parsed.scheduledDate,
              startTime: parsed.startTime,
              endTime: parsed.endTime,
            });
            for (const tagName of parsed.tagNames) {
              const existing = tags.find(
                (t) => t.name.toLowerCase() === tagName.toLowerCase(),
              );
              const tagObj =
                existing ?? (await tagsApi.createTag({ name: tagName, color: 'blue' }).catch(() => null));
              if (tagObj) {
                await tagsApi.attachToTask(created.id, tagObj.id).catch(() => {});
              }
            }
            await Promise.all([refreshTasksViews(), loadTags(), loadInsights(insightsRange)]);
            toast.success(`Đã tạo nhanh "${created.title}" (${parsed.startTime}–${parsed.endTime}).`);
          } catch (err: unknown) {
            toast.error(err instanceof Error ? err.message : 'Không thể tạo nhanh công việc.');
          }
        }}
        onCreateNote={() => router.push('/notes/new')}
        onSelectTask={(task) => void openTaskDrawer(task)}
        onOpenNote={(noteId) => router.push(`/notes/${noteId}`)}
      />

      {/* CREATE TASK MODAL */}
      {createModalOpen && (
        <div className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs">
          <div className="animate-modal-in max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-slate-200 bg-[var(--surface-card)] p-5 shadow-xl sm:p-6 dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-5 flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900 dark:text-slate-100">
                <Circle className="h-4 w-4 text-blue-600 dark:text-blue-400" strokeWidth={2.5} />
                Thêm công việc mới
              </h2>
              <button
                type="button"
                onClick={() => setCreateModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" strokeWidth={1.75} />
              </button>
            </div>
            <form onSubmit={handleCreateTask} className="space-y-4">
              <div>
                <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">
                  Tên công việc
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  placeholder="Ví dụ: Họp nhóm, Ôn tập..."
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-[var(--surface-card)] px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">
                  Ngày thực hiện
                </label>
                <DateInputVi
                  ariaLabel="Ngày thực hiện"
                  required
                  value={taskDate}
                  onChange={setTaskDate}
                  className="w-full rounded-lg border border-slate-300 bg-[var(--surface-card)] px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">
                    Bắt đầu
                  </label>
                  <input
                    type="time"
                    required
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-[var(--surface-card)] px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">
                    Kết thúc
                  </label>
                  <input
                    type="time"
                    required
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-[var(--surface-card)] px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">
                  Trạng thái ban đầu
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {PROGRESS_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setTaskProgress(opt.value)}
                      className={`rounded-lg border px-3 py-2 text-xs font-medium transition-all ${
                        taskProgress === opt.value
                          ? opt.activeClass
                          : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {opt.fullLabel}
                    </button>
                  ))}
                </div>
              </div>
              <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-700 dark:bg-slate-800/70">
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Quy tắc lặp lại
                </label>
                <select
                  aria-label="Quy tắc lặp lại"
                  value={recurrenceType}
                  onChange={(e) =>
                    setRecurrenceType(e.target.value as 'NONE' | RecurrenceType)
                  }
                  className="w-full rounded-lg border border-slate-300 bg-[var(--surface-card)] px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  <option value="NONE">Không lặp (chỉ tạo 1 lần)</option>
                  <option value="WEEKLY">Hàng tuần (mặc định trong tháng)</option>
                  <option value="DAILY">Hàng ngày</option>
                  <option value="WEEKDAYS">Ngày làm việc (Thứ 2 – Thứ 6)</option>
                  <option value="MONTHLY">Hàng tháng</option>
                </select>
                {recurrenceType !== 'NONE' && (
                  <div className="grid grid-cols-2 gap-2.5 pt-1">
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        Số lần (tùy chọn)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={90}
                        placeholder="VD: 5"
                        value={recurrenceCount}
                        onChange={(e) => setRecurrenceCount(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-[var(--surface-card)] px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        Đến ngày (tùy chọn)
                      </label>
                      <DateInputVi
                        ariaLabel="Đến ngày lặp lại"
                        align="right"
                        min={taskDate}
                        value={recurrenceUntil}
                        onChange={setRecurrenceUntil}
                        className="w-full rounded-lg border border-slate-300 bg-[var(--surface-card)] px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </div>
                )}
              </div>
              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateModalOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
                >
                  <Plus className="h-4 w-4" strokeWidth={2} />
                  Tạo công việc
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EDIT TASK MODAL */}
      {editingTask && (
        <div className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs">
          <div className="animate-modal-in max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-slate-200 bg-[var(--surface-card)] p-5 shadow-xl sm:p-6 dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-5 flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900 dark:text-slate-100">
                <Pencil className="h-4 w-4 text-blue-600 dark:text-blue-400" strokeWidth={2} />
                Chỉnh sửa công việc
              </h2>
              <button
                type="button"
                onClick={() => setEditingTask(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" strokeWidth={1.75} />
              </button>
            </div>
            <form onSubmit={handleSaveEditTask} className="space-y-4">
              <div>
                <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">
                  Tên công việc
                </label>
                <input
                  type="text"
                  required
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-[var(--surface-card)] px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">
                  Ngày thực hiện
                </label>
                <DateInputVi
                  ariaLabel="Ngày thực hiện"
                  required
                  value={editDate}
                  onChange={setEditDate}
                  className="w-full rounded-lg border border-slate-300 bg-[var(--surface-card)] px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">
                    Bắt đầu
                  </label>
                  <input
                    type="time"
                    required
                    value={editStartTime}
                    onChange={(e) => setEditStartTime(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-[var(--surface-card)] px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">
                    Kết thúc
                  </label>
                  <input
                    type="time"
                    required
                    value={editEndTime}
                    onChange={(e) => setEditEndTime(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-[var(--surface-card)] px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={editWeeklySeries}
                  onChange={(e) => setEditWeeklySeries(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600"
                />
                <span>Lặp hàng tuần trong cùng tháng</span>
              </label>
              {editingTask.seriesId !== null && editWeeklySeries && (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setEditSeriesScope('CURRENT')}
                    className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                      editSeriesScope === 'CURRENT'
                        ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                        : 'border-slate-200 bg-[var(--surface-card)] text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    Chỉ sửa buổi này
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditSeriesScope('ALL')}
                    className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                      editSeriesScope === 'ALL'
                        ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                        : 'border-slate-200 bg-[var(--surface-card)] text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    Sửa cả chuỗi tháng
                  </button>
                </div>
              )}
              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingTask(null)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
                >
                  Lưu thay đổi
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* TASK LINKED NOTES MODAL */}
      {linkModalTask && (
        <div className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs">
          <div className="animate-modal-in max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-[var(--surface-card)] p-4 shadow-xl sm:p-6 dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-4 flex items-center justify-between gap-2">
              <h2 className="flex min-w-0 items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
                <Link2 className="h-4.5 w-4.5 shrink-0 text-blue-600 dark:text-blue-400" strokeWidth={2} />
                <span className="truncate">Ghi chú của &ldquo;{linkModalTask.title}&rdquo;</span>
              </h2>
              <button
                type="button"
                onClick={() => setLinkModalTask(null)}
                className="shrink-0 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" strokeWidth={1.75} />
              </button>
            </div>

            <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center">
              <select
                value={selectedNoteId}
                onChange={(e) => setSelectedNoteId(e.target.value)}
                className="w-full min-w-0 flex-1 rounded-lg border border-slate-300 bg-[var(--surface-card)] px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value="">Chọn ghi chú để gắn...</option>
                {notesList.items
                  .filter((n) => !linkedNotes.some((ln) => ln.id === n.id))
                  .map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.title}
                    </option>
                  ))}
              </select>
              <button
                type="button"
                disabled={!selectedNoteId}
                onClick={handleLinkNote}
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                <Plus className="h-4 w-4" strokeWidth={2} />
                Gắn
              </button>
            </div>

            <div className="max-h-64 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50/50 p-3 dark:border-slate-800 dark:bg-slate-950/50">
              {linkedNotes.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">
                  Chưa có ghi chú nào được gắn với công việc này.
                </p>
              ) : (
                <ul className="space-y-2">
                  {linkedNotes.map((note) => {
                    const preview = stripHtmlPreview(note.body, 110);
                    return (
                      <li
                        key={note.id}
                        className="flex items-start justify-between gap-3 rounded-lg border border-slate-200 bg-[var(--surface-card)] p-3 dark:border-slate-800 dark:bg-slate-900"
                      >
                        <div>
                          <Link
                            href={`/notes/${note.id}`}
                            className="text-sm font-semibold text-slate-900 hover:text-blue-600 dark:text-slate-100"
                          >
                            {note.title}
                          </Link>
                          {preview && (
                            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">{preview}</p>
                          )}
                          <p className="mt-1.5 text-[11px] text-slate-400">
                            {formatDateTimeVi(note.startsAt)}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleUnlinkNote(note.id)}
                          className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-rose-600 hover:border-rose-200 hover:bg-rose-50 dark:border-slate-700 dark:text-rose-400"
                        >
                          Gỡ liên kết
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}

      {/* CHANGE PASSWORD MODAL */}
      {changePasswordOpen && (
        <div className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs">
          <div className="animate-modal-in w-full max-w-md rounded-2xl border border-slate-200 bg-[var(--surface-card)] p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400">
                  <KeyRound className="h-4 w-4" strokeWidth={1.75} />
                </span>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Đổi mật khẩu
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setChangePasswordOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>
            <ChangePasswordCard
              onSuccess={() => {
                setTimeout(() => setChangePasswordOpen(false), 1200);
              }}
            />
          </div>
        </div>
      )}

      {/* SIGN OUT MODAL */}
      {signOutConfirmOpen && (
        <div className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs">
          <div className="animate-modal-in w-full max-w-sm rounded-2xl border border-slate-200 bg-[var(--surface-card)] p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-3 flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400">
                <LogOut className="h-5 w-5" strokeWidth={1.75} />
              </span>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Xác nhận đăng xuất
              </h2>
            </div>
            <p className="mb-5 text-sm text-slate-600 dark:text-slate-300">
              Bạn có chắc chắn muốn đăng xuất khỏi phiên làm việc hiện tại không?
            </p>
            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setSignOutConfirmOpen(false)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
              >
                <LogOut className="h-4 w-4" strokeWidth={1.75} />
                Đăng xuất
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CONFIRM RESTORE MODAL */}
      {restoreTarget && (
        <div className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs">
          <div className="animate-modal-in w-full max-w-sm rounded-2xl border border-slate-200 bg-[var(--surface-card)] p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-3 flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400">
                <RotateCcw className="h-5 w-5" strokeWidth={1.75} />
              </span>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Xác nhận khôi phục
              </h2>
            </div>
            <p className="mb-5 text-sm text-slate-600 dark:text-slate-300">
              Bạn có muốn khôi phục ghi chú <strong>{restoreTarget.title}</strong> về danh sách <strong>Ghi chú</strong> không?
            </p>
            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setRestoreTarget(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={() => void handleRestoreNote(restoreTarget)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
              >
                <RotateCcw className="h-4 w-4" strokeWidth={1.75} />
                Khôi phục
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CONFIRM DELETE MODAL */}
      {deleteTarget && (
        <div className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs">
          <div className="animate-modal-in w-full max-w-sm rounded-2xl border border-slate-200 bg-[var(--surface-card)] p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-3 flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400">
                <AlertTriangle className="h-5 w-5" strokeWidth={1.75} />
              </span>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Xác nhận xóa
              </h2>
            </div>
            <p className="mb-5 text-sm text-slate-600 dark:text-slate-300">
              {deleteTarget.kind === 'note' || deleteTarget.kind === 'task' ? (
                <>
                  Mục <strong>{deleteTarget.label}</strong> sẽ được chuyển vào{' '}
                  <strong>Kho lưu trữ</strong> và tự động xóa vĩnh viễn sau 30 ngày.
                </>
              ) : deleteTarget.kind === 'notes_archived_all' ? (
                <>
                  Bạn có chắc chắn muốn xóa vĩnh viễn tất cả{' '}
                  <strong>{deleteTarget.count} ghi chú</strong> trong Kho lưu trữ? Thao tác này không thể hoàn tác.
                </>
              ) : deleteTarget.kind === 'tasks_archived_all' ? (
                <>
                  Bạn có chắc chắn muốn xóa vĩnh viễn tất cả{' '}
                  <strong>{deleteTarget.count} công việc</strong> trong Kho lưu trữ? Thao tác này không thể hoàn tác.
                </>
              ) : (
                <>
                  Bạn có chắc chắn muốn xóa vĩnh viễn{' '}
                  <strong>{deleteTarget.label}</strong>? Thao tác này không thể hoàn tác.
                </>
              )}
            </p>
            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-sm font-medium text-white hover:bg-rose-700"
              >
                <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                Xác nhận xóa
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function WorkspacePage() {
  return (
    <Suspense fallback={<WorkspaceSkeleton />}>
      <WorkspaceContent />
    </Suspense>
  );
}
