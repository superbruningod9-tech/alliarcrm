-- Alliar CRM — Preferências de Notificação por Usuário
-- Fase 2: Notificações por e-mail, WhatsApp e preferências de usuário
-- Aplicação autorizada pelo usuário em 2026-12-03
-- Nenhuma tabela existente é alterada.

create table if not exists public.notification_preferences (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  
  -- Canais habilitados
  email_enabled boolean not null default true,
  whatsapp_enabled boolean not null default false,
  web_push_enabled boolean not null default true,
  in_app_enabled boolean not null default true,
  
  -- Tipos de notificação habilitados por canal
  email_types text[] not null default '{}' check (email_types && array['conversation','system','lead','payment','webhook','extension','reminder','alert']),
  whatsapp_types text[] not null default '{}' check (whatsapp_types && array['conversation','system','lead','payment','webhook','extension','reminder','alert']),
  web_push_types text[] not null default '{}' check (web_push_types && array['conversation','system','lead','payment','webhook','extension','reminder','alert']),
  in_app_types text[] not null default '{}' check (in_app_types && array['conversation','system','lead','payment','webhook','extension','reminder','alert']),
  
  -- Configurações de prioridade mínima por canal
  email_min_priority text not null default 'low' check (email_min_priority in ('low','medium','high','urgent')),
  whatsapp_min_priority text not null default 'high' check (whatsapp_min_priority in ('low','medium','high','urgent')),
  web_push_min_priority text not null default 'medium' check (web_push_min_priority in ('low','medium','high','urgent')),
  in_app_min_priority text not null default 'low' check (in_app_min_priority in ('low','medium','high','urgent')),
  
  -- Do Not Disturb (não perturbar)
  dnd_enabled boolean not null default false,
  dnd_start_time text not null default '22:00' check (dnd_start_time ~ '^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$'),
  dnd_end_time text not null default '08:00' check (dnd_end_time ~ '^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$'),
  
  -- Resumo diário
  daily_digest_enabled boolean not null default false,
  daily_digest_time text not null default '09:00' check (daily_digest_time ~ '^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$'),
  
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  
  unique (tenant_id, user_id)
);

create index if not exists notification_preferences_tenant_user_idx
  on public.notification_preferences (tenant_id, user_id);

alter table public.notification_preferences enable row level security;

grant select, insert, update, delete on public.notification_preferences to authenticated;

drop policy if exists notification_preferences_rw on public.notification_preferences;
create policy notification_preferences_rw on public.notification_preferences
  for all to authenticated
  using (user_id = auth.uid() and public.is_member(tenant_id))
  with check (user_id = auth.uid() and public.is_member(tenant_id));

-- Tabela de log de notificações enviadas (para auditoria e métricas)
create table if not exists public.notification_delivery_logs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  notification_id uuid references public.notifications(id) on delete set null,
  channel text not null check (channel in ('in_app', 'email', 'whatsapp', 'web_push')),
  status text not null check (status in ('sent', 'delivered', 'failed', 'pending')),
  provider text, -- ex: 'smtp', 'twilio', 'groq', 'firebase'
  provider_message_id text,
  error_message text,
  sent_at timestamptz not null default now()
);

create index if not exists notification_delivery_logs_tenant_user_sent_idx
  on public.notification_delivery_logs (tenant_id, user_id, sent_at desc);

alter table public.notification_delivery_logs enable row level security;

grant select, insert on public.notification_delivery_logs to authenticated;

drop policy if exists notification_delivery_logs_rw on public.notification_delivery_logs;
create policy notification_delivery_logs_rw on public.notification_delivery_logs
  for select to authenticated
  using (user_id = auth.uid() and public.is_member(tenant_id));

drop policy if exists notification_delivery_logs_insert on public.notification_delivery_logs;
create policy notification_delivery_logs_insert on public.notification_delivery_logs
  for insert to authenticated
  with check (user_id = auth.uid() and public.is_member(tenant_id));
