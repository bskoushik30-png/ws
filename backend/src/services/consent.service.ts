import { getSupabaseAdmin } from '../config/supabase.js';

export interface ConsentCheckResult {
  eligible: boolean;
  reason?: string;
}

export function evaluateEligibility(
  consented: boolean | undefined,
  optedOut: boolean | undefined
): ConsentCheckResult {
  if (optedOut) {
    return { eligible: false, reason: 'Contact has opted out' };
  }
  if (!consented) {
    return { eligible: false, reason: 'No recorded customer consent' };
  }
  return { eligible: true };
}

export async function checkContactMessagingEligibility(
  organizationId: string,
  contactId: string
): Promise<ConsentCheckResult> {
  const supabase = getSupabaseAdmin();

  const [consentRes, optOutRes] = await Promise.all([
    supabase
      .from('contact_consents')
      .select('consented')
      .eq('organization_id', organizationId)
      .eq('contact_id', contactId)
      .maybeSingle(),
    supabase
      .from('contact_opt_outs')
      .select('id')
      .eq('organization_id', organizationId)
      .eq('contact_id', contactId)
      .maybeSingle(),
  ]);

  return evaluateEligibility(consentRes.data?.consented, Boolean(optOutRes.data));
}
