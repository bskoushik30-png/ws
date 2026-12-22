import { NextFunction, Request, Response } from 'express';
import { getSupabaseAdmin, isSupabaseConfigured } from '../config/supabase.js';
import { AppError } from './errorHandler.js';

export interface AuthenticatedRequest extends Request {
  user?: {
    id: string;
    email: string;
    fullName?: string;
  };
  organizationId?: string;
  roleName?: string;
  permissions?: string[];
}

export async function requireAuth(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
      throw new AppError(401, 'Missing or invalid Authorization header');
    }
    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      throw new AppError(401, 'Empty bearer token');
    }

    if (!isSupabaseConfigured()) {
      throw new AppError(503, 'Supabase authentication is not configured on this server');
    }

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data.user) {
      throw new AppError(401, 'Invalid or expired session token');
    }

    req.user = {
      id: data.user.id,
      email: data.user.email ?? '',
      fullName: (data.user.user_metadata?.full_name as string | undefined) ?? undefined,
    };

    const orgIdHeader = req.headers['x-organization-id'];
    if (typeof orgIdHeader === 'string' && orgIdHeader.trim()) {
      req.organizationId = orgIdHeader.trim();
    }

    next();
  } catch (err) {
    next(err);
  }
}
