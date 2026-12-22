import { NextFunction, Response } from 'express';
import { getSupabaseAdmin } from '../config/supabase.js';
import { AuthenticatedRequest } from './auth.js';
import { AppError } from './errorHandler.js';

export const ALL_PERMISSIONS = [
  'connect_whatsapp',
  'manage_contacts',
  'import_spreadsheets',
  'create_campaigns',
  'approve_campaigns',
  'manage_templates',
  'reply_customers',
  'view_analytics',
  'manage_team',
  'manage_settings',
] as const;

export type PermissionKey = (typeof ALL_PERMISSIONS)[number];

export const ROLE_DEFAULT_PERMISSIONS: Record<string, PermissionKey[]> = {
  'Super Admin': [...ALL_PERMISSIONS],
  Admin: [...ALL_PERMISSIONS],
  Manager: [
    'manage_contacts',
    'import_spreadsheets',
    'create_campaigns',
    'approve_campaigns',
    'manage_templates',
    'reply_customers',
    'view_analytics',
  ],
  'Support Agent': ['manage_contacts', 'manage_templates', 'reply_customers'],
  Viewer: ['view_analytics'],
};

export function requirePermission(permission: PermissionKey) {
  return async (
    req: AuthenticatedRequest,
    _res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      if (!req.user) throw new AppError(401, 'Authentication required');

      const supabase = getSupabaseAdmin();
      if (!req.organizationId) {
        const { data: firstMembership } = await supabase
          .from('organization_members')
          .select('organization_id')
          .eq('user_id', req.user.id)
          .eq('status', 'active')
          .limit(1)
          .maybeSingle();

        if (!firstMembership?.organization_id) {
          throw new AppError(400, 'X-Organization-Id header is required');
        }
        req.organizationId = firstMembership.organization_id;
      }

      const { data: member, error } = await supabase
        .from('organization_members')
        .select('status, role_id, roles(name, permissions(permission_key))')
        .eq('organization_id', req.organizationId)
        .eq('user_id', req.user.id)
        .eq('status', 'active')
        .single();

      if (error || !member) {
        throw new AppError(403, 'You do not have active access to this organization');
      }

      const roleData = member.roles as unknown as {
        name: string;
        permissions: Array<{ permission_key: string }>;
      } | null;

      const permKeys = roleData?.permissions?.map((p) => p.permission_key) ?? [];
      req.roleName = roleData?.name;
      req.permissions = permKeys;

      if (roleData?.name !== 'Super Admin' && !permKeys.includes(permission)) {
        throw new AppError(403, `Missing required permission: ${permission}`);
      }

      next();
    } catch (err) {
      next(err);
    }
  };
}
