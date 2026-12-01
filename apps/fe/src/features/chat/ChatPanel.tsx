'use client';

import { ArrowUpRight, FileAudio, FileText, Image as ImageIcon, MessageCircle, Paperclip, Plus, Send, Sparkles, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useId, useImperativeHandle, useRef, useState, useSyncExternalStore, type FormEvent, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import type { GhostScheduleProposal } from '../workspace/TimeBlockingGrid';
import { ChatActionCard } from './ChatActionCard';
import { VoiceCaptureButton } from './VoiceCaptureButton';

export interface ChatPanelHandle {
  openWithPrompt: (prompt: string) => void;
}
import { createChatApiClient, type ChatMessage, type ChatSource } from './chat-api';
import { CHAT_MAX_ATTACHMENTS, CHAT_MESSAGE_MAX_LENGTH, createChatSession } from './chat-session';

const QUICK_PROMPTS = [
  'Hôm nay tôi cần làm gì?',
  'Có việc nào sắp quá hạn không?',
  'Tóm tắt các ghi chú gần đây',
];

const chatApi = createChatApiClient();
const DRAG_THRESHOLD_PX = 5;

export interface DragOffset {
  x: number;
  y: number;
}

interface BoxEdges {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Clamps a translation offset so an element stays within viewport bounds. */
export function clampDragOffset(
  offset: DragOffset,
  baseRect: BoxEdges,
  viewport: { width: number; height: number },
  margin = 8,
): DragOffset {
  const minX = margin - baseRect.left;
  const maxX = Math.max(minX, viewport.width - margin - baseRect.right);
  const minY = margin - baseRect.top;
  const maxY = Math.max(minY, viewport.height - margin - baseRect.bottom);
  return {
    x: Math.min(maxX, Math.max(minX, offset.x)),
    y: Math.min(maxY, Math.max(minY, offset.y)),
  };
}

function unshiftedRect(el: HTMLElement, current: DragOffset): BoxEdges {
  const rect = el.getBoundingClientRect();
  return {
    left: rect.left - current.x,
    right: rect.right - current.x,
    top: rect.top - current.y,
    bottom: rect.bottom - current.y,
  };
}
const operationLabels = {
  sending: 'Trợ lý đang trả lời…',
  confirming: 'Đang lưu công việc…',
  canceling: 'Đang hủy đề xuất…',
};

function sourceHref(source: ChatSource): string {
  return source.type === 'note' ? `/notes/${encodeURIComponent(source.id)}` : '/workspace?tab=tasks';
}

function formatBytes(size: number): string {
  if (size >= 1024 * 1024) return `${(size / (1024 * 1024)).toFixed(1)} MB`;
  if (size >= 1024) return `${Math.max(1, Math.round(size / 1024))} KB`;
  return `${size} B`;
}

function MessageBubble({ message, onFollowSource }: { message: ChatMessage; onFollowSource: () => void }) {
  const own = message.role === 'user';
  const speaker = own ? 'Bạn' : 'Trợ lý';

  return (
    <div className={`flex flex-col gap-1.5 ${own ? 'items-end' : 'items-start'}`}>
      <span className="px-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">{speaker}</span>
      {message.attachments && message.attachments.length > 0 && (
        <ul aria-label="Tệp đính kèm" className={`flex max-w-[90%] flex-wrap gap-1.5 ${own ? 'justify-end' : 'justify-start'}`}>
          {message.attachments.map((file, idx) => (
            <li
              key={`${file.name}-${idx}`}
              className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs text-blue-800 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-200"
            >
              {file.mimeType.startsWith('image/') ? (
                <ImageIcon aria-hidden="true" className="size-3.5 shrink-0" strokeWidth={1.75} />
              ) : file.mimeType.startsWith('audio/') ? (
                <FileAudio aria-hidden="true" className="size-3.5 shrink-0" strokeWidth={1.75} />
              ) : (
                <FileText aria-hidden="true" className="size-3.5 shrink-0" strokeWidth={1.75} />
              )}
              <span className="truncate">{file.name}</span>
              <span className="shrink-0 opacity-75">· {formatBytes(file.size)}</span>
            </li>
          ))}
        </ul>
      )}
      <p className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap ${
        own
          ? 'rounded-tr-sm bg-blue-600 text-white shadow-[0_1px_2px_rgba(37,99,235,0.2)]'
          : 'rounded-tl-sm border border-slate-200 bg-[var(--surface-card)] text-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
      }`}>
        {message.content}
      </p>
      {message.sources && message.sources.length > 0 && (
        <ul aria-label="Nguồn tham khảo" className="flex w-full flex-wrap gap-1.5 pt-0.5">
          {message.sources.map((source) => (
            <li key={`${source.type}:${source.id}`} className="min-w-0 max-w-full">
              <Link
                href={sourceHref(source)}
                onNavigate={onFollowSource}
                className="inline-flex max-w-full items-center gap-1 rounded-lg border border-blue-100 bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700 transition-colors hover:border-blue-200 hover:bg-blue-100/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:border-blue-900/60 dark:bg-blue-950/50 dark:text-blue-300 dark:hover:bg-blue-950"
              >
                <span className="wrap-anywhere">{source.title}</span>
                <ArrowUpRight aria-hidden="true" className="size-3 shrink-0" strokeWidth={1.75} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function ChatPanel({
  onTaskChanged,
  onNoteChanged,
  onSchedulePreview,
  onOpenTimetable,
  controlRef,
}: {
  onTaskChanged: () => void;
  onNoteChanged?: () => void;
  onSchedulePreview?: (items: GhostScheduleProposal[]) => void;
  onOpenTimetable?: () => void;
  controlRef?: RefObject<ChatPanelHandle | null>;
}) {
  const launcherRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const transcriptRef = useRef<HTMLDivElement>(null);
  const suppressNextClickRef = useRef(false);
  const onTaskChangedRef = useRef(onTaskChanged);
  const onNoteChangedRef = useRef(onNoteChanged);
  useEffect(() => {
    onTaskChangedRef.current = onTaskChanged;
  }, [onTaskChanged]);
  useEffect(() => {
    onNoteChangedRef.current = onNoteChanged;
  }, [onNoteChanged]);

  const [session] = useState(() => createChatSession(chatApi));
  const [open, setOpen] = useState(false);
  const [bubbleOffset, setBubbleOffset] = useState<DragOffset>({ x: 0, y: 0 });
  const [panelOffset, setPanelOffset] = useState<DragOffset>({ x: 0, y: 0 });
  const { action, canRetry, confirmationUncertain, draft, draftFiles, error, executedNoteId, messages, operation } = useSyncExternalStore(
    session.subscribe, session.getSnapshot, session.getSnapshot,
  );
  const dialogId = useId();
  const titleId = useId();
  const composerId = useId();
  const helpId = useId();
  const sessionFailed = error?.kind === 'session';
  const resolving = operation === 'confirming' || operation === 'canceling';

  useEffect(() => {
    void session.restore();
  }, [session]);

  useEffect(() => {
    if (!action || action.status !== 'PENDING' || operation || confirmationUncertain) return;
    const delay = Math.max(0, Date.parse(action.expiresAt) - Date.now());
    const timer = window.setTimeout(() => session.expireAction(action.id), delay);
    return () => window.clearTimeout(timer);
  }, [action, confirmationUncertain, operation, session]);

  useEffect(() => {
    const transcript = transcriptRef.current;
    if (open && transcript) transcript.scrollTop = transcript.scrollHeight;
  }, [action, error, messages, open, operation]);

  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = 'auto';
    if (draft) {
      el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
    }
  }, [draft, open]);

  useEffect(() => {
    const onResize = () => {
      const viewport = { width: window.innerWidth, height: window.innerHeight };
      if (launcherRef.current) {
        setBubbleOffset((prev) => clampDragOffset(prev, unshiftedRect(launcherRef.current!, prev), viewport));
      }
      if (panelRef.current) {
        setPanelOffset((prev) => clampDragOffset(prev, unshiftedRect(panelRef.current!, prev), viewport));
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (!open) return;
    if (panelRef.current) {
      const viewport = { width: window.innerWidth, height: window.innerHeight };
      setPanelOffset((prev) => clampDragOffset(prev, unshiftedRect(panelRef.current!, prev), viewport));
    }
    composerRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        launcherRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  function startDrag(
    event: ReactPointerEvent<HTMLElement>,
    target: HTMLElement | null,
    currentOffset: DragOffset,
    setOffset: (next: DragOffset) => void,
    onDragged?: () => void,
  ) {
    if (event.button !== 0 || !target) return;
    const startX = event.clientX;
    const startY = event.clientY;
    const baseRect = unshiftedRect(target, currentOffset);
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    let moved = false;

    const onMove = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;
      if (!moved && Math.hypot(dx, dy) > DRAG_THRESHOLD_PX) moved = true;
      if (!moved) return;
      setOffset(clampDragOffset({ x: currentOffset.x + dx, y: currentOffset.y + dy }, baseRect, viewport));
    };

    const onEnd = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
      if (moved) onDragged?.();
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
  }

  function toggleWidget() {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      return;
    }
    setOpen((current) => {
      const next = !current;
      if (next) {
        setPanelOffset(bubbleOffset);
      } else {
        launcherRef.current?.focus();
      }
      return next;
    });
  }

  function closeWidget() {
    setOpen(false);
    launcherRef.current?.focus();
  }

  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void session.sendMessage();
    if (composerRef.current) {
      composerRef.current.style.height = 'auto';
      composerRef.current.focus();
    }
  }

  async function decide(decision: 'confirm' | 'cancel', actionId: string) {
    await session.resolveAction(
      decision,
      actionId,
      () => onTaskChangedRef.current(),
      () => onNoteChangedRef.current?.(),
    );
    if (open) composerRef.current?.focus();
  }

  const hasPendingAction = action?.status === 'PENDING';

  useImperativeHandle(controlRef, () => ({
    openWithPrompt(promptText: string) {
      setOpen(true);
      setPanelOffset(bubbleOffset);
      session.setDraft(promptText);
      window.setTimeout(() => composerRef.current?.focus(), 20);
    },
  }));

  useEffect(() => {
    if (!onSchedulePreview) return;
    if (
      action?.kind === 'APPLY_SCHEDULE_PLAN' &&
      action.status === 'PENDING' &&
      Array.isArray(action.after.items)
    ) {
      onSchedulePreview(
        action.after.items.map((item) => ({
          title: item.title,
          scheduledDate: item.scheduledDate,
          startTime: item.startTime,
          endTime: item.endTime,
          op: item.op,
        })),
      );
    } else {
      onSchedulePreview([]);
    }
  }, [action, onSchedulePreview]);

  return (
    <>
      {open && (
        <section
          ref={panelRef}
          id={dialogId}
          role="dialog"
          aria-labelledby={titleId}
          onKeyDown={(event) => event.stopPropagation()}
          style={{ transform: `translate3d(${panelOffset.x}px, ${panelOffset.y}px, 0)` }}
          className="fixed inset-x-3 bottom-36 z-40 mx-auto flex h-[min(34rem,calc(100dvh-10.5rem))] w-auto max-w-[420px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-[var(--surface-card)] text-slate-900 shadow-[0_18px_40px_-14px_rgba(15,23,42,0.18)] sm:inset-x-auto sm:right-4 sm:w-[min(410px,calc(100vw-2rem))] md:right-6 md:bottom-22 md:h-[min(37rem,calc(100dvh-7.5rem))] dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100"
        >
          <header
            onPointerDown={(event) => {
              if (event.target instanceof Element && event.target.closest('button')) return;
              startDrag(event, panelRef.current, panelOffset, setPanelOffset);
            }}
            className="flex shrink-0 cursor-grab touch-none items-center justify-between gap-2 border-b border-slate-200 bg-[var(--surface-card)] px-4 py-3 select-none active:cursor-grabbing dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-xl border border-blue-100 bg-blue-50 text-blue-600 dark:border-blue-800/70 dark:bg-blue-950/80 dark:text-blue-400">
                <Sparkles aria-hidden="true" className="size-4" strokeWidth={1.75} />
              </span>
              <div className="min-w-0">
                <h2 id={titleId} className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Trợ lý
                </h2>
                <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                  {messages.length > 0 ? 'Đang giữ phiên trò chuyện' : 'Hỏi đáp & tạo ghi chú'}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                aria-label="Cuộc trò chuyện mới"
                title="Bắt đầu cuộc trò chuyện mới"
                disabled={resolving || sessionFailed}
                onClick={() => {
                  session.reset();
                  composerRef.current?.focus();
                }}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-[var(--surface-subtle)] px-2.5 text-xs font-medium text-slate-700 transition-colors hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-blue-800 dark:hover:bg-blue-950/60 dark:hover:text-blue-300"
              >
                <Plus aria-hidden="true" className="size-3.5" strokeWidth={1.75} />
                <span className="hidden sm:inline">Cuộc trò chuyện mới</span>
                <span className="sm:hidden">Mới</span>
              </button>
              <button
                type="button"
                onClick={closeWidget}
                aria-label="Đóng trợ lý"
                className="flex size-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              >
                <X aria-hidden="true" className="size-4.5" strokeWidth={1.75} />
              </button>
            </div>
          </header>

          <div ref={transcriptRef} className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain bg-slate-50 px-4 py-4 dark:bg-slate-950">
            {messages.length === 0 && !sessionFailed && (
              <div className="space-y-4 py-1">
                <div className="flex items-start gap-3">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-blue-100 bg-blue-50 text-blue-600 dark:border-blue-800/70 dark:bg-blue-950/80 dark:text-blue-400">
                    <MessageCircle aria-hidden="true" className="size-4.5" strokeWidth={1.75} />
                  </span>
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Mình có thể giúp gì cho bạn?
                    </p>
                    <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                      Hỏi về công việc, lịch, ghi chú hoặc đính kèm ảnh/PDF để tóm tắt và lưu thành ghi chú mới.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {QUICK_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => {
                        session.setDraft(prompt);
                        composerRef.current?.focus();
                      }}
                      className="rounded-xl border border-slate-200 bg-[var(--surface-elevated)] px-3 py-1.5 text-left text-xs font-medium text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-blue-700 dark:hover:bg-blue-950/60 dark:hover:text-blue-300"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
                <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                  Hỗ trợ PNG, JPG, WEBP, PDF, TXT, MD, CSV, JSON. Nội dung câu hỏi được gửi tới Gemini để xử lý.
                </p>
              </div>
            )}
            <div role="log" aria-label="Tin nhắn" className="space-y-4">
              {messages.map((message, index) => {
                const inlineAction = message.action
                  ? action?.id === message.action.id
                    ? action
                    : message.action
                  : null;
                return (
                  <div key={message.clientMessageId ?? index} className="space-y-3">
                    <MessageBubble message={message} onFollowSource={closeWidget} />
                    {inlineAction && (
                      <ChatActionCard
                        key={inlineAction.id}
                        action={inlineAction}
                        executedNoteId={action?.id === inlineAction.id ? executedNoteId : null}
                        busy={operation !== null}
                        confirmationUncertain={
                          action?.id === inlineAction.id ? confirmationUncertain : false
                        }
                        onDecision={(decision, actionId) => {
                          void decide(decision, actionId);
                        }}
                        onFollowNote={closeWidget}
                        onOpenTimetable={onOpenTimetable}
                      />
                    )}
                  </div>
                );
              })}
            </div>
            {action && !messages.some((m) => m.action?.id === action.id) && (
              <ChatActionCard
                key={action.id}
                action={action}
                executedNoteId={executedNoteId}
                busy={operation !== null}
                confirmationUncertain={confirmationUncertain}
                onDecision={(decision, actionId) => { void decide(decision, actionId); }}
                onFollowNote={closeWidget}
                onOpenTimetable={onOpenTimetable}
              />
            )}
            {operation && (
              <div role="status" className="inline-flex items-center gap-2 rounded-2xl rounded-tl-sm border border-slate-200 bg-[var(--surface-elevated)] px-3.5 py-2 text-xs font-medium text-slate-600 shadow-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                <span aria-hidden="true" className="size-2 animate-pulse rounded-full bg-blue-600 dark:bg-blue-400" />
                {operationLabels[operation]}
              </div>
            )}
            {error && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-200">
                <p role="alert">{error.message}</p>
                {sessionFailed && <Link href="/login" className="mt-2 inline-block font-medium underline">Đăng nhập lại</Link>}
                {!sessionFailed && canRetry && (
                  <button
                    type="button"
                    disabled={operation !== null}
                    onClick={() => {
                      void session.retryMessage();
                      composerRef.current?.focus();
                    }}
                    className="mt-2 inline-flex min-h-8 items-center rounded-lg border border-rose-300 bg-[var(--surface-elevated)] px-2.5 py-1 text-xs font-medium text-rose-800 hover:bg-rose-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-600 disabled:opacity-50 dark:border-rose-800 dark:bg-rose-900/40 dark:text-rose-200 dark:hover:bg-rose-900"
                  >
                    Thử lại
                  </button>
                )}
              </div>
            )}
          </div>

          <form onSubmit={send} className="shrink-0 border-t border-slate-200 bg-[var(--surface-card)] px-3.5 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] dark:border-slate-800 dark:bg-slate-900">
            <label htmlFor={composerId} className="sr-only">
              Tin nhắn của bạn
            </label>
            {draftFiles.length > 0 && (
              <ul aria-label="Tệp chuẩn bị gửi" className="mb-2 flex flex-wrap gap-1.5">
                {draftFiles.map((file, index) => (
                  <li
                    key={`${file.name}-${index}`}
                    className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs text-blue-800 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-200"
                  >
                    {file.type.startsWith('image/') ? (
                      <ImageIcon aria-hidden="true" className="size-3.5 shrink-0" strokeWidth={1.75} />
                    ) : file.type.startsWith('audio/') ? (
                      <FileAudio aria-hidden="true" className="size-3.5 shrink-0" strokeWidth={1.75} />
                    ) : (
                      <FileText aria-hidden="true" className="size-3.5 shrink-0" strokeWidth={1.75} />
                    )}
                    <span className="max-w-36 truncate">{file.name}</span>
                    <span className="shrink-0 opacity-75">({formatBytes(file.size)})</span>
                    <button
                      type="button"
                      onClick={() => session.removeFile(index)}
                      aria-label={`Gỡ ${file.name}`}
                      className="rounded p-0.5 hover:bg-blue-200/70 dark:hover:bg-blue-900"
                    >
                      <X aria-hidden="true" className="size-3" strokeWidth={2} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex items-end gap-1.5 rounded-2xl border border-slate-200 bg-[var(--surface-subtle)] p-1.5 transition-colors focus-within:border-blue-500 focus-within:bg-[var(--surface-input)] focus-within:ring-2 focus-within:ring-blue-500/15 dark:border-slate-700 dark:bg-slate-800/80 dark:focus-within:border-blue-500 dark:focus-within:bg-slate-900">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".png,.jpg,.jpeg,.webp,.pdf,.webm,.m4a,.ogg,.wav,.txt,.md,.markdown,.csv,.json,image/png,image/jpeg,image/webp,application/pdf,audio/webm,audio/mp4,audio/ogg,audio/wav,text/plain,text/markdown,text/csv,application/json"
                className="sr-only"
                onChange={(event) => {
                  const list = event.target.files ? Array.from(event.target.files) : [];
                  if (list.length > 0) session.addFiles(list);
                  event.target.value = '';
                  composerRef.current?.focus();
                }}
              />
              <button
                type="button"
                aria-label="Đính kèm ảnh hoặc tệp"
                title={`Đính kèm tối đa ${CHAT_MAX_ATTACHMENTS} ảnh/PDF/ghi âm/tệp (<= 3 MB)`}
                disabled={operation !== null || sessionFailed || draftFiles.length >= CHAT_MAX_ATTACHMENTS}
                onClick={() => fileInputRef.current?.click()}
                className="flex size-9 shrink-0 items-center justify-center rounded-xl text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-blue-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:opacity-45 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-blue-400"
              >
                <Paperclip aria-hidden="true" className="size-4" strokeWidth={1.75} />
              </button>
              <VoiceCaptureButton
                disabled={operation !== null || sessionFailed || draftFiles.length >= CHAT_MAX_ATTACHMENTS}
                onRecorded={(audioFile) => {
                  session.addFiles([audioFile]);
                  if (!draft.trim()) {
                    session.setDraft('Nghe đoạn ghi âm này và đề xuất tạo công việc hoặc ghi chú phù hợp.');
                  }
                  composerRef.current?.focus();
                }}
              />
              <textarea
                ref={composerRef}
                id={composerId}
                aria-describedby={helpId}
                rows={1}
                maxLength={CHAT_MESSAGE_MAX_LENGTH}
                readOnly={operation !== null || sessionFailed}
                value={draft}
                onChange={(event) => {
                  session.setDraft(event.target.value);
                  event.currentTarget.style.height = 'auto';
                  event.currentTarget.style.height = `${Math.min(event.currentTarget.scrollHeight, 112)}px`;
                }}
                onPaste={(event) => {
                  const pastedFiles = Array.from(event.clipboardData?.files ?? []);
                  if (pastedFiles.length > 0) {
                    event.preventDefault();
                    session.addFiles(pastedFiles);
                  }
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    event.currentTarget.form?.requestSubmit();
                  }
                }}
                placeholder="Hỏi trợ lý hoặc đính kèm tệp..."
                className="max-h-36 min-h-9 min-w-0 flex-1 resize-none bg-transparent px-1.5 py-2 text-base leading-5 text-slate-900 placeholder:text-slate-400 focus:outline-none sm:text-sm dark:text-slate-100 dark:placeholder:text-slate-400"
              />
              <button
                type="submit"
                aria-label="Gửi tin nhắn"
                disabled={operation !== null || sessionFailed || (!draft.trim() && draftFiles.length === 0)}
                className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white transition-colors hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:bg-slate-200 disabled:text-slate-400 dark:disabled:bg-slate-700 dark:disabled:text-slate-400"
              >
                <Send aria-hidden="true" className="size-4" strokeWidth={1.75} />
              </button>
            </div>
            <p id={helpId} className="mt-1.5 flex items-center justify-between gap-2 px-1 text-[11px] text-slate-500 dark:text-slate-400">
              <span>Enter gửi · Shift+Enter xuống dòng</span>
              <span>Tối đa 2 tệp (≤ 3 MB)</span>
            </p>
          </form>
        </section>
      )}
      <button
        ref={launcherRef}
        type="button"
        onPointerDown={(event) => {
          startDrag(event, launcherRef.current, bubbleOffset, setBubbleOffset, () => {
            suppressNextClickRef.current = true;
          });
        }}
        onClick={toggleWidget}
        aria-label={open ? 'Đóng trợ lý' : 'Trợ lý'}
        title="Trợ lý (giữ chuột để kéo vị trí)"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={dialogId}
        style={{ transform: `translate3d(${bubbleOffset.x}px, ${bubbleOffset.y}px, 0)` }}
        className="fixed right-4 bottom-20 z-40 flex size-13 cursor-grab touch-none items-center justify-center rounded-full bg-blue-600 text-white ring-4 ring-white/85 shadow-lg shadow-blue-600/25 transition-transform select-none hover:scale-[1.03] hover:bg-blue-700 active:scale-95 active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 md:right-6 md:bottom-6 dark:ring-slate-950/85"
      >
        {open ? (
          <X aria-hidden="true" className="size-6" strokeWidth={2} />
        ) : (
          <MessageCircle aria-hidden="true" className="size-6" strokeWidth={1.9} />
        )}
        {hasPendingAction && !open && (
          <span aria-hidden="true" className="absolute -top-0.5 -right-0.5 size-3 rounded-full border-2 border-white bg-amber-400 dark:border-slate-950" />
        )}
      </button>
    </>
  );
}
