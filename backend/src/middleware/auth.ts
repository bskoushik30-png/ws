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

interface CachedAuthUser {
  user: { id: string; email: string; fullName?: string };
  expiresAt: number;
}

const AUTH_CACHE_TTL_MS = 60_000;
const AUTH_CACHE_MAX = 500;
const authUserCache = new Map<string, CachedAuthUser>();

export function invalidateAuthCache(token?: string): void {
  if (token) authUserCache.delete(token);
  else authUserCache.clear();
}

export async function getAuthenticatedUser(token: string) {
  const now = Date.now();
  const cached = authUserCache.get(token);
  if (cached && cached.expiresAt > now) {
    return cached.user;
  }

  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) {
    authUserCache.delete(token);
    return null;
  }

  const user = {
    id: data.user.id,
    email: data.user.email ?? '',
    fullName: (data.user.user_metadata?.full_name as string | undefined) ?? undefined,
  };

  if (authUserCache.size >= AUTH_CACHE_MAX) {
    const oldestKey = authUserCache.keys().next().value;
    if (oldestKey) authUserCache.delete(oldestKey);
  }
  authUserCache.set(token, { user, expiresAt: now + AUTH_CACHE_TTL_MS });
  return user;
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

    const user = await getAuthenticatedUser(token);
    if (!user) {
      throw new AppError(401, 'Invalid or expired session token');
    }

    req.user = user;

    const orgIdHeader = req.headers['x-organization-id'];
    if (typeof orgIdHeader === 'string' && orgIdHeader.trim()) {
      req.organizationId = orgIdHeader.trim();
    }

    next();
  } catch (err) {
    next(err);
  }
}
