import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { OctagonAlert, Activity, Building2 } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/components/ui/Toast';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { StatusBadge } from '@/components/common/StatusBadge';

export function SettingsPage() {
  const { activeOrg, refreshProfile } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();

  const settingsQuery = useQuery({
    queryKey: ['settings', activeOrg?.organization_id],
    queryFn: () =>
      apiRequest<{
        organization: { emergency_stop: boolean };
        settings: {
          business_name: string;
          address: string;
          website: string;
          timezone: string;
          message_signature: string;
          data_retention_days: number;
        };
      }>('/settings'),
    enabled: Boolean(activeOrg?.organization_id),
  });

  const healthQuery = useQuery({
    queryKey: ['system-health', activeOrg?.organization_id],
    queryFn: () =>
      apiRequest<{
        backend: string;
        database: string;
        redis: string;
        whatsapp: string;
        queue: string;
        pendingJobs: number;
        failedJobs: number;
      }>('/settings/system-health'),
    enabled: Boolean(activeOrg?.organization_id),
    refetchInterval: 15000,
  });

  const [form, setForm] = useState({
    business_name: 'Hindustan Saw Mill',
    address: 'Mysuru, Karnataka',
    website: '',
    timezone: 'Asia/Kolkata',
    message_signature: '— Hindustan Saw Mill, Mysuru',
    data_retention_days: 365,
  });

  useEffect(() => {
    if (settingsQuery.data?.settings) {
      setForm({
        business_name: settingsQuery.data.settings.business_name || 'Hindustan Saw Mill',
        address: settingsQuery.data.settings.address || '',
        website: settingsQuery.data.settings.website || '',
        timezone: settingsQuery.data.settings.timezone || 'Asia/Kolkata',
        message_signature: settingsQuery.data.settings.message_signature || '',
        data_retention_days: settingsQuery.data.settings.data_retention_days || 365,
      });
    }
  }, [settingsQuery.data]);

  const saveMutation = useMutation({
    mutationFn: () => apiRequest('/settings', { method: 'PATCH', body: JSON.stringify(form) }),
    onSuccess: () => {
      toast({ title: 'Settings saved', type: 'success' });
      qc.invalidateQueries({ queryKey: ['settings'] });
    },
    onError: (err: Error) => toast({ title: 'Save failed', description: err.message, type: 'error' }),
  });

  const emergencyMutation = useMutation({
    mutationFn: (emergencyStop: boolean) =>
      apiRequest('/settings/emergency-stop', { method: 'POST', body: JSON.stringify({ emergencyStop }) }),
    onSuccess: () => {
      toast({ title: 'Emergency stop updated', type: 'info' });
      qc.invalidateQueries({ queryKey: ['settings'] });
      refreshProfile();
    },
  });

  const emergencyActive = settingsQuery.data?.organization?.emergency_stop ?? false;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Settings & System Health</h1>
        <p className="text-sm text-stone-500">
          Business customization, data retention, emergency stop, and live infrastructure health
        </p>
      </div>

      {/* Emergency Stop Control */}
      <Card className="border-red-200 bg-red-50/60 dark:border-red-900 dark:bg-red-950/30">
        <CardContent className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <OctagonAlert className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-bold text-red-900 dark:text-red-200">
                Emergency Stop Control
              </p>
              <p className="text-xs text-red-700 dark:text-red-300">
                Immediately pause all outgoing automated and campaign WhatsApp messages.
              </p>
            </div>
          </div>
          <Button
            variant={emergencyActive ? 'primary' : 'danger'}
            size="sm"
            onClick={() => emergencyMutation.mutate(!emergencyActive)}
          >
            {emergencyActive ? 'Resume Messaging' : 'Activate Emergency Stop'}
          </Button>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-emerald-700" /> Business Profile
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-medium">Business Name</label>
              <Input value={form.business_name} onChange={(e) => setForm({ ...form, business_name: e.target.value })} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Location / Address</label>
              <Input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Timezone</label>
              <Input value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Message Signature</label>
              <Input value={form.message_signature} onChange={(e) => setForm({ ...form, message_signature: e.target.value })} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Data Retention (Days)</label>
              <Input
                type="number"
                value={form.data_retention_days}
                onChange={(e) => setForm({ ...form, data_retention_days: Number(e.target.value) })}
              />
            </div>
            <Button onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending}>
              Save Profile
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-emerald-700" /> System Health Indicators
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {[
              ['Backend API', healthQuery.data?.backend ?? 'checking'],
              ['Supabase PostgreSQL', healthQuery.data?.database ?? 'checking'],
              ['Redis Cache & Broker', healthQuery.data?.redis ?? 'checking'],
              ['BullMQ Queue', healthQuery.data?.queue ?? 'checking'],
              ['WhatsApp Session', healthQuery.data?.whatsapp ?? 'disconnected'],
            ].map(([label, val]) => (
              <div key={label} className="flex items-center justify-between rounded-xl bg-stone-50 px-3.5 py-2.5 dark:bg-stone-800/60">
                <span className="text-xs font-medium">{label}</span>
                <StatusBadge status={String(val)} />
              </div>
            ))}
            <div className="grid grid-cols-2 gap-3 pt-2 text-xs">
              <div className="rounded-xl border border-stone-200 p-3 dark:border-stone-800">
                <p className="text-stone-500">Pending Jobs</p>
                <p className="text-lg font-bold">{healthQuery.data?.pendingJobs ?? 0}</p>
              </div>
              <div className="rounded-xl border border-stone-200 p-3 dark:border-stone-800">
                <p className="text-stone-500">Failed Jobs</p>
                <p className="text-lg font-bold">{healthQuery.data?.failedJobs ?? 0}</p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
