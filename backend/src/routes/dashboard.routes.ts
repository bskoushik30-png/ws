import { Router } from 'express';
import { getSupabaseAdmin } from '../config/supabase.js';
import { AuthenticatedRequest, requireAuth } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';

export const dashboardRouter = Router();

dashboardRouter.use(requireAuth, requirePermission('reply_customers'));

dashboardRouter.get('/summary', async (req: AuthenticatedRequest, res, next) => {
  try {
    const orgId = req.organizationId!;
    const supabase = getSupabaseAdmin();

    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

    const [
      contactsRes,
      consentedRes,
      sentRes,
      deliveredRes,
      readRes,
      failedRes,
      pendingConvRes,
      scheduledRes,
      campaignsRes,
      newCustomersRes,
      waRes,
      recentActivityRes,
      upcomingTasksRes,
    ] = await Promise.all([
      supabase.from('contacts').select('id', { count: 'exact', head: true }).eq('organization_id', orgId),
      supabase
        .from('contact_consents')
        .select('id', { count: 'exact', head: true })
        .eq('organization_id', orgId)
        .eq('consented', true),
      supabase
        .from('messages')
        .select('id', { count: 'exact', head: true })
        .eq('organization_id', orgId)
        .eq('direction', 'outbound')
        .in('status', ['sent', 'delivered', 'read']),
      supabase
        .from('messages')
        .select('id', { count: 'exact', head: true })
        .eq('organization_id', orgId)
        .eq('direction', 'outbound')
        .in('status', ['delivered', 'read']),
      supabase
        .from('messages')
        .select('id', { count: 'exact', head: true })
        .eq('organization_id', orgId)
        .eq('direction', 'outbound')
        .eq('status', 'read'),
      supabase
        .from('messages')
        .select('id', { count: 'exact', head: true })
        .eq('organization_id', orgId)
        .eq('direction', 'outbound')
        .eq('status', 'failed'),
      supabase
        .from('conversations')
        .select('id', { count: 'exact', head: true })
        .eq('organization_id', orgId)
        .gt('unread_count', 0),
      supabase
        .from('scheduled_jobs')
        .select('id', { count: 'exact', head: true })
        .eq('organization_id', orgId)
        .eq('status', 'scheduled'),
      supabase
        .from('campaigns')
        .select('id', { count: 'exact', head: true })
        .eq('organization_id', orgId)
        .in('status', ['scheduled', 'running']),
      supabase
        .from('contacts')
        .select('id', { count: 'exact', head: true })
        .eq('organization_id', orgId)
        .gte('created_at', thirtyDaysAgo),
      supabase
        .from('whatsapp_connections')
        .select('status, provider_type, phone_number, account_name, last_connected_at')
        .eq('organization_id', orgId)
        .limit(1)
        .maybeSingle(),
      supabase
        .from('audit_logs')
        .select('id, action, resource_type, created_at, metadata')
        .eq('organization_id', orgId)
        .order('created_at', { ascending: false })
        .limit(8),
      supabase
        .from('scheduled_jobs')
        .select('id, job_type, run_at, status, payload')
        .eq('organization_id', orgId)
        .eq('status', 'scheduled')
        .order('run_at', { ascending: true })
        .limit(6),
    ]);

    res.json({
      kpis: {
        totalContacts: contactsRes.count ?? 0,
        consentedContacts: consentedRes.count ?? 0,
        messagesSent: sentRes.count ?? 0,
        messagesDelivered: deliveredRes.count ?? 0,
        messagesRead: readRes.count ?? 0,
        failedMessages: failedRes.count ?? 0,
        pendingReplies: pendingConvRes.count ?? 0,
        scheduledMessages: scheduledRes.count ?? 0,
        activeCampaigns: campaignsRes.count ?? 0,
        newCustomers: newCustomersRes.count ?? 0,
      },
      whatsapp: waRes.data ?? { status: 'disconnected', provider_type: 'simulated' },
      recentActivity: recentActivityRes.data ?? [],
      upcomingTasks: upcomingTasksRes.data ?? [],
    });
  } catch (err) {
    next(err);
  }
});

dashboardRouter.get('/charts', async (req: AuthenticatedRequest, res, next) => {
  try {
    const orgId = req.organizationId!;
    const days = Math.min(Number(req.query.days ?? 14), 90);
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
    const supabase = getSupabaseAdmin();

    const [messagesRes, contactsRes, campaignsRes] = await Promise.all([
      supabase
        .from('messages')
        .select('direction, status, created_at')
        .eq('organization_id', orgId)
        .gte('created_at', since),
      supabase
        .from('contacts')
        .select('created_at')
        .eq('organization_id', orgId)
        .gte('created_at', since),
      supabase
        .from('campaigns')
        .select('name, sent_count, delivered_count, read_count, failed_count')
        .eq('organization_id', orgId)
        .order('created_at', { ascending: false })
        .limit(6),
    ]);

    const dayBuckets = new Map<
      string,
      { date: string; sent: number; inbound: number; delivered: number; newContacts: number }
    >();

    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(Date.now() - i * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      dayBuckets.set(d, { date: d, sent: 0, inbound: 0, delivered: 0, newContacts: 0 });
    }

    const statusCounts: Record<string, number> = {};
    for (const msg of messagesRes.data ?? []) {
      const day = msg.created_at.slice(0, 10);
      const bucket = dayBuckets.get(day);
      if (bucket) {
        if (msg.direction === 'outbound') bucket.sent += 1;
        else bucket.inbound += 1;
        if (['delivered', 'read'].includes(msg.status)) bucket.delivered += 1;
      }
      statusCounts[msg.status] = (statusCounts[msg.status] ?? 0) + 1;
    }

    for (const c of contactsRes.data ?? []) {
      const day = c.created_at.slice(0, 10);
      const bucket = dayBuckets.get(day);
      if (bucket) bucket.newContacts += 1;
    }

    const timeSeries = Array.from(dayBuckets.values());
    const deliveryDistribution = Object.entries(statusCounts).map(([status, count]) => ({
      status,
      count,
    }));

    const totalOutbound = timeSeries.reduce((acc, d) => acc + d.sent, 0);
    const totalInbound = timeSeries.reduce((acc, d) => acc + d.inbound, 0);
    const responseRate = totalOutbound > 0 ? Math.round((totalInbound / totalOutbound) * 100) : 0;

    res.json({
      timeSeries,
      deliveryDistribution,
      campaignPerformance: campaignsRes.data ?? [],
      responseRate,
    });
  } catch (err) {
    next(err);
  }
});
