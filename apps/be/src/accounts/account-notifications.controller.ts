import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Inject,
  Optional,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  AppException,
  ValidationAppException,
} from '../common/exceptions/domain-exceptions.js';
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
  constructor(
    private readonly remindersService: RemindersService,
    @Optional() @Inject('SMTP_CONFIGURED') private readonly smtpConfigured = false,
  ) {}

  @Get()
  async getPreferences(@Req() req: AuthenticatedRequest) {
    const prefs = await this.remindersService.getPreferences(
      req.auth!.account.id,
    );
    return {
      ...prefs,
      smtpConfigured: this.smtpConfigured,
    };
  }

  @Post('dispatch')
  async dispatchNow() {
    const summary = await this.remindersService.dispatchDueRemindersThrottled();
    return {
      ...summary,
      smtpConfigured: this.smtpConfigured,
    };
  }

  @Post('test')
  async sendTest(@Req() req: AuthenticatedRequest) {
    if (!this.smtpConfigured) {
      throw new ValidationAppException(
        'Máy chủ chưa cấu hình SMTP_USER / SMTP_PASS nên không thể gửi email thực tế.',
      );
    }
    try {
      const email = await this.remindersService.sendTestNotification(
        req.auth!.account.id,
      );
      return { ok: true, email, smtpConfigured: true };
    } catch (err: unknown) {
      throw new AppException(
        HttpStatus.BAD_GATEWAY,
        'EMAIL_DELIVERY_FAILED',
        err instanceof Error
          ? `Gửi email thất bại: ${err.message}`
          : 'Không thể gửi email kiểm tra qua SMTP.',
      );
    }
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
