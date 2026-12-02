'use client';

import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  CalendarDays,
  Check,
  Clock,
  Copy,
  FilePlus2,
  History,
  Link2,
  ListTree,
  Maximize2,
  Minimize2,
  Pin,
  Plus,
  RotateCcw,
  Share2,
  Sparkles,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChatPanel } from '../../../features/chat/ChatPanel';
import { NoteRichEditor } from '../../../features/notes/NoteRichEditor';
import { NOTE_TEMPLATES } from '../../../features/notes/note-templates';
import {
  createNotesApiClient,
  type NoteRevisionItem,
  type NoteShareStatus,
  type RelatedNoteItem,
} from '../../../features/notes/notes-api';
import { TagBadge } from '../../../features/tags/TagBadge';
import { createTagsApiClient, type TagItem } from '../../../features/tags/tags-api';
import type { TaskItem } from '../../../features/tasks/tasks-api';
import {
  computeNoteStats,
  extractNoteHeadings,
  formatDateTimeVi,
  formatDisplayDate,
  formatTaskStatusLabel,
} from '../../../features/tasks/workspace-helpers';
import { ThemeToggleButton } from '../../../features/ui/ThemeProvider';
import { useToast } from '../../../features/ui/ToastProvider';
import { statusBadgeClass } from '../../../features/workspace/ui-tokens';

const notesApi = createNotesApiClient();
const tagsApi = createTagsApiClient();

function NoteEditorContent() {
  const params = useParams<{ noteId: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const toast = useToast();
  const noteId = params?.noteId ?? 'new';
  const isNew = noteId === 'new';
  const templateParam = searchParams.get('template');
  const initialTemplate = isNew
    ? NOTE_TEMPLATES.find((t) => t.id === templateParam)
    : undefined;

  const [title, setTitle] = useState(() => initialTemplate?.title ?? '');
  const [body, setBody] = useState(() => initialTemplate?.body ?? '');
  const [templateApplyCount, setTemplateApplyCount] = useState(0);
  const [appliedTemplateId, setAppliedTemplateId] = useState(
    () => initialTemplate?.id ?? null,
  );
  const editorRevisionKey = appliedTemplateId
    ? `tpl-${appliedTemplateId}-${templateApplyCount}`
    : noteId;
  const [isPinned, setIsPinned] = useState(false);
  const [noteTags, setNoteTags] = useState<TagItem[]>([]);
  const [allTags, setAllTags] = useState<TagItem[]>([]);
  const [timestamp, setTimestamp] = useState<string>(() => new Date().toISOString());
  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  const [syncStatus, setSyncStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [focusMode, setFocusMode] = useState(false);
  const [backlinks, setBacklinks] = useState<TaskItem[]>([]);
  const [relatedNotes, setRelatedNotes] = useState<RelatedNoteItem[]>([]);
  const [revisionsOpen, setRevisionsOpen] = useState(false);
  const [revisions, setRevisions] = useState<NoteRevisionItem[]>([]);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [shareStatus, setShareStatus] = useState<NoteShareStatus | null>(null);
  const [shareExpiresDays, setShareExpiresDays] = useState<'7' | '30' | 'never'>('7');
  const [generatedShareUrl, setGeneratedShareUrl] = useState<string | null>(null);
  const [shareBusy, setShareBusy] = useState(false);
  const editorContainerRef = useRef<HTMLDivElement | null>(null);
  const titleInputRef = useRef<HTMLTextAreaElement | null>(null);
  const lastSyncedRef = useRef<{ title: string; body: string }>({ title: '', body: '' });
  const latestDraftRef = useRef<{ title: string; body: string }>({ title: '', body: '' });
  const autosaveInFlightRef = useRef(false);
  const autosaveTimerRef = useRef<number | null>(null);
  const loadedNoteRef = useRef(false);

  useEffect(() => {
    const el = titleInputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [title, loading, focusMode]);

  useEffect(() => {
    let active = true;
    void tagsApi
      .listTags()
      .then((res) => {
        if (active) setAllTags(res.items);
      })
      .catch(() => {});

    if (isNew) {
      return () => {
        active = false;
      };
    }

    void Promise.all([
      notesApi.getNote(noteId),
      notesApi.listLinkedTasks(noteId, 1, 20).catch(() => ({ items: [] })),
      notesApi.getRelatedNotes(noteId).catch(() => ({ items: [] })),
    ])
      .then(([note, linked, related]) => {
        if (!active) return;
        loadedNoteRef.current = true;
        lastSyncedRef.current = { title: note.title.trim(), body: note.body };
        latestDraftRef.current = { title: note.title, body: note.body };
        setTitle(note.title);
        setBody(note.body);
        setAppliedTemplateId(null);
        setIsPinned(Boolean(note.isPinned));
        setNoteTags(note.tags ?? []);
        setTimestamp(note.updatedAt || note.startsAt);
        setBacklinks(linked.items);
        setRelatedNotes(related.items);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setErrorMsg(
          err instanceof Error ? err.message : 'Không thể tải ghi chú.',
        );
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isNew, noteId]);

  const flushLiveAutosave = useCallback(async () => {
    if (isNew || !loadedNoteRef.current || autosaveInFlightRef.current) return;
    autosaveInFlightRef.current = true;
    try {
      let syncedAny = false;
      for (let i = 0; i < 6; i += 1) {
        const draftTitle = latestDraftRef.current.title.trim();
        const draftBody = latestDraftRef.current.body;
        if (!draftTitle) break;
        if (
          draftTitle === lastSyncedRef.current.title &&
          draftBody === lastSyncedRef.current.body
        ) {
          break;
        }
        if (!syncedAny) {
          setSyncStatus('saving');
        }
        const updated = await notesApi.updateNote(noteId, {
          title: draftTitle,
          body: draftBody,
          saveRevision: false,
        });
        lastSyncedRef.current = { title: draftTitle, body: draftBody };
        setTimestamp(updated.updatedAt);
        syncedAny = true;
      }
      if (syncedAny) {
        setSyncStatus('saved');
      }
    } catch {
      setSyncStatus('error');
    } finally {
      autosaveInFlightRef.current = false;
    }
  }, [isNew, noteId]);

  useEffect(() => {
    latestDraftRef.current = { title, body };
    if (isNew || loading || !loadedNoteRef.current) return;
    const trimmed = title.trim();
    if (!trimmed) return;
    if (
      trimmed === lastSyncedRef.current.title &&
      body === lastSyncedRef.current.body
    ) {
      return;
    }
    if (autosaveTimerRef.current !== null) {
      window.clearTimeout(autosaveTimerRef.current);
    }
    autosaveTimerRef.current = window.setTimeout(() => {
      autosaveTimerRef.current = null;
      void flushLiveAutosave();
    }, 350);

    return () => {
      if (autosaveTimerRef.current !== null) {
        window.clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = null;
      }
    };
  }, [body, flushLiveAutosave, isNew, loading, title]);

  const headings = useMemo(() => extractNoteHeadings(body), [body]);
  const stats = useMemo(() => computeNoteStats(body), [body]);

  function scrollToHeading(headingIndex: number) {
    const container = editorContainerRef.current;
    if (!container) return;
    const nodes = container.querySelectorAll('h1, h2, h3');
    const target = nodes[headingIndex];
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }

  function applyTemplate(templateId: string) {
    const tpl = NOTE_TEMPLATES.find((t) => t.id === templateId);
    if (!tpl) return;
    setTitle(tpl.title);
    setBody(tpl.body);
    setAppliedTemplateId(tpl.id);
    setTemplateApplyCount((c) => c + 1);
  }

  async function openShareModal() {
    if (isNew) return;
    setShareModalOpen(true);
    setShareBusy(true);
    try {
      const status = await notesApi.getShareStatus(noteId);
      setShareStatus(status);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Không thể tải trạng thái chia sẻ.');
    } finally {
      setShareBusy(false);
    }
  }

  async function handleCreateShareLink() {
    if (isNew) return;
    setShareBusy(true);
    try {
      const days = shareExpiresDays === 'never' ? null : Number(shareExpiresDays);
      const created = await notesApi.createShare(noteId, days);
      const fullUrl =
        typeof window !== 'undefined'
          ? `${window.location.origin}${created.sharePath}`
          : created.sharePath;
      setGeneratedShareUrl(fullUrl);
      setShareStatus({
        active: true,
        shareId: created.shareId,
        expiresAt: created.expiresAt,
        viewCount: 0,
        createdAt: created.createdAt,
      });
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(fullUrl).catch(() => {});
      }
      toast.success('Đã tạo link chia sẻ công khai và sao chép vào clipboard.');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Không thể tạo link chia sẻ.');
    } finally {
      setShareBusy(false);
    }
  }

  async function handleRevokeShareLink() {
    if (isNew) return;
    setShareBusy(true);
    try {
      await notesApi.revokeShare(noteId);
      setShareStatus({ active: false });
      setGeneratedShareUrl(null);
      toast.success('Đã thu hồi quyền truy cập công khai.');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Không thể thu hồi link chia sẻ.');
    } finally {
      setShareBusy(false);
    }
  }

  async function handleTogglePin() {
    if (isNew) return;
    try {
      const updated = await notesApi.updateNote(noteId, { isPinned: !isPinned });
      setIsPinned(Boolean(updated.isPinned));
      toast.success(updated.isPinned ? 'Đã ghim ghi chú.' : 'Đã bỏ ghim ghi chú.');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Không thể cập nhật ghim.');
    }
  }

  async function handleAttachTag(tag: TagItem) {
    if (isNew) return;
    try {
      await tagsApi.attachToNote(noteId, tag.id);
      setNoteTags((prev) => [...prev, tag]);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Không thể gắn thẻ.');
    }
  }

  async function handleDetachTag(tagId: string) {
    if (isNew) return;
    try {
      await tagsApi.detachFromNote(noteId, tagId);
      setNoteTags((prev) => prev.filter((t) => t.id !== tagId));
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Không thể gỡ thẻ.');
    }
  }

  async function openRevisionsModal() {
    if (isNew) return;
    setRevisionsOpen(true);
    try {
      const res = await notesApi.listRevisions(noteId);
      setRevisions(res.items);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Không thể tải lịch sử phiên bản.');
    }
  }

  async function handleRestoreRevision(revisionId: string) {
    if (isNew) return;
    try {
      const updated = await notesApi.restoreRevision(noteId, revisionId);
      lastSyncedRef.current = { title: updated.title.trim(), body: updated.body };
      latestDraftRef.current = { title: updated.title, body: updated.body };
      setTitle(updated.title);
      setBody(updated.body);
      setAppliedTemplateId('restored');
      setTemplateApplyCount((c) => c + 1);
      setTimestamp(updated.updatedAt);
      setSyncStatus('saved');
      setRevisionsOpen(false);
      toast.success('Đã khôi phục phiên bản ghi chú.');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Không thể khôi phục phiên bản.');
    }
  }

  async function handleSave() {
    if (!title.trim()) {
      toast.error('Vui lòng nhập tiêu đề ghi chú.');
      return;
    }
    if (autosaveTimerRef.current !== null) {
      window.clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    setErrorMsg(null);
    setSaving(true);
    try {
      if (isNew) {
        const created = await notesApi.createNote({
          title: title.trim(),
          body,
        });
        toast.success('Đã lưu ghi chú mới.');
        router.replace(`/notes/${created.id}`);
      } else {
        const updated = await notesApi.updateNote(noteId, {
          title: title.trim(),
          body,
          saveRevision: true,
        });
        lastSyncedRef.current = { title: title.trim(), body };
        setTimestamp(updated.updatedAt);
        setSyncStatus('saved');
        toast.success('Đã cập nhật ghi chú.');
        router.push('/workspace?tab=notes');
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Không thể lưu ghi chú.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (isNew) return;
    setSaving(true);
    try {
      await notesApi.deleteNote(noteId);
      router.replace('/workspace?tab=notes');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể xóa ghi chú.');
      setSaving(false);
    }
  }

  return (
    <div className="min-h-screen bg-[var(--surface-page)] pb-24 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <header className="sticky top-0 z-20 border-b border-slate-100 bg-[var(--surface-card-translucent)] backdrop-blur-sm dark:border-slate-800 dark:bg-slate-900/95">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-1.5 px-3 py-2.5 sm:gap-2 sm:px-6 sm:py-3">
          <Link
            href="/workspace?tab=notes"
            className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-blue-600 transition-colors hover:bg-blue-50 sm:gap-1.5 sm:text-sm dark:text-blue-400 dark:hover:bg-blue-950/60"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" strokeWidth={2} />
            <span>Ghi chú</span>
          </Link>

          <div className="hidden items-center gap-3 text-xs text-slate-400 sm:inline-flex">
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3.5 w-3.5" strokeWidth={1.75} />
              {formatDateTimeVi(timestamp)}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 px-2 py-0.5 text-[11px] text-slate-500 dark:border-slate-700 dark:text-slate-400">
              <BookOpen className="h-3 w-3" strokeWidth={1.75} />
              {stats.words} từ · {stats.readingMinutes} phút đọc
            </span>
            {!isNew && syncStatus !== 'idle' && (
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                  syncStatus === 'error'
                    ? 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300'
                    : syncStatus === 'saving'
                      ? 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300'
                      : 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                }`}
              >
                {syncStatus === 'saving'
                  ? 'Đang đồng bộ...'
                  : syncStatus === 'error'
                    ? 'Lỗi đồng bộ'
                    : 'Đã lưu tự động'}
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1 sm:gap-2">
            <ThemeToggleButton className="p-1.5" />
            {!isNew && (
              <>
                <button
                  type="button"
                  onClick={() => void openShareModal()}
                  aria-label="Chia sẻ công khai"
                  title="Chia sẻ link chỉ đọc"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 p-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-blue-50 hover:text-blue-600 sm:px-2.5 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-blue-950/60"
                >
                  <Share2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span className="hidden sm:inline">Chia sẻ</span>
                </button>
                <button
                  type="button"
                  onClick={() => void openRevisionsModal()}
                  aria-label="Lịch sử phiên bản"
                  title="Lịch sử phiên bản"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 p-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 sm:px-2.5 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <History className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span className="hidden sm:inline">Lịch sử</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleTogglePin()}
                aria-label={isPinned ? 'Bỏ ghim ghi chú' : 'Ghim ghi chú'}
                title={isPinned ? 'Bỏ ghim' : 'Ghim lên đầu'}
                className={`inline-flex items-center gap-1 rounded-lg border p-1.5 text-xs font-medium transition-colors sm:px-2.5 ${
                  isPinned
                    ? 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300'
                    : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <Pin className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span className="hidden sm:inline">{isPinned ? 'Đã ghim' : 'Ghim'}</span>
              </button>
              </>
            )}

            <button
              type="button"
              onClick={() => setFocusMode((v) => !v)}
              aria-label={focusMode ? 'Thoát chế độ tập trung' : 'Chế độ tập trung'}
              title={focusMode ? 'Thoát chế độ tập trung' : 'Chế độ tập trung'}
              className={`inline-flex items-center gap-1.5 rounded-lg border p-1.5 text-xs font-medium transition-colors sm:px-2.5 ${
                focusMode
                  ? 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300'
                  : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              {focusMode ? (
                <Minimize2 className="h-3.5 w-3.5" strokeWidth={1.75} />
              ) : (
                <Maximize2 className="h-3.5 w-3.5" strokeWidth={1.75} />
              )}
              <span className="hidden sm:inline">
                {focusMode ? 'Hiện thanh bên' : 'Tập trung'}
              </span>
            </button>

            {!isNew && (
              <button
                type="button"
                aria-label="Xóa ghi chú"
                onClick={() => setConfirmDelete(true)}
                className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 sm:p-2 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
              >
                <Trash2 className="h-4 w-4" strokeWidth={1.75} />
              </button>
            )}
            <button
              type="button"
              onClick={handleSave}
              disabled={saving || loading}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-700 disabled:opacity-50 sm:gap-1.5 sm:px-3.5 sm:text-sm"
            >
              <Check className="h-3.5 w-3.5 sm:h-4 sm:w-4" strokeWidth={2} />
              {saving ? 'Đang lưu...' : 'Xong'}
            </button>
          </div>
        </div>
      </header>

      <main
        className={`mx-auto px-3 py-4 sm:px-6 sm:py-8 ${
          focusMode ? 'max-w-3xl' : 'grid max-w-6xl gap-6 lg:grid-cols-[minmax(0,1fr)_280px] lg:gap-8'
        }`}
      >
        <div className="min-w-0">
          {isNew && (
            <div className="mb-5 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-900/70">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                <FilePlus2 className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" strokeWidth={1.75} />
                Mẫu nhanh:
              </span>
              {NOTE_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => applyTemplate(tpl.id)}
                  className="rounded-lg border border-slate-200 bg-[var(--surface-elevated)] px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:border-blue-300 hover:text-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-blue-700"
                >
                  {tpl.label}
                </button>
              ))}
            </div>
          )}

          {errorMsg && (
            <p className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-sm text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/50 dark:text-rose-300">
              {errorMsg}
            </p>
          )}

          {loading ? (
            <div className="space-y-4 py-6">
              <div className="h-9 w-2/3 animate-pulse rounded-lg bg-slate-200 dark:bg-slate-800" />
              <div className="h-10 w-full animate-pulse rounded-xl bg-slate-100 dark:bg-slate-900" />
              <div className="h-64 w-full animate-pulse rounded-xl bg-slate-50 dark:bg-slate-900/60" />
            </div>
          ) : (
            <div className="space-y-4">
              <textarea
                ref={titleInputRef}
                rows={1}
                autoFocus
                placeholder="Tiêu đề"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    editorContainerRef.current?.focus();
                  }
                }}
                className="w-full resize-none overflow-hidden border-0 bg-transparent p-0 text-2xl leading-tight font-bold tracking-tight text-slate-900 placeholder:text-slate-300 focus:outline-none sm:text-3xl dark:text-slate-50 dark:placeholder:text-slate-600"
              />
              <NoteRichEditor
                key={editorRevisionKey}
                initialContent={body}
                onChange={setBody}
                editorContainerRef={editorContainerRef}
              />
            </div>
          )}
        </div>

        {!focusMode && !loading && (
          <aside className="min-w-0 space-y-5 lg:sticky lg:top-20 lg:self-start">
            {/* Tags panel */}
            {!isNew && (
              <section className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/70">
                <h2 className="mb-3 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                  <Tag className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" strokeWidth={2} />
                  Thẻ phân loại ({noteTags.length})
                </h2>
                <div className="flex flex-wrap gap-1.5">
                  {noteTags.map((tag) => (
                    <TagBadge
                      key={tag.id}
                      tag={tag}
                      onRemove={() => void handleDetachTag(tag.id)}
                    />
                  ))}
                  {allTags
                    .filter((t) => !noteTags.some((nt) => nt.id === t.id))
                    .map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => void handleAttachTag(t)}
                        className="inline-flex items-center gap-1 rounded-full border border-dashed border-slate-300 px-2 py-0.5 text-[11px] font-medium text-slate-500 hover:border-blue-400 hover:text-blue-600 dark:border-slate-700 dark:text-slate-400"
                      >
                        <Plus className="h-2.5 w-2.5" strokeWidth={2} />
                        {t.name}
                      </button>
                    ))}
                  {allTags.length === 0 && (
                    <p className="text-xs text-slate-400">
                      Tạo thẻ phân loại trong trang Ghi chú để gắn vào đây.
                    </p>
                  )}
                </div>
              </section>
            )}

            {/* Outline panel */}
            <section className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/70">
              <h2 className="mb-3 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                <ListTree className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" strokeWidth={2} />
                Mục lục ({headings.length})
              </h2>
              {headings.length === 0 ? (
                <p className="text-xs text-slate-400">
                  Dùng H1, H2 hoặc H3 trên thanh công cụ để tạo mục lục tự động.
                </p>
              ) : (
                <ul className="space-y-1">
                  {headings.map((h) => (
                    <li key={`${h.index}-${h.text}`}>
                      <button
                        type="button"
                        onClick={() => scrollToHeading(h.index)}
                        style={{ paddingLeft: `${(h.level - 1) * 12 + 8}px` }}
                        className="w-full truncate rounded-lg py-1 pr-2 text-left text-xs font-medium text-slate-600 transition-colors hover:bg-[var(--surface-elevated)] hover:text-blue-600 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-blue-400"
                      >
                        {h.text}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Backlinks panel */}
            {!isNew && (
              <section className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/70">
                <h2 className="mb-3 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                  <Link2 className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" strokeWidth={2} />
                  Công việc liên kết ({backlinks.length})
                </h2>
                {backlinks.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    Chưa có công việc nào gắn ghi chú này.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {backlinks.map((task) => (
                      <li
                        key={task.id}
                        className="rounded-xl border border-slate-200 bg-[var(--surface-elevated)] p-2.5 dark:border-slate-800 dark:bg-slate-950/60"
                      >
                        <Link
                          href="/workspace?tab=tasks"
                          className="block truncate text-xs font-semibold text-slate-900 hover:text-blue-600 dark:text-slate-100 dark:hover:text-blue-400"
                        >
                          {task.title}
                        </Link>
                        <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-slate-400">
                          <span className="inline-flex items-center gap-1">
                            <CalendarDays className="h-3 w-3" strokeWidth={1.75} />
                            {formatDisplayDate(task.scheduledDate)}
                          </span>
                          <span
                            className={`rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${statusBadgeClass(task.displayStatus)}`}
                          >
                            {formatTaskStatusLabel(task.displayStatus, task.lateDays)}
                          </span>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}

            {/* Related Notes panel */}
            {!isNew && relatedNotes.length > 0 && (
              <section className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/70">
                <h2 className="mb-3 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                  <Sparkles className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" strokeWidth={2} />
                  Ghi chú liên quan ({relatedNotes.length})
                </h2>
                <ul className="space-y-2">
                  {relatedNotes.map((rel) => (
                    <li key={rel.id}>
                      <Link
                        href={`/notes/${rel.id}`}
                        className="block rounded-xl border border-slate-200 bg-[var(--surface-card)] p-2.5 transition-colors hover:border-blue-400 dark:border-slate-800 dark:bg-slate-900"
                      >
                        <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {rel.title}
                        </p>
                        <p className="mt-0.5 text-[10px] text-slate-400">
                          {rel.reason === 'semantic'
                            ? `Tương đồng ngữ nghĩa (${Math.round(rel.similarity * 100)}%)`
                            : 'Cùng thẻ phân loại'}
                        </p>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </aside>
        )}
      </main>

      {revisionsOpen && (
        <div
          className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs"
          onClick={() => setRevisionsOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="animate-modal-in max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-[var(--surface-card)] p-4 shadow-xl sm:p-6 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="mb-4 flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
                <History className="h-4.5 w-4.5 text-blue-600 dark:text-blue-400" strokeWidth={2} />
                Lịch sử phiên bản (tối đa 10 bản gần nhất)
              </h2>
              <button
                type="button"
                onClick={() => setRevisionsOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" strokeWidth={1.75} />
              </button>
            </div>
            {revisions.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                Chưa có phiên bản trước đó. Mỗi lần chỉnh sửa nội dung, bản cũ sẽ tự động được lưu tại đây.
              </p>
            ) : (
              <ul className="max-h-80 space-y-2.5 overflow-y-auto">
                {revisions.map((rev) => (
                  <li
                    key={rev.id}
                    className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {rev.title}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-400">
                        Lưu lúc {formatDateTimeVi(rev.createdAt)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleRestoreRevision(rev.id)}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-100 dark:border-blue-900/60 dark:bg-blue-950/50 dark:text-blue-300"
                    >
                      <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
                      Khôi phục
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {shareModalOpen && (
        <div className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs">
          <div className="animate-modal-in w-full max-w-md rounded-2xl border border-slate-200 bg-[var(--surface-card)] p-5 shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
                <Share2 className="h-4.5 w-4.5 text-blue-600 dark:text-blue-400" strokeWidth={2} />
                Chia sẻ ghi chú chỉ đọc
              </h2>
              <button
                type="button"
                onClick={() => setShareModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" strokeWidth={2} />
              </button>
            </div>
            <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
              Bất kỳ ai có liên kết đều có thể đọc ghi chú này và tự động nhận cập nhật trực tiếp mỗi khi bạn chỉnh sửa.
            </p>

            {shareStatus?.active && (
              <div className="mb-4 rounded-xl border border-blue-200 bg-blue-50/70 p-3 text-xs text-blue-900 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-200">
                <p className="font-semibold">Đang bật chia sẻ công khai</p>
                <p className="mt-0.5 opacity-80">
                  Lượt xem: {shareStatus.viewCount ?? 0} ·{' '}
                  {shareStatus.expiresAt
                    ? `Hết hạn: ${formatDateTimeVi(shareStatus.expiresAt)}`
                    : 'Không giới hạn thời gian'}
                </p>
                {generatedShareUrl && (
                  <div className="mt-2 flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={generatedShareUrl}
                      className="flex-1 rounded-lg border border-blue-200 bg-[var(--surface-input)] px-2.5 py-1.5 font-mono text-[11px] text-slate-800 dark:border-blue-800 dark:bg-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (typeof navigator !== 'undefined' && navigator.clipboard) {
                          void navigator.clipboard.writeText(generatedShareUrl);
                          toast.success('Đã sao chép liên kết.');
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-700"
                    >
                      <Copy className="h-3.5 w-3.5" strokeWidth={2} />
                      Copy
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="mb-4">
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                Thời hạn liên kết mới
              </label>
              <select
                value={shareExpiresDays}
                onChange={(e) =>
                  setShareExpiresDays(e.target.value as '7' | '30' | 'never')
                }
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value="7">7 ngày</option>
                <option value="30">30 ngày</option>
                <option value="never">Không giới hạn</option>
              </select>
            </div>

            <div className="flex items-center justify-between gap-2">
              {shareStatus?.active ? (
                <button
                  type="button"
                  disabled={shareBusy}
                  onClick={() => void handleRevokeShareLink()}
                  className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300"
                >
                  Thu hồi link
                </button>
              ) : (
                <span />
              )}
              <button
                type="button"
                disabled={shareBusy}
                onClick={() => void handleCreateShareLink()}
                className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {shareBusy
                  ? 'Đang xử lý...'
                  : shareStatus?.active
                    ? 'Tạo link mới (thay thế cũ)'
                    : 'Tạo link công khai'}
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmDelete && (
        <div className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs">
          <div className="animate-modal-in w-full max-w-sm rounded-2xl border border-slate-200 bg-[var(--surface-card)] p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-3 flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-rose-50 text-rose-600 dark:bg-rose-950/50 dark:text-rose-400">
                <AlertTriangle className="h-5 w-5" strokeWidth={1.75} />
              </span>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Xóa ghi chú?
              </h2>
            </div>
            <p className="mb-5 text-sm text-slate-600 dark:text-slate-300">
              Bạn có chắc chắn muốn xóa ghi chú <strong>{title || 'này'}</strong>?
            </p>
            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={handleDelete}
                className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-medium text-white hover:bg-rose-700"
              >
                Xóa
              </button>
            </div>
          </div>
        </div>
      )}

      <ChatPanel
        onTaskChanged={() => {
          if (!isNew) {
            void notesApi
              .listLinkedTasks(noteId, 1, 20)
              .then((linked) => setBacklinks(linked.items))
              .catch(() => {});
          }
        }}
      />
    </div>
  );
}

export default function NoteEditorPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-[var(--surface-page)] text-sm text-slate-500 dark:bg-slate-950 dark:text-slate-400">
          Đang mở ghi chú...
        </main>
      }
    >
      <NoteEditorContent />
    </Suspense>
  );
}
