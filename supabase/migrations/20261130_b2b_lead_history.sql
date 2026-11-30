-- Migration: Histórico de mudanças de leads B2B (NÃO EXECUTADA)
-- Documentação apenas. Aplicar manualmente se desejado.

CREATE TABLE IF NOT EXISTS public.b2b_lead_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  lead_key text NOT NULL,
  field text NOT NULL,
  previous_value jsonb,
  new_value jsonb,
  detected_at timestamptz NOT NULL DEFAULT now(),
  source text NOT NULL,
  reason text
);

CREATE INDEX IF NOT EXISTS idx_b2b_lead_history_lead ON public.b2b_lead_history (tenant_id, lead_key, detected_at DESC);

ALTER TABLE public.b2b_lead_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "b2b_lead_history_select_member" ON public.b2b_lead_history;
CREATE POLICY "b2b_lead_history_select_member"
  ON public.b2b_lead_history
  FOR SELECT
  USING (
    EXISTS (SELECT 1 FROM public.user_roles ur
      WHERE ur.tenant_id = b2b_lead_history.tenant_id AND ur.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "b2b_lead_history_write_admin" ON public.b2b_lead_history;
CREATE POLICY "b2b_lead_history_write_admin"
  ON public.b2b_lead_history
  FOR ALL
  USING (
    EXISTS (SELECT 1 FROM public.user_roles ur
      WHERE ur.tenant_id = b2b_lead_history.tenant_id AND ur.user_id = auth.uid() AND ur.role = 'admin')
  )
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.user_roles ur
      WHERE ur.tenant_id = b2b_lead_history.tenant_id AND ur.user_id = auth.uid() AND ur.role = 'admin')
  );
