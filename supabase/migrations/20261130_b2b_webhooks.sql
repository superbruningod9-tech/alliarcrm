-- Migration: Webhooks B2B por tenant
-- NÃO EXECUTADA AUTOMATICAMENTE.

CREATE TABLE IF NOT EXISTS public.b2b_webhooks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  url text NOT NULL,
  secret text NOT NULL,
  events text[] NOT NULL DEFAULT '{}',
  active boolean NOT NULL DEFAULT true,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_b2b_webhooks_tenant ON public.b2b_webhooks (tenant_id);

ALTER TABLE public.b2b_webhooks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "b2b_webhooks_select_admin" ON public.b2b_webhooks;
CREATE POLICY "b2b_webhooks_select_admin"
  ON public.b2b_webhooks
  FOR SELECT
  USING (
    EXISTS (SELECT 1 FROM public.user_roles ur
      WHERE ur.tenant_id = b2b_webhooks.tenant_id AND ur.user_id = auth.uid() AND ur.role = 'admin')
  );

DROP POLICY IF EXISTS "b2b_webhooks_write_admin" ON public.b2b_webhooks;
CREATE POLICY "b2b_webhooks_write_admin"
  ON public.b2b_webhooks
  FOR ALL
  USING (
    EXISTS (SELECT 1 FROM public.user_roles ur
      WHERE ur.tenant_id = b2b_webhooks.tenant_id AND ur.user_id = auth.uid() AND ur.role = 'admin')
  )
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.user_roles ur
      WHERE ur.tenant_id = b2b_webhooks.tenant_id AND ur.user_id = auth.uid() AND ur.role = 'admin')
  );
