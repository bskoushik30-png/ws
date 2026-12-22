import { Router } from 'express';
import { z } from 'zod';
import { google } from 'googleapis';
import { getSupabaseAdmin } from '../config/supabase.js';
import { AuthenticatedRequest, requireAuth } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import { AppError } from '../middleware/errorHandler.js';
import { encryptSecret } from '../services/crypto.service.js';
import { createOAuthClient, getGoogleAuthUrl, syncGoogleSheetConnection } from '../services/googleSheets.service.js';
import { env } from '../config/env.js';

export const googleSheetsRouter = Router();

googleSheetsRouter.get('/auth-url', requireAuth, requirePermission('import_spreadsheets'), (req: AuthenticatedRequest, res) => {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    res.json({ configured: false, url: null });
    return;
  }
  const state = Buffer.from(JSON.stringify({ orgId: req.organizationId, userId: req.user!.id })).toString('base64url');
  res.json({ configured: true, url: getGoogleAuthUrl(state) });
});

googleSheetsRouter.get('/callback', async (req, res, next) => {
  try {
    const code = String(req.query.code ?? '');
    const stateRaw = String(req.query.state ?? '');
    if (!code || !stateRaw) throw new AppError(400, 'Missing OAuth code or state');

    const state = JSON.parse(Buffer.from(stateRaw, 'base64url').toString('utf8')) as { orgId: string; userId: string };
    const client = createOAuthClient();
    const { tokens } = await client.getToken(code);

    const supabase = getSupabaseAdmin();
    await supabase.from('spreadsheet_connections').insert({
      organization_id: state.orgId,
      spreadsheet_id: 'pending_selection',
      spreadsheet_name: 'Authorized Google Account',
      worksheet_name: 'Sheet1',
      encrypted_access_token: encryptSecret(tokens.access_token || ''),
      encrypted_refresh_token: tokens.refresh_token ? encryptSecret(tokens.refresh_token) : null,
      token_expires_at: tokens.expiry_date ? new Date(tokens.expiry_date).toISOString() : null,
      status: 'active',
      created_by: state.userId,
    });

    res.redirect(`${env.FRONTEND_URL}/google-sheets?connected=1`);
  } catch (err) {
    next(err);
  }
});

googleSheetsRouter.use(requireAuth);

googleSheetsRouter.get('/connections', requirePermission('import_spreadsheets'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('spreadsheet_connections')
      .select('id, spreadsheet_id, spreadsheet_name, worksheet_name, column_mapping, write_back_enabled, sync_interval_minutes, last_synced_at, status, created_at')
      .eq('organization_id', req.organizationId!)
      .neq('status', 'disconnected')
      .order('created_at', { ascending: false });
    if (error) throw new AppError(500, error.message);
    res.json({ connections: data ?? [] });
  } catch (err) {
    next(err);
  }
});

googleSheetsRouter.post('/connect', requirePermission('import_spreadsheets'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const input = z
      .object({
        connectionId: z.string().uuid(),
        spreadsheetId: z.string().min(5),
        spreadsheetName: z.string().min(1),
        worksheetName: z.string().min(1),
        columnMapping: z.record(z.string()),
        writeBackEnabled: z.boolean().default(false),
        syncIntervalMinutes: z.number().int().min(5).optional().nullable(),
      })
      .parse(req.body);

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('spreadsheet_connections')
      .update({
        spreadsheet_id: input.spreadsheetId,
        spreadsheet_name: input.spreadsheetName,
        worksheet_name: input.worksheetName,
        column_mapping: input.columnMapping,
        write_back_enabled: input.writeBackEnabled,
        sync_interval_minutes: input.syncIntervalMinutes ?? null,
      })
      .eq('organization_id', req.organizationId!)
      .eq('id', input.connectionId)
      .select()
      .single();

    if (error || !data) throw new AppError(404, 'Connection not found');
    res.json({ connection: data });
  } catch (err) {
    next(err);
  }
});

googleSheetsRouter.post('/:id/sync', requirePermission('import_spreadsheets'), async (req, res, next) => {
  try {
    const result = await syncGoogleSheetConnection(String(req.params.id));
    res.json(result);
  } catch (err) {
    next(err);
  }
});

googleSheetsRouter.get('/:id/logs', requirePermission('import_spreadsheets'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('spreadsheet_sync_logs')
      .select('*')
      .eq('organization_id', req.organizationId!)
      .eq('connection_id', req.params.id)
      .order('created_at', { ascending: false })
      .limit(20);
    if (error) throw new AppError(500, error.message);
    res.json({ logs: data ?? [] });
  } catch (err) {
    next(err);
  }
});

googleSheetsRouter.delete('/:id', requirePermission('import_spreadsheets'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    await supabase.from('spreadsheet_connections').update({ status: 'disconnected' }).eq('organization_id', req.organizationId!).eq('id', req.params.id);
    res.json({ disconnected: true });
  } catch (err) {
    next(err);
  }
});

void google;
