import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { getSupabaseAdmin, isSupabaseConfigured } from '../config/supabase.js';
import { emitToOrganization } from '../sockets/socketServer.js';
import { processDueScheduledJobs } from '../queues/messageQueue.js';
import { normalizePhoneNumber } from '../services/phone.service.js';
import { handleInboundAutomation } from '../services/automation.service.js';
import {
  IMessagingProvider,
  MessageAckStatus,
  ProviderEvents,
  ProviderStatus,
} from './messaging.interface.js';
import { SimulatedMessagingProvider } from './simulated.provider.js';
import { WhatsAppWebProvider } from './whatsappWeb.provider.js';
import { MetaCloudApiProvider } from './metaCloudApi.provider.js';

const providers = new Map<string, IMessagingProvider>();

// Single shared Chromium session per organization (keeps Railway RAM & 500 MB volume well under limits)
const SHARED_SESSION_KEY = 'shared';

function makeKey(orgId: string, _userId?: string): string {
  return orgId;
}

function getSharedSessionDirName(orgId: string): string {
  const hash = crypto
    .createHash('sha256')
    .update(`${orgId}:${SHARED_SESSION_KEY}`)
    .digest('hex')
    .slice(0, 12);
  return `session-wa_${hash}`;
}

async function cleanupExtraSessionDirs(keepDirNames: Set<string>): Promise<void> {
  if (env.WHATSAPP_PROVIDER !== 'whatsapp_web') return;
  const authDir = path.resolve(env.WWEBJS_SESSION_DIR);
  try {
    const entries = await fs.readdir(authDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (entry.name.startsWith('session-') && !keepDirNames.has(entry.name)) {
        console.log(`[ProviderManager] Removing old extra session dir to free disk: ${entry.name}`);
        await fs
          .rm(path.join(authDir, entry.name), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
          .catch(() => {});
      }
    }
  } catch {
    // Directory may not exist yet
  }
}

function makeProviderEvents(userId = 'default'): ProviderEvents {
  return {
  onStatusChange: async (orgId, status) => {
    emitToOrganization(orgId, 'whatsapp:status', { ...status, userId });
    if (!isSupabaseConfigured() || userId === 'default' || userId === SHARED_SESSION_KEY) return;
    const supabase = getSupabaseAdmin();
    await supabase.from('whatsapp_connections').upsert(
      {
        organization_id: orgId,
        user_id: userId,
        provider_type: status.providerType,
        status: status.state,
        phone_number: status.phoneNumber ?? null,
        account_name: status.accountName ?? null,
        qr_expires_at: status.qrExpiresAt ?? null,
        last_connected_at: status.state === 'connected' ? new Date().toISOString() : undefined,
        last_error: status.lastError ?? null,
      },
      { onConflict: 'organization_id,user_id' }
    );
    if (status.state === 'connected') {
      void processDueScheduledJobs();
    }
  },

  onInboundMessage: async (orgId, msg) => {
    if (!isSupabaseConfigured()) return;
    const supabase = getSupabaseAdmin();
    const direction = msg.direction ?? 'inbound';

    // Wait briefly for outbound sends so sendOutboundMessage finishes writing external_id
    if (direction === 'outbound') {
      await new Promise((r) => setTimeout(r, 450));
    }

    if (msg.externalId) {
      const { data: dup } = await supabase
        .from('messages')
        .select('id')
        .eq('organization_id', orgId)
        .eq('external_id', msg.externalId)
        .maybeSingle();
      if (dup) return;
    }

    const phone = normalizePhoneNumber(msg.fromPhone);
    const normalizedPhone = phone.valid ? phone.normalized : msg.fromPhone;

    let { data: contact } = await supabase
      .from('contacts')
      .select('id, customer_name, assigned_to')
      .eq('organization_id', orgId)
      .eq('phone_number', normalizedPhone)
      .maybeSingle();

    if (!contact) {
      const { data: created } = await supabase
        .from('contacts')
        .insert({
          organization_id: orgId,
          customer_name: msg.senderName || normalizedPhone,
          phone_number: normalizedPhone,
          category: 'New customers',
          source: 'whatsapp_inbound',
        })
        .select('id, customer_name, assigned_to')
        .single();
      contact = created;
    } else if (msg.senderName && contact.customer_name.startsWith('+')) {
      await supabase
        .from('contacts')
        .update({ customer_name: msg.senderName })
        .eq('id', contact.id);
      contact.customer_name = msg.senderName;
    }
    if (!contact) return;

    let { data: conv } = await supabase
      .from('conversations')
      .select('id, unread_count, assigned_to')
      .eq('organization_id', orgId)
      .eq('contact_id', contact.id)
      .maybeSingle();

    const assignedTo = conv?.assigned_to ?? contact.assigned_to ?? null;

    if (!conv) {
      const { data: createdConv } = await supabase
        .from('conversations')
        .insert({
          organization_id: orgId,
          contact_id: contact.id,
          assigned_to: assignedTo,
          status: 'open',
          unread_count: direction === 'inbound' ? 1 : 0,
          last_message_at: msg.timestamp,
          last_message_preview: msg.body.slice(0, 140),
        })
        .select('id, unread_count, assigned_to')
        .single();
      conv = createdConv;
    } else {
      await supabase
        .from('conversations')
        .update({
          assigned_to: assignedTo,
          unread_count: direction === 'inbound' ? (conv.unread_count ?? 0) + 1 : conv.unread_count ?? 0,
          status: 'open',
          last_message_at: msg.timestamp,
          last_message_preview: msg.body.slice(0, 140),
        })
        .eq('id', conv.id);
    }
    if (!conv) return;

    const { data: savedMsg } = await supabase
      .from('messages')
      .insert({
        organization_id: orgId,
        conversation_id: conv.id,
        contact_id: contact.id,
        direction,
        message_type: 'text',
        body: msg.body,
        status: direction === 'outbound' ? 'sent' : 'delivered',
        external_id: msg.externalId,
        sent_at: direction === 'outbound' ? msg.timestamp : null,
        delivered_at: direction === 'inbound' ? msg.timestamp : null,
      })
      .select()
      .single();

    emitToOrganization(orgId, 'inbox:message', {
      conversationId: conv.id,
      message: savedMsg,
    });

    if (direction === 'inbound' && savedMsg?.id) {
      // Notify the assigned employee (or admins if unassigned) to follow up
      const { data: notif } = await supabase
        .from('notifications')
        .insert({
          organization_id: orgId,
          user_id: assignedTo,
          title: `New reply from ${contact.customer_name}`,
          body: msg.body.slice(0, 140),
          severity: 'info',
          action_url: '/inbox',
        })
        .select()
        .single();
      if (notif) {
        emitToOrganization(orgId, 'notification:new', notif);
      }

      void handleInboundAutomation({
        organizationId: orgId,
        contactId: contact.id,
        conversationId: conv.id,
        inboundMessageId: savedMsg.id,
        messageBody: msg.body,
      }).catch((err) => console.error('[Automation] Inbound trigger error:', err));
    }
  },

  onMessageAck: async (orgId, ack: { externalId: string; status: MessageAckStatus }) => {
    if (!isSupabaseConfigured()) return;
    const supabase = getSupabaseAdmin();
    const now = new Date().toISOString();
    const updates: Record<string, unknown> = { status: ack.status };
    if (ack.status === 'sent') updates.sent_at = now;
    if (ack.status === 'delivered') updates.delivered_at = now;
    if (ack.status === 'read') updates.read_at = now;
    if (ack.status === 'failed') updates.failed_at = now;

    const { data: updated } = await supabase
      .from('messages')
      .update(updates)
      .eq('organization_id', orgId)
      .eq('external_id', ack.externalId)
      .select('id, conversation_id, status')
      .maybeSingle();

    if (updated) {
      emitToOrganization(orgId, 'inbox:message_ack', updated);
    }
  },

  onReadySync: (orgId) => {
    void syncWhatsAppHistory(orgId, userId, { chatLimit: 10, messageLimit: 15 }).catch((err) =>
      console.warn('[ProviderManager] Auto chat sync skipped:', err instanceof Error ? err.message : err)
    );
  },
  };
}

export async function syncWhatsAppHistory(
  orgId: string,
  userId?: string,
  opts?: { chatLimit?: number; messageLimit?: number }
): Promise<{ chatsSynced: number; messagesSynced: number }> {
  if (!isSupabaseConfigured()) return { chatsSynced: 0, messagesSynced: 0 };
  const provider = await getProviderForSending(orgId, userId);
  if (!provider.fetchRecentChats || provider.getStatus().state !== 'connected') {
    throw new Error('WhatsApp Web is not connected. Link your WhatsApp first.');
  }

  const chats = await provider.fetchRecentChats(opts);
  const supabase = getSupabaseAdmin();
  let chatsSynced = 0;
  let messagesSynced = 0;

  for (const chat of chats) {
    const phone = normalizePhoneNumber(chat.fromPhone);
    const normalizedPhone = phone.valid ? phone.normalized : chat.fromPhone;

    let { data: contact } = await supabase
      .from('contacts')
      .select('id, customer_name')
      .eq('organization_id', orgId)
      .eq('phone_number', normalizedPhone)
      .maybeSingle();

    if (!contact) {
      const { data: created } = await supabase
        .from('contacts')
        .insert({
          organization_id: orgId,
          customer_name: chat.senderName || normalizedPhone,
          phone_number: normalizedPhone,
          category: 'New customers',
          source: 'whatsapp_sync',
        })
        .select('id, customer_name')
        .single();
      contact = created;
    } else if (chat.senderName && contact.customer_name.startsWith('+')) {
      await supabase.from('contacts').update({ customer_name: chat.senderName }).eq('id', contact.id);
    }
    if (!contact) continue;

    const latestMsg = chat.messages[chat.messages.length - 1];
    let { data: conv } = await supabase
      .from('conversations')
      .select('id')
      .eq('organization_id', orgId)
      .eq('contact_id', contact.id)
      .maybeSingle();

    if (!conv) {
      const { data: createdConv } = await supabase
        .from('conversations')
        .insert({
          organization_id: orgId,
          contact_id: contact.id,
          status: 'open',
          unread_count: chat.unreadCount,
          last_message_at: latestMsg.timestamp,
          last_message_preview: latestMsg.body.slice(0, 140),
        })
        .select('id')
        .single();
      conv = createdConv;
    } else {
      await supabase
        .from('conversations')
        .update({
          unread_count: chat.unreadCount,
          last_message_at: latestMsg.timestamp,
          last_message_preview: latestMsg.body.slice(0, 140),
        })
        .eq('id', conv.id);
    }
    if (!conv) continue;

    const { data: existingMsgs } = await supabase
      .from('messages')
      .select('external_id')
      .eq('conversation_id', conv.id)
      .not('external_id', 'is', null);

    const existingIds = new Set((existingMsgs ?? []).map((m) => m.external_id));
    const toInsert = chat.messages
      .filter((m) => !existingIds.has(m.externalId))
      .map((m) => ({
        organization_id: orgId,
        conversation_id: conv!.id,
        contact_id: contact!.id,
        direction: m.direction,
        message_type: 'text',
        body: m.body,
        status: m.status,
        external_id: m.externalId,
        created_at: m.timestamp,
        sent_at: m.direction === 'outbound' ? m.timestamp : null,
        delivered_at: m.status === 'delivered' || m.status === 'read' ? m.timestamp : null,
        read_at: m.status === 'read' ? m.timestamp : null,
      }));

    if (toInsert.length > 0) {
      await supabase.from('messages').insert(toInsert);
      messagesSynced += toInsert.length;
    }
    chatsSynced += 1;
  }

  if (messagesSynced > 0 || chatsSynced > 0) {
    emitToOrganization(orgId, 'inbox:message', { synced: true });
  }
  return { chatsSynced, messagesSynced };
}

export async function getOrCreateProvider(orgId: string, userId = 'default'): Promise<IMessagingProvider> {
  const key = makeKey(orgId);
  const existing = providers.get(key);
  if (existing) return existing;

  const events = makeProviderEvents(userId === 'default' ? SHARED_SESSION_KEY : userId);

  if (env.WHATSAPP_PROVIDER === 'meta_cloud_api') {
    const provider = new MetaCloudApiProvider(orgId, events);
    providers.set(key, provider);
    return provider;
  }

  let useRealWeb = env.WHATSAPP_PROVIDER === 'whatsapp_web';
  if (isSupabaseConfigured()) {
    const supabase = getSupabaseAdmin();
    const { data: settings } = await supabase
      .from('organization_settings')
      .select('live_messaging_enabled, unofficial_risk_acknowledged_at')
      .eq('organization_id', orgId)
      .maybeSingle();
    if (!settings?.live_messaging_enabled || !settings?.unofficial_risk_acknowledged_at) {
      useRealWeb = false;
    }
  }

  const provider = useRealWeb
    ? new WhatsAppWebProvider(orgId, events, SHARED_SESSION_KEY)
    : new SimulatedMessagingProvider(orgId, events);

  providers.set(key, provider);
  return provider;
}

export async function getProviderForSending(orgId: string, userId?: string): Promise<IMessagingProvider> {
  return getOrCreateProvider(orgId, userId || SHARED_SESSION_KEY);
}

export async function switchProviderMode(orgId: string, userId = 'default'): Promise<IMessagingProvider> {
  const key = makeKey(orgId);
  const old = providers.get(key);
  if (old) {
    await old.logout(orgId).catch(() => {});
    providers.delete(key);
  }
  return getOrCreateProvider(orgId, userId);
}

export function getProviderStatusSync(orgId: string, _userId?: string): ProviderStatus {
  const existing = providers.get(makeKey(orgId));
  return existing
    ? existing.getStatus()
    : { state: 'disconnected', providerType: env.WHATSAPP_PROVIDER };
}

export async function destroyAllProviders(): Promise<void> {
  for (const provider of providers.values()) {
    if (provider.destroy) {
      await provider.destroy().catch(() => {});
    }
  }
}

/**
 * Cleans up old extra Chromium session folders and restores at most 1 shared session per org,
 * or verifies and auto-connects the Official Meta Cloud API provider when configured.
 */
export async function restoreSavedSessions(): Promise<void> {
  if (!isSupabaseConfigured()) return;

  if (env.WHATSAPP_PROVIDER === 'meta_cloud_api') {
    try {
      const supabase = getSupabaseAdmin();
      const { data: orgs } = await supabase.from('organizations').select('id').limit(20);
      for (const org of orgs ?? []) {
        const provider = await getOrCreateProvider(org.id, SHARED_SESSION_KEY);
        if (provider.type === 'meta_cloud_api') {
          await provider.connect(org.id).catch((err) => {
            console.warn(`[ProviderManager] Failed to connect Meta Cloud API for org ${org.id}:`, err);
          });
        }
      }
    } catch (err) {
      console.warn('[ProviderManager] Meta Cloud API startup connect skipped:', err);
    }
    return;
  }

  if (env.WHATSAPP_PROVIDER !== 'whatsapp_web') return;
  try {
    const supabase = getSupabaseAdmin();
    const { data: conns } = await supabase
      .from('whatsapp_connections')
      .select('organization_id, user_id, status, updated_at')
      .eq('provider_type', 'whatsapp_web')
      .not('user_id', 'is', null)
      .order('updated_at', { ascending: false });

    const keepDirs = new Set<string>();
    const orgIds = new Set<string>();
    for (const c of conns ?? []) {
      orgIds.add(c.organization_id);
      keepDirs.add(getSharedSessionDirName(c.organization_id));
    }

    // Free disk space immediately by removing old per-employee Chromium session dirs
    await cleanupExtraSessionDirs(keepDirs);

    const restoredOrgs = new Set<string>();
    for (const c of conns ?? []) {
      if (restoredOrgs.has(c.organization_id)) continue;
      if (c.status !== 'connected' && c.status !== 'reconnecting') continue;
      restoredOrgs.add(c.organization_id);

      const provider = await getOrCreateProvider(c.organization_id, c.user_id);
      if (provider.type === 'whatsapp_web') {
        console.log(`[ProviderManager] Auto-restoring single shared WhatsApp session for org ${c.organization_id}`);
        await provider.connect(c.organization_id).catch((err) => {
          console.warn(`[ProviderManager] Failed to auto-restore org ${c.organization_id}:`, err);
        });
      }
    }
  } catch (err) {
    console.warn('[ProviderManager] restoreSavedSessions skipped:', err);
  }
}

interface MetaWebhookPayload {
  entry?: Array<{
    changes?: Array<{
      value?: {
        contacts?: Array<{ wa_id?: string; profile?: { name?: string } }>;
        messages?: Array<{
          from?: string;
          id?: string;
          timestamp?: string;
          type?: string;
          text?: { body?: string };
          button?: { text?: string; payload?: string };
          interactive?: {
            type?: string;
            button_reply?: { id?: string; title?: string };
            list_reply?: { id?: string; title?: string };
          };
          image?: { caption?: string };
          document?: { caption?: string; filename?: string };
        }>;
        statuses?: Array<{
          id?: string;
          status?: string;
        }>;
      };
    }>;
  }>;
}

/**
 * Dispatches incoming Meta WhatsApp Business Cloud API webhook events
 * (inbound messages including button taps + delivery/read status ACKs).
 */
export async function dispatchMetaWebhookEvent(payload: unknown): Promise<void> {
  if (!isSupabaseConfigured() || !payload || typeof payload !== 'object') return;
  const body = payload as MetaWebhookPayload;
  const entries = body.entry ?? [];
  if (entries.length === 0) return;

  const supabase = getSupabaseAdmin();
  const { data: org } = await supabase.from('organizations').select('id').limit(1).maybeSingle();
  if (!org?.id) return;
  const orgId = org.id;
  const events = makeProviderEvents(SHARED_SESSION_KEY);

  for (const entry of entries) {
    for (const change of entry.changes ?? []) {
      const value = change.value;
      if (!value) continue;

      const contactNames = new Map<string, string>();
      for (const c of value.contacts ?? []) {
        if (c.wa_id && c.profile?.name) {
          contactNames.set(c.wa_id, c.profile.name);
        }
      }

      for (const m of value.messages ?? []) {
        if (!m.from || !m.id) continue;
        let text = '';
        if (m.type === 'text') {
          text = m.text?.body ?? '';
        } else if (m.type === 'interactive') {
          text = m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? '';
        } else if (m.type === 'button') {
          text = m.button?.text ?? m.button?.payload ?? '';
        } else if (m.type === 'image') {
          text = m.image?.caption || '[Image]';
        } else if (m.type === 'document') {
          text = m.document?.caption || `[Document: ${m.document?.filename || 'file'}]`;
        } else {
          text = `[${m.type || 'message'}]`;
        }

        const tsSeconds = m.timestamp ? Number(m.timestamp) : NaN;
        const timestamp = Number.isFinite(tsSeconds)
          ? new Date(tsSeconds * 1000).toISOString()
          : new Date().toISOString();

        await events.onInboundMessage(orgId, {
          fromPhone: `+${m.from.replace(/\D/g, '')}`,
          senderName: contactNames.get(m.from),
          body: text,
          externalId: m.id,
          timestamp,
          direction: 'inbound',
        });
      }

      for (const s of value.statuses ?? []) {
        if (!s.id || !s.status) continue;
        const allowed: MessageAckStatus[] = ['sent', 'delivered', 'read', 'failed'];
        if (allowed.includes(s.status as MessageAckStatus)) {
          await events.onMessageAck(orgId, {
            externalId: s.id,
            status: s.status as MessageAckStatus,
          });
        }
      }
    }
  }
}
