import http from 'node:http';
import { Server as SocketIOServer } from 'socket.io';
import { env } from '../config/env.js';
import { getSupabaseAdmin, isSupabaseConfigured } from '../config/supabase.js';
import { getAuthenticatedUser } from '../middleware/auth.js';

let io: SocketIOServer | null = null;

export function initSocketServer(httpServer: http.Server): SocketIOServer {
  io = new SocketIOServer(httpServer, {
    cors: {
      origin: env.FRONTEND_URL.split(',').map((u) => u.trim()),
      credentials: true,
    },
    pingTimeout: 30_000,
    pingInterval: 25_000,
  });

  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token as string | undefined;
      const orgId = socket.handshake.auth?.organizationId as string | undefined;
      if (!token || !orgId || !isSupabaseConfigured()) {
        return next(new Error('Unauthorized socket connection'));
      }

      const user = await getAuthenticatedUser(token);
      if (!user) return next(new Error('Invalid token'));

      const supabase = getSupabaseAdmin();
      const { data: member } = await supabase
        .from('organization_members')
        .select('id')
        .eq('organization_id', orgId)
        .eq('user_id', user.id)
        .eq('status', 'active')
        .maybeSingle();

      if (!member) return next(new Error('Forbidden organization'));

      socket.data.userId = user.id;
      socket.data.organizationId = orgId;
      socket.join(`org:${orgId}`);
      next();
    } catch {
      next(new Error('Socket authentication error'));
    }
  });

  return io;
}

export function emitToOrganization(orgId: string, event: string, payload: unknown): void {
  if (!io) return;
  io.to(`org:${orgId}`).emit(event, payload);
}
