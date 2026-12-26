import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import * as XLSX from 'xlsx';
import { getSupabaseAdmin } from '../config/supabase.js';
import { AuthenticatedRequest, requireAuth } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import { AppError } from '../middleware/errorHandler.js';
import { checkContactMessagingEligibility } from '../services/consent.service.js';
import { renderTemplateBody } from '../services/template.service.js';
import { sendOutboundMessage } from '../services/messaging.service.js';
import { getProviderStatusSync } from '../providers/providerManager.js';
import type { TemplateButton, TemplatePoll } from '../providers/messaging.interface.js';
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
      .order('created_at', { ascending: false });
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

campaignsRouter.post('/', requirePermission('create_campaigns'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const orgId = req.organizationId!;
    const input = createCampaignSchema.parse(req.body);
    const supabase = getSupabaseAdmin();

    const [{ data: template }, { data: settings }, { data: contacts }] = await Promise.all([
      supabase.from('message_templates').select('*').eq('organization_id', orgId).eq('id', input.templateId).single(),
      supabase.from('organization_settings').select('business_name').eq('organization_id', orgId).maybeSingle(),
      supabase.from('contacts').select('*').eq('organization_id', orgId).in('id', input.contactIds),
    ]);

    if (!template) throw new AppError(404, 'Template not found');

    const businessName = settings?.business_name || 'Hindustan Saw Mill';
    const recipientRows: Array<{
      organization_id: string;
      contact_id: string;
      rendered_body: string;
      status: string;
      exclusion_reason?: string;
    }> = [];
    let excludedCount = 0;

    for (const c of contacts ?? []) {
      const eligibility = await checkContactMessagingEligibility(orgId, c.id);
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
    await supabase.from('campaign_recipients').insert(recipientRows.map((r) => ({ ...r, campaign_id: campaign.id })));
    res.status(201).json({ campaign, recipients: recipientRows });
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
  const [{ data: recipients }, { data: template }, { data: existingCounts }] = await Promise.all([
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
    supabase
      .from('campaign_recipients')
      .select('status')
      .eq('campaign_id', campaignId)
      .in('status', ['sent', 'failed']),
  ]);

  const allAttachments = (
    template?.attachments as Array<{ type?: string; name?: string; url?: string }> | undefined
  ) ?? [];

  const mediaAttachment = allAttachments.find(
    (a) => a.type === 'image' || a.type === 'pdf' || a.type === 'document'
  );
  const buttons: TemplateButton[] = allAttachments
    .filter((a) => a.type === 'button_url' || a.type === 'button_phone' || a.type === 'button_reply')
    .map((a): TemplateButton => ({
      type:
        a.type === 'button_url'
          ? 'url'
          : a.type === 'button_phone'
          ? 'phone'
          : 'quick_reply',
      label: a.name ?? '',
      value: a.type === 'button_reply' ? undefined : a.url,
    }))
    .filter((b) => b.label.trim());

  const pollQuestion = allAttachments.find((a) => a.type === 'poll_question')?.name?.trim();
  const pollOptions = allAttachments
    .filter((a) => a.type === 'poll_option')
    .map((a) => (a.name ?? '').trim())
    .filter(Boolean)
    .slice(0, 12);
  const poll: TemplatePoll | undefined =
    pollQuestion && pollOptions.length >= 2
      ? { question: pollQuestion, options: pollOptions }
      : undefined;

  // Preserve already-sent/failed counts when resuming a paused campaign
  let sentCount = (existingCounts ?? []).filter((r) => r.status === 'sent').length;
  let failedCount = (existingCounts ?? []).filter((r) => r.status === 'failed').length;
  let processedInRun = 0;
  let consecutiveFailures = 0;
  let pausedEarly = false;
  console.log(`[Campaign] Dispatching ${recipients?.length ?? 0} pending recipient(s) for campaign=${campaignId} (already sent=${sentCount} failed=${failedCount})`);

  try {
    for (const r of recipients ?? []) {
      // Honor Pause / Cancel controls mid-campaign
      const { data: liveCamp } = await supabase
        .from('campaigns')
        .select('status')
        .eq('id', campaignId)
        .maybeSingle();
      if (liveCamp?.status === 'paused' || liveCamp?.status === 'cancelled') {
        pausedEarly = true;
        console.log(`[Campaign] Stopping campaign=${campaignId} early (status=${liveCamp.status})`);
        break;
      }

      try {
        const idempotencyKey = crypto.createHash('sha256').update(`campaign:${campaignId}:contact:${r.contact_id}`).digest('hex');
        const msg = await sendOutboundMessage({
          organizationId: orgId,
          contactId: r.contact_id,
          body: r.rendered_body,
          templateId,
          mediaUrl: mediaAttachment?.url,
          mediaFilename: mediaAttachment?.name,
          messageType: mediaAttachment?.type === 'image' ? 'image' : mediaAttachment?.url ? 'document' : 'text',
          buttons: buttons.length > 0 ? buttons : undefined,
          poll,
          userId,
          idempotencyKey,
        });
        const ok = msg.status === 'sent';
        if (ok) {
          sentCount += 1;
          consecutiveFailures = 0;
        } else {
          failedCount += 1;
          const isConnIssue =
            msg.error_description?.includes('not connected') ||
            msg.error_description?.includes('timed out');
          if (isConnIssue) consecutiveFailures += 1;
          else consecutiveFailures = 0;
        }
        await supabase.from('campaign_recipients').update({ status: ok ? 'sent' : 'failed', message_id: msg.id }).eq('id', r.id);

        // Fail fast: pause campaign if WhatsApp stays dead/timed out after 3 consecutive failures
        if (consecutiveFailures >= 3) {
          pausedEarly = true;
          console.warn(`[Campaign] Auto-pausing campaign=${campaignId} after 3 consecutive connection/timeout failures`);
          await supabase.from('campaigns').update({ status: 'paused', sent_count: sentCount, failed_count: failedCount }).eq('id', campaignId);
          break;
        }
      } catch (err) {
        console.error(`[Campaign] Recipient ${r.contact_id} error:`, err instanceof Error ? err.message : err);
        failedCount += 1;
        await supabase.from('campaign_recipients').update({ status: 'failed' }).eq('id', r.id);
      }

      // Persist live progress every 5 messages so the UI counter moves during large runs
      processedInRun += 1;
      if (processedInRun % 5 === 0) {
        await supabase
          .from('campaigns')
          .update({ sent_count: sentCount, failed_count: failedCount })
          .eq('id', campaignId);
      }

      // Small breathing gap between messages keeps Chromium stable
      await new Promise((res) => setTimeout(res, 1000));
    }
  } finally {
    if (!pausedEarly) {
      const finalStatus = sentCount === 0 && failedCount > 0 ? 'failed' : 'completed';
      await supabase
        .from('campaigns')
        .update({ status: finalStatus, sent_count: sentCount, failed_count: failedCount })
        .eq('id', campaignId);
      console.log(`[Campaign] Finished campaign=${campaignId}: status=${finalStatus} sent=${sentCount} failed=${failedCount}`);
    }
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
    const isDueNow = !campaign.scheduled_at || delayMs <= 0;
    const waConnected = getProviderStatusSync(orgId).state === 'connected';
    const sendNow = isDueNow && waConnected;

    await supabase
      .from('campaigns')
      .update({
        status: sendNow ? 'running' : 'scheduled',
        scheduled_at: campaign.scheduled_at ?? now,
        approved_by: req.user!.id,
        approved_at: now,
      })
      .eq('id', campaignId);

    await recordAuditLog({ organizationId: orgId, actorUserId: req.user!.id, action: 'campaign.approved', resourceType: 'campaign', resourceId: campaignId });

    if (sendNow) {
      // Run asynchronously so HTTP request never times out on larger campaigns
      void dispatchCampaignRecipients(orgId, campaignId, campaign.template_id, req.user!.id).catch((err) =>
        console.error('[Campaign] Immediate dispatch error:', err)
      );
    }
    // Scheduled or waiting-for-connection campaigns are picked up every 15s by processDueScheduledJobs()

    res.json({ approved: true, dispatchedImmediately: sendNow, waitingForConnection: isDueNow && !waConnected });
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

campaignsRouter.post('/:id/resume', requirePermission('approve_campaigns'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const orgId = req.organizationId!;
    const campaignId = String(req.params.id);
    const supabase = getSupabaseAdmin();

    const { data: campaign } = await supabase
      .from('campaigns')
      .select('*')
      .eq('organization_id', orgId)
      .eq('id', campaignId)
      .single();

    if (!campaign) throw new AppError(404, 'Campaign not found');
    if (campaign.status !== 'paused') {
      throw new AppError(400, 'Only paused campaigns can be resumed');
    }

    const now = new Date().toISOString();
    const waConnected = getProviderStatusSync(orgId).state === 'connected';
    const sendNow = waConnected;

    await supabase
      .from('campaigns')
      .update({
        status: sendNow ? 'running' : 'scheduled',
        scheduled_at: sendNow ? campaign.scheduled_at : now,
      })
      .eq('id', campaignId);

    await recordAuditLog({
      organizationId: orgId,
      actorUserId: req.user!.id,
      action: 'campaign.resumed',
      resourceType: 'campaign',
      resourceId: campaignId,
    });

    if (sendNow) {
      void dispatchCampaignRecipients(orgId, campaignId, campaign.template_id, req.user!.id).catch((err) =>
        console.error('[Campaign] Resume dispatch error:', err)
      );
    }

    res.json({ status: sendNow ? 'running' : 'scheduled', waitingForConnection: !waConnected });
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
