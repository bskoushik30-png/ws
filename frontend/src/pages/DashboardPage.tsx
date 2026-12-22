import { useQuery } from '@tanstack/react-query';
import {
  Users,
  CheckCircle2,
  Send,
  CheckCheck,
  Eye,
  AlertCircle,
  MessageSquareDashed,
  Clock,
  Megaphone,
  UserPlus,
  QrCode,
  Activity,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import { apiRequest } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Skeleton } from '@/components/ui/Skeleton';
import { StatusBadge } from '@/components/common/StatusBadge';
import { EmptyState } from '@/components/common/EmptyState';
import { formatDateTime } from '@/lib/utils';

interface DashboardSummary {
  kpis: {
    totalContacts: number;
    consentedContacts: number;
    messagesSent: number;
    messagesDelivered: number;
    messagesRead: number;
    failedMessages: number;
    pendingReplies: number;
    scheduledMessages: number;
    activeCampaigns: number;
    newCustomers: number;
  };
  whatsapp: {
    status: string;
    provider_type: string;
    phone_number?: string;
    account_name?: string;
  };
  recentActivity: Array<{ id: string; action: string; resource_type: string; created_at: string }>;
  upcomingTasks: Array<{ id: string; job_type: string; run_at: string; status: string }>;
}

interface DashboardCharts {
  timeSeries: Array<{ date: string; sent: number; inbound: number; delivered: number; newContacts: number }>;
  deliveryDistribution: Array<{ status: string; count: number }>;
  campaignPerformance: Array<{ name: string; sent_count: number; delivered_count: number; read_count: number }>;
  responseRate: number;
}

const PIE_COLORS = ['#065F46', '#10B981', '#0284C7', '#D97706', '#DC2626', '#78716C'];

export function DashboardPage() {
  const { activeOrg } = useAuth();
  const orgId = activeOrg?.organization_id;

  const summaryQuery = useQuery({
    queryKey: ['dashboard-summary', orgId],
    queryFn: () => apiRequest<DashboardSummary>('/dashboard/summary'),
    enabled: Boolean(orgId),
  });

  const chartsQuery = useQuery({
    queryKey: ['dashboard-charts', orgId],
    queryFn: () => apiRequest<DashboardCharts>('/dashboard/charts?days=14'),
    enabled: Boolean(orgId),
  });

  const kpis = summaryQuery.data?.kpis;
  const kpiCards = [
    { label: 'Total Contacts', value: kpis?.totalContacts ?? 0, icon: Users },
    { label: 'Consented Contacts', value: kpis?.consentedContacts ?? 0, icon: CheckCircle2 },
    { label: 'Messages Sent', value: kpis?.messagesSent ?? 0, icon: Send },
    { label: 'Delivered', value: kpis?.messagesDelivered ?? 0, icon: CheckCheck },
    { label: 'Read', value: kpis?.messagesRead ?? 0, icon: Eye },
    { label: 'Failed', value: kpis?.failedMessages ?? 0, icon: AlertCircle },
    { label: 'Pending Replies', value: kpis?.pendingReplies ?? 0, icon: MessageSquareDashed },
    { label: 'Scheduled Jobs', value: kpis?.scheduledMessages ?? 0, icon: Clock },
    { label: 'Active Campaigns', value: kpis?.activeCampaigns ?? 0, icon: Megaphone },
    { label: 'New Customers (30d)', value: kpis?.newCustomers ?? 0, icon: UserPlus },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-stone-900 dark:text-stone-100">
            Dashboard
          </h1>
          <p className="text-sm text-stone-500 dark:text-stone-400">
            Live database metrics & WhatsApp communication overview
          </p>
        </div>

        <div className="flex items-center gap-3 rounded-2xl border border-stone-200 bg-white px-4 py-2.5 shadow-sm dark:border-stone-800 dark:bg-stone-900">
          <QrCode className="h-4 w-4 text-emerald-700" />
          <div className="text-xs">
            <span className="text-stone-500">WhatsApp: </span>
            <StatusBadge status={summaryQuery.data?.whatsapp?.status ?? 'disconnected'} />
          </div>
          {summaryQuery.data?.whatsapp?.phone_number && (
            <span className="text-xs font-medium text-stone-700 dark:text-stone-300">
              {summaryQuery.data.whatsapp.phone_number}
            </span>
          )}
        </div>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        {summaryQuery.isLoading
          ? Array.from({ length: 10 }).map((_, i) => <Skeleton key={i} className="h-24 rounded-2xl" />)
          : kpiCards.map((item) => {
              const Icon = item.icon;
              return (
                <Card key={item.label} className="p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-stone-500 dark:text-stone-400">
                      {item.label}
                    </span>
                    <Icon className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                  </div>
                  <p className="mt-2 text-2xl font-bold text-stone-900 dark:text-stone-100">
                    {item.value.toLocaleString('en-IN')}
                  </p>
                </Card>
              );
            })}
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Messaging Activity (Last 14 Days)</CardTitle>
            <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
              Response Rate: {chartsQuery.data?.responseRate ?? 0}%
            </span>
          </CardHeader>
          <CardContent className="h-72">
            {chartsQuery.isLoading ? (
              <Skeleton className="h-full w-full" />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartsQuery.data?.timeSeries ?? []}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                  <Tooltip />
                  <Area type="monotone" dataKey="sent" name="Sent" stroke="#065F46" fill="#065F46" fillOpacity={0.18} />
                  <Area type="monotone" dataKey="inbound" name="Inbound" stroke="#10B981" fill="#10B981" fillOpacity={0.15} />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Delivery Status Distribution</CardTitle>
          </CardHeader>
          <CardContent className="h-72">
            {(chartsQuery.data?.deliveryDistribution ?? []).length === 0 ? (
              <EmptyState
                icon={Activity}
                title="No message data yet"
                description="Send or receive messages to see real delivery status distribution."
              />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={chartsQuery.data?.deliveryDistribution ?? []}
                    dataKey="count"
                    nameKey="status"
                    innerRadius={50}
                    outerRadius={82}
                    paddingAngle={3}
                  >
                    {(chartsQuery.data?.deliveryDistribution ?? []).map((_, idx) => (
                      <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Contact Growth & Campaign Performance */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Contact Growth (14 Days)</CardTitle>
          </CardHeader>
          <CardContent className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartsQuery.data?.timeSeries ?? []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                <Tooltip />
                <Bar dataKey="newContacts" name="New Contacts" fill="#065F46" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Campaign Performance</CardTitle>
          </CardHeader>
          <CardContent className="h-64">
            {(chartsQuery.data?.campaignPerformance ?? []).length === 0 ? (
              <EmptyState
                icon={Megaphone}
                title="No campaigns launched"
                description="Approved campaigns will appear here with real delivery metrics."
              />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartsQuery.data?.campaignPerformance ?? []}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                  <Tooltip />
                  <Bar dataKey="sent_count" name="Sent" fill="#065F46" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="delivered_count" name="Delivered" fill="#10B981" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Recent Activity & Upcoming Tasks */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Recent Activity</CardTitle>
          </CardHeader>
          <CardContent>
            {(summaryQuery.data?.recentActivity ?? []).length === 0 ? (
              <p className="text-xs text-stone-500 py-4">No activity recorded yet.</p>
            ) : (
              <div className="space-y-3">
                {summaryQuery.data?.recentActivity.map((act) => (
                  <div
                    key={act.id}
                    className="flex items-center justify-between rounded-xl border border-stone-100 bg-stone-50/70 px-3.5 py-2.5 text-xs dark:border-stone-800 dark:bg-stone-800/40"
                  >
                    <div>
                      <p className="font-medium text-stone-900 dark:text-stone-100">{act.action}</p>
                      <p className="text-stone-500">{act.resource_type}</p>
                    </div>
                    <span className="text-stone-400">{formatDateTime(act.created_at)}</span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Upcoming Scheduled Tasks</CardTitle>
          </CardHeader>
          <CardContent>
            {(summaryQuery.data?.upcomingTasks ?? []).length === 0 ? (
              <p className="text-xs text-stone-500 py-4">No upcoming scheduled tasks.</p>
            ) : (
              <div className="space-y-3">
                {summaryQuery.data?.upcomingTasks.map((job) => (
                  <div
                    key={job.id}
                    className="flex items-center justify-between rounded-xl border border-stone-100 bg-stone-50/70 px-3.5 py-2.5 text-xs dark:border-stone-800 dark:bg-stone-800/40"
                  >
                    <div>
                      <p className="font-medium capitalize text-stone-900 dark:text-stone-100">
                        {job.job_type.replace('_', ' ')}
                      </p>
                      <p className="text-stone-500">{formatDateTime(job.run_at)}</p>
                    </div>
                    <StatusBadge status={job.status} />
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
