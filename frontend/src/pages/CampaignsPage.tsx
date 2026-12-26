import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Megaphone, Plus, CheckCircle2, PauseCircle, PlayCircle, XCircle, Download, AlertTriangle } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/components/ui/Toast';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { StatusBadge } from '@/components/common/StatusBadge';
import { EmptyState } from '@/components/common/EmptyState';

interface Campaign {
  id: string;
  name: string;
  purpose?: string;
  status: string;
  total_recipients: number;
  excluded_count: number;
  sent_count: number;
  delivered_count: number;
  failed_count: number;
  message_templates?: { name: string };
}

export function CampaignsPage() {
  const { activeOrg } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();

  const [wizardOpen, setWizardOpen] = useState(false);
  const [step, setStep] = useState(1);
  const [name, setName] = useState('');
  const [purpose, setPurpose] = useState('');
  const [selectedContacts, setSelectedContacts] = useState<string[]>([]);
  const [templateId, setTemplateId] = useState('');
  const [scheduledAt, setScheduledAt] = useState('');
  const [createdCampaign, setCreatedCampaign] = useState<{
    campaign: Campaign;
    recipients: Array<{ contact_id: string; rendered_body: string; status: string; exclusion_reason?: string }>;
  } | null>(null);

  const campaignsQuery = useQuery({
    queryKey: ['campaigns', activeOrg?.organization_id],
    queryFn: () => apiRequest<{ campaigns: Campaign[] }>('/campaigns'),
    enabled: Boolean(activeOrg?.organization_id),
  });

  const waStatusQuery = useQuery({
    queryKey: ['whatsapp-status-campaign', activeOrg?.organization_id],
    queryFn: () => apiRequest<{ liveStatus: { state: string } }>('/whatsapp/status'),
    enabled: Boolean(activeOrg?.organization_id),
    refetchInterval: 10000,
  });
  const waState = waStatusQuery.data?.liveStatus?.state;
  const isWaConnected = waState === 'connected';
  const waStatusLoaded = waStatusQuery.isSuccess;

  const contactsQuery = useQuery({
    queryKey: ['contacts-campaign', activeOrg?.organization_id],
    queryFn: () => apiRequest<{ contacts: Array<{ id: string; customer_name: string; phone_number: string }> }>('/contacts'),
    enabled: wizardOpen,
  });

  const templatesQuery = useQuery({
    queryKey: ['templates-campaign', activeOrg?.organization_id],
    queryFn: () => apiRequest<{ templates: Array<{ id: string; name: string; body: string }> }>('/templates'),
    enabled: wizardOpen,
  });

  const createDraftMutation = useMutation({
    mutationFn: async () => {
      if (!name.trim()) throw new Error('Please enter a campaign name in Step 1');
      if (selectedContacts.length === 0) throw new Error('Please select at least 1 contact in Step 2');
      if (!templateId) throw new Error('Please select a message template in Step 3');
      return apiRequest<NonNullable<typeof createdCampaign>>('/campaigns', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          purpose,
          templateId,
          contactIds: selectedContacts,
          scheduledAt: scheduledAt ? new Date(scheduledAt).toISOString() : null,
        }),
      });
    },
    onSuccess: (res) => {
      setCreatedCampaign(res);
      setStep(5);
      qc.invalidateQueries({ queryKey: ['campaigns'] });
    },
    onError: (err: Error) => toast({ title: 'Error', description: err.message, type: 'error' }),
  });

  const approveMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/campaigns/${id}/approve`, { method: 'POST' }),
    onSuccess: () => {
      if (waStatusLoaded && !isWaConnected) {
        toast({
          title: 'Campaign approved — WhatsApp is disconnected',
          description: 'Link your WhatsApp account so messages can be delivered.',
          type: 'info',
        });
      } else {
        toast({ title: 'Campaign approved and dispatched', type: 'success' });
      }
      setWizardOpen(false);
      setStep(1);
      setCreatedCampaign(null);
      qc.invalidateQueries({ queryKey: ['campaigns'] });
    },
    onError: (err: Error) => toast({ title: 'Approval failed', description: err.message, type: 'error' }),
  });

  const actionMutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'pause' | 'resume' | 'cancel' }) =>
      apiRequest<{ status: string; waitingForConnection?: boolean }>(`/campaigns/${id}/${action}`, { method: 'POST' }),
    onSuccess: (res, vars) => {
      if (vars.action === 'resume') {
        toast({
          title: res.waitingForConnection ? 'Queued — waiting for WhatsApp connection' : 'Campaign resumed',
          description: res.waitingForConnection
            ? 'Pending recipients will send automatically once WhatsApp reconnects.'
            : 'Sending remaining pending recipients now.',
          type: res.waitingForConnection ? 'info' : 'success',
        });
      }
      qc.invalidateQueries({ queryKey: ['campaigns'] });
    },
    onError: (err: Error) => toast({ title: 'Action failed', description: err.message, type: 'error' }),
  });

  const exportReport = async (id: string) => {
    const res = await apiRequest<Response>(`/campaigns/${id}/export`);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `campaign-${id}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Campaigns</h1>
          <p className="text-sm text-stone-500">
            Consent-guarded campaigns with personalized previews & mandatory administrator approval
          </p>
        </div>
        <Button
          size="sm"
          onClick={() => {
            const nextOpen = !wizardOpen;
            setWizardOpen(nextOpen);
            setStep(1);
            if (nextOpen && waStatusLoaded && !isWaConnected) {
              toast({
                title: 'WhatsApp is not connected',
                description: 'Please link your WhatsApp account before sending. Scheduled campaigns will wait until connected.',
                type: 'error',
              });
            }
          }}
        >
          <Plus className="h-4 w-4" /> New Campaign
        </Button>
      </div>

      {wizardOpen && (
        <Card>
          <CardHeader>
            <CardTitle>7-Step Campaign Wizard — Step {step} of 7</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {waStatusLoaded && !isWaConnected && (
              <div className="flex flex-col gap-3 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-amber-950 sm:flex-row sm:items-center sm:justify-between dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                <div className="flex items-start gap-2.5 text-xs">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" />
                  <div>
                    <p className="font-semibold">WhatsApp is currently disconnected ({waState?.replace('_', ' ') || 'disconnected'})</p>
                    <p className="mt-0.5 opacity-90">
                      Link your WhatsApp account before launching immediately. Scheduled campaigns will stay queued and auto-send once connected.
                    </p>
                  </div>
                </div>
                <Link to="/whatsapp" className="shrink-0">
                  <Button size="sm" variant="outline">Connect WhatsApp</Button>
                </Link>
              </div>
            )}
            {step === 1 && (
              <div className="space-y-3">
                <Input placeholder="Campaign Name (e.g. Teak Arrival Notice)" value={name} onChange={(e) => setName(e.target.value)} />
                <Input placeholder="Campaign Purpose" value={purpose} onChange={(e) => setPurpose(e.target.value)} />
                <Button onClick={() => setStep(2)} disabled={!name.trim()}>Next: Select Contacts</Button>
              </div>
            )}

            {step === 2 && (() => {
              const allContacts = contactsQuery.data?.contacts ?? [];
              const allSelected = allContacts.length > 0 && selectedContacts.length === allContacts.length;
              return (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs text-stone-500">
                      Select contacts (unconsented or opted-out contacts will be automatically excluded):
                    </p>
                    <label className="flex items-center gap-1.5 text-xs font-medium text-emerald-800 cursor-pointer shrink-0 dark:text-emerald-300">
                      <input
                        type="checkbox"
                        checked={allSelected}
                        onChange={(e) =>
                          setSelectedContacts(e.target.checked ? allContacts.map((c) => c.id) : [])
                        }
                      />
                      {allSelected ? 'Deselect All' : `Select All (${allContacts.length})`}
                    </label>
                  </div>
                  <div className="max-h-48 overflow-y-auto space-y-1.5 rounded-xl border border-stone-200 p-3 dark:border-stone-800">
                    {allContacts.map((c) => (
                      <label key={c.id} className="flex items-center gap-2 text-xs">
                        <input
                          type="checkbox"
                          checked={selectedContacts.includes(c.id)}
                          onChange={(e) =>
                            setSelectedContacts((prev) =>
                              e.target.checked ? [...prev, c.id] : prev.filter((x) => x !== c.id)
                            )
                          }
                        />
                        <span>{c.customer_name}</span>
                        <span className="text-stone-400 font-mono">{c.phone_number}</span>
                      </label>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <Button variant="outline" onClick={() => setStep(1)}>Back</Button>
                    <Button onClick={() => setStep(3)} disabled={selectedContacts.length === 0}>
                      Next: Choose Template ({selectedContacts.length})
                    </Button>
                  </div>
                </div>
              );
            })()}

            {step === 3 && (
              <div className="space-y-3">
                <select
                  value={templateId}
                  onChange={(e) => setTemplateId(e.target.value)}
                  className="h-9 w-full rounded-lg border border-stone-200 bg-white px-3 text-sm dark:border-stone-700 dark:bg-stone-900"
                >
                  <option value="">Select message template...</option>
                  {(templatesQuery.data?.templates ?? []).map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
                <div className="flex gap-2">
                  <Button variant="outline" onClick={() => setStep(2)}>Back</Button>
                  <Button onClick={() => setStep(4)} disabled={!templateId}>Next: Schedule Option</Button>
                </div>
              </div>
            )}

            {step === 4 && (
              <div className="space-y-3">
                <label className="block text-xs font-medium">
                  Schedule Date & Time (leave completely blank to send immediately upon approval)
                </label>
                <div className="flex items-center gap-2">
                  <Input type="datetime-local" value={scheduledAt} onChange={(e) => setScheduledAt(e.target.value)} />
                  {scheduledAt && (
                    <Button type="button" variant="outline" size="sm" onClick={() => setScheduledAt('')}>
                      Clear (Send Now)
                    </Button>
                  )}
                </div>
                <div className="flex gap-2">
                  <Button variant="outline" onClick={() => setStep(3)}>Back</Button>
                  <Button onClick={() => createDraftMutation.mutate()} disabled={createDraftMutation.isPending}>
                    Generate Previews & Review Exclusions
                  </Button>
                </div>
              </div>
            )}

            {step >= 5 && createdCampaign && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="rounded-xl bg-emerald-50 p-3 dark:bg-emerald-950/40">
                    <p>Eligible Recipients</p>
                    <p className="text-xl font-bold">{createdCampaign.campaign.total_recipients}</p>
                  </div>
                  <div className="rounded-xl bg-amber-50 p-3 dark:bg-amber-950/40">
                    <p>Excluded (No Consent / Opted Out / Missing Vars)</p>
                    <p className="text-xl font-bold">{createdCampaign.campaign.excluded_count}</p>
                  </div>
                </div>

                <div className="max-h-44 overflow-y-auto space-y-2 rounded-xl border border-stone-200 p-3 text-xs dark:border-stone-800">
                  {createdCampaign.recipients.slice(0, 10).map((r, i) => (
                    <div key={i} className="border-b border-stone-100 pb-2 last:border-0 dark:border-stone-800">
                      <StatusBadge status={r.status} />
                      {r.exclusion_reason && <span className="ml-2 text-red-600">{r.exclusion_reason}</span>}
                      <p className="mt-1 text-stone-600 dark:text-stone-400">{r.rendered_body}</p>
                    </div>
                  ))}
                </div>

                <div className="flex gap-2">
                  <Button
                    onClick={() => approveMutation.mutate(createdCampaign.campaign.id)}
                    disabled={approveMutation.isPending || createdCampaign.campaign.total_recipients === 0}
                  >
                    <CheckCircle2 className="h-4 w-4" /> Explicit Admin Approval & Launch
                  </Button>
                  <Button variant="outline" onClick={() => setWizardOpen(false)}>Save as Draft</Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {(campaignsQuery.data?.campaigns ?? []).length === 0 ? (
        <EmptyState icon={Megaphone} title="No campaigns yet" description="Create a consent-verified campaign using the wizard above." />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {(campaignsQuery.data?.campaigns ?? []).map((c) => (
            <Card key={c.id} className="p-5 space-y-3">
              <div className="flex items-start justify-between">
                <div>
                  <h4 className="font-semibold">{c.name}</h4>
                  <p className="text-xs text-stone-500">{c.message_templates?.name}</p>
                </div>
                <StatusBadge status={c.status} />
              </div>
              <div className="grid grid-cols-4 gap-2 text-center text-xs rounded-xl bg-stone-50 p-2.5 dark:bg-stone-800/60">
                <div><p className="text-stone-400">Eligible</p><p className="font-bold">{c.total_recipients}</p></div>
                <div><p className="text-stone-400">Excluded</p><p className="font-bold">{c.excluded_count}</p></div>
                <div><p className="text-stone-400">Sent</p><p className="font-bold">{c.sent_count}</p></div>
                <div><p className="text-stone-400">Failed</p><p className="font-bold">{c.failed_count}</p></div>
              </div>
              <div className="flex flex-wrap gap-2">
                {c.status === 'draft' && (
                  <Button size="sm" onClick={() => approveMutation.mutate(c.id)}>
                    <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                  </Button>
                )}
                {c.status === 'running' && (
                  <Button size="sm" variant="outline" onClick={() => actionMutation.mutate({ id: c.id, action: 'pause' })}>
                    <PauseCircle className="h-3.5 w-3.5" /> Pause
                  </Button>
                )}
                {c.status === 'paused' && (
                  <Button size="sm" onClick={() => actionMutation.mutate({ id: c.id, action: 'resume' })} disabled={actionMutation.isPending}>
                    <PlayCircle className="h-3.5 w-3.5" /> Resume
                  </Button>
                )}
                {['draft', 'scheduled', 'paused'].includes(c.status) && (
                  <Button size="sm" variant="ghost" onClick={() => actionMutation.mutate({ id: c.id, action: 'cancel' })}>
                    <XCircle className="h-3.5 w-3.5 text-red-600" /> Cancel
                  </Button>
                )}
                <Button size="sm" variant="outline" onClick={() => exportReport(c.id)}>
                  <Download className="h-3.5 w-3.5" /> CSV Report
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
