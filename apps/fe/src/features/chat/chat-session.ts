import { ApiError } from '../../lib/api/client';
import type { ChatAction, ChatActionStatus, ChatMessage, ChatMessageInput, createChatApiClient } from './chat-api';

export const CHAT_MESSAGE_MAX_LENGTH = 2000;

type ChatOperation = 'sending' | 'confirming' | 'canceling';
type ChatIssue = { kind: 'request' | 'session'; message: string };

interface ChatSessionState {
  conversationId: string | null;
  messages: ChatMessage[];
  action: ChatAction | null;
  draft: string;
  operation: ChatOperation | null;
  error: ChatIssue | null;
  canRetry: boolean;
  confirmationUncertain: boolean;
}

const initialState: ChatSessionState = {
  conversationId: null,
  messages: [],
  action: null,
  draft: '',
  operation: null,
  error: null,
  canRetry: false,
  confirmationUncertain: false,
};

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

export function createChatSession(
  api: ReturnType<typeof createChatApiClient>,
  { newMessageId = () => crypto.randomUUID() }: {
    newMessageId?: () => string;
  } = {},
) {
  let state = initialState;
  let generation = 0;
  let retryMessage: ChatMessageInput | null = null;
  const listeners = new Set<() => void>();

  function update(patch: Partial<ChatSessionState>) {
    state = { ...state, ...patch };
    listeners.forEach((listener) => listener());
  }

  function reset(draft = '', error: ChatIssue | null = null) {
    generation += 1;
    retryMessage = null;
    update({ ...initialState, draft, error });
  }

  function settleAction(action: ChatAction, status: ChatActionStatus, onTaskChanged?: () => void) {
    update({ action: { ...action, status }, operation: null, confirmationUncertain: false });
    if (status === 'EXECUTED') onTaskChanged?.();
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
      update({
        messages: [
          ...state.messages,
          { role: 'assistant', content: reply.reply, kind: reply.kind, sources: reply.sources },
        ],
        action: reply.action ?? state.action,
        confirmationUncertain: !actionChanged && state.confirmationUncertain,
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
    reset() {
      if (state.operation === 'confirming' || state.operation === 'canceling' || state.error?.kind === 'session') return;
      reset();
    },
    expireAction,
    async sendMessage() {
      const message = state.draft.trim();
      if (state.operation || state.error?.kind === 'session' || !message || message.length > CHAT_MESSAGE_MAX_LENGTH) return;

      const initialGeneration = generation;
      const input = { message, clientMessageId: newMessageId() };
      retryMessage = input;
      update({
        messages: [...state.messages, { role: 'user', content: input.message, clientMessageId: input.clientMessageId }],
        draft: '',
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
    async resolveAction(decision: 'confirm' | 'cancel', actionId: string, onTaskChanged?: () => void) {
      const { action } = state;
      if (state.operation || action?.id !== actionId || action.status !== 'PENDING') return;

      expireAction(actionId);
      if (state.action?.status === 'EXPIRED') return;

      const operation = decision === 'confirm' ? 'confirming' : 'canceling';
      update({ operation, error: null });
      let status: ChatActionStatus;
      try {
        const response = await (decision === 'confirm' ? api.confirmAction(actionId) : api.cancelAction(actionId));
        status = response.status;
      } catch (error) {
        if (isSessionFailure(error)) {
          reset('', sessionIssue);
        } else if (error instanceof ApiError && (error.code === 'ACTION_NOT_FOUND' || error.status === 410)) {
          settleAction(action, 'EXPIRED');
        } else if (error instanceof ApiError && error.code === 'ACTION_CANCELLED') {
          settleAction(action, 'CANCELLED');
        } else if (error instanceof ApiError && error.code === 'ACTION_EXECUTED') {
          settleAction(action, 'EXECUTED', onTaskChanged);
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
      settleAction(action, status, onTaskChanged);
    },
  };
}
