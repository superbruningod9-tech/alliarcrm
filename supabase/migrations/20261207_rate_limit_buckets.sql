-- Distributed rate limit buckets (additive). Service role only.
create table if not exists public.rate_limit_buckets (
  key text primary key,
  count integer not null default 0,
  reset_at timestamptz not null,
  updated_at timestamptz not null default now()
);

create index if not exists rate_limit_buckets_reset_at_idx on public.rate_limit_buckets(reset_at);
alter table public.rate_limit_buckets enable row level security;
comment on table public.rate_limit_buckets is 'Fixed-window rate limit buckets. Service role only.';

create or replace function public.consume_rate_limit(p_key text, p_max integer, p_window_ms integer)
returns table(allowed boolean, remaining integer, reset_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := now();
  v_reset timestamptz;
  v_count integer;
begin
  v_reset := v_now + make_interval(secs => greatest(p_window_ms, 1000) / 1000.0);
  insert into public.rate_limit_buckets(key, count, reset_at, updated_at)
  values (p_key, 1, v_reset, v_now)
  on conflict (key) do update
    set count = case
          when public.rate_limit_buckets.reset_at <= v_now then 1
          else public.rate_limit_buckets.count + 1
        end,
        reset_at = case
          when public.rate_limit_buckets.reset_at <= v_now then v_reset
          else public.rate_limit_buckets.reset_at
        end,
        updated_at = v_now
  returning public.rate_limit_buckets.count, public.rate_limit_buckets.reset_at into v_count, v_reset;

  return query select (v_count <= p_max), greatest(p_max - v_count, 0), v_reset;
end;
$$;

revoke all on function public.consume_rate_limit(text, integer, integer) from public;
grant execute on function public.consume_rate_limit(text, integer, integer) to service_role;
