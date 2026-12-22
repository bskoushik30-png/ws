import { Router } from 'express';
import { z } from 'zod';
import { getSupabaseAdmin } from '../config/supabase.js';
import { checkRedisHealth } from '../config/redis.js';
import { AuthenticatedRequest, requireAuth } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import { AppError } from '../middleware/errorHandler.js';
import { getProviderStatusSync } from '../providers/providerManager.js';
import { recordAuditLog } from '../services/audit.service.js';

export const settingsRouter = Router();
settingsRouter.use(requireAuth);

settingsRouter.get('/', requirePermission('manage_settings'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const orgId = req.organizationId!;
    const supabase = getSupabaseAdmin();
    const [orgRes, settingsRes] = await Promise.all([
      supabase.from('organizations').select('*').eq('id', orgId).single(),
      supabase.from('organization_settings').select('*').eq('organization_id', orgId).single(),
    ]);
    res.json({ organization: orgRes.data, settings: settingsRes.data });
  } catch (err) {
    next(err);
  }
});

settingsRouter.patch('/', requirePermission('manage_settings'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const orgId = req.organizationId!;
    const input = z
      .object({
        business_name: z.string().min(2).max(120).optional(),
        logo_url: z.string().url().optional().or(z.literal('')).nullable(),
        primary_color: z.string().max(20).optional(),
        address: z.string().max(240).optional().nullable(),
        website: z.string().max(200).optional().nullable(),
        timezone: z.string().max(60).optional(),
        default_language: z.string().max(10).optional(),
        message_signature: z.string().max(200).optional().nullable(),
        data_retention_days: z.number().int().min(30).max(3650).optional(),
      })
      .parse(req.body);

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase.from('organization_settings').update(input).eq('organization_id', orgId).select().single();
    if (error) throw new AppError(500, error.message);

    await recordAuditLog({ organizationId: orgId, actorUserId: req.user!.id, action: 'settings.updated', resourceType: 'organization_settings' });
    res.json({ settings: data });
  } catch (err) {
    next(err);
  }
});

settingsRouter.post('/emergency-stop', requirePermission('manage_settings'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const orgId = req.organizationId!;
    const { emergencyStop } = z.object({ emergencyStop: z.boolean() }).parse(req.body);
    const supabase = getSupabaseAdmin();

    const { data, error } = await supabase.from('organizations').update({ emergency_stop: emergencyStop }).eq('id', orgId).select().single();
    if (error) throw new AppError(500, error.message);

    await recordAuditLog({
      organizationId: orgId,
      actorUserId: req.user!.id,
      action: emergencyStop ? 'security.emergency_stop_enabled' : 'security.emergency_stop_disabled',
      resourceType: 'organization',
      resourceId: orgId,
    });

    res.json({ emergencyStop: data.emergency_stop });
  } catch (err) {
    next(err);
  }
});

settingsRouter.get('/system-health', requirePermission('manage_settings'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const orgId = req.organizationId!;
    const supabase = getSupabaseAdmin();

    const [redisStatus, pendingRes, failedRes, syncRes] = await Promise.all([
      checkRedisHealth(),
      supabase.from('scheduled_jobs').select('id', { count: 'exact', head: true }).eq('organization_id', orgId).eq('status', 'scheduled'),
      supabase.from('scheduled_jobs').select('id', { count: 'exact', head: true }).eq('organization_id', orgId).eq('status', 'failed'),
      supabase.from('spreadsheet_sync_logs').select('created_at, status').eq('organization_id', orgId).order('created_at', { ascending: false }).limit(1).maybeSingle(),
    ]);

    const waStatus = getProviderStatusSync(orgId);

    res.json({
      backend: 'healthy',
      database: 'connected',
      redis: redisStatus,
      whatsapp: waStatus.state,
      queue: redisStatus === 'connected' ? 'ready' : 'offline',
      latestSync: syncRes.data ?? null,
      pendingJobs: pendingRes.count ?? 0,
      failedJobs: failedRes.count ?? 0,
    });
  } catch (err) {
    next(err);
  }
});
