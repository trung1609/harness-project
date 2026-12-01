import { apiFetch, type ApiFetchOptions } from '../../lib/api/client';
import type { NoteItem } from '../notes/notes-api';
import type { TaskItem } from '../tasks/tasks-api';

export type ChatReplyKind = 'ANSWER' | 'REFUSAL' | 'CLARIFICATION';
export type ChatActionStatus = 'PENDING' | 'EXECUTED' | 'CANCELLED' | 'EXPIRED' | 'STALE';

export interface ChatSource {
  type: 'task' | 'note';
  id: string;
  title: string;
}

export interface ChatAttachmentMeta {
  name: string;
  mimeType: string;
  size: number;
}

export type ChatTaskValues = Partial<Pick<
  TaskItem, 'title' | 'scheduledDate' | 'startTime' | 'endTime' | 'progress' | 'seriesId'
>>;

export interface SchedulePlanProposalItem {
  op: 'CREATE' | 'UPDATE';
  taskId?: string;
  title: string;
  scheduledDate: string;
  startTime: string;
  endTime: string;
  progress?: TaskItem['progress'];
  before?: ChatTaskValues;
}

export type ChatActionValues = ChatTaskValues & {
  body?: string;
  startsAt?: string;
  summary?: string;
  items?: SchedulePlanProposalItem[];
};

export interface ChatAction {
  id: string;
  kind: 'CREATE_TASK' | 'UPDATE_TASK' | 'CREATE_NOTE' | 'APPLY_SCHEDULE_PLAN';
  status: ChatActionStatus;
  before: ChatTaskValues | null;
  after: ChatActionValues;
  expiresAt: string;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  kind?: ChatReplyKind;
  sources?: ChatSource[];
  attachments?: ChatAttachmentMeta[];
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
  files?: File[];
}

interface ChatActionResult {
  status: ChatActionStatus;
  result?: TaskItem | NoteItem;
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
      if (input.files && input.files.length > 0) {
        const form = new FormData();
        form.set('message', input.message);
        form.set('clientMessageId', input.clientMessageId);
        for (const file of input.files) {
          form.append('files', file);
        }
        return apiFetch<ChatReply>(`/chat/conversations/${encodeURIComponent(conversationId)}/messages`, {
          ...baseOptions,
          method: 'POST',
          body: form,
        });
      }
      return apiFetch<ChatReply>(`/chat/conversations/${encodeURIComponent(conversationId)}/messages`, {
        ...baseOptions,
        method: 'POST',
        body: { message: input.message, clientMessageId: input.clientMessageId },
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
