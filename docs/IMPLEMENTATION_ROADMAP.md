# Hindustan Connect — Implementation Roadmap

| Phase | Scope | Verification Gate |
|---|---|---|
| **Phase 1** | Monorepo scaffold, Supabase SQL schema + RLS, Express + Zod + Auth/RBAC middleware, React + Tailwind + Shadcn UI shell, Command Palette (`Ctrl+K`), Dark/Light theme, Auth flow, Dashboard with real DB metrics & Recharts | Backend typecheck & unit tests; Frontend build |
| **Phase 2** | Contacts CRM (categories, tags, custom fields, consent, opt-out, duplicate merge, detail drawer), Excel/CSV 10-step import wizard with `+91` normalization & sample template, Visual Message Template Builder with live WhatsApp preview & variable validation | Phone normalization, template & consent unit tests; Frontend build |
| **Phase 3** | `IMessagingProvider` abstraction (`SimulatedProvider` + `WhatsAppWebProvider` via `whatsapp-web.js`), QR connection page with risk disclosure, Socket.IO real-time events, 3-column Live Inbox | Provider & messaging service tests; API integration tests |
| **Phase 4** | Google Sheets OAuth 2.0 (encrypted tokens, column mapping, sync logs, write-back), BullMQ + Redis persistent scheduling (`Asia/Kolkata`, business hours, idempotency, Calendar view) | Queue & schedule tests; Frontend build |
| **Phase 5** | 7-step Campaign Wizard (consent/opt-out exclusions, admin approval, pause/cancel, CSV export), Visual Automation Workflow Builder (Trigger -> Condition -> Action, loop/dedup guards), Analytics page | Campaign & automation logic tests |
| **Phase 6** | Team Management & Audit Logs, Optional AI Assistant (reply, template, EN/KN/HI translate, summarize), Settings & System Health + Emergency Stop, Dockerfiles, `docker-compose.yml`, `.env.example`, Deployment & Backup guides | Full backend test suite, TypeScript checks, Vite production build |
