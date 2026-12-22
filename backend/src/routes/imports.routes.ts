import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { getSupabaseAdmin } from '../config/supabase.js';
import { AuthenticatedRequest, requireAuth } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import { AppError } from '../middleware/errorHandler.js';
import { buildSampleExcelBuffer, parseSpreadsheetBuffer, validateImportRows } from '../services/excel.service.js';
import { recordAuditLog } from '../services/audit.service.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = ['.xlsx', '.xls', '.csv'];
    const lower = file.originalname.toLowerCase();
    if (allowed.some((ext) => lower.endsWith(ext))) cb(null, true);
    else cb(new AppError(400, 'Only .xlsx, .xls, and .csv files are allowed'));
  },
});

export const importsRouter = Router();
importsRouter.use(requireAuth);

importsRouter.get('/template', (_req, res) => {
  const buf = buildSampleExcelBuffer();
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="hindustan-connect-sample-contacts.xlsx"');
  res.send(buf);
});

importsRouter.post('/parse', requirePermission('import_spreadsheets'), upload.single('file'), (req, res, next) => {
  try {
    if (!req.file) throw new AppError(400, 'Spreadsheet file is required');
    const parsed = parseSpreadsheetBuffer(req.file.buffer);
    res.json({
      fileName: req.file.originalname,
      worksheets: parsed.worksheets,
      sheets: Object.fromEntries(
        Object.entries(parsed.sheets).map(([name, data]) => [
          name,
          { headers: data.headers, totalRows: data.rows.length, previewRows: data.rows.slice(0, 15), rows: data.rows },
        ])
      ),
    });
  } catch (err) {
    next(err);
  }
});

importsRouter.post('/validate', requirePermission('import_spreadsheets'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const orgId = req.organizationId!;
    const { rows, mapping } = z.object({ rows: z.array(z.record(z.unknown())), mapping: z.record(z.string()) }).parse(req.body);
    const supabase = getSupabaseAdmin();
    const { data: existing } = await supabase.from('contacts').select('phone_number').eq('organization_id', orgId);
    const existingPhones = new Set((existing ?? []).map((c) => c.phone_number));
    res.json(validateImportRows(rows, mapping, existingPhones));
  } catch (err) {
    next(err);
  }
});

importsRouter.post('/confirm', requirePermission('import_spreadsheets'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const orgId = req.organizationId!;
    const { fileName, worksheetName, rows, mapping } = z
      .object({ fileName: z.string(), worksheetName: z.string(), rows: z.array(z.record(z.unknown())), mapping: z.record(z.string()) })
      .parse(req.body);
    const supabase = getSupabaseAdmin();
    const { data: existing } = await supabase.from('contacts').select('phone_number').eq('organization_id', orgId);
    const existingPhones = new Set((existing ?? []).map((c) => c.phone_number));
    const { validRows, duplicates, invalidRows } = validateImportRows(rows, mapping, existingPhones);

    let importedCount = 0;
    for (const row of validRows) {
      const { data: inserted, error } = await supabase
        .from('contacts')
        .insert({
          organization_id: orgId,
          customer_name: row.customer_name,
          phone_number: row.phone_number,
          company_name: row.company_name ?? null,
          email: row.email ?? null,
          city: row.city ?? null,
          product: row.product ?? null,
          order_number: row.order_number ?? null,
          outstanding_amount: row.outstanding_amount ?? null,
          due_date: row.due_date ?? null,
          birthday: row.birthday ?? null,
          category: row.category,
          notes: row.notes ?? null,
          source: 'excel_import',
        })
        .select('id')
        .single();

      if (!error && inserted) {
        importedCount += 1;
        await supabase.from('contact_consents').insert({
          organization_id: orgId,
          contact_id: inserted.id,
          consented: row.consented,
          consent_source: row.consented ? 'spreadsheet_import' : 'unverified_import',
          consent_date: row.consent_date ?? null,
          recorded_by: req.user!.id,
        });
        const cfEntries = Object.entries(row.custom_fields).map(([field_key, field_value]) => ({
          organization_id: orgId,
          contact_id: inserted.id,
          field_key,
          field_value,
        }));
        if (cfEntries.length) await supabase.from('contact_custom_fields').insert(cfEntries);
      }
    }

    const { data: job } = await supabase
      .from('import_jobs')
      .insert({
        organization_id: orgId,
        file_name: fileName,
        worksheet_name: worksheetName,
        total_rows: rows.length,
        imported_count: importedCount,
        duplicate_count: duplicates.length,
        invalid_count: invalidRows.length,
        invalid_rows: invalidRows.slice(0, 100),
        status: 'completed',
        created_by: req.user!.id,
      })
      .select()
      .single();

    await recordAuditLog({
      organizationId: orgId,
      actorUserId: req.user!.id,
      action: 'contacts.imported',
      resourceType: 'import_job',
      resourceId: job?.id,
      metadata: { fileName, importedCount, duplicates: duplicates.length, invalid: invalidRows.length },
    });

    res.status(201).json({ importedCount, duplicateCount: duplicates.length, invalidCount: invalidRows.length, job });
  } catch (err) {
    next(err);
  }
});

importsRouter.get('/history', requirePermission('import_spreadsheets'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('import_jobs')
      .select('*')
      .eq('organization_id', req.organizationId!)
      .order('created_at', { ascending: false })
      .limit(30);
    if (error) throw new AppError(500, error.message);
    res.json({ jobs: data ?? [] });
  } catch (err) {
    next(err);
  }
});
