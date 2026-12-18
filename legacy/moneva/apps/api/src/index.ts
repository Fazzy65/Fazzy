import { assertRuntimeConfig, config } from './config.js';
import { openDatabase } from './db.js';
import { createApp } from './app.js';

async function main(): Promise<void> {
  assertRuntimeConfig();

  const db = await openDatabase();
  const app = await createApp({ db, logger: true });

  const shutdown = async (signal: string): Promise<void> => {
    app.log.info({ signal }, 'shutting down');
    await app.close();
    await db.close();
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  await app.listen({ port: config.port, host: config.host });
  app.log.info(
    { phase: config.phase, authMode: config.authMode, storage: db.kind },
    `${config.appName} listening on ${config.host}:${config.port}`,
  );
}

main().catch((error) => {
  console.error('Failed to start MONEVA AI:', error);
  process.exit(1);
});
