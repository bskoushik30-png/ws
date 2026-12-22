import { getSupabaseAdmin } from '../config/supabase.js';
import { renderTemplateBody } from './template.service.js';
import { sendOutboundMessage } from './messaging.service.js';

interface WorkflowCondition {
  type: string;
  value?: string;
}

interface WorkflowAction {
  type: string;
  value?: string;
}

export async function handleInboundAutomation(input: {
  organizationId: string;
  contactId: string;
  conversationId: string;
  inboundMessageId: string;
  messageBody: string;
}): Promise<void> {
  const supabase = getSupabaseAdmin();

  // 1. Respect emergency stop
  const { data: org } = await supabase
    .from('organizations')
    .select('emergency_stop')
    .eq('id', input.organizationId)
    .single();
  if (org?.emergency_stop) return;

  // 2. Never auto-reply to opted-out contacts
  const { data: optOut } = await supabase
    .from('contact_opt_outs')
    .select('id')
    .eq('organization_id', input.organizationId)
    .eq('contact_id', input.contactId)
    .maybeSingle();
  if (optOut) return;

  // 3. Fetch active inbound workflows
  const { data: workflows } = await supabase
    .from('automation_workflows')
    .select('*')
    .eq('organization_id', input.organizationId)
    .eq('trigger_type', 'new_incoming_message')
    .eq('is_active', true);

  if (!workflows?.length) {
    console.log(`[Automation] No active 'new_incoming_message' workflows for org ${input.organizationId}`);
    return;
  }

  console.log(`[Automation] Evaluating ${workflows.length} active workflow(s) for inbound message: "${input.messageBody.slice(0, 60)}"`);

  const [{ data: contact }, { data: settings }] = await Promise.all([
    supabase.from('contacts').select('*').eq('id', input.contactId).single(),
    supabase
      .from('organization_settings')
      .select('business_name')
      .eq('organization_id', input.organizationId)
      .maybeSingle(),
  ]);

  const bodyLower = input.messageBody.toLowerCase();
  const businessName = settings?.business_name || 'Hindustan Saw Mill';

  for (const wf of workflows) {
    const conditions = (wf.conditions ?? []) as WorkflowCondition[];
    const actions = (wf.actions ?? []) as WorkflowAction[];

    // Check keyword condition if configured
    const kwCondition = conditions.find((c) => c.type === 'message_contains_keyword');
    if (kwCondition?.value) {
      const keywords = kwCondition.value
        .split(',')
        .map((k) => k.trim().toLowerCase())
        .filter(Boolean);
      const matched = keywords.some((kw) => bodyLower.includes(kw));
      if (!matched) continue;
    }

    // Check consent condition if explicitly required
    const requireConsent = conditions.some((c) => c.type === 'customer_consent_verified');

    // Prevent infinite reply loops: skip if this workflow executed for this contact within last 60s
    const sixtySecondsAgo = new Date(Date.now() - 60_000).toISOString();
    const { data: recentExec } = await supabase
      .from('workflow_executions')
      .select('id')
      .eq('workflow_id', wf.id)
      .eq('contact_id', input.contactId)
      .gte('created_at', sixtySecondsAgo)
      .limit(1);

    if (recentExec && recentExec.length > 0) continue;

    // Deduplicate per inbound message
    const dedupKey = `inbound:${input.inboundMessageId}`;
    const { data: execRow, error: execErr } = await supabase
      .from('workflow_executions')
      .insert({
        organization_id: input.organizationId,
        workflow_id: wf.id,
        contact_id: input.contactId,
        dedup_key: dedupKey,
        status: 'running',
      })
      .select('id')
      .single();

    if (execErr || !execRow) continue;

    try {
      const replyAction = actions.find((a) => a.type === 'send_eligible_message');
      if (replyAction?.value) {
        const displayName =
          contact?.customer_name && !contact.customer_name.startsWith('+')
            ? contact.customer_name
            : 'there';
        const rendered = renderTemplateBody(replyAction.value, {
          customer_name: displayName,
          company_name: contact?.company_name || '',
          product: contact?.product || '',
          business_name: businessName,
          city: contact?.city || '',
        });

        const sentMsg = await sendOutboundMessage({
          organizationId: input.organizationId,
          contactId: input.contactId,
          conversationId: input.conversationId,
          body: rendered.rendered,
          idempotencyKey: `wf:${wf.id}:${dedupKey}`,
          bypassConsentCheck: !requireConsent,
        });
        if (sentMsg?.status === 'failed') {
          throw new Error(sentMsg.error_description || 'WhatsApp send failed');
        }
        console.log(`[Automation] Sent auto-reply for workflow "${wf.name}" to contact ${input.contactId}`);
      } else {
        console.log(`[Automation] Workflow "${wf.name}" has no reply text configured`);
      }

      await supabase
        .from('workflow_executions')
        .update({ status: 'completed', result: { replied: Boolean(replyAction?.value) } })
        .eq('id', execRow.id);
    } catch (err) {
      await supabase
        .from('workflow_executions')
        .update({
          status: 'failed',
          error_message: err instanceof Error ? err.message : 'Automation execution failed',
        })
        .eq('id', execRow.id);
    }
  }
}
