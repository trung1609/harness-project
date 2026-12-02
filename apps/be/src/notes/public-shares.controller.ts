import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Inject,
  Optional,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Redis } from 'ioredis';
import {
  NotFoundAppException,
  TooManyRequestsAppException,
  ValidationAppException,
} from '../common/exceptions/domain-exceptions.js';
import {
  AuthGuard,
  CsrfGuard,
  Roles,
  RolesGuard,
  type AuthenticatedRequest,
} from '../security/guards.js';
import { PublicSharesService } from './public-shares.service.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

function assertNoteId(noteId: string): void {
  if (!UUID_REGEX.test(noteId)) {
    throw new ValidationAppException('noteId must be a valid UUID');
  }
}

/**
 * Authenticated management endpoints for public read-only note share links.
 */
@Controller('notes/:noteId/share')
@UseGuards(AuthGuard, CsrfGuard, RolesGuard)
@Roles('USER', 'ADMIN')
export class NoteShareController {
  constructor(private readonly sharesService: PublicSharesService) {}

  @Get()
  async getShare(
    @Req() req: AuthenticatedRequest,
    @Param('noteId') noteId: string,
  ) {
    assertNoteId(noteId);
    return this.sharesService.getShareStatus(req.auth!.account.id, noteId);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async createShare(
    @Req() req: AuthenticatedRequest,
    @Param('noteId') noteId: string,
    @Body() body: { expiresInDays?: unknown },
  ) {
    assertNoteId(noteId);
    const expires =
      body?.expiresInDays === undefined ? null : (body.expiresInDays as number | null);
    return this.sharesService.createShare(req.auth!.account.id, noteId, expires);
  }

  @Delete()
  async revokeShare(
    @Req() req: AuthenticatedRequest,
    @Param('noteId') noteId: string,
  ) {
    assertNoteId(noteId);
    return this.sharesService.revokeShare(req.auth!.account.id, noteId);
  }
}

/**
 * Unauthenticated public viewer endpoint with IP rate limiting and no-store caching.
 */
@Controller('public/notes')
export class PublicNotesController {
  constructor(
    private readonly sharesService: PublicSharesService,
    @Optional() @Inject('REDIS_CLIENT') private readonly redis?: Redis,
  ) {}

  private extractClientIp(req: IncomingMessage): string {
    const forwarded = req.headers['x-forwarded-for'];
    const rawIp = Array.isArray(forwarded)
      ? forwarded[0]
      : (forwarded?.split(',')[0] ?? req.socket?.remoteAddress ?? 'unknown');
    return rawIp.trim() || 'unknown';
  }

  private async enforceRateLimit(
    req: IncomingMessage,
    bucket: string,
    maxPerMinute: number,
  ): Promise<void> {
    if (!this.redis) return;
    const key = `ratelimit:${bucket}:${this.extractClientIp(req)}`;
    const count = await this.redis.incr(key);
    if (count === 1) {
      await this.redis.expire(key, 60);
    }
    if (count > maxPerMinute) {
      throw new TooManyRequestsAppException(
        'Quá nhiều lượt truy cập ghi chú công khai. Vui lòng thử lại sau 1 phút.',
      );
    }
  }

  @Get(':token/snapshot')
  @Header('Cache-Control', 'no-store')
  async getPublicNoteSnapshot(
    @Req() req: IncomingMessage,
    @Param('token') token: string,
    @Query('since') since?: string,
  ) {
    await this.enforceRateLimit(req, 'public_note_sync', 240);
    return this.sharesService.checkPublicNoteSync(token, since);
  }

  @Get(':token/stream')
  async streamPublicNote(
    @Req() req: IncomingMessage,
    @Res() res: ServerResponse,
    @Param('token') token: string,
  ): Promise<void> {
    await this.enforceRateLimit(req, 'public_note_stream', 60);

    let lastSentUpdatedAt = '';
    let lastSentSignature = '';
    let closed = false;
    let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
    let dbCheckTimer: ReturnType<typeof setInterval> | null = null;
    let unsubscribe = () => {};

    const cleanup = () => {
      if (closed) return;
      closed = true;
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      if (dbCheckTimer) clearInterval(dbCheckTimer);
      unsubscribe();
    };

    const writeEvent = (eventName: string, payload: unknown) => {
      if (closed || res.writableEnded) return;
      res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
    };

    const sub = await this.sharesService.subscribeToToken(token, (event) => {
      if (closed || res.writableEnded) return;
      if (event.type === 'share_revoked') {
        writeEvent('share_revoked', { revoked: true });
        cleanup();
        res.end();
        return;
      }
      const sig = `${event.note.updatedAt}:${event.note.title.length}:${event.note.bodyHtml.length}:${event.note.tags.length}`;
      if (sig === lastSentSignature) return;
      lastSentSignature = sig;
      lastSentUpdatedAt = event.note.updatedAt;
      writeEvent('note_update', event.note);
    });

    unsubscribe = sub.unsubscribe;
    lastSentUpdatedAt = sub.initial.updatedAt;
    lastSentSignature = `${sub.initial.updatedAt}:${sub.initial.title.length}:${sub.initial.bodyHtml.length}:${sub.initial.tags.length}`;

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });

    writeEvent('note_update', sub.initial);

    heartbeatTimer = setInterval(() => {
      if (!closed && !res.writableEnded) {
        res.write(': keepalive\n\n');
      }
    }, 20_000);
    heartbeatTimer.unref();

    dbCheckTimer = setInterval(() => {
      if (closed || res.writableEnded) return;
      void this.sharesService
        .checkPublicNoteSync(token, lastSentUpdatedAt)
        .then((sync) => {
          if (closed || res.writableEnded || !sync.changed) return;
          const sig = `${sync.note.updatedAt}:${sync.note.title.length}:${sync.note.bodyHtml.length}:${sync.note.tags.length}`;
          if (sig === lastSentSignature) return;
          lastSentSignature = sig;
          lastSentUpdatedAt = sync.note.updatedAt;
          writeEvent('note_update', sync.note);
        })
        .catch((err: unknown) => {
          if (err instanceof NotFoundAppException) {
            writeEvent('share_revoked', { revoked: true });
            cleanup();
            if (!res.writableEnded) res.end();
          }
        });
    }, 3_000);
    dbCheckTimer.unref();

    req.on('close', cleanup);
    res.on('close', cleanup);
  }

  @Get(':token')
  @Header('Cache-Control', 'no-store')
  async getPublicNote(
    @Req() req: IncomingMessage,
    @Param('token') token: string,
  ) {
    await this.enforceRateLimit(req, 'public_note', 60);
    return this.sharesService.resolvePublicNote(token);
  }
}
