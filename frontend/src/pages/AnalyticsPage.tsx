import { useQuery } from '@tanstack/react-query';
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { apiRequest } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Skeleton } from '@/components/ui/Skeleton';

export function AnalyticsPage() {
  const { activeOrg } = useAuth();
  const chartsQuery = useQuery({
    queryKey: ['analytics-charts', activeOrg?.organization_id],
    queryFn: () =>
      apiRequest<{
        timeSeries: Array<{ date: string; sent: number; inbound: number; delivered: number }>;
        responseRate: number;
      }>('/dashboard/charts?days=30'),
    enabled: Boolean(activeOrg?.organization_id),
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Analytics</h1>
        <p className="text-sm text-stone-500">30-day real database communication & delivery performance</p>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle>Daily Customer Interactions (30 Days)</CardTitle>
          <span className="text-xs font-semibold text-emerald-700">
            Response Rate: {chartsQuery.data?.responseRate ?? 0}%
          </span>
        </CardHeader>
        <CardContent className="h-80">
          {chartsQuery.isLoading ? (
            <Skeleton className="h-full w-full" />
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartsQuery.data?.timeSeries ?? []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                <Tooltip />
                <Line type="monotone" dataKey="sent" name="Sent" stroke="#065F46" strokeWidth={2} />
                <Line type="monotone" dataKey="delivered" name="Delivered" stroke="#10B981" strokeWidth={2} />
                <Line type="monotone" dataKey="inbound" name="Inbound" stroke="#0284C7" strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
