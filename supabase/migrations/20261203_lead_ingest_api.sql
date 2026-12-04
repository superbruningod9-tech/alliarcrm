-- Lead ingest API (n8n/Make/Zapier) + audit log. Aditiva, não aplicada automaticamente.
-- Autenticação da API é por chave própria (alk_*), verificada no backend; service_role lê/escreve.

create table if not exists public.tenant_api_keys (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  created_by uuid not null,
  name text not null default 'Chave API',
  key_prefix text not null,
  key_hash text not null unique,
  scopes text[] not null default array['leads:ingest'],
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists tenant_api_keys_tenant_idx on public.tenant_api_keys (tenant_id, created_at desc);
create index if not exists tenant_api_keys_hash_idx on public.tenant_api_keys (key_hash) where revoked_at is null;

create table if not exists public.lead_ingest_log (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  api_key_id uuid references public.tenant_api_keys(id) on delete set null,
  idempotency_key text,
  source text not null default 'api',
  status text not null default 'received',
  received_count int not null default 0,
  accepted_count int not null default 0,
  merged_count int not null default 0,
  rejected_count int not null default 0,
  errors jsonb not null default '[]'::jsonb,
  payload_meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists lead_ingest_log_tenant_idx on public.lead_ingest_log (tenant_id, created_at desc);
create unique index if not exists lead_ingest_log_idempotency_idx
  on public.lead_ingest_log (tenant_id, api_key_id, idempotency_key)
  where idempotency_key is not null;

alter table public.tenant_api_keys enable row level security;
alter table public.lead_ingest_log enable row level security;

-- Admins do tenant gerenciam chaves; membros podem ver metadados (sem hash, mas hash nunca é exposto pela API).
drop policy if exists tenant_api_keys_select on public.tenant_api_keys;
create policy tenant_api_keys_select on public.tenant_api_keys
  for select to authenticated
  using (public.is_member(tenant_id));

drop policy if exists tenant_api_keys_insert on public.tenant_api_keys;
create policy tenant_api_keys_insert on public.tenant_api_keys
  for insert to authenticated
  with check (
    public.is_member(tenant_id)
    and created_by = auth.uid()
    and exists (
      select 1 from public.user_roles ur
      where ur.tenant_id = tenant_api_keys.tenant_id
        and ur.user_id = auth.uid()
        and ur.role = 'admin'
    )
  );

drop policy if exists tenant_api_keys_update on public.tenant_api_keys;
create policy tenant_api_keys_update on public.tenant_api_keys
  for update to authenticated
  using (
    exists (
      select 1 from public.user_roles ur
      where ur.tenant_id = tenant_api_keys.tenant_id
        and ur.user_id = auth.uid()
        and ur.role = 'admin'
    )
  )
  with check (
    exists (
      select 1 from public.user_roles ur
      where ur.tenant_id = tenant_api_keys.tenant_id
        and ur.user_id = auth.uid()
        and ur.role = 'admin'
    )
  );

drop policy if exists tenant_api_keys_delete on public.tenant_api_keys;
create policy tenant_api_keys_delete on public.tenant_api_keys
  for delete to authenticated
  using (
    exists (
      select 1 from public.user_roles ur
      where ur.tenant_id = tenant_api_keys.tenant_id
        and ur.user_id = auth.uid()
        and ur.role = 'admin'
    )
  );

drop policy if exists lead_ingest_log_select on public.lead_ingest_log;
create policy lead_ingest_log_select on public.lead_ingest_log
  for select to authenticated
  using (public.is_member(tenant_id));

-- Inserts/updates do log são feitos pelo backend service_role (ignora RLS).
