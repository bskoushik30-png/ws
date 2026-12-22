import { Router } from 'express';
import { checkRedisHealth } from '../config/redis.js';
import { getSupabaseAdmin, isSupabaseConfigured } from '../config/supabase.js';

export const healthRouter = Router();

healthRouter.get('/', async (_req, res) => {
  const redisStatus = await checkRedisHealth();
  let dbStatus: 'connected' | 'unconfigured' | 'error' = 'unconfigured';

  if (isSupabaseConfigured()) {
    try {
      const supabase = getSupabaseAdmin();
      const { error } = await supabase.from('organizations').select('id').limit(1);
      dbStatus = error ? 'error' : 'connected';
    } catch {
      dbStatus = 'error';
    }
  }

  res.json({
    status: 'ok',
    service: 'hindustan-connect-backend',
    timestamp: new Date().toISOString(),
    dependencies: {
      database: dbStatus,
      redis: redisStatus,
    },
  });
});
