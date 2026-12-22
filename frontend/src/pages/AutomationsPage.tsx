import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Workflow, ArrowRight, Plus, Power, Trash2 } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/components/ui/Toast';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/common/EmptyState';

interface Automation {
  id: string;
  name: string;
  trigger_type: string;
  conditions: Array<{ type: string; value?: string }>;
  actions: Array<{ type: string; value?: string }>;
  is_active: boolean;
}

const TRIGGERS = [
  { value: 'order_status_changed', label: 'Order Status Changed' },
  { value: 'payment_due_date', label: 'Payment Due Date Arrives' },
  { value: 'new_incoming_message', label: 'New Incoming Message' },
  { value: 'new_spreadsheet_row', label: 'New Authorized Spreadsheet Row' },
  { value: 'customer_birthday', label: 'Customer Birthday' },
  { value: 'scheduled_follow_up', label: 'Scheduled Follow-Up' },
];

export function AutomationsPage() {
  const { activeOrg } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();

  const [name, setName] = useState('');
  const [triggerType, setTriggerType] = useState('new_incoming_message');
  const [conditionType, setConditionType] = useState('message_contains_keyword');
  const [keyword, setKeyword] = useState('price, rate, quote');
  const [actionType, setActionType] = useState('send_eligible_message');
  const [replyText, setReplyText] = useState(
    'Hello {{customer_name}}, thank you for contacting {{business_name}}! Our team will share the latest timber rates with you shortly.'
  );

  const workflowsQuery = useQuery({
    queryKey: ['automations', activeOrg?.organization_id],
    queryFn: () => apiRequest<{ workflows: Automation[] }>('/automations'),
    enabled: Boolean(activeOrg?.organization_id),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiRequest('/automations', {
        method: 'POST',
        body: JSON.stringify({
          name,
          trigger_type: triggerType,
          conditions: [{ type: conditionType, value: conditionType === 'message_contains_keyword' ? keyword : undefined }],
          actions: [{ type: actionType, value: actionType === 'send_eligible_message' ? replyText : undefined }],
          is_active: true,
        }),
      }),
    onSuccess: () => {
      toast({ title: 'Automation workflow created', type: 'success' });
      setName('');
      qc.invalidateQueries({ queryKey: ['automations'] });
    },
    onError: (err: Error) => toast({ title: 'Error', description: err.message, type: 'error' }),
  });

  const toggleMutation = useMutation({
    mutationFn: (w: Automation) =>
      apiRequest(`/automations/${w.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: !w.is_active }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['automations'] }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/automations/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['automations'] }),
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Automation Workflow Builder</h1>
        <p className="text-sm text-stone-500">
          Visual Trigger → Condition → Action workflows with infinite-loop & duplicate execution guards
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Build Workflow</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <Input
            placeholder="Workflow Name (e.g. Order Ready Notification)"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="max-w-md"
          />

          <div className="flex flex-col items-stretch gap-3 lg:flex-row lg:items-center">
            <div className="flex-1 rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 dark:border-emerald-900 dark:bg-emerald-950/30">
              <p className="text-[11px] font-semibold uppercase text-emerald-800 dark:text-emerald-300">1. Trigger</p>
              <select
                value={triggerType}
                onChange={(e) => setTriggerType(e.target.value)}
                className="mt-2 h-9 w-full rounded-lg border border-stone-200 bg-white px-2.5 text-xs dark:border-stone-700 dark:bg-stone-900"
              >
                {TRIGGERS.map((t) => (
                  <option key={t.value} value={t.value}>{t.label}</option>
                ))}
              </select>
            </div>

            <ArrowRight className="hidden h-5 w-5 text-stone-400 lg:block shrink-0" />

            <div className="flex-1 rounded-2xl border border-sky-200 bg-sky-50/60 p-4 dark:border-sky-900 dark:bg-sky-950/30">
              <p className="text-[11px] font-semibold uppercase text-sky-800 dark:text-sky-300">2. Condition</p>
              <select
                value={conditionType}
                onChange={(e) => setConditionType(e.target.value)}
                className="mt-2 h-9 w-full rounded-lg border border-stone-200 bg-white px-2.5 text-xs dark:border-stone-700 dark:bg-stone-900"
              >
                <option value="message_contains_keyword">Message Contains Keyword</option>
                <option value="customer_consent_verified">Verify Customer Consent & Not Opted Out</option>
                <option value="within_business_hours">Within Business Hours (IST)</option>
                <option value="customer_group">Customer Group Match</option>
              </select>
              {conditionType === 'message_contains_keyword' && (
                <Input
                  className="mt-2 h-8 text-xs"
                  placeholder="Keywords (comma-separated, e.g. price, rate)"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                />
              )}
            </div>

            <ArrowRight className="hidden h-5 w-5 text-stone-400 lg:block shrink-0" />

            <div className="flex-1 rounded-2xl border border-amber-200 bg-amber-50/60 p-4 dark:border-amber-900 dark:bg-amber-950/30">
              <p className="text-[11px] font-semibold uppercase text-amber-800 dark:text-amber-300">3. Action</p>
              <select
                value={actionType}
                onChange={(e) => setActionType(e.target.value)}
                className="mt-2 h-9 w-full rounded-lg border border-stone-200 bg-white px-2.5 text-xs dark:border-stone-700 dark:bg-stone-900"
              >
                <option value="send_eligible_message">Send Automated WhatsApp Reply</option>
                <option value="create_follow_up_task">Create Follow-Up Task</option>
                <option value="assign_employee">Assign Employee</option>
                <option value="add_contact_tag">Add Contact Tag</option>
                <option value="update_spreadsheet">Update Google Spreadsheet</option>
              </select>
              {actionType === 'send_eligible_message' && (
                <textarea
                  rows={2}
                  className="mt-2 w-full rounded-lg border border-stone-200 bg-white p-2 text-xs dark:border-stone-700 dark:bg-stone-900"
                  placeholder="Automated reply text (supports {{customer_name}}, {{business_name}})"
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                />
              )}
            </div>
          </div>

          <Button onClick={() => createMutation.mutate()} disabled={!name.trim() || createMutation.isPending}>
            <Plus className="h-4 w-4" /> Save Workflow
          </Button>
        </CardContent>
      </Card>

      {(workflowsQuery.data?.workflows ?? []).length === 0 ? (
        <EmptyState icon={Workflow} title="No automation workflows" description="Create a Trigger → Condition → Action workflow above." />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {(workflowsQuery.data?.workflows ?? []).map((w) => (
            <Card key={w.id} className="p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="font-semibold">{w.name}</h4>
                <Badge variant={w.is_active ? 'success' : 'default'}>
                  {w.is_active ? 'Active' : 'Inactive'}
                </Badge>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-stone-600 dark:text-stone-400">
                <Badge variant="outline">{w.trigger_type}</Badge>
                <ArrowRight className="h-3 w-3" />
                <Badge variant="outline">{w.conditions?.[0]?.type || 'consent'}</Badge>
                <ArrowRight className="h-3 w-3" />
                <Badge variant="outline">{w.actions?.[0]?.type || 'action'}</Badge>
              </div>
              <div className="flex gap-2 pt-2">
                <Button size="sm" variant="outline" onClick={() => toggleMutation.mutate(w)}>
                  <Power className="h-3.5 w-3.5" /> {w.is_active ? 'Disable' : 'Enable'}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => deleteMutation.mutate(w.id)}>
                  <Trash2 className="h-3.5 w-3.5 text-red-600" />
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
