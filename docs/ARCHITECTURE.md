# Hindustan Connect — System Architecture Document

## 1. Overview
**Hindustan Connect** is a self-hosted WhatsApp customer communication, CRM, campaign, and automation platform designed for businesses (default branding: *Hindustan Saw Mill, Mysuru, Karnataka — Est. 1971*). It enables teams to manage customer communications using their own WhatsApp Business number via an unofficial `whatsapp-web.js` + Puppeteer bridge, **without** requiring Meta WhatsApp Cloud API credentials or third-party messaging subscriptions.

> **Important Compliance & Risk Disclosure**
> The WhatsApp Web integration (`whatsapp-web.js`) is **unofficial** and automates WhatsApp Web via Puppeteer. Accounts may face rate limits, temporary locks, or bans if used for unsolicited messaging. Hindustan Connect enforces strict consent verification, opt-out handling, emergency stop controls, and disables live messaging by default until an administrator explicitly acknowledges these risks. A clean `IMessagingProvider` abstraction allows swapping in the official Meta WhatsApp Cloud API in the future without rewriting application logic.

## 2. High-Level Architecture

```
+-----------------------------------------------------------------------+
|                        FRONTEND (Vercel / Vite)                       |
|  React 18 + TypeScript + Tailwind CSS + Shadcn UI + Framer Motion     |
|  TanStack Query + TanStack Table + Recharts + Socket.IO Client        |
+----------------------------------+------------------------------------+
                                   | HTTPS REST + WSS (Socket.IO)
                                   v
+-----------------------------------------------------------------------+
|                   BACKEND API & WORKER (VPS / Docker)                 |
|  Node.js 22 + Express.js + TypeScript + Zod + Helmet + Rate Limiter   |
|  +-----------------------------------------------------------------+  |
|  | Messaging Provider Abstraction (IMessagingProvider)             |  |
|  |  - WhatsAppWebProvider (whatsapp-web.js + Puppeteer + LocalAuth)|  |
|  |  - SimulatedProvider (Dev / Automated Tests / Safe Dry-Run)     |  |
|  +-----------------------------------------------------------------+  |
|  | Background Job Engine (BullMQ + Redis)                          |  |
|  |  - Scheduled Messages Queue (Asia/Kolkata, Business Hours)      |  |
|  |  - Campaign Dispatch Queue (Consent & Idempotency Guarded)      |  |
|  |  - Google Sheets Sync Queue (Cron / Manual)                     |  |
|  |  - Automation Workflow Queue (Loop & Duplicate Guarded)         |  |
|  +-----------------------------------------------------------------+  |
+-------------------+-------------------------------+-------------------+
                    |                               |
                    v                               v
+-----------------------------------+   +-------------------------------+
|        SUPABASE PLATFORM          |   |           REDIS               |
|  - PostgreSQL + Row Level Security|   |  - BullMQ Job Queues          |
|  - Supabase Auth (JWT)            |   |  - Rate Limit & Idempotency   |
|  - Supabase Storage (Attachments) |   +-------------------------------+
+-----------------------------------+
                    |
                    v
+-----------------------------------+
|      EXTERNAL INTEGRATIONS        |
|  - Google OAuth 2.0 & Sheets API  |
|  - Optional AI Provider (Env-cfg) |
+-----------------------------------+
```

## 3. Core Architectural Principles
1. **Provider Abstraction (`IMessagingProvider`)**: All messaging goes through a unified interface (`connect`, `disconnect`, `logout`, `getStatus`, `sendMessage`, `onEvent`). `SimulatedProvider` is used in development and tests; `WhatsAppWebProvider` is used in production once risk is acknowledged.
2. **Strict Multi-Tenant Organization Isolation**: Every domain table includes `organization_id` protected by Supabase Row Level Security (RLS) policies and server-side RBAC middleware.
3. **Consent-First & Idempotent Messaging**:
   - No contact can be messaged in a campaign or automation without an active `contact_consents` record and absence of `contact_opt_outs`.
   - Every outgoing message uses an `idempotency_key` to prevent duplicate sends across retries or restarts.
   - An organization-wide `emergency_stop` flag immediately halts all automated/campaign dispatches.
4. **Encrypted Secrets at Rest**: Google OAuth refresh tokens and sensitive integration credentials are encrypted with AES-256-GCM using `ENCRYPTION_KEY` before database storage. WhatsApp LocalAuth session files remain exclusively on the persistent VPS volume and are never exposed to the frontend.
5. **Real-Time Event Pipeline**: `whatsapp-web.js` events (`qr`, `authenticated`, `ready`, `disconnected`, `message`, `message_ack`) are persisted to PostgreSQL and broadcast to authenticated organization rooms via Socket.IO.
