import path from 'node:path';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { env, getUploadsDir } from './config/env.js';
import { apiRateLimiter, authRateLimiter } from './middleware/rateLimit.js';
import { errorHandler } from './middleware/errorHandler.js';
import { healthRouter } from './routes/health.routes.js';
import { authRouter } from './routes/auth.routes.js';
import { dashboardRouter } from './routes/dashboard.routes.js';
import { contactsRouter } from './routes/contacts.routes.js';
import { importsRouter } from './routes/imports.routes.js';
import { templatesRouter } from './routes/templates.routes.js';
import { whatsappRouter } from './routes/whatsapp.routes.js';
import { conversationsRouter } from './routes/conversations.routes.js';
import { googleSheetsRouter } from './routes/googleSheets.routes.js';
import { schedulesRouter } from './routes/schedules.routes.js';
import { campaignsRouter } from './routes/campaigns.routes.js';
import { automationsRouter } from './routes/automations.routes.js';
import { aiRouter } from './routes/ai.routes.js';
import { teamRouter, notificationsRouter } from './routes/team.routes.js';
import { settingsRouter } from './routes/settings.routes.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(
    cors({
      origin: env.FRONTEND_URL.split(',').map((u) => u.trim()),
      credentials: true,
      maxAge: 86_400,
    })
  );
  app.use('/uploads', express.static(getUploadsDir()));
  app.use(express.json({ limit: '10mb' }));
  app.use(apiRateLimiter);

  app.use('/api/v1/health', healthRouter);
  app.use('/api/v1/auth', authRateLimiter, authRouter);
  app.use('/api/v1/dashboard', dashboardRouter);
  app.use('/api/v1/contacts', contactsRouter);
  app.use('/api/v1/imports', importsRouter);
  app.use('/api/v1/templates', templatesRouter);
  app.use('/api/v1/whatsapp', whatsappRouter);
  app.use('/api/v1/conversations', conversationsRouter);
  app.use('/api/v1/integrations/google', googleSheetsRouter);
  app.use('/api/v1/schedules', schedulesRouter);
  app.use('/api/v1/campaigns', campaignsRouter);
  app.use('/api/v1/automations', automationsRouter);
  app.use('/api/v1/ai', aiRouter);
  app.use('/api/v1/team', teamRouter);
  app.use('/api/v1/notifications', notificationsRouter);
  app.use('/api/v1/settings', settingsRouter);

  app.use((_req, res) => {
    res.status(404).json({ error: 'Endpoint not found' });
  });

  app.use(errorHandler);
  return app;
}
