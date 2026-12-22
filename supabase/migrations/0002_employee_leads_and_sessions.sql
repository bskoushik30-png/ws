-- 0002: Employee Lead Ownership, Conversion Tracking & Per-Employee WhatsApp Sessions

-- 1. Add lead ownership & conversion status to contacts
ALTER TABLE public.contacts
  ADD COLUMN IF NOT EXISTS assigned_to UUID REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS lead_status TEXT NOT NULL DEFAULT 'new'
    CHECK (lead_status IN ('new', 'contacted', 'interested', 'converted', 'lost')),
  ADD COLUMN IF NOT EXISTS converted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES public.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_contacts_org_assigned ON public.contacts(organization_id, assigned_to);
CREATE INDEX IF NOT EXISTS idx_contacts_org_lead_status ON public.contacts(organization_id, lead_status);

-- 2. Allow each employee (user_id) in an organization to link their own WhatsApp number
ALTER TABLE public.whatsapp_connections
  ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE public.whatsapp_connections
  DROP CONSTRAINT IF EXISTS whatsapp_connections_organization_id_key;

CREATE UNIQUE INDEX IF NOT EXISTS idx_whatsapp_connections_org_user
  ON public.whatsapp_connections(organization_id, user_id);
