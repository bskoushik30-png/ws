import { Router } from 'express';
import { z } from 'zod';
import { getSupabaseAdmin } from '../config/supabase.js';
import { AuthenticatedRequest, requireAuth } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import { AppError } from '../middleware/errorHandler.js';

export const automationsRouter = Router();
automationsRouter.use(requireAuth);

const workflowSchema = z.object({
  name: z.string().min(2).max(160),
  description: z.string().max(400).optional(),
  trigger_type: z.enum([
    'new_incoming_message',
    'new_spreadsheet_row',
    'customer_birthday',
    'payment_due_date',
    'order_status_changed',
    'scheduled_follow_up',
  ]),
  trigger_config: z.record(z.unknown()).default({}),
  conditions: z.array(z.record(z.unknown())).default([]),
  actions: z.array(z.record(z.unknown())).min(1),
  is_active: z.boolean().default(false),
});

automationsRouter.get('/', requirePermission('manage_templates'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase.from('automation_workflows').select('*').eq('organization_id', req.organizationId!).order('created_at', { ascending: false });
    if (error) throw new AppError(500, error.message);
    res.json({ workflows: data ?? [] });
  } catch (err) {
    next(err);
  }
});

automationsRouter.post('/', requirePermission('manage_templates'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const input = workflowSchema.parse(req.body);
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('automation_workflows')
      .insert({ organization_id: req.organizationId!, ...input, created_by: req.user!.id })
      .select()
      .single();
    if (error) throw new AppError(500, error.message);
    res.status(201).json({ workflow: data });
  } catch (err) {
    next(err);
  }
});

automationsRouter.patch('/:id', requirePermission('manage_templates'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const input = workflowSchema.partial().parse(req.body);
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('automation_workflows')
      .update(input)
      .eq('organization_id', req.organizationId!)
      .eq('id', req.params.id)
      .select()
      .single();
    if (error || !data) throw new AppError(404, 'Workflow not found');
    res.json({ workflow: data });
  } catch (err) {
    next(err);
  }
});

automationsRouter.delete('/:id', requirePermission('manage_templates'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    await supabase.from('automation_workflows').delete().eq('organization_id', req.organizationId!).eq('id', req.params.id);
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

automationsRouter.get('/:id/executions', requirePermission('manage_templates'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('workflow_executions')
      .select('*')
      .eq('organization_id', req.organizationId!)
      .eq('workflow_id', req.params.id)
      .order('created_at', { ascending: false })
      .limit(50);
    if (error) throw new AppError(500, error.message);
    res.json({ executions: data ?? [] });
  } catch (err) {
    next(err);
  }
});
