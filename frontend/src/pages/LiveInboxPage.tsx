import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Search, Send, CheckCheck, Check, Clock, AlertCircle, MessageSquare, FileText, Sparkles, RefreshCw } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useSocket } from '@/contexts/SocketContext';
import { useToast } from '@/components/ui/Toast';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/common/EmptyState';
import { formatDateTime } from '@/lib/utils';

interface Conversation {
  id: string;
  status: 'open' | 'resolved';
  unread_count: number;
  internal_notes?: string;
  last_message_at?: string;
  last_message_preview?: string;
  contacts: {
    id: string;
    customer_name: string;
    phone_number: string;
    company_name?: string;
    city?: string;
    category: string;
  };
}

interface Message {
  id: string;
  direction: 'inbound' | 'outbound';
  body: string;
  status: string;
  created_at: string;
}

export function LiveInboxPage() {
  const { activeOrg } = useAuth();
  const { socket } = useSocket();
  const { toast } = useToast();
  const qc = useQueryClient();

  const [filter, setFilter] = useState<'all' | 'unread' | 'assigned' | 'open' | 'resolved'>('all');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 250);
  const [selectedConvId, setSelectedConvId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [notes, setNotes] = useState('');

  const convsQuery = useQuery({
    queryKey: ['conversations', activeOrg?.organization_id, filter, debouncedSearch],
    queryFn: () =>
      apiRequest<{ conversations: Conversation[] }>(
        `/conversations?filter=${filter}&search=${encodeURIComponent(debouncedSearch)}`
      ),
    enabled: Boolean(activeOrg?.organization_id),
  });

  const messagesQuery = useQuery({
    queryKey: ['conversation-messages', selectedConvId],
    queryFn: () => apiRequest<{ messages: Message[] }>(`/conversations/${selectedConvId}/messages`),
    enabled: Boolean(selectedConvId),
  });

  const templatesQuery = useQuery({
    queryKey: ['templates-quick', activeOrg?.organization_id],
    queryFn: () => apiRequest<{ templates: Array<{ id: string; name: string; body: string }> }>('/templates'),
    enabled: Boolean(activeOrg?.organization_id),
  });

  useEffect(() => {
    if (!socket) return;
    const onMsg = () => {
      qc.invalidateQueries({ queryKey: ['conversations'] });
      if (selectedConvId) qc.invalidateQueries({ queryKey: ['conversation-messages', selectedConvId] });
    };
    socket.on('inbox:message', onMsg);
    socket.on('inbox:message_ack', onMsg);
    return () => {
      socket.off('inbox:message', onMsg);
      socket.off('inbox:message_ack', onMsg);
    };
  }, [socket, selectedConvId, qc]);

  const sendMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/conversations/${selectedConvId}/messages`, {
        method: 'POST',
        body: JSON.stringify({ body: draft }),
      }),
    onSuccess: () => {
      setDraft('');
      qc.invalidateQueries({ queryKey: ['conversation-messages', selectedConvId] });
      qc.invalidateQueries({ queryKey: ['conversations'] });
    },
    onError: (err: Error) => toast({ title: 'Send failed', description: err.message, type: 'error' }),
  });

  const updateConvMutation = useMutation({
    mutationFn: (patch: Record<string, unknown>) =>
      apiRequest(`/conversations/${selectedConvId}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }),
    onSuccess: () => {
      toast({ title: 'Conversation updated', type: 'success' });
      qc.invalidateQueries({ queryKey: ['conversations'] });
    },
  });

  const aiSuggestMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ suggestion: string; providerConfigured: boolean }>('/ai/suggest-reply', {
        method: 'POST',
        body: JSON.stringify({
          conversationId: selectedConvId,
          customerName: selectedConv?.contacts?.customer_name,
        }),
      }),
    onSuccess: (res) => {
      if (res.suggestion) setDraft(res.suggestion);
      else toast({ title: 'AI Provider not configured', description: 'Set AI_PROVIDER in backend .env', type: 'info' });
    },
  });

  const syncWhatsAppMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ chatsSynced: number; messagesSynced: number }>('/conversations/sync-whatsapp', {
        method: 'POST',
      }),
    onSuccess: (res) => {
      toast({
        title: 'WhatsApp chats synced',
        description: `Synced ${res.chatsSynced} chats and ${res.messagesSynced} new messages.`,
        type: 'success',
      });
      qc.invalidateQueries({ queryKey: ['conversations'] });
      if (selectedConvId) qc.invalidateQueries({ queryKey: ['conversation-messages', selectedConvId] });
    },
    onError: (err: Error) => toast({ title: 'Sync failed', description: err.message, type: 'error' }),
  });

  const conversations = convsQuery.data?.conversations ?? [];
  const selectedConv = conversations.find((c) => c.id === selectedConvId) ?? null;

  useEffect(() => {
    if (selectedConv) setNotes(selectedConv.internal_notes ?? '');
  }, [selectedConv]);

  const renderStatusIcon = (status: string) => {
    if (status === 'read') return <CheckCheck className="h-3.5 w-3.5 text-sky-500" />;
    if (status === 'delivered') return <CheckCheck className="h-3.5 w-3.5 text-stone-400" />;
    if (status === 'sent') return <Check className="h-3.5 w-3.5 text-stone-400" />;
    if (status === 'failed') return <AlertCircle className="h-3.5 w-3.5 text-red-500" />;
    return <Clock className="h-3 w-3 text-stone-400" />;
  };

  return (
    <div className="grid h-[calc(100vh-8rem)] grid-cols-1 overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm dark:border-stone-800 dark:bg-stone-900 lg:grid-cols-12">
      {/* Left Panel: Conversations */}
      <div className="flex flex-col border-r border-stone-200 dark:border-stone-800 lg:col-span-3">
        <div className="p-3 space-y-2 border-b border-stone-200 dark:border-stone-800">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-stone-500">Chats</span>
            <Button
              size="sm"
              variant="outline"
              onClick={() => syncWhatsAppMutation.mutate()}
              disabled={syncWhatsAppMutation.isPending}
              title="Pull existing chats and replies from your linked WhatsApp"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncWhatsAppMutation.isPending ? 'animate-spin' : ''}`} />
              {syncWhatsAppMutation.isPending ? 'Syncing...' : 'Sync WhatsApp'}
            </Button>
          </div>
          <div className="relative">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-stone-400" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search chats..."
              className="pl-9"
            />
          </div>
          <div className="flex gap-1 overflow-x-auto pb-1">
            {(['all', 'unread', 'assigned', 'open', 'resolved'] as const).map((f) => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium capitalize ${
                  filter === f
                    ? 'bg-emerald-800 text-white'
                    : 'bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-300'
                }`}
              >
                {f}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-stone-100 dark:divide-stone-800">
          {conversations.length === 0 ? (
            <div className="p-4 text-center text-xs text-stone-500">No conversations found</div>
          ) : (
            conversations.map((c) => (
              <button
                key={c.id}
                onClick={() => {
                  setSelectedConvId(c.id);
                  if (c.unread_count > 0) {
                    apiRequest(`/conversations/${c.id}`, {
                      method: 'PATCH',
                      body: JSON.stringify({ unread_count: 0 }),
                    }).then(() => qc.invalidateQueries({ queryKey: ['conversations'] }));
                  }
                }}
                className={`w-full p-3.5 text-left transition-colors hover:bg-stone-50 dark:hover:bg-stone-800/50 ${
                  selectedConvId === c.id ? 'bg-emerald-50/70 dark:bg-emerald-950/30' : ''
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-sm truncate">{c.contacts?.customer_name}</span>
                  {c.unread_count > 0 && (
                    <span className="flex h-5 min-w-[20px] items-center justify-center rounded-full bg-emerald-700 px-1.5 text-[10px] font-bold text-white">
                      {c.unread_count}
                    </span>
                  )}
                </div>
                <p className="mt-1 truncate text-xs text-stone-500">{c.last_message_preview || c.contacts?.phone_number}</p>
              </button>
            ))
          )}
        </div>
      </div>

      {/* Center Panel: Messages */}
      <div className="flex flex-col bg-[#EFEAE2]/60 dark:bg-stone-950 lg:col-span-6">
        {!selectedConv ? (
          <div className="flex flex-1 items-center justify-center p-6">
            <EmptyState
              icon={MessageSquare}
              title="Select a conversation"
              description="Choose a customer thread from the left panel to view messages and reply."
            />
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between border-b border-stone-200 bg-white px-4 py-3 dark:border-stone-800 dark:bg-stone-900">
              <div>
                <p className="font-semibold text-sm">{selectedConv.contacts?.customer_name}</p>
                <p className="text-xs text-stone-500 font-mono">{selectedConv.contacts?.phone_number}</p>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  updateConvMutation.mutate({
                    status: selectedConv.status === 'open' ? 'resolved' : 'open',
                  })
                }
              >
                {selectedConv.status === 'open' ? 'Mark Resolved' : 'Reopen'}
              </Button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
              {(messagesQuery.data?.messages ?? []).map((m) => (
                <div
                  key={m.id}
                  className={`flex ${m.direction === 'outbound' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[75%] rounded-2xl px-4 py-2.5 text-sm shadow-sm ${
                      m.direction === 'outbound'
                        ? 'bg-emerald-800 text-white rounded-br-sm'
                        : 'bg-white text-stone-900 rounded-bl-sm dark:bg-stone-800 dark:text-stone-100'
                    }`}
                  >
                    <p className="whitespace-pre-wrap">{m.body}</p>
                    <div className="mt-1 flex items-center justify-end gap-1 text-[10px] opacity-75">
                      <span>{formatDateTime(m.created_at)}</span>
                      {m.direction === 'outbound' && renderStatusIcon(m.status)}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="border-t border-stone-200 bg-white p-3 space-y-2 dark:border-stone-800 dark:bg-stone-900">
              <div className="flex items-center gap-2 overflow-x-auto">
                <FileText className="h-3.5 w-3.5 text-stone-400 shrink-0" />
                {(templatesQuery.data?.templates ?? []).slice(0, 4).map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setDraft(t.body)}
                    className="shrink-0 rounded-lg border border-stone-200 px-2 py-1 text-[11px] hover:border-emerald-700 dark:border-stone-700"
                  >
                    {t.name}
                  </button>
                ))}
                <button
                  onClick={() => aiSuggestMutation.mutate()}
                  className="ml-auto flex shrink-0 items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                >
                  <Sparkles className="h-3 w-3" /> AI Suggest
                </button>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (draft.trim()) sendMutation.mutate();
                }}
                className="flex gap-2"
              >
                <Input
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder="Type a WhatsApp message..."
                />
                <Button type="submit" disabled={!draft.trim() || sendMutation.isPending}>
                  <Send className="h-4 w-4" />
                </Button>
              </form>
            </div>
          </>
        )}
      </div>

      {/* Right Panel: Customer Context */}
      <div className="hidden lg:flex flex-col border-l border-stone-200 p-4 space-y-4 overflow-y-auto dark:border-stone-800 lg:col-span-3">
        {selectedConv ? (
          <>
            <div>
              <h3 className="text-sm font-bold">Customer Details</h3>
              <p className="mt-1 text-xs text-stone-500">{selectedConv.contacts?.company_name || 'Individual'}</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <Badge>{selectedConv.contacts?.category}</Badge>
                {selectedConv.contacts?.city && <Badge variant="outline">{selectedConv.contacts.city}</Badge>}
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-semibold uppercase tracking-wider text-stone-500">
                Internal Team Notes
              </label>
              <textarea
                rows={4}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full rounded-xl border border-stone-200 bg-stone-50 p-2.5 text-xs dark:border-stone-700 dark:bg-stone-800"
                placeholder="Add internal notes for your team..."
              />
              <Button
                size="sm"
                variant="outline"
                onClick={() => updateConvMutation.mutate({ internal_notes: notes })}
              >
                Save Notes
              </Button>
            </div>
          </>
        ) : (
          <p className="text-xs text-stone-500">Select a conversation to view customer context.</p>
        )}
      </div>
    </div>
  );
}
