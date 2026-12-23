import { Router } from 'express';
import { z } from 'zod';
import { getSupabaseAdmin } from '../config/supabase.js';
import { AuthenticatedRequest, requireAuth } from '../middleware/auth.js';
import { invalidateRbacCache, requirePermission } from '../middleware/rbac.js';
import { AppError } from '../middleware/errorHandler.js';
import { recordAuditLog } from '../services/audit.service.js';
import { syncConversionsToTallyCrm } from '../services/crmSync.service.js';

export const teamRouter = Router();
teamRouter.use(requireAuth);

teamRouter.get('/members', requirePermission('manage_team'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const orgId = req.organizationId!;
    const supabase = getSupabaseAdmin();
    const [membersRes, rolesRes] = await Promise.all([
      supabase.from('organization_members').select('id, status, created_at, users(id, email, full_name), roles(id, name)').eq('organization_id', orgId),
      supabase.from('roles').select('id, name').eq('organization_id', orgId),
    ]);
    if (membersRes.error) throw new AppError(500, membersRes.error.message);
    res.json({ members: membersRes.data ?? [], roles: rolesRes.data ?? [] });
  } catch (err) {
    next(err);
  }
});

teamRouter.patch('/members/:id/role', requirePermission('manage_team'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const { roleId } = z.object({ roleId: z.string().uuid() }).parse(req.body);
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('organization_members')
      .update({ role_id: roleId })
      .eq('organization_id', req.organizationId!)
      .eq('id', req.params.id)
      .select()
      .single();

    if (error || !data) throw new AppError(404, 'Member not found');

    invalidateRbacCache(data.user_id, req.organizationId!);

    await recordAuditLog({
      organizationId: req.organizationId!,
      actorUserId: req.user!.id,
      action: 'team.role_updated',
      resourceType: 'organization_member',
      resourceId: String(req.params.id),
      metadata: { roleId },
    });

    res.json({ member: data });
  } catch (err) {
    next(err);
  }
});

teamRouter.get('/audit-logs', requirePermission('manage_team'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('audit_logs')
      .select('*, users(email, full_name)')
      .eq('organization_id', req.organizationId!)
      .order('created_at', { ascending: false })
      .limit(100);
    if (error) throw new AppError(500, error.message);
    res.json({ logs: data ?? [] });
  } catch (err) {
    next(err);
  }
});

teamRouter.post('/employees', requirePermission('manage_team'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const orgId = req.organizationId!;
    const input = z
      .object({
        email: z.string().email(),
        password: z.string().min(6).max(128),
        fullName: z.string().min(2).max(120),
        roleId: z.string().uuid().optional(),
      })
      .parse(req.body);

    const supabase = getSupabaseAdmin();
    const email = input.email.toLowerCase().trim();

    // Find or create user in Supabase Auth
    const { data: listData } = await supabase.auth.admin.listUsers({ perPage: 200 });
    let authUser = listData?.users?.find((u) => u.email?.toLowerCase() === email);

    if (!authUser) {
      const { data: created, error: createErr } = await supabase.auth.admin.createUser({
        email,
        password: input.password,
        email_confirm: true,
        user_metadata: { full_name: input.fullName },
      });
      if (createErr || !created.user) {
        throw new AppError(400, createErr?.message ?? 'Failed to create employee account');
      }
      authUser = created.user;
    }

    await supabase.from('users').upsert({
      id: authUser.id,
      email,
      full_name: input.fullName,
    });

    let roleId = input.roleId;
    if (!roleId) {
      const { data: agentRole } = await supabase
        .from('roles')
        .select('id')
        .eq('organization_id', orgId)
        .eq('name', 'Support Agent')
        .single();
      roleId = agentRole?.id;
    }
    if (!roleId) throw new AppError(400, 'Target role not found');

    const { data: member, error: memErr } = await supabase
      .from('organization_members')
      .upsert(
        {
          organization_id: orgId,
          user_id: authUser.id,
          role_id: roleId,
          status: 'active',
        },
        { onConflict: 'organization_id,user_id' }
      )
      .select('id, status, users(id, email, full_name), roles(id, name)')
      .single();

    if (memErr) throw new AppError(500, memErr.message);

    await recordAuditLog({
      organizationId: orgId,
      actorUserId: req.user!.id,
      action: 'team.employee_created',
      resourceType: 'organization_member',
      resourceId: member?.id,
      metadata: { email, fullName: input.fullName },
    });

    res.status(201).json({ member });
  } catch (err) {
    next(err);
  }
});

teamRouter.get('/performance', requirePermission('manage_team'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const orgId = req.organizationId!;
    const supabase = getSupabaseAdmin();

    const [membersRes, contactsRes, waRes] = await Promise.all([
      supabase
        .from('organization_members')
        .select('id, user_id, users(id, email, full_name), roles(id, name)')
        .eq('organization_id', orgId)
        .eq('status', 'active'),
      supabase
        .from('contacts')
        .select('id, assigned_to, lead_status')
        .eq('organization_id', orgId),
      supabase
        .from('whatsapp_connections')
        .select('user_id, status, phone_number, account_name')
        .eq('organization_id', orgId),
    ]);

    const contacts = contactsRes.data ?? [];
    const unassignedCount = contacts.filter((c) => !c.assigned_to).length;
    const waMap = new Map((waRes.data ?? []).map((w) => [w.user_id, w]));

    const employees = (membersRes.data ?? []).map((m) => {
      const user = m.users as unknown as { id: string; email: string; full_name?: string } | null;
      const role = m.roles as unknown as { id: string; name: string } | null;
      const uid = m.user_id;
      const mine = contacts.filter((c) => c.assigned_to === uid);
      const totalAssigned = mine.length;
      const newCount = mine.filter((c) => c.lead_status === 'new').length;
      const contactedCount = mine.filter((c) => c.lead_status === 'contacted').length;
      const interestedCount = mine.filter((c) => c.lead_status === 'interested').length;
      const convertedCount = mine.filter((c) => c.lead_status === 'converted').length;
      const lostCount = mine.filter((c) => c.lead_status === 'lost').length;
      const conversionRate = totalAssigned > 0 ? Math.round((convertedCount / totalAssigned) * 100) : 0;
      const wa = waMap.get(uid);

      return {
        memberId: m.id,
        userId: uid,
        fullName: user?.full_name || user?.email || 'Employee',
        email: user?.email || '',
        roleName: role?.name || 'Support Agent',
        whatsappStatus: wa?.status || 'disconnected',
        whatsappPhone: wa?.phone_number || null,
        totalAssigned,
        newCount,
        contactedCount,
        interestedCount,
        convertedCount,
        lostCount,
        conversionRate,
      };
    });

    res.json({
      employees,
      unassignedCount,
      totalContacts: contacts.length,
    });
  } catch (err) {
    next(err);
  }
});

teamRouter.post('/sync-crm', requirePermission('manage_team'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const result = await syncConversionsToTallyCrm(req.organizationId!);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

export const notificationsRouter = Router();
notificationsRouter.use(requireAuth);

notificationsRouter.get('/', async (req: AuthenticatedRequest, res, next) => {
  try {
    if (!req.organizationId) {
      res.json({ notifications: [] });
      return;
    }
    const supabase = getSupabaseAdmin();
    const { data } = await supabase
      .from('notifications')
      .select('*')
      .eq('organization_id', req.organizationId)
      .order('created_at', { ascending: false })
      .limit(20);
    res.json({ notifications: data ?? [] });
  } catch (err) {
    next(err);
  }
});
