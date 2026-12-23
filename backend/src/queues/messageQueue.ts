import { Queue, Worker, Job } from 'bullmq';
import { getRedisConnection } from '../config/redis.js';
import { getSupabaseAdmin, isSupabaseConfigured } from '../config/supabase.js';
import { sendOutboundMessage } from '../services/messaging.service.js';
import { getProviderStatusSync } from '../providers/providerManager.js';
import { dispatchCampaignRecipients } from '../routes/campaigns.routes.js';
import { env } from '../config/env.js';

export const SCHEDULED_QUEUE_NAME = 'hindustan-connect-scheduled';

let scheduledQueue: Queue | null = null;
let scheduledWorker: Worker | null = null;
let dbPollerInterval: ReturnType<typeof setInterval> | null = null;
let isPollingDb = false;

export function isWithinBusinessHours(
  date: Date,
  businessHours: { start: string; end: string; days: number[] } = {
    start: '09:00',
    end: '19:00',
    days: [1, 2, 3, 4, 5, 6],
  },
  timeZone = 'Asia/Kolkata'
): boolean {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const weekdayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  const wd = parts.find((p) => p.type === 'weekday')?.value ?? 'Mon';
  const dayNum = weekdayMap[wd] ?? 1;
  if (!businessHours.days.includes(dayNum)) return false;

  const hh = parts.find((p) => p.type === 'hour')?.value ?? '09';
  const mm = parts.find((p) => p.type === 'minute')?.value ?? '00';
  const currentHHMM = `${hh}:${mm}`;

  return currentHHMM >= businessHours.start && currentHHMM <= businessHours.end;
}

export function getScheduledQueue(): Queue {
  if (!scheduledQueue) {
    scheduledQueue = new Queue(SCHEDULED_QUEUE_NAME, {
      connection: getRedisConnection(),
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 5000 },
        removeOnComplete: 500,
        removeOnFail: 1000,
      },
    });
  }
  return scheduledQueue;
}

export async function processDueScheduledJobs(): Promise<void> {
  if (isPollingDb || !isSupabaseConfigured()) return;
  isPollingDb = true;
  try {
    const supabase = getSupabaseAdmin();
    const nowIso = new Date().toISOString();

    // 1. Dispatch any due scheduled campaigns (survives server restarts & waits for WhatsApp connection)
    const { data: dueCampaigns } = await supabase
      .from('campaigns')
      .select('id, organization_id, template_id, approved_by, created_by')
      .eq('status', 'scheduled')
      .lte('scheduled_at', nowIso)
      .order('scheduled_at', { ascending: true })
      .limit(10);

    for (const camp of dueCampaigns ?? []) {
      const providerStatus = getProviderStatusSync(camp.organization_id);
      if (providerStatus.state !== 'connected') {
        continue;
      }
      const { data: claimedCamp } = await supabase
        .from('campaigns')
        .update({ status: 'running' })
        .eq('id', camp.id)
        .eq('status', 'scheduled')
        .select('id')
        .maybeSingle();
      if (!claimedCamp) continue;

      await dispatchCampaignRecipients(
        camp.organization_id,
        camp.id,
        camp.template_id,
        camp.approved_by ?? camp.created_by ?? undefined
      ).catch((err) => console.error('[Campaign] Scheduled dispatch error:', err));
    }

    // 2. Dispatch any due individual scheduled_jobs
    const { data: dueJobs, error } = await supabase
      .from('scheduled_jobs')
      .select('*')
      .in('status', ['scheduled', 'paused'])
      .lte('run_at', nowIso)
      .order('run_at', { ascending: true })
      .limit(20);

    if (error || !dueJobs?.length) return;

    for (const jobRow of dueJobs) {
      const providerStatus = getProviderStatusSync(jobRow.organization_id);
      if (providerStatus.state !== 'connected') {
        if (jobRow.status !== 'paused') {
          await supabase
            .from('scheduled_jobs')
            .update({
              status: 'paused',
              last_error: `Paused: WhatsApp is ${providerStatus.state} (will auto-send once reconnected)`,
            })
            .eq('id', jobRow.id);
        }
        continue;
      }

      const { data: claimed } = await supabase
        .from('scheduled_jobs')
        .update({
          status: 'running',
          attempts: (jobRow.attempts ?? 0) + 1,
        })
        .eq('id', jobRow.id)
        .in('status', ['scheduled', 'paused'])
        .select('*')
        .maybeSingle();

      if (!claimed) continue;

      try {
        const payload = (claimed.payload ?? {}) as { contactId?: string; body?: string };
        if (!payload.contactId || !payload.body) {
          throw new Error('Scheduled job missing contactId or message body');
        }
        await sendOutboundMessage({
          organizationId: claimed.organization_id,
          contactId: payload.contactId,
          body: payload.body,
          idempotencyKey: claimed.idempotency_key ?? undefined,
        });
        await supabase
          .from('scheduled_jobs')
          .update({ status: 'completed', last_error: null })
          .eq('id', claimed.id);
      } catch (err) {
        await supabase
          .from('scheduled_jobs')
          .update({
            status: 'failed',
            last_error: err instanceof Error ? err.message : 'Scheduled send failed',
          })
          .eq('id', claimed.id);
      }
    }
  } catch {
    // Ignore transient polling errors
  } finally {
    isPollingDb = false;
  }
}

export function startScheduledWorker() {
  if (env.NODE_ENV === 'test') return;

  if (!dbPollerInterval) {
    dbPollerInterval = setInterval(() => {
      void processDueScheduledJobs();
    }, 15_000);
    setTimeout(() => {
      void processDueScheduledJobs();
    }, 5_000);
  }

  const isLocalRedis = env.REDIS_URL.includes('localhost') || env.REDIS_URL.includes('127.0.0.1');
  if (scheduledWorker || (env.NODE_ENV === 'production' && isLocalRedis)) return;
  try {
    scheduledWorker = new Worker(
    SCHEDULED_QUEUE_NAME,
    async (job: Job) => {
      if (!isSupabaseConfigured()) return;
      const supabase = getSupabaseAdmin();
      const { scheduledJobId, organizationId, contactId, body, idempotencyKey } = job.data as {
        scheduledJobId: string;
        organizationId: string;
        contactId: string;
        body: string;
        idempotencyKey?: string;
      };

      const providerStatus = getProviderStatusSync(organizationId);
      if (providerStatus.state !== 'connected') {
        await supabase
          .from('scheduled_jobs')
          .update({
            status: 'paused',
            last_error: `Paused: WhatsApp is ${providerStatus.state}`,
          })
          .eq('id', scheduledJobId);
        return;
      }

      await supabase
        .from('scheduled_jobs')
        .update({ status: 'running', attempts: job.attemptsMade + 1 })
        .eq('id', scheduledJobId);

      await sendOutboundMessage({
        organizationId,
        contactId,
        body,
        idempotencyKey,
      });

      await supabase
        .from('scheduled_jobs')
        .update({ status: 'completed' })
        .eq('id', scheduledJobId);
    },
    { connection: getRedisConnection() }
  );

  scheduledWorker.on('failed', async (job, err) => {
    if (!job || !isSupabaseConfigured()) return;
    const supabase = getSupabaseAdmin();
    const { scheduledJobId } = job.data as { scheduledJobId?: string };
    if (scheduledJobId) {
      await supabase
        .from('scheduled_jobs')
        .update({
          status: job.attemptsMade >= (job.opts.attempts ?? 3) ? 'failed' : 'scheduled',
          last_error: err.message,
        })
        .eq('id', scheduledJobId);
    }
  });
  } catch {
    // Redis offline — DB poller handles scheduled jobs
  }
}
