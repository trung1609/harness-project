'use client';

import { BookOpen, Clock, FileWarning, ListTree, Lock } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  createNotesApiClient,
  type PublicSharedNote,
} from '../../../features/notes/notes-api';
import { ApiError } from '../../../lib/api/client';
import { TAG_COLOR_CLASSES } from '../../../features/tags/TagBadge';
import type { TagColor } from '../../../features/tags/tags-api';
import {
  computeNoteStats,
  extractNoteHeadings,
  formatDateTimeVi,
} from '../../../features/tasks/workspace-helpers';
import { ThemeToggleButton } from '../../../features/ui/ThemeProvider';

const notesApi = createNotesApiClient();

export default function PublicNoteViewerPage() {
  const params = useParams<{ token: string }>();
  const token = params?.token ?? '';

  const [note, setNote] = useState<PublicSharedNote | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [liveState, setLiveState] = useState<'connecting' | 'live' | 'polling'>('connecting');
  const [justUpdated, setJustUpdated] = useState(false);

  const latestSignatureRef = useRef('');
  const latestUpdatedAtRef = useRef('');
  const flashTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!token) {
      return;
    }
    let active = true;
    void notesApi
      .getPublicNote(token)
      .then((res) => {
        if (!active) return;
        latestUpdatedAtRef.current = res.updatedAt;
        latestSignatureRef.current = `${res.updatedAt}:${res.title.length}:${res.bodyHtml.length}:${res.tags.length}`;
        setNote(res);
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setNotFound(true);
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  const hasNote = note !== null;

  useEffect(() => {
    if (!token || !hasNote || notFound) return;

    let active = true;
    let source: EventSource | null = null;
    let pollTimer: number | null = null;

    let snapshotUnsupported = false;
    let lastFallbackPollMs = 0;

    const applyUpdatedNote = (next: PublicSharedNote) => {
      if (!active) return;
      const sig = `${next.updatedAt}:${next.title.length}:${next.bodyHtml.length}:${next.tags.length}`;
      if (sig === latestSignatureRef.current) return;
      latestSignatureRef.current = sig;
      latestUpdatedAtRef.current = next.updatedAt;
      setNote(next);
      setJustUpdated(true);
      if (flashTimerRef.current !== null) {
        window.clearTimeout(flashTimerRef.current);
      }
      flashTimerRef.current = window.setTimeout(() => {
        if (active) setJustUpdated(false);
      }, 2500);
    };

    const runSnapshotSync = async () => {
      if (!active) return;
      try {
        if (snapshotUnsupported) {
          const now = Date.now();
          if (now - lastFallbackPollMs < 4000) return;
          lastFallbackPollMs = now;
          const fallbackNote = await notesApi.getPublicNote(token);
          if (!active) return;
          applyUpdatedNote(fallbackNote);
          return;
        }
        const res = await notesApi.syncPublicNote(
          token,
          latestUpdatedAtRef.current || undefined,
        );
        if (!active) return;
        if (res.changed) {
          applyUpdatedNote(res.note);
        }
      } catch (err: unknown) {
        if (!active) return;
        if (err instanceof ApiError && err.status === 404) {
          if (err.message === 'Shared note not found') {
            setNote(null);
            setNotFound(true);
          } else {
            // Older BE instance without /snapshot route yet: fall back cleanly
            snapshotUnsupported = true;
            lastFallbackPollMs = Date.now();
          }
        }
      }
    };

    if (typeof EventSource !== 'undefined') {
      source = new EventSource(
        `/api/v1/public/notes/${encodeURIComponent(token)}/stream`,
      );
      source.addEventListener('open', () => {
        if (active) setLiveState('live');
      });
      source.addEventListener('note_update', (event) => {
        if (!active) return;
        setLiveState('live');
        try {
          const parsed = JSON.parse((event as MessageEvent<string>).data) as PublicSharedNote;
          applyUpdatedNote(parsed);
        } catch {
          // Ignore malformed SSE payload
        }
      });
      source.addEventListener('share_revoked', () => {
        if (!active) return;
        source?.close();
        setNote(null);
        setNotFound(true);
      });
      source.onerror = () => {
        if (active) setLiveState('polling');
      };
    }

    pollTimer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      // Poll faster while SSE is reconnecting, and gently every 8s as safety net
      if (!source || source.readyState !== EventSource.OPEN) {
        void runSnapshotSync();
      }
    }, 1500);

    return () => {
      active = false;
      source?.close();
      if (pollTimer !== null) window.clearInterval(pollTimer);
      if (flashTimerRef.current !== null) {
        window.clearTimeout(flashTimerRef.current);
        flashTimerRef.current = null;
      }
    };
  }, [hasNote, notFound, token]);

  const headings = useMemo(
    () => (note ? extractNoteHeadings(note.bodyHtml) : []),
    [note],
  );
  const stats = useMemo(
    () => (note ? computeNoteStats(note.bodyHtml) : { words: 0, readingMinutes: 0 }),
    [note],
  );

  if (loading && token) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[var(--surface-page)] p-6 text-sm text-slate-500 dark:bg-slate-950 dark:text-slate-400">
        Đang tải ghi chú được chia sẻ...
      </main>
    );
  }

  if (notFound || !note || !token) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[var(--surface-page)] p-6 dark:bg-slate-950">
        <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-[var(--surface-card)] p-8 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400">
            <FileWarning className="h-6 w-6" strokeWidth={1.75} />
          </div>
          <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Liên kết không tồn tại hoặc đã hết hạn
          </h1>
          <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
            Ghi chú này có thể đã được chủ sở hữu thu hồi quyền chia sẻ hoặc chuyển vào thùng rác.
          </p>
          <Link
            href="/"
            className="mt-5 inline-flex items-center justify-center rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
          >
            Về trang chủ
          </Link>
        </div>
      </main>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--surface-page)] pb-20 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <header className="sticky top-0 z-20 border-b border-slate-200/80 bg-[var(--surface-card-translucent)] backdrop-blur-sm dark:border-slate-800 dark:bg-slate-900/95">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 px-3 py-2.5 sm:gap-3 sm:px-6 sm:py-3">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5 sm:gap-2">
            <span className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-medium text-blue-700 sm:gap-1.5 sm:px-3 sm:text-xs dark:border-blue-800 dark:bg-blue-950/70 dark:text-blue-300">
              <Lock className="h-3 w-3 shrink-0 sm:h-3.5 sm:w-3.5" strokeWidth={2} />
              <span className="sm:hidden">Chỉ đọc</span>
              <span className="hidden sm:inline">Chia sẻ chỉ đọc</span>
            </span>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors sm:text-xs ${
                justUpdated
                  ? 'border-emerald-300 bg-emerald-100 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/80 dark:text-emerald-200'
                  : liveState === 'live'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/80 dark:bg-emerald-950/50 dark:text-emerald-300'
                    : 'border-slate-200 bg-[var(--surface-card)] text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  liveState === 'live'
                    ? 'animate-pulse bg-emerald-500'
                    : 'bg-blue-500'
                }`}
              />
              {justUpdated
                ? 'Vừa cập nhật'
                : liveState === 'live'
                  ? 'Đang đồng bộ trực tiếp'
                  : 'Tự động cập nhật'}
            </span>
          </div>

          <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
            <span className="hidden items-center gap-1 sm:inline-flex">
              <BookOpen className="h-3.5 w-3.5" strokeWidth={1.75} />
              {stats.words} từ · {stats.readingMinutes} phút đọc
            </span>
            <ThemeToggleButton className="p-1.5" />
          </div>
        </div>
      </header>

      <main
        className={`mx-auto px-3 py-5 sm:px-6 sm:py-8 ${
          headings.length > 0
            ? 'grid max-w-5xl gap-5 lg:grid-cols-[minmax(0,1fr)_240px] lg:gap-8'
            : 'max-w-3xl'
        }`}
      >
        {headings.length > 0 && (
          <details className="rounded-2xl border border-slate-200 bg-[var(--surface-card)] px-4 py-3 lg:hidden dark:border-slate-800 dark:bg-slate-900">
            <summary className="flex cursor-pointer list-none items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
              <span className="inline-flex items-center gap-1.5">
                <ListTree className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" strokeWidth={2} />
                Mục lục ({headings.length})
              </span>
              <span className="text-[11px] font-medium normal-case text-blue-600 dark:text-blue-400">
                Xem nhanh
              </span>
            </summary>
            <ul className="mt-2.5 space-y-1.5 border-t border-slate-100 pt-2.5 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-300">
              {headings.map((h, idx) => (
                <li
                  key={`mobile-${h.text}-${idx}`}
                  style={{ paddingLeft: `${(h.level - 1) * 10}px` }}
                  className="truncate"
                >
                  {h.text}
                </li>
              ))}
            </ul>
          </details>
        )}

        <article className="min-w-0 rounded-2xl border border-slate-200 bg-[var(--surface-card)] p-4 shadow-xs sm:rounded-3xl sm:p-8 lg:p-10 dark:border-slate-800 dark:bg-slate-900">
          <h1 className="break-words text-xl font-bold tracking-tight text-slate-900 sm:text-3xl dark:text-slate-50">
            {note.title}
          </h1>

          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3.5 w-3.5" strokeWidth={1.75} />
              Cập nhật: {formatDateTimeVi(note.updatedAt)}
            </span>
            {note.tags.map((tag) => {
              const colorClass =
                TAG_COLOR_CLASSES[(tag.color as TagColor) ?? 'blue'] ??
                TAG_COLOR_CLASSES.blue;
              return (
                <span
                  key={tag.name}
                  className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${colorClass}`}
                >
                  #{tag.name}
                </span>
              );
            })}
          </div>

          <div
            className="prose prose-slate mt-5 max-w-none break-words leading-relaxed text-slate-800 sm:mt-6 dark:prose-invert dark:text-slate-200 [&_a]:text-blue-600 [&_a]:underline dark:[&_a]:text-blue-400 [&_blockquote]:my-3 [&_blockquote]:border-l-4 [&_blockquote]:border-blue-500 [&_blockquote]:bg-blue-50/50 [&_blockquote]:py-2 [&_blockquote]:pr-3 [&_blockquote]:pl-4 [&_blockquote]:italic dark:[&_blockquote]:bg-blue-950/30 [&_h1]:mt-6 [&_h1]:text-xl [&_h1]:font-bold [&_h2]:mt-5 [&_h2]:text-lg [&_h2]:font-semibold [&_h3]:mt-4 [&_h3]:text-base [&_h3]:font-semibold [&_hr]:my-4 [&_hr]:border-slate-200 dark:[&_hr]:border-slate-800 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-2.5 [&_pre]:my-3 [&_pre]:overflow-x-auto [&_pre]:rounded-xl [&_pre]:bg-slate-100 [&_pre]:p-3.5 [&_pre]:font-mono [&_pre]:text-sm dark:[&_pre]:bg-slate-800 max-md:[&_table]:block max-md:[&_table]:max-w-full max-md:[&_table]:overflow-x-auto [&_table]:my-3 [&_table]:w-full [&_table]:border-collapse [&_td]:border [&_td]:border-slate-300 [&_td]:px-2 [&_td]:py-1.5 sm:[&_td]:px-3 sm:[&_td]:py-2 dark:[&_td]:border-slate-700 [&_th]:border [&_th]:border-slate-300 [&_th]:bg-blue-50/80 [&_th]:px-2 [&_th]:py-1.5 [&_th]:text-left [&_th]:font-semibold sm:[&_th]:px-3 sm:[&_th]:py-2 dark:[&_th]:border-slate-700 dark:[&_th]:bg-blue-950/50 [&_ul]:list-disc [&_ul]:pl-5"
            dangerouslySetInnerHTML={{ __html: note.bodyHtml }}
          />
        </article>

        {headings.length > 0 && (
          <aside className="hidden lg:block">
            <div className="sticky top-20 rounded-2xl border border-slate-200 bg-[var(--surface-card)] p-4 dark:border-slate-800 dark:bg-slate-900">
              <p className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                <ListTree className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" strokeWidth={2} />
                Mục lục
              </p>
              <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                {headings.map((h, idx) => (
                  <li
                    key={`${h.text}-${idx}`}
                    style={{ paddingLeft: `${(h.level - 1) * 10}px` }}
                    className="truncate"
                  >
                    {h.text}
                  </li>
                ))}
              </ul>
            </div>
          </aside>
        )}
      </main>
    </div>
  );
}
