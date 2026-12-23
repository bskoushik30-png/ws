import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { QrCode, RefreshCw, LogOut, ShieldAlert, CheckCircle2, Smartphone } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import { useSocket } from '@/contexts/SocketContext';
import { useToast } from '@/components/ui/Toast';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { StatusBadge } from '@/components/common/StatusBadge';
import { Badge } from '@/components/ui/Badge';

interface LiveStatus {
  userId?: string;
  state: string;
  providerType: 'whatsapp_web' | 'simulated';
  phoneNumber?: string;
  accountName?: string;
  qrDataUrl?: string;
  qrExpiresAt?: string;
  lastError?: string;
}

export function WhatsAppConnectionPage() {
  const { activeOrg, user } = useAuth();
  const { socket } = useSocket();
  const { toast } = useToast();
  const qc = useQueryClient();
  const [liveStatus, setLiveStatus] = useState<LiveStatus | null>(null);
  const [ackChecked, setAckChecked] = useState(false);

  const canAckRisk =
    activeOrg?.roles?.name === 'Super Admin' ||
    activeOrg?.roles?.name === 'Admin' ||
    (activeOrg?.roles?.permissions ?? []).some((p) => p.permission_key === 'connect_whatsapp');

  const statusQuery = useQuery({
    queryKey: ['whatsapp-status', activeOrg?.organization_id],
    queryFn: () =>
      apiRequest<{
        liveStatus: LiveStatus;
        liveMessagingEnabled: boolean;
        riskAcknowledgedAt: string | null;
      }>('/whatsapp/status'),
    enabled: Boolean(activeOrg?.organization_id),
    refetchInterval: (query) => {
      const state = liveStatus?.state ?? query.state.data?.liveStatus?.state;
      if (state === 'connected') return 30_000;
      if (state === 'authenticating' || state === 'waiting_for_qr' || state === 'reconnecting') {
        return 1500;
      }
      return 6000;
    },
  });

  useEffect(() => {
    if (statusQuery.data?.liveStatus) {
      setLiveStatus(statusQuery.data.liveStatus);
    }
  }, [statusQuery.data]);

  useEffect(() => {
    if (!socket) return;
    const onStatus = (next: LiveStatus) => {
      if (next.userId && user?.id && next.userId !== user.id) return;
      setLiveStatus(next);
    };
    socket.on('whatsapp:status', onStatus);
    return () => {
      socket.off('whatsapp:status', onStatus);
    };
  }, [socket, user?.id]);

  const ackMutation = useMutation({
    mutationFn: () => apiRequest('/whatsapp/acknowledge-risk', { method: 'POST' }),
    onSuccess: () => {
      toast({ title: 'Risk acknowledged & live provider enabled', type: 'success' });
      qc.invalidateQueries({ queryKey: ['whatsapp-status'] });
    },
    onError: (err: Error) => toast({ title: 'Failed', description: err.message, type: 'error' }),
  });

  const connectMutation = useMutation({
    mutationFn: (fresh?: boolean) =>
      apiRequest<{ status: LiveStatus }>('/whatsapp/connect', {
        method: 'POST',
        body: JSON.stringify({ fresh: Boolean(fresh) }),
      }),
    onSuccess: (res) => {
      setLiveStatus(res.status);
      qc.invalidateQueries({ queryKey: ['whatsapp-status'] });
    },
    onError: (err: Error) => toast({ title: 'Connection failed', description: err.message, type: 'error' }),
  });

  const reconnectMutation = useMutation({
    mutationFn: () => apiRequest<{ status: LiveStatus }>('/whatsapp/reconnect', { method: 'POST' }),
    onSuccess: (res) => {
      setLiveStatus(res.status);
      qc.invalidateQueries({ queryKey: ['whatsapp-status'] });
    },
  });

  const logoutMutation = useMutation({
    mutationFn: () => apiRequest<{ status: LiveStatus }>('/whatsapp/logout', { method: 'POST' }),
    onSuccess: (res) => {
      setLiveStatus(res.status);
      qc.invalidateQueries({ queryKey: ['whatsapp-status'] });
      toast({ title: 'WhatsApp account unlinked', type: 'info' });
    },
  });

  const status = liveStatus ?? {
    state: 'disconnected',
    providerType: statusQuery.data?.liveMessagingEnabled ? 'whatsapp_web' : 'simulated',
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">WhatsApp Connection</h1>
        <p className="text-sm text-stone-500">
          Link your WhatsApp Business number via WhatsApp Linked Devices (no Meta Cloud API required)
        </p>
      </div>

      {/* Unofficial Integration Risk Disclosure */}
      <Card className="border-amber-200 bg-amber-50/70 dark:border-amber-800 dark:bg-amber-950/30">
        <CardContent className="p-5">
          <div className="flex items-start gap-3">
            <ShieldAlert className="h-5 w-5 text-amber-700 shrink-0 mt-0.5" />
            <div className="space-y-2 text-xs text-amber-950 dark:text-amber-200">
              <p className="text-sm font-semibold">Unofficial WhatsApp Web Integration Notice</p>
              <p>
                Hindustan Connect uses <code>whatsapp-web.js</code> (Puppeteer + WhatsApp Web). This is an{' '}
                <strong>unofficial</strong> integration. Sending unsolicited or high-volume bulk messages may
                trigger WhatsApp rate limits, temporary locks, or permanent account bans. Always obtain
                explicit customer consent and respect opt-outs.
              </p>
              {statusQuery.isLoading ? (
                <p className="text-xs text-amber-800 dark:text-amber-300">Checking organization status...</p>
              ) : statusQuery.data?.riskAcknowledgedAt ? (
                <Badge variant="success">
                  <CheckCircle2 className="h-3 w-3" /> Risk acknowledged by administrator
                </Badge>
              ) : canAckRisk ? (
                <div className="pt-2 space-y-2">
                  <label className="flex items-center gap-2 font-medium">
                    <input
                      type="checkbox"
                      checked={ackChecked}
                      onChange={(e) => setAckChecked(e.target.checked)}
                    />
                    I understand the unofficial WhatsApp Web risks and want to enable live messaging.
                  </label>
                  <Button
                    size="sm"
                    disabled={!ackChecked || ackMutation.isPending}
                    onClick={() => ackMutation.mutate()}
                  >
                    Enable Live Messaging Provider
                  </Button>
                </div>
              ) : (
                <p className="text-xs font-medium text-amber-800 dark:text-amber-300">
                  Live messaging must be enabled once by an Administrator before employees can link WhatsApp.
                </p>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Connection Status</CardTitle>
            <StatusBadge status={status.state} />
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="rounded-xl bg-stone-50 p-4 space-y-2 text-sm dark:bg-stone-800/60">
              <div className="flex justify-between">
                <span className="text-stone-500">Provider Mode</span>
                <span className="font-medium capitalize">{status.providerType.replace('_', ' ')}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-500">Connected Phone</span>
                <span className="font-mono font-medium">{status.phoneNumber || '—'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-500">Account Name</span>
                <span className="font-medium">{status.accountName || '—'}</span>
              </div>
            </div>

            {status.lastError && (
              <p className="rounded-xl bg-red-50 p-3 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">
                {status.lastError}
              </p>
            )}

            <div className="flex flex-wrap gap-2">
              <Button
                onClick={() => connectMutation.mutate(status.state !== 'connected')}
                disabled={connectMutation.isPending}
              >
                <QrCode className="h-4 w-4" />
                {connectMutation.isPending ? 'Starting...' : 'Generate QR / Connect'}
              </Button>
              <Button variant="outline" onClick={() => reconnectMutation.mutate()} disabled={reconnectMutation.isPending}>
                <RefreshCw className="h-4 w-4" /> Reconnect
              </Button>
              <Button variant="danger" onClick={() => logoutMutation.mutate()} disabled={logoutMutation.isPending}>
                <LogOut className="h-4 w-4" /> Unlink Account
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Scan QR with WhatsApp Linked Devices</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col items-center justify-center py-6">
            {status.state === 'connected' ? (
              <div className="text-center space-y-2">
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-800">
                  <Smartphone className="h-7 w-7" />
                </div>
                <p className="font-semibold text-emerald-800 dark:text-emerald-300">
                  WhatsApp Session Active
                </p>
                <p className="text-xs text-stone-500">
                  Session credentials are stored securely on the backend server.
                </p>
              </div>
            ) : status.state === 'authenticating' || status.state === 'reconnecting' ? (
              <div className="text-center space-y-3 py-8">
                <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-emerald-800 border-t-transparent" />
                <p className="text-sm font-medium text-stone-800 dark:text-stone-200">
                  {status.state === 'reconnecting' ? 'Reconnecting session...' : 'Launching WhatsApp Web...'}
                </p>
                <p className="text-xs text-stone-500">
                  Syncing WhatsApp Web session (15–40s on first link). Status will update automatically.
                </p>
              </div>
            ) : status.qrDataUrl ? (
              <div className="text-center space-y-3">
                {status.providerType === 'simulated' && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                    <strong>Simulated Mode:</strong> This QR is for local testing only and will show &quot;QR not recognised&quot; in WhatsApp. Set <code>WHATSAPP_PROVIDER=whatsapp_web</code> in <code>backend/.env</code> and restart the backend for a real QR.
                  </div>
                )}
                <img
                  src={status.qrDataUrl}
                  alt="WhatsApp Linked Devices QR Code"
                  className="mx-auto h-64 w-64 rounded-2xl border border-stone-200 bg-white p-3 shadow-sm"
                />
                <p className="text-xs text-stone-500">
                  Open WhatsApp on your phone → Linked Devices → Link a Device
                </p>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => connectMutation.mutate(true)}
                  disabled={connectMutation.isPending}
                >
                  <RefreshCw className="h-3.5 w-3.5" /> Refresh QR
                </Button>
              </div>
            ) : (
              <div className="text-center space-y-2 py-8">
                <QrCode className="mx-auto h-12 w-12 text-stone-300" />
                <p className="text-xs text-stone-500">
                  Click &quot;Generate QR / Connect&quot; to start a persistent session.
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
