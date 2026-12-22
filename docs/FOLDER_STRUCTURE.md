# Hindustan Connect — Folder Structure

```text
hindustan-connect/
├── docs/
│   ├── ARCHITECTURE.md
│   ├── DATABASE_ERD.md
│   ├── API_SPECIFICATION.md
│   ├── FOLDER_STRUCTURE.md
│   ├── IMPLEMENTATION_ROADMAP.md
│   ├── DEPLOYMENT_VPS.md
│   ├── DEPLOYMENT_VERCEL.md
│   └── BACKUP_RECOVERY.md
├── supabase/
│   └── migrations/
│       └── 0001_initial_schema.sql
├── backend/
│   ├── Dockerfile
│   ├── package.json
│   ├── tsconfig.json
│   ├── vitest.config.ts
│   ├── .env.example
│   └── src/
│       ├── index.ts
│       ├── app.ts
│       ├── config/
│       │   ├── env.ts
│       │   ├── supabase.ts
│       │   └── redis.ts
│       ├── middleware/
│       │   ├── auth.ts
│       │   ├── rbac.ts
│       │   ├── rateLimit.ts
│       │   └── errorHandler.ts
│       ├── providers/
│       │   ├── messaging.interface.ts
│       │   ├── simulated.provider.ts
│       │   ├── whatsappWeb.provider.ts
│       │   └── providerManager.ts
│       ├── queues/
│       │   ├── connection.ts
│       │   ├── messageQueue.ts
│       │   ├── campaignQueue.ts
│       │   ├── sheetsSyncQueue.ts
│       │   └── automationQueue.ts
│       ├── services/
│       │   ├── phone.service.ts
│       │   ├── crypto.service.ts
│       │   ├── consent.service.ts
│       │   ├── template.service.ts
│       │   ├── messaging.service.ts
│       │   ├── excel.service.ts
│       │   ├── googleSheets.service.ts
│       │   ├── automation.service.ts
│       │   ├── ai.service.ts
│       │   └── audit.service.ts
│       ├── routes/
│       │   ├── health.routes.ts
│       │   ├── auth.routes.ts
│       │   ├── dashboard.routes.ts
│       │   ├── whatsapp.routes.ts
│       │   ├── contacts.routes.ts
│       │   ├── imports.routes.ts
│       │   ├── googleSheets.routes.ts
│       │   ├── templates.routes.ts
│       │   ├── conversations.routes.ts
│       │   ├── campaigns.routes.ts
│       │   ├── automations.routes.ts
│       │   ├── schedules.routes.ts
│       │   ├── ai.routes.ts
│       │   ├── team.routes.ts
│       │   └── settings.routes.ts
│       ├── sockets/
│       │   └── socketServer.ts
│       └── tests/
│           ├── phone.service.test.ts
│           ├── template.service.test.ts
│           ├── consent.service.test.ts
│           └── api.integration.test.ts
├── frontend/
│   ├── Dockerfile
│   ├── package.json
│   ├── tsconfig.json
│   ├── vite.config.ts
│   ├── tailwind.config.ts
│   ├── .env.example
│   └── src/
│       ├── main.tsx
│       ├── App.tsx
│       ├── index.css
│       ├── lib/
│       │   ├── api.ts
│       │   ├── supabase.ts
│       │   ├── socket.ts
│       │   └── utils.ts
│       ├── contexts/
│       │   ├── AuthContext.tsx
│       │   ├── ThemeContext.tsx
│       │   └── SocketContext.tsx
│       ├── components/
│       │   ├── ui/              # Shadcn-style primitives
│       │   ├── layout/          # AppShell, Sidebar, Topbar, CommandPalette
│       │   ├── common/          # EmptyState, StatusBadge, Skeletons
│       │   └── ai/              # Optional AI Assistant drawer/controls
│       └── pages/
│           ├── AuthPage.tsx
│           ├── DashboardPage.tsx
│           ├── LiveInboxPage.tsx
│           ├── ContactsPage.tsx
│           ├── CampaignsPage.tsx
│           ├── TemplatesPage.tsx
│           ├── AutomationsPage.tsx
│           ├── ExcelImportPage.tsx
│           ├── GoogleSheetsPage.tsx
│           ├── CalendarPage.tsx
│           ├── AnalyticsPage.tsx
│           ├── TeamManagementPage.tsx
│           ├── WhatsAppConnectionPage.tsx
│           └── SettingsPage.tsx
├── docker-compose.yml
├── .gitignore
└── package.json
```
