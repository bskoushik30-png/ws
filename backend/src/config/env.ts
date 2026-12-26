import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const envSchema = z.object({
  PORT: z.coerce.number().default(4500),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  FRONTEND_URL: z.string().default('http://localhost:6100'),
  SUPABASE_URL: z.string().default(''),
  SUPABASE_ANON_KEY: z.string().default(''),
  SUPABASE_SERVICE_ROLE_KEY: z.string().default(''),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  ENCRYPTION_KEY: z.string().min(32).default('0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'),
  WHATSAPP_PROVIDER: z.enum(['simulated', 'whatsapp_web', 'meta_cloud_api']).default('simulated'),
  WWEBJS_SESSION_DIR: z.string().default('./.wwebjs_auth'),
  DEFAULT_BUSINESS_PHONE: z.string().default('+917996222902'),
  META_PHONE_NUMBER_ID: z.string().default(''),
  META_ACCESS_TOKEN: z.string().default(''),
  META_VERIFY_TOKEN: z.string().default(''),
  META_API_VERSION: z.string().default('v21.0'),
  GOOGLE_CLIENT_ID: z.string().default(''),
  GOOGLE_CLIENT_SECRET: z.string().default(''),
  GOOGLE_REDIRECT_URI: z.string().default('http://localhost:4000/api/v1/integrations/google/callback'),
  AI_PROVIDER: z.enum(['none', 'openai', 'gemini']).default('none'),
  AI_API_KEY: z.string().default(''),
  AI_MODEL: z.string().default(''),
  TALLYCRM_API_URL: z.string().default('http://localhost:4001/api/v1'),
  TALLYCRM_WEBHOOK_SECRET: z.string().default(''),
});

export const env = envSchema.parse(process.env);

export function getUploadsDir(): string {
  return path.resolve(env.WWEBJS_SESSION_DIR, 'uploads');
}
