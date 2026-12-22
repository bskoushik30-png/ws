import { env } from '../config/env.js';
import { getSupabaseAdmin } from '../config/supabase.js';

export async function syncConversionsToTallyCrm(
  organizationId: string,
  leadContactId?: string
): Promise<{ synced: boolean; reason?: string }> {
  if (!env.TALLYCRM_API_URL) {
    return { synced: false, reason: 'TALLYCRM_API_URL not configured' };
  }

  try {
    const supabase = getSupabaseAdmin();
    const [membersRes, contactsRes, waRes] = await Promise.all([
      supabase
        .from('organization_members')
        .select('user_id, users(id, email, full_name)')
        .eq('organization_id', organizationId)
        .eq('status', 'active'),
      supabase
        .from('contacts')
        .select('id, assigned_to, lead_status')
        .eq('organization_id', organizationId),
      supabase
        .from('whatsapp_connections')
        .select('user_id, phone_number')
        .eq('organization_id', organizationId),
    ]);

    const contacts = contactsRes.data ?? [];
    const waMap = new Map((waRes.data ?? []).map((w) => [w.user_id, w.phone_number]));

    const employees = (membersRes.data ?? []).map((m) => {
      const user = m.users as unknown as { id: string; email: string; full_name?: string } | null;
      const uid = m.user_id;
      const mine = contacts.filter((c) => c.assigned_to === uid);
      const totalAssigned = mine.length;
      const contactedCount = mine.filter((c) => c.lead_status === 'contacted').length;
      const interestedCount = mine.filter((c) => c.lead_status === 'interested').length;
      const convertedCount = mine.filter((c) => c.lead_status === 'converted').length;
      const lostCount = mine.filter((c) => c.lead_status === 'lost').length;
      const conversionRate = totalAssigned > 0 ? Math.round((convertedCount / totalAssigned) * 100) : 0;

      return {
        email: user?.email || 'unknown@local',
        fullName: user?.full_name || user?.email || 'Employee',
        whatsappPhone: waMap.get(uid) ?? null,
        totalAssigned,
        contactedCount,
        interestedCount,
        convertedCount,
        lostCount,
        conversionRate,
      };
    });

    let leadPayload: Record<string, unknown> | undefined;
    if (leadContactId) {
      const { data: c } = await supabase
        .from('contacts')
        .select('*, assignee:users!contacts_assigned_to_fkey(email, full_name)')
        .eq('id', leadContactId)
        .maybeSingle();

      if (c) {
        const assignee = c.assignee as unknown as { email?: string; full_name?: string } | null;
        leadPayload = {
          externalContactId: c.id,
          customerName: c.customer_name,
          phoneNumber: c.phone_number,
          companyName: c.company_name ?? null,
          city: c.city ?? null,
          product: c.product ?? null,
          employeeName: assignee?.full_name ?? null,
          employeeEmail: assignee?.email ?? null,
          leadStatus: c.lead_status || 'new',
          convertedAt: c.converted_at ?? null,
        };
      }
    }

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (env.TALLYCRM_WEBHOOK_SECRET) {
      headers['x-hindustan-webhook-secret'] = env.TALLYCRM_WEBHOOK_SECRET;
    }

    const res = await fetch(`${env.TALLYCRM_API_URL.replace(/\/$/, '')}/integrations/whatsapp-connect/sync`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ employees, lead: leadPayload }),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => res.statusText);
      return { synced: false, reason: `TallyCRM HTTP ${res.status}: ${text}` };
    }

    return { synced: true };
  } catch (err) {
    return { synced: false, reason: err instanceof Error ? err.message : 'TallyCRM unreachable' };
  }
}
