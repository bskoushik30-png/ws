import http from 'node:http';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { initSocketServer } from './sockets/socketServer.js';
import { startScheduledWorker } from './queues/messageQueue.js';
import { destroyAllProviders, restoreSavedSessions } from './providers/providerManager.js';

const app = createApp();
const server = http.createServer(app);
initSocketServer(server);
startScheduledWorker();

server.listen(env.PORT, () => {
  console.log(`[Hindustan Connect] Backend listening on http://localhost:${env.PORT}`);
  void restoreSavedSessions();
});

const shutdown = async () => {
  await destroyAllProviders();
  server.close(() => process.exit(0));
};
process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());

process.on('unhandledRejection', (reason) => {
  const msg = reason instanceof Error ? reason.message : String(reason);
  if (
    msg.includes('Execution context was destroyed') ||
    msg.includes('Target closed') ||
    msg.includes('Session closed') ||
    msg.includes('Navigating frame was detached') ||
    msg.includes('Attempted to use detached Frame') ||
    msg.includes('EBUSY: resource busy or locked') ||
    msg.includes('Protocol error')
  ) {
    console.warn('[WhatsAppWeb] Ignored transient Puppeteer frame error:', msg);
    return;
  }
  console.error('[Process] Unhandled rejection:', reason);
});
