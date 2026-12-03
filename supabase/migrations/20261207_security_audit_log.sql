-- Security audit log (additive). Service role writes; admins can read via policy if desired later.
create table if not exists public.security_audit_log (
  id uuid primary key default gen_random_uuid(),
  tenant_id text,
  actor_user_id uuid,
  actor_key_id text,
  route text not null,
  action text not null,
  outcome text not null, -- ok | denied | error | duplicate | ignored
  reason text,
  ip_hash text,
  request_id text,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists security_audit_log_created_at_idx on public.security_audit_log(created_at desc);
create index if not exists security_audit_log_tenant_idx on public.security_audit_log(tenant_id, created_at desc);
create index if not exists security_audit_log_route_idx on public.security_audit_log(route, created_at desc);

alter table public.security_audit_log enable row level security;
comment on table public.security_audit_log is 'Security audit trail. Service role writes; no client policies by default.';
