import { Router } from 'express';
import { z } from 'zod';
import * as XLSX from 'xlsx';
import { getSupabaseAdmin } from '../config/supabase.js';
import { AuthenticatedRequest, requireAuth } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import { AppError } from '../middleware/errorHandler.js';
import { normalizePhoneNumber } from '../services/phone.service.js';
import { recordAuditLog } from '../services/audit.service.js';
import { syncConversionsToTallyCrm } from '../services/crmSync.service.js';

export const contactsRouter = Router();
contactsRouter.use(requireAuth);

const CONTACT_CATEGORIES = [
  'New customers',
  'Existing customers',
  'Dealers',
  'Retailers',
  'Architects',
  'Contractors',
  'Suppliers',
  'Regular customers',
] as const;

const contactSchema = z.object({
  customer_name: z.string().min(1).max(160),
  phone_number: z.string().min(6).max(24),
  company_name: z.string().max(160).optional().nullable(),
  email: z.string().email().optional().or(z.literal('')).nullable(),
  city: z.string().max(100).optional().nullable(),
  product: z.string().max(160).optional().nullable(),
  order_number: z.string().max(80).optional().nullable(),
  outstanding_amount: z.coerce.number().optional().nullable(),
  due_date: z.string().optional().nullable(),
  birthday: z.string().optional().nullable(),
  category: z.enum(CONTACT_CATEGORIES).default('New customers'),
  notes: z.string().max(2000).optional().nullable(),
  lead_status: z.enum(['new', 'contacted', 'interested', 'converted', 'lost']).optional(),
  assigned_to: z.string().uuid().optional().nullable(),
  tags: z.array(z.string()).optional(),
  custom_fields: z.record(z.string()).optional(),
  consented: z.boolean().optional(),
});

contactsRouter.get('/', requirePermission('manage_contacts'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const orgId = req.organizationId!;
    const search = String(req.query.search ?? '').trim();
    const category = String(req.query.category ?? '').trim();
    const assignedTo = String(req.query.assignedTo ?? '').trim();
    const leadStatus = String(req.query.leadStatus ?? '').trim();
    const supabase = getSupabaseAdmin();

    const rawLimit = Number(req.query.limit ?? 5000);
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 5000) : 5000;

    let query = supabase
      .from('contacts')
      .select(`
        *,
        contact_consents (consented, consent_date, consent_source),
        contact_opt_outs (opted_out_at, reason),
        contact_tags (tag),
        assignee:users!contacts_assigned_to_fkey (id, email, full_name)
      `)
      .eq('organization_id', orgId)
      .order('created_at', { ascending: false })
      .limit(limit);

    // Support Agents see their own assigned or created contacts; Admins/Managers see all
    if (req.roleName === 'Support Agent') {
      query = query.or(`assigned_to.eq.${req.user!.id},created_by.eq.${req.user!.id}`);
    } else if (assignedTo === 'unassigned') {
      query = query.is('assigned_to', null);
    } else if (assignedTo) {
      query = query.eq('assigned_to', assignedTo);
    }

    if (leadStatus && leadStatus !== 'All') query = query.eq('lead_status', leadStatus);
    if (category && category !== 'All') query = query.eq('category', category);
    if (search) {
      query = query.or(`customer_name.ilike.%${search}%,phone_number.ilike.%${search}%,company_name.ilike.%${search}%`);
    }

    const { data, error } = await query;
    if (error) throw new AppError(500, error.message);
    res.json({ contacts: data ?? [], categories: CONTACT_CATEGORIES });
  } catch (err) {
    next(err);
  }
});

contactsRouter.post('/', requirePermission('manage_contacts'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const orgId = req.organizationId!;
    const input = contactSchema.parse(req.body);
    const phone = normalizePhoneNumber(input.phone_number);
    if (!phone.valid) throw new AppError(400, phone.reason ?? 'Invalid phone number');

    const supabase = getSupabaseAdmin();
    const { data: contact, error } = await supabase
      .from('contacts')
      .insert({
        organization_id: orgId,
        customer_name: input.customer_name,
        phone_number: phone.normalized,
        company_name: input.company_name || null,
        email: input.email || null,
        city: input.city || null,
        product: input.product || null,
        order_number: input.order_number || null,
        outstanding_amount: input.outstanding_amount ?? null,
        due_date: input.due_date || null,
        birthday: input.birthday || null,
        category: input.category,
        notes: input.notes || null,
        lead_status: input.lead_status || 'new',
        assigned_to: input.assigned_to ?? (req.roleName === 'Support Agent' ? req.user!.id : null),
        created_by: req.user!.id,
      })
      .select()
      .single();

    if (error) {
      if (error.code === '23505') throw new AppError(409, `Contact with phone ${phone.normalized} already exists`);
      throw new AppError(500, error.message);
    }

    if (input.tags?.length) {
      await supabase.from('contact_tags').insert(
        input.tags.map((tag) => ({ organization_id: orgId, contact_id: contact.id, tag }))
      );
    }

    if (input.custom_fields) {
      const entries = Object.entries(input.custom_fields).map(([field_key, field_value]) => ({
        organization_id: orgId,
        contact_id: contact.id,
        field_key,
        field_value,
      }));
      if (entries.length) await supabase.from('contact_custom_fields').insert(entries);
    }

    if (input.consented) {
      await supabase.from('contact_consents').upsert({
        organization_id: orgId,
        contact_id: contact.id,
        consented: true,
        consent_source: 'manual_entry',
        consent_date: new Date().toISOString(),
        recorded_by: req.user!.id,
      });
    }

    await recordAuditLog({
      organizationId: orgId,
      actorUserId: req.user!.id,
      action: 'contact.created',
      resourceType: 'contact',
      resourceId: contact.id,
      ipAddress: req.ip,
    });

    res.status(201).json({ contact });
  } catch (err) {
    next(err);
  }
});

contactsRouter.get('/export', requirePermission('manage_contacts'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const orgId = req.organizationId!;
    const format = req.query.format === 'csv' ? 'csv' : 'xlsx';
    const supabase = getSupabaseAdmin();

    const { data, error } = await supabase
      .from('contacts')
      .select('customer_name, phone_number, company_name, email, city, product, order_number, outstanding_amount, due_date, category, notes')
      .eq('organization_id', orgId)
      .order('customer_name');

    if (error) throw new AppError(500, error.message);

    const ws = XLSX.utils.json_to_sheet(data ?? []);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Contacts');

    if (format === 'csv') {
      const csv = XLSX.utils.sheet_to_csv(ws);
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename="hindustan-connect-contacts.csv"');
      res.send(csv);
      return;
    }

    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="hindustan-connect-contacts.xlsx"');
    res.send(buf);
  } catch (err) {
    next(err);
  }
});

contactsRouter.get('/groups', requirePermission('manage_contacts'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('contact_groups')
      .select('*, contact_group_members(count)')
      .eq('organization_id', req.organizationId!)
      .order('name');
    if (error) throw new AppError(500, error.message);
    res.json({ groups: data ?? [] });
  } catch (err) {
    next(err);
  }
});

contactsRouter.post('/groups', requirePermission('manage_contacts'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const { name, description } = z.object({ name: z.string().min(1), description: z.string().optional() }).parse(req.body);
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('contact_groups')
      .insert({ organization_id: req.organizationId!, name, description: description ?? null })
      .select()
      .single();
    if (error) throw new AppError(500, error.message);
    res.status(201).json({ group: data });
  } catch (err) {
    next(err);
  }
});

contactsRouter.get('/:id', requirePermission('manage_contacts'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const orgId = req.organizationId!;
    const contactId = req.params.id;
    const supabase = getSupabaseAdmin();

    const [contactRes, messagesRes, schedulesRes] = await Promise.all([
      supabase
        .from('contacts')
        .select(`*, contact_consents (*), contact_opt_outs (*), contact_tags (id, tag), contact_custom_fields (id, field_key, field_value)`)
        .eq('organization_id', orgId)
        .eq('id', contactId)
        .single(),
      supabase
        .from('messages')
        .select('id, direction, body, status, created_at, sent_at, delivered_at, read_at')
        .eq('organization_id', orgId)
        .eq('contact_id', contactId)
        .order('created_at', { ascending: false })
        .limit(50),
      supabase
        .from('scheduled_jobs')
        .select('*')
        .eq('organization_id', orgId)
        .contains('payload', { contactId })
        .order('run_at', { ascending: true }),
    ]);

    if (contactRes.error || !contactRes.data) throw new AppError(404, 'Contact not found');
    res.json({
      contact: contactRes.data,
      messages: messagesRes.data ?? [],
      scheduledFollowUps: schedulesRes.data ?? [],
    });
  } catch (err) {
    next(err);
  }
});

contactsRouter.patch('/:id', requirePermission('manage_contacts'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const orgId = req.organizationId!;
    const contactId = req.params.id;
    const input = contactSchema.partial().parse(req.body);
    const supabase = getSupabaseAdmin();

    const updates: Record<string, unknown> = { ...input };
    delete updates.tags;
    delete updates.custom_fields;
    delete updates.consented;

    if (input.lead_status === 'converted') {
      updates.converted_at = new Date().toISOString();
    }

    if (input.phone_number) {
      const phone = normalizePhoneNumber(input.phone_number);
      if (!phone.valid) throw new AppError(400, phone.reason ?? 'Invalid phone');
      updates.phone_number = phone.normalized;
    }

    const { data: contact, error } = await supabase
      .from('contacts')
      .update(updates)
      .eq('organization_id', orgId)
      .eq('id', contactId)
      .select()
      .single();

    if (error || !contact) throw new AppError(404, 'Contact not found');

    if (input.lead_status !== undefined || input.assigned_to !== undefined) {
      void syncConversionsToTallyCrm(orgId, String(contactId));
    }

    if (input.tags) {
      await supabase.from('contact_tags').delete().eq('contact_id', contactId);
      if (input.tags.length) {
        await supabase.from('contact_tags').insert(
          input.tags.map((tag) => ({ organization_id: orgId, contact_id: contactId, tag }))
        );
      }
    }

    res.json({ contact });
  } catch (err) {
    next(err);
  }
});

contactsRouter.delete('/:id', requirePermission('manage_contacts'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const orgId = req.organizationId!;
    const supabase = getSupabaseAdmin();
    const { error } = await supabase.from('contacts').delete().eq('organization_id', orgId).eq('id', req.params.id);
    if (error) throw new AppError(500, error.message);

    await recordAuditLog({
      organizationId: orgId,
      actorUserId: req.user!.id,
      action: 'contact.deleted',
      resourceType: 'contact',
      resourceId: String(req.params.id),
      ipAddress: req.ip,
    });

    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

contactsRouter.post('/:id/consent', requirePermission('manage_contacts'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const orgId = req.organizationId!;
    const contactId = req.params.id;
    const { consented, source, notes } = z
      .object({ consented: z.boolean(), source: z.string().default('explicit_form'), notes: z.string().optional() })
      .parse(req.body);

    const supabase = getSupabaseAdmin();
    const { error } = await supabase.from('contact_consents').upsert(
      {
        organization_id: orgId,
        contact_id: contactId,
        consented,
        consent_source: source,
        consent_date: consented ? new Date().toISOString() : null,
        recorded_by: req.user!.id,
        notes: notes ?? null,
      },
      { onConflict: 'contact_id' }
    );
    if (error) throw new AppError(500, error.message);

    if (consented) await supabase.from('contact_opt_outs').delete().eq('contact_id', contactId);
    res.json({ updated: true, consented });
  } catch (err) {
    next(err);
  }
});

contactsRouter.post('/:id/opt-out', requirePermission('manage_contacts'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const orgId = req.organizationId!;
    const contactId = req.params.id;
    const { reason } = z.object({ reason: z.string().optional() }).parse(req.body ?? {});
    const supabase = getSupabaseAdmin();

    const { error } = await supabase.from('contact_opt_outs').upsert(
      {
        organization_id: orgId,
        contact_id: contactId,
        opted_out_at: new Date().toISOString(),
        reason: reason ?? 'Customer opted out',
      },
      { onConflict: 'contact_id' }
    );
    if (error) throw new AppError(500, error.message);
    res.json({ optedOut: true });
  } catch (err) {
    next(err);
  }
});

contactsRouter.post('/distribute', requirePermission('manage_team'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const orgId = req.organizationId!;
    const { employeeIds, onlyUnassigned } = z
      .object({
        employeeIds: z.array(z.string().uuid()).min(1),
        onlyUnassigned: z.boolean().default(true),
      })
      .parse(req.body);

    const supabase = getSupabaseAdmin();
    let query = supabase
      .from('contacts')
      .select('id')
      .eq('organization_id', orgId)
      .order('created_at', { ascending: true });

    if (onlyUnassigned) {
      query = query.is('assigned_to', null);
    }

    const { data: contacts, error } = await query;
    if (error) throw new AppError(500, error.message);

    const list = contacts ?? [];
    const buckets = new Map<string, string[]>(employeeIds.map((id) => [id, []]));

    list.forEach((c, idx) => {
      const targetEmp = employeeIds[idx % employeeIds.length];
      buckets.get(targetEmp)!.push(c.id);
    });

    const summary: Record<string, number> = {};
    for (const [empId, contactIds] of buckets.entries()) {
      summary[empId] = contactIds.length;
      if (contactIds.length > 0) {
        // Batch updates in chunks of 200 to stay well within query limits
        for (let i = 0; i < contactIds.length; i += 200) {
          const chunk = contactIds.slice(i, i + 200);
          await supabase
            .from('contacts')
            .update({ assigned_to: empId })
            .eq('organization_id', orgId)
            .in('id', chunk);
        }
      }
    }

    await recordAuditLog({
      organizationId: orgId,
      actorUserId: req.user!.id,
      action: 'contacts.distributed',
      resourceType: 'contact',
      metadata: { totalDistributed: list.length, employeeCount: employeeIds.length, summary },
      ipAddress: req.ip,
    });

    void syncConversionsToTallyCrm(orgId);

    res.json({ totalDistributed: list.length, distribution: summary });
  } catch (err) {
    next(err);
  }
});

contactsRouter.post('/bulk-consent', requirePermission('manage_contacts'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const orgId = req.organizationId!;
    const { contactIds, confirmExplicitConsent } = z
      .object({
        contactIds: z.array(z.string().uuid()).optional(),
        confirmExplicitConsent: z.boolean(),
      })
      .parse(req.body ?? {});

    if (!confirmExplicitConsent) {
      throw new AppError(400, 'Explicit consent confirmation is required');
    }

    const supabase = getSupabaseAdmin();

    // Fetch target contacts and exclude any who have opted out
    let contactsQuery = supabase.from('contacts').select('id').eq('organization_id', orgId);
    if (contactIds && contactIds.length > 0) {
      contactsQuery = contactsQuery.in('id', contactIds);
    }

    const [{ data: contacts, error: cErr }, { data: optOuts }] = await Promise.all([
      contactsQuery,
      supabase.from('contact_opt_outs').select('contact_id').eq('organization_id', orgId),
    ]);

    if (cErr) throw new AppError(500, cErr.message);

    const optedOutSet = new Set((optOuts ?? []).map((o) => o.contact_id));
    const eligibleIds = (contacts ?? []).map((c) => c.id).filter((id) => !optedOutSet.has(id));

    if (eligibleIds.length > 0) {
      const now = new Date().toISOString();
      const rows = eligibleIds.map((contactId) => ({
        organization_id: orgId,
        contact_id: contactId,
        consented: true,
        consent_source: 'bulk_admin_verified',
        consent_date: now,
        recorded_by: req.user!.id,
      }));

      const { error: upsertErr } = await supabase
        .from('contact_consents')
        .upsert(rows, { onConflict: 'contact_id' });
      if (upsertErr) throw new AppError(500, upsertErr.message);
    }

    await recordAuditLog({
      organizationId: orgId,
      actorUserId: req.user!.id,
      action: 'contact.bulk_consent_recorded',
      resourceType: 'contact',
      metadata: { updatedCount: eligibleIds.length, skippedOptOuts: optedOutSet.size },
      ipAddress: req.ip,
    });

    res.json({ updatedCount: eligibleIds.length, skippedOptOuts: optedOutSet.size });
  } catch (err) {
    next(err);
  }
});

contactsRouter.post('/merge', requirePermission('manage_contacts'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const orgId = req.organizationId!;
    const { primaryId, duplicateId } = z.object({ primaryId: z.string().uuid(), duplicateId: z.string().uuid() }).parse(req.body);
    if (primaryId === duplicateId) throw new AppError(400, 'Cannot merge a contact with itself');
    const supabase = getSupabaseAdmin();

    await supabase.from('messages').update({ contact_id: primaryId }).eq('organization_id', orgId).eq('contact_id', duplicateId);
    await supabase.from('contacts').delete().eq('organization_id', orgId).eq('id', duplicateId);

    await recordAuditLog({
      organizationId: orgId,
      actorUserId: req.user!.id,
      action: 'contact.merged',
      resourceType: 'contact',
      resourceId: primaryId,
      metadata: { mergedDuplicateId: duplicateId },
    });

    res.json({ merged: true, primaryId });
  } catch (err) {
    next(err);
  }
});
