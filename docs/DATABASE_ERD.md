# Hindustan Connect — Database Entity Relationship Diagram (ERD)

All tables use `UUID` primary keys (`gen_random_uuid()`), `created_at` and `updated_at` timestamps, foreign key constraints, and `organization_id` scoping for Row Level Security (RLS).

```mermaid
erDiagram
    organizations ||--o{ organization_members : has
    organizations ||--|| organization_settings : configures
    organizations ||--o{ roles : defines
    roles ||--o{ permissions : grants
    users ||--o{ organization_members : belongs_to
    roles ||--o{ organization_members : assigned_to

    organizations ||--o{ contacts : owns
    contacts ||--o{ contact_group_members : in
    contact_groups ||--o{ contact_group_members : contains
    contacts ||--o{ contact_tags : tagged_with
    contacts ||--o{ contact_custom_fields : has
    contacts ||--o{ contact_consents : records
    contacts ||--o{ contact_opt_outs : records

    organizations ||--o{ whatsapp_connections : manages
    organizations ||--o{ conversations : hosts
    contacts ||--o{ conversations : participates
    conversations ||--o{ messages : contains
    message_templates ||--o{ messages : renders

    organizations ||--o{ campaigns : runs
    message_templates ||--o{ campaigns : uses
    campaigns ||--o{ campaign_recipients : targets
    contacts ||--o{ campaign_recipients : receives

    organizations ||--o{ automation_workflows : defines
    automation_workflows ||--o{ workflow_executions : logs
    organizations ||--o{ scheduled_jobs : schedules

    organizations ||--o{ spreadsheet_connections : links
    spreadsheet_connections ||--o{ spreadsheet_sync_logs : logs
    organizations ||--o{ import_jobs : tracks

    organizations ||--o{ notifications : emits
    organizations ||--o{ audit_logs : records
```

## Table Summary (27 Tables)
1. `organizations` — Tenant root (name, slug, industry, established_year, emergency_stop).
2. `users` — Mirrors `auth.users` profile (id, email, full_name, avatar_url).
3. `roles` — Organization roles (`Super Admin`, `Admin`, `Manager`, `Support Agent`, `Viewer`).
4. `permissions` — Granular permission keys mapped to roles.
5. `organization_members` — User-to-organization membership with `role_id`.
6. `organization_settings` — Business profile, logo, brand colors, address, website, business hours, timezone (`Asia/Kolkata`), default language, signature, notification & data retention settings, unofficial WhatsApp risk acknowledgment.
7. `contacts` — Normalized phone (`+91...`), name, company, email, city, product, order_number, outstanding_amount, due_date, birthday, category, notes.
8. `contact_groups` — Named segments/groups.
9. `contact_group_members` — Many-to-many join (`contact_id`, `group_id`).
10. `contact_tags` — Custom tags per contact.
11. `contact_custom_fields` — Key/value custom attributes per contact.
12. `contact_consents` — Explicit consent status, source, recorded_at, recorded_by.
13. `contact_opt_outs` — Opt-out timestamp, reason, channel.
14. `whatsapp_connections` — Provider type (`whatsapp_web` | `simulated`), status, phone_number, account_name, qr_expires_at, last_connected_at, risk_acknowledged_at.
15. `conversations` — Contact conversation thread, assigned_to, status (`open` | `resolved`), unread_count, last_message_at.
16. `messages` — Direction (`inbound` | `outbound`), type, body, media_url, status (`draft`..`read`/`failed`/`skipped`), external_id, idempotency_key, error_description, status timestamps.
17. `message_templates` — Name, category, body, variables[], attachments[], is_favorite.
18. `campaigns` — Name, purpose, template_id, status, scheduled_at, approved_by, approved_at, stats.
19. `campaign_recipients` — Campaign target contacts, rendered_body, status, exclusion_reason, message_id.
20. `automation_workflows` — Name, trigger_type, trigger_config, conditions[], actions[], is_active.
21. `workflow_executions` — Workflow run log with deduplication key, status, error.
22. `scheduled_jobs` — Persistent BullMQ job mirror (job_type, bull_job_id, run_at, cron_expression, status, idempotency_key).
23. `spreadsheet_connections` — Google Sheet ID, worksheet, encrypted OAuth tokens, column_mapping, write_back_enabled, sync_interval.
24. `spreadsheet_sync_logs` — Sync runs, rows_processed, imported, updated, errors.
25. `import_jobs` — Excel/CSV import history, counts, invalid_rows_json.
26. `notifications` — In-app notification center items.
27. `audit_logs` — Immutable administrative action trail.
