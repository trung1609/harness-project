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
  Req,
  UseGuards,
} from '@nestjs/common';
import type { IncomingMessage } from 'node:http';
import type { Redis } from 'ioredis';
import {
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

  @Get(':token')
  @Header('Cache-Control', 'no-store')
  async getPublicNote(
    @Req() req: IncomingMessage,
    @Param('token') token: string,
  ) {
    if (this.redis) {
      const forwarded = req.headers['x-forwarded-for'];
      const rawIp = Array.isArray(forwarded)
        ? forwarded[0]
        : (forwarded?.split(',')[0] ?? req.socket?.remoteAddress ?? 'unknown');
      const key = `ratelimit:public_note:${rawIp.trim()}`;
      const count = await this.redis.incr(key);
      if (count === 1) {
        await this.redis.expire(key, 60);
      }
      if (count > 60) {
        throw new TooManyRequestsAppException(
          'Quá nhiều lượt truy cập ghi chú công khai. Vui lòng thử lại sau 1 phút.',
        );
      }
    }
    return this.sharesService.resolvePublicNote(token);
  }
}
