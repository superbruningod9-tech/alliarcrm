-- ALLIARCRM — Conversas · Chat interno da equipe (Multi-Equipe Real / Hierárquico)
-- Aditiva. Não remove nada. Não aplicar remotamente sem autorização. Não toca `whatsapp_messages`, `lead_events`, `leads`, `contacts`, `proposals`, `b2b_*`, `Integrações`, `Perfil`, `sidebar`.
-- Organização = `tenant`. Equipe = `team`. Multi-equipe: usuário em várias `team_members`; hierarquia `parent_team_id`; `organization admin` `is_tenant_admin`.
-- Cargo canais: `todos` podem criar canais; `team admin`/`org admin`. RLS no banco, não só frontend.

-- ---------- teams (Multi-Equipe Real hierárquico) ----------
CREATE TABLE IF NOT EXISTS public.teams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  name text NOT NULL,
  slug text,
  description text,
  parent_team_id uuid REFERENCES public.teams(id) ON DELETE SET NULL,
  root_team_id uuid,
  level integer NOT NULL DEFAULT 0,
  path text,
  visibility text NOT NULL DEFAULT 'team',  -- team | organization | parent
  created_by uuid,
  is_archived boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT teams_name_tenant UNIQUE (tenant_id, name)
);
CREATE INDEX IF NOT EXISTS idx_teams_tenant ON public.teams(tenant_id);
CREATE INDEX IF NOT EXISTS idx_teams_parent ON public.teams(parent_team_id);
CREATE INDEX IF NOT EXISTS idx_teams_root ON public.teams(root_team_id);

CREATE TABLE IF NOT EXISTS public.team_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  role text NOT NULL DEFAULT 'member',  -- member | admin ; `todos` pode criar canais; admin gerencia
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, team_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_team_members_user ON public.team_members(tenant_id, user_id);
CREATE INDEX IF NOT EXISTS idx_team_members_team ON public.team_members(team_id);

-- ---------- conversations ----------
CREATE TABLE IF NOT EXISTS public.internal_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  kind text NOT NULL,  -- direct | group | channel_public | channel_private
  name text,
  slug text,
  topic text,
  direct_key text,
  created_by uuid,
  is_archived boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_internal_conversations_team ON public.internal_conversations(tenant_id, team_id, kind);
CREATE UNIQUE INDEX IF NOT EXISTS idx_internal_conversations_direct ON public.internal_conversations(team_id, direct_key) WHERE kind='direct' AND direct_key IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_internal_conversations_slug ON public.internal_conversations(team_id, slug) WHERE slug IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.internal_conversation_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL REFERENCES public.internal_conversations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  role text NOT NULL DEFAULT 'member',
  joined_at timestamptz NOT NULL DEFAULT now(),
  muted boolean NOT NULL DEFAULT false,
  UNIQUE (conversation_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_icm_user ON public.internal_conversation_members(tenant_id, user_id);
CREATE INDEX IF NOT EXISTS idx_icm_conversation ON public.internal_conversation_members(conversation_id);

-- ---------- messages ----------
CREATE TABLE IF NOT EXISTS public.internal_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL REFERENCES public.internal_conversations(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL,
  body text NOT NULL DEFAULT '',
  reply_to_id uuid REFERENCES public.internal_messages(id) ON DELETE SET NULL,
  reference_kind text,           -- lead | company | contact | opportunity | proposal | task
  reference_id uuid,
  reference_tenant_id uuid,      -- sempre == tenant; revalida RLS ao abrir
  created_at timestamptz NOT NULL DEFAULT now(),
  edited_at timestamptz,
  deleted_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_internal_messages_conversation ON public.internal_messages(tenant_id, conversation_id, created_at);
CREATE INDEX IF NOT EXISTS idx_internal_messages_search ON public.internal_messages USING gin(to_tsvector('simple', body));

CREATE TABLE IF NOT EXISTS public.internal_message_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  message_id uuid NOT NULL REFERENCES public.internal_messages(id) ON DELETE CASCADE,
  storage_path text NOT NULL,
  mime_type text,
  size_bytes integer,
  original_name text,
  uploaded_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_imsg_attachments_message ON public.internal_message_attachments(message_id);

CREATE TABLE IF NOT EXISTS public.internal_message_reactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  message_id uuid NOT NULL REFERENCES public.internal_messages(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  emoji text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (message_id, user_id, emoji)
);
CREATE INDEX IF NOT EXISTS idx_imsg_reactions_message ON public.internal_message_reactions(message_id);

CREATE TABLE IF NOT EXISTS public.internal_message_reads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL REFERENCES public.internal_conversations(id) ON DELETE CASCADE,
  message_id uuid REFERENCES public.internal_messages(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  read_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (conversation_id, user_id, message_id)
);
CREATE INDEX IF NOT EXISTS idx_imsg_reads_user ON public.internal_message_reads(tenant_id, user_id, conversation_id);

-- ---------- notifications ----------
CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  team_id uuid REFERENCES public.teams(id) ON DELETE SET NULL,
  user_id uuid NOT NULL,
  kind text NOT NULL,
  title text NOT NULL DEFAULT '',
  body text NOT NULL DEFAULT '',
  reference_kind text,
  reference_id uuid,
  conversation_id uuid REFERENCES public.internal_conversations(id) ON DELETE SET NULL,
  message_id uuid REFERENCES public.internal_messages(id) ON DELETE SET NULL,
  dedupe_key text,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, dedupe_key)
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON public.notifications(tenant_id, user_id, read_at);

-- ---------- helpers + RLS ----------
CREATE OR REPLACE FUNCTION public.is_team_member(t uuid, team uuid, uid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.team_members WHERE tenant_id=t AND team_id=team AND user_id=uid)
      OR public.is_tenant_admin(t);
$$;

CREATE OR REPLACE FUNCTION public.can_access_conversation(conv uuid, uid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.internal_conversations c
    WHERE c.id=conv
      AND public.is_team_member(c.tenant_id, c.team_id, uid)
      AND (
        c.kind='channel_public'
        OR public.is_tenant_admin(c.tenant_id)
        OR EXISTS (SELECT 1 FROM public.internal_conversation_members m WHERE m.conversation_id=c.id AND m.user_id=uid)

      )
      AND (c.kind <> 'channel_private' OR EXISTS (SELECT 1 FROM public.internal_conversation_members m WHERE m.conversation_id=c.id AND m.user_id=uid) OR public.is_tenant_admin(c.tenant_id))
  );
$$;

-- teams
ALTER TABLE public.teams ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS teams_select ON public.teams;
CREATE POLICY teams_select ON public.teams FOR SELECT TO authenticated USING (public.is_member(tenant_id));
DROP POLICY IF EXISTS teams_insert ON public.teams;
CREATE POLICY teams_insert ON public.teams FOR INSERT TO authenticated WITH CHECK (public.is_member(tenant_id));
DROP POLICY IF EXISTS teams_update ON public.teams;
CREATE POLICY teams_update ON public.teams FOR UPDATE TO authenticated USING (public.is_tenant_admin(tenant_id) OR public.is_team_member(tenant_id,id,auth.uid())) WITH CHECK (public.is_member(tenant_id));
DROP POLICY IF EXISTS teams_delete ON public.teams;
CREATE POLICY teams_delete ON public.teams FOR DELETE TO authenticated USING (public.is_tenant_admin(tenant_id));

ALTER TABLE public.team_members ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS team_members_select ON public.team_members;
CREATE POLICY team_members_select ON public.team_members FOR SELECT TO authenticated USING (public.is_member(tenant_id));
DROP POLICY IF EXISTS team_members_insert ON public.team_members;
CREATE POLICY team_members_insert ON public.team_members FOR INSERT TO authenticated WITH CHECK (public.is_member(tenant_id) AND (public.is_tenant_admin(tenant_id) OR public.is_team_member(tenant_id,team_id,auth.uid())));
DROP POLICY IF EXISTS team_members_update ON public.team_members;
CREATE POLICY team_members_update ON public.team_members FOR UPDATE TO authenticated USING (public.is_member(tenant_id)) WITH CHECK (public.is_member(tenant_id));
DROP POLICY IF EXISTS team_members_delete ON public.team_members;
CREATE POLICY team_members_delete ON public.team_members FOR DELETE TO authenticated USING (public.is_tenant_admin(tenant_id) OR public.is_team_member(tenant_id,team_id,auth.uid()));

-- conversations
ALTER TABLE public.internal_conversations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ic_select ON public.internal_conversations;
CREATE POLICY ic_select ON public.internal_conversations FOR SELECT TO authenticated USING (public.can_access_conversation(id, auth.uid()) OR public.is_tenant_admin(tenant_id));
DROP POLICY IF EXISTS ic_insert ON public.internal_conversations;
CREATE POLICY ic_insert ON public.internal_conversations FOR INSERT TO authenticated WITH CHECK (public.is_team_member(tenant_id,team_id,auth.uid()) AND public.is_member(tenant_id));
DROP POLICY IF EXISTS ic_update ON public.internal_conversations;
CREATE POLICY ic_update ON public.internal_conversations FOR UPDATE TO authenticated USING (public.can_access_conversation(id, auth.uid()) OR public.is_tenant_admin(tenant_id)) WITH CHECK (public.is_member(tenant_id));
DROP POLICY IF EXISTS ic_delete ON public.internal_conversations;
CREATE POLICY ic_delete ON public.internal_conversations FOR DELETE TO authenticated USING (public.is_tenant_admin(tenant_id) OR public.is_team_member(tenant_id,team_id,auth.uid()));

ALTER TABLE public.internal_conversation_members ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS icm_select ON public.internal_conversation_members;
CREATE POLICY icm_select ON public.internal_conversation_members FOR SELECT TO authenticated USING (public.is_member(tenant_id));
DROP POLICY IF EXISTS icm_insert ON public.internal_conversation_members;
CREATE POLICY icm_insert ON public.internal_conversation_members FOR INSERT TO authenticated WITH CHECK (public.is_team_member(tenant_id,team_id,auth.uid()) AND public.is_member(tenant_id));
DROP POLICY IF EXISTS icm_update ON public.internal_conversation_members;
CREATE POLICY icm_update ON public.internal_conversation_members FOR UPDATE TO authenticated USING (public.is_member(tenant_id)) WITH CHECK (public.is_member(tenant_id));
DROP POLICY IF EXISTS icm_delete ON public.internal_conversation_members;
CREATE POLICY icm_delete ON public.internal_conversation_members FOR DELETE TO authenticated USING (public.is_tenant_admin(tenant_id) OR public.is_team_member(tenant_id,team_id,auth.uid()) OR user_id=auth.uid());

-- messages
ALTER TABLE public.internal_messages ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS im_select ON public.internal_messages;
CREATE POLICY im_select ON public.internal_messages FOR SELECT TO authenticated USING (public.can_access_conversation(conversation_id, auth.uid()));
DROP POLICY IF EXISTS im_insert ON public.internal_messages;
CREATE POLICY im_insert ON public.internal_messages FOR INSERT TO authenticated WITH CHECK (public.can_access_conversation(conversation_id, auth.uid()) AND sender_id=auth.uid() AND public.is_member(tenant_id));
DROP POLICY IF EXISTS im_update ON public.internal_messages;
CREATE POLICY im_update ON public.internal_messages FOR UPDATE TO authenticated USING (sender_id=auth.uid() OR public.is_tenant_admin(tenant_id)) WITH CHECK (public.is_member(tenant_id));
DROP POLICY IF EXISTS im_delete ON public.internal_messages;
CREATE POLICY im_delete ON public.internal_messages FOR DELETE TO authenticated USING (sender_id=auth.uid() OR public.is_tenant_admin(tenant_id));

ALTER TABLE public.internal_message_attachments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ima_select ON public.internal_message_attachments;
CREATE POLICY ima_select ON public.internal_message_attachments FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.internal_messages m WHERE m.id=message_id AND public.can_access_conversation(m.conversation_id, auth.uid())));
DROP POLICY IF EXISTS ima_insert ON public.internal_message_attachments;
CREATE POLICY ima_insert ON public.internal_message_attachments FOR INSERT TO authenticated WITH CHECK (public.is_member(tenant_id) AND EXISTS (SELECT 1 FROM public.internal_messages m WHERE m.id=message_id AND public.can_access_conversation(m.conversation_id, auth.uid())));
DROP POLICY IF EXISTS ima_delete ON public.internal_message_attachments;
CREATE POLICY ima_delete ON public.internal_message_attachments FOR DELETE TO authenticated USING (uploaded_by=auth.uid() OR public.is_tenant_admin(tenant_id));

ALTER TABLE public.internal_message_reactions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS imr_select ON public.internal_message_reactions;
CREATE POLICY imr_select ON public.internal_message_reactions FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.internal_messages m WHERE m.id=message_id AND public.can_access_conversation(m.conversation_id, auth.uid())));
DROP POLICY IF EXISTS imr_insert ON public.internal_message_reactions;
CREATE POLICY imr_insert ON public.internal_message_reactions FOR INSERT TO authenticated WITH CHECK (user_id=auth.uid() AND EXISTS (SELECT 1 FROM public.internal_messages m WHERE m.id=message_id AND public.can_access_conversation(m.conversation_id, auth.uid())));
DROP POLICY IF EXISTS imr_delete ON public.internal_message_reactions;
CREATE POLICY imr_delete ON public.internal_message_reactions FOR DELETE TO authenticated USING (user_id=auth.uid());

ALTER TABLE public.internal_message_reads ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS imread_select ON public.internal_message_reads;
CREATE POLICY imread_select ON public.internal_message_reads FOR SELECT TO authenticated USING (user_id=auth.uid() OR public.is_tenant_admin(tenant_id));
DROP POLICY IF EXISTS imread_insert ON public.internal_message_reads;
CREATE POLICY imread_insert ON public.internal_message_reads FOR INSERT TO authenticated WITH CHECK (user_id=auth.uid() AND public.can_access_conversation(conversation_id, auth.uid()));
DROP POLICY IF EXISTS imread_update ON public.internal_message_reads;
CREATE POLICY imread_update ON public.internal_message_reads FOR UPDATE TO authenticated USING (user_id=auth.uid()) WITH CHECK (user_id=auth.uid());

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS notif_select ON public.notifications;
CREATE POLICY notif_select ON public.notifications FOR SELECT TO authenticated USING (user_id=auth.uid());
DROP POLICY IF EXISTS notif_insert ON public.notifications;
CREATE POLICY notif_insert ON public.notifications FOR INSERT TO authenticated WITH CHECK (public.is_member(tenant_id));
DROP POLICY IF EXISTS notif_update ON public.notifications;
CREATE POLICY notif_update ON public.notifications FOR UPDATE TO authenticated USING (user_id=auth.uid()) WITH CHECK (user_id=auth.uid());
DROP POLICY IF EXISTS notif_delete ON public.notifications;
CREATE POLICY notif_delete ON public.notifications FOR DELETE TO authenticated USING (user_id=auth.uid() OR public.is_tenant_admin(tenant_id));

-- ---------- private storage bucket `internal-chat-attachments` ----------
INSERT INTO storage.buckets (id, name, public) VALUES ('internal-chat-attachments','internal-chat-attachments', false)
ON CONFLICT (id) DO UPDATE SET public=false;

DROP POLICY IF EXISTS istorage_select ON storage.objects;
CREATE POLICY istorage_select ON storage.objects FOR SELECT TO authenticated USING (
  bucket_id='internal-chat-attachments' AND public.is_member(((storage.foldername(name))[1])::uuid)
);
DROP POLICY IF EXISTS istorage_insert ON storage.objects;
CREATE POLICY istorage_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK (
  bucket_id='internal-chat-attachments' AND public.is_member(((storage.foldername(name))[1])::uuid)
);
DROP POLICY IF EXISTS istorage_update ON storage.objects;
CREATE POLICY istorage_update ON storage.objects FOR UPDATE TO authenticated USING (
  bucket_id='internal-chat-attachments' AND public.is_member(((storage.foldername(name))[1])::uuid)
);
DROP POLICY IF EXISTS istorage_delete ON storage.objects;
CREATE POLICY istorage_delete ON storage.objects FOR DELETE TO authenticated USING (
  bucket_id='internal-chat-attachments' AND public.is_member(((storage.foldername(name))[1])::uuid)
);

-- Realtime (presence e postgres_changes). `notifications`. 
DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.internal_messages;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.internal_message_reactions;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.internal_message_reads;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
