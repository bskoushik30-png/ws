import { Badge, BadgeProps } from '@/components/ui/Badge';

const STATUS_MAP: Record<string, { label: string; variant: BadgeProps['variant'] }> = {
  connected: { label: 'Connected', variant: 'success' },
  waiting_for_qr: { label: 'Waiting for QR', variant: 'warning' },
  authenticating: { label: 'Authenticating', variant: 'info' },
  reconnecting: { label: 'Reconnecting', variant: 'warning' },
  disconnected: { label: 'Disconnected', variant: 'default' },
  authentication_failed: { label: 'Auth Failed', variant: 'danger' },
  sent: { label: 'Sent', variant: 'info' },
  delivered: { label: 'Delivered', variant: 'success' },
  read: { label: 'Read', variant: 'success' },
  queued: { label: 'Queued', variant: 'default' },
  processing: { label: 'Processing', variant: 'info' },
  scheduled: { label: 'Scheduled', variant: 'warning' },
  failed: { label: 'Failed', variant: 'danger' },
  cancelled: { label: 'Cancelled', variant: 'default' },
  skipped: { label: 'Skipped', variant: 'warning' },
  draft: { label: 'Draft', variant: 'outline' },
  active: { label: 'Active', variant: 'success' },
  paused: { label: 'Paused', variant: 'warning' },
  completed: { label: 'Completed', variant: 'success' },
  running: { label: 'Running', variant: 'info' },
};

export function StatusBadge({ status }: { status: string }) {
  const mapped = STATUS_MAP[status] ?? { label: status, variant: 'default' };
  return <Badge variant={mapped.variant}>{mapped.label}</Badge>;
}
