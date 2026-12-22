import { google } from 'googleapis';
import { env } from '../config/env.js';
import { decryptSecret, encryptSecret } from './crypto.service.js';
import { getSupabaseAdmin } from '../config/supabase.js';
import { normalizePhoneNumber } from './phone.service.js';

const SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.metadata.readonly',
];

export function createOAuthClient() {
  return new google.auth.OAuth2(
    env.GOOGLE_CLIENT_ID,
    env.GOOGLE_CLIENT_SECRET,
    env.GOOGLE_REDIRECT_URI
  );
}

export function getGoogleAuthUrl(state: string): string {
  const client = createOAuthClient();
  return client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: SCOPES,
    state,
  });
}

export async function getAuthedSheetsClient(connectionId: string) {
  const supabase = getSupabaseAdmin();
  const { data: conn, error } = await supabase
    .from('spreadsheet_connections')
    .select('*')
    .eq('id', connectionId)
    .single();

  if (error || !conn) throw new Error('Spreadsheet connection not found');

  const client = createOAuthClient();
  client.setCredentials({
    access_token: decryptSecret(conn.encrypted_access_token),
    refresh_token: conn.encrypted_refresh_token
      ? decryptSecret(conn.encrypted_refresh_token)
      : undefined,
  });

  client.on('tokens', async (tokens) => {
    const updates: Record<string, unknown> = {};
    if (tokens.access_token) updates.encrypted_access_token = encryptSecret(tokens.access_token);
    if (tokens.refresh_token) updates.encrypted_refresh_token = encryptSecret(tokens.refresh_token);
    if (Object.keys(updates).length) {
      await supabase.from('spreadsheet_connections').update(updates).eq('id', connectionId);
    }
  });

  return {
    conn,
    sheets: google.sheets({ version: 'v4', auth: client }),
  };
}

export async function syncGoogleSheetConnection(connectionId: string) {
  const supabase = getSupabaseAdmin();
  const { conn, sheets } = await getAuthedSheetsClient(connectionId);

  const response = await sheets.spreadsheets.values.get({
    spreadsheetId: conn.spreadsheet_id,
    range: `${conn.worksheet_name}!A1:Z1000`,
  });

  const rows = response.data.values ?? [];
  if (rows.length < 2) {
    return { rowsProcessed: 0, importedCount: 0, updatedCount: 0, errors: [] };
  }

  const headers = rows[0].map((h) => String(h).trim());
  const mapping = (conn.column_mapping ?? {}) as Record<string, string>;

  let importedCount = 0;
  let updatedCount = 0;
  const errors: Array<{ row: number; error: string }> = [];

  for (let i = 1; i < rows.length; i++) {
    const rawRow = rows[i];
    const rowObj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      rowObj[h] = rawRow[idx] ? String(rawRow[idx]).trim() : '';
    });

    const name = rowObj[mapping.customer_name || 'Customer Name'] || '';
    const rawPhone = rowObj[mapping.phone_number || 'Phone Number'] || '';
    const phone = normalizePhoneNumber(rawPhone);

    if (!name || !phone.valid) {
      errors.push({ row: i + 1, error: !name ? 'Missing name' : phone.reason || 'Invalid phone' });
      continue;
    }

    const { data: existing } = await supabase
      .from('contacts')
      .select('id')
      .eq('organization_id', conn.organization_id)
      .eq('phone_number', phone.normalized)
      .maybeSingle();

    if (existing) {
      await supabase
        .from('contacts')
        .update({
          customer_name: name,
          company_name: rowObj[mapping.company_name || 'Company Name'] || null,
          city: rowObj[mapping.city || 'City'] || null,
          product: rowObj[mapping.product || 'Product'] || null,
        })
        .eq('id', existing.id);
      updatedCount += 1;
    } else {
      await supabase.from('contacts').insert({
        organization_id: conn.organization_id,
        customer_name: name,
        phone_number: phone.normalized,
        company_name: rowObj[mapping.company_name || 'Company Name'] || null,
        city: rowObj[mapping.city || 'City'] || null,
        product: rowObj[mapping.product || 'Product'] || null,
        source: 'google_sheets',
      });
      importedCount += 1;
    }
  }

  await supabase.from('spreadsheet_sync_logs').insert({
    organization_id: conn.organization_id,
    connection_id: conn.id,
    status: errors.length > 0 ? 'partial' : 'success',
    rows_processed: rows.length - 1,
    imported_count: importedCount,
    updated_count: updatedCount,
    error_count: errors.length,
    errors: errors.slice(0, 50),
  });

  await supabase
    .from('spreadsheet_connections')
    .update({ last_synced_at: new Date().toISOString() })
    .eq('id', conn.id);

  return { rowsProcessed: rows.length - 1, importedCount, updatedCount, errors };
}
