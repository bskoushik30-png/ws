import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { getSupabaseAdmin } from '../config/supabase.js';
import { AuthenticatedRequest, requireAuth } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import {
  dispatchMetaWebhookEvent,
  getOrCreateProvider,
  getProviderStatusSync,
  switchProviderMode,
} from '../providers/providerManager.js';
import { recordAuditLog } from '../services/audit.service.js';

export const whatsappRouter = Router();

const externalSendSchema = z.object({
  phone: z.string().min(6).max(24),
  message: z.string().min(1).max(4000),
  organizationId: z.string().uuid().optional(),
  mediaBase64: z.string().optional(),
  mediaFilename: z.string().max(180).optional(),
  mediaMimeType: z.string().max(100).optional(),
});

whatsappRouter.post('/external-send', async (req, res, next) => {
  try {
    const expectedKey = process.env.EXTERNAL_BRIDGE_KEY?.trim();
    const providedKey = String(req.headers['x-bridge-key'] ?? '').trim();
    if (!expectedKey || providedKey !== expectedKey) {
      res.status(401).json({ error: 'Invalid or missing x-bridge-key' });
      return;
    }

    const input = externalSendSchema.parse(req.body);
    const supabase = getSupabaseAdmin();

    let orgId = input.organizationId;
    if (!orgId) {
      const { data: conn } = await supabase
        .from('whatsapp_connections')
        .select('organization_id')
        .eq('status', 'connected')
        .order('updated_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      orgId = conn?.organization_id;
    }
    if (!orgId) {
      const { data: org } = await supabase
        .from('organizations')
        .select('id')
        .limit(1)
        .maybeSingle();
      orgId = org?.id;
    }
    if (!orgId) {
      res.status(404).json({ error: 'No organization found for WhatsApp Web session' });
      return;
    }

    const provider = await getOrCreateProvider(orgId);
    const result = await provider.sendMessage({
      toPhone: input.phone,
      body: input.message,
      mediaBase64: input.mediaBase64,
      mediaFilename: input.mediaFilename,
      mediaMimeType: input.mediaMimeType,
    });

    if (result.status === 'failed') {
      res.status(502).json({ error: result.error || 'WhatsApp Web send failed' });
      return;
    }

    res.json({ success: true, messageId: result.externalId, status: result.status });
  } catch (err) {
    next(err);
  }
});

// Public Meta WhatsApp Business Cloud API webhook verification
whatsappRouter.get('/webhook', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && env.META_VERIFY_TOKEN && token === env.META_VERIFY_TOKEN) {
    res.status(200).send(String(challenge ?? ''));
    return;
  }
  res.sendStatus(403);
});

// Public Meta WhatsApp Business Cloud API inbound messages & status ACKs webhook
whatsappRouter.post('/webhook', (req, res) => {
  res.sendStatus(200);
  void dispatchMetaWebhookEvent(req.body).catch((err) => {
    console.error('[MetaWebhook] Failed to dispatch event:', err instanceof Error ? err.message : err);
  });
});

whatsappRouter.use(requireAuth);

whatsappRouter.get('/status', requirePermission('reply_customers'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const orgId = req.organizationId!;
    const userId = req.user!.id;
    const supabase = getSupabaseAdmin();

    const [connRes, settingsRes] = await Promise.all([
      supabase
        .from('whatsapp_connections')
        .select('*')
        .eq('organization_id', orgId)
        .order('updated_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from('organization_settings')
        .select('live_messaging_enabled, unofficial_risk_acknowledged_at')
        .eq('organization_id', orgId)
        .maybeSingle(),
    ]);

    res.json({
      connection: connRes.data,
      liveStatus: getProviderStatusSync(orgId, userId),
      liveMessagingEnabled: settingsRes.data?.live_messaging_enabled ?? false,
      riskAcknowledgedAt: settingsRes.data?.unofficial_risk_acknowledged_at ?? null,
    });
  } catch (err) {
    next(err);
  }
});

whatsappRouter.post('/acknowledge-risk', requirePermission('connect_whatsapp'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const orgId = req.organizationId!;
    const supabase = getSupabaseAdmin();
    const now = new Date().toISOString();

    await supabase
      .from('organization_settings')
      .update({
        live_messaging_enabled: true,
        unofficial_risk_acknowledged_at: now,
        unofficial_risk_acknowledged_by: req.user!.id,
      })
      .eq('organization_id', orgId);

    await switchProviderMode(orgId, req.user!.id);

    await recordAuditLog({
      organizationId: orgId,
      actorUserId: req.user!.id,
      action: 'whatsapp.risk_acknowledged',
      resourceType: 'whatsapp_connection',
      ipAddress: req.ip,
    });

    res.json({ acknowledged: true, acknowledgedAt: now });
  } catch (err) {
    next(err);
  }
});

whatsappRouter.post('/connect', requirePermission('reply_customers'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const orgId = req.organizationId!;
    const userId = req.user!.id;
    const supabase = getSupabaseAdmin();
    const { data: existingConn } = await supabase
      .from('whatsapp_connections')
      .select('last_error, status')
      .eq('organization_id', orgId)
      .eq('user_id', userId)
      .maybeSingle();

    const provider = await getOrCreateProvider(orgId, userId);
    const currentState = provider.getStatus().state;
    const requestedFresh = req.body?.fresh === true;
    // Start completely fresh if explicitly requested, if prior state failed, or if previous session logged out
    const fresh =
      requestedFresh ||
      (currentState !== 'connected' &&
        (existingConn?.last_error?.includes('LOGOUT') ||
          existingConn?.last_error?.includes('logged out') ||
          currentState === 'authentication_failed'));
    await provider.connect(orgId, { fresh });

    await recordAuditLog({
      organizationId: orgId,
      actorUserId: req.user!.id,
      action: 'whatsapp.connect_initiated',
      resourceType: 'whatsapp_connection',
      ipAddress: req.ip,
    });

    res.json({ status: provider.getStatus() });
  } catch (err) {
    next(err);
  }
});

whatsappRouter.post('/reconnect', requirePermission('reply_customers'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const provider = await getOrCreateProvider(req.organizationId!, req.user!.id);
    await provider.reconnect(req.organizationId!);
    res.json({ status: provider.getStatus() });
  } catch (err) {
    next(err);
  }
});

whatsappRouter.post('/logout', requirePermission('reply_customers'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const orgId = req.organizationId!;
    const provider = await getOrCreateProvider(orgId, req.user!.id);
    await provider.logout(orgId);

    await recordAuditLog({
      organizationId: orgId,
      actorUserId: req.user!.id,
      action: 'whatsapp.unlinked',
      resourceType: 'whatsapp_connection',
      ipAddress: req.ip,
    });

    res.json({ status: provider.getStatus() });
  } catch (err) {
    next(err);
  }
});
