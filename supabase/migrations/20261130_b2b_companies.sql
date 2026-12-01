-- Migration: Empresas B2B enriquecidas (payload rico + resolução de entidades)
-- NÃO EXECUTADA AUTOMATICAMENTE — revisar e aplicar no Supabase SQL Editor.

CREATE TABLE IF NOT EXISTS public.b2b_companies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  domain text NOT NULL,
  -- Domínio normalizado ou nome normalizado (sem sufixos legais) para deduplicar.
  entity_key text NOT NULL,
  name text NOT NULL DEFAULT '',
  company text NOT NULL DEFAULT '',
  -- Payload completo do provedor (setor, porte, tecnologias, etc.).
  attributes jsonb NOT NULL DEFAULT '{}'::jsonb,
  provider text NOT NULL DEFAULT 'apollo',
  -- Provedores que contribuíram para este registro (waterfall).
  sources text[] NOT NULL DEFAULT '{}',
  icp_score integer NOT NULL DEFAULT 0 CHECK (icp_score BETWEEN 0 AND 100),
  enriched_at timestamptz,
  imported_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, domain)
);

COMMENT ON TABLE public.b2b_companies IS
  'Empresas B2B enriquecidas por tenant. Guarda o payload rico e a pontuação de ICP; evita re-compra de créditos.';

CREATE INDEX IF NOT EXISTS idx_b2b_companies_tenant_entity
  ON public.b2b_companies (tenant_id, entity_key);

CREATE INDEX IF NOT EXISTS idx_b2b_companies_tenant_icp
  ON public.b2b_companies (tenant_id, icp_score DESC);

ALTER TABLE public.b2b_companies ENABLE ROW LEVEL SECURITY;

-- Leitura: membros do tenant.
DROP POLICY IF EXISTS "b2b_companies_select_member" ON public.b2b_companies;
CREATE POLICY "b2b_companies_select_member"
  ON public.b2b_companies
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.tenant_id = b2b_companies.tenant_id
        AND ur.user_id = auth.uid()
    )
  );

-- Escrita: apenas administradores (o backend também usa service role).
DROP POLICY IF EXISTS "b2b_companies_write_admin" ON public.b2b_companies;
CREATE POLICY "b2b_companies_write_admin"
  ON public.b2b_companies
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.tenant_id = b2b_companies.tenant_id
        AND ur.user_id = auth.uid()
        AND ur.role = 'admin'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.tenant_id = b2b_companies.tenant_id
        AND ur.user_id = auth.uid()
        AND ur.role = 'admin'
    )
  );
