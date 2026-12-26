import crypto from 'node:crypto';
import { getSupabaseAdmin } from '../config/supabase.js';
import { checkContactMessagingEligibility } from './consent.service.js';
import { getProviderForSending } from '../providers/providerManager.js';
import type { TemplateButton, TemplatePoll } from '../providers/messaging.interface.js';
import { emitToOrganization } from '../sockets/socketServer.js';
import { AppError } from '../middleware/errorHandler.js';

export interface SendOutboundInput {
  organizationId: string;
  contactId: string;
  conversationId?: string;
  body: string;
  templateId?: string;
  mediaUrl?: string;
  mediaFilename?: string;
  messageType?: 'text' | 'image' | 'document';
  buttons?: TemplateButton[];
  poll?: TemplatePoll;
  userId?: string;
  idempotencyKey?: string;
  bypassConsentCheck?: boolean;
}

export async function sendOutboundMessage(input: SendOutboundInput) {
  const supabase = getSupabaseAdmin();

  const { data: org } = await supabase
    .from('organizations')
    .select('emergency_stop')
    .eq('id', input.organizationId)
    .single();

  if (org?.emergency_stop) {
    throw new AppError(423, 'Emergency stop is active. Outgoing automated messages are paused.');
  }

  const idempotencyKey =
    input.idempotencyKey ||
    crypto.createHash('sha256').update(`${input.organizationId}:${input.contactId}:${input.body}:${Date.now()}`).digest('hex');

  if (input.idempotencyKey) {
    const { data: existingMsg } = await supabase
      .from('messages')
      .select('*')
      .eq('idempotency_key', input.idempotencyKey)
      .maybeSingle();
    if (existingMsg) return existingMsg;
  }

  if (!input.bypassConsentCheck) {
    const eligibility = await checkContactMessagingEligibility(input.organizationId, input.contactId);
    if (!eligibility.eligible) {
      throw new AppError(403, `Cannot message contact: ${eligibility.reason}`);
    }
  }

  const { data: contact, error: contactErr } = await supabase
    .from('contacts')
    .select('id, phone_number')
    .eq('organization_id', input.organizationId)
    .eq('id', input.contactId)
    .single();

  if (contactErr || !contact) throw new AppError(404, 'Contact not found');

  let conversationId = input.conversationId;
  if (!conversationId) {
    const { data: conv } = await supabase
      .from('conversations')
      .select('id')
      .eq('organization_id', input.organizationId)
      .eq('contact_id', contact.id)
      .maybeSingle();

    if (conv) {
      conversationId = conv.id;
    } else {
      const { data: created } = await supabase
        .from('conversations')
        .insert({
          organization_id: input.organizationId,
          contact_id: contact.id,
          status: 'open',
        })
        .select('id')
        .single();
      conversationId = created!.id;
    }
  }

  const { data: msgRecord, error: msgErr } = await supabase
    .from('messages')
    .insert({
      organization_id: input.organizationId,
      conversation_id: conversationId,
      contact_id: contact.id,
      template_id: input.templateId ?? null,
      direction: 'outbound',
      message_type: input.messageType ?? 'text',
      body: input.body,
      media_url: input.mediaUrl ?? null,
      media_filename: input.mediaFilename ?? null,
      status: 'processing',
      idempotency_key: idempotencyKey,
      created_by: input.userId ?? null,
    })
    .select()
    .single();

  if (msgErr || !msgRecord) throw new AppError(500, msgErr?.message ?? 'Failed to create message');

  const provider = await getProviderForSending(input.organizationId, input.userId);
  const result = await provider.sendMessage({
    toPhone: contact.phone_number,
    body: input.body,
    mediaUrl: input.mediaUrl,
    mediaFilename: input.mediaFilename,
    buttons: input.buttons,
    poll: input.poll,
  });

  const now = new Date().toISOString();
  const { data: updatedMsg } = await supabase
    .from('messages')
    .update({
      status: result.status,
      external_id: result.externalId || null,
      error_description: result.error ?? null,
      sent_at: result.status === 'sent' ? now : null,
      failed_at: result.status === 'failed' ? now : null,
    })
    .eq('id', msgRecord.id)
    .select()
    .single();

  await supabase
    .from('conversations')
    .update({
      last_message_at: now,
      last_message_preview: input.body.slice(0, 140),
    })
    .eq('id', conversationId);

  emitToOrganization(input.organizationId, 'inbox:message', {
    conversationId,
    message: updatedMsg,
  });

  return updatedMsg;
}
