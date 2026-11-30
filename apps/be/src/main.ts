import { createApp } from './app.js';
import { RemindersService } from './mail/reminders.service.js';

async function bootstrap() {
  const app = await createApp();
  app.enableShutdownHooks();
  const port = process.env.PORT ?? '3001';
  const portNumber = Number(port);

  if (!/^\d+$/u.test(port) || portNumber < 1 || portNumber > 65_535) {
    throw new Error('PORT must be an integer from 1 to 65535');
  }

  await app.listen(portNumber);

  try {
    const reminders = app.get(RemindersService, { strict: false });
    if (reminders) {
      let dispatching = false;
      const runDispatch = async () => {
        if (dispatching) return;
        dispatching = true;
        try {
          await reminders.dispatchDueReminders();
        } catch (err: unknown) {
          console.error(
            '[reminders] Background dispatch failed:',
            err instanceof Error ? err.message : 'Unknown error',
          );
        } finally {
          dispatching = false;
        }
      };

      void runDispatch();
      const interval = setInterval(() => {
        void runDispatch();
      }, 30_000);
      interval.unref();
    }
  } catch {
    // Health-only bootstrap without database env skips background reminder polling
  }
}

void bootstrap().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Unable to start the API');
  process.exitCode = 1;
});
