import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Sheet, RefreshCw, Unlink, ExternalLink } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/components/ui/Toast';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { StatusBadge } from '@/components/common/StatusBadge';
import { EmptyState } from '@/components/common/EmptyState';
import { formatDateTime } from '@/lib/utils';

interface SheetConnection {
  id: string;
  spreadsheet_id: string;
  spreadsheet_name: string;
  worksheet_name: string;
  write_back_enabled: boolean;
  last_synced_at?: string;
  status: string;
}

export function GoogleSheetsPage() {
  const { activeOrg } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();

  const connsQuery = useQuery({
    queryKey: ['google-sheets', activeOrg?.organization_id],
    queryFn: () => apiRequest<{ connections: SheetConnection[] }>('/integrations/google/connections'),
    enabled: Boolean(activeOrg?.organization_id),
  });

  const handleConnectGoogle = async () => {
    try {
      const res = await apiRequest<{ configured: boolean; url: string | null }>('/integrations/google/auth-url');
      if (!res.configured || !res.url) {
        toast({
          title: 'Google OAuth Not Configured',
          description: 'Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in backend/.env',
          type: 'info',
        });
        return;
      }
      window.location.href = res.url;
    } catch (err) {
      toast({ title: 'Error', description: (err as Error).message, type: 'error' });
    }
  };

  const syncMutation = useMutation({
    mutationFn: (id: string) => apiRequest<{ importedCount: number; updatedCount: number }>(`/integrations/google/${id}/sync`, { method: 'POST' }),
    onSuccess: (res) => {
      toast({ title: 'Sync complete', description: `${res.importedCount} imported, ${res.updatedCount} updated`, type: 'success' });
      qc.invalidateQueries({ queryKey: ['google-sheets'] });
    },
    onError: (err: Error) => toast({ title: 'Sync failed', description: err.message, type: 'error' }),
  });

  const disconnectMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/integrations/google/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast({ title: 'Spreadsheet disconnected', type: 'info' });
      qc.invalidateQueries({ queryKey: ['google-sheets'] });
    },
  });

  const connections = connsQuery.data?.connections ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Google Sheets Integration</h1>
          <p className="text-sm text-stone-500">
            Secure OAuth 2.0 sync with encrypted refresh tokens and optional write-back
          </p>
        </div>
        <Button size="sm" onClick={handleConnectGoogle}>
          <ExternalLink className="h-4 w-4" /> Connect Google Account
        </Button>
      </div>

      {connections.length === 0 ? (
        <EmptyState
          icon={Sheet}
          title="No Google Spreadsheets connected"
          description="Authorize your Google account via OAuth 2.0 to import contacts and sync delivery statuses."
          action={<Button size="sm" onClick={handleConnectGoogle}>Connect Google Account</Button>}
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {connections.map((c) => (
            <Card key={c.id}>
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle>{c.spreadsheet_name}</CardTitle>
                <StatusBadge status={c.status} />
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                <p className="text-stone-500">Worksheet: <span className="font-medium text-stone-800 dark:text-stone-200">{c.worksheet_name}</span></p>
                <p className="text-stone-500">Last Synced: {formatDateTime(c.last_synced_at)}</p>
                <p className="text-stone-500">Write-back: {c.write_back_enabled ? 'Enabled' : 'Disabled'}</p>
                <div className="flex gap-2 pt-2">
                  <Button size="sm" variant="outline" onClick={() => syncMutation.mutate(c.id)} disabled={syncMutation.isPending}>
                    <RefreshCw className="h-3.5 w-3.5" /> Sync Now
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => disconnectMutation.mutate(c.id)}>
                    <Unlink className="h-3.5 w-3.5 text-red-600" /> Disconnect
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
