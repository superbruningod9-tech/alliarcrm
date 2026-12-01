-- Migration: API keys por tenant para consumo externo da API B2B
-- NÃO EXECUTADA AUTOMATICAMENTE.

CREATE TABLE IF NOT EXISTS public.b2b_api_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  name text NOT NULL,
  key_prefix text NOT NULL,
  key_hash text NOT NULL UNIQUE,
  created_by uuid NOT NULL,
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_b2b_api_keys_tenant ON public.b2b_api_keys (tenant_id);
CREATE INDEX IF NOT EXISTS idx_b2b_api_keys_hash ON public.b2b_api_keys (key_hash);

ALTER TABLE public.b2b_api_keys ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "b2b_api_keys_select_admin" ON public.b2b_api_keys;
CREATE POLICY "b2b_api_keys_select_admin"
  ON public.b2b_api_keys
  FOR SELECT
  USING (
    EXISTS (SELECT 1 FROM public.user_roles ur
      WHERE ur.tenant_id = b2b_api_keys.tenant_id AND ur.user_id = auth.uid() AND ur.role = 'admin')
  );

DROP POLICY IF EXISTS "b2b_api_keys_write_admin" ON public.b2b_api_keys;
CREATE POLICY "b2b_api_keys_write_admin"
  ON public.b2b_api_keys
  FOR ALL
  USING (
    EXISTS (SELECT 1 FROM public.user_roles ur
      WHERE ur.tenant_id = b2b_api_keys.tenant_id AND ur.user_id = auth.uid() AND ur.role = 'admin')
  )
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.user_roles ur
      WHERE ur.tenant_id = b2b_api_keys.tenant_id AND ur.user_id = auth.uid() AND ur.role = 'admin')
  );
