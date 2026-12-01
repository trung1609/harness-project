export type ScopeDecision = 'ALLOW' | 'REFUSE' | 'CLARIFY';
export interface ScopeRoute {
  decision: ScopeDecision;
  request: string;
  hasOutside: boolean;
  mode?: 'READ' | 'WRITE' | 'HELP';
}
export interface ChatSource { type: 'task' | 'note'; id: string; title: string }
export interface ChatAttachmentMeta {
  name: string;
  mimeType: string;
  size: number;
}
export interface ChatActionView {
  id: string;
  kind: 'CREATE_TASK' | 'UPDATE_TASK' | 'CREATE_NOTE' | 'APPLY_SCHEDULE_PLAN';
  status: 'PENDING' | 'EXECUTED' | 'CANCELLED' | 'EXPIRED' | 'STALE';
  before: Record<string, unknown> | null;
  after: Record<string, unknown>;
  expiresAt: string;
}
export interface ChatReply {
  kind: 'ANSWER' | 'REFUSAL' | 'CLARIFICATION';
  reply: string;
  sources: ChatSource[];
  action?: ChatActionView;
}
export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  kind?: ChatReply['kind'];
  sources?: ChatSource[];
  attachments?: ChatAttachmentMeta[];
  action?: ChatActionView;
  clientMessageId?: string;
}
export interface Conversation {
  id: string;
  ownerId: string;
  messages: ChatMessage[];
}
