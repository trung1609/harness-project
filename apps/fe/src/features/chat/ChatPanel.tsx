'use client';

import { ArrowUpRight, MessageCircle, Plus, Send, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useId, useRef, useState, useSyncExternalStore, type FormEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { ChatActionCard } from './ChatActionCard';
import { createChatApiClient, type ChatMessage, type ChatSource } from './chat-api';
import { CHAT_MESSAGE_MAX_LENGTH, createChatSession } from './chat-session';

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

function MessageBubble({ message, onFollowSource }: { message: ChatMessage; onFollowSource: () => void }) {
  const own = message.role === 'user';
  const speaker = own ? 'Bạn' : 'Trợ lý';

  return (
    <div className={`flex flex-col gap-1 ${own ? 'items-end' : 'items-start'}`}>
      <span className="px-1 text-xs font-medium text-slate-600 dark:text-slate-300">{speaker}</span>
      <p className={`max-w-[92%] rounded-xl px-3 py-2 text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap ${
        own
          ? 'bg-blue-600 text-white'
          : 'border border-slate-200 bg-white text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
      }`}>
        {message.content}
      </p>
      {message.sources && message.sources.length > 0 && (
        <ul aria-label="Nguồn tham khảo" className="flex w-full flex-wrap gap-x-3 gap-y-1 px-1 pt-1">
          {message.sources.map((source) => (
            <li key={`${source.type}:${source.id}`} className="min-w-0 max-w-full">
              <Link
                href={sourceHref(source)}
                onNavigate={onFollowSource}
                className="inline-flex max-w-full items-center gap-1 rounded py-1 text-xs font-medium text-blue-700 underline decoration-blue-300 underline-offset-2 hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:text-blue-300"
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

export function ChatPanel({ onTaskChanged }: { onTaskChanged: () => void }) {
  const launcherRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const transcriptRef = useRef<HTMLDivElement>(null);
  const suppressNextClickRef = useRef(false);
  const onTaskChangedRef = useRef(onTaskChanged);
  useEffect(() => {
    onTaskChangedRef.current = onTaskChanged;
  }, [onTaskChanged]);

  const [session] = useState(() => createChatSession(chatApi));
  const [open, setOpen] = useState(false);
  const [bubbleOffset, setBubbleOffset] = useState<DragOffset>({ x: 0, y: 0 });
  const [panelOffset, setPanelOffset] = useState<DragOffset>({ x: 0, y: 0 });
  const { action, canRetry, confirmationUncertain, draft, error, messages, operation } = useSyncExternalStore(
    session.subscribe, session.getSnapshot, session.getSnapshot,
  );
  const dialogId = useId();
  const titleId = useId();
  const composerId = useId();
  const helpId = useId();
  const sessionFailed = error?.kind === 'session';
  const resolving = operation === 'confirming' || operation === 'canceling';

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
    composerRef.current?.focus();
  }

  async function decide(decision: 'confirm' | 'cancel', actionId: string) {
    await session.resolveAction(decision, actionId, () => onTaskChangedRef.current());
    if (open) composerRef.current?.focus();
  }

  const hasPendingAction = action?.status === 'PENDING';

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
          className="fixed inset-x-3 bottom-36 z-40 flex h-[min(32rem,calc(100dvh-10.5rem))] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl sm:inset-x-auto sm:right-4 sm:w-[400px] md:right-6 md:bottom-22 md:h-[min(36rem,calc(100dvh-7.5rem))] dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100"
        >
          <header
            onPointerDown={(event) => {
              if (event.target instanceof Element && event.target.closest('button')) return;
              startDrag(event, panelRef.current, panelOffset, setPanelOffset);
            }}
            className="flex shrink-0 cursor-grab touch-none items-center justify-between gap-2 border-b border-slate-200 px-4 py-2.5 select-none active:cursor-grabbing dark:border-slate-800"
          >
            <h2 id={titleId} className="flex items-center gap-2 text-sm font-semibold sm:text-base">
              <MessageCircle aria-hidden="true" className="size-5 shrink-0 text-blue-600 dark:text-blue-400" strokeWidth={1.75} />
              Trợ lý
            </h2>
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={resolving || sessionFailed}
                onClick={() => {
                  session.reset();
                  composerRef.current?.focus();
                }}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-blue-700 hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:opacity-50 sm:text-sm dark:text-blue-300 dark:hover:bg-blue-950"
              >
                <Plus aria-hidden="true" className="size-4" strokeWidth={1.75} />
                Cuộc trò chuyện mới
              </button>
              <button
                type="button"
                onClick={closeWidget}
                aria-label="Đóng trợ lý"
                className="flex size-9 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <X aria-hidden="true" className="size-5" strokeWidth={1.75} />
              </button>
            </div>
          </header>

          <div ref={transcriptRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain bg-slate-50 px-4 py-4 dark:bg-slate-950">
            {messages.length === 0 && !sessionFailed && (
              <div className="space-y-2 px-1 text-sm leading-relaxed text-slate-700 dark:text-slate-200">
                <p>Hỏi về công việc, lịch và ghi chú trong ứng dụng. Bạn cũng có thể yêu cầu tạo hoặc sửa một công việc.</p>
                <p className="text-xs text-slate-600 dark:text-slate-300">Tin nhắn và dữ liệu liên quan đến câu hỏi có thể được gửi đến Gemini để xử lý.</p>
              </div>
            )}
            <div role="log" aria-label="Tin nhắn" className="space-y-3">
              {messages.map((message, index) => (
                <MessageBubble key={message.clientMessageId ?? index} message={message} onFollowSource={closeWidget} />
              ))}
            </div>
            {action && (
              <ChatActionCard
                key={action.id}
                action={action}
                busy={operation !== null}
                confirmationUncertain={confirmationUncertain}
                onDecision={(decision, actionId) => { void decide(decision, actionId); }}
              />
            )}
            <div role="status" className="text-sm text-slate-600 dark:text-slate-300">
              {operation && operationLabels[operation]}
            </div>
            {error && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-200">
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
                    className="mt-2 inline-flex min-h-8 items-center rounded-md border border-rose-300 bg-white px-2.5 py-1 text-xs font-medium text-rose-800 hover:bg-rose-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-600 disabled:opacity-50 dark:border-rose-800 dark:bg-rose-900/40 dark:text-rose-200 dark:hover:bg-rose-900"
                  >
                    Thử lại
                  </button>
                )}
              </div>
            )}
          </div>

          <form onSubmit={send} className="shrink-0 border-t border-slate-200 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] dark:border-slate-800">
            <label htmlFor={composerId} className="mb-1.5 block text-sm font-medium text-slate-800 dark:text-slate-200">
              Tin nhắn của bạn
            </label>
            <div className="flex items-end gap-2">
              <textarea
                ref={composerRef}
                id={composerId}
                aria-describedby={helpId}
                rows={2}
                maxLength={CHAT_MESSAGE_MAX_LENGTH}
                readOnly={operation !== null || sessionFailed}
                value={draft}
                onChange={(event) => session.setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    event.currentTarget.form?.requestSubmit();
                  }
                }}
                placeholder="Ví dụ: Hôm nay tôi có công việc gì?"
                className="min-h-14 min-w-0 flex-1 resize-none rounded-lg border border-slate-300 bg-[var(--surface-input)] px-3 py-2 text-base text-slate-900 placeholder:text-slate-500 focus-visible:outline-2 focus-visible:outline-blue-600 sm:text-sm dark:border-slate-700 dark:text-slate-100 dark:placeholder:text-slate-400"
              />
              <button
                type="submit"
                aria-label="Gửi tin nhắn"
                disabled={operation !== null || sessionFailed || !draft.trim()}
                className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:opacity-50"
              >
                <Send aria-hidden="true" className="size-4" strokeWidth={1.75} />
              </button>
            </div>
            <p id={helpId} className="mt-1.5 text-xs text-slate-600 dark:text-slate-300">Enter để gửi · Shift + Enter để xuống dòng</p>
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
        className="fixed right-4 bottom-20 z-40 flex size-13 cursor-grab touch-none items-center justify-center rounded-full bg-blue-600 text-white shadow-lg shadow-blue-600/30 transition-colors select-none hover:bg-blue-700 active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 md:right-6 md:bottom-6"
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
