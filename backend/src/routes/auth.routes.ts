import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { getSupabaseAdmin } from '../config/supabase.js';
import { AuthenticatedRequest, requireAuth } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { ROLE_DEFAULT_PERMISSIONS } from '../middleware/rbac.js';
import { recordAuditLog } from '../services/audit.service.js';

export const authRouter = Router();

const DEMO_USERS: Record<string, { email: string; password: string; fullName: string }> = {
  admin: {
    email: 'demo.admin@hindustansawmill.in',
    password: 'DemoAdmin@123',
    fullName: 'Rajesh Sharma (Demo Admin)',
  },
  agent: {
    email: 'demo.agent@hindustansawmill.in',
    password: 'DemoAgent@123',
    fullName: 'Ananya Rao (Demo Agent)',
  },
};

authRouter.post('/demo-provision', async (req, res, next) => {
  try {
    if (env.NODE_ENV === 'production') {
      throw new AppError(403, 'Demo provisioning is disabled in production');
    }
    const { role } = z.object({ role: z.enum(['admin', 'agent']).default('admin') }).parse(req.body ?? {});
    const demo = DEMO_USERS[role];
    const supabase = getSupabaseAdmin();

    const { data: listData } = await supabase.auth.admin.listUsers({ perPage: 200 });
    const existing = listData?.users?.find((u) => u.email?.toLowerCase() === demo.email.toLowerCase());

    if (!existing) {
      const { error } = await supabase.auth.admin.createUser({
        email: demo.email,
        password: demo.password,
        email_confirm: true,
        user_metadata: { full_name: demo.fullName },
      });
      if (error) throw new AppError(500, error.message);
    }

    res.json({ email: demo.email, password: demo.password });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/me', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const user = req.user!;

    await supabase.from('users').upsert({
      id: user.id,
      email: user.email,
      full_name: user.fullName ?? user.email.split('@')[0],
    });

    const { data: memberships, error } = await supabase
      .from('organization_members')
      .select(`
        id,
        status,
        organization_id,
        organizations (id, name, slug, industry, established_year, emergency_stop),
        roles (id, name, permissions(permission_key))
      `)
      .eq('user_id', user.id)
      .eq('status', 'active');

    if (error) throw new AppError(500, error.message);

    res.json({
      user,
      organizations: memberships ?? [],
    });
  } catch (err) {
    next(err);
  }
});

const bootstrapSchema = z.object({
  businessName: z.string().min(2).max(120).default('Hindustan Saw Mill'),
  address: z.string().max(240).default('Mysuru, Karnataka'),
  industry: z.string().max(120).default('Timber and wood products'),
  establishedYear: z.number().int().min(1800).max(2100).default(1971),
});

authRouter.post('/bootstrap', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const input = bootstrapSchema.parse(req.body ?? {});
    const supabase = getSupabaseAdmin();
    const user = req.user!;

    await supabase.from('users').upsert({
      id: user.id,
      email: user.email,
      full_name: user.fullName ?? user.email.split('@')[0],
    });

    const { data: existing } = await supabase
      .from('organization_members')
      .select('organization_id')
      .eq('user_id', user.id)
      .limit(1);

    if (existing && existing.length > 0) {
      res.status(200).json({ organizationId: existing[0].organization_id, created: false });
      return;
    }

    const slug = `${input.businessName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')}-${Date.now().toString(36)}`;

    const { data: org, error: orgErr } = await supabase
      .from('organizations')
      .insert({
        name: input.businessName,
        slug,
        industry: input.industry,
        established_year: input.establishedYear,
      })
      .select()
      .single();

    if (orgErr || !org) throw new AppError(500, orgErr?.message ?? 'Failed to create organization');

    let superAdminRoleId = '';
    for (const [roleName, perms] of Object.entries(ROLE_DEFAULT_PERMISSIONS)) {
      const { data: role, error: roleErr } = await supabase
        .from('roles')
        .insert({ organization_id: org.id, name: roleName, is_system: true })
        .select()
        .single();
      if (roleErr || !role) throw new AppError(500, roleErr?.message ?? 'Failed to create role');

      if (roleName === 'Super Admin') superAdminRoleId = role.id;

      await supabase.from('permissions').insert(
        perms.map((p) => ({ role_id: role.id, permission_key: p }))
      );
    }

    await supabase.from('organization_members').insert({
      organization_id: org.id,
      user_id: user.id,
      role_id: superAdminRoleId,
      status: 'active',
    });

    await supabase.from('organization_settings').insert({
      organization_id: org.id,
      business_name: input.businessName,
      address: input.address,
    });

    await supabase.from('whatsapp_connections').insert({
      organization_id: org.id,
      provider_type: 'simulated',
      status: 'disconnected',
    });

    await recordAuditLog({
      organizationId: org.id,
      actorUserId: user.id,
      action: 'organization.bootstrapped',
      resourceType: 'organization',
      resourceId: org.id,
      metadata: { businessName: input.businessName },
      ipAddress: req.ip,
    });

    res.status(201).json({ organizationId: org.id, created: true });
  } catch (err) {
    next(err);
  }
});
