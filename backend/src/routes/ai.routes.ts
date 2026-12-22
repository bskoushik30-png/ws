import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { requireAuth } from '../middleware/auth.js';

export const aiRouter = Router();
aiRouter.use(requireAuth);

async function callConfiguredAI(prompt: string): Promise<string | null> {
  if (env.AI_PROVIDER === 'none' || !env.AI_API_KEY) {
    return null;
  }

  if (env.AI_PROVIDER === 'openai') {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.AI_API_KEY}`,
      },
      body: JSON.stringify({
        model: env.AI_MODEL || 'gpt-4o-mini',
        messages: [{ role: 'user', content: prompt }],
      }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    return data.choices?.[0]?.message?.content ?? null;
  }

  if (env.AI_PROVIDER === 'gemini') {
    const model = env.AI_MODEL || 'gemini-2.0-flash';
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${env.AI_API_KEY}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
        }),
      }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    return data.candidates?.[0]?.content?.parts?.[0]?.text ?? null;
  }

  return null;
}

aiRouter.post('/suggest-reply', async (req, res, next) => {
  try {
    const { customerName, context } = z
      .object({ customerName: z.string().optional(), context: z.string().optional() })
      .parse(req.body ?? {});

    if (env.AI_PROVIDER === 'none' || !env.AI_API_KEY) {
      res.json({ providerConfigured: false, suggestion: null, requiresReview: true });
      return;
    }

    const suggestion = await callConfiguredAI(
      `Draft a polite, concise WhatsApp business reply for customer ${customerName || 'Customer'}. Context: ${context || 'General enquiry'}.`
    );
    res.json({ providerConfigured: true, suggestion, requiresReview: true });
  } catch (err) {
    next(err);
  }
});

aiRouter.post('/translate', async (req, res, next) => {
  try {
    const { text, targetLanguage } = z
      .object({ text: z.string().min(1), targetLanguage: z.enum(['English', 'Kannada', 'Hindi']) })
      .parse(req.body);

    if (env.AI_PROVIDER === 'none' || !env.AI_API_KEY) {
      res.json({ providerConfigured: false, translated: null });
      return;
    }

    const translated = await callConfiguredAI(
      `Translate the following business WhatsApp message to ${targetLanguage}, preserving placeholders like {{customer_name}}:\n\n${text}`
    );
    res.json({ providerConfigured: true, translated });
  } catch (err) {
    next(err);
  }
});
