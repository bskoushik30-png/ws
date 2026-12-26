import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText, Plus, Star, Copy, Trash2, Search, Upload, ExternalLink, Phone, Reply, BarChart2 } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/components/ui/Toast';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/common/EmptyState';

interface TemplateButton {
  type: 'url' | 'phone' | 'quick_reply';
  label: string;
  value: string;
}

interface Template {
  id: string;
  name: string;
  category: string;
  body: string;
  variables: string[];
  is_favorite: boolean;
}

const VARIABLES = [
  'customer_name',
  'company_name',
  'product',
  'order_number',
  'amount',
  'due_date',
  'business_name',
  'city',
  'custom_field',
];

const CATEGORIES = [
  'Welcome messages',
  'Order updates',
  'Delivery notifications',
  'Payment reminders',
  'Customer follow-ups',
  'Birthday greetings',
  'Festival greetings',
  'Product availability',
  'Appointment reminders',
  'Customer support',
];

export function TemplatesPage() {
  const { activeOrg } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();

  const [search, setSearch] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Welcome messages');
  const [imageUrl, setImageUrl] = useState('');
  const [uploading, setUploading] = useState(false);
  const [buttons, setButtons] = useState<TemplateButton[]>([]);
  const [pollEnabled, setPollEnabled] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('Are you interested?');
  const [pollOptions, setPollOptions] = useState<string[]>(['Yes, send quote', 'Call me', 'Not now']);
  const [body, setBody] = useState(
    'Hello {{customer_name}},\n\nThank you for choosing {{business_name}}. Please let us know how we can assist you today.'
  );

  const formatButtonsForWhatsApp = (btns: TemplateButton[]) => {
    const valid = btns.filter((b) => b.label.trim() && (b.type === 'quick_reply' || b.value.trim()));
    if (valid.length === 0) return '';
    const lines: string[] = ['', '━━━━━━━━━━━━━━'];
    let replyIdx = 1;
    for (const b of valid) {
      if (b.type === 'url') lines.push(`🔗 ${b.label.trim()}: ${b.value.trim()}`);
      else if (b.type === 'phone') lines.push(`📞 ${b.label.trim()}: ${b.value.trim()}`);
      else lines.push(`↩️ Reply *${replyIdx++}* for ${b.label.trim()}`);
    }
    return '\n' + lines.join('\n');
  };

  const templatesQuery = useQuery({
    queryKey: ['templates', activeOrg?.organization_id, search],
    queryFn: () => apiRequest<{ templates: Template[] }>(`/templates?search=${encodeURIComponent(search)}`),
    enabled: Boolean(activeOrg?.organization_id),
  });

  const waStatusQuery = useQuery({
    queryKey: ['whatsapp-status', activeOrg?.organization_id],
    queryFn: () => apiRequest<{ liveStatus?: { providerType?: string } }>('/whatsapp/status'),
    enabled: Boolean(activeOrg?.organization_id),
    staleTime: 30_000,
  });

  const isMetaCloud = waStatusQuery.data?.liveStatus?.providerType === 'meta_cloud_api';

  const createMutation = useMutation({
    mutationFn: () => {
      const validButtons = buttons.filter(
        (b) => b.label.trim() && (b.type === 'quick_reply' || b.value.trim())
      );
      const attachments: Array<{ type: string; name: string; url: string }> = [];
      if (imageUrl.trim()) {
        attachments.push({ type: 'image', name: 'Campaign Image', url: imageUrl.trim() });
      }
      for (const b of validButtons) {
        attachments.push({
          type: b.type === 'url' ? 'button_url' : b.type === 'phone' ? 'button_phone' : 'button_reply',
          name: b.label.trim(),
          url: b.type === 'quick_reply' ? b.label.trim() : b.value.trim(),
        });
      }
      if (pollEnabled && pollQuestion.trim()) {
        const cleanOpts = pollOptions.map((o) => o.trim()).filter(Boolean).slice(0, 12);
        if (cleanOpts.length >= 2) {
          attachments.push({
            type: 'poll_question',
            name: pollQuestion.trim(),
            url: pollQuestion.trim(),
          });
          for (const opt of cleanOpts) {
            attachments.push({
              type: 'poll_option',
              name: opt,
              url: opt,
            });
          }
        }
      }
      return apiRequest('/templates', {
        method: 'POST',
        body: JSON.stringify({
          name,
          category,
          body: isMetaCloud ? body.trim() : `${body.trim()}${formatButtonsForWhatsApp(buttons)}`,
          attachments,
        }),
      });
    },
    onSuccess: () => {
      toast({ title: 'Template saved', type: 'success' });
      setName('');
      setImageUrl('');
      setButtons([]);
      setPollEnabled(false);
      qc.invalidateQueries({ queryKey: ['templates'] });
    },
    onError: (err: Error) => toast({ title: 'Failed', description: err.message, type: 'error' }),
  });

  const toggleFavMutation = useMutation({
    mutationFn: (t: Template) =>
      apiRequest(`/templates/${t.id}`, { method: 'PATCH', body: JSON.stringify({ is_favorite: !t.is_favorite }) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['templates'] }),
  });

  const duplicateMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/templates/${id}/duplicate`, { method: 'POST' }),
    onSuccess: () => {
      toast({ title: 'Template duplicated', type: 'success' });
      qc.invalidateQueries({ queryKey: ['templates'] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/templates/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast({ title: 'Template deleted', type: 'success' });
      qc.invalidateQueries({ queryKey: ['templates'] });
    },
  });

  const previewText = body
    .replace(/\{\{customer_name\}\}/g, 'Ramesh Gowda')
    .replace(/\{\{company_name\}\}/g, 'Mysuru Timber Traders')
    .replace(/\{\{product\}\}/g, 'Burma Teak Planks')
    .replace(/\{\{order_number\}\}/g, 'HSM-2026-101')
    .replace(/\{\{amount\}\}/g, '₹24,500')
    .replace(/\{\{due_date\}\}/g, '31 Dec 2026')
    .replace(/\{\{business_name\}\}/g, activeOrg?.organizations?.name || 'Hindustan Saw Mill')
    .replace(/\{\{city\}\}/g, 'Mysuru');

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Message Template Builder</h1>
        <p className="text-sm text-stone-500">Create reusable WhatsApp templates with validated dynamic variables</p>
      </div>

      {/* Visual Editor + WhatsApp Live Preview */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Create Template</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Input placeholder="Template name (e.g. Order Ready)" value={name} onChange={(e) => setName(e.target.value)} />
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="h-9 rounded-lg border border-stone-200 bg-white px-3 text-sm dark:border-stone-700 dark:bg-stone-900"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>

            <div>
              <p className="mb-1.5 text-xs font-medium text-stone-500">Insert Variable</p>
              <div className="flex flex-wrap gap-1.5">
                {VARIABLES.map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setBody((b) => `${b} {{${v}}}`)}
                    className="rounded-lg border border-stone-200 bg-stone-50 px-2 py-1 text-xs font-mono hover:border-emerald-700 dark:border-stone-700 dark:bg-stone-800"
                  >
                    {`{{${v}}}`}
                  </button>
                ))}
              </div>
            </div>

            <textarea
              rows={6}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              className="w-full rounded-xl border border-stone-200 bg-white p-3 text-sm focus:border-emerald-700 focus:outline-none dark:border-stone-700 dark:bg-stone-900"
            />

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <Input
                type="url"
                placeholder="Optional Image URL (or upload a file →)"
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                className="flex-1"
              />
              <label className="inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 text-xs font-medium text-stone-800 hover:bg-stone-50 shrink-0 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100">
                <Upload className="h-3.5 w-3.5" />
                {uploading ? 'Uploading...' : 'Upload Image'}
                <input
                  type="file"
                  accept="image/*,.pdf"
                  className="hidden"
                  disabled={uploading}
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    setUploading(true);
                    try {
                      const fd = new FormData();
                      fd.append('file', file);
                      const res = await apiRequest<{ url: string }>('/templates/upload-media', {
                        method: 'POST',
                        body: fd,
                      });
                      setImageUrl(res.url);
                      toast({ title: 'Image uploaded', type: 'success' });
                    } catch (err) {
                      toast({ title: 'Upload failed', description: (err as Error).message, type: 'error' });
                    } finally {
                      setUploading(false);
                    }
                  }}
                />
              </label>
            </div>

            {/* Action & Quick Reply Buttons (up to 3) */}
            <div className="space-y-2 rounded-xl border border-stone-200 p-3 dark:border-stone-800">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-medium text-stone-700 dark:text-stone-200">
                    Buttons (Call to Action / Quick Reply)
                  </p>
                  {isMetaCloud ? (
                    <p className="text-[11px] text-emerald-700 dark:text-emerald-400">
                      Official Meta Cloud API is active — Visit Website &amp; Quick Reply buttons will be sent as real native tappable WhatsApp buttons (max 3).
                    </p>
                  ) : (
                    <p className="text-[11px] text-amber-700 dark:text-amber-400">
                      WhatsApp Web does not support native tappable buttons (only Official Meta Cloud API does). Buttons are sent as clickable links &amp; numbered replies (max 3).
                    </p>
                  )}
                </div>
                {buttons.length < 3 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setButtons((prev) => [
                        ...prev,
                        { type: 'url', label: 'Visit Website', value: 'https://hindustansawmills.com' },
                      ])
                    }
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Button
                  </Button>
                )}
              </div>

              {buttons.map((btn, idx) => (
                <div key={idx} className="grid grid-cols-1 gap-2 sm:grid-cols-12 items-center">
                  <select
                    value={btn.type}
                    onChange={(e) => {
                      const nextType = e.target.value as TemplateButton['type'];
                      setButtons((prev) =>
                        prev.map((item, i) =>
                          i === idx
                            ? {
                                type: nextType,
                                label:
                                  nextType === 'url'
                                    ? 'Visit Website'
                                    : nextType === 'phone'
                                    ? 'Call Now'
                                    : 'Interested',
                                value: nextType === 'phone' ? '+917996222902' : nextType === 'url' ? 'https://' : '',
                              }
                            : item
                        )
                      );
                    }}
                    className="sm:col-span-4 h-9 rounded-lg border border-stone-200 bg-white px-2 text-xs dark:border-stone-700 dark:bg-stone-900"
                  >
                    <option value="url">Visit Website</option>
                    <option value="phone">Call Phone</option>
                    <option value="quick_reply">Quick Reply</option>
                  </select>
                  <Input
                    placeholder="Button text"
                    value={btn.label}
                    onChange={(e) =>
                      setButtons((prev) => prev.map((item, i) => (i === idx ? { ...item, label: e.target.value } : item)))
                    }
                    className={btn.type === 'quick_reply' ? 'sm:col-span-7' : 'sm:col-span-3'}
                  />
                  {btn.type !== 'quick_reply' && (
                    <Input
                      placeholder={btn.type === 'url' ? 'https://...' : '+917996222902'}
                      value={btn.value}
                      onChange={(e) =>
                        setButtons((prev) => prev.map((item, i) => (i === idx ? { ...item, value: e.target.value } : item)))
                      }
                      className="sm:col-span-4"
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => setButtons((prev) => prev.filter((_, i) => i !== idx))}
                    className="sm:col-span-1 flex justify-center text-red-500 hover:text-red-700"
                    title="Remove button"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>

            {/* Native Interactive WhatsApp Poll (tappable on WhatsApp Web for ₹0) */}
            <div className="space-y-2.5 rounded-xl border border-emerald-200 bg-emerald-50/40 p-3 dark:border-emerald-900/60 dark:bg-emerald-950/20">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="flex items-center gap-1.5 text-xs font-medium text-emerald-900 dark:text-emerald-200">
                    <BarChart2 className="h-3.5 w-3.5" /> Interactive Poll (Tappable · ₹0 on WhatsApp Web)
                  </p>
                  <p className="text-[11px] text-emerald-800/80 dark:text-emerald-300/80">
                    Sent right below your message as a real clickable WhatsApp poll customers can tap on their phone.
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant={pollEnabled ? 'outline' : 'primary'}
                  onClick={() => setPollEnabled((v) => !v)}
                >
                  {pollEnabled ? 'Remove Poll' : '+ Add Poll'}
                </Button>
              </div>

              {pollEnabled && (
                <div className="space-y-2 pt-1">
                  <Input
                    placeholder="Poll question (e.g. Are you interested?)"
                    value={pollQuestion}
                    onChange={(e) => setPollQuestion(e.target.value)}
                  />
                  <div className="space-y-1.5">
                    {pollOptions.map((opt, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <Input
                          placeholder={`Option ${idx + 1}`}
                          value={opt}
                          onChange={(e) =>
                            setPollOptions((prev) =>
                              prev.map((item, i) => (i === idx ? e.target.value : item))
                            )
                          }
                        />
                        {pollOptions.length > 2 && (
                          <button
                            type="button"
                            onClick={() => setPollOptions((prev) => prev.filter((_, i) => i !== idx))}
                            className="text-red-500 hover:text-red-700"
                            title="Remove option"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                  {pollOptions.length < 12 && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setPollOptions((prev) => [...prev, ''])}
                    >
                      <Plus className="h-3.5 w-3.5" /> Add Option
                    </Button>
                  )}
                </div>
              )}
            </div>

            <Button onClick={() => createMutation.mutate()} disabled={!name.trim() || createMutation.isPending}>
              <Plus className="h-4 w-4" /> Save Template
            </Button>
          </CardContent>
        </Card>

        <Card className="bg-[#EFEAE2] dark:bg-stone-900">
          <CardHeader>
            <CardTitle>Live WhatsApp Preview</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="max-w-sm overflow-hidden rounded-2xl rounded-tl-sm bg-white shadow-sm dark:bg-emerald-950">
              <div className="p-3 text-sm text-stone-900 whitespace-pre-wrap dark:text-stone-100">
                {imageUrl && (
                  <img
                    src={imageUrl}
                    alt="Template attachment"
                    className="mb-2 max-h-48 w-full rounded-xl object-cover"
                  />
                )}
                {previewText}
                {!isMetaCloud && formatButtonsForWhatsApp(buttons)}
                <p className="mt-2 text-right text-[10px] text-stone-400">11:30 AM ✓✓</p>
              </div>
              {isMetaCloud &&
                buttons.filter((b) => b.label.trim() && (b.type === 'quick_reply' || b.value.trim())).length > 0 && (
                  <div className="divide-y divide-stone-200 border-t border-stone-200 dark:divide-stone-800 dark:border-stone-800">
                    {buttons
                      .filter((b) => b.label.trim() && (b.type === 'quick_reply' || b.value.trim()))
                      .map((btn, idx) => (
                        <div
                          key={idx}
                          className="flex items-center justify-center gap-1.5 px-3 py-2.5 text-sm font-medium text-[#00A884]"
                        >
                          {btn.type === 'url' && <ExternalLink className="h-3.5 w-3.5" />}
                          {btn.type === 'phone' && <Phone className="h-3.5 w-3.5" />}
                          {btn.type === 'quick_reply' && <Reply className="h-3.5 w-3.5" />}
                          <span>{btn.label.trim()}</span>
                        </div>
                      ))}
                  </div>
                )}
            </div>
            {pollEnabled &&
              pollQuestion.trim() &&
              pollOptions.map((o) => o.trim()).filter(Boolean).length >= 2 && (
                <div className="mt-2 max-w-sm rounded-2xl rounded-tl-sm bg-white p-3.5 shadow-sm dark:bg-emerald-950">
                  <p className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                    {pollQuestion.trim()}
                  </p>
                  <p className="mt-0.5 text-[11px] text-stone-500 dark:text-stone-400">
                    Select one
                  </p>
                  <div className="mt-3 space-y-2.5">
                    {pollOptions
                      .map((o) => o.trim())
                      .filter(Boolean)
                      .map((opt, idx) => (
                        <div key={idx} className="space-y-1">
                          <div className="flex items-center justify-between gap-2 text-xs text-stone-800 dark:text-stone-200">
                            <span className="flex items-center gap-2">
                              <span className="inline-block h-4 w-4 rounded-full border-2 border-stone-400 dark:border-stone-500" />
                              {opt}
                            </span>
                            <span className="text-[11px] text-stone-400">0</span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-stone-100 dark:bg-stone-800" />
                        </div>
                      ))}
                  </div>
                  <p className="mt-2.5 text-right text-[10px] text-stone-400">11:30 AM ✓✓</p>
                </div>
              )}
          </CardContent>
        </Card>
      </div>

      {/* Saved Templates */}
      <div className="space-y-4">
        <div className="relative max-w-sm">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-stone-400" />
          <Input placeholder="Search templates..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
        </div>

        {(templatesQuery.data?.templates ?? []).length === 0 ? (
          <EmptyState icon={FileText} title="No templates yet" description="Create your first message template above." />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {(templatesQuery.data?.templates ?? []).map((t) => (
              <Card key={t.id} className="flex flex-col justify-between p-5">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h4 className="font-semibold">{t.name}</h4>
                      <Badge className="mt-1">{t.category}</Badge>
                    </div>
                    <button onClick={() => toggleFavMutation.mutate(t)} className="text-amber-500">
                      <Star className={`h-4 w-4 ${t.is_favorite ? 'fill-amber-400' : ''}`} />
                    </button>
                  </div>
                  <p className="mt-3 text-xs text-stone-600 whitespace-pre-wrap line-clamp-4 dark:text-stone-400">
                    {t.body}
                  </p>
                </div>
                <div className="mt-4 flex justify-end gap-2 border-t border-stone-100 pt-3 dark:border-stone-800">
                  <Button size="sm" variant="ghost" onClick={() => duplicateMutation.mutate(t.id)}>
                    <Copy className="h-3.5 w-3.5" />
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => deleteMutation.mutate(t.id)}>
                    <Trash2 className="h-3.5 w-3.5 text-red-600" />
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
