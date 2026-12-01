import { ApiError } from '../../lib/api/client';
import type { ChatAction, ChatActionStatus, ChatAttachmentMeta, ChatMessage, ChatMessageInput, createChatApiClient } from './chat-api';

export const CHAT_MESSAGE_MAX_LENGTH = 2000;
export const CHAT_MAX_ATTACHMENTS = 2;
export const CHAT_MAX_ATTACHMENTS_BYTES = 3 * 1024 * 1024;
export const CHAT_SESSION_STORAGE_KEY = 'notebook_chat_session_v1';

export interface ChatStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}
const ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf',
  'audio/webm',
  'audio/mp4',
  'audio/ogg',
  'audio/wav',
  'text/plain',
  'text/markdown',
  'text/csv',
  'application/json',
]);
const ALLOWED_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.webp', '.pdf',
  '.webm', '.m4a', '.ogg', '.wav',
  '.txt', '.md', '.markdown', '.csv', '.json',
]);

type ChatOperation = 'sending' | 'confirming' | 'canceling';
type ChatIssue = { kind: 'request' | 'session'; message: string };

interface ChatSessionState {
  conversationId: string | null;
  messages: ChatMessage[];
  action: ChatAction | null;
  executedNoteId: string | null;
  draft: string;
  draftFiles: File[];
  operation: ChatOperation | null;
  error: ChatIssue | null;
  canRetry: boolean;
  confirmationUncertain: boolean;
}

const initialState: ChatSessionState = {
  conversationId: null,
  messages: [],
  action: null,
  executedNoteId: null,
  draft: '',
  draftFiles: [],
  operation: null,
  error: null,
  canRetry: false,
  confirmationUncertain: false,
};

function isAllowedFile(file: File): boolean {
  const mime = (file.type || '').split(';', 1)[0].trim().toLowerCase();
  if (ALLOWED_MIME_TYPES.has(mime)) return true;
  const lower = file.name.toLowerCase();
  const dot = lower.lastIndexOf('.');
  return dot >= 0 && ALLOWED_EXTENSIONS.has(lower.slice(dot));
}

function fileToMeta(file: File): ChatAttachmentMeta {
  return {
    name: file.name || 'tep-dinh-kem',
    mimeType: file.type || 'application/octet-stream',
    size: file.size,
  };
}

const sessionIssue: ChatIssue = {
  kind: 'session',
  message: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại để sử dụng trợ lý.',
};

function isSessionFailure(error: unknown) {
  return error instanceof ApiError && (error.status === 401 || error.code === 'CSRF_INVALID');
}

function requestIssue(error: unknown, operation: ChatOperation): ChatIssue {
  let message = 'Không thể kết nối với trợ lý. Vui lòng thử lại.';
  if (error instanceof ApiError) {
    if (error.code === 'CHAT_DISABLED') {
      message = 'Trợ lý chưa được bật trong ứng dụng.';
    } else if (error.code === 'CHAT_NOT_CONFIGURED') {
      message = 'Trợ lý chưa được cấu hình để trả lời.';
    } else if (error.status === 429) {
      message = 'Bạn đã gửi quá nhiều yêu cầu. Vui lòng chờ một lát rồi thử lại.';
    } else if (error.status === 503 && operation === 'sending') {
      message = 'Trợ lý đang tạm thời không khả dụng. Vui lòng thử lại sau.';
    } else if (error.status === 409) {
      message = 'Trợ lý đang xử lý một yêu cầu khác. Vui lòng thử lại sau.';
    } else if (error.status === 400 || error.status === 413) {
      message = 'Yêu cầu chưa hợp lệ. Vui lòng kiểm tra nội dung và thử lại.';
    }
  }
  return { kind: 'request', message };
}

interface PersistedChatSession {
  conversationId: string | null;
  messages: ChatMessage[];
  action: ChatAction | null;
  executedNoteId: string | null;
  draft: string;
}

function readPersistedSession(
  storage: ChatStorage | null,
  storageKey: string,
): PersistedChatSession | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedChatSession>;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      conversationId: typeof parsed.conversationId === 'string' && parsed.conversationId ? parsed.conversationId : null,
      messages: Array.isArray(parsed.messages) ? parsed.messages : [],
      action: parsed.action && typeof parsed.action === 'object' ? parsed.action : null,
      executedNoteId: typeof parsed.executedNoteId === 'string' ? parsed.executedNoteId : null,
      draft: typeof parsed.draft === 'string' ? parsed.draft : '',
    };
  } catch {
    return null;
  }
}

export function createChatSession(
  api: ReturnType<typeof createChatApiClient>,
  {
    newMessageId = () => crypto.randomUUID(),
    storage,
    storageKey = CHAT_SESSION_STORAGE_KEY,
  }: {
    newMessageId?: () => string;
    storage?: ChatStorage | null;
    storageKey?: string;
  } = {},
) {
  const effectiveStorage =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
  let state = initialState;
  let generation = 0;
  let retryMessage: ChatMessageInput | null = null;
  const listeners = new Set<() => void>();

  function persist(next: ChatSessionState) {
    if (!effectiveStorage) return;
    try {
      const hasData =
        next.conversationId !== null ||
        next.messages.length > 0 ||
        next.action !== null ||
        next.draft.length > 0;
      if (!hasData) {
        effectiveStorage.removeItem(storageKey);
        return;
      }
      const snapshot: PersistedChatSession = {
        conversationId: next.conversationId,
        messages: next.messages,
        action: next.action,
        executedNoteId: next.executedNoteId,
        draft: next.draft,
      };
      effectiveStorage.setItem(storageKey, JSON.stringify(snapshot));
    } catch {
      // Ignore storage quota/availability errors in restricted browser contexts.
    }
  }

  function update(patch: Partial<ChatSessionState>) {
    state = { ...state, ...patch };
    persist(state);
    listeners.forEach((listener) => listener());
  }

  function reset(draft = '', error: ChatIssue | null = null) {
    generation += 1;
    retryMessage = null;
    update({ ...initialState, draft, error });
  }

  function settleAction(
    action: ChatAction,
    status: ChatActionStatus,
    onTaskChanged?: () => void,
    onNoteChanged?: () => void,
    resultId?: string,
  ) {
    const settled = { ...action, status };
    update({
      action: settled,
      messages: state.messages.map((m) =>
        m.action?.id === action.id ? { ...m, action: settled } : m,
      ),
      executedNoteId: status === 'EXECUTED' && action.kind === 'CREATE_NOTE' ? (resultId ?? null) : null,
      operation: null,
      confirmationUncertain: false,
    });
    if (status === 'EXECUTED') {
      if (action.kind === 'CREATE_NOTE') onNoteChanged?.();
      else onTaskChanged?.();
    }
  }

  function expireAction(actionId: string) {
    const { action, operation, confirmationUncertain } = state;
    if (action?.id !== actionId || action.status !== 'PENDING' || operation || confirmationUncertain) return;
    if (Date.parse(action.expiresAt) <= Date.now()) settleAction(action, 'EXPIRED');
  }

  async function dispatchSend(input: ChatMessageInput, initialGeneration: number) {
    let { conversationId } = state;
    try {
      if (!conversationId) {
        conversationId = (await api.createConversation()).id;
        if (generation !== initialGeneration) return;
        update({ conversationId });
      }
      const reply = await api.sendMessage(conversationId, input);
      if (generation !== initialGeneration) return;
      retryMessage = null;
      const actionChanged = reply.action !== undefined && reply.action.id !== state.action?.id;
      const retainedAction =
        reply.action ??
        (state.action && state.action.status === 'PENDING' ? state.action : null);
      update({
        messages: [
          ...state.messages,
          {
            role: 'assistant',
            content: reply.reply,
            kind: reply.kind,
            sources: reply.sources,
            ...(reply.action ? { action: reply.action } : {}),
          },
        ],
        action: retainedAction,
        executedNoteId: actionChanged ? null : retainedAction ? state.executedNoteId : null,
        confirmationUncertain: !actionChanged && retainedAction !== null && state.confirmationUncertain,
        operation: null,
        canRetry: false,
      });
    } catch (error) {
      if (generation !== initialGeneration) return;
      if (isSessionFailure(error)) {
        reset('', sessionIssue);
      } else if (conversationId && error instanceof ApiError && (error.status === 404 || error.status === 410)) {
        reset(input.message, {
          kind: 'request',
          message: 'Cuộc trò chuyện đã hết hạn. Gửi lại tin nhắn để bắt đầu cuộc trò chuyện mới.',
        });
      } else {
        update({ operation: null, error: requestIssue(error, 'sending'), canRetry: true });
      }
    }
  }

  return {
    getSnapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    setDraft(draft: string) {
      if (!state.operation && state.error?.kind !== 'session') update({ draft });
    },
    addFiles(files: File[]) {
      if (state.operation || state.error?.kind === 'session' || files.length === 0) return;
      const merged = [...state.draftFiles];
      for (const file of files) {
        if (!isAllowedFile(file)) {
          update({ error: { kind: 'request', message: `Định dạng tệp "${file.name}" không được hỗ trợ. Chỉ nhận PNG, JPEG, WEBP, PDF, TXT, MD, CSV, JSON.` }, canRetry: false });
          return;
        }
        if (file.size <= 0) {
          update({ error: { kind: 'request', message: `Tệp "${file.name}" bị rỗng.` }, canRetry: false });
          return;
        }
        merged.push(file);
      }
      if (merged.length > CHAT_MAX_ATTACHMENTS) {
        update({ error: { kind: 'request', message: `Chỉ được đính kèm tối đa ${CHAT_MAX_ATTACHMENTS} tệp mỗi lượt.` }, canRetry: false });
        return;
      }
      const totalBytes = merged.reduce((sum, f) => sum + f.size, 0);
      if (totalBytes > CHAT_MAX_ATTACHMENTS_BYTES) {
        update({ error: { kind: 'request', message: 'Tổng dung lượng tệp đính kèm tối đa 3 MB.' }, canRetry: false });
        return;
      }
      update({ draftFiles: merged, error: null, canRetry: false });
    },
    removeFile(index: number) {
      if (state.operation || state.error?.kind === 'session') return;
      update({ draftFiles: state.draftFiles.filter((_, idx) => idx !== index), error: null, canRetry: false });
    },
    reset() {
      if (state.operation === 'confirming' || state.operation === 'canceling' || state.error?.kind === 'session') return;
      reset();
    },
    async restore() {
      const saved = readPersistedSession(effectiveStorage, storageKey);
      if (!saved) return;
      if (state.conversationId || state.messages.length > 0 || state.operation) return;

      const initialGeneration = generation;
      update({
        conversationId: saved.conversationId,
        messages: saved.messages,
        action: saved.action,
        executedNoteId: saved.executedNoteId,
        draft: saved.draft,
      });

      if (!saved.conversationId) return;
      try {
        const server = await api.getConversation(saved.conversationId);
        if (generation !== initialGeneration) return;
        const nextMessages =
          Array.isArray(server.messages) && server.messages.length >= state.messages.length
            ? server.messages
            : state.messages;
        const nextAction = server.action !== undefined ? server.action : state.action;
        const nextExecutedNoteId =
          nextAction?.status === 'EXECUTED' &&
          nextAction.kind === 'CREATE_NOTE' &&
          nextAction.id === state.action?.id
            ? state.executedNoteId
            : null;
        update({
          conversationId: server.id || saved.conversationId,
          messages: nextMessages,
          action: nextAction ?? null,
          executedNoteId: nextExecutedNoteId,
        });
      } catch (error) {
        if (generation !== initialGeneration) return;
        if (isSessionFailure(error)) {
          reset('', sessionIssue);
        } else if (error instanceof ApiError && (error.status === 404 || error.status === 410)) {
          reset();
        }
      }
    },
    expireAction,
    async sendMessage() {
      const trimmed = state.draft.trim();
      const files = state.draftFiles;
      if (
        state.operation ||
        state.error?.kind === 'session' ||
        trimmed.length > CHAT_MESSAGE_MAX_LENGTH ||
        (!trimmed && files.length === 0)
      ) {
        return;
      }

      const message = trimmed || 'Phân tích tệp đính kèm này.';
      const initialGeneration = generation;
      const input: ChatMessageInput = files.length > 0
        ? { message, clientMessageId: newMessageId(), files }
        : { message, clientMessageId: newMessageId() };
      retryMessage = input;
      const userEntry: ChatMessage = {
        role: 'user',
        content: input.message,
        clientMessageId: input.clientMessageId,
        ...(files.length > 0 ? { attachments: files.map(fileToMeta) } : {}),
      };
      update({
        messages: [...state.messages, userEntry],
        draft: '',
        draftFiles: [],
        operation: 'sending',
        error: null,
        canRetry: false,
      });
      await dispatchSend(input, initialGeneration);
    },
    async retryMessage() {
      const input = retryMessage;
      if (!input || state.operation || state.error?.kind === 'session') return;

      const initialGeneration = generation;
      update({ operation: 'sending', error: null, canRetry: false });
      await dispatchSend(input, initialGeneration);
    },
    async resolveAction(
      decision: 'confirm' | 'cancel',
      actionId: string,
      onTaskChanged?: () => void,
      onNoteChanged?: () => void,
    ) {
      const { action } = state;
      if (state.operation || action?.id !== actionId || action.status !== 'PENDING') return;

      expireAction(actionId);
      if (state.action?.status === 'EXPIRED') return;

      const operation = decision === 'confirm' ? 'confirming' : 'canceling';
      update({ operation, error: null });
      let status: ChatActionStatus;
      let resultId: string | undefined;
      try {
        const response = await (decision === 'confirm' ? api.confirmAction(actionId) : api.cancelAction(actionId));
        status = response.status;
        resultId = response.result && typeof response.result === 'object' && 'id' in response.result
          ? String(response.result.id)
          : undefined;
      } catch (error) {
        if (isSessionFailure(error)) {
          reset('', sessionIssue);
        } else if (error instanceof ApiError && (error.code === 'ACTION_NOT_FOUND' || error.status === 410)) {
          settleAction(action, 'EXPIRED');
        } else if (error instanceof ApiError && error.code === 'ACTION_CANCELLED') {
          settleAction(action, 'CANCELLED');
        } else if (error instanceof ApiError && error.code === 'ACTION_EXECUTED') {
          settleAction(action, 'EXECUTED', onTaskChanged, onNoteChanged);
        } else if (error instanceof ApiError && error.code === 'ACTION_STALE') {
          settleAction(action, 'STALE');
        } else {
          const networkUncertain = !(error instanceof ApiError) || error.status >= 500;
          update({
            operation: null,
            error: requestIssue(error, operation),
            confirmationUncertain: state.confirmationUncertain || (decision === 'confirm' && networkUncertain),
          });
        }
        return;
      }
      settleAction(action, status, onTaskChanged, onNoteChanged, resultId);
    },
  };
}
