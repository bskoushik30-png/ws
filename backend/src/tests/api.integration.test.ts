import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';

describe('API Integration & Security Boundaries', () => {
  const app = createApp();

  it('GET /api/v1/health returns service status', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.service).toBe('hindustan-connect-backend');
  });

  it('blocks unauthenticated access to protected endpoints', async () => {
    const res = await request(app).get('/api/v1/contacts');
    expect(res.status).toBe(401);
  });

  it('blocks unauthenticated access to WhatsApp connection endpoints', async () => {
    const res = await request(app).post('/api/v1/whatsapp/connect');
    expect(res.status).toBe(401);
  });

  it('returns 404 for unknown endpoints', async () => {
    const res = await request(app).get('/api/v1/nonexistent');
    expect(res.status).toBe(404);
  });
});
