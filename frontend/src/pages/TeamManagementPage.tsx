import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Shield, History, UserPlus, Split, TrendingUp, Smartphone } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/components/ui/Toast';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { StatusBadge } from '@/components/common/StatusBadge';
import { formatDateTime } from '@/lib/utils';

interface EmployeePerf {
  memberId: string;
  userId: string;
  fullName: string;
  email: string;
  roleName: string;
  whatsappStatus: string;
  whatsappPhone: string | null;
  totalAssigned: number;
  newCount: number;
  contactedCount: number;
  interestedCount: number;
  convertedCount: number;
  lostCount: number;
  conversionRate: number;
}

export function TeamManagementPage() {
  const { activeOrg } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();

  const [empName, setEmpName] = useState('');
  const [empEmail, setEmpEmail] = useState('');
  const [empPassword, setEmpPassword] = useState('');
  const [empRoleId, setEmpRoleId] = useState('');
  const [selectedEmployees, setSelectedEmployees] = useState<string[]>([]);

  const teamQuery = useQuery({
    queryKey: ['team-members', activeOrg?.organization_id],
    queryFn: () =>
      apiRequest<{
        members: Array<{
          id: string;
          status: string;
          users: { id: string; email: string; full_name?: string };
          roles: { id: string; name: string };
        }>;
        roles: Array<{ id: string; name: string }>;
      }>('/team/members'),
    enabled: Boolean(activeOrg?.organization_id),
  });

  const perfQuery = useQuery({
    queryKey: ['team-performance', activeOrg?.organization_id],
    queryFn: () =>
      apiRequest<{
        employees: EmployeePerf[];
        unassignedCount: number;
        totalContacts: number;
      }>('/team/performance'),
    enabled: Boolean(activeOrg?.organization_id),
  });

  const auditQuery = useQuery({
    queryKey: ['audit-logs', activeOrg?.organization_id],
    queryFn: () =>
      apiRequest<{
        logs: Array<{
          id: string;
          action: string;
          resource_type: string;
          created_at: string;
          users?: { email?: string };
        }>;
      }>('/team/audit-logs'),
    enabled: Boolean(activeOrg?.organization_id),
  });

  const createEmpMutation = useMutation({
    mutationFn: () =>
      apiRequest('/team/employees', {
        method: 'POST',
        body: JSON.stringify({
          fullName: empName,
          email: empEmail,
          password: empPassword,
          roleId: empRoleId || undefined,
        }),
      }),
    onSuccess: () => {
      toast({ title: 'Employee account created', type: 'success' });
      setEmpName('');
      setEmpEmail('');
      setEmpPassword('');
      qc.invalidateQueries({ queryKey: ['team-members'] });
      qc.invalidateQueries({ queryKey: ['team-performance'] });
    },
    onError: (err: Error) => toast({ title: 'Failed', description: err.message, type: 'error' }),
  });

  const distributeMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ totalDistributed: number }>('/contacts/distribute', {
        method: 'POST',
        body: JSON.stringify({ employeeIds: selectedEmployees, onlyUnassigned: true }),
      }),
    onSuccess: (res) => {
      toast({
        title: `Distributed ${res.totalDistributed} contacts evenly`,
        description: `Across ${selectedEmployees.length} selected employees.`,
        type: 'success',
      });
      qc.invalidateQueries({ queryKey: ['team-performance'] });
      qc.invalidateQueries({ queryKey: ['contacts'] });
    },
    onError: (err: Error) => toast({ title: 'Distribution failed', description: err.message, type: 'error' }),
  });

  const roleMutation = useMutation({
    mutationFn: ({ memberId, roleId }: { memberId: string; roleId: string }) =>
      apiRequest(`/team/members/${memberId}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ roleId }),
      }),
    onSuccess: () => {
      toast({ title: 'Member role updated', type: 'success' });
      qc.invalidateQueries({ queryKey: ['team-members'] });
      qc.invalidateQueries({ queryKey: ['team-performance'] });
      qc.invalidateQueries({ queryKey: ['audit-logs'] });
    },
    onError: (err: Error) => toast({ title: 'Update failed', description: err.message, type: 'error' }),
  });

  const syncCrmMutation = useMutation({
    mutationFn: () => apiRequest<{ synced: boolean; reason?: string }>('/team/sync-crm', { method: 'POST' }),
    onSuccess: (res) => {
      if (res.synced) toast({ title: 'Synced conversions to TallyCRM', type: 'success' });
      else toast({ title: 'TallyCRM sync skipped', description: res.reason, type: 'info' });
    },
    onError: (err: Error) => toast({ title: 'Sync failed', description: err.message, type: 'error' }),
  });

  const employees = perfQuery.data?.employees ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Team & Lead Oversight</h1>
        <p className="text-sm text-stone-500">
          Create employee accounts, track individual WhatsApp numbers & lead conversions, and distribute numbers evenly
        </p>
      </div>

      {/* Admin Lead Conversion Oversight */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-emerald-700" /> Employee Conversion Performance
          </CardTitle>
          <div className="flex items-center gap-2 text-xs">
            <Badge variant="outline">Total Contacts: {perfQuery.data?.totalContacts ?? 0}</Badge>
            <Badge variant="warning">Unassigned: {perfQuery.data?.unassignedCount ?? 0}</Badge>
            <Button size="sm" variant="outline" onClick={() => syncCrmMutation.mutate()} disabled={syncCrmMutation.isPending}>
              {syncCrmMutation.isPending ? 'Syncing...' : 'Sync to TallyCRM'}
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-stone-200 text-stone-500 dark:border-stone-800">
                <tr>
                  <th className="py-2.5 pr-3">Select</th>
                  <th className="py-2.5 px-3">Employee</th>
                  <th className="py-2.5 px-3">Linked WhatsApp</th>
                  <th className="py-2.5 px-3">Assigned</th>
                  <th className="py-2.5 px-3">Contacted</th>
                  <th className="py-2.5 px-3">Interested</th>
                  <th className="py-2.5 px-3">Converted</th>
                  <th className="py-2.5 pl-3">Conv. Rate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                {employees.map((e) => (
                  <tr key={e.userId}>
                    <td className="py-3 pr-3">
                      <input
                        type="checkbox"
                        checked={selectedEmployees.includes(e.userId)}
                        onChange={(ev) =>
                          setSelectedEmployees((prev) =>
                            ev.target.checked ? [...prev, e.userId] : prev.filter((id) => id !== e.userId)
                          )
                        }
                      />
                    </td>
                    <td className="py-3 px-3">
                      <p className="font-semibold text-stone-900 dark:text-stone-100">{e.fullName}</p>
                      <p className="text-[11px] text-stone-500">{e.roleName} · {e.email}</p>
                    </td>
                    <td className="py-3 px-3">
                      <div className="flex items-center gap-1.5">
                        <Smartphone className="h-3.5 w-3.5 text-stone-400" />
                        <StatusBadge status={e.whatsappStatus} />
                        {e.whatsappPhone && <span className="font-mono text-[11px]">{e.whatsappPhone}</span>}
                      </div>
                    </td>
                    <td className="py-3 px-3 font-bold">{e.totalAssigned}</td>
                    <td className="py-3 px-3">{e.contactedCount}</td>
                    <td className="py-3 px-3">{e.interestedCount}</td>
                    <td className="py-3 px-3 font-bold text-emerald-700 dark:text-emerald-400">{e.convertedCount}</td>
                    <td className="py-3 pl-3">
                      <Badge variant="success">{e.conversionRate}%</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-stone-100 pt-4 dark:border-stone-800">
            <p className="text-xs text-stone-500">
              Check the employees above and click Distribute to divide unassigned contacts evenly (e.g. 900 ÷ 3 = 300 each, 899 ÷ 3 = 300/300/299).
            </p>
            <Button
              size="sm"
              disabled={selectedEmployees.length === 0 || (perfQuery.data?.unassignedCount ?? 0) === 0 || distributeMutation.isPending}
              onClick={() => distributeMutation.mutate()}
            >
              <Split className="h-3.5 w-3.5" />
              {distributeMutation.isPending
                ? 'Distributing...'
                : `Distribute ${perfQuery.data?.unassignedCount ?? 0} Unassigned Leads`}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Create Employee Account */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-emerald-700" /> Create Employee Account
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createEmpMutation.mutate();
            }}
            className="grid grid-cols-1 gap-3 sm:grid-cols-5"
          >
            <Input required placeholder="Employee Name" value={empName} onChange={(e) => setEmpName(e.target.value)} />
            <Input required type="email" placeholder="employee@company.in" value={empEmail} onChange={(e) => setEmpEmail(e.target.value)} />
            <Input required type="password" minLength={6} placeholder="Password (6+ chars)" value={empPassword} onChange={(e) => setEmpPassword(e.target.value)} />
            <select
              value={empRoleId}
              onChange={(e) => setEmpRoleId(e.target.value)}
              className="h-9 rounded-lg border border-stone-200 bg-white px-3 text-sm dark:border-stone-700 dark:bg-stone-900"
            >
              <option value="">Support Agent (Default)</option>
              {(teamQuery.data?.roles ?? []).map((r) => (
                <option key={r.id} value={r.id}>{r.name}</option>
              ))}
            </select>
            <Button type="submit" disabled={createEmpMutation.isPending}>
              {createEmpMutation.isPending ? 'Creating...' : 'Create Employee'}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-emerald-700" /> Organization Members
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {(teamQuery.data?.members ?? []).map((m) => (
            <div
              key={m.id}
              className="flex flex-col gap-2 rounded-xl border border-stone-200 p-3.5 sm:flex-row sm:items-center sm:justify-between dark:border-stone-800"
            >
              <div>
                <p className="font-medium text-sm">{m.users?.full_name || m.users?.email}</p>
                <p className="text-xs text-stone-500">{m.users?.email}</p>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant="success">{m.status}</Badge>
                <select
                  value={m.roles?.id}
                  onChange={(e) => roleMutation.mutate({ memberId: m.id, roleId: e.target.value })}
                  className="h-8 rounded-lg border border-stone-200 bg-white px-2.5 text-xs dark:border-stone-700 dark:bg-stone-900"
                >
                  {(teamQuery.data?.roles ?? []).map((r) => (
                    <option key={r.id} value={r.id}>{r.name}</option>
                  ))}
                </select>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <History className="h-4 w-4 text-emerald-700" /> Audit Logs
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {(auditQuery.data?.logs ?? []).map((l) => (
            <div
              key={l.id}
              className="flex items-center justify-between rounded-xl bg-stone-50 px-3.5 py-2.5 text-xs dark:bg-stone-800/50"
            >
              <div>
                <span className="font-semibold">{l.action}</span>
                <span className="ml-2 text-stone-500">({l.resource_type})</span>
                {l.users?.email && <span className="ml-2 text-stone-400">by {l.users.email}</span>}
              </div>
              <span className="text-stone-400">{formatDateTime(l.created_at)}</span>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
