import * as XLSX from 'xlsx';
import { normalizePhoneNumber } from './phone.service.js';

export interface ParsedWorkbook {
  worksheets: string[];
  sheets: Record<string, { headers: string[]; rows: Record<string, unknown>[] }>;
}

export function parseSpreadsheetBuffer(buffer: Buffer): ParsedWorkbook {
  const workbook = XLSX.read(buffer, { type: 'buffer', raw: false });
  const sheets: ParsedWorkbook['sheets'] = {};

  for (const name of workbook.SheetNames) {
    const sheet = workbook.Sheets[name];
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
      defval: '',
      raw: false,
    });
    const headers = rows.length > 0 ? Object.keys(rows[0]) : [];
    sheets[name] = { headers, rows };
  }

  return {
    worksheets: workbook.SheetNames,
    sheets,
  };
}

export interface ValidatedImportRow {
  rowIndex: number;
  customer_name: string;
  phone_number: string;
  company_name?: string;
  email?: string;
  city?: string;
  product?: string;
  order_number?: string;
  outstanding_amount?: number | null;
  due_date?: string | null;
  birthday?: string | null;
  category: string;
  notes?: string;
  consented: boolean;
  consent_date?: string | null;
  custom_fields: Record<string, string>;
}

export interface InvalidImportRow {
  rowIndex: number;
  raw: Record<string, unknown>;
  reason: string;
}

export function validateImportRows(
  rows: Record<string, unknown>[],
  mapping: Record<string, string>,
  existingPhones: Set<string>
): {
  validRows: ValidatedImportRow[];
  duplicates: Array<{ rowIndex: number; phone_number: string; customer_name: string }>;
  invalidRows: InvalidImportRow[];
} {
  const validRows: ValidatedImportRow[] = [];
  const duplicates: Array<{ rowIndex: number; phone_number: string; customer_name: string }> = [];
  const invalidRows: InvalidImportRow[] = [];
  const seenInFile = new Set<string>();

  const getMapped = (row: Record<string, unknown>, field: string): string => {
    const col = mapping[field];
    if (!col) return '';
    const val = row[col];
    return val === null || val === undefined ? '' : String(val).trim();
  };

  rows.forEach((row, idx) => {
    const rowIndex = idx + 2; // 1-based + header
    const customerName = getMapped(row, 'customer_name');
    const rawPhone = getMapped(row, 'phone_number');

    if (!customerName) {
      invalidRows.push({ rowIndex, raw: row, reason: 'Missing customer name' });
      return;
    }

    const phoneRes = normalizePhoneNumber(rawPhone);
    if (!phoneRes.valid) {
      invalidRows.push({
        rowIndex,
        raw: row,
        reason: phoneRes.reason ?? 'Invalid phone number',
      });
      return;
    }

    if (seenInFile.has(phoneRes.normalized) || existingPhones.has(phoneRes.normalized)) {
      duplicates.push({
        rowIndex,
        phone_number: phoneRes.normalized,
        customer_name: customerName,
      });
      return;
    }
    seenInFile.add(phoneRes.normalized);

    // Explicit consent verification: never assume importing grants consent
    const consentRaw = getMapped(row, 'consent_status').toLowerCase();
    const consented = ['yes', 'true', '1', 'consented', 'opt-in', 'opted_in'].includes(consentRaw);

    const amountStr = getMapped(row, 'outstanding_amount').replace(/[^0-9.-]/g, '');
    const outstandingAmount = amountStr ? Number(amountStr) : null;

    const mappedCols = new Set(Object.values(mapping).filter(Boolean));
    const customFields: Record<string, string> = {};
    for (const [k, v] of Object.entries(row)) {
      if (!mappedCols.has(k) && v !== '' && v !== null && v !== undefined) {
        customFields[k] = String(v).trim();
      }
    }

    validRows.push({
      rowIndex,
      customer_name: customerName,
      phone_number: phoneRes.normalized,
      company_name: getMapped(row, 'company_name') || undefined,
      email: getMapped(row, 'email') || undefined,
      city: getMapped(row, 'city') || undefined,
      product: getMapped(row, 'product') || undefined,
      order_number: getMapped(row, 'order_number') || undefined,
      outstanding_amount: Number.isFinite(outstandingAmount) ? outstandingAmount : null,
      due_date: getMapped(row, 'due_date') || null,
      birthday: getMapped(row, 'birthday') || null,
      category: getMapped(row, 'category') || 'New customers',
      notes: getMapped(row, 'notes') || undefined,
      consented,
      consent_date: consented ? getMapped(row, 'consent_date') || new Date().toISOString() : null,
      custom_fields: customFields,
    });
  });

  return { validRows, duplicates, invalidRows };
}

export function buildSampleExcelBuffer(): Buffer {
  const sampleData = [
    {
      'Customer Name': 'Ramesh Gowda',
      'Phone Number': '9845012345',
      'Company Name': 'Mysuru Timber Traders',
      Email: 'ramesh@mysurutimber.in',
      City: 'Mysuru',
      Product: 'Burma Teak Planks',
      'Order Number': 'HSM-2026-101',
      'Outstanding Amount': '24500',
      'Due Date': '2026-12-31',
      Birthday: '1984-05-14',
      Category: 'Dealers',
      Notes: 'Prefers morning delivery',
      'Consent Status': 'Yes',
      'Consent Date': '2026-12-01',
    },
  ];
  const ws = XLSX.utils.json_to_sheet(sampleData);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Customers');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}
