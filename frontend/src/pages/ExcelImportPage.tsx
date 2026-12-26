import { useState } from 'react';
import { Upload, FileSpreadsheet, Download, CheckCircle2, AlertTriangle } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { useToast } from '@/components/ui/Toast';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';

const CONTACT_FIELDS = [
  { key: 'phone_number', label: 'Phone Number *' },
  { key: 'customer_name', label: 'Customer Name (Optional)' },
  { key: 'company_name', label: 'Company Name' },
  { key: 'email', label: 'Email' },
  { key: 'city', label: 'City' },
  { key: 'product', label: 'Product' },
  { key: 'order_number', label: 'Order Number' },
  { key: 'outstanding_amount', label: 'Outstanding Amount' },
  { key: 'due_date', label: 'Due Date' },
  { key: 'birthday', label: 'Birthday' },
  { key: 'category', label: 'Customer Category' },
  { key: 'notes', label: 'Notes' },
  { key: 'consent_status', label: 'Consent Status (Yes/No)' },
  { key: 'consent_date', label: 'Consent Date' },
];

export function ExcelImportPage() {
  const { toast } = useToast();
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [fileName, setFileName] = useState('');
  const [worksheets, setWorksheets] = useState<string[]>([]);
  const [selectedSheet, setSelectedSheet] = useState('');
  const [sheetsData, setSheetsData] = useState<
    Record<string, { headers: string[]; totalRows: number; previewRows: Record<string, unknown>[]; rows: Record<string, unknown>[] }>
  >({});
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [validation, setValidation] = useState<{
    validRows: Array<{ customer_name: string; phone_number: string; consented: boolean }>;
    duplicates: Array<{ rowIndex: number; phone_number: string; customer_name: string }>;
    invalidRows: Array<{ rowIndex: number; reason: string }>;
  } | null>(null);
  const [loading, setLoading] = useState(false);

  const handleFileUpload = async (file: File) => {
    setLoading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await apiRequest<{
        fileName: string;
        worksheets: string[];
        sheets: typeof sheetsData;
      }>('/imports/parse', { method: 'POST', body: formData });

      setFileName(res.fileName);
      setWorksheets(res.worksheets);
      const first = res.worksheets[0] ?? '';
      setSelectedSheet(first);
      setSheetsData(res.sheets);

      // Auto-map matching headers (including common phone column aliases)
      const headers = res.sheets[first]?.headers ?? [];
      const autoMap: Record<string, string> = {};
      for (const f of CONTACT_FIELDS) {
        const match = headers.find((h) => {
          const clean = h.toLowerCase().replace(/[^a-z]/g, '');
          if (clean === f.key.replace(/[^a-z]/g, '')) return true;
          if (f.key === 'phone_number') {
            return ['phone', 'phonenumber', 'mobile', 'mobilenumber', 'number', 'contact', 'contactnumber', 'whatsapp'].includes(clean);
          }
          return false;
        });
        if (match) autoMap[f.key] = match;
      }
      setMapping(autoMap);
      setStep(2);
    } catch (err) {
      toast({ title: 'Upload failed', description: (err as Error).message, type: 'error' });
    } finally {
      setLoading(false);
    }
  };

  const handleValidate = async () => {
    setLoading(true);
    try {
      const rows = sheetsData[selectedSheet]?.rows ?? [];
      const res = await apiRequest<NonNullable<typeof validation>>('/imports/validate', {
        method: 'POST',
        body: JSON.stringify({ rows, mapping }),
      });
      setValidation(res);
      setStep(3);
    } catch (err) {
      toast({ title: 'Validation failed', description: (err as Error).message, type: 'error' });
    } finally {
      setLoading(false);
    }
  };

  const handleConfirm = async () => {
    setLoading(true);
    try {
      const rows = sheetsData[selectedSheet]?.rows ?? [];
      const res = await apiRequest<{ importedCount: number }>('/imports/confirm', {
        method: 'POST',
        body: JSON.stringify({ fileName, worksheetName: selectedSheet, rows, mapping }),
      });
      toast({ title: `Imported ${res.importedCount} contacts`, type: 'success' });
      setStep(4);
    } catch (err) {
      toast({ title: 'Import failed', description: (err as Error).message, type: 'error' });
    } finally {
      setLoading(false);
    }
  };

  const downloadSample = async () => {
    const res = await apiRequest<Response>('/imports/template');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'hindustan-connect-sample-contacts.xlsx';
    a.click();
    URL.revokeObjectURL(url);
  };

  const currentSheet = sheetsData[selectedSheet];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Excel & CSV Import</h1>
          <p className="text-sm text-stone-500">
            Import .xlsx, .xls, or .csv spreadsheets with +91 normalization & consent verification
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={downloadSample}>
          <Download className="h-4 w-4" /> Download Sample Excel
        </Button>
      </div>

      {step === 1 && (
        <Card>
          <CardContent className="p-10">
            <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-stone-300 bg-stone-50/70 p-12 text-center hover:border-emerald-700 dark:border-stone-700 dark:bg-stone-900/40">
              <Upload className="mb-3 h-10 w-10 text-emerald-700" />
              <p className="text-sm font-semibold">Drag & drop or click to upload spreadsheet</p>
              <p className="mt-1 text-xs text-stone-500">Supports .xlsx, .xls, .csv up to 10 MB</p>
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                disabled={loading}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleFileUpload(f);
                }}
              />
            </label>
          </CardContent>
        </Card>
      )}

      {step === 2 && currentSheet && (
        <div className="space-y-6">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="flex items-center gap-2">
                <FileSpreadsheet className="h-4 w-4 text-emerald-700" /> {fileName}
              </CardTitle>
              <select
                value={selectedSheet}
                onChange={(e) => setSelectedSheet(e.target.value)}
                className="h-9 rounded-lg border border-stone-200 bg-white px-3 text-sm dark:border-stone-700 dark:bg-stone-900"
              >
                {worksheets.map((w) => (
                  <option key={w} value={w}>{w}</option>
                ))}
              </select>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
                Only <strong>Phone Number</strong> is required. Leave <strong>Customer Name</strong> on <em>— Skip —</em> to import phone numbers only (the phone number will be used as the contact name automatically).
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {CONTACT_FIELDS.map((field) => (
                  <div key={field.key}>
                    <label className="mb-1 block text-xs font-medium text-stone-600 dark:text-stone-400">
                      {field.label}
                    </label>
                    <select
                      value={mapping[field.key] ?? ''}
                      onChange={(e) => setMapping({ ...mapping, [field.key]: e.target.value })}
                      className="h-9 w-full rounded-lg border border-stone-200 bg-white px-3 text-sm dark:border-stone-700 dark:bg-stone-900"
                    >
                      <option value="">— Skip —</option>
                      {currentSheet.headers.map((h) => (
                        <option key={h} value={h}>{h}</option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>

              <div className="flex justify-end gap-2 pt-4">
                <Button variant="outline" onClick={() => setStep(1)}>Back</Button>
                <Button onClick={handleValidate} disabled={loading}>
                  {loading ? 'Validating...' : 'Validate & Preview'}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {step === 3 && validation && (
        <Card>
          <CardHeader>
            <CardTitle>Validation Summary</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="rounded-xl bg-emerald-50 p-4 dark:bg-emerald-950/40">
                <p className="text-xs text-emerald-700">Valid Contacts</p>
                <p className="text-2xl font-bold text-emerald-900 dark:text-emerald-200">{validation.validRows.length}</p>
              </div>
              <div className="rounded-xl bg-amber-50 p-4 dark:bg-amber-950/40">
                <p className="text-xs text-amber-700">Duplicates Skipped</p>
                <p className="text-2xl font-bold text-amber-900 dark:text-amber-200">{validation.duplicates.length}</p>
              </div>
              <div className="rounded-xl bg-red-50 p-4 dark:bg-red-950/40">
                <p className="text-xs text-red-700">Invalid Rows</p>
                <p className="text-2xl font-bold text-red-900 dark:text-red-200">{validation.invalidRows.length}</p>
              </div>
            </div>

            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>
                Importing a contact does <strong>not</strong> automatically grant WhatsApp messaging consent. Only rows with explicit consent (&quot;Yes&quot;/&quot;True&quot;) are marked consented.
              </span>
            </div>

            {validation.invalidRows.length > 0 && (
              <div className="max-h-40 overflow-y-auto rounded-xl border border-stone-200 p-3 text-xs dark:border-stone-800">
                {validation.invalidRows.map((r) => (
                  <div key={r.rowIndex} className="flex justify-between py-1">
                    <span>Row {r.rowIndex}</span>
                    <Badge variant="danger">{r.reason}</Badge>
                  </div>
                ))}
              </div>
            )}

            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setStep(2)}>Back</Button>
              <Button onClick={handleConfirm} disabled={loading || validation.validRows.length === 0}>
                {loading ? 'Importing...' : `Confirm & Save ${validation.validRows.length} Contacts`}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {step === 4 && (
        <Card>
          <CardContent className="flex flex-col items-center py-12 text-center">
            <CheckCircle2 className="h-12 w-12 text-emerald-700" />
            <h3 className="mt-3 text-lg font-bold">Import Completed</h3>
            <p className="mt-1 text-sm text-stone-500">Validated contacts have been saved to Supabase.</p>
            <Button className="mt-5" onClick={() => setStep(1)}>Import Another File</Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
