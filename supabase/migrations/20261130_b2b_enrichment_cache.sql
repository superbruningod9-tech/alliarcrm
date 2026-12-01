-- Migration: Cache de enriquecimento B2B por domínio (evita re-cobrança de créditos)
-- NÃO EXECUTADA AUTOMATICAMENTE — revisar e aplicar no Supabase SQL Editor.

CREATE TABLE IF NOT EXISTS public.b2b_enrichment_cache (
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  provider text NOT NULL,
  domain text NOT NULL,
  payload jsonb NOT NULL,
  fetched_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, provider, domain)
);

COMMENT ON TABLE public.b2b_enrichment_cache IS
  'Cache de resultados de enriquecimento B2B por domínio. Evita consumir créditos do provedor para o mesmo domínio dentro do TTL.';

CREATE INDEX IF NOT EXISTS idx_b2b_enrichment_cache_expires
  ON public.b2b_enrichment_cache (expires_at);

ALTER TABLE public.b2b_enrichment_cache ENABLE ROW LEVEL SECURITY;

-- Leitura: membros do tenant. Escrita: apenas administradores (o backend usa service role).
DROP POLICY IF EXISTS "b2b_cache_select_member" ON public.b2b_enrichment_cache;
CREATE POLICY "b2b_cache_select_member"
  ON public.b2b_enrichment_cache
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.tenant_id = b2b_enrichment_cache.tenant_id
        AND ur.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "b2b_cache_write_admin" ON public.b2b_enrichment_cache;
CREATE POLICY "b2b_cache_write_admin"
  ON public.b2b_enrichment_cache
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.tenant_id = b2b_enrichment_cache.tenant_id
        AND ur.user_id = auth.uid()
        AND ur.role = 'admin'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.tenant_id = b2b_enrichment_cache.tenant_id
        AND ur.user_id = auth.uid()
        AND ur.role = 'admin'
    )
  );

-- Limpeza: a remoção de expirados pode ser feita por cron:
-- DELETE FROM public.b2b_enrichment_cache WHERE expires_at < now();
