import { createApp } from './app.js';
import { config } from './config.js';
import { openDatabase } from './db.js';
import { recoverInterrupted } from './queue.js';
import { ensureStorage } from './storage.js';

async function main(): Promise<void> {
  ensureStorage();
  const db = await openDatabase(config.dbFile);
  await recoverInterrupted(db);

  const app = await createApp({ db, logger: true });

  let closing = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (closing) return;
    closing = true;
    app.log.info(`${signal} received, shutting down`);
    try {
      await app.close();
      await db.close();
    } catch (error) {
      app.log.error({ err: error }, 'Error during shutdown');
    }
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  await app.listen({ port: config.port, host: config.host });
  app.log.info(`FAZZY CLIPS AI listening on http://${config.host}:${config.port}`);
  app.log.info(
    config.openaiApiKey
      ? `AI provider configured (transcription: ${config.transcribeModel}, analysis: ${config.chatModel}).`
      : 'AI provider not configured (OPENAI_API_KEY missing). Local audio-energy analysis and captioning will be used; set OPENAI_API_KEY to enable transcription and AI highlight detection.',
  );
}

main().catch((error) => {
  console.error('Failed to start FAZZY CLIPS AI:', error);
  process.exit(1);
});
