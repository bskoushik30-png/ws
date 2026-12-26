import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { getUploadsDir } from '../config/env.js';
import { getSupabaseAdmin } from '../config/supabase.js';
import { AuthenticatedRequest, requireAuth } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import { AppError } from '../middleware/errorHandler.js';
import { extractTemplateVariables } from '../services/template.service.js';

const mediaUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

export const templatesRouter = Router();
templatesRouter.use(requireAuth);

const TEMPLATE_CATEGORIES = [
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
] as const;

const templateSchema = z.object({
  name: z.string().min(1).max(120),
  category: z.enum(TEMPLATE_CATEGORIES),
  body: z.string().min(1).max(4096),
  attachments: z
    .array(
      z.object({
        type: z.enum([
          'image',
          'pdf',
          'document',
          'button_url',
          'button_phone',
          'button_reply',
          'poll_question',
          'poll_option',
        ]),
        name: z.string(),
        url: z.string().min(1),
      })
    )
    .optional(),
  is_favorite: z.boolean().optional(),
});

templatesRouter.post('/upload-media', requirePermission('manage_templates'), mediaUpload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) throw new AppError(400, 'Image or document file is required');
    const ext = path.extname(req.file.originalname) || '.jpg';
    const filename = `${crypto.randomUUID()}${ext}`;
    const isImage = /\.(jpg|jpeg|png|webp|gif)$/i.test(ext);
    const contentType = req.file.mimetype || (isImage ? 'image/jpeg' : 'application/octet-stream');

    // Primary: Supabase Storage (uses 0 MB on Railway's volume and returns a permanent public URL)
    const supabase = getSupabaseAdmin();
    const bucket = 'template-media';
    const { data: buckets } = await supabase.storage.listBuckets();
    if (!(buckets ?? []).some((b) => b.name === bucket)) {
      await supabase.storage.createBucket(bucket, { public: true }).catch(() => {});
    }

    const { error: uploadErr } = await supabase.storage
      .from(bucket)
      .upload(filename, req.file.buffer, {
        contentType,
        upsert: true,
      });

    if (!uploadErr) {
      const { data: pub } = supabase.storage.from(bucket).getPublicUrl(filename);
      res.status(201).json({
        url: pub.publicUrl,
        name: req.file.originalname,
        type: isImage ? 'image' : 'document',
      });
      return;
    }

    // Fallback to local uploads dir only if Supabase Storage fails
    console.warn('[Templates] Supabase Storage upload failed, falling back to local disk:', uploadErr.message);
    const uploadsDir = getUploadsDir();
    await fs.mkdir(uploadsDir, { recursive: true });
    await fs.writeFile(path.join(uploadsDir, filename), req.file.buffer);

    const baseUrl = `${req.protocol}://${req.get('host')}`;
    const url = `${baseUrl}/uploads/${filename}`;

    res.status(201).json({
      url,
      name: req.file.originalname,
      type: isImage ? 'image' : 'document',
    });
  } catch (err) {
    next(err);
  }
});

templatesRouter.get('/', requirePermission('manage_templates'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const search = String(req.query.search ?? '').trim();
    const category = String(req.query.category ?? '').trim();
    const supabase = getSupabaseAdmin();

    let query = supabase
      .from('message_templates')
      .select('*')
      .eq('organization_id', req.organizationId!)
      .order('is_favorite', { ascending: false })
      .order('updated_at', { ascending: false });

    if (category && category !== 'All') query = query.eq('category', category);
    if (search) query = query.or(`name.ilike.%${search}%,body.ilike.%${search}%`);

    const { data, error } = await query;
    if (error) throw new AppError(500, error.message);
    res.json({ templates: data ?? [], categories: TEMPLATE_CATEGORIES });
  } catch (err) {
    next(err);
  }
});

templatesRouter.post('/', requirePermission('manage_templates'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const input = templateSchema.parse(req.body);
    const variables = extractTemplateVariables(input.body);
    const supabase = getSupabaseAdmin();

    const { data, error } = await supabase
      .from('message_templates')
      .insert({
        organization_id: req.organizationId!,
        name: input.name,
        category: input.category,
        body: input.body,
        variables,
        attachments: input.attachments ?? [],
        is_favorite: input.is_favorite ?? false,
        created_by: req.user!.id,
      })
      .select()
      .single();

    if (error) throw new AppError(500, error.message);
    res.status(201).json({ template: data });
  } catch (err) {
    next(err);
  }
});

templatesRouter.patch('/:id', requirePermission('manage_templates'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const input = templateSchema.partial().parse(req.body);
    const updates: Record<string, unknown> = { ...input };
    if (input.body) updates.variables = extractTemplateVariables(input.body);

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('message_templates')
      .update(updates)
      .eq('organization_id', req.organizationId!)
      .eq('id', req.params.id)
      .select()
      .single();

    if (error || !data) throw new AppError(404, 'Template not found');
    res.json({ template: data });
  } catch (err) {
    next(err);
  }
});

templatesRouter.post('/:id/duplicate', requirePermission('manage_templates'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const orgId = req.organizationId!;
    const supabase = getSupabaseAdmin();
    const { data: orig, error: fetchErr } = await supabase
      .from('message_templates')
      .select('*')
      .eq('organization_id', orgId)
      .eq('id', req.params.id)
      .single();

    if (fetchErr || !orig) throw new AppError(404, 'Template not found');

    const { data, error } = await supabase
      .from('message_templates')
      .insert({
        organization_id: orgId,
        name: `${orig.name} (Copy)`,
        category: orig.category,
        body: orig.body,
        variables: orig.variables,
        attachments: orig.attachments,
        is_favorite: false,
        created_by: req.user!.id,
      })
      .select()
      .single();

    if (error) throw new AppError(500, error.message);
    res.status(201).json({ template: data });
  } catch (err) {
    next(err);
  }
});

templatesRouter.delete('/:id', requirePermission('manage_templates'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const { error } = await supabase
      .from('message_templates')
      .delete()
      .eq('organization_id', req.organizationId!)
      .eq('id', req.params.id);
    if (error) throw new AppError(500, error.message);
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});
