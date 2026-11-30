import { Body, Controller, Get, Put, Req, UseGuards } from '@nestjs/common';
import { ValidationAppException } from '../common/exceptions/domain-exceptions.js';
import { RemindersService } from '../mail/reminders.service.js';
import {
  AuthGuard,
  CsrfGuard,
  Roles,
  RolesGuard,
  type AuthenticatedRequest,
} from '../security/guards.js';

const ALLOWED_REMINDER_MINUTES = new Set([0, 15, 30, 60]);

/**
 * Thin HTTP controller for user email reminder and daily digest preferences.
 */
@Controller('accounts/me/notification-preferences')
@UseGuards(AuthGuard, CsrfGuard, RolesGuard)
@Roles('USER', 'ADMIN')
export class AccountNotificationsController {
  constructor(private readonly remindersService: RemindersService) {}

  @Get()
  async getPreferences(@Req() req: AuthenticatedRequest) {
    return this.remindersService.getPreferences(req.auth!.account.id);
  }

  @Put()
  async updatePreferences(
    @Req() req: AuthenticatedRequest,
    @Body()
    body: {
      dailyDigestEnabled?: unknown;
      dailyDigestHourVn?: unknown;
      taskReminderMinutes?: unknown;
      taskDueReminderMinutes?: unknown;
    },
  ) {
    if (
      typeof body?.dailyDigestEnabled !== 'boolean' ||
      typeof body.dailyDigestHourVn !== 'number' ||
      !Number.isInteger(body.dailyDigestHourVn) ||
      body.dailyDigestHourVn < 0 ||
      body.dailyDigestHourVn > 23 ||
      typeof body.taskReminderMinutes !== 'number' ||
      !ALLOWED_REMINDER_MINUTES.has(body.taskReminderMinutes) ||
      (body.taskDueReminderMinutes !== undefined &&
        (typeof body.taskDueReminderMinutes !== 'number' ||
          !ALLOWED_REMINDER_MINUTES.has(body.taskDueReminderMinutes)))
    ) {
      throw new ValidationAppException(
        'dailyDigestEnabled (boolean), dailyDigestHourVn (0..23), taskReminderMinutes (0|15|30|60), and optional taskDueReminderMinutes (0|15|30|60) are required',
      );
    }

    return this.remindersService.updatePreferences(req.auth!.account.id, {
      dailyDigestEnabled: body.dailyDigestEnabled,
      dailyDigestHourVn: body.dailyDigestHourVn,
      taskReminderMinutes: body.taskReminderMinutes as 0 | 15 | 30 | 60,
      taskDueReminderMinutes: (body.taskDueReminderMinutes ?? 15) as
        | 0
        | 15
        | 30
        | 60,
    });
  }
}
