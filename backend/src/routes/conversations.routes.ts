import { Router } from 'express';
import { z } from 'zod';
import { getSupabaseAdmin } from '../config/supabase.js';
import { AuthenticatedRequest, requireAuth } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import { AppError } from '../middleware/errorHandler.js';
import { sendOutboundMessage } from '../services/messaging.service.js';
import { syncWhatsAppHistory } from '../providers/providerManager.js';

export const conversationsRouter = Router();
conversationsRouter.use(requireAuth);

conversationsRouter.post('/sync-whatsapp', requirePermission('reply_customers'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const result = await syncWhatsAppHistory(req.organizationId!, req.user!.id, {
      chatLimit: 30,
      messageLimit: 30,
    });
    res.json(result);
  } catch (err) {
    next(new AppError(400, err instanceof Error ? err.message : 'Failed to sync WhatsApp chats'));
  }
});

conversationsRouter.get('/', requirePermission('reply_customers'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const orgId = req.organizationId!;
    const filter = String(req.query.filter ?? 'all');
    const search = String(req.query.search ?? '').trim().toLowerCase();
    const supabase = getSupabaseAdmin();

    let query = supabase
      .from('conversations')
      .select(`*, contacts (id, customer_name, phone_number, company_name, city, category, contact_tags(tag))`)
      .eq('organization_id', orgId)
      .order('last_message_at', { ascending: false, nullsFirst: false })
      .limit(100);

    if (filter === 'unread') query = query.gt('unread_count', 0);
    if (filter === 'assigned') query = query.eq('assigned_to', req.user!.id);
    if (filter === 'open') query = query.eq('status', 'open');
    if (filter === 'resolved') query = query.eq('status', 'resolved');

    const { data, error } = await query;
    if (error) throw new AppError(500, error.message);

    const list = (data ?? []).filter((c) => {
      if (!search) return true;
      const contact = c.contacts as { customer_name?: string; phone_number?: string } | null;
      return (
        contact?.customer_name?.toLowerCase().includes(search) ||
        contact?.phone_number?.includes(search)
      );
    });

    res.json({ conversations: list });
  } catch (err) {
    next(err);
  }
});

conversationsRouter.get('/:id/messages', requirePermission('reply_customers'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('messages')
      .select('*')
      .eq('organization_id', req.organizationId!)
      .eq('conversation_id', req.params.id)
      .order('created_at', { ascending: true })
      .limit(200);

    if (error) throw new AppError(500, error.message);
    res.json({ messages: data ?? [] });
  } catch (err) {
    next(err);
  }
});

const sendMsgSchema = z.object({
  body: z.string().min(1).max(4096),
  templateId: z.string().uuid().optional(),
  mediaUrl: z.string().url().optional(),
  mediaFilename: z.string().optional(),
  messageType: z.enum(['text', 'image', 'document']).default('text'),
});

conversationsRouter.post('/:id/messages', requirePermission('reply_customers'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const orgId = req.organizationId!;
    const input = sendMsgSchema.parse(req.body);
    const supabase = getSupabaseAdmin();

    const { data: conv, error } = await supabase
      .from('conversations')
      .select('id, contact_id')
      .eq('organization_id', orgId)
      .eq('id', req.params.id)
      .single();

    if (error || !conv) throw new AppError(404, 'Conversation not found');

    const msg = await sendOutboundMessage({
      organizationId: orgId,
      contactId: conv.contact_id,
      conversationId: conv.id,
      body: input.body,
      templateId: input.templateId,
      mediaUrl: input.mediaUrl,
      mediaFilename: input.mediaFilename,
      messageType: input.messageType,
      userId: req.user!.id,
    });

    res.status(201).json({ message: msg });
  } catch (err) {
    next(err);
  }
});

conversationsRouter.patch('/:id', requirePermission('reply_customers'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const updates = z
      .object({
        status: z.enum(['open', 'resolved']).optional(),
        unread_count: z.number().int().min(0).optional(),
        assigned_to: z.string().uuid().nullable().optional(),
        internal_notes: z.string().max(4000).optional(),
      })
      .parse(req.body);

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('conversations')
      .update(updates)
      .eq('organization_id', req.organizationId!)
      .eq('id', req.params.id)
      .select()
      .single();

    if (error || !data) throw new AppError(404, 'Conversation not found');
    res.json({ conversation: data });
  } catch (err) {
    next(err);
  }
});
