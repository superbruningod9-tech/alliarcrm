-- Alliar CRM — Tabela de Notificações (Persistência no Supabase)
-- Aplicação autorizada pelo usuário em 2026-12-03 (Fase 1: Notificações no banco)
-- Nenhuma tabela existente é alterada.

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  type text not null check (type in ('conversation', 'system', 'lead', 'payment', 'webhook', 'extension', 'reminder', 'alert')),
  priority text not null default 'medium' check (priority in ('low', 'medium', 'high', 'urgent')),
  title text not null,
  message text not null,
  read boolean not null default false,
  read_at timestamptz,
  source text,
  source_id text,
  url text,
  actions jsonb default '[]'::jsonb,
  metadata jsonb default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists notifications_tenant_user_created_idx
  on public.notifications (tenant_id, user_id, created_at desc);

create index if not exists notifications_tenant_user_read_idx
  on public.notifications (tenant_id, user_id, read);

create index if not exists notifications_source_id_idx
  on public.notifications (source_id);

alter table public.notifications enable row level security;

grant select, insert, update, delete on public.notifications to authenticated;

drop policy if exists notifications_rw on public.notifications;
create policy notifications_rw on public.notifications
  for all to authenticated
  using (user_id = auth.uid() and public.is_member(tenant_id))
  with check (user_id = auth.uid() and public.is_member(tenant_id));

drop policy if exists notifications_insert_system on public.notifications;
create policy notifications_insert_system on public.notifications
  for insert to authenticated
  with check (user_id = auth.uid() and public.is_member(tenant_id));
