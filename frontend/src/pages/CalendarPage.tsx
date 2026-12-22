import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Calendar as CalendarIcon, Clock, XCircle, Plus } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/components/ui/Toast';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { StatusBadge } from '@/components/common/StatusBadge';
import { EmptyState } from '@/components/common/EmptyState';
import { formatDateTime } from '@/lib/utils';

interface ScheduledJob {
  id: string;
  job_type: string;
  run_at: string;
  timezone: string;
  status: string;
  payload: { contactId?: string; body?: string };
  last_error?: string;
}

export function CalendarPage() {
  const { activeOrg } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();

  const [contactId, setContactId] = useState('');
  const [body, setBody] = useState('');
  const [runAt, setRunAt] = useState('');

  const jobsQuery = useQuery({
    queryKey: ['schedules', activeOrg?.organization_id],
    queryFn: () => apiRequest<{ jobs: ScheduledJob[] }>('/schedules'),
    enabled: Boolean(activeOrg?.organization_id),
  });

  const contactsQuery = useQuery({
    queryKey: ['contacts-select', activeOrg?.organization_id],
    queryFn: () => apiRequest<{ contacts: Array<{ id: string; customer_name: string; phone_number: string }> }>('/contacts'),
    enabled: Boolean(activeOrg?.organization_id),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiRequest('/schedules', {
        method: 'POST',
        body: JSON.stringify({
          contactId,
          body,
          runAt: new Date(runAt).toISOString(),
          timezone: 'Asia/Kolkata',
        }),
      }),
    onSuccess: () => {
      toast({ title: 'Message scheduled (Asia/Kolkata)', type: 'success' });
      setBody('');
      setRunAt('');
      qc.invalidateQueries({ queryKey: ['schedules'] });
    },
    onError: (err: Error) => toast({ title: 'Schedule failed', description: err.message, type: 'error' }),
  });

  const cancelMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/schedules/${id}/cancel`, { method: 'POST' }),
    onSuccess: () => {
      toast({ title: 'Scheduled job cancelled', type: 'info' });
      qc.invalidateQueries({ queryKey: ['schedules'] });
    },
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Scheduling & Calendar</h1>
        <p className="text-sm text-stone-500">
          Persistent BullMQ jobs in Asia/Kolkata timezone with automatic pause on WhatsApp disconnect
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Schedule New Message</CardTitle>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createMutation.mutate();
            }}
            className="grid grid-cols-1 gap-3 sm:grid-cols-4"
          >
            <select
              required
              value={contactId}
              onChange={(e) => setContactId(e.target.value)}
              className="h-9 rounded-lg border border-stone-200 bg-white px-3 text-sm dark:border-stone-700 dark:bg-stone-900"
            >
              <option value="">Select contact...</option>
              {(contactsQuery.data?.contacts ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.customer_name} ({c.phone_number})
                </option>
              ))}
            </select>
            <Input
              required
              type="datetime-local"
              value={runAt}
              onChange={(e) => setRunAt(e.target.value)}
            />
            <Input
              required
              placeholder="Message text..."
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
            <Button type="submit" disabled={createMutation.isPending}>
              <Plus className="h-4 w-4" /> Schedule
            </Button>
          </form>
        </CardContent>
      </Card>

      {(jobsQuery.data?.jobs ?? []).length === 0 ? (
        <EmptyState
          icon={CalendarIcon}
          title="No scheduled jobs"
          description="Schedule a follow-up message or campaign above."
        />
      ) : (
        <div className="space-y-3">
          {(jobsQuery.data?.jobs ?? []).map((j) => (
            <Card key={j.id} className="p-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Clock className="h-4 w-4 text-emerald-700" />
                    <span className="font-semibold text-sm">{formatDateTime(j.run_at)}</span>
                    <StatusBadge status={j.status} />
                  </div>
                  <p className="text-xs text-stone-600 dark:text-stone-400">{j.payload?.body || j.job_type}</p>
                  {j.last_error && <p className="text-xs text-red-600">{j.last_error}</p>}
                </div>
                {j.status === 'scheduled' && (
                  <Button size="sm" variant="outline" onClick={() => cancelMutation.mutate(j.id)}>
                    <XCircle className="h-3.5 w-3.5" /> Cancel
                  </Button>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
