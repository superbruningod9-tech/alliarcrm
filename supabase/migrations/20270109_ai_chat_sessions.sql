-- Alliar AI — Tabela de sessões de chat inline
-- Etapa 9: Chatbot Inline Copiloto
-- Armazena histórico de conversas, contexto e tracking de tools

create table if not exists public.ai_chat_sessions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  session_name text not null default 'default',  -- nome da conversa/experimento
  page_url text,  -- URL da página onde o chat foi aberto
  context_data jsonb default '{}'::jsonb,  -- contexto adicional (dados do lead, empresa, etc.)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.ai_chat_sessions is 'Sessões do chatbot inline Copiloto - rastreia conversas, contexto e tracking de tools B2B';

comment on column public.ai_chat_sessions.tenant_id is 'ID do tenant/Organization (RLS)';
comment on column public.ai_chat_sessions.user_id is 'ID do usuário autenticado';
comment on column public.ai_chat_sessions.session_name is 'Nome identificador da sessão de chat';
comment on column public.ai_chat_sessions.page_url is 'URL da página onde o chat foi aberto';
comment on column public.ai_chat_sessions.context_data is 'Contexto JSON: lead_id, company_name, current_page, etc.';
comment on column public.ai_chat_sessions.created_at is 'Data de criação da sessão';
comment on column public.ai_chat_sessions.updated_at is 'Última atualização da sessão';

-- Índices para performance e RLS
create index if not exists ai_chat_sessions_tenant_user_idx
  on public.ai_chat_sessions (tenant_id, user_id);

create index if not exists ai_chat_sessions_page_idx
  on public.ai_chat_sessions (page_url);

create index if not exists ai_chat_sessions_created_idx
  on public.ai_chat_sessions (created_at desc);

-- Trigger para updated_at automático
create or replace function public.handle_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql security definer;

create trigger on_ai_chat_sessions_updated
  before update on public.ai_chat_sessions
  for each row
  execute function public.handle_updated_at();