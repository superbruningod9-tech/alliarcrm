-- Migration: Persistência configurável de fontes B2B (por organização ou individual)
-- NÃO EXECUTADA AUTOMATICAMENTE — revisar e aplicar no Supabase SQL Editor.

-- 1. Configuração de escopo por tenant (padrão: 'organization')
CREATE TABLE IF NOT EXISTS public.b2b_source_scope_settings (
  tenant_id uuid PRIMARY KEY REFERENCES public.tenants(id) ON DELETE CASCADE,
  scope text NOT NULL DEFAULT 'organization' CHECK (scope IN ('organization', 'individual')),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.b2b_source_scope_settings IS
  'Define se as fontes B2B do tenant são compartilhadas por organização ou individuais por usuário.';

-- 2. Estado das fontes B2B (compartilhado por tenant ou individual por tenant + usuário)
CREATE TABLE IF NOT EXISTS public.b2b_source_states (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  scope_type text NOT NULL CHECK (scope_type IN ('organization', 'individual')),
  user_id uuid NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  source_id text NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  authorized boolean NOT NULL DEFAULT true,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT b2b_source_states_scope_user_check CHECK (
    (scope_type = 'organization' AND user_id IS NULL)
    OR (scope_type = 'individual' AND user_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_b2b_source_states_org
  ON public.b2b_source_states (tenant_id, source_id)
  WHERE scope_type = 'organization';

CREATE UNIQUE INDEX IF NOT EXISTS uq_b2b_source_states_ind
  ON public.b2b_source_states (tenant_id, user_id, source_id)
  WHERE scope_type = 'individual';

CREATE INDEX IF NOT EXISTS idx_b2b_source_states_tenant
  ON public.b2b_source_states (tenant_id, scope_type, user_id);

COMMENT ON TABLE public.b2b_source_states IS
  'Estado (enabled/authorized) das fontes B2B por organização ou por usuário, preservando ambos os escopos.';

-- 3. Row-Level Security (RLS)
ALTER TABLE public.b2b_source_scope_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.b2b_source_states ENABLE ROW LEVEL SECURITY;

-- b2b_source_scope_settings: membros do tenant podem ler; apenas admins do tenant podem inserir/atualizar
DROP POLICY IF EXISTS "b2b_scope_select_tenant_member" ON public.b2b_source_scope_settings;
CREATE POLICY "b2b_scope_select_tenant_member"
  ON public.b2b_source_scope_settings
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.tenant_id = b2b_source_scope_settings.tenant_id
        AND ur.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "b2b_scope_insert_admin" ON public.b2b_source_scope_settings;
CREATE POLICY "b2b_scope_insert_admin"
  ON public.b2b_source_scope_settings
  FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.tenant_id = b2b_source_scope_settings.tenant_id
        AND ur.user_id = auth.uid()
        AND ur.role = 'admin'
    )
  );

DROP POLICY IF EXISTS "b2b_scope_update_admin" ON public.b2b_source_scope_settings;
CREATE POLICY "b2b_scope_update_admin"
  ON public.b2b_source_scope_settings
  FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.tenant_id = b2b_source_scope_settings.tenant_id
        AND ur.user_id = auth.uid()
        AND ur.role = 'admin'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.tenant_id = b2b_source_scope_settings.tenant_id
        AND ur.user_id = auth.uid()
        AND ur.role = 'admin'
    )
  );

-- b2b_source_states:
-- Leitura: membros do tenant leem estados 'organization' do seu tenant OU seus próprios estados 'individual'
DROP POLICY IF EXISTS "b2b_states_select" ON public.b2b_source_states;
CREATE POLICY "b2b_states_select"
  ON public.b2b_source_states
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.tenant_id = b2b_source_states.tenant_id
        AND ur.user_id = auth.uid()
    )
    AND (
      scope_type = 'organization'
      OR (scope_type = 'individual' AND user_id = auth.uid())
    )
  );

-- Escrita (INSERT): admin para 'organization'; próprio membro do tenant para 'individual'
DROP POLICY IF EXISTS "b2b_states_insert" ON public.b2b_source_states;
CREATE POLICY "b2b_states_insert"
  ON public.b2b_source_states
  FOR INSERT
  WITH CHECK (
    (
      scope_type = 'organization'
      AND user_id IS NULL
      AND EXISTS (
        SELECT 1 FROM public.user_roles ur
        WHERE ur.tenant_id = b2b_source_states.tenant_id
          AND ur.user_id = auth.uid()
          AND ur.role = 'admin'
      )
    )
    OR (
      scope_type = 'individual'
      AND user_id = auth.uid()
      AND EXISTS (
        SELECT 1 FROM public.user_roles ur
        WHERE ur.tenant_id = b2b_source_states.tenant_id
          AND ur.user_id = auth.uid()
      )
    )
  );

-- Escrita (UPDATE): admin para 'organization'; próprio membro do tenant para 'individual'
DROP POLICY IF EXISTS "b2b_states_update" ON public.b2b_source_states;
CREATE POLICY "b2b_states_update"
  ON public.b2b_source_states
  FOR UPDATE
  USING (
    (
      scope_type = 'organization'
      AND user_id IS NULL
      AND EXISTS (
        SELECT 1 FROM public.user_roles ur
        WHERE ur.tenant_id = b2b_source_states.tenant_id
          AND ur.user_id = auth.uid()
          AND ur.role = 'admin'
      )
    )
    OR (
      scope_type = 'individual'
      AND user_id = auth.uid()
      AND EXISTS (
        SELECT 1 FROM public.user_roles ur
        WHERE ur.tenant_id = b2b_source_states.tenant_id
          AND ur.user_id = auth.uid()
      )
    )
  )
  WITH CHECK (
    (
      scope_type = 'organization'
      AND user_id IS NULL
      AND EXISTS (
        SELECT 1 FROM public.user_roles ur
        WHERE ur.tenant_id = b2b_source_states.tenant_id
          AND ur.user_id = auth.uid()
          AND ur.role = 'admin'
      )
    )
    OR (
      scope_type = 'individual'
      AND user_id = auth.uid()
      AND EXISTS (
        SELECT 1 FROM public.user_roles ur
        WHERE ur.tenant_id = b2b_source_states.tenant_id
          AND ur.user_id = auth.uid()
      )
    )
  );
