import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { Pool, PoolClient } from 'pg';
import {
  ConflictAppException,
  GoneAppException,
  NotFoundAppException,
  ValidationAppException,
} from '../common/exceptions/domain-exceptions.js';
import { NotesRepository } from '../notes/notes.repository.js';
import { NotesService } from '../notes/notes.service.js';
import { validateSameDaySlot, type TaskProgress } from '../tasks/task-status.js';
import { TasksRepository, type TaskRecord } from '../tasks/tasks.repository.js';
import { TasksService } from '../tasks/tasks.service.js';
import { onlyFields, validateChatDate, validateObject, validateUuid } from './chat-validation.js';
import type { ChatActionView } from './chat.types.js';

type TaskFields = {
  title: string;
  scheduledDate: string;
  startTime: string;
  endTime: string;
  progress: TaskProgress;
};
type NoteFields = {
  title: string;
  body: string;
  startsAt: string;
};
type TaskSnapshot = TaskFields & { taskId: string; seriesId: string | null };
type SchedulePlanItem =
  | {
      op: 'CREATE';
      title: string;
      scheduledDate: string;
      startTime: string;
      endTime: string;
      progress: TaskProgress;
    }
  | {
      op: 'UPDATE';
      taskId: string;
      title: string;
      scheduledDate: string;
      startTime: string;
      endTime: string;
      progress: TaskProgress;
      before: TaskSnapshot;
      targetVersion: string;
    };
type SchedulePlanPayload = {
  summary: string;
  items: SchedulePlanItem[];
};
type ActionStatus = ChatActionView['status'];
type ActionDetails =
  | {
      kind: 'CREATE_TASK';
      payload: TaskFields;
      before_values: null;
      target_task_id: null;
      target_version: null;
    }
  | {
      kind: 'CREATE_NOTE';
      payload: NoteFields;
      before_values: null;
      target_task_id: null;
      target_version: null;
    }
  | {
      kind: 'APPLY_SCHEDULE_PLAN';
      payload: SchedulePlanPayload;
      before_values: null;
      target_task_id: null;
      target_version: null;
    }
  | {
      kind: 'UPDATE_TASK';
      payload: Partial<TaskFields>;
      before_values: TaskSnapshot;
      target_task_id: string;
      target_version: string;
    };
type ActionRow = ActionDetails & {
  id: string;
  status: ActionStatus;
  expires_at: Date;
  result: unknown;
};
type ConfirmOutcome =
  | { status: 'EXECUTED'; result: unknown }
  | { status: 'CANCELLED' | 'EXPIRED' | 'STALE' };

const CREATE_FIELDS = ['title', 'scheduledDate', 'startTime', 'endTime'];
const UPDATE_FIELDS = [...CREATE_FIELDS, 'progress', 'taskId'];
const NOTE_FIELDS = ['title', 'body', 'startsAt'];
const PLAN_FIELDS = ['summary', 'items'];
const RETENTION_CUTOFF = "statement_timestamp() - INTERVAL '168 hours'";
const ACTION_SELECT = `
  id, kind, payload, before_values, target_task_id, status, expires_at, result,
  TO_CHAR(target_updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS target_version
`;

function readTitle(value: unknown): string {
  const title = typeof value === 'string' ? value.trim() : '';
  if (!title || title.includes('\u0000') || Array.from(title).length > 500) {
    throw new ValidationAppException('Hãy cung cấp tiêu đề công việc từ 1 đến 500 ký tự.');
  }
  return title;
}

function readSlot(startTime: unknown, endTime: unknown) {
  if (typeof startTime !== 'string' || typeof endTime !== 'string') {
    throw new ValidationAppException('Hãy cung cấp giờ bắt đầu và giờ kết thúc theo định dạng HH:mm.');
  }
  try {
    return validateSameDaySlot(startTime, endTime);
  } catch {
    throw new ValidationAppException(
      'Hãy nhập giờ theo định dạng HH:mm và chọn giờ kết thúc sau giờ bắt đầu trong cùng ngày.',
    );
  }
}

function readProgress(value: unknown): TaskProgress {
  if (value !== 'TODO' && value !== 'IN_PROGRESS' && value !== 'DONE') {
    throw new ValidationAppException('Hãy chọn tiến độ TODO, IN_PROGRESS hoặc DONE.');
  }
  return value;
}

function snapshot(task: TaskRecord): TaskSnapshot {
  return {
    taskId: task.id,
    seriesId: task.seriesId,
    title: task.title,
    scheduledDate: task.scheduledDate,
    startTime: task.startTime,
    endTime: task.endTime,
    progress: task.progress,
  };
}

function view(action: ActionRow, status: ActionStatus = action.status): ChatActionView {
  if (action.kind === 'APPLY_SCHEDULE_PLAN') {
    const cleanItems = action.payload.items.map((item) =>
      item.op === 'UPDATE'
        ? {
            op: item.op,
            taskId: item.taskId,
            title: item.title,
            scheduledDate: item.scheduledDate,
            startTime: item.startTime,
            endTime: item.endTime,
            progress: item.progress,
            before: item.before,
          }
        : item,
    );
    return {
      id: action.id,
      kind: action.kind,
      status,
      before: null,
      after: { summary: action.payload.summary, items: cleanItems },
      expiresAt: action.expires_at.toISOString(),
    };
  }
  return {
    id: action.id,
    kind: action.kind,
    status,
    before: action.before_values,
    after: { ...action.before_values, ...action.payload },
    expiresAt: action.expires_at.toISOString(),
  };
}

async function lockConversation(client: PoolClient, conversationId: string): Promise<void> {
  await client.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('chat-actions:' || $1::uuid::text, 0))",
    [conversationId],
  );
}

/**
 * Stores previews and serializes proposals, confirmations and cancellations in PostgreSQL.
 */
export class ChatActionsService {
  constructor(private readonly pool: Pool) {}

  async propose(
    ownerId: string,
    conversationId: string,
    kind: ChatActionView['kind'],
    args: Record<string, unknown>,
  ): Promise<ChatActionView> {
    const input = validateObject(args);
    onlyFields(
      input,
      kind === 'CREATE_TASK'
        ? CREATE_FIELDS
        : kind === 'CREATE_NOTE'
          ? NOTE_FIELDS
          : kind === 'APPLY_SCHEDULE_PLAN'
            ? PLAN_FIELDS
            : UPDATE_FIELDS,
    );
    return this.transaction(async (client) => {
      await lockConversation(client, conversationId);
      await client.query(
        `UPDATE chat_actions
         SET status = CASE WHEN expires_at <= clock_timestamp() THEN 'EXPIRED' ELSE 'CANCELLED' END
         WHERE owner_id = $1 AND conversation_id = $2 AND status = 'PENDING'`,
        [ownerId, conversationId],
      );
      const details = kind === 'CREATE_TASK'
        ? this.prepareCreate(input)
        : kind === 'CREATE_NOTE'
          ? this.prepareCreateNote(input)
          : kind === 'APPLY_SCHEDULE_PLAN'
            ? await this.prepareSchedulePlan(client, ownerId, input)
            : await this.prepareUpdate(client, ownerId, input);
      const { rows } = await client.query<ActionRow>(
        `INSERT INTO chat_actions (
           id, owner_id, conversation_id, kind, target_task_id, target_updated_at,
           payload, before_values, expires_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, statement_timestamp() + INTERVAL '10 minutes')
         RETURNING ${ACTION_SELECT}`,
        [
          randomUUID(), ownerId, conversationId, details.kind, details.target_task_id,
          details.target_version, details.payload, details.before_values,
        ],
      );
      return view(rows[0]);
    });
  }

  async current(ownerId: string, conversationId: string): Promise<ChatActionView | undefined> {
    return this.transaction(async (client) => {
      await lockConversation(client, conversationId);
      const { rows } = await client.query<ActionRow>(
        `SELECT ${ACTION_SELECT}
         FROM chat_actions
         WHERE owner_id = $1 AND conversation_id = $2 AND created_at > ${RETENTION_CUTOFF}
         ORDER BY created_at DESC, id DESC
         LIMIT 1 FOR UPDATE`,
        [ownerId, conversationId],
      );
      const action = rows[0];
      if (!action) return;
      const status = await this.statusAtRead(client, ownerId, action);
      return view(action, status);
    });
  }

  async confirm(ownerId: string, actionId: string): Promise<{ status: 'EXECUTED'; result: unknown }> {
    const outcome = await this.transaction<ConfirmOutcome>(async (client) => {
      const action = await this.lockAction(client, ownerId, actionId);
      const status = await this.statusAtRead(client, ownerId, action);
      if (status === 'EXECUTED') return { status, result: action.result };
      if (status !== 'PENDING') return { status };

      const tasks = new TasksRepository(client);
      const service = new TasksService(tasks, new NotesRepository(client));
      if (action.kind === 'UPDATE_TASK') {
        const target = await tasks.lockOwnedById(ownerId, action.target_task_id);
        if (await this.expirePending(client, ownerId, action.id)) return { status: 'EXPIRED' };
        if (
          !target ||
          target.version !== action.target_version ||
          !isDeepStrictEqual(snapshot(target.task), action.before_values)
        ) {
          await client.query(
            "UPDATE chat_actions SET status = 'STALE' WHERE owner_id = $1 AND id = $2",
            [ownerId, action.id],
          );
          return { status: 'STALE' };
        }
      }

      let createdOrUpdated: unknown;
      if (action.kind === 'CREATE_NOTE') {
        const notesService = new NotesService(new NotesRepository(client));
        createdOrUpdated = await notesService.createNote(ownerId, {
          title: action.payload.title,
          body: action.payload.body,
          startsAt: new Date(action.payload.startsAt),
        });
      } else if (action.kind === 'APPLY_SCHEDULE_PLAN') {
        const updateItems = action.payload.items
          .filter((item): item is Extract<SchedulePlanItem, { op: 'UPDATE' }> => item.op === 'UPDATE')
          .sort((a, b) => a.taskId.localeCompare(b.taskId));
        for (const item of updateItems) {
          const target = await tasks.lockOwnedById(ownerId, item.taskId);
          if (await this.expirePending(client, ownerId, action.id)) return { status: 'EXPIRED' };
          if (
            !target ||
            target.version !== item.targetVersion ||
            !isDeepStrictEqual(snapshot(target.task), item.before)
          ) {
            await client.query(
              "UPDATE chat_actions SET status = 'STALE' WHERE owner_id = $1 AND id = $2",
              [ownerId, action.id],
            );
            return { status: 'STALE' };
          }
        }
        const applied: unknown[] = [];
        let createdCount = 0;
        let updatedCount = 0;
        for (const item of action.payload.items) {
          if (item.op === 'CREATE') {
            applied.push(
              await service.createTask(ownerId, {
                title: item.title,
                scheduledDate: item.scheduledDate,
                startTime: item.startTime,
                endTime: item.endTime,
                progress: item.progress,
              }),
            );
            createdCount += 1;
          } else {
            applied.push(
              await this.applyUpdate(service, ownerId, item.taskId, {
                title: item.title,
                scheduledDate: item.scheduledDate,
                startTime: item.startTime,
                endTime: item.endTime,
              }),
            );
            updatedCount += 1;
          }
        }
        createdOrUpdated = { createdCount, updatedCount, items: applied };
      } else {
        createdOrUpdated = action.kind === 'CREATE_TASK'
          ? await service.createTask(ownerId, action.payload)
          : await this.applyUpdate(service, ownerId, action.target_task_id, action.payload);
      }
      const { rows } = await client.query<{ result: unknown }>(
        `UPDATE chat_actions
         SET status = 'EXECUTED', result = $3, executed_at = clock_timestamp()
         WHERE owner_id = $1 AND id = $2
         RETURNING result`,
        [ownerId, action.id, createdOrUpdated],
      );
      return { status: 'EXECUTED', result: rows[0].result };
    });

    switch (outcome.status) {
      case 'EXECUTED':
        return outcome;
      case 'EXPIRED':
        throw new GoneAppException('Đề xuất đã hết hạn. Hãy yêu cầu một đề xuất mới.', 'ACTION_EXPIRED');
      case 'STALE':
        throw new ConflictAppException(
          'Công việc đã thay đổi hoặc đã được lưu trữ. Hãy yêu cầu một đề xuất mới.',
          'ACTION_STALE',
        );
      case 'CANCELLED':
        throw new ConflictAppException('Đề xuất đã bị hủy.', 'ACTION_CANCELLED');
    }
  }

  async cancel(ownerId: string, actionId: string): Promise<{ status: string }> {
    return this.transaction(async (client) => {
      const action = await this.lockAction(client, ownerId, actionId);
      const status = await this.statusAtRead(client, ownerId, action);
      if (status === 'EXECUTED') {
        throw new ConflictAppException('Đề xuất đã được thực hiện.', 'ACTION_EXECUTED');
      }
      if (status !== 'PENDING') return { status };

      await client.query(
        "UPDATE chat_actions SET status = 'CANCELLED' WHERE owner_id = $1 AND id = $2",
        [ownerId, action.id],
      );
      return { status: 'CANCELLED' };
    });
  }

  private prepareCreate(input: Record<string, unknown>): Extract<ActionDetails, { kind: 'CREATE_TASK' }> {
    return {
      kind: 'CREATE_TASK',
      payload: {
        title: readTitle(input.title),
        scheduledDate: validateChatDate(input.scheduledDate),
        ...readSlot(input.startTime, input.endTime),
        progress: 'TODO',
      },
      before_values: null,
      target_task_id: null,
      target_version: null,
    };
  }

  private prepareCreateNote(input: Record<string, unknown>): Extract<ActionDetails, { kind: 'CREATE_NOTE' }> {
    const title = typeof input.title === 'string' ? input.title.trim() : '';
    if (!title || title.includes('\u0000') || Array.from(title).length > 200) {
      throw new ValidationAppException('Tiêu đề ghi chú phải có từ 1 đến 200 ký tự.');
    }
    const body = typeof input.body === 'string' ? input.body : '';
    if (!body.trim() || body.includes('\u0000') || Array.from(body).length > 100_000) {
      throw new ValidationAppException('Nội dung ghi chú không hợp lệ.');
    }
    const rawStartsAt = input.startsAt === undefined ? new Date().toISOString() : input.startsAt;
    if (typeof rawStartsAt !== 'string') {
      throw new ValidationAppException('Ngày ghi chú không hợp lệ.');
    }
    const parsedDate = new Date(rawStartsAt);
    if (Number.isNaN(parsedDate.getTime())) {
      throw new ValidationAppException('Ngày ghi chú phải hợp lệ.');
    }
    return {
      kind: 'CREATE_NOTE',
      payload: {
        title,
        body,
        startsAt: parsedDate.toISOString(),
      },
      before_values: null,
      target_task_id: null,
      target_version: null,
    };
  }

  private async prepareSchedulePlan(
    client: PoolClient,
    ownerId: string,
    input: Record<string, unknown>,
  ): Promise<Extract<ActionDetails, { kind: 'APPLY_SCHEDULE_PLAN' }>> {
    if (!Array.isArray(input.items) || input.items.length === 0 || input.items.length > 10) {
      throw new ValidationAppException('Kế hoạch lịch cần từ 1 đến 10 công việc.');
    }
    const summary =
      typeof input.summary === 'string' && input.summary.trim()
        ? input.summary.trim().slice(0, 300)
        : `Kế hoạch sắp xếp ${input.items.length} công việc`;

    const rawItems = input.items.map((entry) => validateObject(entry));
    const updateIds = Array.from(
      new Set(
        rawItems
          .filter((item) => item.op === 'UPDATE')
          .map((item) => validateUuid(item.taskId, 'mã công việc')),
      ),
    ).sort();

    if (
      updateIds.length !==
      rawItems.filter((item) => item.op === 'UPDATE').length
    ) {
      throw new ValidationAppException('Mỗi công việc chỉ được xuất hiện một lần trong kế hoạch.');
    }

    const tasksRepo = new TasksRepository(client);
    const lockedTargets = new Map<string, { task: TaskRecord; version: string }>();
    for (const id of updateIds) {
      const target = await tasksRepo.lockOwnedById(ownerId, id);
      if (!target) {
        throw new NotFoundAppException(
          'Một công việc trong kế hoạch không còn tồn tại.',
          'TASK_NOT_FOUND',
        );
      }
      lockedTargets.set(id, target);
    }

    const normalized: SchedulePlanItem[] = [];
    for (const raw of rawItems) {
      onlyFields(raw, ['op', 'taskId', 'title', 'scheduledDate', 'startTime', 'endTime']);
      if (raw.op !== 'CREATE' && raw.op !== 'UPDATE') {
        throw new ValidationAppException('op phải là CREATE hoặc UPDATE.');
      }
      const scheduledDate = validateChatDate(raw.scheduledDate);
      const slot = readSlot(raw.startTime, raw.endTime);

      if (raw.op === 'CREATE') {
        normalized.push({
          op: 'CREATE',
          title: readTitle(raw.title),
          scheduledDate,
          startTime: slot.startTime,
          endTime: slot.endTime,
          progress: 'TODO',
        });
      } else {
        const taskId = validateUuid(raw.taskId, 'mã công việc');
        const locked = lockedTargets.get(taskId)!;
        const before = snapshot(locked.task);
        normalized.push({
          op: 'UPDATE',
          taskId,
          title: raw.title !== undefined ? readTitle(raw.title) : before.title,
          scheduledDate,
          startTime: slot.startTime,
          endTime: slot.endTime,
          progress: before.progress,
          before,
          targetVersion: locked.version,
        });
      }
    }

    // Ensure items in the proposed batch do not overlap each other on the same day.
    const byDay = new Map<string, Array<{ start: string; end: string }>>();
    for (const item of normalized) {
      const list = byDay.get(item.scheduledDate) ?? [];
      for (const prev of list) {
        if (item.startTime < prev.end && prev.start < item.endTime) {
          throw new ValidationAppException(
            `Kế hoạch có hai khung giờ bị trùng nhau trong ngày ${item.scheduledDate}.`,
          );
        }
      }
      list.push({ start: item.startTime, end: item.endTime });
      byDay.set(item.scheduledDate, list);
    }

    return {
      kind: 'APPLY_SCHEDULE_PLAN',
      payload: { summary, items: normalized },
      before_values: null,
      target_task_id: null,
      target_version: null,
    };
  }

  private async prepareUpdate(
    client: PoolClient,
    ownerId: string,
    input: Record<string, unknown>,
  ): Promise<Extract<ActionDetails, { kind: 'UPDATE_TASK' }>> {
    const taskId = validateUuid(input.taskId, 'mã công việc');
    const target = await new TasksRepository(client).lockOwnedById(ownerId, taskId);
    if (!target) {
      throw new NotFoundAppException('Không tìm thấy công việc. Hãy chọn lại công việc cần sửa.', 'TASK_NOT_FOUND');
    }

    const before = snapshot(target.task);
    const payload: Partial<TaskFields> = {};
    if (Object.hasOwn(input, 'title')) payload.title = readTitle(input.title);
    if (Object.hasOwn(input, 'scheduledDate')) payload.scheduledDate = validateChatDate(input.scheduledDate);
    if (Object.hasOwn(input, 'progress')) payload.progress = readProgress(input.progress);
    const hasStart = Object.hasOwn(input, 'startTime');
    const hasEnd = Object.hasOwn(input, 'endTime');
    if (hasStart || hasEnd) {
      const slot = readSlot(
        hasStart ? input.startTime : before.startTime,
        hasEnd ? input.endTime : before.endTime,
      );
      if (hasStart) payload.startTime = slot.startTime;
      if (hasEnd) payload.endTime = slot.endTime;
    }
    if (Object.keys(payload).length === 0) {
      throw new ValidationAppException('Hãy cho biết tiêu đề, ngày, giờ hoặc tiến độ cần thay đổi.');
    }

    return {
      kind: 'UPDATE_TASK',
      payload,
      before_values: before,
      target_task_id: taskId,
      target_version: target.version,
    };
  }

  private async applyUpdate(
    service: TasksService,
    ownerId: string,
    taskId: string,
    { progress, ...patch }: Partial<TaskFields>,
  ) {
    if (progress === undefined) return service.updateTask(ownerId, taskId, patch);
    if (Object.keys(patch).length > 0) await service.updateTask(ownerId, taskId, patch);
    return service.setProgress(ownerId, taskId, progress);
  }

  private async lockAction(client: PoolClient, ownerId: string, actionId: string): Promise<ActionRow> {
    const notFound = () => new NotFoundAppException('Không tìm thấy đề xuất.', 'ACTION_NOT_FOUND');
    const lookup = await client.query<{ conversation_id: string }>(
      `SELECT conversation_id FROM chat_actions
       WHERE owner_id = $1 AND id = $2 AND created_at > ${RETENTION_CUTOFF}`,
      [ownerId, actionId],
    );
    const conversation = lookup.rows[0];
    if (!conversation) throw notFound();

    await lockConversation(client, conversation.conversation_id);
    const { rows } = await client.query<ActionRow>(
      `SELECT ${ACTION_SELECT} FROM chat_actions
       WHERE owner_id = $1 AND id = $2 AND created_at > ${RETENTION_CUTOFF}
       FOR UPDATE`,
      [ownerId, actionId],
    );
    if (!rows[0]) throw notFound();
    return rows[0];
  }

  private async statusAtRead(client: PoolClient, ownerId: string, action: ActionRow): Promise<ActionStatus> {
    if (action.status === 'PENDING' && await this.expirePending(client, ownerId, action.id)) {
      return 'EXPIRED';
    }
    return action.status;
  }

  private async expirePending(client: PoolClient, ownerId: string, actionId: string): Promise<boolean> {
    const result = await client.query(
      `UPDATE chat_actions SET status = 'EXPIRED'
       WHERE owner_id = $1 AND id = $2 AND status = 'PENDING' AND expires_at <= clock_timestamp()`,
      [ownerId, actionId],
    );
    return result.rowCount === 1;
  }

  private async transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    // Cleanup runs before domain locks and skips any rows currently in use.
    await this.pool.query(
      `DELETE FROM chat_actions WHERE id IN (
         SELECT id FROM chat_actions
         WHERE created_at <= ${RETENTION_CUTOFF}
         ORDER BY created_at LIMIT 100 FOR UPDATE SKIP LOCKED
       )`,
    );

    const client = await this.pool.connect();
    let discardClient = false;
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch {
        discardClient = true;
      }
      throw error;
    } finally {
      client.release(discardClient);
    }
  }
}
