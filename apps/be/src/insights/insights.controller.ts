import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  NotFoundAppException,
  ValidationAppException,
} from '../common/exceptions/domain-exceptions.js';
import {
  AuthGuard,
  CsrfGuard,
  Roles,
  RolesGuard,
  type AuthenticatedRequest,
} from '../security/guards.js';
import { InsightsService } from './insights.service.js';

/**
 * Thin HTTP controller for personal productivity insights and focus session logging.
 */
@Controller()
@UseGuards(AuthGuard, CsrfGuard, RolesGuard)
@Roles('USER', 'ADMIN')
export class InsightsController {
  constructor(private readonly insightsService: InsightsService) {}

  @Get('insights')
  async getInsights(
    @Req() req: AuthenticatedRequest,
    @Query('range') range?: string,
  ) {
    if (range !== undefined && range !== 'week' && range !== 'month') {
      throw new ValidationAppException('range must be week or month');
    }
    return this.insightsService.getInsights(
      req.auth!.account.id,
      range === 'month' ? 'month' : 'week',
    );
  }

  @Post('focus-sessions/start')
  @HttpCode(HttpStatus.CREATED)
  async startFocus(
    @Req() req: AuthenticatedRequest,
    @Body() body: { taskId?: unknown },
  ) {
    if (body?.taskId !== undefined && body.taskId !== null && typeof body.taskId !== 'string') {
      throw new ValidationAppException('taskId must be a string when provided');
    }
    const taskId = typeof body?.taskId === 'string' && body.taskId.trim() ? body.taskId.trim() : null;
    const session = await this.insightsService.startFocusSession(
      req.auth!.account.id,
      taskId,
    );
    if (!session) {
      throw new NotFoundAppException('Task not found');
    }
    return session;
  }

  @Patch('focus-sessions/:sessionId')
  async updateFocus(
    @Req() req: AuthenticatedRequest,
    @Param('sessionId') sessionId: string,
    @Body() body: { durationSeconds?: unknown; taskId?: unknown },
  ) {
    if (
      typeof body?.durationSeconds !== 'number' ||
      !Number.isFinite(body.durationSeconds) ||
      body.durationSeconds < 0 ||
      body.durationSeconds > 14400
    ) {
      throw new ValidationAppException(
        'durationSeconds must be a number between 0 and 14400',
      );
    }
    if (body.taskId !== undefined && body.taskId !== null && typeof body.taskId !== 'string') {
      throw new ValidationAppException('taskId must be a string or null');
    }
    const taskId =
      body.taskId === undefined
        ? undefined
        : typeof body.taskId === 'string' && body.taskId.trim()
          ? body.taskId.trim()
          : null;

    const updated = await this.insightsService.updateFocusSession(
      req.auth!.account.id,
      sessionId,
      body.durationSeconds,
      taskId,
    );
    if (!updated) {
      throw new NotFoundAppException('Focus session or task not found');
    }
    return updated;
  }

  @Post('tasks/:taskId/focus-sessions')
  @HttpCode(HttpStatus.CREATED)
  async recordFocus(
    @Req() req: AuthenticatedRequest,
    @Param('taskId') taskId: string,
    @Body() body: { durationMinutes?: unknown },
  ) {
    if (
      typeof body?.durationMinutes !== 'number' ||
      !Number.isInteger(body.durationMinutes) ||
      body.durationMinutes < 1 ||
      body.durationMinutes > 240
    ) {
      throw new ValidationAppException(
        'durationMinutes must be an integer between 1 and 240',
      );
    }

    const session = await this.insightsService.recordFocusSession(
      req.auth!.account.id,
      taskId,
      body.durationMinutes,
    );
    if (!session) {
      throw new NotFoundAppException('Task not found');
    }
    return session;
  }
}
