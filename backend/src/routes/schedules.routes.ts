import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { getSupabaseAdmin } from '../config/supabase.js';
import { AuthenticatedRequest, requireAuth } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import { AppError } from '../middleware/errorHandler.js';
import { getScheduledQueue } from '../queues/messageQueue.js';

export const schedulesRouter = Router();
schedulesRouter.use(requireAuth);

schedulesRouter.get('/', requirePermission('manage_contacts'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('scheduled_jobs')
      .select('*')
      .eq('organization_id', req.organizationId!)
      .order('run_at', { ascending: true })
      .limit(100);
    if (error) throw new AppError(500, error.message);
    res.json({ jobs: data ?? [] });
  } catch (err) {
    next(err);
  }
});

const createScheduleSchema = z.object({
  contactId: z.string().uuid(),
  body: z.string().min(1).max(4096),
  runAt: z.string().datetime(),
  timezone: z.string().default('Asia/Kolkata'),
});

schedulesRouter.post('/', requirePermission('reply_customers'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const orgId = req.organizationId!;
    const input = createScheduleSchema.parse(req.body);
    const delayMs = Math.max(0, new Date(input.runAt).getTime() - Date.now());
    const idempotencyKey = crypto.randomUUID();
    const supabase = getSupabaseAdmin();

    const { data: jobRow, error } = await supabase
      .from('scheduled_jobs')
      .insert({
        organization_id: orgId,
        job_type: 'message',
        payload: { contactId: input.contactId, body: input.body },
        run_at: input.runAt,
        timezone: input.timezone,
        status: 'scheduled',
        idempotency_key: idempotencyKey,
        created_by: req.user!.id,
      })
      .select()
      .single();

    if (error || !jobRow) throw new AppError(500, error?.message ?? 'Failed to schedule job');

    try {
      const queue = getScheduledQueue();
      const bullJob = await queue.add(
        'send-scheduled-message',
        { scheduledJobId: jobRow.id, organizationId: orgId, contactId: input.contactId, body: input.body, idempotencyKey },
        { delay: delayMs, jobId: jobRow.id }
      );
      await supabase.from('scheduled_jobs').update({ bull_job_id: bullJob.id }).eq('id', jobRow.id);
    } catch {
      // Redis may be offline in local preview
    }

    res.status(201).json({ job: jobRow });
  } catch (err) {
    next(err);
  }
});

schedulesRouter.post('/:id/cancel', requirePermission('reply_customers'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const { data: jobRow } = await supabase
      .from('scheduled_jobs')
      .update({ status: 'cancelled' })
      .eq('organization_id', req.organizationId!)
      .eq('id', req.params.id)
      .select()
      .single();
    if (!jobRow) throw new AppError(404, 'Scheduled job not found');

    try {
      const queue = getScheduledQueue();
      const bullJob = await queue.getJob(jobRow.id);
      if (bullJob) await bullJob.remove();
    } catch {
      // ignore
    }
    res.json({ job: jobRow });
  } catch (err) {
    next(err);
  }
});
