import { apiFetch, type ApiFetchOptions } from '../../lib/api/client';
import type { TaskItem } from '../tasks/tasks-api';

export type ChatReplyKind = 'ANSWER' | 'REFUSAL' | 'CLARIFICATION';
export type ChatActionStatus = 'PENDING' | 'EXECUTED' | 'CANCELLED' | 'EXPIRED' | 'STALE';

export interface ChatSource {
  type: 'task' | 'note';
  id: string;
  title: string;
}

export type ChatTaskValues = Partial<Pick<
  TaskItem, 'title' | 'scheduledDate' | 'startTime' | 'endTime' | 'progress' | 'seriesId'
>>;

export interface ChatAction {
  id: string;
  kind: 'CREATE_TASK' | 'UPDATE_TASK';
  status: ChatActionStatus;
  before: ChatTaskValues | null;
  after: ChatTaskValues;
  expiresAt: string;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  kind?: ChatReplyKind;
  sources?: ChatSource[];
  action?: ChatAction;
  clientMessageId?: string;
}

interface ChatReply {
  kind: ChatReplyKind;
  reply: string;
  sources: ChatSource[];
  action?: ChatAction;
}

interface ChatConversation {
  id: string;
  messages: ChatMessage[];
  action?: ChatAction;
}

export interface ChatMessageInput {
  message: string;
  clientMessageId: string;
}

interface ChatActionResult {
  status: ChatActionStatus;
  result?: TaskItem;
}

export function createChatApiClient(
  baseOptions: Pick<ApiFetchOptions, 'fetchImpl' | 'baseUrl' | 'cookieSource'> = {},
) {
  return {
    createConversation() {
      return apiFetch<{ id: string }>('/chat/conversations', {
        ...baseOptions,
        method: 'POST',
      });
    },
    getConversation(conversationId: string) {
      return apiFetch<ChatConversation>(`/chat/conversations/${encodeURIComponent(conversationId)}`, baseOptions);
    },
    sendMessage(conversationId: string, input: ChatMessageInput) {
      return apiFetch<ChatReply>(`/chat/conversations/${encodeURIComponent(conversationId)}/messages`, {
        ...baseOptions,
        method: 'POST',
        body: input,
      });
    },
    confirmAction(actionId: string) {
      return apiFetch<ChatActionResult>(`/chat/actions/${encodeURIComponent(actionId)}/confirm`, {
        ...baseOptions,
        method: 'POST',
        body: {},
      });
    },
    cancelAction(actionId: string) {
      return apiFetch<ChatActionResult>(`/chat/actions/${encodeURIComponent(actionId)}/cancel`, {
        ...baseOptions,
        method: 'POST',
        body: {},
      });
    },
  };
}
