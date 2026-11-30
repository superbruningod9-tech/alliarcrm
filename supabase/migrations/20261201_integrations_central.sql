-- Central de Integrações — armazenamento server-side de configurações e eventos.
-- Migração ADITIVA: cria apenas tabelas novas, não altera nem remove dados existentes.
-- NÃO EXECUTADA AUTOMATICAMENTE — revisar e aplicar no Supabase SQL Editor com autorização.

-- 1. Configuração por tenant/provedor (segredo cifrado pela aplicação, AES-256-GCM).
CREATE TABLE IF NOT EXISTS public.integration_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  provider text NOT NULL,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  secret_ciphertext text,
  secret_hint text,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT integration_settings_tenant_provider_key UNIQUE (tenant_id, provider),
  CONSTRAINT integration_settings_provider_check CHECK (
    provider IN ('kiwify', 'hotmart', 'asaas', 'stripe', 'mercadopago', 'meta_ads', 'payments')
  )
);

COMMENT ON TABLE public.integration_settings IS
  'Configuração da Central de Integrações por tenant. O segredo é cifrado pela aplicação (AES-256-GCM) e nunca é exposto ao cliente.';

CREATE INDEX IF NOT EXISTS idx_integration_settings_tenant
  ON public.integration_settings (tenant_id);

-- 2. Eventos de webhook recebidos (fonte do histórico real).
CREATE TABLE IF NOT EXISTS public.integration_webhook_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  provider text NOT NULL,
  external_event_id text NOT NULL,
  event_type text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'received'
    CHECK (status IN ('received', 'processed', 'ignored', 'error', 'duplicate')),
  http_status integer,
  attempts integer NOT NULL DEFAULT 0,
  error text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  CONSTRAINT integration_webhook_events_unique UNIQUE (tenant_id, provider, external_event_id)
);

COMMENT ON TABLE public.integration_webhook_events IS
  'Histórico real de webhooks. Idempotência garantida por (tenant_id, provider, external_event_id). Payload armazenado sem credenciais.';

CREATE INDEX IF NOT EXISTS idx_integration_webhook_events_tenant_recent
  ON public.integration_webhook_events (tenant_id, received_at DESC);

CREATE INDEX IF NOT EXISTS idx_integration_webhook_events_status
  ON public.integration_webhook_events (tenant_id, status, received_at DESC);

CREATE INDEX IF NOT EXISTS idx_integration_webhook_events_provider
  ON public.integration_webhook_events (tenant_id, provider, received_at DESC);

-- 3. RLS: acesso somente via backend (service_role). Nenhuma policy para anon/authenticated.
--    A UI lê através de server functions autenticadas, que retornam apenas campos sanitizados.
ALTER TABLE public.integration_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.integration_webhook_events ENABLE ROW LEVEL SECURITY;

-- Garante que o service role mantém acesso (bypassa RLS por padrão; grants explícitos por clareza).
GRANT SELECT, INSERT, UPDATE, DELETE ON public.integration_settings TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.integration_webhook_events TO service_role;
