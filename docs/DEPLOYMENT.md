# Hindustan Connect — Deployment & Operations Guide

## 1. Development Setup
1. Copy `backend/.env.example` to `backend/.env` and `frontend/.env.example` to `frontend/.env`.
2. Apply `supabase/migrations/0001_initial_schema.sql` in your Supabase SQL Editor.
3. Start Redis locally (`docker run -d -p 6379:6379 redis:7-alpine`).
4. Run `npm install` at the repository root.
5. Start backend (`npm run dev:backend`) and frontend (`npm run dev:frontend`).
6. Keep `WHATSAPP_PROVIDER=simulated` in development and automated tests.

## 2. Frontend Deployment (Vercel)
- Connect the repository to **Vercel**, setting the Root Directory to `frontend`.
- Build command: `npm run build` | Output directory: `dist`.
- Set environment variables in Vercel:
  - `VITE_API_URL=https://api.yourdomain.com/api/v1`
  - `VITE_SOCKET_URL=https://api.yourdomain.com`
  - `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`
- Never deploy the Puppeteer/`whatsapp-web.js` backend to Vercel serverless functions.

## 3. Persistent Backend Deployment (VPS + Docker Compose)
- Provision an Ubuntu 22.04+ VPS (2+ vCPU, 2GB+ RAM for Chromium).
- Install Docker & Docker Compose.
- Configure `backend/.env` with `NODE_ENV=production`, `WHATSAPP_PROVIDER=whatsapp_web`, strong `ENCRYPTION_KEY`, and Supabase Service Role Key.
- Launch persistent services:
  ```bash
  docker compose up -d --build
  ```
- Place Nginx or Caddy in front of port `4000` with HTTPS/WSS (`proxy_set_header Upgrade $http_upgrade;`).
- WhatsApp LocalAuth session files are persisted in the `wwebjs_sessions` Docker volume.

## 4. Backup & Recovery
- **Database**: Enable automated daily Supabase PostgreSQL backups and Point-in-Time Recovery (PITR).
- **WhatsApp Sessions**: Back up the `wwebjs_sessions` Docker volume securely (encrypted at rest) before VPS upgrades:
  ```bash
  docker run --rm -v hindustan-connect_wwebjs_sessions:/data -v $(pwd):/backup alpine tar czf /backup/wwebjs-sessions.tar.gz /data
  ```
- **Redis**: AOF persistence (`--appendonly yes`) is enabled in `docker-compose.yml` to preserve BullMQ scheduled jobs across restarts.
