-- Additive: saved B2B searches for monitoring/re-run
create table if not exists public.b2b_saved_searches (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  params jsonb not null default '{}'::jsonb,
  shared boolean not null default false,
  last_run_at timestamptz,
  last_result_count integer,
  last_new_count integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists b2b_saved_searches_tenant_idx on public.b2b_saved_searches(tenant_id, updated_at desc);

alter table public.b2b_saved_searches enable row level security;

do $$ begin
  if not exists (
    select 1 from pg_policies where schemaname='public' and tablename='b2b_saved_searches' and policyname='b2b_saved_searches_member_select'
  ) then
    create policy b2b_saved_searches_member_select on public.b2b_saved_searches
      for select using (public.is_member(tenant_id));
  end if;
  if not exists (
    select 1 from pg_policies where schemaname='public' and tablename='b2b_saved_searches' and policyname='b2b_saved_searches_member_insert'
  ) then
    create policy b2b_saved_searches_member_insert on public.b2b_saved_searches
      for insert with check (public.is_member(tenant_id) and auth.uid() = user_id);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname='public' and tablename='b2b_saved_searches' and policyname='b2b_saved_searches_owner_update'
  ) then
    create policy b2b_saved_searches_owner_update on public.b2b_saved_searches
      for update using (public.is_member(tenant_id) and auth.uid() = user_id);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname='public' and tablename='b2b_saved_searches' and policyname='b2b_saved_searches_owner_delete'
  ) then
    create policy b2b_saved_searches_owner_delete on public.b2b_saved_searches
      for delete using (public.is_member(tenant_id) and auth.uid() = user_id);
  end if;
end $$;
