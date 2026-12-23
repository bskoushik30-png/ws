import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Users,
  Plus,
  Search,
  Download,
  Upload,
  CheckCircle2,
  Ban,
  Trash2,
  X,
  Building2,
  Phone,
  MapPin,
  Calendar,
} from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useToast } from '@/components/ui/Toast';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/common/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { formatDateTime } from '@/lib/utils';

interface Contact {
  id: string;
  customer_name: string;
  phone_number: string;
  company_name?: string;
  email?: string;
  city?: string;
  product?: string;
  order_number?: string;
  outstanding_amount?: number;
  category: string;
  notes?: string;
  lead_status?: 'new' | 'contacted' | 'interested' | 'converted' | 'lost';
  assigned_to?: string | null;
  assignee?: { id: string; email: string; full_name?: string } | null;
  contact_consents?:
    | Array<{ consented: boolean; consent_date?: string }>
    | { consented: boolean; consent_date?: string }
    | null;
  contact_opt_outs?:
    | Array<{ opted_out_at: string; reason?: string }>
    | { opted_out_at: string; reason?: string }
    | null;
  contact_tags?: Array<{ tag: string }>;
}

const CATEGORIES = [
  'All',
  'New customers',
  'Existing customers',
  'Dealers',
  'Retailers',
  'Architects',
  'Contractors',
  'Suppliers',
  'Regular customers',
];

export function ContactsPage() {
  const { activeOrg } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();
  const navigate = useNavigate();

  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 250);
  const [category, setCategory] = useState('All');
  const [page, setPage] = useState(0);
  const PAGE_SIZE = 50;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [showBulkConsent, setShowBulkConsent] = useState(false);

  const [form, setForm] = useState({
    customer_name: '',
    phone_number: '',
    company_name: '',
    city: '',
    product: '',
    category: 'New customers',
    notes: '',
    consented: false,
  });

  const contactsQuery = useQuery({
    queryKey: ['contacts', activeOrg?.organization_id, debouncedSearch, category],
    queryFn: () =>
      apiRequest<{ contacts: Contact[] }>(
        `/contacts?search=${encodeURIComponent(debouncedSearch)}&category=${encodeURIComponent(category)}`
      ),
    enabled: Boolean(activeOrg?.organization_id),
  });

  const detailQuery = useQuery({
    queryKey: ['contact-detail', selectedId],
    queryFn: () =>
      apiRequest<{
        contact: Contact;
        messages: Array<{ id: string; direction: string; body: string; status: string; created_at: string }>;
        scheduledFollowUps: Array<{ id: string; job_type: string; run_at: string; status: string }>;
      }>(`/contacts/${selectedId}`),
    enabled: Boolean(selectedId),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiRequest('/contacts', { method: 'POST', body: JSON.stringify(form) }),
    onSuccess: () => {
      toast({ title: 'Contact created', type: 'success' });
      setShowCreate(false);
      setForm({
        customer_name: '',
        phone_number: '',
        company_name: '',
        city: '',
        product: '',
        category: 'New customers',
        notes: '',
        consented: false,
      });
      qc.invalidateQueries({ queryKey: ['contacts'] });
    },
    onError: (err: Error) => toast({ title: 'Error', description: err.message, type: 'error' }),
  });

  const consentMutation = useMutation({
    mutationFn: ({ id, consented }: { id: string; consented: boolean }) =>
      apiRequest(`/contacts/${id}/consent`, {
        method: 'POST',
        body: JSON.stringify({ consented }),
      }),
    onSuccess: () => {
      toast({ title: 'Consent updated', type: 'success' });
      qc.invalidateQueries({ queryKey: ['contacts'] });
      qc.invalidateQueries({ queryKey: ['contact-detail', selectedId] });
    },
    onError: (err: Error) => toast({ title: 'Consent failed', description: err.message, type: 'error' }),
  });

  const optOutMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/contacts/${id}/opt-out`, { method: 'POST', body: JSON.stringify({}) }),
    onSuccess: () => {
      toast({ title: 'Contact opted out', type: 'info' });
      qc.invalidateQueries({ queryKey: ['contacts'] });
      qc.invalidateQueries({ queryKey: ['contact-detail', selectedId] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/contacts/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast({ title: 'Contact deleted', type: 'success' });
      setSelectedId(null);
      qc.invalidateQueries({ queryKey: ['contacts'] });
    },
  });

  const bulkConsentMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ updatedCount: number; skippedOptOuts: number }>('/contacts/bulk-consent', {
        method: 'POST',
        body: JSON.stringify({ confirmExplicitConsent: true }),
      }),
    onSuccess: (res) => {
      toast({
        title: `Approved consent for ${res.updatedCount} contacts`,
        description: res.skippedOptOuts > 0 ? `${res.skippedOptOuts} opted-out contacts remained excluded.` : undefined,
        type: 'success',
      });
      setShowBulkConsent(false);
      qc.invalidateQueries({ queryKey: ['contacts'] });
    },
    onError: (err: Error) => toast({ title: 'Bulk consent failed', description: err.message, type: 'error' }),
  });

  const leadStatusMutation = useMutation({
    mutationFn: ({ id, lead_status }: { id: string; lead_status: string }) =>
      apiRequest(`/contacts/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ lead_status }),
      }),
    onSuccess: () => {
      toast({ title: 'Lead status updated', type: 'success' });
      qc.invalidateQueries({ queryKey: ['contacts'] });
      qc.invalidateQueries({ queryKey: ['contact-detail', selectedId] });
      qc.invalidateQueries({ queryKey: ['team-performance'] });
    },
    onError: (err: Error) => toast({ title: 'Update failed', description: err.message, type: 'error' }),
  });

  const handleExport = async (format: 'csv' | 'xlsx') => {
    try {
      const res = await apiRequest<Response>(`/contacts/export?format=${format}`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `hindustan-connect-contacts.${format}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast({ title: 'Export failed', description: (err as Error).message, type: 'error' });
    }
  };

  const contacts = contactsQuery.data?.contacts ?? [];
  const totalPages = Math.max(1, Math.ceil(contacts.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages - 1);
  const visibleContacts = contacts.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Contacts & CRM</h1>
          <p className="text-sm text-stone-500">
            Manage customer profiles, categories, consent records, and interaction history
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setShowBulkConsent(true)} disabled={contacts.length === 0}>
            <CheckCircle2 className="h-4 w-4 text-emerald-700" /> Approve Consent for All
          </Button>
          <Button variant="outline" size="sm" onClick={() => navigate('/excel-import')}>
            <Upload className="h-4 w-4" /> Import Excel / CSV
          </Button>
          <Button variant="outline" size="sm" onClick={() => handleExport('csv')}>
            <Download className="h-4 w-4" /> Export CSV
          </Button>
          <Button variant="outline" size="sm" onClick={() => handleExport('xlsx')}>
            <Download className="h-4 w-4" /> Export Excel
          </Button>
          <Button size="sm" onClick={() => setShowCreate(true)}>
            <Plus className="h-4 w-4" /> Add Contact
          </Button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-stone-400" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, +91 phone, or company..."
            className="pl-9"
          />
        </div>
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="h-9 rounded-lg border border-stone-200 bg-white px-3 text-sm dark:border-stone-700 dark:bg-stone-900"
        >
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      {/* Table */}
      <Card className="overflow-hidden">
        {contactsQuery.isLoading ? (
          <div className="p-6 space-y-3">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : contacts.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={Users}
              title="No contacts found"
              description="Add a customer manually or import from Excel / Google Sheets."
              action={
                <Button size="sm" onClick={() => setShowCreate(true)}>
                  <Plus className="h-4 w-4" /> Add First Contact
                </Button>
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-stone-200 bg-stone-50/80 text-xs uppercase text-stone-500 dark:border-stone-800 dark:bg-stone-900/60">
                <tr>
                  <th className="px-5 py-3">Customer</th>
                  <th className="px-5 py-3">Phone</th>
                  <th className="px-5 py-3">Assigned To</th>
                  <th className="px-5 py-3">Lead Status</th>
                  <th className="px-5 py-3">Consent</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                {visibleContacts.map((c) => {
                  const consentObj = Array.isArray(c.contact_consents)
                    ? c.contact_consents[0]
                    : c.contact_consents;
                  const consented = consentObj?.consented ?? false;
                  const optedOut = Array.isArray(c.contact_opt_outs)
                    ? c.contact_opt_outs.length > 0
                    : Boolean(c.contact_opt_outs);
                  return (
                    <tr
                      key={c.id}
                      onClick={() => setSelectedId(c.id)}
                      className="cursor-pointer transition-colors hover:bg-stone-50 dark:hover:bg-stone-800/40"
                    >
                      <td className="px-5 py-3.5">
                        <p className="font-medium text-stone-900 dark:text-stone-100">{c.customer_name}</p>
                        {c.company_name && (
                          <p className="text-xs text-stone-500">{c.company_name}</p>
                        )}
                      </td>
                      <td className="px-5 py-3.5 font-mono text-xs">{c.phone_number}</td>
                      <td className="px-5 py-3.5 text-xs text-stone-600 dark:text-stone-400">
                        {c.assignee?.full_name || c.assignee?.email || 'Unassigned'}
                      </td>
                      <td className="px-5 py-3.5">
                        <Badge variant={c.lead_status === 'converted' ? 'success' : c.lead_status === 'lost' ? 'danger' : 'default'}>
                          {c.lead_status || 'new'}
                        </Badge>
                      </td>
                      <td className="px-5 py-3.5">
                        {optedOut ? (
                          <Badge variant="danger">Opted Out</Badge>
                        ) : consented ? (
                          <Badge variant="success">Consented</Badge>
                        ) : (
                          <Badge variant="warning">Pending Consent</Badge>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {contacts.length > PAGE_SIZE && (
              <div className="flex items-center justify-between border-t border-stone-200 px-5 py-3 text-xs text-stone-500 dark:border-stone-800">
                <span>
                  Showing {currentPage * PAGE_SIZE + 1}–{Math.min((currentPage + 1) * PAGE_SIZE, contacts.length)} of {contacts.length}
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={currentPage === 0}
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                  >
                    Previous
                  </Button>
                  <span>Page {currentPage + 1} / {totalPages}</span>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={currentPage + 1 >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </Card>

      {/* Contact Detail Drawer */}
      {selectedId && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40" onClick={() => setSelectedId(null)}>
          <div
            className="h-full w-full max-w-lg overflow-y-auto bg-white p-6 shadow-2xl dark:bg-stone-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-stone-200 pb-4 dark:border-stone-800">
              <h2 className="text-lg font-bold">Customer Profile</h2>
              <button onClick={() => setSelectedId(null)} className="rounded-lg p-1 text-stone-500 hover:bg-stone-100">
                <X className="h-5 w-5" />
              </button>
            </div>

            {detailQuery.isLoading || !detailQuery.data ? (
              <div className="mt-6 space-y-4">
                <Skeleton className="h-20 w-full" />
                <Skeleton className="h-40 w-full" />
              </div>
            ) : (
              <div className="mt-5 space-y-6">
                <div>
                  <h3 className="text-xl font-bold">{detailQuery.data.contact.customer_name}</h3>
                  <div className="mt-2 space-y-1.5 text-xs text-stone-600 dark:text-stone-400">
                    <p className="flex items-center gap-2"><Phone className="h-3.5 w-3.5" /> {detailQuery.data.contact.phone_number}</p>
                    {detailQuery.data.contact.company_name && (
                      <p className="flex items-center gap-2"><Building2 className="h-3.5 w-3.5" /> {detailQuery.data.contact.company_name}</p>
                    )}
                    {detailQuery.data.contact.city && (
                      <p className="flex items-center gap-2"><MapPin className="h-3.5 w-3.5" /> {detailQuery.data.contact.city}</p>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={detailQuery.data.contact.lead_status || 'new'}
                    onChange={(e) => leadStatusMutation.mutate({ id: selectedId, lead_status: e.target.value })}
                    className="h-8 rounded-lg border border-stone-200 bg-white px-2.5 text-xs font-medium dark:border-stone-700 dark:bg-stone-900"
                  >
                    <option value="new">Lead: New</option>
                    <option value="contacted">Lead: Contacted</option>
                    <option value="interested">Lead: Interested</option>
                    <option value="converted">Lead: Converted</option>
                    <option value="lost">Lead: Lost</option>
                  </select>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => consentMutation.mutate({ id: selectedId, consented: true })}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" /> Record Consent
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => optOutMutation.mutate(selectedId)}
                  >
                    <Ban className="h-3.5 w-3.5 text-amber-600" /> Mark Opt-Out
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => deleteMutation.mutate(selectedId)}
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Delete
                  </Button>
                </div>

                {detailQuery.data.contact.notes && (
                  <div className="rounded-xl bg-stone-50 p-3.5 text-xs dark:bg-stone-800/60">
                    <p className="font-semibold text-stone-700 dark:text-stone-300">Internal Notes</p>
                    <p className="mt-1 text-stone-600 dark:text-stone-400">{detailQuery.data.contact.notes}</p>
                  </div>
                )}

                <div>
                  <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-stone-500">
                    Scheduled Follow-Ups
                  </h4>
                  {detailQuery.data.scheduledFollowUps.length === 0 ? (
                    <p className="text-xs text-stone-500">No scheduled follow-ups.</p>
                  ) : (
                    <div className="space-y-2">
                      {detailQuery.data.scheduledFollowUps.map((f) => (
                        <div key={f.id} className="flex items-center justify-between rounded-xl border border-stone-200 p-2.5 text-xs dark:border-stone-800">
                          <span className="flex items-center gap-1.5"><Calendar className="h-3.5 w-3.5" /> {formatDateTime(f.run_at)}</span>
                          <Badge>{f.status}</Badge>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-stone-500">
                    Conversation History
                  </h4>
                  {detailQuery.data.messages.length === 0 ? (
                    <p className="text-xs text-stone-500">No messages exchanged yet.</p>
                  ) : (
                    <div className="space-y-2">
                      {detailQuery.data.messages.map((m) => (
                        <div
                          key={m.id}
                          className={`rounded-xl p-3 text-xs ${
                            m.direction === 'outbound'
                              ? 'bg-emerald-50 text-emerald-950 dark:bg-emerald-950/50 dark:text-emerald-100'
                              : 'bg-stone-100 text-stone-900 dark:bg-stone-800 dark:text-stone-100'
                          }`}
                        >
                          <p>{m.body}</p>
                          <p className="mt-1 text-[10px] opacity-70">
                            {m.direction} · {m.status} · {formatDateTime(m.created_at)}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Bulk Consent Confirmation Modal */}
      {showBulkConsent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setShowBulkConsent(false)}>
          <div
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl dark:bg-stone-900"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-lg font-bold">Approve Consent for All Contacts</h2>
            <p className="mt-2 text-xs text-stone-600 dark:text-stone-400">
              Confirm that all non-opted-out contacts in your list have provided explicit permission to receive WhatsApp messages from your business. Any contacts who previously opted out will remain excluded.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setShowBulkConsent(false)}>
                Cancel
              </Button>
              <Button onClick={() => bulkConsentMutation.mutate()} disabled={bulkConsentMutation.isPending}>
                {bulkConsentMutation.isPending ? 'Approving...' : 'Confirm & Approve All'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Create Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setShowCreate(false)}>
          <div
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl dark:bg-stone-900"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-lg font-bold">Add New Contact</h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createMutation.mutate();
              }}
              className="mt-4 space-y-4"
            >
              <div>
                <label className="mb-1 block text-xs font-medium">Contact Name *</label>
                <Input
                  required
                  autoFocus
                  placeholder="Ramesh Gowda"
                  value={form.customer_name}
                  onChange={(e) => setForm({ ...form, customer_name: e.target.value })}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Phone Number *</label>
                <Input
                  required
                  placeholder="9845012345 or +91..."
                  value={form.phone_number}
                  onChange={(e) => setForm({ ...form, phone_number: e.target.value })}
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setShowCreate(false)}>Cancel</Button>
                <Button type="submit" disabled={createMutation.isPending}>
                  {createMutation.isPending ? 'Saving...' : 'Save Contact'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
