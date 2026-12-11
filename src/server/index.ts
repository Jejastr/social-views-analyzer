import { buildServer } from './app.js';

try {
  process.loadEnvFile('.env');
} catch {
  // .env is optional; defaults and fallback mode work without it.
}

const rawPort = process.env.PORT?.trim();
const parsedPort = rawPort ? Number(rawPort) : 3000;
const port = Number.isInteger(parsedPort) && parsedPort > 0 ? parsedPort : 3000;
const host = process.env.HOST?.trim() || '127.0.0.1';
const dbPath = process.env.DATABASE_PATH?.trim() || './data/analytics.db';

async function start(): Promise<void> {
  const app = await buildServer({
    dbPath,
    logger: false,
  });

  const shutdown = async (): Promise<void> => {
    await app.close();
    process.exit(0);
  };

  process.on('SIGINT', () => {
    void shutdown();
  });
  process.on('SIGTERM', () => {
    void shutdown();
  });

  await app.listen({ port, host });
  // eslint-disable-next-line no-console
  console.log(`\n==================================================`);
  // eslint-disable-next-line no-console
  console.log(`  Аналіз переглядів запущено!`);
  // eslint-disable-next-line no-console
  console.log(`  Відкрийте у браузері: http://localhost:${String(port)}`);
  // eslint-disable-next-line no-console
  console.log(`  База даних: ${dbPath}`);
  // eslint-disable-next-line no-console
  console.log(`==================================================\n`);
}

start().catch((error: unknown) => {
  // eslint-disable-next-line no-console
  console.error('Не вдалося запустити локальний сервер:', error);
  process.exit(1);
});
