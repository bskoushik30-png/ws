import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import * as XLSX from 'xlsx';
import { getSupabaseAdmin } from '../config/supabase.js';
import { AuthenticatedRequest, requireAuth } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import { AppError } from '../middleware/errorHandler.js';
import { evaluateEligibility } from '../services/consent.service.js';
import { renderTemplateBody } from '../services/template.service.js';
import { sendOutboundMessage } from '../services/messaging.service.js';
import { recordAuditLog } from '../services/audit.service.js';

export const campaignsRouter = Router();
campaignsRouter.use(requireAuth);

campaignsRouter.get('/', requirePermission('create_campaigns'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('campaigns')
      .select('*, message_templates(name)')
      .eq('organization_id', req.organizationId!)
      .order('created_at', { ascending: false })
      .limit(50);
    if (error) throw new AppError(500, error.message);
    res.json({ campaigns: data ?? [] });
  } catch (err) {
    next(err);
  }
});

const createCampaignSchema = z.object({
  name: z.string().trim().min(1, 'Campaign name is required').max(160),
  purpose: z.string().max(400).optional(),
  templateId: z.string().uuid('Please select a message template'),
  contactIds: z.array(z.string().uuid()).min(1, 'Select at least 1 contact'),
  scheduledAt: z.string().datetime().optional().nullable(),
});

function chunkArray<T>(arr: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < arr.length; i += size) {
    chunks.push(arr.slice(i, i + size));
  }
  return chunks;
}

campaignsRouter.post('/', requirePermission('create_campaigns'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const orgId = req.organizationId!;
    const input = createCampaignSchema.parse(req.body);
    const supabase = getSupabaseAdmin();

    const [{ data: template }, { data: settings }] = await Promise.all([
      supabase.from('message_templates').select('*').eq('organization_id', orgId).eq('id', input.templateId).single(),
      supabase.from('organization_settings').select('business_name').eq('organization_id', orgId).maybeSingle(),
    ]);

    if (!template) throw new AppError(404, 'Template not found');

    // Batch fetch contacts, consents, and opt-outs in chunks of 150 IDs (safe for PostgREST URL limits & 3,000+ contacts)
    const idChunks = chunkArray(Array.from(new Set(input.contactIds)), 150);
    const contacts: Array<Record<string, any>> = [];
    const consentMap = new Map<string, boolean>();
    const optOutSet = new Set<string>();

    for (const chunk of idChunks) {
      const [cRes, consRes, optRes] = await Promise.all([
        supabase.from('contacts').select('*').eq('organization_id', orgId).in('id', chunk),
        supabase.from('contact_consents').select('contact_id, consented').eq('organization_id', orgId).in('contact_id', chunk),
        supabase.from('contact_opt_outs').select('contact_id').eq('organization_id', orgId).in('contact_id', chunk),
      ]);
      if (cRes.data) contacts.push(...cRes.data);
      for (const row of consRes.data ?? []) consentMap.set(row.contact_id, Boolean(row.consented));
      for (const row of optRes.data ?? []) optOutSet.add(row.contact_id);
    }

    const businessName = settings?.business_name || 'Hindustan Saw Mill';
    const recipientRows: Array<{
      organization_id: string;
      contact_id: string;
      rendered_body: string;
      status: string;
      exclusion_reason?: string;
    }> = [];
    let excludedCount = 0;

    for (const c of contacts) {
      const eligibility = evaluateEligibility(consentMap.get(c.id), optOutSet.has(c.id));
      const rendered = renderTemplateBody(template.body, {
        customer_name: c.customer_name,
        company_name: c.company_name,
        product: c.product,
        order_number: c.order_number,
        amount: c.outstanding_amount ? `₹${c.outstanding_amount}` : '',
        due_date: c.due_date,
        business_name: businessName,
        city: c.city,
      });

      if (!eligibility.eligible) {
        excludedCount += 1;
        recipientRows.push({ organization_id: orgId, contact_id: c.id, rendered_body: rendered.rendered, status: 'excluded', exclusion_reason: eligibility.reason });
      } else if (!rendered.valid) {
        excludedCount += 1;
        recipientRows.push({ organization_id: orgId, contact_id: c.id, rendered_body: rendered.rendered, status: 'excluded', exclusion_reason: `Missing variables: ${rendered.missingVariables.join(', ')}` });
      } else {
        recipientRows.push({ organization_id: orgId, contact_id: c.id, rendered_body: rendered.rendered, status: 'pending' });
      }
    }

    const { data: campaign, error } = await supabase
      .from('campaigns')
      .insert({
        organization_id: orgId,
        name: input.name,
        purpose: input.purpose ?? null,
        template_id: input.templateId,
        status: 'draft',
        scheduled_at: input.scheduledAt ?? null,
        total_recipients: recipientRows.length - excludedCount,
        excluded_count: excludedCount,
        created_by: req.user!.id,
      })
      .select()
      .single();

    if (error || !campaign) throw new AppError(500, error?.message ?? 'Failed to create campaign');

    for (const batch of chunkArray(recipientRows, 500)) {
      await supabase
        .from('campaign_recipients')
        .insert(batch.map((r) => ({ ...r, campaign_id: campaign.id })));
    }
    res.status(201).json({ campaign, recipients: recipientRows.slice(0, 50) });
  } catch (err) {
    next(err);
  }
});

campaignsRouter.get('/:id', requirePermission('create_campaigns'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const orgId = req.organizationId!;
    const supabase = getSupabaseAdmin();
    const [campRes, recRes] = await Promise.all([
      supabase.from('campaigns').select('*, message_templates(*)').eq('organization_id', orgId).eq('id', req.params.id).single(),
      supabase.from('campaign_recipients').select('*, contacts(customer_name, phone_number)').eq('organization_id', orgId).eq('campaign_id', req.params.id),
    ]);
    if (campRes.error || !campRes.data) throw new AppError(404, 'Campaign not found');
    res.json({ campaign: campRes.data, recipients: recRes.data ?? [] });
  } catch (err) {
    next(err);
  }
});

export async function dispatchCampaignRecipients(
  orgId: string,
  campaignId: string,
  templateId: string,
  userId?: string
) {
  const supabase = getSupabaseAdmin();
  const [{ data: recipients }, { data: template }] = await Promise.all([
    supabase
      .from('campaign_recipients')
      .select('*')
      .eq('campaign_id', campaignId)
      .eq('status', 'pending'),
    supabase
      .from('message_templates')
      .select('attachments')
      .eq('id', templateId)
      .maybeSingle(),
  ]);

  const firstAttachment = (
    template?.attachments as Array<{ type?: string; name?: string; url?: string }> | undefined
  )?.[0];

  let sentCount = 0;
  let failedCount = 0;
  let finalStatus: 'completed' | 'paused' | 'cancelled' = 'completed';
  const list = recipients ?? [];
  console.log(`[Campaign] Dispatching ${list.length} recipient(s) for campaign=${campaignId}`);

  try {
    for (let i = 0; i < list.length; i++) {
      // Every 5 sends, check for pause/cancel and persist live progress
      if (i > 0 && i % 5 === 0) {
        const { data: cur } = await supabase
          .from('campaigns')
          .select('status')
          .eq('id', campaignId)
          .maybeSingle();
        if (cur?.status === 'paused' || cur?.status === 'cancelled') {
          finalStatus = cur.status;
          console.log(`[Campaign] Stopping campaign=${campaignId} early: status=${cur.status}`);
          break;
        }
        await supabase
          .from('campaigns')
          .update({ sent_count: sentCount, failed_count: failedCount })
          .eq('id', campaignId);
      }

      const r = list[i];
      try {
        const idempotencyKey = crypto.createHash('sha256').update(`campaign:${campaignId}:contact:${r.contact_id}`).digest('hex');
        const msg = await sendOutboundMessage({
          organizationId: orgId,
          contactId: r.contact_id,
          body: r.rendered_body,
          templateId,
          mediaUrl: firstAttachment?.url,
          mediaFilename: firstAttachment?.name,
          messageType: firstAttachment?.type === 'image' ? 'image' : firstAttachment?.url ? 'document' : 'text',
          userId,
          idempotencyKey,
        });
        const ok = msg.status === 'sent';
        if (ok) sentCount += 1;
        else failedCount += 1;
        await supabase.from('campaign_recipients').update({ status: ok ? 'sent' : 'failed', message_id: msg.id }).eq('id', r.id);
      } catch (err) {
        console.error(`[Campaign] Recipient ${r.contact_id} error:`, err instanceof Error ? err.message : err);
        failedCount += 1;
        await supabase.from('campaign_recipients').update({ status: 'failed' }).eq('id', r.id);
      }

      // Yield briefly between sends so Socket.IO / HTTP / Chromium stay responsive
      if (i < list.length - 1) {
        await new Promise((res) => setTimeout(res, 150));
      }
    }
  } finally {
    await supabase
      .from('campaigns')
      .update({ status: finalStatus, sent_count: sentCount, failed_count: failedCount })
      .eq('id', campaignId);
    console.log(`[Campaign] Finished campaign=${campaignId}: status=${finalStatus} sent=${sentCount} failed=${failedCount}`);
  }
}

campaignsRouter.post('/:id/approve', requirePermission('approve_campaigns'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const orgId = req.organizationId!;
    const campaignId = String(req.params.id);
    const supabase = getSupabaseAdmin();

    const { data: campaign } = await supabase.from('campaigns').select('*').eq('organization_id', orgId).eq('id', campaignId).single();
    if (!campaign) throw new AppError(404, 'Campaign not found');
    if (campaign.status !== 'draft') throw new AppError(400, 'Only draft campaigns can be approved');

    const now = new Date().toISOString();
    const delayMs = campaign.scheduled_at ? new Date(campaign.scheduled_at).getTime() - Date.now() : 0;
    const sendNow = !campaign.scheduled_at || delayMs <= 0;

    await supabase
      .from('campaigns')
      .update({ status: sendNow ? 'running' : 'scheduled', approved_by: req.user!.id, approved_at: now })
      .eq('id', campaignId);

    await recordAuditLog({ organizationId: orgId, actorUserId: req.user!.id, action: 'campaign.approved', resourceType: 'campaign', resourceId: campaignId });

    if (sendNow) {
      if ((campaign.total_recipients ?? 0) > 5) {
        // Dispatch large campaigns asynchronously so HTTP approve returns immediately without timing out
        void dispatchCampaignRecipients(orgId, campaignId, campaign.template_id, req.user!.id).catch((err) =>
          console.error('[Campaign] Async dispatch error:', err)
        );
      } else {
        await dispatchCampaignRecipients(orgId, campaignId, campaign.template_id, req.user!.id);
      }
    }
    // Scheduled campaigns are picked up persistently every 15s by processDueScheduledJobs()

    res.json({ approved: true, dispatchedImmediately: sendNow });
  } catch (err) {
    next(err);
  }
});

campaignsRouter.post('/:id/pause', requirePermission('approve_campaigns'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    await supabase.from('campaigns').update({ status: 'paused' }).eq('organization_id', req.organizationId!).eq('id', req.params.id);
    res.json({ status: 'paused' });
  } catch (err) {
    next(err);
  }
});

campaignsRouter.post('/:id/cancel', requirePermission('approve_campaigns'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    await supabase.from('campaigns').update({ status: 'cancelled' }).eq('organization_id', req.organizationId!).eq('id', req.params.id);
    res.json({ status: 'cancelled' });
  } catch (err) {
    next(err);
  }
});

campaignsRouter.get('/:id/export', requirePermission('create_campaigns'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const { data } = await supabase
      .from('campaign_recipients')
      .select('status, exclusion_reason, rendered_body, contacts(customer_name, phone_number)')
      .eq('organization_id', req.organizationId!)
      .eq('campaign_id', req.params.id);

    const rows = (data ?? []).map((r) => {
      const c = r.contacts as unknown as { customer_name?: string; phone_number?: string } | null;
      return { Customer: c?.customer_name ?? '', Phone: c?.phone_number ?? '', Status: r.status, ExclusionReason: r.exclusion_reason ?? '', Message: r.rendered_body ?? '' };
    });

    const ws = XLSX.utils.json_to_sheet(rows);
    const csv = XLSX.utils.sheet_to_csv(ws);
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="campaign-${req.params.id}.csv"`);
    res.send(csv);
  } catch (err) {
    next(err);
  }
});
