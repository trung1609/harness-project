'use client';

import { ArrowUpRight, MessageCircle, Plus, Send, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useId, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { ChatActionCard } from './ChatActionCard';
import { createChatApiClient, type ChatMessage, type ChatSource } from './chat-api';
import { CHAT_MESSAGE_MAX_LENGTH, createChatSession } from './chat-session';

const chatApi = createChatApiClient();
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
  const dialogRef = useRef<HTMLDialogElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const transcriptRef = useRef<HTMLDivElement>(null);
  const onTaskChangedRef = useRef(onTaskChanged);
  useEffect(() => {
    onTaskChangedRef.current = onTaskChanged;
  }, [onTaskChanged]);

  const [session] = useState(() => createChatSession(chatApi));
  const [open, setOpen] = useState(false);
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

  function openDialog() {
    const dialog = dialogRef.current;
    if (!dialog || dialog.open) return;
    dialog.showModal();
    setOpen(true);
    composerRef.current?.focus();
  }

  function closeDialog() {
    dialogRef.current?.close();
  }

  function onDialogClosed() {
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
    if (dialogRef.current?.open) composerRef.current?.focus();
  }

  return (
    <>
      <button
        ref={launcherRef}
        type="button"
        onClick={openDialog}
        aria-label="Trợ lý"
        title="Trợ lý"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={dialogId}
        className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 p-2 text-xs font-semibold whitespace-nowrap text-blue-800 hover:bg-blue-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 sm:px-2.5 dark:border-blue-900 dark:bg-blue-950 dark:text-blue-200 dark:hover:bg-blue-900"
      >
        <MessageCircle aria-hidden="true" className="size-4 shrink-0" strokeWidth={1.75} />
        <span className="hidden xl:inline">Trợ lý</span>
      </button>
      <dialog
        ref={dialogRef}
        id={dialogId}
        aria-labelledby={titleId}
        aria-modal="true"
        onClose={onDialogClosed}
        onKeyDown={(event) => event.stopPropagation()}
        className="fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-none w-full max-w-none border-0 bg-white text-slate-900 backdrop:bg-slate-950/35 sm:max-w-md sm:border-l sm:border-slate-200 dark:bg-slate-900 dark:text-slate-100 dark:sm:border-slate-800"
      >
        <div className="flex h-full min-h-0 flex-col">
          <header className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-4 py-2.5 dark:border-slate-800">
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
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-blue-700 hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:opacity-50 sm:text-sm dark:text-blue-300 dark:hover:bg-blue-950"
              >
                <Plus aria-hidden="true" className="size-4" strokeWidth={1.75} />
                Cuộc trò chuyện mới
              </button>
              <button
                type="button"
                onClick={closeDialog}
                aria-label="Đóng trợ lý"
                className="flex size-10 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:text-slate-300 dark:hover:bg-slate-800"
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
                <MessageBubble key={message.clientMessageId ?? index} message={message} onFollowSource={closeDialog} />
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
        </div>
      </dialog>
    </>
  );
}
