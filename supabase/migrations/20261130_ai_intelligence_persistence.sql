-- Alliar AI Intelligence — persistência de uso, limites, treinos e alertas ignorados.
-- Aplicação autorizada pelo usuário em 2026-11-30.
-- Nenhuma tabela existente é alterada.

create table if not exists public.ai_usage_limits (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  monthly_token_limit integer not null default 0 check (monthly_token_limit >= 0),
  allow_paid boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, user_id)
);

create table if not exists public.ai_usage_logs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  provider text not null,
  model text not null,
  feature text not null,
  input_tokens integer,
  output_tokens integer,
  total_tokens integer not null default 0,
  estimated_cost_usd numeric(14, 6),
  token_estimate boolean not null default false,
  is_paid boolean not null default false,
  status text not null default 'pending' check (status in ('pending', 'success', 'error', 'blocked')),
  error_message text,
  created_at timestamptz not null default now(),
  unique (request_id, user_id)
);

create index if not exists ai_usage_logs_tenant_user_created_idx
  on public.ai_usage_logs (tenant_id, user_id, created_at desc);

create table if not exists public.ai_training_sessions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  scenario_id text not null,
  difficulty text not null,
  seller_messages jsonb not null default '[]'::jsonb,
  evaluation text not null default '',
  score integer,
  strengths text,
  improvements text,
  recommendations text,
  created_at timestamptz not null default now()
);

create index if not exists ai_training_sessions_tenant_user_created_idx
  on public.ai_training_sessions (tenant_id, user_id, created_at desc);

create table if not exists public.ai_ignored_alerts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  alert_id text not null,
  reason text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, user_id, alert_id)
);

create index if not exists ai_ignored_alerts_tenant_user_idx
  on public.ai_ignored_alerts (tenant_id, user_id, active);

alter table public.ai_usage_limits enable row level security;
alter table public.ai_usage_logs enable row level security;
alter table public.ai_training_sessions enable row level security;
alter table public.ai_ignored_alerts enable row level security;

grant select, insert, update, delete on public.ai_usage_limits to authenticated;
grant select, insert, update, delete on public.ai_usage_logs to authenticated;
grant select, insert, update, delete on public.ai_training_sessions to authenticated;
grant select, insert, update, delete on public.ai_ignored_alerts to authenticated;

drop policy if exists ai_usage_limits_rw on public.ai_usage_limits;
create policy ai_usage_limits_rw on public.ai_usage_limits
  for all to authenticated
  using (user_id = auth.uid() and public.is_member(tenant_id))
  with check (user_id = auth.uid() and public.is_member(tenant_id));

drop policy if exists ai_usage_logs_rw on public.ai_usage_logs;
create policy ai_usage_logs_rw on public.ai_usage_logs
  for all to authenticated
  using (user_id = auth.uid() and public.is_member(tenant_id))
  with check (user_id = auth.uid() and public.is_member(tenant_id));

drop policy if exists ai_training_sessions_rw on public.ai_training_sessions;
create policy ai_training_sessions_rw on public.ai_training_sessions
  for all to authenticated
  using (user_id = auth.uid() and public.is_member(tenant_id))
  with check (user_id = auth.uid() and public.is_member(tenant_id));

drop policy if exists ai_ignored_alerts_rw on public.ai_ignored_alerts;
create policy ai_ignored_alerts_rw on public.ai_ignored_alerts
  for all to authenticated
  using (user_id = auth.uid() and public.is_member(tenant_id))
  with check (user_id = auth.uid() and public.is_member(tenant_id));
