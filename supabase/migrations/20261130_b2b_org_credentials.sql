-- Migration: Credencial B2B compartilhada por organização (ex.: Apollo da empresa)
-- NÃO EXECUTADA AUTOMATICAMENTE — revisar e aplicar no Supabase SQL Editor.

CREATE TABLE IF NOT EXISTS public.b2b_org_credentials (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  provider text NOT NULL,
  key_ciphertext text NOT NULL,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT b2b_org_credentials_tenant_provider_key UNIQUE (tenant_id, provider)
);

COMMENT ON TABLE public.b2b_org_credentials IS
  'Credencial B2B compartilhada pela organização (chave cifrada com AES-256-GCM). Usada quando o escopo das fontes é "organization".';

CREATE INDEX IF NOT EXISTS idx_b2b_org_credentials_tenant
  ON public.b2b_org_credentials (tenant_id);

-- RLS: apenas administradores do tenant enxergam/gerenciam a credencial.
-- O backend também usa o service role, que ignora RLS.
ALTER TABLE public.b2b_org_credentials ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "b2b_org_credentials_select_admin" ON public.b2b_org_credentials;
CREATE POLICY "b2b_org_credentials_select_admin"
  ON public.b2b_org_credentials
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.tenant_id = b2b_org_credentials.tenant_id
        AND ur.user_id = auth.uid()
        AND ur.role = 'admin'
    )
  );

DROP POLICY IF EXISTS "b2b_org_credentials_insert_admin" ON public.b2b_org_credentials;
CREATE POLICY "b2b_org_credentials_insert_admin"
  ON public.b2b_org_credentials
  FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.tenant_id = b2b_org_credentials.tenant_id
        AND ur.user_id = auth.uid()
        AND ur.role = 'admin'
    )
  );

DROP POLICY IF EXISTS "b2b_org_credentials_update_admin" ON public.b2b_org_credentials;
CREATE POLICY "b2b_org_credentials_update_admin"
  ON public.b2b_org_credentials
  FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.tenant_id = b2b_org_credentials.tenant_id
        AND ur.user_id = auth.uid()
        AND ur.role = 'admin'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.tenant_id = b2b_org_credentials.tenant_id
        AND ur.user_id = auth.uid()
        AND ur.role = 'admin'
    )
  );

DROP POLICY IF EXISTS "b2b_org_credentials_delete_admin" ON public.b2b_org_credentials;
CREATE POLICY "b2b_org_credentials_delete_admin"
  ON public.b2b_org_credentials
  FOR DELETE
  USING (
    EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.tenant_id = b2b_org_credentials.tenant_id
        AND ur.user_id = auth.uid()
        AND ur.role = 'admin'
    )
  );
