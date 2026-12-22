# Hindustan Connect — API Endpoint Specification

Base URL: `/api/v1`  
Authentication: `Authorization: Bearer <supabase_jwt>` (all routes except `/health` and `/integrations/google/callback`).  
Tenant Context: `X-Organization-Id: <uuid>` (validated against `organization_members`).

## 1. Health & System
- `GET /health` — Backend, DB, Redis, Queue, and WhatsApp provider health.
- `GET /system/health` — Detailed organization system health (admin).

## 2. Auth & Organization
- `GET /auth/me` — Current user profile, organizations, roles, and permissions.
- `POST /auth/bootstrap` — Create initial organization (default: *Hindustan Saw Mill*) for new user.

## 3. Dashboard & Analytics
- `GET /dashboard/summary` — Real DB KPIs (total contacts, consented, sent, delivered, read, failed, pending replies, scheduled, active campaigns, new customers).
- `GET /dashboard/charts?range=30d` — Time-series messaging activity, delivery distribution, contact growth, campaign performance, response rate, daily interactions.
- `GET /analytics/overview?from=&to=` — Extended analytics & exportable metrics.

## 4. WhatsApp Connection
- `GET /whatsapp/status` — Current connection state, phone number, account name, provider mode, risk acknowledgment status.
- `POST /whatsapp/acknowledge-risk` — Record admin acknowledgment of unofficial WhatsApp Web risks & enable live provider.
- `POST /whatsapp/connect` — Start connection & emit QR code via Socket.IO.
- `POST /whatsapp/reconnect` — Manual reconnect using persistent session.
- `POST /whatsapp/logout` — Unlink device & clear session files.

## 5. Contacts & CRM
- `GET /contacts` — Paginated, searchable, filterable contact list.
- `POST /contacts` — Create contact (normalizes Indian phone to `+91...`).
- `GET /contacts/:id` — Full profile, tags, custom fields, consent, opt-out, conversation history, notes, scheduled follow-ups.
- `PATCH /contacts/:id` — Update contact, tags, custom fields, notes.
- `DELETE /contacts/:id` — Delete contact (GDPR/retention).
- `POST /contacts/:id/consent` — Record explicit consent.
- `POST /contacts/:id/opt-out` — Record opt-out.
- `POST /contacts/merge` — Merge duplicate contacts.
- `GET /contacts/export` — Export contacts as CSV/XLSX.
- `GET /contact-groups` | `POST /contact-groups` | `POST /contact-groups/:id/members`

## 6. Excel & CSV Import
- `POST /imports/parse` — Upload `.xlsx`/`.xls`/`.csv`, return worksheets & preview rows.
- `POST /imports/validate` — Validate phone normalization, duplicates, consent column, invalid rows.
- `POST /imports/confirm` — Persist validated contacts & create `import_jobs` record.
- `GET /imports/template` — Download sample `.xlsx` template.
- `GET /imports/history` — List past import jobs.

## 7. Google Sheets Integration
- `GET /integrations/google/auth-url` — Generate minimal-scope OAuth 2.0 URL.
- `GET /integrations/google/callback` — Exchange code, encrypt & store tokens.
- `GET /integrations/google/spreadsheets` — List authorized spreadsheets & sheets.
- `POST /integrations/google/connect` — Save spreadsheet connection, column mapping, write-back & sync schedule.
- `POST /integrations/google/:id/sync` — Trigger manual sync.
- `GET /integrations/google/:id/logs` — Sync history & errors.
- `DELETE /integrations/google/:id` — Disconnect spreadsheet.

## 8. Message Templates
- `GET /templates` — List/search/filter templates.
- `POST /templates` — Create template with variable validation.
- `PATCH /templates/:id` — Update / toggle favorite.
- `POST /templates/:id/duplicate` — Duplicate template.
- `DELETE /templates/:id` — Delete template.

## 9. Live Inbox & Messaging
- `GET /conversations` — Filter by unread, assigned, open/resolved, search.
- `GET /conversations/:id/messages` — Paginated message history.
- `POST /conversations/:id/messages` — Send text/template/attachment (enforces consent/opt-out & idempotency).
- `PATCH /conversations/:id` — Assign employee, mark read/unread, open/resolve, update notes.

## 10. Campaigns
- `GET /campaigns` — List campaigns with delivery stats.
- `POST /campaigns` — Create draft campaign.
- `GET /campaigns/:id` — Campaign details, recipients, exclusions, previews.
- `POST /campaigns/:id/approve` — Explicit administrator approval & enqueue/schedule.
- `POST /campaigns/:id/pause` | `POST /campaigns/:id/cancel`
- `GET /campaigns/:id/export` — Export campaign delivery report.

## 11. Automations & Scheduling
- `GET /automations` | `POST /automations` | `PATCH /automations/:id` | `DELETE /automations/:id`
- `GET /automations/:id/executions` — Execution logs.
- `GET /schedules` — Calendar & upcoming BullMQ jobs.
- `POST /schedules` — Schedule one-time or recurring message/task.
- `POST /schedules/:id/pause` | `POST /schedules/:id/cancel`

## 12. AI Assistant (Optional)
- `POST /ai/suggest-reply` — Suggest reply (requires human review).
- `POST /ai/generate-template` — Generate or improve template.
- `POST /ai/translate` — Translate between English, Kannada, Hindi.
- `POST /ai/summarize` — Summarize conversation & categorize enquiry.

## 13. Team, Settings & Security
- `GET /team/members` | `POST /team/invite` | `PATCH /team/members/:id/role` | `DELETE /team/members/:id`
- `GET /audit-logs` — Paginated audit log.
- `GET /notifications` | `PATCH /notifications/:id/read`
- `GET /settings` | `PATCH /settings` — Business branding, hours, retention, notifications.
- `POST /settings/emergency-stop` — Toggle emergency stop for all outgoing automated/campaign messages.
