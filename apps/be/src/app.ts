import 'reflect-metadata';
import { timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  Controller,
  Get,
  Inject,
  Module,
  Optional,
  Post,
  Req,
  type DynamicModule,
  type NestApplicationOptions,
  type OnModuleDestroy,
} from '@nestjs/common';
import { NestFactory, Reflector } from '@nestjs/core';
import type { Redis } from 'ioredis';
import type { Pool } from 'pg';
import { UnauthorizedAppException } from './common/exceptions/domain-exceptions.js';
import { runMigrations } from './db/migrate.js';
import { AccountsRepository } from './accounts/accounts.repository.js';
import { AccountNotificationsController } from './accounts/account-notifications.controller.js';
import { AdminUsersController } from './accounts/admin-users.controller.js';
import { ActivationService } from './auth/activation.service.js';
import {
  AccountRecoveryService,
  type RecoveryMailSender,
} from './auth/recovery.service.js';
import {
  AuthController,
  COOKIE_SECURE_TOKEN,
  CSRF_SECRET_TOKEN,
} from './auth/auth.controller.js';
import { RedisSessionStore } from './auth/session-store.js';
import { SessionService } from './auth/session.service.js';
import { AppExceptionFilter } from './common/filters/http-exception.filter.js';
import { loadDatabaseConfig } from './config/env.js';
import { createPgPool } from './db/postgres.js';
import { createRedisClient } from './db/redis.js';
import { ActivationMailerService, type MailSender } from './mail/mail.service.js';
import { SmtpMailSender } from './mail/smtp-mail.sender.js';
import {
  SupportMailerService,
  type SupportMailSender,
} from './mail/support-mail.service.js';
import { RemindersService } from './mail/reminders.service.js';
import type { CloudinaryAdapter } from './media/cloudinary.adapter.js';
import { CloudinaryHttpAdapter } from './media/cloudinary-http.adapter.js';
import { ExportsController } from './exports/exports.controller.js';
import { ExportsService } from './exports/exports.service.js';
import { InsightsController } from './insights/insights.controller.js';
import { InsightsService } from './insights/insights.service.js';
import { EmbeddingsService } from './notes/embeddings.service.js';
import { KnowledgeGraphController } from './notes/knowledge-graph.controller.js';
import { NotesController } from './notes/notes.controller.js';
import { NotesRepository } from './notes/notes.repository.js';
import { NotesService } from './notes/notes.service.js';
import {
  NoteShareController,
  PublicNotesController,
} from './notes/public-shares.controller.js';
import { PublicSharesService } from './notes/public-shares.service.js';
import { SchedulingController } from './scheduling/scheduling.controller.js';
import { SchedulingRepository } from './scheduling/scheduling.repository.js';
import { SchedulingService } from './scheduling/scheduling.service.js';
import {
  AuthGuard,
  CSRF_GUARD_SECRET,
  CsrfGuard,
  RolesGuard,
} from './security/guards.js';
import { SupportController } from './support/support.controller.js';
import { SupportRepository } from './support/support.repository.js';
import { SupportService } from './support/support.service.js';
import { TagsController } from './tags/tags.controller.js';
import { TagsRepository } from './tags/tags.repository.js';
import { TagsService } from './tags/tags.service.js';
import { TasksController } from './tasks/tasks.controller.js';
import { TasksRepository } from './tasks/tasks.repository.js';
import { TasksService } from './tasks/tasks.service.js';
import { ChatController } from './chat/chat.controller.js';
import { ChatService } from './chat/chat.service.js';
import { GeminiAdapter, type GeminiPort } from './chat/gemini.adapter.js';

@Controller('health')
class HealthController {
  @Get()
  check() {
    return { status: 'ok' };
  }
}

function secretsMatch(expected: string, actual: string): boolean {
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(actual, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

@Controller('ops/reminders')
class OpsRemindersController {
  constructor(private readonly remindersService: RemindersService) {}

  private assertAuthorized(req: IncomingMessage) {
    const expected = process.env.CRON_SECRET?.trim();
    if (!expected) {
      throw new UnauthorizedAppException('CRON_SECRET is not configured');
    }
    const authHeader = req.headers.authorization;
    const rawAuth = Array.isArray(authHeader) ? authHeader[0] : authHeader;
    const cronHeader = req.headers['x-cron-secret'];
    const rawCron = Array.isArray(cronHeader) ? cronHeader[0] : cronHeader;
    const token = rawAuth?.startsWith('Bearer ')
      ? rawAuth.slice('Bearer '.length).trim()
      : (rawCron?.trim() ?? '');
    if (!token || !secretsMatch(expected, token)) {
      throw new UnauthorizedAppException('Invalid cron secret');
    }
  }

  @Get('dispatch')
  async dispatchGet(@Req() req: IncomingMessage) {
    this.assertAuthorized(req);
    return this.remindersService.dispatchDueRemindersThrottled();
  }

  @Post('dispatch')
  async dispatchPost(@Req() req: IncomingMessage) {
    this.assertAuthorized(req);
    return this.remindersService.dispatchDueRemindersThrottled();
  }
}

@Module({})
class AppModule implements OnModuleDestroy {
  constructor(
    @Optional() @Inject('PG_POOL') private readonly pool?: Pool,
    @Optional() @Inject('REDIS_CLIENT') private readonly redis?: Redis,
  ) {}

  async onModuleDestroy(): Promise<void> {
    if (this.redis) {
      await this.redis.quit().catch(() => {});
    }
    if (this.pool) {
      await this.pool.end().catch(() => {});
    }
  }

  static register(chatProvider?: GeminiPort): DynamicModule {
    const hasDbEnv = Boolean(
      process.env.DATABASE_URL?.trim() && process.env.REDIS_URL?.trim(),
    );
    if (!hasDbEnv) {
      return {
        module: AppModule,
        controllers: [HealthController],
      };
    }

    const { databaseUrl, redisUrl } = loadDatabaseConfig();
    const pool = createPgPool(databaseUrl);
    const redis = createRedisClient(redisUrl);
    const csrfSecret =
      process.env.CSRF_SECRET?.trim() || 'local-dev-csrf-secret';
    const jwtSecret =
      process.env.JWT_SECRET?.trim() || csrfSecret;
    const secureCookies = process.env.NODE_ENV === 'production';
    const appBaseUrl =
      process.env.APP_BASE_URL?.trim() || 'http://localhost:3000';

    const accountsRepo = new AccountsRepository(pool);
    const tagsRepo = new TagsRepository(pool);
    const notesRepo = new NotesRepository(pool);
    const tasksRepo = new TasksRepository(pool);
    const schedulingRepo = new SchedulingRepository(pool);
    const supportRepo = new SupportRepository(pool);

    const smtpUser = process.env.SMTP_USER?.trim();
    const smtpPass = process.env.SMTP_PASS?.trim();
    const smtpPort = Number(process.env.SMTP_PORT?.trim() || '465');
    const smtpSender =
      smtpUser && smtpPass
        ? new SmtpMailSender({
            host: process.env.SMTP_HOST?.trim() || 'smtp.gmail.com',
            port: Number.isInteger(smtpPort) ? smtpPort : 465,
            user: smtpUser,
            pass: smtpPass,
            from: process.env.MAIL_FROM?.trim() || smtpUser,
          })
        : null;

    const mailSender: MailSender = smtpSender ?? {
      async sendActivationEmail(to, activationUrl) {
        console.log(`[mail:dev] Activation link for ${to}: ${activationUrl}`);
      },
    };

    const activationMailer = new ActivationMailerService(
      pool,
      redis,
      accountsRepo,
      mailSender,
      (token) => `${appBaseUrl}/activate?token=${encodeURIComponent(token)}`,
    );

    const activationService = new ActivationService(
      accountsRepo,
      redis,
      activationMailer,
      (token) => `${appBaseUrl}/activate?token=${encodeURIComponent(token)}`,
    );

    const sessionStore = new RedisSessionStore(redis, jwtSecret);
    const sessionService = new SessionService(
      accountsRepo,
      activationService,
      sessionStore,
      csrfSecret,
    );

    const recoveryMailSender: RecoveryMailSender = smtpSender ?? {
      async sendPasswordResetEmail(to, resetUrl) {
        console.log(`[mail:dev] Password reset for ${to}: ${resetUrl}`);
      },
      async sendUnlockVerificationEmail(to, unlockUrl) {
        console.log(`[mail:dev] Unlock link for ${to}: ${unlockUrl}`);
      },
    };
    const recoveryService = new AccountRecoveryService(
      pool,
      redis,
      accountsRepo,
      recoveryMailSender,
      (token) => `${appBaseUrl}/reset-password?token=${encodeURIComponent(token)}`,
      (token) => `${appBaseUrl}/unlock?token=${encodeURIComponent(token)}`,
    );

    const tagsService = new TagsService(tagsRepo);
    const embeddingsService = new EmbeddingsService(pool);
    const publicSharesService = new PublicSharesService(pool);
    const notesService = new NotesService(
      notesRepo,
      tagsRepo,
      embeddingsService,
      publicSharesService,
    );
    const tasksService = new TasksService(tasksRepo, notesRepo, tagsRepo);
    const chatService = new ChatService(pool, redis, chatProvider ?? new GeminiAdapter({
      apiKey: process.env.GEMINI_API_KEY,
      model: process.env.GEMINI_MODEL,
    }));
    const schedulingService = new SchedulingService(
      schedulingRepo,
      tagsRepo,
      tasksRepo,
    );
    const insightsService = new InsightsService(pool);
    const exportsService = new ExportsService(pool);

    const supportMailSender: SupportMailSender = smtpSender ?? {
      async sendSupportNotification(to, subject) {
        console.log(`[mail:dev] Support notification for ${to}: ${subject}`);
      },
    };
    const supportMailer = new SupportMailerService(pool, supportMailSender);
    const remindersService = new RemindersService(pool, supportMailSender);
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
    const cloudApiKey = process.env.CLOUDINARY_API_KEY?.trim();
    const cloudApiSecret = process.env.CLOUDINARY_API_SECRET?.trim();
    const cloudinaryAdapter: CloudinaryAdapter =
      cloudName && cloudApiKey && cloudApiSecret
        ? new CloudinaryHttpAdapter({
            cloudName,
            apiKey: cloudApiKey,
            apiSecret: cloudApiSecret,
          })
        : {
            async createSignedUploadParams(publicId, expiresAt) {
              return { publicId, expiresAt: expiresAt.toISOString() };
            },
            async fetchAssetMetadata() {
              return null;
            },
            async createViewingUrl(publicId, expiresAt) {
              return `https://res.cloudinary.com/demo/image/authenticated/${publicId}?exp=${expiresAt.getTime()}`;
            },
            async deleteAsset() {},
          };
    const supportService = new SupportService(
      supportRepo,
      cloudinaryAdapter,
      supportMailer,
    );

    const reflector = new Reflector();

    return {
      module: AppModule,
      controllers: [
        HealthController,
        AuthController,
        NotesController,
        KnowledgeGraphController,
        NoteShareController,
        PublicNotesController,
        TasksController,
        SchedulingController,
        SupportController,
        AdminUsersController,
        AccountNotificationsController,
        OpsRemindersController,
        TagsController,
        InsightsController,
        ExportsController,
        ChatController,
      ],
      providers: [
        { provide: 'PG_POOL', useValue: pool },
        { provide: 'REDIS_CLIENT', useValue: redis },
        { provide: 'SMTP_CONFIGURED', useValue: Boolean(smtpSender) },
        { provide: CSRF_SECRET_TOKEN, useValue: csrfSecret },
        { provide: CSRF_GUARD_SECRET, useValue: csrfSecret },
        { provide: COOKIE_SECURE_TOKEN, useValue: secureCookies },
        { provide: Reflector, useValue: reflector },
        { provide: AccountsRepository, useValue: accountsRepo },
        { provide: ActivationService, useValue: activationService },
        { provide: AccountRecoveryService, useValue: recoveryService },
        { provide: SessionService, useValue: sessionService },
        { provide: TagsService, useValue: tagsService },
        { provide: EmbeddingsService, useValue: embeddingsService },
        { provide: NotesService, useValue: notesService },
        { provide: PublicSharesService, useValue: publicSharesService },
        { provide: TasksService, useValue: tasksService },
        { provide: ChatService, useValue: chatService },
        { provide: SchedulingService, useValue: schedulingService },
        { provide: InsightsService, useValue: insightsService },
        { provide: ExportsService, useValue: exportsService },
        { provide: RemindersService, useValue: remindersService },
        { provide: SupportService, useValue: supportService },
        { provide: AuthGuard, useValue: new AuthGuard(sessionService) },
        { provide: CsrfGuard, useValue: new CsrfGuard(csrfSecret) },
        { provide: RolesGuard, useValue: new RolesGuard(reflector) },
      ],
    };
  }
}

export async function createApp(options?: NestApplicationOptions, chatProvider?: GeminiPort) {
  const app = await NestFactory.create(AppModule.register(chatProvider), options);
  const hasDbEnv = Boolean(
    process.env.DATABASE_URL?.trim() && process.env.REDIS_URL?.trim(),
  );
  if (hasDbEnv && process.env.VERCEL === '1') {
    const pool = app.get<Pool>('PG_POOL', { strict: false });
    await runMigrations(pool);
  }
  app.setGlobalPrefix('api/v1');
  app.useGlobalFilters(new AppExceptionFilter());
  return app;
}

type ExpressHandler = (
  req: IncomingMessage,
  res: ServerResponse,
) => void | Promise<void>;

let cachedVercelHandler: Promise<ExpressHandler> | null = null;

/**
 * Default Vercel entrypoint for NestJS auto-detection (`/var/task/src/app.js`).
 */
export default async function handler(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  if (!cachedVercelHandler) {
    cachedVercelHandler = (async () => {
      const app = await createApp({ logger: false });
      await app.init();
      return app.getHttpAdapter().getInstance() as ExpressHandler;
    })();
  }
  const expressHandler = await cachedVercelHandler;
  await expressHandler(req, res);
}
