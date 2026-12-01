-- Migration: Chat interno vendedor-vendedor (equipe)
-- NÃO EXECUTADA AUTOMATICAMENTE. Revisar antes de aplicar.

CREATE TABLE IF NOT EXISTS public.team_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'text' CHECK (kind IN ('text','image','audio','file','contact')),
  body text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  attachment_path text,
  attachment_name text,
  attachment_mime text,
  attachment_size bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz,
  edited_at timestamptz,
  CONSTRAINT team_messages_sender_recipient_diff CHECK (sender_id <> recipient_id)
);

CREATE INDEX IF NOT EXISTS idx_team_messages_tenant_created
  ON public.team_messages (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_team_messages_tenant_sender_recipient_created
  ON public.team_messages (tenant_id, sender_id, recipient_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_team_messages_tenant_recipient_unread
  ON public.team_messages (tenant_id, recipient_id, read_at) WHERE read_at IS NULL;

ALTER TABLE public.team_messages ENABLE ROW LEVEL SECURITY;

-- Membros do tenant podem ler mensagens onde participam
DROP POLICY IF EXISTS "team_messages_select_participant" ON public.team_messages;
CREATE POLICY "team_messages_select_participant"
  ON public.team_messages
  FOR SELECT
  TO authenticated
  USING (
    (sender_id = auth.uid() OR recipient_id = auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.tenant_id = team_messages.tenant_id
        AND ur.user_id = auth.uid()
    )
  );

-- Remetente pode inserir mensagem no próprio tenant, para outro membro do tenant
DROP POLICY IF EXISTS "team_messages_insert_sender" ON public.team_messages;
CREATE POLICY "team_messages_insert_sender"
  ON public.team_messages
  FOR INSERT
  TO authenticated
  WITH CHECK (
    sender_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.tenant_id = team_messages.tenant_id
        AND ur.user_id = auth.uid()
    )
    AND EXISTS (
      SELECT 1 FROM public.user_roles ur2
      WHERE ur2.tenant_id = team_messages.tenant_id
        AND ur2.user_id = recipient_id
    )
  );

-- Destinatário pode marcar como lida; remetente pode editar próprio conteúdo (opcional)
DROP POLICY IF EXISTS "team_messages_update_participant" ON public.team_messages;
CREATE POLICY "team_messages_update_participant"
  ON public.team_messages
  FOR UPDATE
  TO authenticated
  USING (
    (sender_id = auth.uid() OR recipient_id = auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.tenant_id = team_messages.tenant_id
        AND ur.user_id = auth.uid()
    )
  )
  WITH CHECK (
    (sender_id = auth.uid() OR recipient_id = auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.tenant_id = team_messages.tenant_id
        AND ur.user_id = auth.uid()
    )
  );

-- Bucket de anexos do chat interno
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'team-chat',
  'team-chat',
  true,
  20971520, -- 20MB
  ARRAY[
    'image/png','image/jpeg','image/jpg','image/webp','image/gif',
    'audio/webm','audio/mpeg','audio/mp4','audio/ogg','audio/wav','audio/aac',
    'application/pdf','text/plain'
  ]
)
ON CONFLICT (id) DO UPDATE SET
  public = true,
  file_size_limit = 20971520,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname='storage' AND tablename='objects' AND policyname='team_chat_select_auth'
  ) THEN
    CREATE POLICY "team_chat_select_auth"
      ON storage.objects FOR SELECT
      TO authenticated
      USING (bucket_id = 'team-chat');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname='storage' AND tablename='objects' AND policyname='team_chat_insert_own'
  ) THEN
    CREATE POLICY "team_chat_insert_own"
      ON storage.objects FOR INSERT
      TO authenticated
      WITH CHECK (
        bucket_id = 'team-chat'
        AND (storage.foldername(name))[2] = auth.uid()::text
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname='storage' AND tablename='objects' AND policyname='team_chat_delete_own'
  ) THEN
    CREATE POLICY "team_chat_delete_own"
      ON storage.objects FOR DELETE
      TO authenticated
      USING (
        bucket_id = 'team-chat'
        AND (storage.foldername(name))[2] = auth.uid()::text
      );
  END IF;
END $$;
